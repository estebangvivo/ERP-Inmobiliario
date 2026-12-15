"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";

function PrintToolbar({
  backHref,
  title,
}: {
  backHref: string;
  title: string;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
      <div>
        <Link href={backHref} className="text-sm text-[var(--primary)] underline">
          Volver a la propiedad
        </Link>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Podés corregir el texto antes de imprimir. En el diálogo de impresión elegí Guardar como PDF.
        </p>
      </div>
      <Button type="button" onClick={() => window.print()}>
        Imprimir / Guardar PDF
      </Button>
    </div>
  );
}

function SheetLine({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid grid-cols-[8.5rem_1fr] items-baseline gap-3 text-[15px]">
      <span className="font-bold">{label}:</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border-b border-transparent bg-transparent font-semibold uppercase outline-none focus:border-neutral-300 print:border-none"
      />
    </label>
  );
}

export function FolderCoverSheet({
  backHref,
  logoUrl,
  organizationName,
  owners,
  phone,
  propertyKind,
  address,
  neighborhood,
}: {
  backHref: string;
  logoUrl: string | null;
  organizationName: string;
  owners: string;
  phone: string;
  propertyKind: string;
  address: string;
  neighborhood: string;
}) {
  const [values, setValues] = useState({
    owners,
    phone,
    propertyKind,
    address,
    neighborhood,
  });

  function set(key: keyof typeof values, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PrintToolbar backHref={backHref} title="Carátula de carpeta" />
      <article className="flex min-h-[900px] flex-col bg-white px-10 py-16 text-black shadow-sm print:min-h-screen print:px-16 print:py-20 print:shadow-none">
        <div className="flex flex-1 items-center">
          <div className="w-full max-w-xl space-y-4">
            <SheetLine label="PROPIETARIO" value={values.owners} onChange={(v) => set("owners", v)} />
            <SheetLine label="Tel" value={values.phone} onChange={(v) => set("phone", v)} />
            <SheetLine label="INMUEBLE" value={values.propertyKind} onChange={(v) => set("propertyKind", v)} />
            <SheetLine label="DOMICILIO" value={values.address} onChange={(v) => set("address", v)} />
            <SheetLine label="BARRIO" value={values.neighborhood} onChange={(v) => set("neighborhood", v)} />
          </div>
        </div>
        <footer className="space-y-2 text-center">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="mx-auto h-16 w-auto object-contain" />
          ) : null}
          <p className="text-sm font-semibold tracking-[0.18em]">
            {organizationName.toUpperCase()}
          </p>
        </footer>
      </article>
    </div>
  );
}

export function PurchaseOfferSheet({
  backHref,
  logoUrl,
  organizationName,
  propertyLine,
  sellers,
  buyer,
  amount,
  paymentTerms,
  notes,
}: {
  backHref: string;
  logoUrl: string | null;
  organizationName: string;
  propertyLine: string;
  sellers: string;
  buyer: string;
  amount: string;
  paymentTerms: string;
  notes: string;
}) {
  const [values, setValues] = useState({
    propertyLine,
    sellers,
    buyer,
    amount,
    paymentTerms,
    notes,
  });

  function set(key: keyof typeof values, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PrintToolbar backHref={backHref} title="Propuesta de compra" />
      <article className="min-h-[900px] bg-white px-10 py-12 text-black shadow-sm print:min-h-screen print:px-16 print:py-16 print:shadow-none">
        <header className="mb-10 space-y-2 text-center">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="mx-auto h-16 w-auto object-contain" />
          ) : (
            <p className="text-sm font-semibold tracking-[0.18em]">
              {organizationName.toUpperCase()}
            </p>
          )}
          <h2 className="pt-4 text-lg font-semibold underline">Propuesta de compra</h2>
        </header>
        <div className="mx-auto max-w-xl space-y-4">
          <SheetLine label="PROPIEDAD" value={values.propertyLine} onChange={(v) => set("propertyLine", v)} />
          <SheetLine label="Vendedor" value={values.sellers} onChange={(v) => set("sellers", v)} />
          <SheetLine label="Comprador" value={values.buyer} onChange={(v) => set("buyer", v)} />
          <SheetLine label="Valor de venta" value={values.amount} onChange={(v) => set("amount", v)} />
          <label className="grid grid-cols-[8.5rem_1fr] items-start gap-3 text-[15px]">
            <span className="pt-1 font-bold">Forma de Pago:</span>
            <textarea
              value={values.paymentTerms}
              onChange={(e) => set("paymentTerms", e.target.value)}
              rows={2}
              className="w-full resize-none bg-transparent font-semibold outline-none"
            />
          </label>
          <textarea
            value={values.notes}
            onChange={(e) => set("notes", e.target.value)}
            rows={3}
            className="w-full resize-none bg-transparent text-[15px] outline-none"
          />
        </div>
      </article>
    </div>
  );
}
