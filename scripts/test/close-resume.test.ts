import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CLOSE_CHAT_NOTICE,
  closedChatMayResumeBot,
  isCloseChatNotice,
  isSystemAgentNotice,
} from "../../src/features/whatsapp/lib/close-resume";

describe("close-resume", () => {
  it("reconoce el aviso de cierre", () => {
    assert.equal(isCloseChatNotice(CLOSE_CHAT_NOTICE), true);
    assert.equal(isSystemAgentNotice(CLOSE_CHAT_NOTICE), true);
    assert.equal(isCloseChatNotice("Hola"), false);
  });

  it("el mismo día el bot no retoma", () => {
    const closedAt = new Date("2026-12-20T16:04:00-03:00");
    const laterSameDay = new Date("2026-12-20T21:10:00-03:00");
    assert.equal(closedChatMayResumeBot(closedAt, laterSameDay), false);
  });

  it("al día siguiente el bot retoma", () => {
    const closedAt = new Date("2026-12-20T16:04:00-03:00");
    const nextMorning = new Date("2026-12-21T09:00:00-03:00");
    assert.equal(closedChatMayResumeBot(closedAt, nextMorning), true);
  });

  it("sin fecha de cierre no deja el chat mudo", () => {
    assert.equal(closedChatMayResumeBot(null), true);
  });
});
