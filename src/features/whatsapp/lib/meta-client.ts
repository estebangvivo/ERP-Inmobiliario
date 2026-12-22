import type { WhatsAppCredentials } from "@/features/whatsapp/lib/config";

export class WhatsAppApiError extends Error {
  readonly code?: number;

  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "WhatsAppApiError";
    const payload = details as
      | { error?: { code?: number }; code?: number }
      | undefined;
    const code =
      typeof details === "number"
        ? details
        : payload?.error?.code ?? payload?.code;
    this.code = typeof code === "number" ? code : undefined;
  }
}

function metaErrorMessage(data: unknown, fallback: string): string {
  const err = (data as { error?: Record<string, unknown> } | null)?.error;
  if (!err || typeof err !== "object") return fallback;
  const userMsg =
    typeof err.error_user_msg === "string" ? err.error_user_msg.trim() : "";
  const userTitle =
    typeof err.error_user_title === "string"
      ? err.error_user_title.trim()
      : "";
  const message = typeof err.message === "string" ? err.message.trim() : "";
  const code = err.code != null ? ` (#${err.code})` : "";
  const sub =
    err.error_subcode != null ? ` [${err.error_subcode}]` : "";
  if (userMsg && userTitle) return `${userTitle}: ${userMsg}${code}${sub}`;
  if (userMsg) return `${userMsg}${code}${sub}`;
  if (message) return `${message}${code}${sub}`;
  return fallback;
}

/** Meta bloquea texto libre si el cliente no escribió en las últimas 24 h. */
export function isReengagementError(err: unknown): boolean {
  if (!(err instanceof WhatsAppApiError)) return false;
  if (err.code === 131047 || err.code === 470) return true;
  const text = err.message.toLowerCase();
  return (
    text.includes("re-engagement") ||
    text.includes("24 hour") ||
    text.includes("24 hours") ||
    text.includes("customer care window")
  );
}

type SendTextInput = {
  credentials: WhatsAppCredentials;
  toPhone: string;
  body: string;
};

type SendListInput = {
  credentials: WhatsAppCredentials;
  toPhone: string;
  body: string;
  buttonLabel: string;
  rows: Array<{ id: string; title: string; description?: string }>;
};

function graphUrl(credentials: WhatsAppCredentials, path: string): string {
  return `https://graph.facebook.com/${credentials.graphApiVersion}/${path}`;
}

async function postMessage(
  credentials: WhatsAppCredentials,
  payload: Record<string, unknown>,
): Promise<{ messages?: Array<{ id: string }> }> {
  const res = await fetch(
    graphUrl(credentials, `${credentials.phoneNumberId}/messages`),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    },
  );

  const data = (await res.json().catch(() => ({}))) as {
    error?: {
      message?: string;
      code?: number;
      error_data?: { details?: string };
    };
    messages?: Array<{ id: string }>;
  };

  if (!res.ok) {
    const details = data.error?.error_data?.details;
    const message = [metaErrorMessage(data, ""), details]
      .filter(Boolean)
      .join(" — ");
    throw new WhatsAppApiError(
      message || `WhatsApp API error ${res.status}`,
      res.status,
      data,
    );
  }

  return data;
}

function phoneCandidates(toPhone: string): string[] {
  const digits = toPhone.replace(/\D/g, "");
  const out: string[] = [];
  const push = (v: string) => {
    if (v && !out.includes(v)) out.push(v);
  };
  push(digits);
  push(toPhone.trim());
  // AR: a veces Meta entrega/espera con o sin el 9 tras el 54.
  if (digits.startsWith("549") && digits.length >= 12) {
    push(`54${digits.slice(3)}`);
  } else if (
    digits.startsWith("54") &&
    !digits.startsWith("549") &&
    digits.length >= 11
  ) {
    push(`549${digits.slice(2)}`);
  }
  return out;
}

export async function sendWhatsAppText({
  credentials,
  toPhone,
  body,
}: SendTextInput): Promise<string | null> {
  const candidates = phoneCandidates(toPhone);
  let lastError: unknown;

  for (const to of candidates) {
    try {
      const data = await postMessage(credentials, {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: false, body },
      });
      return data.messages?.[0]?.id ?? null;
    } catch (err) {
      lastError = err;
      console.warn("whatsapp send text failed for", to, err);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new WhatsAppApiError("No se pudo enviar el mensaje de WhatsApp", 500);
}

/** Texto de plantilla: Meta no admite saltos de línea ni más de 1024 caracteres. */
export function sanitizeTemplateParam(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 1024);
}

