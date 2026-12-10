import Link from "next/link";
import { PageHeader } from "@/components/erp/page-chrome";
import { WhatsAppInbox } from "@/features/whatsapp/components/whatsapp-inbox";
import { isWhatsAppConfiguredForOrg } from "@/features/whatsapp/lib/config";
import {
  getWhatsAppThreadAction,
  listWhatsAppSessionsAction,
} from "@/features/whatsapp/actions/inbox-actions";
import { listWhatsAppEligibleAgents } from "@/features/whatsapp/services/agent-eligibility";
import { listActiveOrgAreasForInbox } from "@/features/whatsapp/services/org-area-service";
import { requireModule, requireStaff } from "@/lib/session";

type SearchParams = Promise<{ session?: string }>;

async function loadEligibleAgents(organizationId: string) {
  try {
    return await listWhatsAppEligibleAgents(organizationId);
  } catch {
    return [];
  }
}

export default async function WhatsAppInboxPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await requireModule("whatsapp");
  await requireStaff();
  const params = await searchParams;
  const selectedSessionId = params.session?.trim();

  const [sessions, thread, eligibleAgents, configured, orgAreas] =
    await Promise.all([
      listWhatsAppSessionsAction(),
      selectedSessionId
        ? getWhatsAppThreadAction(selectedSessionId)
        : Promise.resolve(null),
      loadEligibleAgents(session.organizationId),
      isWhatsAppConfiguredForOrg(session.organizationId),
      listActiveOrgAreasForInbox(session.organizationId),
    ]);

  const isAdmin = session.organizationRole === "ADMIN";
  const areaSummary =
    orgAreas.length > 0
      ? orgAreas.map((a) => a.name).join(", ")
      : "Ventas/Alquileres, Obras, Contratos y Caja";

  return (
    <div className="space-y-6">
      <PageHeader
        title="WhatsApp"
        description={`Inbox por área: ${areaSummary}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/whatsapp/equipo"
              className="inline-flex h-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm font-medium hover:bg-[var(--muted)]"
            >
              Equipo
            </Link>
            {isAdmin ? (
              <Link
                href="/whatsapp/configuracion"
                className="inline-flex h-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm font-medium hover:bg-[var(--muted)]"
              >
                Configuración
              </Link>
            ) : null}
          </div>
        }
      />
      <WhatsAppInbox
        sessions={sessions}
        thread={thread}
        selectedSessionId={selectedSessionId}
        currentUserId={session.user.id}
        configured={configured}
        eligibleAgents={eligibleAgents}
        isAdmin={isAdmin}
        orgAreas={orgAreas}
      />
    </div>
  );
}
