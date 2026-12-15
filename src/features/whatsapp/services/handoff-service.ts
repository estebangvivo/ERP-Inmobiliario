import { revalidatePath } from "next/cache";
import { WHATSAPP_AGENT_AREA_LABELS } from "@/features/whatsapp/lib/areas";
import { buildAgentTakeoverMessage } from "@/features/whatsapp/lib/bot-copy";
import {
  getOrganizationWhatsAppConfig,
  getWhatsAppOpenerTemplate,
  type WhatsAppCredentials,
} from "@/features/whatsapp/lib/config";
import {
  buildMediaBody,
  validateAttachmentFile,
  whatsappSendKindForMime,
} from "@/features/whatsapp/lib/media";
import {
  isReengagementError,
  sendWhatsAppMedia,
  sendWhatsAppTemplate,
  sendWhatsAppText,
  uploadWhatsAppMedia,
} from "@/features/whatsapp/lib/meta-client";
import {
  isCustomerCareWindowOpen,
  recordOutboundAgentMessage,
} from "@/features/whatsapp/services/message-service";
import { publishWhatsAppInboxEvent } from "@/features/whatsapp/lib/event-bus";
import { parseBotPayload } from "@/features/whatsapp/lib/lead-sync";
import { isUserWhatsAppEligible } from "@/features/whatsapp/services/agent-eligibility";
import { updateSessionStatus } from "@/features/whatsapp/services/session-service";
import { prisma } from "@/lib/prisma";

export const WINDOW_CLOSED_MESSAGE =
  "WhatsApp no permite un mensaje libre si esa persona no te escribió en las últimas 24 horas. Para escribirle primero, cargá en Configuración una plantilla aprobada de Meta cuyo cuerpo sea solo {{1}}.";

async function deliverOutboundText(input: {
  sessionId: string;
  organizationId: string;
  credentials: WhatsAppCredentials;
  toPhone: string;
  body: string;
}): Promise<string | null> {
  const windowOpen = await isCustomerCareWindowOpen(input.sessionId);
  if (windowOpen) {
    try {
      return await sendWhatsAppText({
        credentials: input.credentials,
        toPhone: input.toPhone,
        body: input.body,
      });
    } catch (err) {
      if (!isReengagementError(err)) throw err;
    }
  }

  const template = await getWhatsAppOpenerTemplate(input.organizationId);
  if (!template) {
    throw new Error("WINDOW_CLOSED");
  }

  return sendWhatsAppTemplate({
    credentials: input.credentials,
    toPhone: input.toPhone,
    templateName: template.name,
    languageCode: template.language,
    bodyParameters: [input.body],
  });
}

