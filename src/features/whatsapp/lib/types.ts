import type {
  WhatsAppAgentArea,
  WhatsAppChatStatus,
  WhatsAppMessageDirection,
  WhatsAppMessageSenderType,
} from "@prisma/client";
import type { OrganizationRole } from "@prisma/client";
import { WHATSAPP_AGENT_AREA_LABELS } from "@/features/whatsapp/lib/areas";

export type WhatsAppIntent = "BUY" | "RENT" | "APPRAISE" | "AGENT";

export type BotStep =
  | "CLIENT_MENU"
  | "AREA_MENU"
  | "MAIN_MENU"
  | "COLLECT_ZONE"
  | "COLLECT_BUDGET"
  | "COLLECT_PROPERTY_TYPE"
  | "COLLECT_PROPERTY_INTEREST"
  | "COLLECT_AREA_NOTE"
  | "COMPLETED";

export type ClientMenuAction =
  | "client_debts"
  | "client_contracts"
  | "client_properties"
  | "intent_rent"
  | "intent_buy"
  | "intent_appraise"
  | "intent_agent";

export type BotPayload = {
  intent?: WhatsAppIntent;
  area?: WhatsAppAgentArea;
  zone?: string;
  budget?: string;
  /** Id del rango de presupuesto del menú (ej. budget_rent_0_500). */
  budgetRangeId?: string;
  propertyType?: string;
  areaNote?: string;
  /** Área propia de la empresa (ABM de áreas) pedida por el cliente. */
  orgAreaName?: string;
  orgAreaId?: string;
  /** Orden del menú de áreas enviado (ids del ABM) para interpretar números. */
  areaMenuIds?: string[];
  userId?: string;
  contactFirstName?: string;
  orgRole?: OrganizationRole;
  isClient?: boolean;
};

export type WhatsAppInboxEventType =
  | "session.updated"
  | "message.created"
  | "session.waiting_agent"
  | "desk.message.created"
  | "desk.thread.updated";

export type WhatsAppInboxEvent = {
  type: WhatsAppInboxEventType;
  organizationId: string;
  sessionId?: string;
  threadId?: string;
  payload?: Record<string, unknown>;
};

export type InboundWhatsAppMedia = {
  mediaId: string;
  mimeType?: string;
  fileName?: string;
  caption?: string;
  voice?: boolean;
};

export type InboundWhatsAppMessage = {
  waMessageId: string;
  fromPhone: string;
  contactName?: string;
  phoneNumberId: string;
  body: string;
  messageType: string;
  interactiveId?: string;
  media?: InboundWhatsAppMedia | null;
  raw: unknown;
};

export type SessionListItem = {
  id: string;
  waContactPhone: string;
  waContactName: string | null;
  status: WhatsAppChatStatus;
  botStep: string | null;
  botPayload: BotPayload | null;
  requestedArea: WhatsAppAgentArea | null;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  leadId: string | null;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  unreadCount: number;
};

export type MessageListItem = {
  id: string;
  direction: WhatsAppMessageDirection;
  senderType: WhatsAppMessageSenderType;
  body: string;
  messageType: string;
  sentByUserName: string | null;
  createdAt: string;
  mediaUrl: string | null;
  mediaMimeType: string | null;
  mediaFileName: string | null;
  mediaSizeBytes: number | null;
  hasMedia: boolean;
};

export const WHATSAPP_CHAT_STATUS_LABELS: Record<WhatsAppChatStatus, string> = {
  BOT_ACTIVE: "Bot activo",
  WAITING_AGENT: "Esperando agente",
  AGENT_HANDLED: "Con agente",
  CLOSED: "Cerrado",
};

export const WHATSAPP_INTENT_LABELS: Record<WhatsAppIntent, string> = {
  BUY: "Comprar",
  RENT: "Alquilar",
  APPRAISE: "Tasar",
  AGENT: "Hablar con asesor",
};

export { WHATSAPP_AGENT_AREA_LABELS };
