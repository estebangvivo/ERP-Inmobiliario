"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  assignAgentToChatSession,
  closeChatSession,
  releaseChatSessionToBot,
  sendAgentWhatsAppMessage,
  WINDOW_CLOSED_MESSAGE,
} from "@/features/whatsapp/services/handoff-service";
import {
  isCustomerCareWindowOpen,
  listSessionMessages,
  mapMessageRow,
} from "@/features/whatsapp/services/message-service";
import {
  getOrganizationWhatsAppConfig,
  getWhatsAppOpenerTemplate,
} from "@/features/whatsapp/lib/config";
import {
  getSessionForOrg,
  listInboxSessions,
} from "@/features/whatsapp/services/session-service";
import { WhatsAppApiError } from "@/features/whatsapp/lib/meta-client";
import { startBotConversation } from "@/features/whatsapp/lib/bot-flow";
import { parseBotPayload } from "@/features/whatsapp/lib/lead-sync";
import { listWhatsAppEligibleAgents } from "@/features/whatsapp/services/agent-eligibility";
import { recoverMissingMediaForSession } from "@/features/whatsapp/services/media-recovery-service";
import { markSessionInboundRead } from "@/features/whatsapp/services/read-receipt-service";
import { requireModule, requireStaff } from "@/lib/session";
import type { ActionResult } from "@/server/actions/users";

export type WhatsAppActionResult = ActionResult & { message?: string };

export async function listWhatsAppSessionsAction(filters?: {
  status?: string;
  area?: string;
}) {
  const session = await requireModule("whatsapp");
  await requireStaff();
  const items = await listInboxSessions(session.organizationId, {
    status: filters?.status || undefined,
    area: filters?.area || undefined,
    limit: 100,
  });
  return items.map((item) => ({
    ...item,
    botPayload: parseBotPayload(item.botPayload as never),
  }));
}

export async function getWhatsAppThreadAction(sessionId: string) {
  const session = await requireModule("whatsapp");
  await requireStaff();
  const chat = await getSessionForOrg(sessionId, session.organizationId);
  if (!chat) return null;

  // El agente abrió el chat: recién ahí el cliente ve el mensaje como leído.
  try {
    const credentials = await getOrganizationWhatsAppConfig(
      session.organizationId,
    );
    if (credentials) {
      await markSessionInboundRead({
        sessionId,
        organizationId: session.organizationId,
        credentials,
      });
    }
  } catch (err) {
    console.warn("whatsapp mark read on open failed", sessionId, err);
  }

  // Recupera fotos/audios/videos recientes que llegaron antes de persistir media.
  try {
    await recoverMissingMediaForSession({
      sessionId,
      organizationId: session.organizationId,
      limit: 40,
    });
  } catch (err) {
    console.warn("whatsapp media recovery batch failed", sessionId, err);
  }
  const [messages, customerWindowOpen, openerTemplate] = await Promise.all([
    listSessionMessages(sessionId, session.organizationId),
    isCustomerCareWindowOpen(sessionId),
    getWhatsAppOpenerTemplate(session.organizationId),
  ]);
  return {
    session: {
      id: chat.id,
      waContactPhone: chat.waContactPhone,
      waContactName: chat.waContactName,
      status: chat.status,
      botPayload: parseBotPayload(chat.botPayload),
      requestedArea: chat.requestedArea,
      assignedAgentId: chat.assignedAgentId,
      assignedAgentName: chat.assignedAgent?.name ?? null,
      leadId: chat.leadId,
      leadName: chat.lead?.name ?? null,
      leadStatus: chat.lead?.status ?? null,
      customerWindowOpen,
      hasOpenerTemplate: openerTemplate !== null,
    },
    messages: messages.map(mapMessageRow),
  };
}

const sendSchema = z.object({
  sessionId: z.string().min(1),
  body: z.string().max(4096).optional().default(""),
});

