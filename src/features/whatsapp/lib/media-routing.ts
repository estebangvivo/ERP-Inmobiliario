import { normalizeWhatsAppMatchText } from "@/features/whatsapp/lib/areas";

export type MediaHandoffHint = {
  /** Texto para matchear contra áreas del ABM (caption, nombre, keywords). */
  matchText: string;
  /** Nota visible para el equipo en la bandeja. */
  areaNote: string;
  /** Preferir Caja / cobros (comprobantes, transferencias). */
  preferCash: boolean;
};

const PAYMENT_RE =
  /\b(transferenc\w*|comprobante\w*|pago\w*|pagaste|pague|deposito\w*|dep[oó]sito\w*|cbu|cvu|alias|recibo\w*|factura\w*|cobr\w*|mercado\s*pago|\bmp\b|ars|usd|\$)\b/i;

const WORKS_RE =
  /\b(obra\w*|rotura\w*|romp\w*|roto|arreglo\w*|plomer\w*|electric\w*|gasista|humedad|pintura|mantenimiento|reparac\w*|canilla|vidrio|puerta)\b/i;

/**
 * Clasifica un archivo entrante para decidir a qué área derivar.
 * Sin OCR: usa caption, nombre de archivo y tipo de mensaje.
 * Imágenes/documentos sin texto suelen ser comprobantes → preferir Caja.
 */
export function classifyInboundMediaForHandoff(input: {
  messageType: string;
  caption?: string | null;
  fileName?: string | null;
}): MediaHandoffHint {
  const caption = input.caption?.trim() || "";
  const fileName = input.fileName?.trim() || "";
  const type = input.messageType.toLowerCase();
  const blob = normalizeWhatsAppMatchText(`${caption} ${fileName}`);

  const preferCash =
    PAYMENT_RE.test(blob) ||
    ((type === "image" || type === "document") && !caption);

  const typeLabel =
    type === "image"
      ? "imagen"
      : type === "document"
        ? "documento"
        : type === "audio"
          ? "audio"
          : type === "video"
            ? "video"
            : type === "sticker"
              ? "sticker"
              : "archivo";

  const matchParts = [
    caption,
    preferCash ? "caja pagos cobros transferencia comprobante" : "",
    WORKS_RE.test(blob) ? "obras mantenimiento reparacion" : "",
  ].filter(Boolean);

  const areaNote = caption
    ? `[Archivo: ${typeLabel}] ${caption}`
    : preferCash
      ? `[Archivo: ${typeLabel}] Posible comprobante de pago / transferencia`
      : `[Archivo: ${typeLabel}] El cliente envió un archivo`;

  return {
    matchText: matchParts.join(" ").trim() || typeLabel,
    areaNote,
    preferCash,
  };
}
