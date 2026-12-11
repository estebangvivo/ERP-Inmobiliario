import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AGENT_IDLE_TIMEOUT_MS,
  buildAgentTakeoverMessage,
  buildAreaHandoffAskNoteMessage,
  buildWelcomeMenuIntro,
  formatMenuRowLine,
  isAgentIdleTimedOut,
  organizationBrandLine,
} from "../../src/features/whatsapp/lib/bot-copy";

describe("bot-copy", () => {
  it("arma el saludo inicial con marca", () => {
    const text = buildWelcomeMenuIntro({
      contactFirstName: "Dai",
      orgName: "Poblar",
      orgLegalName: "Soluciones Inmobiliarias",
    });
    assert.match(text, /¡Hola Dai!/);
    assert.match(text, /"Poblar" Soluciones Inmobiliarias/);
    assert.match(text, /¿En qué podemos ayudarte hoy\?/);
  });

  it("arma derivación + pedido de nota", () => {
    const text = buildAreaHandoffAskNoteMessage("Caja");
    assert.match(text, /área de Caja/);
    assert.match(text, /Contanos brevemente/);
  });

  it("arma el aviso cuando toma el agente", () => {
    const text = buildAgentTakeoverMessage({
      agentName: "Cecilia López",
      areaName: "Obras y mantenimiento",
      orgName: "Poblar",
    });
    assert.equal(
      text,
      "😃Te atiende Cecilia del área de Obras y mantenimiento de Poblar.\n¿En qué puedo serte útil?",
    );
  });

  it("formatea filas del menú con paréntesis", () => {
    assert.equal(
      formatMenuRowLine(1, "Caja", "pagos, comprobantes"),
      "1. Caja (pagos, comprobantes)",
    );
  });

  it("marca idle tras 1 hora", () => {
    const now = Date.parse("2026-12-11T16:40:00-03:00");
    const last = new Date(now - AGENT_IDLE_TIMEOUT_MS - 1000);
    assert.equal(isAgentIdleTimedOut(last, now), true);
    assert.equal(
      isAgentIdleTimedOut(new Date(now - AGENT_IDLE_TIMEOUT_MS + 60_000), now),
      false,
    );
    assert.equal(isAgentIdleTimedOut(null, now), true);
  });

  it("brand line con legalName", () => {
    assert.equal(
      organizationBrandLine({
        name: "Poblar",
        legalName: "Soluciones Inmobiliarias",
      }),
      `"Poblar" Soluciones Inmobiliarias`,
    );
  });
});
