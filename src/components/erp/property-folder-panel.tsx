"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Currency, PurchaseOfferStatus } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  DEFAULT_OFFER_NOTES,
  OFFER_REJECTION_PRESETS,
} from "@/features/properties/lib/folder-copy";
import { formatDateOnly } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  completePropertyCallReminderAction,
  createPurchaseOfferAction,
  savePropertyCallReminderAction,
  setPurchaseOfferStatusAction,
} from "@/server/actions/property-folder";

export type PropertyFolderStaff = { id: string; name: string };

export type PropertyFolderReminder = {
  dateKey: string;
  note: string | null;
  assigneeId: string | null;
  status: "OPEN" | "DONE";
} | null;

export type PropertyFolderOffer = {
  id: string;
  buyerName: string;
  amount: string;
  currency: Currency;
  paymentTerms: string;
  notes: string | null;
  status: PurchaseOfferStatus;
  rejectionReason: string | null;
  createdAt: string;
};

const STATUS_LABEL: Record<PurchaseOfferStatus, string> = {
  PENDING: "Pendiente",
  ACCEPTED: "Aceptada",
  REJECTED: "Rechazada",
};

export function PropertyFolderPanel({
  propertyId,
  currentUserId,
  staff,
  reminder,
  offers,
}: {
  propertyId: string;
  currentUserId: string;
  staff: PropertyFolderStaff[];
  reminder: PropertyFolderReminder;
  offers: PropertyFolderOffer[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [callOpen, setCallOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const openReminder = reminder?.status === "OPEN" ? reminder : null;

  function refresh() {
    router.refresh();
  }

  function saveCall(input: { dateKey: string; note: string; assigneeId: string }) {
    startTransition(async () => {
      const result = await savePropertyCallReminderAction(propertyId, input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setCallOpen(false);
      refresh();
    });
  }

  function completeCall() {
    startTransition(async () => {
      const result = await completePropertyCallReminderAction(propertyId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setCallOpen(false);
      refresh();
    });
  }

  function createOffer(input: {
    buyerName: string;
    amount: string;
    currency: Currency;
    paymentTerms: string;
    notes: string;
  }) {
    startTransition(async () => {
      const result = await createPurchaseOfferAction(propertyId, input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      refresh();
    });
  }

  function setStatus(id: string, status: PurchaseOfferStatus, rejectionReason?: string) {
    startTransition(async () => {
      const result = await setPurchaseOfferStatusAction(id, status, rejectionReason);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setRejectingId(null);
      setReason("");
      refresh();
    });
  }

  return (
    <section id="ofertas" className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Carpeta de la propiedad</h2>
          <p className="text-sm text-[var(--muted-foreground)]">
            Llamada interna, carátula para la carpeta y ofertas de compra.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setCallOpen(true)}>
            {openReminder ? "Reprogramar llamada" : "Recordar llamada"}
          </Button>
          <Link href={`/gestion/propiedades/${propertyId}/caratula`}>
            <Button type="button" size="sm" variant="outline">
              Carátula
            </Button>
          </Link>
        </div>
      </div>

      {openReminder ? (
        <p className="text-sm font-medium text-amber-800">
          Llamar el {formatDateOnly(openReminder.dateKey)}
          {openReminder.note ? ` · ${openReminder.note}` : ""}
          <button
            type="button"
            className="ml-3 text-[var(--primary)] underline"
            disabled={pending}
            onClick={completeCall}
          >
            Hecha
          </button>
        </p>
      ) : null}

      {error ? <p className="text-sm text-[var(--destructive)]">{error}</p> : null}

      <OfferForm key={offers.length} pending={pending} onCreate={createOffer} />

      {offers.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">Todavía no hay ofertas cargadas.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {offers.map((offer) => (
            <li key={offer.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{offer.buyerName}</p>
                  <p className="text-sm">
                    {formatMoney(offer.amount, offer.currency)} · {offer.paymentTerms}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {formatDateOnly(offer.createdAt)}
                    {offer.notes ? ` · ${offer.notes}` : ""}
                  </p>
                  {offer.status === "REJECTED" && offer.rejectionReason ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Motivo: {offer.rejectionReason}
                    </p>
                  ) : null}
                </div>
                <Badge
                  variant={
                    offer.status === "ACCEPTED"
                      ? "success"
                      : offer.status === "REJECTED"
                        ? "danger"
                        : "warning"
                  }
                >
                  {STATUS_LABEL[offer.status]}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href={`/gestion/propiedades/${propertyId}/ofertas/${offer.id}`}>
                  <Button type="button" size="sm" variant="outline">
                    Imprimir
                  </Button>
                </Link>
                {offer.status !== "ACCEPTED" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => setStatus(offer.id, "ACCEPTED")}
                  >
                    Aceptada
                  </Button>
                ) : null}
                {offer.status !== "REJECTED" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => {
                      setRejectingId(offer.id);
                      setReason("");
                    }}
                  >
                    Rechazada
                  </Button>
                ) : null}
              </div>
              {rejectingId === offer.id ? (
                <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
                  <p className="text-sm font-medium">¿Por qué se rechazó?</p>
                  <div className="flex flex-wrap gap-2">
                    {OFFER_REJECTION_PRESETS.map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        size="sm"
                        variant={reason === preset ? "default" : "outline"}
                        onClick={() => setReason(preset)}
                      >
                        {preset}
                      </Button>
                    ))}
                  </div>
                  <Input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Precio, lugar, estado u otro motivo"
                  />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending || reason.trim().length < 2}
                      onClick={() => setStatus(offer.id, "REJECTED", reason)}
                    >
                      Guardar rechazo
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setRejectingId(null)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {callOpen ? (
        <CallDialog
          staff={staff}
          currentUserId={currentUserId}
          reminder={openReminder}
          pending={pending}
          onClose={() => setCallOpen(false)}
          onSave={saveCall}
          onComplete={completeCall}
        />
      ) : null}
    </section>
  );
}

function OfferForm({
  pending,
  onCreate,
}: {
  pending: boolean;
  onCreate: (input: {
    buyerName: string;
    amount: string;
    currency: Currency;
    paymentTerms: string;
    notes: string;
  }) => void;
}) {
  const [buyerName, setBuyerName] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [notes, setNotes] = useState(DEFAULT_OFFER_NOTES);

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onCreate({ buyerName, amount, currency, paymentTerms, notes });
      }}
    >
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="offer-buyer">
          Comprador
        </label>
        <Input
          id="offer-buyer"
          value={buyerName}
          onChange={(e) => setBuyerName(e.target.value)}
          required
        />
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="offer-amount">
            Valor de venta
          </label>
          <Input
            id="offer-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="offer-currency">
            Moneda
          </label>
          <Select
            id="offer-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
          >
            <option value="USD">USD</option>
            <option value="ARS">ARS</option>
            <option value="EUR">EUR</option>
          </Select>
        </div>
      </div>
      <div className="space-y-1 sm:col-span-2">
        <label className="text-sm font-medium" htmlFor="offer-terms">
          Forma de pago
        </label>
        <Input
          id="offer-terms"
          value={paymentTerms}
          onChange={(e) => setPaymentTerms(e.target.value)}
          placeholder="Dólares billetes"
          required
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <label className="text-sm font-medium" htmlFor="offer-notes">
          Aclaración
        </label>
        <Textarea
          id="offer-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Guardando…" : "Cargar oferta"}
        </Button>
      </div>
    </form>
  );
}

