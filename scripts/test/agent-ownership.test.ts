import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humanAgentOwnsConversation } from "../../src/features/whatsapp/lib/agent-ownership";

describe("humanAgentOwnsConversation", () => {
  it("false si nunca habló un agente", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: null,
        lastBotAt: new Date("2026-12-10T12:00:00Z"),
      }),
      false,
    );
  });

  it("true si el agente habló y el bot nunca", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: new Date("2026-12-10T12:15:00Z"),
        lastBotAt: null,
      }),
      true,
    );
  });

  it("true si el agente habló después del bot (chat iniciado/retomado por nosotros)", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: new Date("2026-12-10T12:15:00Z"),
        lastBotAt: new Date("2026-12-10T09:42:00Z"),
      }),
      true,
    );
  });

  it("false si el bot habló después (devolver al bot / reinicio)", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: new Date("2026-12-10T12:15:00Z"),
        lastBotAt: new Date("2026-12-10T12:18:00Z"),
      }),
      false,
    );
  });

  it("true si empatan en el mismo instante", () => {
    const t = new Date("2026-12-10T12:15:00Z");
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: t,
        lastBotAt: t,
      }),
      true,
    );
  });
});