export async function sendWhatsAppTemplate({
  credentials,
  toPhone,
  templateName,
  languageCode,
  bodyParameters = [],
}: {
  credentials: WhatsAppCredentials;
  toPhone: string;
  templateName: string;
  languageCode: string;
  bodyParameters?: string[];
}): Promise<string | null> {
  const candidates = phoneCandidates(toPhone);
  let lastError: unknown;
  const components =
    bodyParameters.length > 0
      ? [
          {
            type: "body",
            parameters: bodyParameters.map((text) => ({
              type: "text",
              text: sanitizeTemplateParam(text),
            })),
          },
        ]
      : undefined;

  for (const to of candidates) {
    try {
      const data = await postMessage(credentials, {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: languageCode },
          ...(components ? { components } : {}),
        },
      });
      return data.messages?.[0]?.id ?? null;
    } catch (err) {
      lastError = err;
      console.warn("whatsapp send template failed for", to, err);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new WhatsAppApiError("No se pudo enviar la plantilla de WhatsApp", 500);
}

export async function sendWhatsAppButtons({
  credentials,
  toPhone,
  body,
  buttons,
}: {
  credentials: WhatsAppCredentials;
  toPhone: string;
  body: string;
  buttons: Array<{ id: string; title: string }>;
}): Promise<string | null> {
  const data = await postMessage(credentials, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: toPhone,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body },
      action: {
        buttons: buttons.slice(0, 3).map((b) => ({
          type: "reply",
          reply: { id: b.id, title: b.title.slice(0, 20) },
        })),
      },
    },
  });
  return data.messages?.[0]?.id ?? null;
}

export async function sendWhatsAppList({
  credentials,
  toPhone,
  body,
  buttonLabel,
  rows,
}: SendListInput): Promise<string | null> {
  const data = await postMessage(credentials, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: toPhone,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: body },
      action: {
        button: buttonLabel.slice(0, 20),
        sections: [
          {
            title: "Opciones",
            rows: rows.slice(0, 10).map((r) => ({
              id: r.id,
              title: r.title.slice(0, 24),
              description: r.description?.slice(0, 72),
            })),
          },
        ],
      },
    },
  });
  return data.messages?.[0]?.id ?? null;
}

export async function markWhatsAppMessageRead(
  credentials: WhatsAppCredentials,
  waMessageId: string,
): Promise<boolean> {
  try {
    await postMessage(credentials, {
      messaging_product: "whatsapp",
      status: "read",
      message_id: waMessageId,
    });
    return true;
  } catch (err) {
    console.warn("markWhatsAppMessageRead", waMessageId, err);
    return false;
  }
}

export type DownloadedWhatsAppMedia = {
  buffer: Buffer;
  mimeType: string;
  fileSize: number;
};

const MAX_MEDIA_BYTES = 20 * 1024 * 1024; // 20MB (tope práctico WhatsApp + Postgres)

/**
 * Baja un archivo de media de la Cloud API (GET /{media-id} → URL temporal → binario).
 * La URL de Meta expira en ~5 minutos; hay que descargar al recibir el webhook.
 */
export async function downloadWhatsAppMedia(
  credentials: WhatsAppCredentials,
  mediaId: string,
): Promise<DownloadedWhatsAppMedia> {
  const metaUrl = new URL(
    graphUrl(credentials, mediaId.replace(/^\/+/, "")),
  );
  metaUrl.searchParams.set("phone_number_id", credentials.phoneNumberId);

  const metaRes = await fetch(metaUrl, {
    headers: { Authorization: `Bearer ${credentials.accessToken}` },
    cache: "no-store",
  });
  const metaJson = (await metaRes.json().catch(() => ({}))) as {
    url?: string;
    mime_type?: string;
    file_size?: number | string;
    error?: { message?: string };
  };

  if (!metaRes.ok || !metaJson.url) {
    throw new WhatsAppApiError(
      metaJson.error?.message ?? `No se pudo obtener URL de media ${mediaId}`,
      metaRes.status,
      metaJson,
    );
  }

  const declaredSize = Number(metaJson.file_size ?? 0);
  if (declaredSize > MAX_MEDIA_BYTES) {
    throw new WhatsAppApiError(
      `Media supera el límite de ${MAX_MEDIA_BYTES} bytes`,
      413,
      metaJson,
    );
  }

  const fileRes = await fetch(metaJson.url, {
    headers: { Authorization: `Bearer ${credentials.accessToken}` },
    cache: "no-store",
    redirect: "follow",
  });

  if (!fileRes.ok) {
    throw new WhatsAppApiError(
      `Error al descargar media (${fileRes.status})`,
      fileRes.status,
    );
  }

  const arrayBuffer = await fileRes.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_MEDIA_BYTES) {
    throw new WhatsAppApiError(
      `Media descargada supera el límite de ${MAX_MEDIA_BYTES} bytes`,
      413,
    );
  }

  const mimeType =
    metaJson.mime_type?.trim() ||
    fileRes.headers.get("content-type")?.split(";")[0]?.trim() ||
    "application/octet-stream";

  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType,
    fileSize: arrayBuffer.byteLength,
  };
}

