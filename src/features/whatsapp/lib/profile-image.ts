import { readFile } from "node:fs/promises";
import {
  WHATSAPP_PROFILE_IMAGE_PUBLIC_PATH,
  whatsappProfileImageAbsolutePath,
} from "@/features/whatsapp/lib/profile-brand";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Convierte cualquier imagen legible por sharp a JPEG cuadrado para Meta. */
export async function toWhatsAppProfileJpeg(
  input: Buffer,
): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(input)
    .rotate()
    .resize(1024, 1024, { fit: "cover" })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}

async function readBundledProfileImage(): Promise<Buffer> {
  try {
    return await readFile(whatsappProfileImageAbsolutePath());
  } catch {
    const origin = (
      process.env.NEXT_PUBLIC_APP_URL ??
      process.env.APP_URL ??
      ""
    ).replace(/\/$/, "");
    if (!origin) {
      throw new Error(
        "No se encontró la foto del Asistente en el servidor. Subí un JPG desde el formulario.",
      );
    }
    const res = await fetch(`${origin}${WHATSAPP_PROFILE_IMAGE_PUBLIC_PATH}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(
        "No se pudo leer la foto del Asistente. Subí un JPG desde el formulario.",
      );
    }
    return Buffer.from(await res.arrayBuffer());
  }
}

export async function loadProfileJpegBuffer(
  uploaded?: Buffer | null,
): Promise<Buffer> {
  const source = uploaded?.byteLength
    ? uploaded
    : await readBundledProfileImage();
  if (source.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error("La imagen supera el máximo de 5 MB.");
  }
  return toWhatsAppProfileJpeg(source);
}