export async function sendWhatsAppReplyAction(
  _prev: WhatsAppActionResult | null,
  formData: FormData,
): Promise<WhatsAppActionResult> {
  try {
    const session = await requireModule("whatsapp");
    await requireStaff();
    const parsed = sendSchema.safeParse({
      sessionId: formData.get("sessionId"),
      body: formData.get("body") ?? "",
    });
    if (!parsed.success) {
      return { ok: false, error: "Mensaje inválido." };
    }

    const { parseAttachmentsFromFormData } = await import(
      "@/features/whatsapp/lib/attachment-formdata"
    );
    const parsedFiles = await parseAttachmentsFromFormData(formData);
    if (parsedFiles.error) {
      return { ok: false, error: parsedFiles.error };
    }
    if (!parsed.data.body.trim() && parsedFiles.attachments.length === 0) {
      return { ok: false, error: "Escribí un mensaje o adjuntá un archivo." };
    }

    await sendAgentWhatsAppMessage({
      sessionId: parsed.data.sessionId,
      organizationId: session.organizationId,
      agentUserId: session.user.id,
      body: parsed.data.body,
      attachments: parsedFiles.attachments,
    });

    revalidatePath("/whatsapp");
    return { ok: true, message: "Mensaje enviado." };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error al enviar.";
    if (msg === "WHATSAPP_NOT_CONFIGURED") {
      return {
        ok: false,
        error: "WhatsApp no está configurado (META_WA_TOKEN / PHONE_NUMBER_ID).",
      };
    }
    if (msg.includes("supera el límite") || msg.includes("no permitido")) {
      return { ok: false, error: msg };
    }
    if (msg === "WINDOW_CLOSED") {
      return { ok: false, error: WINDOW_CLOSED_MESSAGE };
    }
    if (err instanceof WhatsAppApiError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "No se pudo enviar el mensaje." };
  }
}

export async function assignWhatsAppAgentAction(
  sessionId: string,
  agentUserId?: string,
): Promise<WhatsAppActionResult> {
  try {
    const session = await requireModule("whatsapp");
    await requireStaff();
    await assignAgentToChatSession({
      sessionId,
      organizationId: session.organizationId,
      agentUserId: agentUserId ?? session.user.id,
      notifyCustomer: true,
    });
    return { ok: true, message: "Chat tomado. El bot quedó deshabilitado." };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "AGENT_NOT_ELIGIBLE") {
      return {
        ok: false,
        error: "Ese usuario no está habilitado para atender WhatsApp.",
      };
    }
    return { ok: false, error: "No se pudo asignar el chat." };
  }
}

export async function releaseWhatsAppSessionAction(
  sessionId: string,
): Promise<WhatsAppActionResult> {
  try {
    const session = await requireModule("whatsapp");
    await requireStaff();
    const chat = await releaseChatSessionToBot({
      sessionId,
      organizationId: session.organizationId,
      notifyCustomer: false,
    });
    const credentials = await getOrganizationWhatsAppConfig(
      session.organizationId,
    );
    if (!credentials) {
      return {
        ok: false,
        error:
          "WhatsApp no está configurado (token / phone number id). Revisá Configuración.",
      };
    }
    try {
      await startBotConversation(chat, credentials);
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Error de Meta";
      return {
        ok: false,
        error: `Bot reactivado, pero Meta no envió el saludo: ${detail}`,
      };
    }
    return { ok: true, message: "Conversación devuelta al bot." };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo devolver al bot.",
    };
  }
}

export async function closeWhatsAppSessionAction(
  sessionId: string,
): Promise<WhatsAppActionResult> {
  try {
    const session = await requireModule("whatsapp");
    await requireStaff();
    await closeChatSession({
      sessionId,
      organizationId: session.organizationId,
    });
    return { ok: true, message: "Conversación cerrada." };
  } catch {
    return { ok: false, error: "No se pudo cerrar la conversación." };
  }
}

export async function listEligibleAgentsForSessionAction(sessionId: string) {
  const session = await requireModule("whatsapp");
  await requireStaff();
  const chat = await getSessionForOrg(sessionId, session.organizationId);
  return listWhatsAppEligibleAgents(session.organizationId, {
    area: chat?.requestedArea ?? undefined,
  });
}
