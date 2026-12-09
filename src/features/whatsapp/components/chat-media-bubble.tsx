"use client";

import { Download } from "lucide-react";
import { cn } from "@/lib/utils";

export type ChatMediaBubbleProps = {
  outbound?: boolean;
  body?: string;
  messageType?: string | null;
  mediaUrl?: string | null;
  mediaMimeType?: string | null;
  mediaFileName?: string | null;
  mediaSizeBytes?: number | null;
  hasMedia?: boolean;
  /** Si aún no está persistido, el link intenta recuperar/descargar. */
  recoverHint?: boolean;
};

function formatBytes(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatMediaBubble({
  outbound = false,
  messageType,
  mediaUrl,
  mediaMimeType,
  mediaFileName,
  mediaSizeBytes,
  hasMedia,
  recoverHint,
}: ChatMediaBubbleProps) {
  if (!hasMedia || !mediaUrl) {
    if (
      messageType === "image" ||
      messageType === "video" ||
      messageType === "audio" ||
      messageType === "document" ||
      messageType === "sticker"
    ) {
      return (
        <p className="mb-1 text-xs opacity-80">
          Archivo recibido, pero no se pudo guardar para descarga.
        </p>
      );
    }
    return null;
  }

  const mime =
    mediaMimeType ??
    (messageType === "image"
      ? "image/jpeg"
      : messageType === "video"
        ? "video/mp4"
        : messageType === "audio"
          ? "audio/ogg"
          : messageType === "sticker"
            ? "image/webp"
            : "");
  const stored = Boolean(mediaSizeBytes && mediaSizeBytes > 0);
  const downloadUrl = `${mediaUrl}?download=1`;
  const sizeLabel = formatBytes(mediaSizeBytes);
  const linkClass = outbound
    ? "text-[var(--primary-foreground)] underline underline-offset-2"
    : "text-[var(--primary)] underline underline-offset-2";

  return (
    <div className="mb-2 space-y-2">
      {stored && mime.startsWith("image/") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={mediaUrl}
          alt={mediaFileName ?? "Imagen"}
          className="max-h-72 w-full rounded-md object-contain bg-black/5"
        />
      ) : null}
      {stored && mime.startsWith("video/") ? (
        <video
          src={mediaUrl}
          controls
          preload="metadata"
          className="max-h-72 w-full rounded-md bg-black/80"
        />
      ) : null}
      {stored && mime.startsWith("audio/") ? (
        <audio src={mediaUrl} controls preload="metadata" className="w-full" />
      ) : null}
      {!stored ||
      (!mime.startsWith("image/") &&
        !mime.startsWith("video/") &&
        !mime.startsWith("audio/")) ? (
        <p className="text-xs opacity-80">
          {mediaFileName ?? (stored ? "Documento adjunto" : "Archivo")}
          {sizeLabel ? ` · ${sizeLabel}` : ""}
          {recoverHint && !stored ? " · se intentará recuperar al descargar" : ""}
        </p>
      ) : null}
      <a
        href={downloadUrl}
        download={mediaFileName ?? undefined}
        className={cn(
          "inline-flex items-center gap-1 text-xs font-medium",
          linkClass,
        )}
      >
        <Download className="h-3.5 w-3.5" />
        {stored ? "Descargar" : "Recuperar y descargar"}
        {mediaFileName ? ` (${mediaFileName})` : ""}
      </a>
    </div>
  );
}
