import Link from "next/link";
import { requireModule } from "@/lib/session";
import { listChecks } from "@/features/treasury/queries/list-checks";
import { formatMoney, CHECK_STATUS_LABEL } from "@/features/treasury/lib/labels";
import { formatDateAR } from "@/lib/format-date";
import { ListPagination, PageHeader } from "@/components/erp/page-chrome";
import { parseListPage, parseListPageSize } from "@/lib/list-pagination";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ page?: string; pageSize?: string }>;
};

export default async function ChequesPage({ searchParams }: PageProps) {
  await requireModule("tesoreria");
  const params = await searchParams;
  const pageSize = parseListPageSize(params.pageSize);
  const { items: checks, total, page } = await listChecks({
    status: "ALL",
    kind: "ALL",
    page: parseListPage(params.page),
    pageSize,
  });
  const listParams = {
    pageSize: pageSize !== 10 ? String(pageSize) : undefined,
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Cheques" description="Cartera, entregados y rechazados." />
      {checks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)] px-6 py-12 text-center text-sm text-[var(--muted-foreground)]">
          No hay cheques para mostrar.
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--card)] px-4">
          {checks.map((c) => (
            <li
              key={c.id}
              className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  {c.number}{" "}
                  <span className="ml-1 rounded bg-[var(--muted)] px-1.5 py-0.5 text-xs font-normal text-[var(--muted-foreground)]">
                    {CHECK_STATUS_LABEL[c.status]}
                  </span>
                </p>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {c.bank}
                  {c.dueDate ? ` · vence ${formatDateAR(c.dueDate)}` : ""}
                </p>
              </div>
              <p className="font-medium tabular-nums">
                {formatMoney(c.amount, c.currency)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={total}
        params={listParams}
      />
      <Link href="/tesoreria" className="text-sm text-[var(--primary)]">
        ← Tesorería
      </Link>
    </div>
  );
}
