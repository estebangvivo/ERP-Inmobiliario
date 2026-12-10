import { prisma } from "@/lib/prisma";
import type { WhatsAppCredentials } from "@/features/whatsapp/lib/config";
import { resolveOrganizationForPhoneNumberId } from "@/features/whatsapp/lib/config";
import {
  downloadWhatsAppMedia,
  markWhatsAppMessageRead,
  sendWhatsAppText,
} from "@/features/whatsapp/lib/meta-client";
import {
  handOffInboundMediaFromBot,
  processBotMessage,
  startBotConversation,
} from "@/features/whatsapp/lib/bot-flow";
import type { InboundWhatsAppMessage } from "@/features/whatsapp/lib/types";
import { publishWhatsAppInboxEvent } from "@/features/whatsapp/lib/event-bus";
import {
  buildMediaBody,
  defaultMediaFileName,
  extractMediaFromWebhookMessage,
  isWhatsAppMediaType,
} from "@/features/whatsapp/lib/media";
import { humanAgentOwnsConversation } from "@/features/whatsapp/lib/agent-ownership";
import { reopenClosedSessionToBot } from "@/features/whatsapp/services/handoff-service";
import {
  recordInboundCustomerMessage,
  recordOutboundBotMessage,
} from "@/features/whatsapp/services/message-service";
import {
  getOrCreateChatSession,
  updateSessionStatus,
} from "@/features/whatsapp/services/session-service";

type MetaWebhookPayload = {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
        messages?: Array<Record<string, unknown> & {
          id: string;
          from: string;
          timestamp: string;
          type: string;
          text?: { body?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
          button?: { text?: string; payload?: string };
        }>;
        statuses?: unknown[];
      };
    }>;
  }>;
};

function extractInboundMessages(payload: MetaWebhookPayload): InboundWhatsAppMessage[] {
  const result: InboundWhatsAppMessage[] = [];
  if (payload.object !== "whatsapp_business_account") return result;

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value?.messages?.length) continue;
      const phoneNumberId = value.metadata?.phone_number_id ?? "";
      const contactName = value.contacts?.[0]?.profile?.name;

      for (const msg of value.messages) {
        let body = "";
        let interactiveId: string | undefined;
        const type = msg.type;
        const media = extractMediaFromWebhookMessage(type, msg);

        if (type === "text" && msg.text?.body) {
          body = msg.text.body;
        } else if (type === "interactive") {
          if (msg.interactive?.button_reply) {
            body = msg.interactive.button_reply.title ?? "";
            interactiveId = msg.interactive.button_reply.id;
          } else if (msg.interactive?.list_reply) {
            body = msg.interactive.list_reply.title ?? "";
            interactiveId = msg.interactive.list_reply.id;
          }
        } else if (type === "button" && msg.button) {
          body = msg.button.text ?? msg.button.payload ?? "";
          interactiveId = msg.button.payload;
        } else if (media) {
          body = buildMediaBody({
            type,
            caption: media.caption,
            fileName: media.fileName,
            voice: media.voice,
          });
        } else {
          body = `[${type}]`;
        }

        result.push({
          waMessageId: msg.id,
          fromPhone: msg.from,
          contactName,
          phoneNumberId,
          body,
          messageType: type,
          interactiveId,
          media,
          raw: msg,
        });
      }
    }
  }

  return result;
}

function isGreetingOrMenu(body: string): boolean {
  const t = body.trim().toLowerCase();
  if (!t) return false;
  if (t === "menu" || t === "menú") return true;
  return /^(hola|holis|buen[oa]s?(\s+d[ií]as?|\s+tardes?|\s+noches?)?|hey|hi|hello)[\s!.]*$/i.test(
    t,
  );
}

