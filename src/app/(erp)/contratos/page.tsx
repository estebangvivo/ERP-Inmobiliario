import Link from "next/link";
import { ContractStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule, isStaffRole } from "@/lib/session";
import { contractScopeWhere } from "@/lib/tenant-scope";
import { formatMoney } from "@/lib/money";
import { formatDateOnly } from "@/lib/dates";
import { CONTRACT_STATUS_LABELS } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DataTable, FilterBar, ListPagination, PageHeader } from "@/components/erp/page-chrome";
import {
  clampListPage,
  parseListPage,
  parseListPageSize,
  prismaSkipTake,
} from "@/lib/list-pagination";
import {
  PersonNameLink,
  PropertyHistoryLink,
} from "@/components/erp/history-sections";
import { IndexRatesForm } from "@/components/erp/index-rates-form";
import { IndexRatesLoadedButton } from "@/components/erp/index-rates-loaded";
import { INDEX_PERIOD_OPTIONS, indexRateKey } from "@/lib/index-periods";

type SearchParams = Promise<{ q?: string; status?: string; page?: string; pageSize?: string }>;

export default async function ContratosPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await requireModule("contratos");
  const staff = isStaffRole(session.organizationRole);
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const status = params.status as ContractStatus | undefined;
  const pageSize = parseListPageSize(params.pageSize);
  const listParams = {
    q: q || undefined,
    status: status || undefined,
    pageSize: pageSize !== 10 ? String(pageSize) : undefined,
  };

  const scope = contractScopeWhere(session);
  const where: Prisma.ContractWhereInput = {
    AND: [
      scope,
      status ? { status } : {},
      q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" } },
              { property: { title: { contains: q, mode: "insensitive" } } },
              {
                parties: {
                  some: {
                    role: { in: ["TENANT", "OWNER"] },
                    user: {
                      OR: [
                        { name: { contains: q, mode: "insensitive" } },
                        { email: { contains: q, mode: "insensitive" } },
                        { documentNumber: { contains: q, mode: "insensitive" } },
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {},
    ],
  };

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const [total, indexRates] = await Promise.all([
    prisma.contract.count({ where }),
    staff
      ? prisma.indexRate
          .findMany({
            where: { organizationId: session.organizationId },
            orderBy: [
              { periodYear: "desc" },
              { periodMonth: "desc" },
              { periodMonths: "asc" },
              { indexType: "asc" },
            ],
            take: 200,
          })
          .catch((error) => {
            console.error("contratos indexRates", error);
            return [];
          })
      : Promise.resolve([]),
  ]);

  const page = clampListPage(parseListPage(params.page), total, pageSize);
  const contracts = await prisma.contract.findMany({
    where,
    select: {
      id: true,
      code: true,
      status: true,
      startDate: true,
      endDate: true,
      initialRent: true,
      currency: true,
      property: { select: { id: true, title: true } },
      parties: {
        select: { role: true, user: { select: { id: true, name: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
    ...prismaSkipTake(page, pageSize),
  });

  const savedRates: Record<
    string,
    { ipc?: string; icl?: string; cp?: string }
  > = {};
  for (const r of indexRates) {
    const key = indexRateKey(r.periodYear, r.periodMonth, r.periodMonths);
    const bucket = (savedRates[key] ??= {});
    if (r.indexType === "IPC") bucket.ipc = r.percent.toString();
    if (r.indexType === "ICL") bucket.icl = r.percent.toString();
    if (r.indexType === "CP") bucket.cp = r.percent.toString();
  }

  const tableRows = [
    ...new Set(
      indexRates.map((r) =>
        indexRateKey(r.periodYear, r.periodMonth, r.periodMonths),
      ),
    ),
  ].map((key) => {
    const [y, m, p] = key.split("-").map(Number);
    const rates = savedRates[key] ?? {};
    return { year: y!, month: m!, period: p!, rates };
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Contratos"
        description="Alquileres activos, partes y condiciones de ajuste."
        actions={
          staff ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/contratos/por-vencer">
                <Button variant="outline">Próximos a vencer</Button>
              </Link>
              <a href="/api/export/contratos">
                <Button variant="outline">Exportar CSV</Button>
              </a>
              <Link href="/contratos/nuevo">
                <Button>Nuevo contrato</Button>
              </Link>
            </div>
          ) : (
            <Link href="/contratos/por-vencer">
              <Button variant="outline">Próximos a vencer</Button>
            </Link>
          )
        }
      />

      {staff ? (
        <section className="space-y-3">
          <div>
            <h3 className="text-base font-semibold">Índices IPC / ICL / CP</h3>
            <p className="text-sm text-[var(--muted-foreground)]">
              Un registro por año, mes y período (
              {INDEX_PERIOD_OPTIONS.join(", ")} meses). Al guardar se aplica el
              mayor % a los contratos que deban actualizar el mes siguiente.
            </p>
          </div>
          <IndexRatesForm
            defaults={{
              periodYear: currentYear,
              periodMonth: currentMonth,
              periodMonths: 6,
              ...savedRates[
                indexRateKey(currentYear, currentMonth, 6)
              ],
            }}
            savedRates={savedRates}
          />
          <div>
            <IndexRatesLoadedButton
              rows={tableRows.map((row) => ({
                year: row.year,
                month: row.month,
                period: row.period,
                ipc: row.rates.ipc,
                icl: row.rates.icl,
                cp: row.rates.cp,
              }))}
            />
          </div>
        </section>
      ) : null}

      <FilterBar>
        <Input
          name="q"
          placeholder="Buscar código, propiedad, inquilino o propietario"
          defaultValue={q}
        />
        <Select name="status" defaultValue={status ?? ""}>
          <option value="">Todos los estados</option>
          {(Object.keys(CONTRACT_STATUS_LABELS) as ContractStatus[]).map((s) => (
            <option key={s} value={s}>
              {CONTRACT_STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </FilterBar>
      <DataTable
        headers={[
          "Código",
          "Propiedad",
          { label: "Inquilino", className: "hidden md:table-cell" },
          "Alquiler",
          { label: "Vigencia", className: "hidden sm:table-cell" },
          { label: "Estado", className: "hidden sm:table-cell" },
          "",
        ]}
        empty={total === 0}
      >
        {contracts.map((c) => {
          const tenant = c.parties.find((p) => p.role === "TENANT")?.user;
          return (
            <tr key={c.id} className="hover:bg-[var(--muted)]/40">
              <td className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{c.code}</span>
                  <Badge
                    className="shrink-0 sm:hidden"
                    variant={c.status === "ACTIVE" ? "success" : "secondary"}
                  >
                    {CONTRACT_STATUS_LABELS[c.status]}
                  </Badge>
                </div>
              </td>
              <td className="px-4 py-3">
                <PropertyHistoryLink
                  id={c.property.id}
                  title={c.property.title}
                />
                {tenant ? (
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)] md:hidden">
                    <PersonNameLink id={tenant.id} name={tenant.name} />
                  </p>
                ) : null}
              </td>
              <td className="hidden px-4 py-3 text-[var(--muted-foreground)] md:table-cell">
                {tenant ? (
                  <PersonNameLink id={tenant.id} name={tenant.name} />
                ) : (
                  "—"
                )}
              </td>
              <td className="px-4 py-3">
                {formatMoney(c.initialRent.toString(), c.currency)}
              </td>
              <td className="hidden px-4 py-3 text-xs text-[var(--muted-foreground)] sm:table-cell">
                {formatDateOnly(c.startDate)} → {formatDateOnly(c.endDate)}
              </td>
              <td className="hidden px-4 py-3 sm:table-cell">
                <Badge variant={c.status === "ACTIVE" ? "success" : "secondary"}>
                  {CONTRACT_STATUS_LABELS[c.status]}
                </Badge>
              </td>
              <td className="px-4 py-3 text-right">
                <Link href={`/contratos/${c.id}`}>
                  <Button size="sm" variant="outline">
                    Ver
                  </Button>
                </Link>
              </td>
            </tr>
          );
        })}
      </DataTable>
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={total}
        params={listParams}
      />
    </div>
  );
}
