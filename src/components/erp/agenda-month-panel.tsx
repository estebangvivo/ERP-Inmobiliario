"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AgendaVisitForm } from "@/components/erp/agenda-visit-form";
import { formatDateOnly } from "@/lib/dates";
import { toggleVisitClosedDateAction } from "@/server/actions/visit-bookings";
import type { VisitBookableProperty } from "@/server/actions/visit-bookings";

export type AgendaVisitItem = {
  id: string;
  startsAt: string;
  timeLabel: string;
  name: string;
  email: string;
  phone: string | null;
  comments: string | null;
  propertyId: string;
  propertyTitle: string;
  propertyAddress: string;
  assigneeName: string | null;
  status: "RESERVED" | "COMPLETED";
};

export type AgendaMonthCell = {
  dateKey: string;
  day: number;
  inMonth: boolean;
};

type Props = {
  year: number;
  month: number;
  monthLabel: string;
  todayKey: string;
  cells: AgendaMonthCell[];
  visitsByDay: Record<string, AgendaVisitItem[]>;
  /** Fechas YYYY-MM-DD no laborables (cierres + feriados). */
  closedDateKeys: string[];
  /** Solo cierres manuales (se pueden quitar desde acá). */
  manualClosedDateKeys: string[];
  closedDayByKey: Record<
    string,
    { createdByName: string | null; createdAt: string }
  >;
  properties: VisitBookableProperty[];
  scheduleSummary: string;
  canCreate: boolean;
  canEditClosedDays: boolean;
  prevHref: string;
  nextHref: string;
};

