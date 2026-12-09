"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from "react";
import { Paperclip, Smile, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmojiPickerPanel } from "@/features/whatsapp/components/emoji-picker";
import {
  ATTACHMENT_ACCEPT,
  validateAttachmentFile,
} from "@/features/whatsapp/lib/media";
import { cn } from "@/lib/utils";

type PendingFile = {
  id: string;
  file: File;
  previewUrl?: string;
};

function filesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];
  const pasted: File[] = [];
  const seen = new Set<string>();

  const pushFile = (file: File) => {
    const key = `${file.name}-${file.size}-${file.type}-${file.lastModified}`;
    if (seen.has(key)) return;
    seen.add(key);
    const name =
      file.name && file.name !== "image.png"
        ? file.name
        : `captura-${Date.now()}.png`;
    pasted.push(
      new File([file], name, {
        type: file.type || "image/png",
        lastModified: Date.now(),
      }),
    );
  };

  if (data.files?.length) {
    for (const file of Array.from(data.files)) pushFile(file);
  }
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file) pushFile(file);
  }
  return pasted;
}

export function ChatComposer({
  hiddenFields,
  placeholder,
  disabled,
  pending,
  onSubmit,
  className,
  multiline = false,
  defaultBody = "",
  submitLabel = "Enviar",
}: {
  hiddenFields?: Record<string, string>;
  placeholder: string;
  disabled?: boolean;
  pending?: boolean;
  onSubmit: (formData: FormData) => void | Promise<void>;
  className?: string;
  multiline?: boolean;
  defaultBody?: string;
  submitLabel?: string;
}) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const selectionRef = useRef<{ start: number; end: number }>({
    start: defaultBody.length,
    end: defaultBody.length,
  });
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [body, setBody] = useState(defaultBody);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      for (const f of files) {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      }
    };
  }, [files]);

  const addFiles = useCallback((list: FileList | File[]) => {
    const incoming = Array.from(list);
    if (incoming.length === 0) return;
    setError(null);
    setFiles((prev) => {
      const next = [...prev];
      for (const file of incoming) {
        const validated = validateAttachmentFile({
          name: file.name,
          type: file.type,
          size: file.size,
        });
        if (!validated.ok) {
          setError(validated.error);
          continue;
        }
        const previewUrl = file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : undefined;
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          previewUrl,
        });
      }
      return next.slice(0, 8);
    });
  }, []);

  function removeFile(id: string) {
    setFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  }

  function rememberSelection() {
    const el = textRef.current;
    if (!el) return;
    selectionRef.current = {
      start: el.selectionStart ?? el.value.length,
      end: el.selectionEnd ?? el.value.length,
    };
  }

  function insertEmoji(emoji: string) {
    const el = textRef.current;
    const start = el?.selectionStart ?? selectionRef.current.start;
    const end = el?.selectionEnd ?? selectionRef.current.end;
    const next = `${body.slice(0, start)}${emoji}${body.slice(end)}`;
    setBody(next);
    const caret = start + emoji.length;
    selectionRef.current = { start: caret, end: caret };
    requestAnimationFrame(() => {
      const field = textRef.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(caret, caret);
    });
  }

  function handlePaste(
    event: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) {
    const pasted = filesFromClipboard(event.clipboardData);
    if (pasted.length > 0) {
      event.preventDefault();
      addFiles(pasted);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || pending) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    for (const key of Object.keys(hiddenFields ?? {})) {
      formData.set(key, hiddenFields![key]!);
    }
    formData.set("body", body);
    formData.delete("files");
    for (const item of files) {
      formData.append("files", item.file, item.file.name);
    }
    if (!body.trim() && files.length === 0) {
      setError("Escribí un mensaje o adjuntá un archivo.");
      return;
    }
    setError(null);
    setEmojiOpen(false);
    await onSubmit(formData);
    form.reset();
    setBody("");
    selectionRef.current = { start: 0, end: 0 };
    setFiles((prev) => {
      for (const f of prev) {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      }
      return [];
    });
    textRef.current?.focus();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={cn("shrink-0 border-t border-[var(--border)] p-3", className)}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (disabled || pending) return;
        if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
      }}
    >
      {Object.entries(hiddenFields ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      {files.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-2">
          {files.map((item) => (
            <div
              key={item.id}
              className="relative flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-2 py-1.5 text-xs"
            >
              {item.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.previewUrl}
                  alt=""
                  className="h-10 w-10 rounded object-cover"
                />
              ) : (
                <span className="max-w-[140px] truncate">{item.file.name}</span>
              )}
              <button
                type="button"
                className="rounded p-0.5 hover:bg-[var(--muted)]"
                onClick={() => removeFile(item.id)}
                aria-label="Quitar archivo"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {error ? (
        <p className="mb-2 text-xs text-[var(--destructive)]">{error}</p>
      ) : null}

      <div
        className={cn(
          "relative flex gap-2 pb-[env(safe-area-inset-bottom)]",
          multiline ? "items-start" : "items-end",
        )}
      >
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          accept={ATTACHMENT_ACCEPT}
          multiple
          className="sr-only"
          disabled={disabled || pending}
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <div className="relative shrink-0">
          <div className="flex gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              disabled={disabled || pending}
              title="Adjuntar archivo"
              onClick={() => {
                setEmojiOpen(false);
                fileInputRef.current?.click();
              }}
            >
              <Paperclip className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              disabled={disabled || pending}
              title="Emojis"
              aria-expanded={emojiOpen}
              aria-haspopup="dialog"
              onClick={() => setEmojiOpen((open) => !open)}
            >
              <Smile className="h-4 w-4" />
            </Button>
          </div>
          <EmojiPickerPanel
            open={emojiOpen}
            onClose={() => setEmojiOpen(false)}
            onPick={insertEmoji}
          />
        </div>
        {multiline ? (
          <Textarea
            ref={textRef as React.RefObject<HTMLTextAreaElement>}
            name="body"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onSelect={rememberSelection}
            onKeyUp={rememberSelection}
            onClick={rememberSelection}
            placeholder={
              disabled
                ? placeholder
                : `${placeholder} (podés pegar una captura o Ctrl+V)`
            }
            disabled={disabled || pending}
            required={files.length === 0}
            className="min-w-0 flex-1"
            onPaste={handlePaste}
          />
        ) : (
          <Input
            ref={textRef as React.RefObject<HTMLInputElement>}
            name="body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onSelect={rememberSelection}
            onKeyUp={rememberSelection}
            onClick={rememberSelection}
            placeholder={
              disabled
                ? placeholder
                : `${placeholder} (podés pegar una captura)`
            }
            disabled={disabled || pending}
            required={files.length === 0}
            className="min-w-0 flex-1"
            onPaste={handlePaste}
          />
        )}
        <Button type="submit" className="shrink-0" disabled={disabled || pending}>
          {pending ? "…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
