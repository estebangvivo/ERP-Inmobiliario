"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import type {
  VisitBookingStatus,
  VisitCallReminderStatus,
  VisitOutcome,
} from "@prisma/client";
import { listInamoviblesForYears, persistEnabledHolidays } from "@/lib/ar-holidays";
import { formatDateOnly } from "@/lib/dates";
import { excludePlatformSuperadminFromUser } from "@/features/auth/lib/platform-admin";
import { prisma } from "@/lib/prisma";
import { isStaffRole, requireModule } from "@/lib/session";
import {
  DEFAULT_VISIT_SCHEDULE,
  effectiveEnabledHolidays,
  formatArtDisplay,
  formatScheduleSummary,
  generateVisitSlots,
  isValidVisitSlot,
  normalizeVisitSchedule,
  scheduleFromOrganization,
  type VisitScheduleConfig,
  type VisitSlot,
} from "@/lib/visit-slots";
import { publicPropertiesPath } from "@/lib/public-org";
import { nextPropertyStatusForVisitOutcome } from "@/features/visits/lib/visit-outcome-property";

const ORG_SCHEDULE_SELECT = {
  visitWeekdays: true,
  visitHourStart: true,
  visitHourEnd: true,
  visitSlotMinutes: true,
  visitClosedDates: true,
  visitEnabledHolidays: true,
  slug: true,
} as const;

export type VisitClosedDayInfo = {
  dateKey: string;
  createdByName: string | null;
  createdAt: string;
};

async function ensureVisitClosedDaysMigrated(
  organizationId: string,
  legacyDates: string[],
) {
  if (legacyDates.length === 0) return;
  const existing = await prisma.visitClosedDay.count({
    where: { organizationId },
  });
  if (existing > 0) return;
  await prisma.visitClosedDay.createMany({
    data: legacyDates.map((dateKey) => ({
      organizationId,
      dateKey,
      createdById: null,
    })),
    skipDuplicates: true,
  });
}

async function listVisitClosedDays(
  organizationId: string,
): Promise<VisitClosedDayInfo[]> {
  const rows = await prisma.visitClosedDay.findMany({
    where: { organizationId },
    select: {
      dateKey: true,
      createdAt: true,
      createdBy: { select: { name: true } },
    },
    orderBy: { dateKey: "asc" },
  });
  return rows.map((r) => ({
    dateKey: r.dateKey,
    createdByName: r.createdBy?.name ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

async function syncOrgClosedDatesArray(
  organizationId: string,
  closedDates: string[],
) {
  await prisma.organization.update({
    where: { id: organizationId },
    data: { visitClosedDates: closedDates },
  });
}

async function loadOrgSchedule(organizationId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: ORG_SCHEDULE_SELECT,
  });
  if (!org) return null;

  await ensureVisitClosedDaysMigrated(organizationId, org.visitClosedDates);
  const closedDays = await listVisitClosedDays(organizationId);
  const closedDates = closedDays.map((d) => d.dateKey);
  if (
    closedDates.join("|") !== [...org.visitClosedDates].sort().join("|")
  ) {
    await syncOrgClosedDatesArray(organizationId, closedDates);
  }

  return {
    org,
    closedDays,
    schedule: scheduleFromOrganization({
      ...org,
      visitClosedDates: closedDates,
    }),
  };
}

export type VisitActionResult =
  | {
      ok: true;
      bookingId?: string;
      startsAt?: string;
      message?: string;
    }
  | { ok: false; error: string };

const bookSchema = z.object({
  propertyId: z.string().min(1),
  startsAt: z.string().min(1),
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().optional(),
});

export type AvailableDay = {
  dateKey: string;
  label: string;
  slots: Array<{ startsAt: string; timeLabel: string }>;
};

export type VisitBookableProperty = {
  id: string;
  title: string;
  /** Publicada en el portal web. */
  listedPublic: boolean;
};

/** Propiedades para agendar visitas desde el ERP (con o sin portal). */
export async function listVisitBookableProperties(): Promise<
  VisitBookableProperty[]
> {
  const session = await requireModule("consultas");
  const rows = await prisma.property.findMany({
    where: {
      organizationId: session.organizationId,
      status: { notIn: ["DRAFT", "INACTIVE"] },
    },
    select: { id: true, title: true, publishedAt: true },
    orderBy: { title: "asc" },
  });
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    listedPublic: p.publishedAt != null,
  }));
}