/** Agradecimientos / confirmaciones / despedidas: no reinician el menú. */
function isCourtesyOrFarewell(body: string): boolean {
  const t = body
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  if (!t) return false;
  return /^(muchas?\s+gracias|gracias|mil\s+gracias|ok(ay)?|dale|perfecto|listo|buenisimo|excelente|genial|barbaro|de\s+acuerdo|entendido|chau|adios|hasta\s+luego|nos\s+vemos)([\s!,.]*)$/i.test(
    t,
  );
}

async function sendCourtesyAck(
  sessionId: string,
  organizationId: string,
  phone: string,
  credentials: WhatsAppCredentials,
  waitingForAgent: boolean,
) {
  const body = waitingForAgent
    ? "¡De nada! En breve te atiende un agente."
    : "¡De nada! Si necesitás algo más, escribí *menu*.";
  try {
    const waId = await sendWhatsAppText({
      credentials,
      toPhone: phone,
      body,
    });
    await recordOutboundBotMessage({
      sessionId,
      organizationId,
      body,
      waMessageId: waId,
      messageType: "text",
    });
  } catch (err) {
    console.warn("whatsapp courtesy ack failed", sessionId, err);
  }
}

async function sendLastResortBotHello(
  sessionId: string,
  organizationId: string,
  phone: string,
  credentials: WhatsAppCredentials,
) {
  const body =
    "¡Hola! Soy el asistente de la inmobiliaria. Escribí *menu* para ver las opciones.";
  const waId = await sendWhatsAppText({
    credentials,
    toPhone: phone,
    body,
  });
  await recordOutboundBotMessage({
    sessionId,
    organizationId,
    body,
    waMessageId: waId,
    messageType: "text",
  });
}

