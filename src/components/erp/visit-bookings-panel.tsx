"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { VisitOutcome } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  assignVisitBookingAction,
  completeVisitCallReminderAction,
  saveVisitCallReminderAction,
  updateVisitBookingFollowUpAction,
  updateVisitBookingStatusAction,
  type VisitBookingRow,
  type VisitCallReminderInfo,
  type VisitStaffOption,
} from "@/server/actions/visit-bookings";
import { formatDateOnly } from "@/lib/dates";
import {
  formatArtDateKey,
  formatArtDisplay,
  formatArtTimeLabel,
  slotStartsForRange,
  type VisitScheduleConfig,
} from "@/lib/visit-slots";

const STATUS_LABEL: Record<VisitBookingRow["status"], string> = {
  RESERVED: "Reservada",
  CANCELLED: "Cancelada",
  COMPLETED: "Completada",
};

const OUTCOME_LABEL: Record<VisitOutcome, string> = {
  RENTAL: "Alquiler",
  SALE: "Venta",
};

const OUTCOME_OPTIONS: VisitOutcome[] = ["RENTAL", "SALE"];

type ViewMode = "list" | "calendar";

/** Alquiler / Venta: tildes excluyentes; volver a tocar el activo lo quita. */
function OutcomeToggles({
  value,
  disabled,
  onChange,
  size = "sm",
}: {
  value: VisitOutcome | null;
  disabled?: boolean;
  onChange: (next: VisitOutcome | null) => void;
  size?: "sm" | "default";
}) {
  return (
    <div
      className="flex gap-1.5"
      title="Si marcás alquiler o venta, la propiedad pasa a Reservada"
    >
      {OUTCOME_OPTIONS.map((o) => {
        const active = value === o;
        return (
          <Button
            key={o}
            type="button"
            size={size}
            variant={active ? "default" : "outline"}
            disabled={disabled}
            aria-pressed={active}
            className={
              active
                ? "bg-emerald-600 text-white hover:bg-emerald-700"
                : undefined
            }
            onClick={() => onChange(active ? null : o)}
          >
            {active ? "✓ " : ""}
            {OUTCOME_LABEL[o]}
          </Button>
        );
      })}
    </div>
  );
}

function FollowUpDialog({
  booking,
  pending,
  error,
  onClose,
  onSave,
}: {
  booking: VisitBookingRow;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (input: { comments: string; outcome: VisitOutcome | null }) => void;
}) {
  const [comments, setComments] = useState(booking.comments ?? "");
  const [outcome, setOutcome] = useState<VisitOutcome | null>(booking.outcome);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Comentarios de la visita"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-lg">
        <div>
          <h3 className="font-semibold">Comentarios de la visita</h3>
          <p className="text-sm text-[var(--muted-foreground)]">
            {booking.property.title} · {booking.name} ·{" "}
            <span className="capitalize">
              {formatArtDisplay(new Date(booking.startsAt))}
            </span>
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor="visit-comments" className="text-sm font-medium">
            Comentarios
          </label>
          <Textarea
            id="visit-comments"
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            maxLength={2000}
            rows={5}
            placeholder="Cómo fue la visita, interés del cliente, próximos pasos…"
            autoFocus
          />
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">¿Derivó en un negocio?</p>
          <OutcomeToggles
            value={outcome}
            onChange={setOutcome}
            disabled={pending}
            size="default"
          />
          <p className="text-xs text-[var(--muted-foreground)]">
            Si derivó en alquiler o venta, la visita se muestra en verde.
          </p>
        </div>

        {error ? (
          <p className="text-sm text-[var(--destructive)]">{error}</p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() => onSave({ comments, outcome })}
          >
            {pending ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}

const ART_OFFSET_MS = -3 * 60 * 60 * 1000;

function startOfArtWeekMonday(ref: Date): { y: number; m: number; d: number } {
  const shifted = new Date(ref.getTime() + ART_OFFSET_MS);
  const weekday = shifted.getUTCDay(); // 0 Dom
  const daysFromMonday = weekday === 0 ? 6 : weekday - 1;
  const monday = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate() - daysFromMonday,
    ),
  );
  return {
    y: monday.getUTCFullYear(),
    m: monday.getUTCMonth() + 1,
    d: monday.getUTCDate(),
  };
}

function addDaysYmd(y: number, m: number, d: number, days: number) {
  const base = Date.UTC(y, m - 1, d) + days * 86400000;
  const x = new Date(base);
  return {
    y: x.getUTCFullYear(),
    m: x.getUTCMonth() + 1,
    d: x.getUTCDate(),
  };
}

