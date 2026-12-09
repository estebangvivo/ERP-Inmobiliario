"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const EMOJI_GROUPS: Array<{ label: string; emojis: string[] }> = [
  {
    label: "Frecuentes",
    emojis: [
      "😀",
      "😃",
      "😄",
      "😁",
      "😅",
      "😂",
      "🙂",
      "😉",
      "😊",
      "😍",
      "😘",
      "🤔",
      "😮",
      "😢",
      "😭",
      "😤",
      "👍",
      "👎",
      "👏",
      "🙏",
      "👌",
      "✌️",
      "🤝",
      "💪",
      "❤️",
      "🧡",
      "💛",
      "💚",
      "💙",
      "💜",
      "✅",
      "❌",
      "⚠️",
      "🎉",
      "🔥",
      "⭐",
    ],
  },
  {
    label: "Gestos",
    emojis: [
      "👋",
      "🤚",
      "🖐️",
      "✋",
      "🖖",
      "🤏",
      "👈",
      "👉",
      "👆",
      "👇",
      "☝️",
      "🫵",
      "👀",
      "💬",
      "💭",
      "🕐",
      "📍",
      "🏠",
      "🔑",
      "📝",
      "📎",
      "📷",
      "📞",
      "📧",
    ],
  },
  {
    label: "Inmobiliaria",
    emojis: [
      "🏢",
      "🏘️",
      "🏡",
      "🏗️",
      "🛠️",
      "🔧",
      "🔨",
      "🚪",
      "🪟",
      "🚰",
      "💡",
      "🔌",
      "🧾",
      "💰",
      "💵",
      "💳",
      "📅",
      "🗓️",
      "🚗",
      "🛵",
      "📦",
      "📄",
      "✍️",
      "🔔",
    ],
  },
];

export function EmojiPickerPanel({
  open,
  onPick,
  onClose,
  className,
}: {
  open: boolean;
  onPick: (emoji: string) => void;
  onClose: () => void;
  className?: string;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (panelRef.current && target && !panelRef.current.contains(target)) {
        onClose();
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      className={cn(
        "absolute bottom-full left-0 z-30 mb-2 w-[min(100vw-2rem,20rem)] rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg",
        className,
      )}
      role="dialog"
      aria-label="Elegir emoji"
    >
      <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
        {EMOJI_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1 px-1 text-[10px] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              {group.label}
            </p>
            <div className="grid grid-cols-8 gap-0.5">
              {group.emojis.map((emoji) => (
                <button
                  key={`${group.label}-${emoji}`}
                  type="button"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-lg hover:bg-[var(--muted)]"
                  onClick={() => onPick(emoji)}
                  title={emoji}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