export async function assignAgentToChatSession(input: {
  sessionId: string;
  organizationId: string;
  agentUserId: string;
  notifyCustomer?: boolean;
}) {
  const session = await prisma.whatsAppChatSession.findFirst({
    where: { id: input.sessionId, organizationId: input.organizationId },
    include: { assignedAgent: { select: { name: true } } },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");

  const eligible = await isUserWhatsAppEligible(
    input.organizationId,
    input.agentUserId,
    { area: session.requestedArea, ignoreSchedule: true },
  );
  const isAdmin = await prisma.organizationMember.findFirst({
    where: {
      organizationId: input.organizationId,
      userId: input.agentUserId,
      role: "ADMIN",
      user: { isActive: true },
    },
    select: { id: true },
  });
  if (!eligible && !isAdmin) {
    throw new Error("AGENT_NOT_ELIGIBLE");
  }

  const updated = await updateSessionStatus(input.sessionId, input.organizationId, {
    status: "AGENT_HANDLED",
    assignedAgent: { connect: { id: input.agentUserId } },
    // Marca explícita: el webhook no debe reinterpretar null como “menú vacío”.
    botStep: "HUMAN_AGENT",
  });

  if (session.leadId) {
    await prisma.lead.update({
      where: { id: session.leadId },
      data: { assigneeId: input.agentUserId, status: "CONTACTED" },
    });
  }

  const credentials = await getOrganizationWhatsAppConfig(input.organizationId);
  if (input.notifyCustomer && credentials) {
    const [agent, org] = await Promise.all([
      prisma.user.findUnique({
        where: { id: input.agentUserId },
        select: { name: true },
      }),
      prisma.organization.findUnique({
        where: { id: input.organizationId },
        select: { name: true },
      }),
    ]);
    const payload = parseBotPayload(session.botPayload);
    const areaName =
      payload.orgAreaName?.trim() ||
      (session.requestedArea
        ? WHATSAPP_AGENT_AREA_LABELS[session.requestedArea]
        : null);
    const body = buildAgentTakeoverMessage({
      agentName: agent?.name ?? "un asesor",
      areaName,
      orgName: org?.name?.trim() || "la inmobiliaria",
    });
    try {
      const waId = await deliverOutboundText({
        sessionId: session.id,
        organizationId: session.organizationId,
        credentials,
        toPhone: session.waContactPhone,
        body,
      });
      await recordOutboundAgentMessage({
        sessionId: session.id,
        organizationId: session.organizationId,
        body,
        sentByUserId: input.agentUserId,
        waMessageId: waId,
      });
    } catch (err) {
      console.error("whatsapp assign notify", session.id, err);
    }
  }

  publishWhatsAppInboxEvent({
    type: "session.updated",
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    payload: { status: "AGENT_HANDLED", agentUserId: input.agentUserId },
  });

  revalidatePath("/whatsapp");
  revalidatePath("/leads");
  return updated;
}

export async function closeChatSession(input: {
  sessionId: string;
  organizationId: string;
  /** Avisa al cliente que puede escribir de nuevo. Default true. */
  notifyCustomer?: boolean;
}) {
  const session = await prisma.whatsAppChatSession.findFirst({
    where: { id: input.sessionId, organizationId: input.organizationId },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");

  const updated = await updateSessionStatus(input.sessionId, input.organizationId, {
    status: "CLOSED",
    botStep: null,
    requestedArea: null,
    ...(session.assignedAgentId
      ? { assignedAgent: { disconnect: true as const } }
      : {}),
  });

  if (input.notifyCustomer !== false) {
    const credentials = await getOrganizationWhatsAppConfig(input.organizationId);
    if (credentials) {
      const body =
        "Gracias por contactarnos. La consulta quedó cerrada. Si necesitás otra cosa, volvé a escribirnos y el asistente te va a atender.";
      try {
        const waId = await deliverOutboundText({
          sessionId: session.id,
          organizationId: session.organizationId,
          credentials,
          toPhone: session.waContactPhone,
          body,
        });
        await recordOutboundAgentMessage({
          sessionId: session.id,
          organizationId: session.organizationId,
          body,
          sentByUserId: null,
          waMessageId: waId,
        });
      } catch (err) {
        console.error("whatsapp close notify", session.id, err);
      }
    }
  }

  revalidatePath("/whatsapp");
  return updated;
}

/** Reactiva una charla cerrada para que el bot vuelva a atender. */
export async function reopenClosedSessionToBot(input: {
  sessionId: string;
  organizationId: string;
}) {
  const session = await prisma.whatsAppChatSession.findFirst({
    where: { id: input.sessionId, organizationId: input.organizationId },
    select: { id: true, assignedAgentId: true },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");

  return updateSessionStatus(input.sessionId, input.organizationId, {
    status: "BOT_ACTIVE",
    botStep: "AREA_MENU",
    requestedArea: null,
    ...(session.assignedAgentId
      ? { assignedAgent: { disconnect: true as const } }
      : {}),
  });
}

/** Devuelve la conversación al bot (menú de áreas). */
export async function releaseChatSessionToBot(input: {
  sessionId: string;
  organizationId: string;
  notifyCustomer?: boolean;
}) {
  const session = await prisma.whatsAppChatSession.findFirst({
    where: { id: input.sessionId, organizationId: input.organizationId },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");

  const updated = await updateSessionStatus(input.sessionId, input.organizationId, {
    status: "BOT_ACTIVE",
    botStep: "AREA_MENU",
    requestedArea: null,
    ...(session.assignedAgentId
      ? { assignedAgent: { disconnect: true as const } }
      : {}),
  });

  if (input.notifyCustomer !== false) {
    const credentials = await getOrganizationWhatsAppConfig(input.organizationId);
    if (credentials) {
      // Texto simple acá para evitar import circular con bot-flow.
      const body =
        "La conversación volvió al asistente automático. Escribí *menu* o *hola* para ver las opciones.";
      try {
        const waId = await deliverOutboundText({
          sessionId: session.id,
          organizationId: session.organizationId,
          credentials,
          toPhone: session.waContactPhone,
          body,
        });
        await recordOutboundAgentMessage({
          sessionId: session.id,
          organizationId: session.organizationId,
          body,
          sentByUserId: null,
          waMessageId: waId,
        });
      } catch (err) {
        console.error("whatsapp release to bot notify", session.id, err);
      }
    }
  }

  revalidatePath("/whatsapp");
  return updated;
}

export type AgentOutboundAttachment = {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
};

export async function sendAgentWhatsAppMessage(input: {
  sessionId: string;
  organizationId: string;
  agentUserId: string;
  body?: string;
  attachments?: AgentOutboundAttachment[];
  credentials?: WhatsAppCredentials | null;
}) {
  const text = input.body?.trim() ?? "";
  const attachments = input.attachments ?? [];
  if (!text && attachments.length === 0) throw new Error("EMPTY_MESSAGE");

  const session = await prisma.whatsAppChatSession.findFirst({
    where: { id: input.sessionId, organizationId: input.organizationId },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");

  // Si el equipo escribe, toma posesión: el bot no debe volver a contestar
  // hasta un “Devolver al bot” explícito (incluye chats iniciados por nosotros).
  if (session.status !== "AGENT_HANDLED" || session.assignedAgentId !== input.agentUserId) {
    await updateSessionStatus(session.id, session.organizationId, {
      status: "AGENT_HANDLED",
      assignedAgent: { connect: { id: input.agentUserId } },
      botStep: "HUMAN_AGENT",
    });
  }

  const credentials =
    input.credentials ??
    (await getOrganizationWhatsAppConfig(input.organizationId));
  if (!credentials) throw new Error("WHATSAPP_NOT_CONFIGURED");

  let lastMessage = null;

  if (attachments.length === 0 && text) {
    const waId = await deliverOutboundText({
      sessionId: session.id,
      organizationId: session.organizationId,
      credentials,
      toPhone: session.waContactPhone,
      body: text,
    });
    lastMessage = await recordOutboundAgentMessage({
      sessionId: session.id,
      organizationId: session.organizationId,
      body: text,
      sentByUserId: input.agentUserId,
      waMessageId: waId,
    });
  } else {
    for (let i = 0; i < attachments.length; i++) {
      const file = attachments[i]!;
      const validated = validateAttachmentFile({
        name: file.fileName,
        type: file.mimeType,
        size: file.buffer.length,
      });
      if (!validated.ok) throw new Error(validated.error);

      const sendKind = whatsappSendKindForMime(file.mimeType);
      const mediaId = await uploadWhatsAppMedia({
        credentials,
        buffer: file.buffer,
        mimeType: file.mimeType,
        fileName: file.fileName,
      });
      const caption = i === 0 && text ? text : undefined;
      const waId = await sendWhatsAppMedia({
        credentials,
        toPhone: session.waContactPhone,
        kind: sendKind,
        mediaId,
        caption,
        fileName: file.fileName,
      });
      const body = buildMediaBody({
        type: sendKind,
        caption,
        fileName: file.fileName,
      });
      lastMessage = await recordOutboundAgentMessage({
        sessionId: session.id,
        organizationId: session.organizationId,
        body,
        sentByUserId: input.agentUserId,
        waMessageId: waId,
        messageType: sendKind,
        mediaMetaId: mediaId,
        mediaMimeType: file.mimeType,
        mediaFileName: file.fileName,
        mediaSizeBytes: file.buffer.length,
        mediaData: file.buffer,
      });
    }

    // Si solo había texto + adjuntos, el caption ya viajó en el primero.
    // Si había texto y por algún motivo no hubo adjuntos válidos, ya se cubrió arriba.
  }

  revalidatePath("/whatsapp");
  return lastMessage;
}
