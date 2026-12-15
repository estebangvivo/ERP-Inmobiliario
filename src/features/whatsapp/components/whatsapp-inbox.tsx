"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { ChatThread } from "@/features/whatsapp/components/chat-thread";
import { SessionList } from "@/features/whatsapp/components/session-list";
import { WhatsAppSetupBanner } from "@/features/whatsapp/components/whatsapp-setup-banner";
import { useWhatsAppInboxRealtime } from "@/features/whatsapp/components/use-inbox-realtime";
import type { EligibleWhatsAppAgent } from "@/features/whatsapp/services/agent-eligibility";
import type {
  BotPayload,
  MessageListItem,
  SessionListItem,
} from "@/features/whatsapp/lib/types";
import type { WhatsAppAgentArea } from "@prisma/client";
import { cn } from "@/lib/utils";

type ThreadData = {
  session: {
    id: string;
    waContactPhone: string;
    waContactName: string | null;
    status: SessionListItem["status"];
    assignedAgentName: string | null;
    assignedAgentId: string | null;
    requestedArea: WhatsAppAgentArea | null;
    botPayload: BotPayload | null;
    leadId: string | null;
    leadName: string | null;
    customerWindowOpen?: boolean;
    hasOpenerTemplate?: boolean;
  };
  messages: MessageListItem[];
};

export function WhatsAppInbox({
  sessions,
  thread,
  selectedSessionId,
  currentUserId,
  configured,
  eligibleAgents = [],
  isAdmin = false,
  orgAreas = [],
}: {
  sessions: SessionListItem[];
  thread: ThreadData | null;
  selectedSessionId?: string;
  currentUserId: string;
  configured: boolean;
  eligibleAgents?: EligibleWhatsAppAgent[];
  isAdmin?: boolean;
  orgAreas?: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const showThreadOnMobile = Boolean(selectedSessionId && thread);

  const onRealtime = useCallback(() => {
    router.refresh();
  }, [router]);

  useWhatsAppInboxRealtime(onRealtime);

  return (
    <div className="space-y-4">
      {!configured ? <WhatsAppSetupBanner isAdmin={isAdmin} /> : null}

      <div className="flex flex-wrap gap-2 text-sm">
        <Link
          href="/whatsapp"
          className="rounded-md bg-[var(--primary)] px-3 py-1.5 font-medium text-[var(--primary-foreground)]"
        >
          Inbox
        </Link>
        <Link
          href="/whatsapp/equipo"
          className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--muted)]"
        >
          Equipo
        </Link>
      </div>

      <div className="grid h-[min(78dvh,820px)] min-h-[420px] gap-4 lg:grid-cols-[340px_1fr]">
        <div
          className={cn(
            "flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]",
            showThreadOnMobile ? "hidden lg:flex" : "flex",
          )}
        >
          <div className="shrink-0 border-b border-[var(--border)] px-4 py-3">
            <p className="text-sm font-semibold">Bandeja</p>
            <p className="text-xs text-[var(--muted-foreground)]">
              {sessions.filter((s) => s.status === "WAITING_AGENT").length} en
              espera
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <SessionList
              sessions={sessions}
              selectedId={selectedSessionId}
              currentUserId={currentUserId}
              eligibleAgents={eligibleAgents}
              isAdmin={isAdmin}
              orgAreas={orgAreas}
            />
          </div>
        </div>

        <div
          className={cn(
            "min-h-0 min-w-0",
            showThreadOnMobile ? "block" : "hidden lg:block",
          )}
        >
          {thread ? (
            <ChatThread
              session={thread.session}
              messages={thread.messages}
              canReply={configured}
              currentUserId={currentUserId}
              mobileBackHref="/whatsapp"
            />
          ) : (
            <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)] p-8 text-sm text-[var(--muted-foreground)]">
              Seleccioná una conversación de la bandeja.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
