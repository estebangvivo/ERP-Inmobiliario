import Link from "next/link";
import {
  OperationType,
  PropertyStatus,
  PropertyType,
  Prisma,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModule, isStaffRole } from "@/lib/session";
import { propertyScopeWhere } from "@/lib/tenant-scope";
import { formatPropertyPrices } from "@/lib/property-prices";
import { excludePlatformSuperadminFromUser } from "@/features/auth/lib/platform-admin";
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
  OPERATION_LABELS,
  PROPERTY_TYPE_LABELS,
  STATUS_LABELS,
} from "@/server/validators/property";
import { PropertyPublicToggle } from "@/components/erp/property-public-toggle";

type SearchParams = Promise<{
  q?: string;
  status?: string;
  operationType?: string;
  propertyType?: string;
  ownerId?: string;
  portal?: string;
  page?: string;
  pageSize?: string;
}>;

export default async function PropiedadesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await requireModule("propiedades");
  const staff = isStaffRole(session.organizationRole);
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const status = params.status as PropertyStatus | undefined;
  const operationType = params.operationType as OperationType | undefined;
  const propertyType = params.propertyType as PropertyType | undefined;
  const ownerId = params.ownerId?.trim() || "";
  const portal = params.portal === "si" || params.portal === "no" ? params.portal : "";
  const pageSize = parseListPageSize(params.pageSize);
  const listParams = {
    q: q || undefined,
    status: status || undefined,
    operationType: operationType || undefined,
    propertyType: propertyType || undefined,
    ownerId: ownerId || undefined,
    portal: portal || undefined,
    pageSize: pageSize !== 10 ? String(pageSize) : undefined,
  };

  const scope = propertyScopeWhere(session);
  const where: Prisma.PropertyWhereInput = {
    AND: [
      scope,
      q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { address: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
            ],
          }
        : {},
      status ? { status } : {},
      operationType ? { operationType } : {},
      propertyType ? { propertyType } : {},
      ownerId
        ? { ownerships: { some: { ownerId } } }
        : {},
      portal === "si"
        ? { publishedAt: { not: null } }
        : portal === "no"
          ? { publishedAt: null }
          : {},
    ],
  };

  const [total, owners] = await Promise.all([
    prisma.property.count({ where }),
    prisma.organizationMember.findMany({
      where: {
        organizationId: session.organizationId,
        role: "OWNER",
        user: {
          isActive: true,
          ...excludePlatformSuperadminFromUser(),
        },
      },
      include: {
        user: { select: { id: true, name: true } },
      },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  const page = clampListPage(parseListPage(params.page), total, pageSize);
  const properties = await prisma.property.findMany({
    where,
    include: {
      ownerships: { include: { owner: true }, take: 1 },
      unit: { include: { complex: true } },
    },
    orderBy: { updatedAt: "desc" },
    ...prismaSkipTake(page, pageSize),
  });

  return (
    <div>
      <PageHeader
        title="Propiedades"
        description="Portfolio de alquiler y venta."
        actions={
          staff ? (
            <Link href="/gestion/propiedades/nueva">
              <Button>Nueva propiedad</Button>
            </Link>
          ) : undefined
        }
      />

      <FilterBar className="lg:grid-cols-3 xl:grid-cols-6">
        <Input name="q" placeholder="Buscar título, dirección o ciudad" defaultValue={q} />
        <Select name="status" defaultValue={status ?? ""}>
          <option value="">Todos los estados</option>
          {(Object.keys(STATUS_LABELS) as PropertyStatus[]).map((s) => (
            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
          ))}
        </Select>
        <Select name="operationType" defaultValue={operationType ?? ""}>
          <option value="">Todas las operaciones</option>
          {(Object.keys(OPERATION_LABELS) as OperationType[]).map((o) => (
            <option key={o} value={o}>{OPERATION_LABELS[o]}</option>
          ))}
        </Select>
        <Select name="propertyType" defaultValue={propertyType ?? ""}>
          <option value="">Todos los tipos</option>
          {(Object.keys(PROPERTY_TYPE_LABELS) as PropertyType[]).map((t) => (
            <option key={t} value={t}>{PROPERTY_TYPE_LABELS[t]}</option>
          ))}
        </Select>
        <Select name="ownerId" defaultValue={ownerId}>
          <option value="">Todos los propietarios</option>
          {owners.map((m) => (
            <option key={m.user.id} value={m.user.id}>
              {m.user.name}
            </option>
          ))}
        </Select>
        <Select name="portal" defaultValue={portal}>
          <option value="">Portal: todas</option>
          <option value="si">En el portal</option>
          <option value="no">No publicadas</option>
        </Select>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </FilterBar>

      <DataTable
        headers={[
          "Propiedad",
          { label: "Estado", className: "hidden sm:table-cell" },
          { label: "Tipo", className: "hidden md:table-cell" },
          { label: "Operación", className: "hidden md:table-cell" },
          "Precio",
          { label: "Portal", className: "hidden sm:table-cell" },
          { label: "Propietario", className: "hidden lg:table-cell" },
          "",
        ]}
        empty={total === 0}
      >
        {properties.map((property) => (
          <tr key={property.id} className="hover:bg-[var(--muted)]/40">
            <td className="px-4 py-3">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{property.title}</p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {property.address}, {property.city}
                    {property.unit
                      ? ` · ${property.unit.complex.name} ${property.unit.code}`
                      : ""}
                  </p>
                </div>
                {/* Visible en celular sin scrollear la tabla horizontalmente. */}
                <Badge
                  className="shrink-0 sm:hidden"
                  variant={
                    property.status === "AVAILABLE" ? "success" : "secondary"
                  }
                >
                  {STATUS_LABELS[property.status]}
                </Badge>
              </div>
            </td>
            <td className="hidden px-4 py-3 sm:table-cell">
              <Badge
                variant={
                  property.status === "AVAILABLE" ? "success" : "secondary"
                }
              >
                {STATUS_LABELS[property.status]}
              </Badge>
            </td>
            <td className="hidden px-4 py-3 md:table-cell">
              {PROPERTY_TYPE_LABELS[property.propertyType]}
            </td>
            <td className="hidden px-4 py-3 md:table-cell">
              {OPERATION_LABELS[property.operationType]}
            </td>
            <td className="px-4 py-3 font-medium">
              {formatPropertyPrices(property)}
            </td>
            <td className="hidden px-4 py-3 sm:table-cell">
              {staff ? (
                <PropertyPublicToggle
                  propertyId={property.id}
                  listedPublic={property.publishedAt != null}
                />
              ) : property.publishedAt ? (
                <Badge variant="success">En portal</Badge>
              ) : (
                <span className="text-xs text-[var(--muted-foreground)]">No</span>
              )}
            </td>
            <td className="hidden px-4 py-3 text-[var(--muted-foreground)] lg:table-cell">
              {property.ownerships[0]?.owner ? (
                <Link
                  href={`/personas/${property.ownerships[0].owner.id}`}
                  className="text-[var(--primary)] hover:underline"
                >
                  {property.ownerships[0].owner.name}
                </Link>
              ) : (
                "—"
              )}
            </td>
            <td className="px-4 py-3 text-right">
              <div className="flex justify-end gap-2">
                <Link
                  href={`/gestion/propiedades/${property.id}/historial`}
                  className="hidden sm:inline-flex"
                >
                  <Button size="sm" variant="outline">
                    Historial
                  </Button>
                </Link>
                {staff ? (
                  <Link href={`/gestion/propiedades/${property.id}`}>
                    <Button size="sm" variant="outline">Editar</Button>
                  </Link>
                ) : (
                  <Link href={`/gestion/propiedades/${property.id}/historial`}>
                    <Button size="sm" variant="outline">
                      Ver
                    </Button>
                  </Link>
                )}
              </div>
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
