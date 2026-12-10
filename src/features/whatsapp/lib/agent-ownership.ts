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
