export const DEFAULT_OFFER_NOTES =
  "La compradora asume los costos de escritura y honorarios inmobiliarios (6%)";

export const OFFER_REJECTION_PRESETS = [
  "Precio",
  "Lugar",
  "Estado del inmueble",
  "Forma de pago",
] as const;

export function joinPeople(names: string[]): string {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  return clean.join(" – ");
}

export function ownerPhoneLine(
  owners: Array<{ name: string; phone: string | null; phone2: string | null }>,
): string {
  return owners
    .map((owner) => {
      const phones = [owner.phone, owner.phone2].filter(Boolean).join(" / ");
      if (!phones) return "";
      const firstName = owner.name.trim().split(/\s+/)[0] ?? "";
      return owners.length > 1 && firstName ? `${phones} (${firstName})` : phones;
    })
    .filter(Boolean)
    .join(" – ");
}

export function formatOfferAmount(amount: string | number, currency: string): string {
  const value = Number(amount);
  const formatted = new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
  return `${currency} ${formatted}`;
}
