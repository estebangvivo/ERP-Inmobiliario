import type { WhatsAppMessageSenderType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { publishWhatsAppInboxEvent } from "@/features/whatsapp/lib/event-bus";
import {
  isWhatsAppMediaType,
  whatsappMediaUrl,
} from "@/features/whatsapp/lib/media";

export async function recordInboundCustomerMessage(input: {
  sessionId: string;
  organizationId: string;
  waMessageId: string;
  body: string;
  messageType: string;
  rawPayload?: unknown;
  mediaMetaId?: string | null;
  mediaMimeType?: string | null;
  mediaFileName?: string | null;
  mediaSizeBytes?: number | null;
  mediaData?: Buffer | null;
}): Promise<{ id: string; isNew: boolean }> {
  const existing = await prisma.whatsAppMessage.findUnique({
    where: { waMessageId: input.waMessageId },
    select: { id: true },
  });
  if (existing) return { id: existing.id, isNew: false };

  let message;
  try {
    message = await prisma.whatsAppMessage.create({
      data: {
        sessionId: input.sessionId,
        organizationId: input.organizationId,
        waMessageId: input.waMessageId,
        direction: "INBOUND",
        senderType: "CUSTOMER",
        body: input.body,
        messageType: input.messageType,
        rawPayload: input.rawPayload as object | undefined,
        mediaMetaId: input.mediaMetaId ?? null,
        mediaMimeType: input.mediaMimeType ?? null,
        mediaFileName: input.mediaFileName ?? null,
        mediaSizeBytes: input.mediaSizeBytes ?? null,
        mediaData: input.mediaData
          ? new Uint8Array(input.mediaData)
          : null,
      },
    });
  } catch (err) {
    // Carrera entre reintentos de Meta: otro worker ya insertó el mismo waMessageId.
    const raced = await prisma.whatsAppMessage.findUnique({
      where: { waMessageId: input.waMessageId },
      select: { id: true },
    });
    if (raced) return { id: raced.id, isNew: false };
    throw err;
  }

  const session = await prisma.whatsAppChatSession.update({
    where: { id: input.sessionId },
    data: { lastMessageAt: new Date() },
    select: {
      assignedAgentId: true,
      status: true,
      waContactName: true,
      waContactPhone: true,
    },
  });

  const notifyUserIds =
    session.status === "AGENT_HANDLED" && session.assignedAgentId
      ? [session.assignedAgentId]
      : [];

  publishWhatsAppInboxEvent({
    type: "message.created",
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    payload: {
      messageId: message.id,
      direction: "INBOUND",
      status: session.status,
      assignedAgentId: session.assignedAgentId,
      notifyUserIds,
      senderName: session.waContactName ?? session.waContactPhone,
      preview: input.body.slice(0, 160),
      href: `/whatsapp?session=${input.sessionId}`,
    },
  });

  return { id: message.id, isNew: true };
}

export async function recordOutboundBotMessage(input: {
  sessionId: string;
  organizationId: string;
  body: string;
  waMessageId?: string | null;
  messageType?: string;
}) {
  const message = await prisma.whatsAppMessage.create({
    data: {
      sessionId: input.sessionId,
      organizationId: input.organizationId,
      waMessageId: input.waMessageId ?? undefined,
      direction: "OUTBOUND",
      senderType: "BOT",
      body: input.body,
      messageType: input.messageType ?? "text",
    },
  });

  publishWhatsAppInboxEvent({
    type: "message.created",
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    payload: { messageId: message.id, direction: "OUTBOUND" },
  });

  return message;
}

export async function recordOutboundAgentMessage(input: {
  sessionId: string;
  organizationId: string;
  body: string;
  sentByUserId?: string | null;
  waMessageId?: string | null;
  messageType?: string;
  mediaMetaId?: string | null;
  mediaMimeType?: string | null;
  mediaFileName?: string | null;
  mediaSizeBytes?: number | null;
  mediaData?: Buffer | null;
}) {
  const message = await prisma.whatsAppMessage.create({
    data: {
      sessionId: input.sessionId,
      organizationId: input.organizationId,
      waMessageId: input.waMessageId ?? undefined,
      direction: "OUTBOUND",
      senderType: "AGENT",
      body: input.body,
      messageType: input.messageType ?? "text",
      sentByUserId: input.sentByUserId ?? null,
      mediaMetaId: input.mediaMetaId ?? null,
      mediaMimeType: input.mediaMimeType ?? null,
      mediaFileName: input.mediaFileName ?? null,
      mediaSizeBytes: input.mediaSizeBytes ?? null,
      mediaData: input.mediaData ? new Uint8Array(input.mediaData) : null,
    },
  });

  await prisma.whatsAppChatSession.update({
    where: { id: input.sessionId },
    data: { lastMessageAt: new Date() },
  });

  publishWhatsAppInboxEvent({
    type: "message.created",
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    payload: { messageId: message.id, direction: "OUTBOUND" },
  });

  return message;
}

const CUSTOMER_WINDOW_MS = 24 * 60 * 60 * 1000;

/** True si el cliente escribió en las últimas 24 h (ventana de texto libre de Meta). */
export async function isCustomerCareWindowOpen(sessionId: string): Promise<boolean> {
  const last = await prisma.whatsAppMessage.findFirst({
    where: {
      sessionId,
      direction: "INBOUND",
      senderType: "CUSTOMER",
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!last) return false;
  return Date.now() - last.createdAt.getTime() < CUSTOMER_WINDOW_MS;
}

export async function listSessionMessages(sessionId: string, organizationId: string) {
  // No traemos mediaData acá: se sirve on-demand por /api/media/whatsapp-messages/[id].
  return prisma.whatsAppMessage.findMany({
    where: { sessionId, organizationId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      direction: true,
      senderType: true,
      body: true,
      messageType: true,
      createdAt: true,
      mediaMimeType: true,
      mediaFileName: true,
      mediaSizeBytes: true,
      sentByUser: { select: { name: true } },
    },
  });
}

export function mapMessageRow(
  m: Awaited<ReturnType<typeof listSessionMessages>>[number],
) {
  const stored = Boolean(m.mediaSizeBytes && m.mediaSizeBytes > 0);
  // Mensajes viejos: pueden recuperarse desde rawPayload vía la API de media.
  const recoverable = !stored && isWhatsAppMediaType(m.messageType);
  const hasMedia = stored || recoverable;
  return {
    id: m.id,
    direction: m.direction,
    senderType: m.senderType as WhatsAppMessageSenderType,
    body: m.body,
    messageType: m.messageType,
    sentByUserName: m.sentByUser?.name ?? null,
    createdAt: m.createdAt.toISOString(),
    mediaUrl: hasMedia ? whatsappMediaUrl(m.id) : null,
    mediaMimeType: m.mediaMimeType,
    mediaFileName: m.mediaFileName,
    mediaSizeBytes: m.mediaSizeBytes,
    hasMedia,
  };
}
