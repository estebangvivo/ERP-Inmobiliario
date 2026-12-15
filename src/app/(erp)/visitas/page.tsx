import { PageHeader } from "@/components/erp/page-chrome";
import { VisitBookingsPanel } from "@/components/erp/visit-bookings-panel";
import { VisitScheduleSettings } from "@/components/erp/visit-schedule-settings";
import { requireModule } from "@/lib/session";
import {
  getVisitScheduleSettings,
  listOrganizationVisitBookings,
  listVisitStaffOptions,
} from "@/server/actions/visit-bookings";

export const dynamic = "force-dynamic";

export default async function VisitasPage({
  searchParams,
}: {
  searchParams: Promise<{ llamar?: string }>;
}) {
  const [session, bookings, staff, scheduleSettings, params] = await Promise.all([
    requireModule("consultas"),
    listOrganizationVisitBookings(),
    listVisitStaffOptions(),
    getVisitScheduleSettings(),
    searchParams,
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Visitas"
        description={`Turnos del portal (${scheduleSettings.summary}). Asigná un agente y mirá el calendario semanal.`}
      />
      <VisitScheduleSettings initial={scheduleSettings} />
      <VisitBookingsPanel
        bookings={bookings}
        staff={staff}
        schedule={scheduleSettings.schedule}
        currentUserId={session.user.id}
        initialReminderBookingId={params.llamar ?? null}
      />
    </div>
  );
}