/** Último mensaje saliente de agente (con usuario) vs bot. */
async function loadOutboundOwnershipTimestamps(sessionId: string) {
  const [lastHuman, lastBot] = await Promise.all([
    prisma.whatsAppMessage.findFirst({
      where: {
        sessionId,
        direction: "OUTBOUND",
        senderType: "AGENT",
        sentByUserId: { not: null },
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, sentByUserId: true },
    }),
    prisma.whatsAppMessage.findFirst({
      where: {
        sessionId,
        direction: "OUTBOUND",
        senderType: "BOT",
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  return {
    lastHumanAgentAt: lastHuman?.createdAt ?? null,
    lastHumanAgentId: lastHuman?.sentByUserId ?? null,
    lastBotAt: lastBot?.createdAt ?? null,
  };
}

async function downloadAndAttachMedia(
  inbound: InboundWhatsAppMessage,
  credentials: WhatsAppCredentials,
): Promise<{
  mediaMetaId: string | null;
  mediaMimeType: string | null;
  mediaFileName: string | null;
  mediaSizeBytes: number | null;
  mediaData: Buffer | null;
}> {
  if (!inbound.media?.mediaId) {
    return {
      mediaMetaId: null,
      mediaMimeType: null,
      mediaFileName: null,
      mediaSizeBytes: null,
      mediaData: null,
    };
  }

  const fileName = defaultMediaFileName({
    type: inbound.messageType,
    mimeType: inbound.media.mimeType,
    fileName: inbound.media.fileName,
    messageId: inbound.waMessageId,
  });

  try {
    const downloaded = await downloadWhatsAppMedia(
      credentials,
      inbound.media.mediaId,
    );
    return {
      mediaMetaId: inbound.media.mediaId,
      mediaMimeType: downloaded.mimeType || inbound.media.mimeType || null,
      mediaFileName: fileName,
      mediaSizeBytes: downloaded.fileSize,
      mediaData: downloaded.buffer,
    };
  } catch (err) {
    console.warn(
      "whatsapp media download failed",
      inbound.waMessageId,
      inbound.media.mediaId,
      err,
    );
    return {
      mediaMetaId: inbound.media.mediaId,
      mediaMimeType: inbound.media.mimeType ?? null,
      mediaFileName: fileName,
      mediaSizeBytes: null,
      mediaData: null,
    };
  }
}

async function handleInboundMessage(
  inbound: InboundWhatsAppMessage,
  credentials: WhatsAppCredentials,
  organizationId: string,
) {
  const created = await getOrCreateChatSession({
    organizationId,
    waContactPhone: inbound.fromPhone,
    waContactName: inbound.contactName,
  });

  const mediaFields = await downloadAndAttachMedia(inbound, credentials);

  const recorded = await recordInboundCustomerMessage({
    sessionId: created.id,
    organizationId,
    waMessageId: inbound.waMessageId,
    body: inbound.body,
    messageType: inbound.messageType,
    rawPayload: inbound.raw,
    ...mediaFields,
  });

  // Reintento de Meta: no volver a correr el bot (evita menús duplicados).
  if (!recorded.isNew) {
    return;
  }

  await markWhatsAppMessageRead(credentials, inbound.waMessageId);

  // Estado fresco: evita ramas con datos viejos tras handoff/cierre.
  let session = await prisma.whatsAppChatSession.findUniqueOrThrow({
    where: { id: created.id },
  });

  // Con agente humano: el bot no habla hasta Cerrar o Devolver al bot.
  if (session.status === "AGENT_HANDLED" || session.assignedAgentId) {
    publishWhatsAppInboxEvent({
      type: "session.updated",
      organizationId,
      sessionId: session.id,
      payload: { status: session.status },
    });
    return;
  }

  // Si el equipo fue el último en hablar (chat iniciado o retomado por nosotros),
  // el bot no debe contestar aunque el status haya quedado BOT_ACTIVE por error.
  // CLOSED sí puede reabrir el bot (el cierre avisa que escriban de nuevo).
  if (session.status === "BOT_ACTIVE" || session.status === "WAITING_AGENT") {
    const ownership = await loadOutboundOwnershipTimestamps(session.id);
    if (
      humanAgentOwnsConversation({
        lastHumanAgentAt: ownership.lastHumanAgentAt,
        lastBotAt: ownership.lastBotAt,
      })
    ) {
      const agentId = ownership.lastHumanAgentId;
      try {
        session = await updateSessionStatus(session.id, organizationId, {
          status: "AGENT_HANDLED",
          botStep: "HUMAN_AGENT",
          ...(agentId
            ? { assignedAgent: { connect: { id: agentId } } }
            : {}),
        });
      } catch (claimErr) {
        console.error(
          "whatsapp claim human-owned session failed",
          session.id,
          claimErr,
        );
      }
      publishWhatsAppInboxEvent({
        type: "session.updated",
        organizationId,
        sessionId: session.id,
        payload: { status: "AGENT_HANDLED" },
      });
      return;
    }
  }

  try {
    // Media entrante: con bot activo/cerrado no alcanza con un ack — hay que derivar.
    if (isWhatsAppMediaType(inbound.messageType)) {
      if (session.status === "WAITING_AGENT") {
        publishWhatsAppInboxEvent({
          type: "session.updated",
          organizationId,
          sessionId: session.id,
          payload: { status: session.status },
        });
        return;
      }
      if (session.status === "BOT_ACTIVE" || session.status === "CLOSED") {
        const caption = inbound.media?.caption?.trim();
        // Caption con texto de menú (número/área): seguir el flujo normal.
        if (caption && session.status === "BOT_ACTIVE" && session.botStep) {
          await processBotMessage({
            session,
            credentials,
            body: caption,
            interactiveId: undefined,
          });
          return;
        }
        if (session.status === "CLOSED") {
          try {
            session = await reopenClosedSessionToBot({
              sessionId: session.id,
              organizationId,
            });
          } catch (reopenErr) {
            console.error("whatsapp reopen for media failed", session.id, reopenErr);
          }
        }
        await handOffInboundMediaFromBot({
          session,
          credentials,
          messageType: inbound.messageType,
          caption,
          fileName: inbound.media?.fileName ?? null,
        });
        return;
      }
    }

    // Tras derivar (esperando agente): gracias/chau no reinician el menú.
    if (session.status === "WAITING_AGENT") {
      if (isCourtesyOrFarewell(inbound.body)) {
        await sendCourtesyAck(
          session.id,
          organizationId,
          session.waContactPhone,
          credentials,
          true,
        );
        return;
      }
      // Solo hola/menu explícito retoma el asistente (nueva consulta).
      if (isGreetingOrMenu(inbound.body)) {
        try {
          session = await reopenClosedSessionToBot({
            sessionId: session.id,
            organizationId,
          });
        } catch (reopenErr) {
          console.error("whatsapp reopen failed", session.id, reopenErr);
        }
        await startBotConversation(session, credentials);
        return;
      }
      publishWhatsAppInboxEvent({
        type: "session.updated",
        organizationId,
        sessionId: session.id,
        payload: { status: session.status },
      });
      return;
    }

    if (session.status === "BOT_ACTIVE" && isCourtesyOrFarewell(inbound.body)) {
      await sendCourtesyAck(
        session.id,
        organizationId,
        session.waContactPhone,
        credentials,
        false,
      );
      return;
    }

    // Nunca usar solo !botStep: tras handoff/agente botStep es null y reabría el menú.
    const needsFreshBot =
      session.status === "CLOSED" ||
      (session.status === "BOT_ACTIVE" &&
        (!session.botStep || isGreetingOrMenu(inbound.body)));

    if (needsFreshBot) {
      try {
        session = await reopenClosedSessionToBot({
          sessionId: session.id,
          organizationId,
        });
      } catch (reopenErr) {
        console.error("whatsapp reopen failed", session.id, reopenErr);
        // Seguimos igual: intentamos saludar con el estado actual.
      }
      await startBotConversation(session, credentials);
      return;
    }

    if (session.status === "BOT_ACTIVE") {
      await processBotMessage({
        session,
        credentials,
        body: inbound.body,
        interactiveId: inbound.interactiveId,
      });
      return;
    }

    publishWhatsAppInboxEvent({
      type: "session.updated",
      organizationId,
      sessionId: session.id,
      payload: { status: session.status },
    });
  } catch (err) {
    console.error("whatsapp bot handle failed", session.id, err);
    try {
      await sendLastResortBotHello(
        session.id,
        organizationId,
        session.waContactPhone,
        credentials,
      );
      await prisma.whatsAppChatSession.update({
        where: { id: session.id },
        data: {
          status: "BOT_ACTIVE",
          botStep: "AREA_MENU",
          lastMessageAt: new Date(),
          ...(session.assignedAgentId
            ? { assignedAgent: { disconnect: true } }
            : {}),
        },
      });
    } catch (err2) {
      const detail =
        err2 instanceof Error ? err2.message : "Error desconocido al enviar";
      console.error("whatsapp last-resort send failed", session.id, err2);
      // Deja rastro visible en la bandeja para diagnosticar Meta/token.
      try {
        await recordOutboundBotMessage({
          sessionId: session.id,
          organizationId,
          body: `[No se pudo responder por WhatsApp] ${detail}`,
          waMessageId: null,
          messageType: "error",
        });
      } catch {
        /* ignore */
      }
    }
  }
}

export async function processWhatsAppWebhookPayload(
  payload: MetaWebhookPayload,
): Promise<{ processed: number }> {
  const inboundMessages = extractInboundMessages(payload);
  let processed = 0;

  for (const inbound of inboundMessages) {
    const resolved = await resolveOrganizationForPhoneNumberId(
      inbound.phoneNumberId,
    );
    if (!resolved) {
      console.warn(
        "whatsapp webhook: org not resolved for phone_number_id",
        inbound.phoneNumberId,
      );
      continue;
    }

    try {
      await handleInboundMessage(
        inbound,
        resolved.credentials,
        resolved.organizationId,
      );
      processed += 1;
    } catch (err) {
      console.error("whatsapp inbound message", inbound.waMessageId, err);
    }
  }

  return { processed };
}
