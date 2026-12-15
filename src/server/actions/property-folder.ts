"use server";

import { revalidatePath } from "next/cache";
import type { Currency, PurchaseOfferStatus } from "@prisma/client";
import { z } from "zod";
import { excludePlatformSuperadminFromUser } from "@/features/auth/lib/platform-admin";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";

export type PropertyFolderResult =
  | { ok: true }
  | { ok: false; error: string };

const MAX_NOTE = 500;
const MAX_REASON = 500;

export const DEFAULT_OFFER_NOTES =
  "La compradora asume los costos de escritura y honorarios inmobiliarios (6%)";

export const OFFER_REJECTION_PRESETS = [
  "Precio",
  "Lugar",
  "Estado del inmueble",
  "Forma de pago",
] as const;

function revalidateProperty(propertyId: string) {
  revalidatePath(`/gestion/propiedades/${propertyId}`);
  revalidatePath("/dashboard");
  revalidatePath("/visitas");
}

async function assertStaff(organizationId: string, userId: string) {
  const member = await prisma.organizationMember.findFirst({
    where: {
      organizationId,
      userId,
      role: { in: ["ADMIN", "AGENT"] },
      user: { isActive: true, ...excludePlatformSuperadminFromUser() },
    },
    select: { id: true },
  });
  return Boolean(member);
}

function parseDateKey(value: string): string | null {
  const dateKey = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [year, month, day] = dateKey.split("-").map(Number);
  const parsed = new Date(Date.UTC(year!, month! - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month! - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return dateKey;
}

async function ownedProperty(propertyId: string, organizationId: string) {
  return prisma.property.findFirst({
    where: { id: propertyId, organizationId },
    select: { id: true },
  });
}

export async function savePropertyCallReminderAction(
  propertyId: string,
  input: { dateKey: string; note: string; assigneeId: string | null },
): Promise<PropertyFolderResult> {
  const session = await requireStaff();
  const property = await ownedProperty(propertyId, session.organizationId);
  if (!property) return { ok: false, error: "Propiedad no encontrada." };

  const dateKey = parseDateKey(input.dateKey);
  if (!dateKey) return { ok: false, error: "Elegí una fecha para la llamada." };

  const note = input.note.trim();
  if (note.length > MAX_NOTE) {
    return { ok: false, error: `La nota no puede superar ${MAX_NOTE} caracteres.` };
  }

  const assigneeId = input.assigneeId?.trim() || session.user.id;
  if (!(await assertStaff(session.organizationId, assigneeId))) {
    return { ok: false, error: "Esa persona no puede quedar a cargo de la llamada." };
  }

  await prisma.propertyCallReminder.upsert({
    where: { propertyId },
    create: {
      organizationId: session.organizationId,
      propertyId,
      dateKey,
      note: note || null,
      assigneeId,
      createdById: session.user.id,
      status: "OPEN",
    },
    update: {
      dateKey,
      note: note || null,
      assigneeId,
      status: "OPEN",
      completedAt: null,
    },
  });

  revalidateProperty(propertyId);
  return { ok: true };
}

export async function completePropertyCallReminderAction(
  propertyId: string,
): Promise<PropertyFolderResult> {
  const session = await requireStaff();
  const reminder = await prisma.propertyCallReminder.findFirst({
    where: {
      propertyId,
      organizationId: session.organizationId,
      status: "OPEN",
    },
    select: { id: true, propertyId: true },
  });
  if (!reminder) {
    return { ok: false, error: "No hay una llamada pendiente en esa propiedad." };
  }

  await prisma.propertyCallReminder.update({
    where: { id: reminder.id },
    data: { status: "DONE", completedAt: new Date() },
  });
  revalidateProperty(reminder.propertyId);
  return { ok: true };
}

const offerSchema = z.object({
  buyerName: z.string().trim().min(2, "Indicá el nombre del comprador."),
  amount: z.coerce.number().positive("Indicá el valor de la oferta."),
  currency: z.enum(["ARS", "USD", "EUR"]),
  paymentTerms: z.string().trim().min(2, "Indicá la forma de pago."),
  notes: z.string().trim().max(1000).optional(),
});

export async function createPurchaseOfferAction(
  propertyId: string,
  input: {
    buyerName: string;
    amount: string;
    currency: Currency;
    paymentTerms: string;
    notes: string;
  },
): Promise<PropertyFolderResult> {
  const session = await requireStaff();
  const property = await ownedProperty(propertyId, session.organizationId);
  if (!property) return { ok: false, error: "Propiedad no encontrada." };

  const parsed = offerSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }

  await prisma.propertyPurchaseOffer.create({
    data: {
      organizationId: session.organizationId,
      propertyId,
      buyerName: parsed.data.buyerName,
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      paymentTerms: parsed.data.paymentTerms,
      notes: parsed.data.notes || DEFAULT_OFFER_NOTES,
      createdById: session.user.id,
      status: "PENDING",
    },
  });

  revalidateProperty(propertyId);
  return { ok: true };
}

export async function setPurchaseOfferStatusAction(
  offerId: string,
  status: PurchaseOfferStatus,
  rejectionReason?: string,
): Promise<PropertyFolderResult> {
  const session = await requireStaff();
  const offer = await prisma.propertyPurchaseOffer.findFirst({
    where: { id: offerId, organizationId: session.organizationId },
    select: { id: true, propertyId: true },
  });
  if (!offer) return { ok: false, error: "Oferta no encontrada." };

  if (status !== "PENDING" && status !== "ACCEPTED" && status !== "REJECTED") {
    return { ok: false, error: "Estado inválido." };
  }

  const reason = rejectionReason?.trim() ?? "";
  if (status === "REJECTED" && reason.length < 2) {
    return { ok: false, error: "Indicá por qué se rechazó la oferta." };
  }
  if (reason.length > MAX_REASON) {
    return { ok: false, error: `El motivo no puede superar ${MAX_REASON} caracteres.` };
  }

  await prisma.propertyPurchaseOffer.update({
    where: { id: offer.id },
    data: {
      status,
      rejectionReason: status === "REJECTED" ? reason : null,
      decidedAt: status === "PENDING" ? null : new Date(),
    },
  });

  revalidateProperty(offer.propertyId);
  return { ok: true };
}
