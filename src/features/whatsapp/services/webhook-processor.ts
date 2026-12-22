import { prisma } from "@/lib/prisma";
import type { WhatsAppCredentials } from "@/features/whatsapp/lib/config";
import { resolveOrganizationForPhoneNumberId } from "@/features/whatsapp/lib/config";
import {
  downloadWhatsAppMedia,
  sendWhatsAppText,
} from "@/features/whatsapp/lib/meta-client";
import { markSessionInboundRead } from "@/features/whatsapp/services/read-receipt-service";
import {
  handOffInboundMediaFromBot,
  processBotMessage,
  startBotConversation,
} from "@/features/whatsapp/lib/bot-flow";
import type { InboundWhatsAppMessage } from "@/features/whatsapp/lib/types";
import { publishWhatsAppInboxEvent } from "@/features/whatsapp/lib/event-bus";
import {
  defaultMediaFileName,
  isWhatsAppMediaType,
} from "@/features/whatsapp/lib/media";
import { humanAgentOwnsConversation } from "@/features/whatsapp/lib/agent-ownership";
import {
  CLOSE_CHAT_NOTICE,
  RELEASE_TO_BOT_NOTICE,
  closedChatMayResumeBot,
  isSystemAgentNotice,
} from "@/features/whatsapp/lib/close-resume";
import { isAgentIdleTimedOut } from "@/features/whatsapp/lib/bot-copy";
import {
  extractInboundMessages,
  extractMessageEchoes,
  type MetaWebhookPayload,
  type OutboundEchoMessage,
} from "@/features/whatsapp/lib/webhook-parse";
import { reopenClosedSessionToBot } from "@/features/whatsapp/services/handoff-service";
import {
  recordInboundCustomerMessage,
  recordOutboundAgentMessage,
  recordOutboundBotMessage,
} from "@/features/whatsapp/services/message-service";
import {
  getOrCreateChatSession,
  updateSessionStatus,
} from "@/features/whatsapp/services/session-service";

const SYSTEM_AGENT_NOTICES = [CLOSE_CHAT_NOTICE, RELEASE_TO_BOT_NOTICE];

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

/**
 * Último saliente de agente (inbox o celular/WhatsApp Web) vs bot.
 * Incluye ecos sin sentByUserId: el celular no identifica qué usuario escribió.
 */
