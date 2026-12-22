export const CLOSE_CHAT_NOTICE =
  "Gracias por contactarnos. La consulta quedó cerrada. Si necesitás otra cosa, volvé a escribirnos y el asistente te va a atender.";

export const RELEASE_TO_BOT_NOTICE =
  "La conversación volvió al asistente automático. Escribí *menu* o *hola* para ver las opciones.";

const ART_TZ = "America/Argentina/Buenos_Aires";

export function isCloseChatNotice(body: string): boolean {
  return body.trim() === CLOSE_CHAT_NOTICE;
}

/** Avisos automáticos del sistema: no significan que un asesor tomó el chat. */
export function isSystemAgentNotice(body: string): boolean {
  const text = body.trim();
  return text === CLOSE_CHAT_NOTICE || text === RELEASE_TO_BOT_NOTICE;
}

export function artDayKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ART_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Una consulta cerrada vuelve al bot cuando el cliente escribe otro día
 * (calendario de Argentina). El mismo día el bot no contesta.
 */
export function closedChatMayResumeBot(
  closedAt: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!closedAt) return true;
  return artDayKey(closedAt) < artDayKey(now);
}
