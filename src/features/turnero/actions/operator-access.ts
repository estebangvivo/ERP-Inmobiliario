"use server";

import { requireAuthSession } from "@/lib/auth";
import { resolveTurneroAccess } from "@/features/turnero/lib/operator-access";

export async function getMyTurneroAccess() {
  const session = await requireAuthSession();
  if (!session.organizationId) {
    return {
      isAdmin: false,
      areaName: null,
      categoria: null,
      restricted: true,
    };
  }
  return resolveTurneroAccess({
    organizationId: session.organizationId,
    userId: session.user.id,
    role: session.organizationRole,
  });
}