export async function getAvailableVisitDays(
  propertyId: string,
): Promise<AvailableDay[]> {
  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: {
      id: true,
      organizationId: true,
      organization: { select: ORG_SCHEDULE_SELECT },
    },
  });
  if (!property?.organizationId || !property.organization) return [];

  const schedule = scheduleFromOrganization(property.organization);
  const candidates = generateVisitSlots(new Date(), undefined, schedule);
  if (candidates.length === 0) return [];

  const from = candidates[0]!.startsAt;
  const to = candidates[candidates.length - 1]!.endsAt;

  const taken = await prisma.propertyVisitBooking.findMany({
    where: {
      propertyId,
      status: "RESERVED",
      startsAt: { lt: to },
      endsAt: { gt: from },
    },
    select: { startsAt: true, endsAt: true },
  });

  const free = candidates.filter(
    (s) =>
      !taken.some((t) => t.startsAt < s.endsAt && t.endsAt > s.startsAt),
  );

  const byDay = new Map<string, VisitSlot[]>();
  for (const slot of free) {
    const list = byDay.get(slot.dateKey) ?? [];
    list.push(slot);
    byDay.set(slot.dateKey, list);
  }

  return [...byDay.entries()].map(([dateKey, slots]) => {
    const label = formatDateOnly(dateKey);
    return {
      dateKey,
      label,
      slots: slots.map((s) => ({
        startsAt: s.startsAt.toISOString(),
        timeLabel: s.timeLabel,
      })),
    };
  });
}

export async function bookPropertyVisit(input: {
  propertyId: string;
  startsAt: string;
  name: string;
  email: string;
  phone?: string;
}): Promise<VisitActionResult> {
  const parsed = bookSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos",
    };
  }

  const property = await prisma.property.findUnique({
    where: { id: parsed.data.propertyId },
    select: {
      id: true,
      title: true,
      organizationId: true,
      organization: { select: ORG_SCHEDULE_SELECT },
      status: true,
      slug: true,
    },
  });

  if (!property?.organizationId || !property.organization) {
    return { ok: false, error: "Propiedad no encontrada." };
  }

  const startsAt = new Date(parsed.data.startsAt);
  const schedule = scheduleFromOrganization(property.organization);
  if (Number.isNaN(startsAt.getTime()) || !isValidVisitSlot(startsAt, new Date(), schedule)) {
    return {
      ok: false,
      error: `Ese horario no está disponible (${formatScheduleSummary(schedule)}).`,
    };
  }

  const endsAt = new Date(
    startsAt.getTime() + schedule.slotMinutes * 60 * 1000,
  );

  const existing = await prisma.propertyVisitBooking.findFirst({
    where: {
      propertyId: property.id,
      status: "RESERVED",
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
    },
  });
  if (existing) {
    return {
      ok: false,
      error: "Ese turno ya fue reservado. Elegí otro horario.",
    };
  }

  const display = formatArtDisplay(startsAt);
  const message = `Reserva de visita para “${property.title}” el ${display}.`;

  try {
    const booking = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          organizationId: property.organizationId!,
          propertyId: property.id,
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone ?? null,
          message,
          status: "NEW",
          source: "visit_booking",
        },
      });

      return tx.propertyVisitBooking.create({
        data: {
          organizationId: property.organizationId!,
          propertyId: property.id,
          startsAt,
          endsAt,
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone ?? null,
          status: "RESERVED",
          leadId: lead.id,
        },
      });
    });

    if (property.organization?.slug) {
      revalidatePath(publicPropertiesPath(property.organization.slug));
      revalidatePath(
        `${publicPropertiesPath(property.organization.slug)}/${property.slug}`,
      );
    }
    revalidatePath("/visitas");
    revalidatePath("/agenda");
    revalidatePath("/leads");

    return {
      ok: true,
      bookingId: booking.id,
      startsAt: booking.startsAt.toISOString(),
      message: `Visita reservada para el ${display}.`,
    };
  } catch (error) {
    console.error("bookPropertyVisit", error);
    return {
      ok: false,
      error: "No se pudo reservar. El horario puede haber sido tomado.",
    };
  }
}

