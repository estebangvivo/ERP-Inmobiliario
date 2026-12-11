/**
 * Sincroniza foto de perfil + solicita nombre visible vía Cloud API.
 *
 * Uso (con token permanente de Meta):
 *   META_WA_TOKEN=... PHONE_NUMBER_ID=... VERIFY_TOKEN=... \
 *   META_APP_ID=... npx tsx scripts/sync-whatsapp-profile.ts
 *
 * Opcional: DISPLAY_NAME="Poblar Soluciones Inmobiliarias"
 */
import { getEnvWhatsAppConfig } from "../src/features/whatsapp/lib/config";
import {
  getWhatsAppDisplayNameStatus,
  requestWhatsAppDisplayName,
  updateWhatsAppBusinessProfilePicture,
  uploadWhatsAppProfilePictureHandle,
} from "../src/features/whatsapp/lib/meta-client";
import { WHATSAPP_DISPLAY_NAME } from "../src/features/whatsapp/lib/profile-brand";
import { loadProfileJpegBuffer } from "../src/features/whatsapp/lib/profile-image";

async function main() {
  const credentials = getEnvWhatsAppConfig();
  if (!credentials) {
    throw new Error(
      "Faltan META_WA_TOKEN, PHONE_NUMBER_ID y VERIFY_TOKEN en el entorno.",
    );
  }

  const displayName =
    process.env.DISPLAY_NAME?.trim() || WHATSAPP_DISPLAY_NAME;
  const skipPicture = process.env.SKIP_PICTURE === "1";
  const skipName = process.env.SKIP_NAME === "1";

  if (!skipPicture) {
    const buffer = await loadProfileJpegBuffer(null);
    console.log(`Subiendo foto JPEG (${buffer.byteLength} bytes)…`);
    const handle = await uploadWhatsAppProfilePictureHandle({
      credentials,
      buffer,
      mimeType: "image/jpeg",
      fileName: "poblar-asistente-profile.jpg",
      metaAppId: process.env.META_APP_ID,
    });
    await updateWhatsAppBusinessProfilePicture({
      credentials,
      profilePictureHandle: handle,
    });
    console.log("Foto de perfil actualizada.");
  }

  if (!skipName) {
    console.log(`Solicitando nombre visible: ${displayName}`);
    await requestWhatsAppDisplayName({ credentials, displayName });
    const status = await getWhatsAppDisplayNameStatus(credentials);
    console.log("Estado del nombre:", status);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
