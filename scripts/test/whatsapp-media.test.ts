import assert from "node:assert/strict";
import {
  buildMediaBody,
  defaultMediaFileName,
  extractMediaFromWebhookMessage,
  isWhatsAppMediaType,
  mediaLabel,
  whatsappMediaUrl,
} from "../../src/features/whatsapp/lib/media";

assert.equal(isWhatsAppMediaType("image"), true);
assert.equal(isWhatsAppMediaType("text"), false);
assert.equal(mediaLabel("audio", true), "🎙️ Nota de voz");
assert.equal(
  buildMediaBody({ type: "image", caption: "Fachada" }),
  "📷 Foto\nFachada",
);
assert.equal(
  buildMediaBody({ type: "document", fileName: "contrato.pdf" }),
  "📄 Documento: contrato.pdf",
);

const extracted = extractMediaFromWebhookMessage("video", {
  video: {
    id: "media-123",
    mime_type: "video/mp4",
    caption: "Tour",
  },
});
assert.deepEqual(extracted, {
  mediaId: "media-123",
  mimeType: "video/mp4",
  fileName: undefined,
  caption: "Tour",
  voice: false,
});

assert.equal(
  defaultMediaFileName({
    type: "audio",
    mimeType: "audio/ogg; codecs=opus",
    messageId: "wamid.ABCDEFGH",
  }),
  "whatsapp-audio-ABCDEFGH.ogg",
);
assert.equal(whatsappMediaUrl("msg1"), "/api/media/whatsapp-messages/msg1");

console.log("whatsapp-media.test.ts OK");