export async function uploadWhatsAppMedia(input: {
  credentials: WhatsAppCredentials;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}): Promise<string> {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", input.mimeType);
  const bytes = new Uint8Array(input.buffer);
  form.append(
    "file",
    new Blob([bytes], { type: input.mimeType }),
    input.fileName || "file.bin",
  );

  const res = await fetch(
    graphUrl(input.credentials, `${input.credentials.phoneNumberId}/media`),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.credentials.accessToken}`,
      },
      body: form,
      cache: "no-store",
    },
  );

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.id) {
    throw new WhatsAppApiError(
      data.error?.message ?? `Error al subir media (${res.status})`,
      res.status,
      data,
    );
  }

  return data.id;
}

export async function sendWhatsAppMedia(input: {
  credentials: WhatsAppCredentials;
  toPhone: string;
  kind: "image" | "video" | "audio" | "document";
  mediaId: string;
  caption?: string;
  fileName?: string;
}): Promise<string | null> {
  const candidates = phoneCandidates(input.toPhone);
  let lastError: unknown;

  for (const to of candidates) {
    try {
      const mediaObject: Record<string, string> = { id: input.mediaId };
      if (input.caption && (input.kind === "image" || input.kind === "video" || input.kind === "document")) {
        mediaObject.caption = input.caption.slice(0, 1024);
      }
      if (input.kind === "document" && input.fileName) {
        mediaObject.filename = input.fileName.slice(0, 240);
      }

      const data = await postMessage(input.credentials, {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: input.kind,
        [input.kind]: mediaObject,
      });
      return data.messages?.[0]?.id ?? null;
    } catch (err) {
      lastError = err;
      console.warn("whatsapp send media failed for", to, err);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new WhatsAppApiError("No se pudo enviar el archivo de WhatsApp", 500);
}

async function resolveMetaAppId(
  credentials: WhatsAppCredentials,
  overrideAppId?: string | null,
): Promise<string> {
  const fromOverride = overrideAppId?.trim();
  if (fromOverride) return fromOverride;
  const fromEnv = process.env.META_APP_ID?.trim();
  if (fromEnv) return fromEnv;

  const url = new URL(
    `https://graph.facebook.com/${credentials.graphApiVersion}/debug_token`,
  );
  url.searchParams.set("input_token", credentials.accessToken);
  url.searchParams.set("access_token", credentials.accessToken);

  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as {
    data?: { app_id?: string };
    error?: { message?: string };
  };

  const appId = data.data?.app_id?.trim();
  if (!res.ok || !appId) {
    throw new WhatsAppApiError(
      metaErrorMessage(
        data,
        "No se pudo resolver el App ID de Meta. Pegá el App ID (Meta Developers → Configuración → Básico) en el formulario o en META_APP_ID.",
      ),
      res.status || 500,
      data,
    );
  }
  return appId;
}