export async function bookPropertyVisitAction(
  _prev: VisitActionResult | null,
  formData: FormData,
): Promise<VisitActionResult> {
  return bookPropertyVisit({
    propertyId: String(formData.get("propertyId") ?? ""),
    startsAt: String(formData.get("startsAt") ?? ""),
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    phone: formData.get("phone")
      ? String(formData.get("phone"))
      : undefined,
  });
}

export type VisitCallReminderInfo = {
  id: string;
  dateKey: string;
  note: string | null;
  status: VisitCallReminderStatus;
  assigneeId: string | null;
  assignee: { id: string; name: string } | null;
};

export type VisitBookingRow = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  name: string;
  email: string;
  phone: string | null;
  status: VisitBookingStatus;
  comments: string | null;
  outcome: VisitOutcome | null;
  assigneeId: string | null;
  property: { id: string; title: string; slug: string };
  assignee: { id: string; name: string } | null;
  callReminder: VisitCallReminderInfo | null;
};

export type VisitStaffOption = {
  id: string;
  name: string;
  role: string;
};

export async function listVisitStaffOptions(): Promise<VisitStaffOption[]> {
  const session = await requireModule("consultas");
  const members = await prisma.organizationMember.findMany({
    where: {
      organizationId: session.organizationId,
      role: { in: ["ADMIN", "AGENT"] },
      user: {
        isActive: true,
        ...excludePlatformSuperadminFromUser(),
      },
    },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return members.map((m) => ({
    id: m.user.id,
    name: m.user.name,
    role: m.role,
  }));
}

export async function listOrganizationVisitBookings(): Promise<
  VisitBookingRow[]
> {
  const session = await requireModule("consultas");
  const rows = await prisma.propertyVisitBooking.findMany({
    where: { organizationId: session.organizationId },
    orderBy: { startsAt: "asc" },
    include: {
      property: { select: { id: true, title: true, slug: true } },
      assignee: { select: { id: true, name: true } },
      lead: { select: { phone: true } },
      callReminder: {
        select: {
          id: true,
          dateKey: true,
          note: true,
          status: true,
          assigneeId: true,
          assignee: { select: { id: true, name: true } },
        },
      },
    },
  });
  return rows.map(({ lead, phone, ...booking }) => ({
    ...booking,
    phone: phone?.trim() || lead?.phone?.trim() || null,
  }));
}

const MAX_CALL_NOTE_LENGTH = 500;

async function assertVisitStaff(
  organizationId: string,
  userId: string,
): Promise<boolean> {
  const member = await prisma.organizationMember.findFirst({
    where: {
      organizationId,
      userId,
      role: { in: ["ADMIN", "AGENT"] },
      user: {
        isActive: true,
        ...excludePlatformSuperadminFromUser(),
      },
    },
    select: { id: true },
  });
  return Boolean(member);
}

const MAX_CALL_PHONE_LENGTH = 40;

export async function saveVisitCallReminderAction(
  bookingId: string,
  input: {
    dateKey: string;
    note: string;
    assigneeId: string | null;
    phone?: string;
  },
): Promise<VisitActionResult> {
  const session = await requireModule("consultas");
  const booking = await prisma.propertyVisitBooking.findFirst({
    where: { id: bookingId, organizationId: session.organizationId },
    select: { id: true, phone: true },
  });
  if (!booking) return { ok: false, error: "Reserva no encontrada." };

  const dateKey = input.dateKey.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return { ok: false, error: "Elegí una fecha para la llamada." };
  }
  const [year, month, day] = dateKey.split("-").map(Number);
  const parsed = new Date(Date.UTC(year!, month! - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month! - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return { ok: false, error: "La fecha de la llamada no es válida." };
  }

  const note = input.note.trim();
  if (note.length > MAX_CALL_NOTE_LENGTH) {
    return {
      ok: false,
      error: `La nota no puede superar ${MAX_CALL_NOTE_LENGTH} caracteres.`,
    };
  }

  const assigneeId = input.assigneeId?.trim() || session.user.id;
  if (!(await assertVisitStaff(session.organizationId, assigneeId))) {
    return { ok: false, error: "Esa persona no puede quedar a cargo de la llamada." };
  }

  const typedPhone = input.phone?.trim() ?? "";
  if (typedPhone.length > MAX_CALL_PHONE_LENGTH) {
    return {
      ok: false,
      error: `El teléfono no puede superar ${MAX_CALL_PHONE_LENGTH} caracteres.`,
    };
  }
  const phoneToStore = booking.phone?.trim() ? null : typedPhone || null;

  await prisma.$transaction(async (tx) => {
    if (phoneToStore) {
      await tx.propertyVisitBooking.update({
        where: { id: bookingId },
        data: { phone: phoneToStore },
      });
    }
    await tx.visitCallReminder.upsert({
      where: { bookingId },
      create: {
        organizationId: session.organizationId,
        bookingId,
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
  });

  revalidatePath("/visitas");
  revalidatePath("/dashboard");
  revalidatePath("/agenda");
  return { ok: true };
}

export async function completeVisitCallReminderAction(
  bookingId: string,
): Promise<VisitActionResult> {
  const session = await requireModule("consultas");
  const reminder = await prisma.visitCallReminder.findFirst({
    where: {
      bookingId,
      organizationId: session.organizationId,
      status: "OPEN",
    },
    select: { id: true },
  });
  if (!reminder) {
    return { ok: false, error: "No hay una llamada pendiente en esa visita." };
  }

  await prisma.visitCallReminder.update({
    where: { id: reminder.id },
    data: { status: "DONE", completedAt: new Date() },
  });
  revalidatePath("/visitas");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function updateVisitBookingStatusAction(
  id: string,
  status: VisitBookingStatus,
): Promise<VisitActionResult> {
  const session = await requireModule("consultas");
  const booking = await prisma.propertyVisitBooking.findFirst({
    where: { id, organizationId: session.organizationId },
  });
  if (!booking) return { ok: false, error: "Reserva no encontrada." };

  await prisma.propertyVisitBooking.update({
    where: { id },
    data: { status },
  });
  revalidatePath("/visitas");
  revalidatePath("/dashboard");
  return { ok: true };
}

const MAX_VISIT_COMMENTS_LENGTH = 2000;

/**
 * Seguimiento de la visita: comentarios internos y/o si derivó en un negocio.
 * Si marca alquiler/venta, la propiedad pasa a Reservada (desde Disponible).
 * Los campos omitidos (`undefined`) no se modifican.
 */
export async function updateVisitBookingFollowUpAction(
  id: string,
  input: { comments?: string; outcome?: VisitOutcome | null },
): Promise<VisitActionResult> {
  const session = await requireModule("consultas");
  const booking = await prisma.propertyVisitBooking.findFirst({
    where: { id, organizationId: session.organizationId },
    select: {
      id: true,
      propertyId: true,
      outcome: true,
      property: { select: { id: true, status: true } },
    },
  });
  if (!booking) return { ok: false, error: "Reserva no encontrada." };

  const data: { comments?: string | null; outcome?: VisitOutcome | null } = {};
  if (input.comments !== undefined) {
    const comments = input.comments.trim();
    if (comments.length > MAX_VISIT_COMMENTS_LENGTH) {
      return {
        ok: false,
        error: `Los comentarios no pueden superar ${MAX_VISIT_COMMENTS_LENGTH} caracteres.`,
      };
    }
    data.comments = comments || null;
  }
  if (input.outcome !== undefined) {
    if (input.outcome !== null && input.outcome !== "RENTAL" && input.outcome !== "SALE") {
      return { ok: false, error: "Resultado inválido." };
    }
    data.outcome = input.outcome;
  }
  if (Object.keys(data).length === 0) return { ok: true };

  const outcomeChanging =
    input.outcome !== undefined && input.outcome !== booking.outcome;

  await prisma.$transaction(async (tx) => {
    await tx.propertyVisitBooking.update({ where: { id }, data });

    if (!outcomeChanging || !booking.propertyId || !booking.property) return;

    const nextOutcome =
      input.outcome === undefined ? booking.outcome : input.outcome;

    const [otherVisitBusiness, otherSaleReservation] = await Promise.all([
      tx.propertyVisitBooking.findFirst({
        where: {
          propertyId: booking.propertyId,
          id: { not: id },
          outcome: { in: ["RENTAL", "SALE"] },
        },
        select: { id: true },
      }),
      tx.saleDeal.findFirst({
        where: {
          propertyId: booking.propertyId,
          stage: "RESERVED",
        },
        select: { id: true },
      }),
    ]);

    const nextStatus = nextPropertyStatusForVisitOutcome({
      currentStatus: booking.property.status,
      outcome: nextOutcome ?? null,
      hasOtherVisitBusiness: Boolean(otherVisitBusiness),
      hasOtherSaleReservation: Boolean(otherSaleReservation),
    });

    if (nextStatus) {
      await tx.property.update({
        where: { id: booking.propertyId },
        data: { status: nextStatus },
      });
    }
  });

  revalidatePath("/visitas");
  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath("/gestion/propiedades");
  revalidatePath("/contratos/nuevo");
  return { ok: true };
}

export async function assignVisitBookingAction(
  id: string,
  assigneeId: string | null,
): Promise<VisitActionResult> {
  const session = await requireModule("consultas");
  const booking = await prisma.propertyVisitBooking.findFirst({
    where: { id, organizationId: session.organizationId },
  });
  if (!booking) return { ok: false, error: "Reserva no encontrada." };

  if (assigneeId) {
    const member = await prisma.organizationMember.findFirst({
      where: {
        organizationId: session.organizationId,
        userId: assigneeId,
        role: { in: ["ADMIN", "AGENT"] },
        user: {
          isActive: true,
          ...excludePlatformSuperadminFromUser(),
        },
      },
    });
    if (!member) {
      return { ok: false, error: "Ese usuario no puede asignarse a visitas." };
    }
  }

  await prisma.propertyVisitBooking.update({
    where: { id },
    data: { assigneeId },
  });
  revalidatePath("/visitas");
  revalidatePath("/dashboard");
  return { ok: true };
}

export type VisitScheduleSettingsPayload = {
  schedule: VisitScheduleConfig;
  /** MM-DD efectivamente marcados (para checkboxes). */
  enabledHolidayMonthDays: string[];
  summary: string;
  /** Admin: editar horarios/feriados completos. */
  canEdit: boolean;
  /** Admin o agente: marcar días no laborables. */
  canEditClosedDays: boolean;
  closedDays: VisitClosedDayInfo[];
  holidays: Array<{
    dateKey: string;
    monthDay: string;
    name: string;
    year: number;
  }>;
};

export async function getVisitScheduleSettings(): Promise<VisitScheduleSettingsPayload> {
  const session = await requireModule("consultas");
  const loaded = await loadOrgSchedule(session.organizationId);
  const schedule = loaded?.schedule ?? DEFAULT_VISIT_SCHEDULE;
  const now = new Date();
  const year = now.getFullYear();
  const holidays = listInamoviblesForYears([year, year + 1]);

  return {
    schedule,
    enabledHolidayMonthDays: effectiveEnabledHolidays(schedule),
    summary: formatScheduleSummary(schedule),
    canEdit: session.organizationRole === "ADMIN",
    canEditClosedDays: isStaffRole(session.organizationRole),
    closedDays: loaded?.closedDays ?? [],
    holidays,
  };
}

const scheduleUpdateSchema = z.object({
  weekdays: z.array(z.number().int().min(1).max(7)).min(1),
  hourStart: z.number().int().min(0).max(23),
  hourEnd: z.number().int().min(1).max(24),
  slotMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]),
  closedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  enabledHolidays: z.array(z.string().regex(/^\d{2}-\d{2}$/)),
});

export async function updateVisitScheduleAction(
  input: z.infer<typeof scheduleUpdateSchema>,
): Promise<VisitActionResult> {
  const session = await requireModule("consultas");
  if (session.organizationRole !== "ADMIN") {
    return { ok: false, error: "Solo un administrador puede cambiar la agenda." };
  }

  const parsed = scheduleUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos",
    };
  }

  if (parsed.data.hourEnd <= parsed.data.hourStart) {
    return { ok: false, error: "La hora de fin debe ser posterior a la de inicio." };
  }

  const schedule = normalizeVisitSchedule({
    weekdays: parsed.data.weekdays,
    hourStart: parsed.data.hourStart,
    hourEnd: parsed.data.hourEnd,
    slotMinutes: parsed.data.slotMinutes,
    closedDates: [...new Set(parsed.data.closedDates)].sort(),
    enabledHolidays: persistEnabledHolidays(parsed.data.enabledHolidays),
  });

  await prisma.$transaction(async (tx) => {
    await tx.organization.update({
      where: { id: session.organizationId },
      data: {
        visitWeekdays: schedule.weekdays,
        visitHourStart: schedule.hourStart,
        visitHourEnd: schedule.hourEnd,
        visitSlotMinutes: schedule.slotMinutes,
        visitClosedDates: schedule.closedDates,
        visitEnabledHolidays: schedule.enabledHolidays,
      },
    });

    const existing = await tx.visitClosedDay.findMany({
      where: { organizationId: session.organizationId },
      select: { dateKey: true },
    });
    const existingSet = new Set(existing.map((e) => e.dateKey));
    const nextSet = new Set(schedule.closedDates);
    const toDelete = [...existingSet].filter((d) => !nextSet.has(d));
    const toCreate = [...nextSet].filter((d) => !existingSet.has(d));
    if (toDelete.length > 0) {
      await tx.visitClosedDay.deleteMany({
        where: {
          organizationId: session.organizationId,
          dateKey: { in: toDelete },
        },
      });
    }
    if (toCreate.length > 0) {
      await tx.visitClosedDay.createMany({
        data: toCreate.map((dateKey) => ({
          organizationId: session.organizationId,
          dateKey,
          createdById: session.user.id,
        })),
        skipDuplicates: true,
      });
    }
  });

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { slug: true },
  });
  revalidatePath("/visitas");
  revalidatePath("/agenda");
  if (org?.slug) {
    revalidatePath(publicPropertiesPath(org.slug));
    revalidatePath(`${publicPropertiesPath(org.slug)}/propiedades`);
  }

  return {
    ok: true,
    message: `Agenda actualizada (${formatScheduleSummary(schedule)}).`,
  };
}

