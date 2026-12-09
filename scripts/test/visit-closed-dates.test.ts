import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generateVisitSlots,
  isValidVisitSlot,
  isVisitDateClosed,
  normalizeVisitSchedule,
} from "../../src/lib/visit-slots";

describe("días no laborables", () => {
  it("isVisitDateClosed respeta closedDates", () => {
    const config = normalizeVisitSchedule({
      closedDates: ["2026-12-25"],
      enabledHolidays: ["00-00"],
    });
    assert.equal(isVisitDateClosed("2026-12-25", config), true);
    assert.equal(isVisitDateClosed("2026-12-26", config), false);
  });

  it("generateVisitSlots omite días cerrados", () => {
    const from = new Date("2026-12-09T12:00:00.000Z");
    const slots = generateVisitSlots(from, 20, {
      weekdays: [1, 2, 3, 4, 5],
      hourStart: 9,
      hourEnd: 12,
      slotMinutes: 60,
      closedDates: ["2026-12-11"],
      enabledHolidays: ["00-00"],
    });
    assert.ok(slots.every((s) => s.dateKey !== "2026-12-11"));
  });

  it("isValidVisitSlot rechaza un día cerrado", () => {
    // 2026-12-11 es viernes; 12:00 ART = 15:00 UTC
    const startsAt = new Date("2026-12-11T15:00:00.000Z");
    const ok = isValidVisitSlot(startsAt, new Date("2026-12-01T00:00:00.000Z"), {
      weekdays: [1, 2, 3, 4, 5],
      hourStart: 9,
      hourEnd: 16,
      slotMinutes: 60,
      closedDates: ["2026-12-11"],
      enabledHolidays: ["00-00"],
    });
    assert.equal(ok, false);
  });
});
