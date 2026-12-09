import { prisma } from "@/lib/prisma";
import { getOrganizationWhatsAppConfig } from "@/features/whatsapp/lib/config";
import { downloadWhatsAppMedia } from "@/features/whatsapp/lib/meta-client";
import {
  buildMediaBody,
  defaultMediaFileName,
  extractMediaFromWebhookMessage,
  isWhatsAppMediaType,
} from "@/features/whatsapp/lib/media";

type RecoverResult = {
  id: string;
  recovered: boolean;
  reason?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * Intenta bajar y persistir media de mensajes viejos usando el ID
 * guardado en rawPayload (Meta suele conservarlo varios días).
 */
export async function recoverWhatsAppMessageMedia(input: {
  messageId: string;
  organizationId: string;
}): Promise<RecoverResult> {
  const message = await prisma.whatsAppMessage.findFirst({
    where: {
      id: input.messageId,
      organizationId: input.organizationId,
    },
    select: {
      id: true,
      messageType: true,
      waMessageId: true,
      body: true,
      rawPayload: true,
      mediaMetaId: true,
      mediaMimeType: true,
      mediaFileName: true,
      mediaSizeBytes: true,
      mediaData: true,
    },
  });

  if (!message) {
    return { id: input.messageId, recovered: false, reason: "not_found" };
  }
  if (message.mediaData && message.mediaData.length > 0) {
    return { id: message.id, recovered: true, reason: "already_stored" };
  }
  if (!isWhatsAppMediaType(message.messageType)) {
    return { id: message.id, recovered: false, reason: "not_media" };
  }

  const raw = asRecord(message.rawPayload);
  const fromRaw = raw
    ? extractMediaFromWebhookMessage(message.messageType, raw)
    : null;
  const mediaId = message.mediaMetaId?.trim() || fromRaw?.mediaId;
  if (!mediaId) {
    return { id: message.id, recovered: false, reason: "missing_media_id" };
  }

  const credentials = await getOrganizationWhatsAppConfig(input.organizationId);
  if (!credentials) {
    return { id: message.id, recovered: false, reason: "whatsapp_not_configured" };
  }

  try {
    const downloaded = await downloadWhatsAppMedia(credentials, mediaId);
    const mimeType =
      downloaded.mimeType ||
      fromRaw?.mimeType ||
      message.mediaMimeType ||
      null;
    const fileName = defaultMediaFileName({
      type: message.messageType,
      mimeType,
      fileName: fromRaw?.fileName || message.mediaFileName,
      messageId: message.waMessageId ?? message.id,
    });
    const nicerBody = buildMediaBody({
      type: message.messageType,
      caption: fromRaw?.caption,
      fileName: fromRaw?.fileName || fileName,
      voice: fromRaw?.voice,
    });
    const body =
      message.body.startsWith("[") || !message.body.trim()
        ? nicerBody
        : message.body;

    await prisma.whatsAppMessage.update({
      where: { id: message.id },
      data: {
        body,
        mediaMetaId: mediaId,
        mediaMimeType: mimeType,
        mediaFileName: fileName,
        mediaSizeBytes: downloaded.fileSize,
        mediaData: new Uint8Array(downloaded.buffer),
      },
    });

    return { id: message.id, recovered: true };
  } catch (err) {
    console.warn("whatsapp media recovery failed", message.id, mediaId, err);
    await prisma.whatsAppMessage.update({
      where: { id: message.id },
      data: {
        mediaMetaId: mediaId,
        mediaMimeType: fromRaw?.mimeType || message.mediaMimeType,
        mediaFileName:
          fromRaw?.fileName ||
          message.mediaFileName ||
          defaultMediaFileName({
            type: message.messageType,
            mimeType: fromRaw?.mimeType,
            messageId: message.waMessageId ?? message.id,
          }),
      },
    });
    return {
      id: message.id,
      recovered: false,
      reason: err instanceof Error ? err.message : "download_failed",
    };
  }
}

/** Recupera media faltante de un hilo (p. ej. al abrirlo en el inbox). */
export async function recoverMissingMediaForSession(input: {
  sessionId: string;
  organizationId: string;
  limit?: number;
}): Promise<{ attempted: number; recovered: number }> {
  const rows = await prisma.whatsAppMessage.findMany({
    where: {
      sessionId: input.sessionId,
      organizationId: input.organizationId,
      messageType: { in: ["image", "video", "audio", "document", "sticker"] },
      OR: [{ mediaData: null }, { mediaSizeBytes: null }, { mediaSizeBytes: 0 }],
    },
    orderBy: { createdAt: "desc" },
    take: input.limit ?? 30,
    select: { id: true },
  });

  let recovered = 0;
  for (const row of rows) {
    const result = await recoverWhatsAppMessageMedia({
      messageId: row.id,
      organizationId: input.organizationId,
    });
    if (result.recovered && result.reason !== "already_stored") {
      recovered += 1;
    }
  }

  return { attempted: rows.length, recovered };
}
