import path from "node:path";

/** Nombre visible solicitado en WhatsApp Business. */
export const WHATSAPP_DISPLAY_NAME = "Poblar Soluciones Inmobiliarias";

/** Marca corta del bot / organización. */
export const ORG_BRAND_NAME = "Poblar";

/** Línea legal que acompaña la marca en el saludo del bot. */
export const ORG_BRAND_LEGAL_NAME = "Soluciones Inmobiliarias";

/**
 * Foto de perfil empaquetada (JPEG: Meta rechaza PNG en el perfil de WhatsApp).
 */
export const WHATSAPP_PROFILE_IMAGE_RELATIVE =
  "public/whatsapp/poblar-asistente-profile.jpg";

/** Ruta pública servida por Next. */
export const WHATSAPP_PROFILE_IMAGE_PUBLIC_PATH =
  "/whatsapp/poblar-asistente-profile.jpg";

export function whatsappProfileImageAbsolutePath(
  cwd = process.cwd(),
): string {
  return path.join(cwd, WHATSAPP_PROFILE_IMAGE_RELATIVE);
}
