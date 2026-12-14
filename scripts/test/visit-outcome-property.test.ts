import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextPropertyStatusForVisitOutcome } from "../../src/features/visits/lib/visit-outcome-property";

describe("nextPropertyStatusForVisitOutcome", () => {
  it("pasa AVAILABLE → RESERVED al marcar alquiler o venta", () => {
    assert.equal(
      nextPropertyStatusForVisitOutcome({
        currentStatus: "AVAILABLE",
        outcome: "RENTAL",
        hasOtherVisitBusiness: false,
        hasOtherSaleReservation: false,
      }),
      "RESERVED",
    );
    assert.equal(
      nextPropertyStatusForVisitOutcome({
        currentStatus: "AVAILABLE",
        outcome: "SALE",
        hasOtherVisitBusiness: false,
        hasOtherSaleReservation: false,
      }),
      "RESERVED",
    );
  });

  it("no pisa RENTED ni SOLD", () => {
    assert.equal(
      nextPropertyStatusForVisitOutcome({
        currentStatus: "RENTED",
        outcome: "RENTAL",
        hasOtherVisitBusiness: false,
        hasOtherSaleReservation: false,
      }),
      null,
    );
    assert.equal(
      nextPropertyStatusForVisitOutcome({
        currentStatus: "SOLD",
        outcome: "SALE",
        hasOtherVisitBusiness: false,
        hasOtherSaleReservation: false,
      }),
      null,
    );
  });

  it("al quitar el resultado libera RESERVED → AVAILABLE", () => {
    assert.equal(
      nextPropertyStatusForVisitOutcome({
        currentStatus: "RESERVED",
        outcome: null,
        hasOtherVisitBusiness: false,
        hasOtherSaleReservation: false,
      }),
      "AVAILABLE",
    );
  });

  it("no libera si hay otra reserva (visita o venta)", () => {
    assert.equal(
      nextPropertyStatusForVisitOutcome({
        currentStatus: "RESERVED",
        outcome: null,
        hasOtherVisitBusiness: true,
        hasOtherSaleReservation: false,
      }),
      null,
    );
    assert.equal(
      nextPropertyStatusForVisitOutcome({
        currentStatus: "RESERVED",
        outcome: null,
        hasOtherVisitBusiness: false,
        hasOtherSaleReservation: true,
      }),
      null,
    );
  });
});
