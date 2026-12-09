import { validateAttachmentFile } from "@/features/whatsapp/lib/media";

export type ParsedAttachment = {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
};

/** Lee archivos de FormData (`files` o `file`). */
export async function parseAttachmentsFromFormData(
  formData: FormData,
): Promise<{ attachments: ParsedAttachment[]; error?: string }> {
  const raw = [
    ...formData.getAll("files"),
    ...formData.getAll("file"),
  ].filter((f): f is File => f instanceof File && f.size > 0);

  const attachments: ParsedAttachment[] = [];
  for (const file of raw) {
    const mimeType = file.type || "application/octet-stream";
    const validated = validateAttachmentFile({
      name: file.name,
      type: mimeType,
      size: file.size,
    });
    if (!validated.ok) {
      return { attachments: [], error: validated.error };
    }
    attachments.push({
      buffer: Buffer.from(await file.arrayBuffer()),
      mimeType,
      fileName: file.name || `archivo-${attachments.length + 1}`,
    });
  }
  return { attachments };
}
