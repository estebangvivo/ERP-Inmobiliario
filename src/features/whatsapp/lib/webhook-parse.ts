import {
  buildMediaBody,
  extractMediaFromWebhookMessage,
} from "@/features/whatsapp/lib/media";
import type { InboundWhatsAppMessage } from "@/features/whatsapp/lib/types";

export type MetaWebhookMessage = Record<string, unknown> & {
  id: string;
  from: string;
  to?: string;
  timestamp?: string;
  type: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  button?: { text?: string; payload?: string };
};

export type MetaWebhookPayload = {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        messaging_product?: string;
        metadata?: {
          phone_number_id?: string;
          display_phone_number?: string;
        };
        contacts?: Array<{
          profile?: { name?: string };
          wa_id?: string;
        }>;
        messages?: MetaWebhookMessage[];
        /** Ecos de mensajes enviados desde WhatsApp Business app / Web / celular. */
        message_echoes?: MetaWebhookMessage[];
        statuses?: unknown[];
      };
    }>;
  }>;
};

export type OutboundEchoMessage = {
  waMessageId: string;
  /** Teléfono del cliente (destino). */
  toPhone: string;
  contactName?: string;
  phoneNumberId: string;
  body: string;
  messageType: string;
  media: ReturnType<typeof extractMediaFromWebhookMessage>;
  raw: MetaWebhookMessage;
};

export function parseWebhookMessageBody(msg: MetaWebhookMessage): {
  body: string;
  interactiveId?: string;
  media: ReturnType<typeof extractMediaFromWebhookMessage>;
} {
  const type = msg.type;
  const media = extractMediaFromWebhookMessage(type, msg);
  let body = "";
  let interactiveId: string | undefined;

  if (type === "text" && msg.text?.body) {
    body = msg.text.body;
  } else if (type === "interactive") {
    if (msg.interactive?.button_reply) {
      body = msg.interactive.button_reply.title ?? "";
      interactiveId = msg.interactive.button_reply.id;
    } else if (msg.interactive?.list_reply) {
      body = msg.interactive.list_reply.title ?? "";
      interactiveId = msg.interactive.list_reply.id;
    }
  } else if (type === "button" && msg.button) {
    body = msg.button.text ?? msg.button.payload ?? "";
    interactiveId = msg.button.payload;
  } else if (media) {
    body = buildMediaBody({
      type,
      caption: media.caption,
      fileName: media.fileName,
      voice: media.voice,
    });
  } else if (type === "edit" || type === "revoke") {
    body = type === "revoke" ? "[Mensaje eliminado]" : "[Mensaje editado]";
  } else {
    body = `[${type}]`;
  }

  return { body, interactiveId, media };
}

export function extractInboundMessages(
  payload: MetaWebhookPayload,
): InboundWhatsAppMessage[] {
  const result: InboundWhatsAppMessage[] = [];
  if (payload.object !== "whatsapp_business_account") return result;

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value?.messages?.length) continue;
      // No confundir ecos del celular con mensajes del cliente.
      if (change.field === "smb_message_echoes") continue;
      const phoneNumberId = value.metadata?.phone_number_id ?? "";
      const contactName = value.contacts?.[0]?.profile?.name;

      for (const msg of value.messages) {
        const parsed = parseWebhookMessageBody(msg);
        result.push({
          waMessageId: msg.id,
          fromPhone: msg.from,
          contactName,
          phoneNumberId,
          body: parsed.body,
          messageType: msg.type,
          interactiveId: parsed.interactiveId,
          media: parsed.media,
          raw: msg,
        });
      }
    }
  }

  return result;
}

/** Mensajes enviados desde la app de WhatsApp / Web / celular (coexistencia). */
export function extractMessageEchoes(
  payload: MetaWebhookPayload,
): OutboundEchoMessage[] {
  const result: OutboundEchoMessage[] = [];
  if (payload.object !== "whatsapp_business_account") return result;

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      const echoes = value?.message_echoes;
      if (!echoes?.length) continue;
      if (change.field && change.field !== "smb_message_echoes") continue;

      const phoneNumberId = value?.metadata?.phone_number_id ?? "";
      const contactName = value?.contacts?.[0]?.profile?.name;
      const contactWaId = value?.contacts?.[0]?.wa_id;

      for (const msg of echoes) {
        if (msg.type === "revoke") continue;
        const toPhone = (msg.to ?? contactWaId ?? "").trim();
        if (!toPhone) continue;
        const parsed = parseWebhookMessageBody(msg);
        result.push({
          waMessageId: msg.id,
          toPhone,
          contactName,
          phoneNumberId,
          body: parsed.body,
          messageType: msg.type === "edit" ? "text" : msg.type,
          media: parsed.media,
          raw: msg,
        });
      }
    }
  }

  return result;
}
