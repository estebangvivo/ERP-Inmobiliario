"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createDeskThreadAction,
  sendDeskMessageAction,
} from "@/features/whatsapp/actions/desk-actions";
import { ChatComposer } from "@/features/whatsapp/components/chat-composer";
import { ChatMediaBubble } from "@/features/whatsapp/components/chat-media-bubble";
import { useWhatsAppInboxRealtime } from "@/features/whatsapp/components/use-inbox-realtime";
import { useStaffNotifications } from "@/features/whatsapp/components/staff-message-notifications";
import { WHATSAPP_AGENT_AREA_LABELS } from "@/features/whatsapp/lib/areas";
import { formatDateTimeAR } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { WhatsAppAgentArea } from "@prisma/client";

type AgentOption = {
  userId: string;
  name: string;
  email: string;
  areas: WhatsAppAgentArea[];
};

type ThreadListItem = {
  id: string;
  title: string | null;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  unread?: boolean;
  participants: { userId: string; name: string }[];
  relatedWhatsAppSession: {
    id: string;
    name: string;
    area: WhatsAppAgentArea | null;
  } | null;
};

type ThreadDetail = {
  id: string;
  title: string | null;
  participants: { userId: string; name: string; email: string }[];
  relatedWhatsAppSession: {
    id: string;
    name: string;
    phone: string;
    area: WhatsAppAgentArea | null;
    status: string;
  } | null;
  messages: {
    id: string;
    body: string;
    senderId: string;
    senderName: string;
    createdAt: string;
    messageType?: string;
    mediaUrl?: string | null;
    mediaMimeType?: string | null;
    mediaFileName?: string | null;
    mediaSizeBytes?: number | null;
    hasMedia?: boolean;
  }[];
};

