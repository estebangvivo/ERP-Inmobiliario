/**
 * Si el último mensaje saliente de un agente humano es posterior al último
 * del bot, la conversación la tiene el equipo: el bot no debe intervenir
 * hasta un “Devolver al bot” / reinicio explícito.
 */
export function humanAgentOwnsConversation(input: {
  lastHumanAgentAt: Date | null;
  lastBotAt: Date | null;
}): boolean {
  if (!input.lastHumanAgentAt) return false;
  if (!input.lastBotAt) return true;
  return input.lastHumanAgentAt.getTime() >= input.lastBotAt.getTime();
}

/** Cuerpo típico del menú de áreas / bienvenida del bot. */
export function isBotMenuBody(body: string): boolean {
  const t = body
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  return (
    t.includes("responde con el numero") ||
    t.includes("con que area te podemos ayudar") ||
    t.includes("en que podemos ayudarte hoy") ||
    t.includes("bienvenida a:") ||
    t.includes("ver opciones") ||
    (t.includes("asistente de la inmobiliaria") &&
      (t.includes("area") || t.includes("opcion")))
  );
}

/**
 * Texto libre que no parece elección de menú (1, "caja", "obras") sino
 * una conversación real. En ese caso el bot no debe spamear el menú:
 * conviene derivar a un humano (sobre todo si escriben desde WhatsApp Web).
 */
export function looksLikeOffMenuConversation(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  const words = t.split(/\s+/).filter(Boolean);
  // Elecciones cortas de menú: "1", "caja", "ventas y alquileres"
  if (words.length <= 3 && t.length <= 48) return false;
  if (words.length >= 5) return true;
  if (
    /^(hola|holis|buen[oa]s?).{0,80}\b(como estas|queria|avisarte|aviso|quería|quería avisarte|no voy|pasenlo|felices)/i.test(
      t,
    )
  ) {
    return true;
  }
  return false;
}

/** Ventana para no reenviar el mismo menú (reintentos Meta / chat por Web). */
export const BOT_MENU_COOLDOWN_MS = 15 * 60 * 1000;
