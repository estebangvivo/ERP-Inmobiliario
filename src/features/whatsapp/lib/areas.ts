import type { WhatsAppAgentArea } from "@prisma/client";

export const WHATSAPP_AGENT_AREAS: WhatsAppAgentArea[] = [
  "SALES_RENTALS",
  "WORKS",
  "CONTRACTS",
  "CASH",
];

export const WHATSAPP_AGENT_AREA_LABELS: Record<WhatsAppAgentArea, string> = {
  SALES_RENTALS: "Ventas / Alquileres",
  WORKS: "Obras",
  CONTRACTS: "Contratos",
  CASH: "Caja",
};

export const AREA_MENU_ROWS: Array<{
  id: string;
  area: WhatsAppAgentArea;
  title: string;
  description: string;
}> = [
  {
    id: "area_sales_rentals",
    area: "SALES_RENTALS",
    title: "Ventas / Alquileres",
    description: "Comprar, alquilar o tasar",
  },
  {
    id: "area_works",
    area: "WORKS",
    title: "Obras",
    description: "Mantenimiento y reparaciones",
  },
  {
    id: "area_contracts",
    area: "CONTRACTS",
    title: "Contratos",
    description: "Consultas de contrato",
  },
  {
    id: "area_cash",
    area: "CASH",
    title: "Caja",
    description: "Pagos y cobros",
  },
];

export function areaFromButtonId(id: string): WhatsAppAgentArea | null {
  const row = AREA_MENU_ROWS.find((r) => r.id === id);
  return row?.area ?? null;
}

export function isWhatsAppAgentArea(value: string): value is WhatsAppAgentArea {
  return (WHATSAPP_AGENT_AREAS as string[]).includes(value);
}

/** Normaliza texto para matching (minúsculas, sin tildes). */
export function normalizeWhatsAppMatchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

/**
 * Detecta área por palabras completas (evita falsos positivos:
 * p. ej. "cobranzas" no debe matchear "obra").
 */
export function matchAreaFromFreeText(
  text: string,
): WhatsAppAgentArea | null {
  const t = normalizeWhatsAppMatchText(text);
  if (!t) return null;

  // Más específico primero: cobros/caja antes que obras.
  if (
    /\b(cobranzas?|cobros?|pagos?|caja|facturas?|recibos?)\b/.test(t)
  ) {
    return "CASH";
  }
  if (
    /\b(obras?|mantenimiento|reparacion(?:es)?|plomeria|electricidad|rotura)\b/.test(
      t,
    )
  ) {
    return "WORKS";
  }
  if (/\b(contratos?|rescision|garantia)\b/.test(t)) {
    return "CONTRACTS";
  }
  if (
    /\b(ventas?|alquiler(?:es)?|comprar|tasar|tasacion|inmueble|propiedad)\b/.test(
      t,
    )
  ) {
    return "SALES_RENTALS";
  }
  return null;
}

export function matchSalesIntentFromFreeText(
  text: string,
): "BUY" | "RENT" | "APPRAISE" | null {
  const t = normalizeWhatsAppMatchText(text);
  if (!t) return null;
  if (/\b(comprar|compra)\b/.test(t)) return "BUY";
  if (/\b(alquilar|alquiler(?:es)?)\b/.test(t)) return "RENT";
  if (/\b(tasar|tasacion|valuar|valuacion)\b/.test(t)) return "APPRAISE";
  return null;
}

/**
 * Interpreta respuestas tipo "3", "3.", "3️⃣", "opcion 2" para menús numerados.
 * Devuelve el índice 1-based o null.
 */
export function parseMenuChoiceNumber(
  text: string,
  maxOptions: number,
): number | null {
  if (maxOptions < 1) return null;
  const raw = text.trim();
  if (!raw) return null;

  const emoji = raw.match(/([1-9])\uFE0F?\u20E3/);
  if (emoji?.[1]) {
    const n = Number(emoji[1]);
    return n >= 1 && n <= maxOptions ? n : null;
  }

  const normalized = normalizeWhatsAppMatchText(raw);
  const explicit = normalized.match(
    /^(?:opcion(?:\s+n(?:umero|ro|\.?))?\s*|n(?:umero|ro|\.?)\s*)?([1-9])(?:\s*[.)\-:】]|\s+|$)/i,
  );
  if (explicit?.[1]) {
    const n = Number(explicit[1]);
    return n >= 1 && n <= maxOptions ? n : null;
  }

  // Solo dígito(s) sueltos: "3", "03"
  if (/^[0-9]{1,2}$/.test(normalized)) {
    const n = Number(normalized);
    return n >= 1 && n <= maxOptions ? n : null;
  }

  return null;
}

export function matchAreaFromMenuChoice(
  text: string,
): WhatsAppAgentArea | null {
  const n = parseMenuChoiceNumber(text, AREA_MENU_ROWS.length);
  if (n == null) return null;
  return AREA_MENU_ROWS[n - 1]?.area ?? null;
}

/** Prefijo de ids de lista interactiva para áreas del ABM. */
export const ORG_AREA_BUTTON_PREFIX = "org_area_";

export function orgAreaButtonId(areaId: string): string {
  return `${ORG_AREA_BUTTON_PREFIX}${areaId}`;
}

export function orgAreaIdFromButtonId(id: string): string | null {
  if (!id.startsWith(ORG_AREA_BUTTON_PREFIX)) return null;
  const areaId = id.slice(ORG_AREA_BUTTON_PREFIX.length).trim();
  return areaId || null;
}

/**
 * Intenta mapear un área del ABM a la especialidad fija del bot
 * (p. ej. "Ventas y Alquileres" → SALES_RENTALS para el flujo comercial).
 */
export function mapOrgAreaNameToAgentArea(
  name: string,
): WhatsAppAgentArea | null {
  const n = normalizeWhatsAppMatchText(name);
  if (!n) return null;
  if (/\b(venta|alquiler)/.test(n)) return "SALES_RENTALS";
  if (/\b(obra|manten)/.test(n)) return "WORKS";
  if (/\bcontrato/.test(n)) return "CONTRACTS";
  if (/\b(caja|cobro|pago)/.test(n)) return "CASH";
  return null;
}

/** Descripción corta para el menú (keywords o description del ABM). */
export function orgAreaMenuDescription(area: {
  description: string | null;
  keywords: string[];
}): string {
  if (area.description?.trim()) {
    return area.description.trim().slice(0, 72);
  }
  if (area.keywords.length > 0) {
    return area.keywords.slice(0, 4).join(", ").slice(0, 72);
  }
  return "Consultas de esta área";
}
