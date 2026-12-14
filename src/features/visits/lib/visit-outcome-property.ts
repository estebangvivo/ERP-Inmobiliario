import type { PropertyStatus, VisitOutcome } from "@prisma/client";

/** Estados desde los que una visita con negocio puede pasar a Reservada. */
export const VISIT_RESERVABLE_STATUSES: PropertyStatus[] = ["AVAILABLE"];

/**
 * Decide el status de la propiedad al marcar/desmarcar el resultado de una visita.
 * - Con negocio (alquiler/venta): AVAILABLE → RESERVED
 * - Al quitar el resultado: RESERVED → AVAILABLE si no hay otro motivo de reserva
 */
export function nextPropertyStatusForVisitOutcome(input: {
  currentStatus: PropertyStatus;
  outcome: VisitOutcome | null;
  hasOtherVisitBusiness: boolean;
  hasOtherSaleReservation: boolean;
}): PropertyStatus | null {
  const { currentStatus, outcome, hasOtherVisitBusiness, hasOtherSaleReservation } =
    input;

  if (outcome === "RENTAL" || outcome === "SALE") {
    if (VISIT_RESERVABLE_STATUSES.includes(currentStatus)) {
      return "RESERVED";
    }
    return null;
  }

  // outcome null → liberar solo si estaba reservada y no hay otra reserva
  if (currentStatus !== "RESERVED") return null;
  if (hasOtherVisitBusiness || hasOtherSaleReservation) return null;
  return "AVAILABLE";
}