function CallDialog({
  staff,
  currentUserId,
  reminder,
  pending,
  onClose,
  onSave,
  onComplete,
}: {
  staff: PropertyFolderStaff[];
  currentUserId: string;
  reminder: PropertyFolderReminder;
  pending: boolean;
  onClose: () => void;
  onSave: (input: { dateKey: string; note: string; assigneeId: string }) => void;
  onComplete: () => void;
}) {
  const [dateKey, setDateKey] = useState(reminder?.dateKey ?? "");
  const [note, setNote] = useState(reminder?.note ?? "");
  const [assigneeId, setAssigneeId] = useState(
    reminder?.assigneeId ?? currentUserId,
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
        <h3 className="font-semibold">
          {reminder ? "Reprogramar llamada" : "Recordar llamada"}
        </h3>
        <div className="space-y-2">
          <label htmlFor="property-call-date" className="text-sm font-medium">
            Fecha
          </label>
          <Input
            id="property-call-date"
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            autoFocus
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="property-call-note" className="text-sm font-medium">
            Nota
          </label>
          <Textarea
            id="property-call-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Preguntar si sigue interesado"
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="property-call-who" className="text-sm font-medium">
            Quién llama
          </label>
          <Select
            id="property-call-who"
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
          >
            {staff.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </Select>
          <p className="text-xs text-[var(--muted-foreground)]">
            Es un aviso interno. No se le envía nada al cliente.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {reminder ? (
            <Button type="button" variant="outline" disabled={pending} onClick={onComplete}>
              Marcar hecha
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || !dateKey}
            onClick={() => onSave({ dateKey, note, assigneeId })}
          >
            {pending ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
