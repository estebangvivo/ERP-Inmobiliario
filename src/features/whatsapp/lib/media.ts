export const WHATSAPP_MEDIA_TYPES = [
  "image",
  "video",
  "audio",
  "document",
  "sticker",
] as const;

export type WhatsAppMediaType = (typeof WHATSAPP_MEDIA_TYPES)[number];

export type ExtractedWhatsAppMedia = {
  mediaId: string;
  mimeType?: string;
  fileName?: string;
  caption?: string;
  voice?: boolean;
};

type MediaPayload = {
  id?: string;
  mime_type?: string;
  caption?: string;
  filename?: string;
  voice?: boolean;
};

export function isWhatsAppMediaType(type: string): type is WhatsAppMediaType {
  return (WHATSAPP_MEDIA_TYPES as readonly string[]).includes(type);
}

export function mediaLabel(type: string, voice?: boolean): string {
  switch (type) {
    case "image":
      return "📷 Foto";
    case "video":
      return "🎬 Video";
    case "audio":
      return voice ? "🎙️ Nota de voz" : "🎧 Audio";
    case "document":
      return "📄 Documento";
    case "sticker":
      return "Sticker";
    default:
      return "Archivo";
  }
}

export function buildMediaBody(input: {
  type: string;
  caption?: string;
  fileName?: string;
  voice?: boolean;
}): string {
  const label = mediaLabel(input.type, input.voice);
  const caption = input.caption?.trim();
  if (caption) return `${label}\n${caption}`;
  if (input.type === "document" && input.fileName?.trim()) {
    return `${label}: ${input.fileName.trim()}`;
  }
  return label;
}

export function extractMediaFromWebhookMessage(
  type: string,
  msg: Record<string, unknown>,
): ExtractedWhatsAppMedia | null {
  if (!isWhatsAppMediaType(type)) return null;
  const payload = msg[type] as MediaPayload | undefined;
  const mediaId = payload?.id?.trim();
  if (!mediaId) return null;
  return {
    mediaId,
    mimeType: payload?.mime_type?.trim() || undefined,
    fileName: payload?.filename?.trim() || undefined,
    caption: payload?.caption?.trim() || undefined,
    voice: Boolean(payload?.voice),
  };
}

export function defaultMediaFileName(input: {
  type: string;
  mimeType?: string | null;
  fileName?: string | null;
  messageId: string;
}): string {
  if (input.fileName?.trim()) return input.fileName.trim();
  const extFromMime = input.mimeType?.split("/")[1]?.split(";")[0]?.trim();
  const fallbackExt =
    input.type === "image"
      ? "jpg"
      : input.type === "video"
        ? "mp4"
        : input.type === "audio"
          ? "ogg"
          : input.type === "sticker"
            ? "webp"
            : "bin";
  const ext = (extFromMime || fallbackExt).replace(/[^a-z0-9]/gi, "") || "bin";
  return `whatsapp-${input.type}-${input.messageId.slice(-8)}.${ext}`;
}

export function whatsappMediaUrl(messageId: string): string {
  return `/api/media/whatsapp-messages/${messageId}`;
}
