/** 1 hora sin respuesta del agente → el bot puede retomar. */
export const AGENT_IDLE_TIMEOUT_MS = 60 * 60 * 1000;

export function organizationBrandLine(input: {
  name: string;
  legalName?: string | null;
}): string {
  const name = input.name.trim() || "la inmobiliaria";
  const legal = input.legalName?.trim();
  if (legal && legal.toLowerCase() !== name.toLowerCase()) {
    return `"${name}" ${legal}`;
  }
  return `"${name}"`;
}

export function buildWelcomeMenuIntro(input: {
  contactFirstName: string | null;
  orgName: string;
  orgLegalName?: string | null;
}): string {
  const brand = organizationBrandLine({
    name: input.orgName,
    legalName: input.orgLegalName,
  });
  const hello = input.contactFirstName
    ? `¡Hola ${input.contactFirstName}! 😃`
    : "¡Hola! 😃";

  return [
    hello,
    `🙌🏼Bienvenida a:`,
    ` ${brand}`,
    "",
    "Soy el Asistente de la inmobiliaria y estoy para resolver tus consultas.",
    "✅¿En qué podemos ayudarte hoy?",
  ].join("\n");
}

export const WELCOME_MENU_FOOTER =
  "Respondé con el número o el nombre de la opción que estás buscando.";

/** Aviso de derivación (sin pedir nota). */
export function buildAreaHandoffAnnouncedMessage(areaName: string): string {
  const area = areaName.trim() || "la inmobiliaria";
  return [
    "✅Bien!",
    `Vamos a comunicarte con el área de ${area} para que puedan resolver tu consulta, en breve.`,
    "Gracias por aguardar 🙌🏼",
  ].join("\n");
}

/** Aviso de derivación + pedido de nota breve (antes de quedar en espera). */
export function buildAreaHandoffAskNoteMessage(areaName: string): string {
  const area = areaName.trim() || "la inmobiliaria";
  return [
    buildAreaHandoffAnnouncedMessage(area),
    "",
    `▶️Contanos brevemente, por favor, tu consulta para el área de ${area}:`,
  ].join("\n");
}

export const HANDOFF_NOTE_RECEIVED_ACK =
  "✅ Gracias. En breve te atiende alguien del área. ¡Aguardá un momento! 🙌🏼";

export function buildAgentTakeoverMessage(input: {
  agentName: string;
  areaName: string | null;
  orgName: string;
}): string {
  const first =
    input.agentName.trim().split(/\s+/).filter(Boolean)[0] || "un asesor";
  const org = input.orgName.trim() || "la inmobiliaria";
  const area = input.areaName?.trim();
  const who = area
    ? `${first} del área de ${area} de ${org}`
    : `${first} de ${org}`;
  return [`😃Te atiende ${who}.`, "¿En qué puedo serte útil?"].join("\n");
}

export function formatMenuRowLine(
  index: number,
  title: string,
  description?: string | null,
): string {
  const desc = description?.trim();
  if (desc) return `${index}. ${title} (${desc})`;
  return `${index}. ${title}`;
}

/** ¿Pasó el tiempo de idle desde `lastActivityAt`? */
export function isAgentIdleTimedOut(
  lastActivityAt: Date | null | undefined,
  nowMs: number = Date.now(),
  timeoutMs: number = AGENT_IDLE_TIMEOUT_MS,
): boolean {
  if (!lastActivityAt) return true;
  return nowMs - lastActivityAt.getTime() >= timeoutMs;
}