export function DeskChatPanel({
  threads,
  thread,
  agents,
  currentUserId,
  selectedThreadId,
  prefill,
}: {
  threads: ThreadListItem[];
  thread: ThreadDetail | null;
  agents: AgentOption[];
  currentUserId: string;
  selectedThreadId?: string;
  prefill?: { sessionId: string; title: string; summary: string } | null;
}) {
  const router = useRouter();
  const notifications = useStaffNotifications();
  const [pending, startTransition] = useTransition();
  const [showNew, setShowNew] = useState(Boolean(prefill));
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  const [title, setTitle] = useState(prefill?.title ?? "");
  const [composerKey, setComposerKey] = useState(0);
  const [defaultBody, setDefaultBody] = useState(prefill?.summary ?? "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (prefill) {
      setShowNew(true);
      setTitle(prefill.title);
      setDefaultBody(prefill.summary);
      setComposerKey((k) => k + 1);
    }
  }, [prefill]);

  useEffect(() => {
    if (!selectedThreadId || !notifications) return;
    const wasUnread = threads.some(
      (t) => t.id === selectedThreadId && t.unread,
    );
    if (wasUnread) notifications.clearDeskUnreadDelta(1);
  }, [selectedThreadId, threads, notifications]);

  useWhatsAppInboxRealtime(() => router.refresh());

  const otherParticipants = useMemo(() => {
    if (!thread) return "";
    return thread.participants
      .filter((p) => p.userId !== currentUserId)
      .map((p) => p.name)
      .join(", ");
  }, [thread, currentUserId]);

  function toggleAgent(userId: string) {
    setSelectedAgents((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  }

  function createThread(formData: FormData) {
    return new Promise<void>((resolve) => {
      setError(null);
      if (selectedAgents.length === 0) {
        setError("Elegí al menos un compañero.");
        resolve();
        return;
      }
      for (const userId of selectedAgents) {
        formData.append("participantUserIds", userId);
      }
      if (title.trim()) formData.set("title", title.trim());
      if (prefill?.sessionId) {
        formData.set("relatedWhatsAppSessionId", prefill.sessionId);
      }
      startTransition(async () => {
        const result = await createDeskThreadAction(formData);
        if (!result.ok) {
          setError(result.error ?? "Error");
          resolve();
          return;
        }
        setShowNew(false);
        setSelectedAgents([]);
        setTitle("");
        setDefaultBody("");
        setComposerKey((k) => k + 1);
        router.push(`/whatsapp/equipo?thread=${result.threadId}`);
        router.refresh();
        resolve();
      });
    });
  }

  function sendReply(formData: FormData) {
    return new Promise<void>((resolve) => {
      startTransition(async () => {
        const result = await sendDeskMessageAction(null, formData);
        if (result.ok) router.refresh();
        else if (result.error) window.alert(result.error);
        resolve();
      });
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <Link
          href="/whatsapp"
          className="rounded-md border border-[var(--border)] px-3 py-1.5 hover:bg-[var(--muted)]"
        >
          Inbox
        </Link>
        <Link
          href="/whatsapp/equipo"
          className="rounded-md bg-[var(--primary)] px-3 py-1.5 font-medium text-[var(--primary-foreground)]"
        >
          Equipo
        </Link>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setShowNew((v) => !v)}
        >
          {showNew ? "Cancelar" : "Nuevo chat"}
        </Button>
      </div>

      {showNew ? (
        <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <h3 className="font-semibold">Nueva conversación interna</h3>
          <div className="space-y-1">
            <Label>Título (opcional)</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Participantes</Label>
            <div className="flex flex-wrap gap-2">
              {agents.map((a) => {
                const active = selectedAgents.includes(a.userId);
                return (
                  <button
                    key={a.userId}
                    type="button"
                    onClick={() => toggleAgent(a.userId)}
                    className={cn(
                      "rounded-md border px-3 py-1 text-xs",
                      active
                        ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "border-[var(--border)]",
                    )}
                  >
                    {a.name}
                    {a.areas.length
                      ? ` · ${a.areas.map((x) => WHATSAPP_AGENT_AREA_LABELS[x]).join("/")}`
                      : ""}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1">
            <Label>Mensaje</Label>
            <p className="text-xs text-[var(--muted-foreground)]">
              Podés pegar una captura (Ctrl+V / Cmd+V) o adjuntar archivos con el clip.
            </p>
            <ChatComposer
              key={composerKey}
              multiline
              defaultBody={defaultBody}
              pending={pending}
              placeholder="Escribí el mensaje inicial…"
              submitLabel="Crear conversación"
              className="rounded-lg border border-[var(--border)]"
              onSubmit={createThread}
            />
          </div>
          {error ? (
            <p className="text-sm text-[var(--destructive)]">{error}</p>
          ) : null}
        </section>
      ) : null}

      <div className="grid h-[min(78dvh,820px)] min-h-[420px] gap-4 lg:grid-cols-[300px_1fr]">
        <div
          className={cn(
            "min-h-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]",
            selectedThreadId && thread && !showNew ? "hidden lg:block" : "block",
          )}
        >
          <div className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold">
            Hilos
          </div>
          {threads.length === 0 ? (
            <p className="p-4 text-sm text-[var(--muted-foreground)]">
              Todavía no hay chats internos.
            </p>
          ) : (
            <ul className="max-h-full divide-y divide-[var(--border)] overflow-y-auto">
              {threads.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() =>
                      router.push(`/whatsapp/equipo?thread=${t.id}`)
                    }
                    className={cn(
                      "w-full px-4 py-3 text-left hover:bg-[var(--muted)]/50",
                      selectedThreadId === t.id && "bg-[var(--muted)]/70",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={cn(
                          "truncate text-sm",
                          t.unread ? "font-semibold" : "font-medium",
                        )}
                      >
                        {t.title ||
                          t.participants
                            .filter((p) => p.userId !== currentUserId)
                            .map((p) => p.name)
                            .join(", ") ||
                          "Chat"}
                      </p>
                      {t.unread ? (
                        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-[var(--muted-foreground)]">
                      {t.lastMessagePreview ?? "Sin mensajes"}
                    </p>
                    {t.relatedWhatsAppSession ? (
                      <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">
                        WA: {t.relatedWhatsAppSession.name}
                        {t.relatedWhatsAppSession.area
                          ? ` · ${WHATSAPP_AGENT_AREA_LABELS[t.relatedWhatsAppSession.area]}`
                          : ""}
                      </p>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-col rounded-xl border border-[var(--border)] bg-[var(--card)]",
            selectedThreadId && thread && !showNew
              ? "flex"
              : "hidden lg:flex",
          )}
        >
          {thread ? (
            <>
              <div className="shrink-0 border-b border-[var(--border)] px-4 py-3">
                <Link
                  href="/whatsapp/equipo"
                  className="mb-2 inline-flex items-center text-xs font-medium text-[var(--primary)] hover:underline lg:hidden"
                >
                  ← Volver a hilos
                </Link>
                <p className="font-semibold">
                  {thread.title || otherParticipants || "Chat interno"}
                </p>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {thread.participants.map((p) => p.name).join(", ")}
                </p>
                {thread.relatedWhatsAppSession ? (
                  <Link
                    href={`/whatsapp?session=${thread.relatedWhatsAppSession.id}`}
                    className="mt-1 inline-block text-xs text-[var(--primary)] hover:underline"
                  >
                    Ver chat WhatsApp · {thread.relatedWhatsAppSession.name}
                  </Link>
                ) : null}
              </div>
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {thread.messages.map((m) => {
                  const mine = m.senderId === currentUserId;
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "max-w-[85%] rounded-lg px-3 py-2 text-sm",
                        mine
                          ? "ml-auto bg-[var(--primary)] text-[var(--primary-foreground)]"
                          : "bg-[var(--muted)]",
                      )}
                    >
                      <ChatMediaBubble
                        outbound={mine}
                        messageType={m.messageType}
                        mediaUrl={m.mediaUrl}
                        mediaMimeType={m.mediaMimeType}
                        mediaFileName={m.mediaFileName}
                        mediaSizeBytes={m.mediaSizeBytes}
                        hasMedia={m.hasMedia}
                      />
                      <p className="whitespace-pre-wrap">{m.body}</p>
                      <p className="mt-1 text-[10px] opacity-70">
                        {m.senderName} · {formatDateTimeAR(m.createdAt)}
                      </p>
                    </div>
                  );
                })}
              </div>
              <ChatComposer
                hiddenFields={{ threadId: thread.id }}
                pending={pending}
                placeholder="Escribí a tu equipo…"
                onSubmit={sendReply}
              />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--muted-foreground)]">
              Seleccioná un hilo o creá uno nuevo.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
