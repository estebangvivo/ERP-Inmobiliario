import { notFound } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/erp/page-chrome";
import { PropertyFolderPanel } from "@/components/erp/property-folder-panel";
import { PropertyForm } from "@/components/erp/property-form";
import { PropertyImagesManager } from "@/components/erp/property-images-manager";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";
import { listOrgPeople } from "@/server/queries/org-people";

type Params = Promise<{ id: string }>;

export default async function EditPropiedadPage({ params }: { params: Params }) {
  const session = await requireStaff();
  const { id } = await params;

  const [property, owners, units, staff] = await Promise.all([
    prisma.property.findFirst({
      where: { id, organizationId: session.organizationId },
      include: {
        ownerships: true,
        callReminder: true,
        purchaseOffers: { orderBy: { createdAt: "desc" } },
        images: {
          omit: { data: true },
          orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }],
        },
        unit: { include: { complex: true } },
      },
    }),
    listOrgPeople(session.organizationId, ["OWNER"]),
    prisma.unit.findMany({
      where: { complex: { organizationId: session.organizationId } },
      include: { complex: true, property: true },
      orderBy: [{ complex: { name: "asc" } }, { code: "asc" }],
    }),
    prisma.organizationMember.findMany({
      where: {
        organizationId: session.organizationId,
        role: { in: ["ADMIN", "AGENT"] },
        user: { isActive: true },
      },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);

  if (!property) notFound();

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Editar · ${property.title}`}
        description={property.slug}
        actions={
          <div className="flex flex-wrap gap-2">
            {property.operationType === "SALE" ||
            property.operationType === "BOTH" ? (
              <Link href={`/ventas?propertyId=${property.id}`}>
                <Button size="sm" variant="outline">
                  Crear oportunidad
                </Button>
              </Link>
            ) : null}
            {property.unit ? (
              <Link href="/expensas">
                <Button size="sm" variant="outline">
                  Cargar expensas ({property.unit.complex.name})
                </Button>
              </Link>
            ) : null}
            <Link href={`/gestion/propiedades/${property.id}/historial`}>
              <Button size="sm">Historial</Button>
            </Link>
          </div>
        }
      />

      <PropertyFolderPanel
        propertyId={property.id}
        currentUserId={session.user.id}
        staff={staff.map((member) => member.user)}
        reminder={
          property.callReminder
            ? {
                dateKey: property.callReminder.dateKey,
                note: property.callReminder.note,
                assigneeId: property.callReminder.assigneeId,
                status: property.callReminder.status,
              }
            : null
        }
        offers={property.purchaseOffers.map((offer) => ({
          id: offer.id,
          buyerName: offer.buyerName,
          amount: offer.amount.toString(),
          currency: offer.currency,
          paymentTerms: offer.paymentTerms,
          notes: offer.notes,
          status: offer.status,
          rejectionReason: offer.rejectionReason,
          createdAt: offer.createdAt.toISOString(),
        }))}
      />

      <PropertyImagesManager propertyId={property.id} images={property.images} />

      <PropertyForm
        mode="edit"
        owners={owners}
        units={units
          .filter((u) => !u.property || u.property.id === property.id)
          .map((u) => ({
            id: u.id,
            label: `${u.complex.name} · ${u.code}`,
          }))}
        property={{
          id: property.id,
          title: property.title,
          description: property.description,
          propertyType: property.propertyType,
          operationType: property.operationType,
          status: property.status,
          price: property.price.toString(),
          rentPrice: property.rentPrice?.toString() ?? null,
          currency: property.currency,
          rentCurrency: property.rentCurrency,
          address: property.address,
          city: property.city,
          neighborhood: property.neighborhood,
          province: property.province,
          rooms: property.rooms,
          bathrooms: property.bathrooms,
          areaM2: property.areaM2?.toString() ?? null,
          amenities: property.amenities,
          videoUrl: property.videoUrl,
          unitId: property.unitId,
          ownerId: property.ownerships[0]?.ownerId ?? null,
          coverImageUrl: property.images.find((i) => i.isCover)?.url ?? null,
          listedPublic: property.publishedAt != null,
        }}
      />
    </div>
  );
}