function weekDayKeys(anchor: Date, weekdays: number[]): string[] {
  const mon = startOfArtWeekMonday(anchor);
  const wanted = new Set(weekdays);
  // Mostrar lun–dom de la semana, filtrando a días configurados
  return [0, 1, 2, 3, 4, 5, 6]
    .map((i) => {
      const day = addDaysYmd(mon.y, mon.m, mon.d, i);
      const iso = i + 1; // 0=lun → 1
      return { iso, key: `${day.y}-${String(day.m).padStart(2, "0")}-${String(day.d).padStart(2, "0")}` };
    })
    .filter((d) => wanted.has(d.iso))
    .map((d) => d.key);
}

function dayLabel(dateKey: string): string {
  return formatDateOnly(dateKey);
}

function openCallReminder(
  booking: VisitBookingRow,
): VisitCallReminderInfo | null {
  return booking.callReminder?.status === "OPEN" ? booking.callReminder : null;
}

function CallReminderDialog({
  booking,
  staff,
  currentUserId,
  pending,
  error,
  onClose,
  onSave,
  onComplete,
}: {
  booking: VisitBookingRow;
  staff: VisitStaffOption[];
  currentUserId: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (input: {
    dateKey: string;
    note: string;
    assigneeId: string;
    phone: string;
  }) => void;
  onComplete: () => void;
}) {
  const open = openCallReminder(booking);
  const loadedPhone = booking.phone?.trim() ?? "";
  const [dateKey, setDateKey] = useState(open?.dateKey ?? "");
  const [note, setNote] = useState(open?.note ?? "");
  const [phone, setPhone] = useState(loadedPhone);
  const [assigneeId, setAssigneeId] = useState(
    open?.assigneeId ?? booking.assigneeId ?? currentUserId,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Recordatorio de llamada"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-lg">
        <div>
          <h3 className="font-semibold">
            {open ? "Reprogramar llamada" : "Recordar llamada"}
          </h3>
          <p className="text-sm text-[var(--muted-foreground)]">
            {booking.property.title} · {booking.name}
          </p>
        </div>

        {loadedPhone ? (
          <div className="space-y-1">
            <p className="text-sm font-medium">Teléfono</p>
            <p className="text-sm">
              <a
                href={`tel:${loadedPhone}`}
                className="text-[var(--primary)] underline"
              >
                {loadedPhone}
              </a>
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <label htmlFor="call-phone" className="text-sm font-medium">
              Teléfono
            </label>
            <Input
              id="call-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={40}
              placeholder="Escribí el número para llamar"
              autoComplete="tel"
              autoFocus
            />
          </div>
        )}

        <div className="space-y-2">
          <label htmlFor="call-date" className="text-sm font-medium">
            Fecha
          </label>
          <Input
            id="call-date"
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            autoFocus={Boolean(loadedPhone)}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="call-note" className="text-sm font-medium">
            Nota
          </label>
          <Textarea
            id="call-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Preguntar si le gustó y si quiere reserva"
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="call-assignee" className="text-sm font-medium">
            Quién llama
          </label>
          <Select
            id="call-assignee"
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
          >
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <p className="text-xs text-[var(--muted-foreground)]">
            Es un aviso interno. No se le envía nada al cliente.
          </p>
        </div>

        {error ? (
          <p className="text-sm text-[var(--destructive)]">{error}</p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          {open ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onComplete}
            >
              Marcar hecha
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || !dateKey}
            onClick={() =>
              onSave({
                dateKey,
                note,
                assigneeId,
                phone: loadedPhone || phone,
              })
            }
          >
            {pending ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function VisitBookingsPanel({
  bookings,
  staff,
  schedule,
  currentUserId,
  initialReminderBookingId = null,
}: {
  bookings: VisitBookingRow[];
  staff: VisitStaffOption[];
  schedule: VisitScheduleConfig;
  currentUserId: string;
  initialReminderBookingId?: string | null;
}) {
  const [view, setView] = useState<ViewMode>("list");
  const [weekAnchor, setWeekAnchor] = useState(() => new Date());
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [reminderId, setReminderId] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const openedFromQuery = useRef(false);
  const detailBooking = detailId
    ? (bookings.find((b) => b.id === detailId) ?? null)
    : null;
  const reminderBooking = reminderId
    ? (bookings.find((b) => b.id === reminderId) ?? null)
    : null;

  useEffect(() => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      setView("calendar");
    }
  }, []);

  useEffect(() => {
    if (openedFromQuery.current || !initialReminderBookingId) return;
    if (bookings.some((b) => b.id === initialReminderBookingId)) {
      openedFromQuery.current = true;
      setReminderId(initialReminderBookingId);
      setReminderError(null);
    }
  }, [bookings, initialReminderBookingId]);

  function setOutcome(id: string, outcome: VisitOutcome | null) {
    startTransition(async () => {
      await updateVisitBookingFollowUpAction(id, { outcome });
      router.refresh();
    });
  }

  function saveFollowUp(
    id: string,
    input: { comments: string; outcome: VisitOutcome | null },
  ) {
    startTransition(async () => {
      const result = await updateVisitBookingFollowUpAction(id, input);
      if (!result.ok) {
        setFollowUpError(result.error);
        return;
      }
      setFollowUpError(null);
      setDetailId(null);
      router.refresh();
    });
  }

  function openFollowUp(id: string) {
    setFollowUpError(null);
    setDetailId(id);
  }

  const slotRows = useMemo(
    () =>
      slotStartsForRange(
        schedule.hourStart,
        schedule.hourEnd,
        schedule.slotMinutes,
      ),
    [schedule.hourStart, schedule.hourEnd, schedule.slotMinutes],
  );

  const days = useMemo(
    () => weekDayKeys(weekAnchor, schedule.weekdays),
    [weekAnchor, schedule.weekdays],
  );

  function reload() {
    window.location.reload();
  }

  function setStatus(id: string, status: VisitBookingRow["status"]) {
    startTransition(async () => {
      await updateVisitBookingStatusAction(id, status);
      reload();
    });
  }

  function setAssignee(id: string, assigneeId: string) {
    startTransition(async () => {
      await assignVisitBookingAction(id, assigneeId || null);
      reload();
    });
  }

  function openReminder(id: string) {
    setReminderError(null);
    setReminderId(id);
  }

  function saveReminder(
    id: string,
    input: { dateKey: string; note: string; assigneeId: string; phone: string },
  ) {
    startTransition(async () => {
      const result = await saveVisitCallReminderAction(id, input);
      if (!result.ok) {
        setReminderError(result.error);
        return;
      }
      setReminderError(null);
      setReminderId(null);
      router.refresh();
    });
  }

  function completeReminder(id: string) {
    startTransition(async () => {
      const result = await completeVisitCallReminderAction(id);
      if (!result.ok) {
        setReminderError(result.error);
        return;
      }
      setReminderError(null);
      setReminderId(null);
      router.refresh();
    });
  }

  function shiftWeek(delta: number) {
    setWeekAnchor((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + delta * 7);
      return next;
    });
  }

  const activeBookings = bookings.filter((b) => b.status !== "CANCELLED");

  const byCell = useMemo(() => {
    const map = new Map<string, VisitBookingRow[]>();
    for (const b of activeBookings) {
      const starts = new Date(b.startsAt);
      const dateKey = formatArtDateKey(starts);
      const time = formatArtTimeLabel(starts);
      const key = `${dateKey}|${time}`;
      const list = map.get(key) ?? [];
      list.push(b);
      map.set(key, list);
    }
    return map;
  }, [activeBookings]);

  const todayKey = formatArtDateKey(new Date());
  const callsByDay = useMemo(() => {
    const map = new Map<
      string,
      Array<{
        booking: VisitBookingRow;
        reminder: VisitCallReminderInfo;
        overdue: boolean;
      }>
    >();
    const todayVisible = days.includes(todayKey);
    for (const booking of bookings) {
      const reminder = openCallReminder(booking);
      if (!reminder) continue;
      const overdue = reminder.dateKey < todayKey;
      const column = days.includes(reminder.dateKey)
        ? reminder.dateKey
        : overdue && todayVisible
          ? todayKey
          : null;
      if (!column) continue;
      const list = map.get(column) ?? [];
      list.push({ booking, reminder, overdue });
      map.set(column, list);
    }
    return map;
  }, [bookings, days, todayKey]);
  const hasCallsThisWeek = days.some((dk) => (callsByDay.get(dk)?.length ?? 0) > 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={view === "calendar" ? "default" : "outline"}
            onClick={() => setView("calendar")}
          >
            Calendario
          </Button>
          <Button
            type="button"
            size="sm"
            variant={view === "list" ? "default" : "outline"}
            onClick={() => setView("list")}
          >
            Lista
          </Button>
        </div>
        {view === "calendar" ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => shiftWeek(-1)}
            >
              ← Semana
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setWeekAnchor(new Date())}
            >
              Hoy
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => shiftWeek(1)}
            >
              Semana →
            </Button>
          </div>
        ) : null}
      </div>

      {view === "calendar" ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="min-w-[720px] w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[var(--muted)]/40">
                <th className="w-16 border-b border-[var(--border)] px-2 py-2 text-left font-medium text-[var(--muted-foreground)]">
                  Hora
                </th>
                {days.map((dk) => (
                  <th
                    key={dk}
                    className="border-b border-l border-[var(--border)] px-2 py-2 text-left font-medium capitalize"
                  >
                    {dayLabel(dk)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hasCallsThisWeek ? (
                <tr className="align-top">
                  <td className="border-b border-[var(--border)] px-2 py-2 font-medium text-amber-800">
                    Llamadas
                  </td>
                  {days.map((dk) => {
                    const calls = callsByDay.get(dk) ?? [];
                    return (
                      <td
                        key={dk}
                        className="min-w-[120px] border-b border-l border-[var(--border)] bg-amber-50/60 p-1.5"
                      >
                        <div className="space-y-1">
                          {calls.map(({ booking, reminder, overdue }) => (
                            <div
                              key={reminder.id}
                              className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5"
                            >
                              <p className="line-clamp-1 font-medium">
                                Llamar · {booking.name}
                              </p>
                              <p className="line-clamp-1 text-[var(--muted-foreground)]">
                                {booking.property.title}
                              </p>
                              {booking.phone?.trim() ? (
                                <a
                                  href={`tel:${booking.phone.trim()}`}
                                  className="block font-medium text-[var(--primary)] underline"
                                >
                                  {booking.phone.trim()}
                                </a>
                              ) : (
                                <p className="text-[11px] text-[var(--muted-foreground)]">
                                  Sin teléfono
                                </p>
                              )}
                              {overdue ? (
                                <p className="text-[11px] font-medium text-amber-800">
                                  Atrasada del {formatDateOnly(reminder.dateKey)}
                                </p>
                              ) : null}
                              {reminder.note ? (
                                <p className="line-clamp-2 text-[11px] text-[var(--muted-foreground)]">
                                  {reminder.note}
                                </p>
                              ) : null}
                              {reminder.assignee ? (
                                <p className="line-clamp-1 text-[11px]">
                                  {reminder.assignee.name}
                                </p>
                              ) : null}
                              <div className="mt-1 flex gap-2">
                                <button
                                  type="button"
                                  className="text-[var(--primary)] underline"
                                  disabled={pending}
                                  onClick={() => completeReminder(booking.id)}
                                >
                                  Hecha
                                </button>
                                <button
                                  type="button"
                                  className="text-[var(--primary)] underline"
                                  onClick={() => openReminder(booking.id)}
                                >
                                  Reprogramar
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ) : null}
              {slotRows.map((slot) => (
                <tr key={slot.timeLabel} className="align-top">
                  <td className="border-b border-[var(--border)] px-2 py-2 font-medium text-[var(--muted-foreground)]">
                    {slot.timeLabel}
                  </td>
                  {days.map((dk) => {
                    const key = `${dk}|${slot.timeLabel}`;
                    const cell = byCell.get(key) ?? [];
                    return (
                      <td
                        key={key}
                        className="min-w-[120px] border-b border-l border-[var(--border)] p-1.5"
                      >
                        <div className="space-y-1">
                          {cell.map((b) => (
                            <div
                              key={b.id}
                              className={`rounded-md border px-2 py-1.5 ${
                                b.outcome
                                  ? "border-emerald-500 bg-emerald-100"
                                  : b.status === "COMPLETED"
                                    ? "border-[var(--border)] bg-[var(--muted)]/60"
                                    : "border-[var(--border)] bg-[var(--card)]"
                              }`}
                            >
                              <p className="line-clamp-1 font-medium">
                                {b.property.title}
                              </p>
                              <p className="line-clamp-1 text-[var(--muted-foreground)]">
                                {b.name}
                              </p>
                              <Select
                                className="mt-1 h-8 text-xs"
                                value={b.assigneeId ?? ""}
                                disabled={pending}
                                onChange={(e) =>
                                  setAssignee(b.id, e.target.value)
                                }
                              >
                                <option value="">Sin asignar</option>
                                {staff.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </Select>
                              {b.outcome ? (
                                <p className="mt-1 font-medium text-emerald-700">
                                  ✓ Derivó en {OUTCOME_LABEL[b.outcome].toLowerCase()}
                                </p>
                              ) : null}
                              {openCallReminder(b) ? (
                                <p className="mt-1 line-clamp-2 text-[11px] font-medium text-amber-800">
                                  Llamar el{" "}
                                  {formatDateOnly(openCallReminder(b)!.dateKey)}
                                  {openCallReminder(b)!.note
                                    ? ` · ${openCallReminder(b)!.note}`
                                    : ""}
                                </p>
                              ) : null}
                              <button
                                type="button"
                                className="mt-1 block text-left text-[var(--primary)] underline"
                                onClick={() => openFollowUp(b.id)}
                              >
                                {b.comments ? "Ver comentarios" : "Comentarios / negocio"}
                              </button>
                              <button
                                type="button"
                                className="mt-0.5 block text-left text-[var(--primary)] underline"
                                onClick={() => openReminder(b.id)}
                              >
                                {openCallReminder(b)
                                  ? "Reprogramar llamada"
                                  : "Recordar llamada"}
                              </button>
                            </div>
                          ))}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : bookings.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-6 py-12 text-center text-sm text-[var(--muted-foreground)]">
          Todavía no hay visitas agendadas desde el portal.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="min-w-full text-sm">
            <thead className="bg-[var(--muted)]/40 text-left text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
              <tr>
                <th className="px-4 py-3">Fecha y hora</th>
                <th className="px-4 py-3">Propiedad</th>
                <th className="px-4 py-3">Contacto</th>
                <th className="px-4 py-3">Asignado a</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Derivó en negocio</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {bookings.map((b) => (
                <tr
                  key={b.id}
                  className={
                    b.outcome
                      ? "bg-emerald-50 hover:bg-emerald-100/70"
                      : "hover:bg-[var(--muted)]/30"
                  }
                >
                  <td className="px-4 py-3 font-medium capitalize">
                    {formatArtDisplay(new Date(b.startsAt))}
                  </td>
                  <td className="px-4 py-3">{b.property.title}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{b.name}</p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {b.email}
                      {b.phone ? ` · ${b.phone}` : ""}
                    </p>
                    {openCallReminder(b) ? (
                      <p className="text-xs font-medium text-amber-800">
                        Llamar el {formatDateOnly(openCallReminder(b)!.dateKey)}
                        {openCallReminder(b)!.note
                          ? ` · ${openCallReminder(b)!.note}`
                          : ""}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <Select
                      className="h-9 min-w-[140px]"
                      value={b.assigneeId ?? ""}
                      disabled={pending || b.status === "CANCELLED"}
                      onChange={(e) => setAssignee(b.id, e.target.value)}
                    >
                      <option value="">Sin asignar</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        b.status === "RESERVED"
                          ? "warning"
                          : "secondary"
                      }
                    >
                      {STATUS_LABEL[b.status]}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    {b.status === "CANCELLED" ? (
                      <span className="text-[var(--muted-foreground)]">—</span>
                    ) : (
                      <OutcomeToggles
                        value={b.outcome}
                        disabled={pending}
                        onChange={(next) => setOutcome(b.id, next)}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openFollowUp(b.id)}
                      >
                        {b.comments ? "Comentarios •" : "Comentarios"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openReminder(b.id)}
                      >
                        {openCallReminder(b) ? "Reprogramar llamada" : "Recordar llamada"}
                      </Button>
                      {openCallReminder(b) ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={pending}
                          onClick={() => completeReminder(b.id)}
                        >
                          Llamada hecha
                        </Button>
                      ) : null}
                      {b.status === "RESERVED" ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() => setStatus(b.id, "COMPLETED")}
                          >
                            Completar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() => setStatus(b.id, "CANCELLED")}
                          >
                            Cancelar
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {reminderError && !reminderBooking ? (
        <p className="text-sm text-[var(--destructive)]">{reminderError}</p>
      ) : null}

      {detailBooking ? (
        <FollowUpDialog
          key={detailBooking.id}
          booking={detailBooking}
          pending={pending}
          error={followUpError}
          onClose={() => setDetailId(null)}
          onSave={(input) => saveFollowUp(detailBooking.id, input)}
        />
      ) : null}

      {reminderBooking ? (
        <CallReminderDialog
          key={`${reminderBooking.id}-${reminderBooking.callReminder?.id ?? "new"}-${reminderBooking.callReminder?.dateKey ?? ""}`}
          booking={reminderBooking}
          staff={staff}
          currentUserId={currentUserId}
          pending={pending}
          error={reminderError}
          onClose={() => setReminderId(null)}
          onSave={(input) => saveReminder(reminderBooking.id, input)}
          onComplete={() => completeReminder(reminderBooking.id)}
        />
      ) : null}
    </div>
  );
}
