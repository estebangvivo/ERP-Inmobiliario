import { excludePlatformSuperadminFromUser } from "@/features/auth/lib/platform-admin";
import { scoreAreaMatch } from "@/features/auth/lib/areas";
import { prisma } from "@/lib/prisma";

export type OrgAreaMatch = {
  id: string;
  name: string;
  description: string | null;
  keywords: string[];
  /** Agentes activos asignados al área. */
  agentUserIds: string[];
};

const orgAreaSelect = {
  id: true,
  name: true,
  description: true,
  keywords: true,
  members: {
    where: {
      role: "AGENT" as const,
      user: { isActive: true, ...excludePlatformSuperadminFromUser() },
    },
    select: { userId: true },
  },
};

function toOrgAreaMatch(area: {
  id: string;
  name: string;
  description: string | null;
  keywords: string[];
  members: { userId: string }[];
}): OrgAreaMatch {
  return {
    id: area.id,
    name: area.name,
    description: area.description,
    keywords: area.keywords,
    agentUserIds: area.members.map((m) => m.userId),
  };
}

/** Áreas activas de la empresa para el menú inicial del bot (orden alfabético). */
export async function listActiveOrgAreasForMenu(
  organizationId: string,
): Promise<OrgAreaMatch[]> {
  const areas = await prisma.area.findMany({
    where: { organizationId, isActive: true },
    select: orgAreaSelect,
    orderBy: { name: "asc" },
    take: 10, // límite de filas de listas interactivas de Meta
  });
  return areas.map(toOrgAreaMatch);
}

/** Áreas activas para filtros del inbox (sin el tope de 10 de Meta). */
export async function listActiveOrgAreasForInbox(
  organizationId: string,
): Promise<Array<{ id: string; name: string }>> {
  return prisma.area.findMany({
    where: { organizationId, isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function getOrgAreaById(
  organizationId: string,
  areaId: string,
): Promise<OrgAreaMatch | null> {
  const area = await prisma.area.findFirst({
    where: { id: areaId, organizationId, isActive: true },
    select: orgAreaSelect,
  });
  return area ? toOrgAreaMatch(area) : null;
}

/**
 * Busca, entre las áreas activas de la empresa (ABM de áreas), la que mejor
 * coincide con el texto del cliente (nombre o palabras clave).
 */
export async function matchOrgAreaFromText(
  organizationId: string,
  text: string,
): Promise<OrgAreaMatch | null> {
  const trimmed = text.trim();
  if (trimmed.length < 2) return null;

  const areas = await prisma.area.findMany({
    where: { organizationId, isActive: true },
    select: orgAreaSelect,
  });
  if (areas.length === 0) return null;

  let best: { area: (typeof areas)[number]; score: number } | null = null;
  for (const area of areas) {
    const score = scoreAreaMatch(trimmed, area);
    if (score > 0 && (!best || score > best.score)) best = { area, score };
  }
  if (!best) return null;

  return toOrgAreaMatch(best.area);
}
