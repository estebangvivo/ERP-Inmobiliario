import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireModule, isStaffRole } from "@/lib/session";
import {
  complexScopeWhere,
  expenseScopeWhere,
  propertyScopeWhere,
} from "@/lib/tenant-scope";
import { formatMoney } from "@/lib/money";
import { SERVICE_COST_CATEGORY_LABELS } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { DataTable, ListPagination, PageHeader } from "@/components/erp/page-chrome";
import {
  clampListPage,
  parseListPage,
  parseListPageSize,
  prismaSkipTake,
} from "@/lib/list-pagination";
import {
  DeleteServiceCostButton,
  GenerateFromCostsForm,
  ServiceCostForm,
} from "@/components/erp/service-cost-forms";
import { listActiveBankAccountsForPayment } from "@/features/treasury/queries/bank-queries";
import { listSuppliersForTreasury } from "@/features/treasury/queries/list-treasury";

export default async function ServiciosPage({
  searchParams,
}: {
  searchParams: Promise<{
    costsPage?: string;
    expPage?: string;
    pageSize?: string;
  }>;
}) {
  const session = await requireModule("servicios");
  const staff = isStaffRole(session.organizationRole);
  const params = await searchParams;
  const pageSize = parseListPageSize(params.pageSize);
  const costsWhere = {
    organizationId: session.organizationId,
    ledger: "SERVICES" as const,
  };
  const expWhere = { AND: [expenseScopeWhere(session), { ledger: "SERVICES" as const }] };

  const [complexes, properties, costsTotal, expTotal, bankAccounts, suppliers] =
    await Promise.all([
      prisma.complex.findMany({
        where: complexScopeWhere(session),
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      prisma.property.findMany({
        where: propertyScopeWhere(session),
        orderBy: { title: "asc" },
        select: { id: true, title: true },
      }),
      prisma.serviceCost.count({ where: costsWhere }),
      prisma.expense.count({ where: expWhere }),
      staff ? listActiveBankAccountsForPayment() : Promise.resolve([]),
      staff ? listSuppliersForTreasury() : Promise.resolve([]),
    ]);

  const costsPageNum = clampListPage(
    parseListPage(params.costsPage),
    costsTotal,
    pageSize,
  );
  const expPageNum = clampListPage(parseListPage(params.expPage), expTotal, pageSize);

  const [serviceCosts, expenses] = await Promise.all([
    staff
      ? prisma.serviceCost.findMany({
          where: costsWhere,
          include: {
            complex: { select: { name: true } },
            property: { select: { title: true } },
            paymentOrder: { select: { id: true, number: true, status: true } },
          },
          orderBy: [
            { periodYear: "desc" },
            { periodMonth: "desc" },
            { createdAt: "desc" },
          ],
          ...prismaSkipTake(costsPageNum, pageSize),
        })
      : Promise.resolve([]),
    prisma.expense.findMany({
      where: expWhere,
      include: {
        complex: true,
        allocations: { include: { unit: true } },
      },
      orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
      ...prismaSkipTake(expPageNum, pageSize),
    }),
  ]);

  const listParams = {
    pageSize: pageSize !== 10 ? String(pageSize) : undefined,
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Servicios"
        description="Misma lógica que Expensas (con Gasto común): al cargar se emite la OP y luego prorrateás por m²."
      />

      {staff ? (
        <section className="space-y-4">
          <div>
            <h3 className="text-base font-semibold">Gastos del período</h3>
            <p className="text-sm text-[var(--muted-foreground)]">
              Agua, gas, luz, tasa, obras, gasto común u otros. Indicá a quién se
              paga y el medio: al guardar se emite la orden de pago.
            </p>
          </div>
          <ServiceCostForm
            complexes={complexes}
            properties={properties}
            ledger="SERVICES"
            bankAccounts={bankAccounts}
            suppliers={suppliers}
          />
          <DataTable
            headers={[
              "Período",
              { label: "Alcance", className: "hidden md:table-cell" },
              { label: "Categoría", className: "hidden sm:table-cell" },
              "Concepto",
              "Monto",
              { label: "OP", className: "hidden sm:table-cell" },
              "",
            ]}
            empty={costsTotal === 0}
          >
            {serviceCosts.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-medium">
                  {c.periodMonth}/{c.periodYear}
                </td>
                <td className="hidden px-4 py-3 text-sm md:table-cell">
                  {c.complex
                    ? `Edificio · ${c.complex.name}`
                    : c.property
                      ? `Propiedad · ${c.property.title}`
                      : "—"}
                </td>
                <td className="hidden px-4 py-3 sm:table-cell">
                  <Badge
                    variant={
                      c.category === "WORKS"
                        ? "warning"
                        : c.category === "COMMON"
                          ? "success"
                          : "secondary"
                    }
                  >
                    {SERVICE_COST_CATEGORY_LABELS[c.category]}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <p>{c.concept}</p>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)] md:hidden">
                    {c.complex
                      ? c.complex.name
                      : c.property
                        ? c.property.title
                        : "—"}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {formatMoney(c.amount.toString(), c.currency)}
                </td>
                <td className="hidden px-4 py-3 text-sm sm:table-cell">
                  {c.paymentOrder ? (
                    <Link
                      href={`/tesoreria/ordenes-pago/${c.paymentOrder.id}`}
                      className="text-[var(--primary)] hover:underline"
                    >
                      {c.paymentOrder.number}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <DeleteServiceCostButton id={c.id} />
                </td>
              </tr>
            ))}
          </DataTable>
          <ListPagination
            page={costsPageNum}
            pageSize={pageSize}
            total={costsTotal}
            params={listParams}
            pageKey="costsPage"
          />

          <div className="pt-2">
            <h3 className="mb-2 text-base font-semibold">Generar servicios</h3>
            <GenerateFromCostsForm
              complexes={complexes}
              properties={properties}
              ledger="SERVICES"
            />
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h3 className="text-base font-semibold">Servicios del período</h3>
        <DataTable
          headers={[
            "Período",
            { label: "Edificio", className: "hidden md:table-cell" },
            { label: "Tipo", className: "hidden sm:table-cell" },
            "Concepto",
            "Total",
            { label: "Unidades", className: "hidden sm:table-cell" },
            { label: "Inquilino", className: "hidden lg:table-cell" },
          ]}
          empty={expTotal === 0}
        >
          {expenses.map((e) => (
            <tr key={e.id}>
              <td className="px-4 py-3 font-medium">
                {e.periodMonth}/{e.periodYear}
              </td>
              <td className="hidden px-4 py-3 md:table-cell">{e.complex.name}</td>
              <td className="hidden px-4 py-3 sm:table-cell">
                <Badge variant={e.type === "ORDINARY" ? "secondary" : "warning"}>
                  {e.type === "ORDINARY" ? "Ordinario" : "Extraordinario"}
                </Badge>
              </td>
              <td className="px-4 py-3">
                <p>{e.concept}</p>
                <p className="text-xs text-[var(--muted-foreground)] md:hidden">
                  {e.complex.name}
                </p>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {e.allocations
                    .map(
                      (a) =>
                        `${a.unit.code}: ${formatMoney(a.amount.toString(), e.currency)}`,
                    )
                    .join(" · ")}
                </p>
              </td>
              <td className="px-4 py-3">
                {formatMoney(e.totalAmount.toString(), e.currency)}
              </td>
              <td className="hidden px-4 py-3 sm:table-cell">
                {e.allocations.length}
              </td>
              <td className="hidden px-4 py-3 lg:table-cell">
                {e.billToTenant ? "Sí" : "No (owner)"}
              </td>
            </tr>
          ))}
        </DataTable>
        <ListPagination
          page={expPageNum}
          pageSize={pageSize}
          total={expTotal}
          params={listParams}
          pageKey="expPage"
        />
      </section>
    </div>
  );
}
