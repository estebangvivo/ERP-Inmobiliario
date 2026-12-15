import { notFound } from "next/navigation";
import { PurchaseOfferSheet } from "@/components/erp/folder-print-sheets";
import { organizationLogoSrc } from "@/features/settings/lib/organization-logo";
import {
  formatOfferAmount,
  joinPeople,
} from "@/features/properties/lib/folder-copy";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";

type Params = Promise<{ id: string; offerId: string }>;

export default async function PurchaseOfferPrintPage({
  params,
}: {
  params: Params;
}) {
  const session = await requireStaff();
  const { id, offerId } = await params;

  const [offer, organization] = await Promise.all([
    prisma.propertyPurchaseOffer.findFirst({
      where: {
        id: offerId,
        propertyId: id,
        organizationId: session.organizationId,
      },
      include: {
        property: {
          include: {
            ownerships: { include: { owner: { select: { name: true } } } },
          },
        },
      },
    }),
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, logoUrl: true },
    }),
  ]);

  if (!offer) notFound();

  const property = offer.property;
  const propertyLine = [property.address, property.city, property.province]
    .filter(Boolean)
    .join(", ");

  return (
    <PurchaseOfferSheet
      backHref={`/gestion/propiedades/${property.id}`}
      logoUrl={organizationLogoSrc(organization?.logoUrl)}
      organizationName={organization?.name ?? "Inmobiliaria"}
      propertyLine={propertyLine}
      sellers={joinPeople(property.ownerships.map((row) => row.owner.name))}
      buyer={offer.buyerName}
      amount={formatOfferAmount(offer.amount.toString(), offer.currency)}
      paymentTerms={offer.paymentTerms}
      notes={offer.notes ?? ""}
    />
  );
}