/** Sube un JPEG y devuelve el handle para profile_picture_handle. */
export async function uploadWhatsAppProfilePictureHandle(input: {
  credentials: WhatsAppCredentials;
  buffer: Buffer;
  mimeType?: "image/jpeg";
  fileName?: string;
  metaAppId?: string | null;
}): Promise<string> {
  const mimeType = input.mimeType ?? "image/jpeg";
  const fileName = input.fileName ?? "profile.jpg";
  const appId = await resolveMetaAppId(input.credentials, input.metaAppId);
  const sessionUrl = new URL(
    `https://graph.facebook.com/${input.credentials.graphApiVersion}/${appId}/uploads`,
  );
  sessionUrl.searchParams.set("file_name", fileName);
  sessionUrl.searchParams.set("file_length", String(input.buffer.byteLength));
  sessionUrl.searchParams.set("file_type", mimeType);
  sessionUrl.searchParams.set("access_token", input.credentials.accessToken);

  const sessionRes = await fetch(sessionUrl.toString(), {
    method: "POST",
    cache: "no-store",
  });
  const sessionData = (await sessionRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!sessionRes.ok || !sessionData.id) {
    throw new WhatsAppApiError(
      metaErrorMessage(
        sessionData,
        `No se pudo abrir la sesión de upload (${sessionRes.status})`,
      ),
      sessionRes.status,
      sessionData,
    );
  }

  // encodeURI conserva "?" del sig=; no usar encodeURIComponent sobre el id completo.
  const uploadUrl = encodeURI(
    `https://graph.facebook.com/${input.credentials.graphApiVersion}/${sessionData.id}`,
  );

  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${input.credentials.accessToken}`,
      file_offset: "0",
    },
    // Bytes crudos: Content-Type image/* rompe el handle en varios casos.
    body: new Uint8Array(input.buffer),
    cache: "no-store",
  });
  const uploadData = (await uploadRes.json().catch(() => ({}))) as {
    h?: string;
    error?: { message?: string };
  };
  if (!uploadRes.ok || !uploadData.h) {
    throw new WhatsAppApiError(
      metaErrorMessage(
        uploadData,
        `No se pudo subir la foto de perfil (${uploadRes.status})`,
      ),
      uploadRes.status,
      uploadData,
    );
  }
  return uploadData.h;
}

export async function updateWhatsAppBusinessProfilePicture(input: {
  credentials: WhatsAppCredentials;
  profilePictureHandle: string;
}): Promise<void> {
  const res = await fetch(
    graphUrl(
      input.credentials,
      `${input.credentials.phoneNumberId}/whatsapp_business_profile`,
    ),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.credentials.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        profile_picture_handle: input.profilePictureHandle,
      }),
      cache: "no-store",
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    error?: { message?: string };
  };
  if (!res.ok || data.success === false) {
    throw new WhatsAppApiError(
      metaErrorMessage(
        data,
        `No se pudo actualizar la foto de perfil (${res.status})`,
      ),
      res.status,
      data,
    );
  }
}

/** Solicita cambio de nombre visible (queda en revisión de Meta). */
export async function requestWhatsAppDisplayName(input: {
  credentials: WhatsAppCredentials;
  displayName: string;
}): Promise<void> {
  const name = input.displayName.trim();
  if (!name) {
    throw new WhatsAppApiError("El nombre visible no puede estar vacío.", 400);
  }

  const url = new URL(
    graphUrl(input.credentials, input.credentials.phoneNumberId),
  );
  url.searchParams.set("new_display_name", name);

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.credentials.accessToken}`,
    },
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    error?: { message?: string };
  };
  if (!res.ok || data.success === false) {
    throw new WhatsAppApiError(
      metaErrorMessage(
        data,
        `No se pudo solicitar el cambio de nombre (${res.status})`,
      ),
      res.status,
      data,
    );
  }
}

export async function getWhatsAppDisplayNameStatus(
  credentials: WhatsAppCredentials,
): Promise<{
  verifiedName?: string;
  nameStatus?: string;
  newDisplayName?: string;
  newNameStatus?: string;
}> {
  const url = new URL(graphUrl(credentials, credentials.phoneNumberId));
  url.searchParams.set(
    "fields",
    "verified_name,name_status,new_display_name,new_name_status",
  );

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${credentials.accessToken}`,
    },
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as {
    verified_name?: string;
    name_status?: string;
    new_display_name?: string;
    new_name_status?: string;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new WhatsAppApiError(
      metaErrorMessage(
        data,
        `No se pudo consultar el estado del nombre (${res.status})`,
      ),
      res.status,
      data,
    );
  }
  return {
    verifiedName: data.verified_name,
    nameStatus: data.name_status,
    newDisplayName: data.new_display_name,
    newNameStatus: data.new_name_status,
  };
}
