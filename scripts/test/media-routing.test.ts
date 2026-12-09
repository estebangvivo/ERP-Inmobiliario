import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyInboundMediaForHandoff } from "../../src/features/whatsapp/lib/media-routing";

describe("classifyInboundMediaForHandoff", () => {
  it("marca preferCash en imagen sin caption (posible comprobante)", () => {
    const hint = classifyInboundMediaForHandoff({
      messageType: "image",
      caption: null,
      fileName: "IMG_1234.jpg",
    });
    assert.equal(hint.preferCash, true);
    assert.match(hint.areaNote, /comprobante|pago|transferencia/i);
  });

  it("detecta transferencia por caption", () => {
    const hint = classifyInboundMediaForHandoff({
      messageType: "image",
      caption: "Te paso el comprobante de la transferencia",
      fileName: null,
    });
    assert.equal(hint.preferCash, true);
    assert.match(hint.matchText, /caja|pago|transfer/i);
  });

  it("no fuerza Caja en sticker sin texto", () => {
    const hint = classifyInboundMediaForHandoff({
      messageType: "sticker",
      caption: null,
      fileName: null,
    });
    assert.equal(hint.preferCash, false);
  });

  it("usa caption de obras sin forzar Caja", () => {
    const hint = classifyInboundMediaForHandoff({
      messageType: "image",
      caption: "Se rompió la canilla de la cocina",
      fileName: null,
    });
    assert.equal(hint.preferCash, false);
    assert.match(hint.matchText, /obra|mantenimiento|reparacion/i);
  });
});
