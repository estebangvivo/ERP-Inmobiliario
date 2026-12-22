import { prisma } from "@/lib/prisma";
import type { WhatsAppCredentials } from "@/features/whatsapp/lib/config";
import { markWhatsAppMessageRead } from "@/features/whatsapp/lib/meta-client";

/**
 * Marca en Meta el último entrante pendiente. Meta también marca como leídos
 * los mensajes anteriores de esa conversación.
 */
export async function markSessionInboundRead(input: {
  sessionId: string;
  organizationId: string;
  credentials: WhatsAppCredentials;
}): Promise<void> {
  const pending = await prisma.whatsAppMessage.findMany({
    where: {
      sessionId: input.sessionId,
      organizationId: input.organizationId,
      direction: "INBOUND",
      senderType: "CUSTOMER",
      metaReadAt: null,
      waMessageId: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, waMessageId: true },
  });
  const latestId = pending[0]?.waMessageId;
  if (!latestId) return;

  const marked = await markWhatsAppMessageRead(input.credentials, latestId);
  if (!marked) return;

  await prisma.whatsAppMessage.updateMany({
    where: { id: { in: pending.map((row) => row.id) } },
    data: { metaReadAt: new Date() },
  });
}