const WEEKDAY_HEADERS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export function AgendaMonthPanel({
  year,
  month,
  monthLabel,
  todayKey,
  cells,
  visitsByDay,
  closedDateKeys,
  manualClosedDateKeys,
  closedDayByKey,
  properties,
  scheduleSummary,
  canCreate,
  canEditClosedDays,
  prevHref,
  nextHref,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selectedKey, setSelectedKey] = useState<string | null>(todayKey);
  const [showForm, setShowForm] = useState(false);
  const [formDateKey, setFormDateKey] = useState<string | undefined>();
  const [formInstance, setFormInstance] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<AgendaVisitItem | null>(null);

  const closedSet = useMemo(() => new Set(closedDateKeys), [closedDateKeys]);
  const manualClosedSet = useMemo(
    () => new Set(manualClosedDateKeys),
    [manualClosedDateKeys],
  );

  const selectedVisits = useMemo(
    () => (selectedKey ? (visitsByDay[selectedKey] ?? []) : []),
    [selectedKey, visitsByDay],
  );
  const selectedIsClosed = selectedKey ? closedSet.has(selectedKey) : false;
  const selectedIsManualClosed = selectedKey
    ? manualClosedSet.has(selectedKey)
    : false;

  function openForm(dateKey?: string) {
    if (dateKey && closedSet.has(dateKey)) {
      setError("Ese día es no laborable: no se pueden coordinar visitas.");
      setSelectedKey(dateKey);
      return;
    }
    setError(null);
    setFormDateKey(dateKey);
    if (dateKey) setSelectedKey(dateKey);
    setShowForm(true);
  }

  function toggleClosed(dateKey: string, closed: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await toggleVisitClosedDateAction({ dateKey, closed });
      if (!result.ok) {
        setError(result.error ?? "No se pudo actualizar el día.");
        return;
      }
      if (closed) setShowForm(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold capitalize">{monthLabel}</h3>
          <div className="flex items-center gap-1">
            <Link
              href={prevHref}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              aria-label="Mes anterior"
            >
              <ChevronLeft className="size-4" />
            </Link>
            <Link
              href={nextHref}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              aria-label="Mes siguiente"
            >
              <ChevronRight className="size-4" />
            </Link>
          </div>
          <p className="w-full text-xs text-[var(--muted-foreground)] sm:w-auto">
            Turnos ({scheduleSummary}). Los días no laborables no ofrecen
            horarios.
          </p>
        </div>
        {canCreate ? (
          <Button
            size="sm"
            type="button"
            disabled={selectedIsClosed}
            onClick={() => openForm(selectedKey ?? undefined)}
          >
            <Plus className="size-4" />
            Nueva visita
          </Button>
        ) : null}
      </div>

      {error ? (
        <p className="text-sm text-[var(--destructive)]">{error}</p>
      ) : null}

      {showForm && canCreate ? (
        <AgendaVisitForm
          key={`${formDateKey ?? "new"}-${formInstance}`}
          properties={properties}
          defaultDateKey={formDateKey}
          onCancel={() => {
            setShowForm(false);
            setFormDateKey(undefined);
          }}
          onBookedAnother={() => {
            setFormInstance((n) => n + 1);
          }}
        />
      ) : null}

      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
        <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--muted)]/40">
          {WEEKDAY_HEADERS.map((d) => (
            <div
              key={d}
              className="px-1 py-2 text-center text-xs font-medium text-[var(--muted-foreground)] sm:text-sm"
            >
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((cell) => {
            const dayVisits = visitsByDay[cell.dateKey] ?? [];
            const isToday = cell.dateKey === todayKey;
            const isSelected = cell.dateKey === selectedKey;
            const isClosed = closedSet.has(cell.dateKey);
            return (
              <div
                key={cell.dateKey}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedKey(cell.dateKey)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedKey(cell.dateKey);
                  }
                }}
                onDoubleClick={() => {
                  if (canCreate && !isClosed) openForm(cell.dateKey);
                }}
                className={`min-h-[5.5rem] cursor-pointer border-b border-r border-[var(--border)] p-1.5 text-left align-top transition sm:min-h-[6.5rem] sm:p-2 ${
                  isSelected
                    ? "bg-[var(--primary)]/5 ring-2 ring-inset ring-[var(--primary)]"
                    : "hover:bg-[var(--muted)]/50"
                } ${!cell.inMonth ? "bg-[var(--muted)]/20" : ""} ${
                  isClosed && cell.inMonth
                    ? "bg-[var(--muted)]/60 text-[var(--muted-foreground)]"
                    : ""
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-1">
                  <span
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-medium ${
                      isToday
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : cell.inMonth
                          ? "text-[var(--foreground)]"
                          : "text-[var(--muted-foreground)]"
                    }`}
                  >
                    {cell.day}
                  </span>
                  {canCreate && cell.inMonth && !isClosed ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openForm(cell.dateKey);
                      }}
                      className="hidden rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] sm:inline-flex"
                      title="Agregar visita"
                      aria-label={`Agregar visita el ${cell.dateKey}`}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  ) : null}
                </div>
                {isClosed && cell.inMonth ? (
                  <p className="px-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                    No laborable
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {dayVisits.slice(0, 3).map((v) => (
                      <p
                        key={v.id}
                        className="truncate rounded bg-[var(--muted)]/80 px-1 py-0.5 text-[10px] leading-tight text-[var(--foreground)] sm:text-xs"
                        title={`${v.timeLabel} · ${v.name} · ${v.propertyTitle}`}
                      >
                        <span className="font-medium">{v.timeLabel}</span>{" "}
                        {v.name}
                      </p>
                    ))}
                    {dayVisits.length > 3 ? (
                      <p className="px-1 text-[10px] text-[var(--muted-foreground)]">
                        +{dayVisits.length - 3} más
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {selectedKey ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">
                {formatDateOnly(selectedKey)}
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">
                {selectedIsClosed
                  ? selectedIsManualClosed
                    ? `No laborable${
                        closedDayByKey[selectedKey]?.createdByName
                          ? ` · marcado por ${closedDayByKey[selectedKey]!.createdByName}`
                          : ""
                      }`
                    : "No laborable (feriado) — sin horarios de visita"
                  : selectedVisits.length === 0
                    ? "Sin visitas este día"
                    : `${selectedVisits.length} visita${selectedVisits.length === 1 ? "" : "s"}`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canEditClosedDays ? (
                selectedIsClosed ? (
                  selectedIsManualClosed ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => toggleClosed(selectedKey, false)}
                    >
                      Marcar laborable
                    </Button>
                  ) : (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Feriado configurado en Visitas.
                    </p>
                  )
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => toggleClosed(selectedKey, true)}
                  >
                    Marcar no laborable
                  </Button>
                )
              ) : null}
              {canCreate && !selectedIsClosed ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openForm(selectedKey)}
                >
                  + Visita
                </Button>
              ) : null}
            </div>
          </div>
          {selectedVisits.length === 0 ? null : (
            <div className="space-y-2">
              {selectedVisits.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setDetail(v)}
                  className="w-full rounded-md border border-[var(--border)] p-3 text-left text-sm transition hover:border-[var(--primary)] hover:bg-[var(--muted)]/40"
                >
                  <p className="font-medium">
                    {v.timeLabel} · {v.name}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {v.propertyTitle}
                    {v.assigneeName ? ` · ${v.assigneeName}` : ""}
                  </p>
                  <Badge
                    variant={v.status === "COMPLETED" ? "success" : "secondary"}
                    className="mt-1"
                  >
                    {v.status === "COMPLETED" ? "Completada" : "Reservada"}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {detail ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Detalle de la visita"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetail(null);
          }}
        >
          <div className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-lg">
            <div>
              <p className="text-lg font-semibold">
                {detail.timeLabel} · {detail.name}
              </p>
              <p className="text-sm text-[var(--muted-foreground)]">
                {formatDateOnly(selectedKey ?? todayKey)}
              </p>
            </div>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-[var(--muted-foreground)]">Teléfono</dt>
                <dd>{detail.phone || "Sin teléfono"}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--muted-foreground)]">Email</dt>
                <dd>{detail.email || "Sin email"}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--muted-foreground)]">Propiedad</dt>
                <dd>
                  <Link
                    href={`/gestion/propiedades/${detail.propertyId}`}
                    className="text-[var(--primary)] underline"
                  >
                    {detail.propertyTitle}
                  </Link>
                  {detail.propertyAddress ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {detail.propertyAddress}
                    </p>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--muted-foreground)]">Asignado a</dt>
                <dd>{detail.assigneeName ?? "Sin asignar"}</dd>
              </div>
              {detail.comments ? (
                <div>
                  <dt className="text-xs text-[var(--muted-foreground)]">Comentarios</dt>
                  <dd className="whitespace-pre-wrap">{detail.comments}</dd>
                </div>
              ) : null}
            </dl>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setDetail(null)}>
                Cerrar
              </Button>
              <Link href="/visitas">
                <Button type="button">Ver en Visitas</Button>
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      <p className="text-xs text-[var(--muted-foreground)]">
        {year}-{String(month).padStart(2, "0")} · Horarios y feriados en{" "}
        <Link href="/visitas" className="text-[var(--primary)] underline">
          Visitas
        </Link>
        .
      </p>
    </div>
  );
}