async function loadOutboundOwnershipTimestamps(sessionId: string) {
  const [lastHuman, lastBot] = await Promise.all([
    prisma.whatsAppMessage.findFirst({
      where: {
        sessionId,
        direction: "OUTBOUND",
        senderType: "AGENT",
        NOT: { body: { in: SYSTEM_AGENT_NOTICES } },
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, sentByUserId: true, body: true },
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

/**
 * Reloj de idle: última actividad del agente, o del bot si sigue en espera
 * (nadie tomó el chat todavía).
 */
async function loadAgentIdleReferenceAt(
  sessionId: string,
  status: string,
): Promise<Date | null> {
  const ownership = await loadOutboundOwnershipTimestamps(sessionId);
  if (status === "AGENT_HANDLED") {
    return ownership.lastHumanAgentAt;
  }
  if (status === "WAITING_AGENT") {
    const agentAt = ownership.lastHumanAgentAt?.getTime() ?? 0;
    const botAt = ownership.lastBotAt?.getTime() ?? 0;
    if (agentAt === 0 && botAt === 0) return null;
    return new Date(Math.max(agentAt, botAt));
  }
  return ownership.lastHumanAgentAt;
}

/** Eco del celular/WhatsApp Web: guardar como saliente humano y tomar posesión. */
async function handleMessageEcho(
  echo: OutboundEchoMessage,
  credentials: WhatsAppCredentials,
  organizationId: string,
) {
  const existing = await prisma.whatsAppMessage.findUnique({
    where: { waMessageId: echo.waMessageId },
    select: { id: true },
  });
  if (existing) return;

  const session = await getOrCreateChatSession({
    organizationId,
    waContactPhone: echo.toPhone,
    waContactName: echo.contactName,
  });

  const mediaFields = await downloadAndAttachMedia(
    {
      waMessageId: echo.waMessageId,
      fromPhone: echo.toPhone,
      contactName: echo.contactName,
      phoneNumberId: echo.phoneNumberId,
      body: echo.body,
      messageType: echo.messageType,
      media: echo.media ?? undefined,
      raw: echo.raw,
    },
    credentials,
  );

  try {
    await recordOutboundAgentMessage({
      sessionId: session.id,
      organizationId,
      body: echo.body,
      sentByUserId: null,
      waMessageId: echo.waMessageId,
      messageType: echo.messageType,
      mediaMetaId: mediaFields.mediaMetaId,
      mediaMimeType: mediaFields.mediaMimeType,
      mediaFileName: mediaFields.mediaFileName,
      mediaSizeBytes: mediaFields.mediaSizeBytes,
      mediaData: mediaFields.mediaData,
    });
  } catch (err) {
    const raced = await prisma.whatsAppMessage.findUnique({
      where: { waMessageId: echo.waMessageId },
      select: { id: true },
    });
    if (raced) return;
    throw err;
  }

  // Quien escribe desde el celular toma el chat: el bot no debe contestar.
  await updateSessionStatus(session.id, organizationId, {
    status: "AGENT_HANDLED",
    botStep: "HUMAN_AGENT",
  });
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

  // Estado fresco: evita ramas con datos viejos tras handoff/cierre.
  let session = await prisma.whatsAppChatSession.findUniqueOrThrow({
    where: { id: created.id },
  });

  // Cerrada el mismo día: el bot espera al día siguiente. El mensaje queda en la bandeja.
  if (session.status === "CLOSED") {
    const closedAt =
      session.closedAt ??
      (
        await prisma.whatsAppMessage.findFirst({
          where: {
            sessionId: session.id,
            direction: "OUTBOUND",
            body: CLOSE_CHAT_NOTICE,
          },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        })
      )?.createdAt ??
      null;
    if (!closedChatMayResumeBot(closedAt)) {
      publishWhatsAppInboxEvent({
        type: "session.updated",
        organizationId,
        sessionId: session.id,
        payload: { status: session.status },
      });
      return;
    }
  }

  // Con agente / en espera: si pasaron 1h sin respuesta, el bot retoma.
  if (
    session.status === "AGENT_HANDLED" ||
    session.status === "WAITING_AGENT" ||
    session.assignedAgentId
  ) {
    const idleRef = await loadAgentIdleReferenceAt(
      session.id,
      session.status === "WAITING_AGENT" ? "WAITING_AGENT" : "AGENT_HANDLED",
    );
    if (isAgentIdleTimedOut(idleRef)) {
      try {
        session = await reopenClosedSessionToBot({
          sessionId: session.id,
          organizationId,
        });
      } catch (reopenErr) {
        console.error("whatsapp idle reopen failed", session.id, reopenErr);
      }
      await markSessionInboundRead({
        sessionId: session.id,
        organizationId,
        credentials,
      });
      await startBotConversation(session, credentials, {
        inboundBody: inbound.body,
      });
      return;
    }

    // Sigue con humano: no marcar leído (evita "visto" sin respuesta real).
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
  // Tampoco se marca leído: eso espera a que un agente abra el chat.
  if (session.status === "BOT_ACTIVE") {
    const lastOutbound = await prisma.whatsAppMessage.findFirst({
      where: { sessionId: session.id, direction: "OUTBOUND" },
      orderBy: { createdAt: "desc" },
      select: { body: true },
    });
    const ownership = await loadOutboundOwnershipTimestamps(session.id);
    if (
      !(lastOutbound && isSystemAgentNotice(lastOutbound.body)) &&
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

  await markSessionInboundRead({
    sessionId: session.id,
    organizationId,
    credentials,
  });

  try {
    // Media entrante: con bot activo/cerrado no alcanza con un ack — hay que derivar.
    if (isWhatsAppMediaType(inbound.messageType)) {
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
      await startBotConversation(session, credentials, {
        inboundBody: inbound.body,
      });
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
      // No spamear saludo si el equipo ya tiene el chat (WhatsApp Web / inbox).
      const fresh = await prisma.whatsAppChatSession.findUnique({
        where: { id: session.id },
        select: { status: true, assignedAgentId: true },
      });
      if (
        fresh &&
        (fresh.status === "AGENT_HANDLED" ||
          fresh.status === "WAITING_AGENT" ||
          fresh.assignedAgentId)
      ) {
        return;
      }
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
  const messageEchoes = extractMessageEchoes(payload);
  let processed = 0;

  for (const echo of messageEchoes) {
    const resolved = await resolveOrganizationForPhoneNumberId(
      echo.phoneNumberId,
    );
    if (!resolved) {
      console.warn(
        "whatsapp webhook: org not resolved for echo phone_number_id",
        echo.phoneNumberId,
      );
      continue;
    }

    try {
      await handleMessageEcho(
        echo,
        resolved.credentials,
        resolved.organizationId,
      );
      processed += 1;
    } catch (err) {
      console.error("whatsapp message echo", echo.waMessageId, err);
    }
  }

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
