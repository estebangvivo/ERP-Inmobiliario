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

export function deskMediaUrl(messageId: string): string {
  return `/api/media/desk-messages/${messageId}`;
}

export type OutboundAttachmentKind = "image" | "video" | "audio" | "document";

const IMAGE_MAX = 5 * 1024 * 1024;
const AV_MAX = 16 * 1024 * 1024;
const DOC_MAX = 20 * 1024 * 1024;

export function mimeToOutboundKind(mimeType: string): OutboundAttachmentKind {
  const mime = mimeType.toLowerCase().split(";")[0]?.trim() || "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

export function maxBytesForKind(kind: OutboundAttachmentKind): number {
  switch (kind) {
    case "image":
      return IMAGE_MAX;
    case "video":
    case "audio":
      return AV_MAX;
    default:
      return DOC_MAX;
  }
}

export function isAllowedAttachmentMime(mimeType: string): boolean {
  const mime = mimeType.toLowerCase().split(";")[0]?.trim() || "";
  if (!mime) return false;
  if (mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png") {
    return true;
  }
  // Pegar captura en Windows/mac a veces da image/webp o image/gif: lo mandamos como documento si hace falta.
  if (mime.startsWith("image/")) return true;
  if (mime.startsWith("video/")) return true;
  if (mime.startsWith("audio/")) return true;
  if (
    mime === "application/pdf" ||
    mime === "text/plain" ||
    mime === "application/msword" ||
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime === "application/vnd.ms-excel" ||
    mime ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mime === "application/vnd.ms-powerpoint" ||
    mime ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return true;
  }
  return false;
}

/** Meta solo acepta jpeg/png como image; el resto de imágenes va como document. */
export function whatsappSendKindForMime(mimeType: string): OutboundAttachmentKind {
  const mime = mimeType.toLowerCase().split(";")[0]?.trim() || "";
  if (mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png") {
    return "image";
  }
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

export function validateAttachmentFile(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; kind: OutboundAttachmentKind } | { ok: false; error: string } {
  const mime = file.type || "application/octet-stream";
  if (!isAllowedAttachmentMime(mime) && !file.name) {
    return { ok: false, error: `Tipo no permitido: ${mime || file.name}` };
  }
  if (!isAllowedAttachmentMime(mime)) {
    // Permitir por extensión común si el browser no manda mime.
    const lower = file.name.toLowerCase();
    const okExt =
      /\.(jpe?g|png|gif|webp|mp4|mov|3gp|mp3|m4a|ogg|aac|pdf|txt|docx?|xlsx?|pptx?)$/i.test(
        lower,
      );
    if (!okExt) {
      return { ok: false, error: `Tipo no permitido: ${file.name || mime}` };
    }
  }
  const kind = mimeToOutboundKind(mime);
  const max = maxBytesForKind(kind);
  if (file.size <= 0) {
    return { ok: false, error: "El archivo está vacío." };
  }
  if (file.size > max) {
    return {
      ok: false,
      error: `${file.name || "Archivo"} supera el límite de ${Math.round(max / (1024 * 1024))}MB.`,
    };
  }
  return { ok: true, kind };
}

export const ATTACHMENT_ACCEPT =
  "image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt";
