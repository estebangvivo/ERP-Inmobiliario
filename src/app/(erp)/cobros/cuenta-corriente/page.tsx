import Link from "next/link";
import { requireModule, isStaffRole } from "@/lib/session";
import { formatDateOnly } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable, FilterBar, ListPagination, PageHeader } from "@/components/erp/page-chrome";
import {
  clampListPage,
  paginateArray,
  parseListPage,
  parseListPageSize,
} from "@/lib/list-pagination";
import { listTenantsWithDebt } from "@/server/services/tenant-ledger";
import { syncOverdueBills } from "@/server/services/billing";
import { redirect } from "next/navigation";

type SearchParams = Promise<{ q?: string; page?: string; pageSize?: string }>;

export default async function CuentaCorrientePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await requireModule("cobros");
  if (!isStaffRole(session.organizationRole)) {
    redirect("/cobros");
  }

  await syncOverdueBills(session.organizationId);
  const params = await searchParams;
  const { q, page: pageRaw, pageSize: pageSizeRaw } = params;
  const query = q?.trim().toLowerCase() ?? "";
  const pageSize = parseListPageSize(pageSizeRaw);
  const listParams = {
    q: q?.trim() || undefined,
    pageSize: pageSize !== 10 ? String(pageSize) : undefined,
  };

  const rows = await listTenantsWithDebt(session.organizationId);
  const filtered = query
    ? rows.filter(
        (r) =>
          r.tenantName.toLowerCase().includes(query) ||
          r.tenantEmail.toLowerCase().includes(query),
      )
    : rows;
  const page = clampListPage(parseListPage(pageRaw), filtered.length, pageSize);
  const { total, items: pageRows } = paginateArray(filtered, page, pageSize);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cuenta corriente"
        description="Inquilinos con cuotas pendientes, parciales o vencidas."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/export/morosos">
              <Button variant="outline" size="sm">
                Exportar morosos
              </Button>
            </a>
            <Link href="/cobros">
              <Button variant="outline" size="sm">
                Ver cuotas
              </Button>
            </Link>
          </div>
        }
      />

      <FilterBar className="lg:grid-cols-3">
        <Input
          name="q"
          placeholder="Buscar inquilino o email"
          defaultValue={q ?? ""}
        />
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </FilterBar>

      <DataTable
        headers={[
          "Inquilino",
          { label: "Email", className: "hidden md:table-cell" },
          { label: "Cuotas abiertas", className: "hidden sm:table-cell" },
          "Deuda",
          { label: "Venc. más antiguo", className: "hidden sm:table-cell" },
          "",
        ]}
        empty={total === 0}
      >
        {pageRows.map((r) => (
          <tr key={r.tenantId} className="hover:bg-[var(--muted)]/40">
            <td className="px-4 py-3">
              <p className="font-medium">{r.tenantName}</p>
              <p className="text-xs text-[var(--muted-foreground)] md:hidden">
                {r.tenantEmail}
              </p>
              <p className="text-xs text-[var(--muted-foreground)] sm:hidden">
                {r.openBills} cuota{r.openBills === 1 ? "" : "s"}
                {r.oldestDueDate
                  ? ` · venc. ${formatDateOnly(r.oldestDueDate)}`
                  : ""}
              </p>
            </td>
            <td className="hidden px-4 py-3 text-[var(--muted-foreground)] md:table-cell">
              {r.tenantEmail}
            </td>
            <td className="hidden px-4 py-3 sm:table-cell">{r.openBills}</td>
            <td className="px-4 py-3 font-semibold">
              {Object.entries(r.balanceByCurrency)
                .map(([currency, amount]) =>
                  formatMoney(
                    String(amount),
                    currency as "ARS" | "USD" | "EUR",
                  ),
                )
                .join(" · ")}
            </td>
            <td className="hidden px-4 py-3 text-sm sm:table-cell">
              {r.oldestDueDate ? formatDateOnly(r.oldestDueDate) : "—"}
            </td>
            <td className="px-4 py-3 text-right">
              <Link href={`/cobros/cuenta-corriente/${r.tenantId}`}>
                <Button size="sm" variant="outline">
                  Ver
                </Button>
              </Link>
            </td>
          </tr>
        ))}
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
