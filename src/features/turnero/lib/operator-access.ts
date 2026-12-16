import type { OrganizationRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  esCategoria,
  inferirCategoriaDeArea,
  type Categoria,
} from "@/features/turnero/lib/turnos";

export type TurneroAccess = {
  isAdmin: boolean;
  areaName: string | null;
  /** Cola que puede llamar. Null y restricted: no atiende el turnero. */
  categoria: Categoria | null;
  /** True cuando el área limita la cola. Un admin sin área no queda limitado. */
  restricted: boolean;
};

export async function resolveTurneroAccess(input: {
  organizationId: string;
  userId: string;
  role: OrganizationRole | null;
}): Promise<TurneroAccess> {
  const isAdmin = input.role === "ADMIN";
  const membership = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId: input.organizationId,
        userId: input.userId,
      },
    },
    select: {
      area: {
        select: { id: true, name: true, turneroCategoria: true, isActive: true },
      },
    },
  });

  const area = membership?.area?.isActive ? membership.area : null;
  if (!area) {
    return {
      isAdmin,
      areaName: null,
      categoria: null,
      restricted: !isAdmin,
    };
  }

  let categoria: Categoria | null = null;
  if (esCategoria(area.turneroCategoria)) {
    categoria = area.turneroCategoria;
  } else if (!area.turneroCategoria) {
    categoria = inferirCategoriaDeArea(area.name);
    if (categoria) {
      await prisma.area.update({
        where: { id: area.id },
        data: { turneroCategoria: categoria },
      });
    }
  }

  return {
    isAdmin,
    areaName: area.name,
    categoria,
    restricted: true,
  };
}

export function puedeLlamarCategoria(
  access: TurneroAccess,
  categoria: Categoria,
): boolean {
  if (!access.restricted) return true;
  return access.categoria === categoria;
}

export async function mensajeSiNoPuedeAtender(
  input: {
    organizationId: string;
    userId: string;
    role: OrganizationRole | null;
  },
  categoria: Categoria,
): Promise<string | null> {
  const access = await resolveTurneroAccess(input);
  if (puedeLlamarCategoria(access, categoria)) return null;
  if (access.areaName) {
    return `El área ${access.areaName} no atiende esta cola.`;
  }
  return "Tu usuario no tiene un área asignada para el turnero.";
}