const closedDateSchema = z.object({
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  closed: z.boolean(),
});

/** Marca o quita un día no laborable (admin o agente). Guarda quién lo determinó. */
export async function toggleVisitClosedDateAction(
  input: z.infer<typeof closedDateSchema>,
): Promise<VisitActionResult> {
  const session = await requireModule("consultas");
  if (!isStaffRole(session.organizationRole)) {
    return {
      ok: false,
      error: "No tenés permiso para marcar días no laborables.",
    };
  }

  const parsed = closedDateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Fecha inválida." };
  }

  const loaded = await loadOrgSchedule(session.organizationId);
  if (!loaded) return { ok: false, error: "Organización no encontrada." };

  if (parsed.data.closed) {
    await prisma.visitClosedDay.upsert({
      where: {
        organizationId_dateKey: {
          organizationId: session.organizationId,
          dateKey: parsed.data.dateKey,
        },
      },
      create: {
        organizationId: session.organizationId,
        dateKey: parsed.data.dateKey,
        createdById: session.user.id,
      },
      update: {
        createdById: session.user.id,
        createdAt: new Date(),
      },
    });
  } else {
    await prisma.visitClosedDay.deleteMany({
      where: {
        organizationId: session.organizationId,
        dateKey: parsed.data.dateKey,
      },
    });
  }

  const closedDates = (
    await listVisitClosedDays(session.organizationId)
  ).map((d) => d.dateKey);
  await syncOrgClosedDatesArray(session.organizationId, closedDates);

  revalidatePath("/visitas");
  revalidatePath("/agenda");
  if (loaded.org.slug) {
    revalidatePath(publicPropertiesPath(loaded.org.slug));
    revalidatePath(`${publicPropertiesPath(loaded.org.slug)}/propiedades`);
  }

  return {
    ok: true,
    message: parsed.data.closed
      ? `${formatDateOnly(parsed.data.dateKey)} marcado como no laborable por ${session.user.name}.`
      : `${formatDateOnly(parsed.data.dateKey)} vuelve a estar disponible para visitas.`,
  };
}