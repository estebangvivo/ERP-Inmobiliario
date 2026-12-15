import { notFound } from "next/navigation";
import { FolderCoverSheet } from "@/components/erp/folder-print-sheets";
import { organizationLogoSrc } from "@/features/settings/lib/organization-logo";
import {
  joinPeople,
  ownerPhoneLine,
} from "@/features/properties/lib/folder-copy";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";
import { PROPERTY_TYPE_LABELS } from "@/server/validators/property";

type Params = Promise<{ id: string }>;

export default async function PropertyCoverPage({ params }: { params: Params }) {
  const session = await requireStaff();
  const { id } = await params;

  const [property, organization] = await Promise.all([
    prisma.property.findFirst({
      where: { id, organizationId: session.organizationId },
      include: {
        ownerships: {
          include: {
            owner: { select: { name: true, phone: true, phone2: true } },
          },
        },
      },
    }),
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, logoUrl: true },
    }),
  ]);

  if (!property) notFound();

  const owners = property.ownerships.map((row) => row.owner);

  return (
    <FolderCoverSheet
      backHref={`/gestion/propiedades/${property.id}`}
      logoUrl={organizationLogoSrc(organization?.logoUrl)}
      organizationName={organization?.name ?? "Inmobiliaria"}
      owners={joinPeople(owners.map((owner) => owner.name))}
      phone={ownerPhoneLine(owners)}
      propertyKind={PROPERTY_TYPE_LABELS[property.propertyType]}
      address={property.address}
      neighborhood={property.neighborhood ?? ""}
    />
  );
}
