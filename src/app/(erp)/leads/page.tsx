import Link from "next/link";
import { LeadStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/session";
import { leadScopeWhere } from "@/lib/tenant-scope";
import { publicPropertyPath } from "@/lib/public-org";
import { formatDateOnly } from "@/lib/dates";
import { LEAD_STATUS_LABELS } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { DataTable, FilterBar, ListPagination, PageHeader } from "@/components/erp/page-chrome";
import {
  clampListPage,
  parseListPage,
  parseListPageSize,
  prismaSkipTake,
} from "@/lib/list-pagination";
import { LeadStatusButton } from "@/components/erp/lead-status-button";

type SearchParams = Promise<{ status?: string; page?: string; pageSize?: string }>;

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await requireModule("consultas");
  const { status, page: pageRaw, pageSize: pageSizeRaw } = await searchParams;
  const statusFilter = status as LeadStatus | undefined;
  const pageSize = parseListPageSize(pageSizeRaw);
  const listParams = {
    status: statusFilter || undefined,
    pageSize: pageSize !== 10 ? String(pageSize) : undefined,
  };

  const scope = leadScopeWhere(session);
  const where: Prisma.LeadWhereInput = {
    AND: [scope, statusFilter ? { status: statusFilter } : {}],
  };

  const [total, org] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { slug: true },
    }),
  ]);

  const page = clampListPage(parseListPage(pageRaw), total, pageSize);
  const leads = await prisma.lead.findMany({
    where,
    include: {
      property: true,
      assignee: true,
    },
    orderBy: { createdAt: "desc" },
    ...prismaSkipTake(page, pageSize),
  });

  const orgSlug = org?.slug ?? "";

  return (
    <div>
      <PageHeader
        title="Consultas"
        description="Consultas del portal público vinculadas al sistema."
      />

      <FilterBar className="lg:grid-cols-3">
        <Select name="status" defaultValue={statusFilter ?? ""}>
          <option value="">Todos</option>
          {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((s) => (
            <option key={s} value={s}>
              {LEAD_STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </FilterBar>

      <DataTable
        headers={[
          { label: "Fecha", className: "hidden sm:table-cell" },
          "Contacto",
          { label: "Propiedad", className: "hidden md:table-cell" },
          { label: "Mensaje", className: "hidden lg:table-cell" },
          { label: "Estado", className: "hidden sm:table-cell" },
          "",
        ]}
        empty={total === 0}
      >
        {leads.map((lead) => (
          <tr key={lead.id}>
            <td className="hidden px-4 py-3 text-xs text-[var(--muted-foreground)] sm:table-cell">
              {formatDateOnly(lead.createdAt)}
            </td>
            <td className="px-4 py-3">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{lead.name}</p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {lead.email}
                    {lead.phone ? ` · ${lead.phone}` : ""}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)] sm:hidden">
                    {formatDateOnly(lead.createdAt)}
                  </p>
                </div>
                <Badge
                  className="shrink-0 sm:hidden"
                  variant={lead.status === "NEW" ? "warning" : "secondary"}
                >
                  {LEAD_STATUS_LABELS[lead.status]}
                </Badge>
              </div>
            </td>
            <td className="hidden px-4 py-3 md:table-cell">
              {lead.property && orgSlug ? (
                <Link
                  href={publicPropertyPath(orgSlug, lead.property.slug)}
                  className="text-[var(--primary)] underline"
                  target="_blank"
                >
                  {lead.property.title}
                </Link>
              ) : (
                "—"
              )}
            </td>
            <td className="hidden max-w-xs truncate px-4 py-3 text-sm text-[var(--muted-foreground)] lg:table-cell">
              {lead.message}
            </td>
            <td className="hidden px-4 py-3 sm:table-cell">
              <Badge variant={lead.status === "NEW" ? "warning" : "secondary"}>
                {LEAD_STATUS_LABELS[lead.status]}
              </Badge>
            </td>
            <td className="px-4 py-3 text-right">
              <LeadStatusButton id={lead.id} status={lead.status} />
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
