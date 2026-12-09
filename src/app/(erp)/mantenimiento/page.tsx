import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireModule, isStaffRole } from "@/lib/session";
import {
  propertyScopeWhere,
  workOrderScopeWhere,
} from "@/lib/tenant-scope";
import { COST_BEARER_LABELS, WORK_ORDER_STATUS_LABELS } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, ListPagination, PageHeader } from "@/components/erp/page-chrome";
import {
  clampListPage,
  parseListPage,
  parseListPageSize,
  prismaSkipTake,
} from "@/lib/list-pagination";
import { WorkOrderForm } from "@/components/erp/work-order-forms";
import { listOrgPeople } from "@/server/queries/org-people";

export default async function MantenimientoPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; pageSize?: string }>;
}) {
  const session = await requireModule("mantenimiento");
  const staff = isStaffRole(session.organizationRole);
  const params = await searchParams;
  const pageSize = parseListPageSize(params.pageSize);
  const listParams = {
    pageSize: pageSize !== 10 ? String(pageSize) : undefined,
  };

  const propScope = propertyScopeWhere(session);
  const woScope = workOrderScopeWhere(session);

  const [properties, suppliers, total] = await Promise.all([
    prisma.property.findMany({
      where: propScope,
      orderBy: { title: "asc" },
      select: { id: true, title: true },
    }),
    staff
      ? listOrgPeople(session.organizationId, ["SUPPLIER"])
      : Promise.resolve([]),
    prisma.workOrder.count({ where: woScope }),
  ]);

  const page = clampListPage(parseListPage(params.page), total, pageSize);
  const workOrders = await prisma.workOrder.findMany({
    where: woScope,
    include: {
      property: true,
      assignee: true,
      _count: { select: { invoices: true } },
    },
    orderBy: { requestedAt: "desc" },
    ...prismaSkipTake(page, pageSize),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Obras y Mantenimiento"
        description={
          staff
            ? "Órdenes de trabajo y facturas de proveedores."
            : "Consultá tus reclamos o cargá uno nuevo."
        }
      />

      {properties.length > 0 ? (
        <WorkOrderForm
          properties={properties}
          suppliers={suppliers}
          portalMode={!staff}
        />
      ) : null}

      <DataTable
        headers={[
          "Código",
          "Título",
          { label: "Propiedad", className: "hidden md:table-cell" },
          { label: "Proveedor", className: "hidden lg:table-cell" },
          { label: "Cargo", className: "hidden sm:table-cell" },
          { label: "Estado", className: "hidden sm:table-cell" },
          { label: "Facturas", className: "hidden sm:table-cell" },
          "",
        ]}
        empty={total === 0}
      >
        {workOrders.map((wo) => (
          <tr key={wo.id}>
            <td className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{wo.code}</span>
                <Badge
                  className="shrink-0 sm:hidden"
                  variant={wo.status === "COMPLETED" ? "success" : "secondary"}
                >
                  {WORK_ORDER_STATUS_LABELS[wo.status]}
                </Badge>
              </div>
            </td>
            <td className="px-4 py-3">
              <p>{wo.title}</p>
              <p className="mt-0.5 text-xs text-[var(--muted-foreground)] md:hidden">
                {wo.property.title}
              </p>
            </td>
            <td className="hidden px-4 py-3 text-[var(--muted-foreground)] md:table-cell">
              {wo.property.title}
            </td>
            <td className="hidden px-4 py-3 lg:table-cell">
              {wo.assignee?.name ?? "—"}
            </td>
            <td className="hidden px-4 py-3 text-xs sm:table-cell">
              {COST_BEARER_LABELS[wo.costBearer]}
            </td>
            <td className="hidden px-4 py-3 sm:table-cell">
              <Badge variant={wo.status === "COMPLETED" ? "success" : "secondary"}>
                {WORK_ORDER_STATUS_LABELS[wo.status]}
              </Badge>
            </td>
            <td className="hidden px-4 py-3 sm:table-cell">{wo._count.invoices}</td>
            <td className="px-4 py-3 text-right">
              <Link href={`/mantenimiento/${wo.id}`}>
                <Button size="sm" variant="outline">Ver</Button>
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
