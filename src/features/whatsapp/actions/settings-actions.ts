"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ORG_MODULE_KEYS, type AppModuleKey } from "@/features/auth/lib/modules";
import { requireOrgAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/server/actions/users";
import { getOrganizationWhatsAppConfig } from "@/features/whatsapp/lib/config";
import {
  WhatsAppApiError,
  getWhatsAppDisplayNameStatus,
  requestWhatsAppDisplayName,
  updateWhatsAppBusinessProfilePicture,
  uploadWhatsAppProfilePictureHandle,
} from "@/features/whatsapp/lib/meta-client";
import {
  ORG_BRAND_LEGAL_NAME,
  ORG_BRAND_NAME,
  WHATSAPP_DISPLAY_NAME,
} from "@/features/whatsapp/lib/profile-brand";
import { loadProfileJpegBuffer } from "@/features/whatsapp/lib/profile-image";

export type WhatsAppSettingsActionResult = ActionResult & { message?: string };

const orgSettingsSchema = z.object({
  accessToken: z.string().optional(),
  verifyToken: z.string().optional(),
  waPhoneNumberId: z.string().trim().max(64).optional().nullable(),
  waDisplayPhone: z.string().trim().max(40).optional().nullable(),
  routingMode: z.enum(["MANUAL", "ROUND_ROBIN", "LEAST_BUSY"]),
  graphApiVersion: z.string().trim().max(16).optional(),
  waOpenerTemplateName: z.string().trim().max(64).optional().nullable(),
  waOpenerTemplateLang: z.string().trim().max(16).optional().nullable(),
});

const agentRowSchema = z.object({
  memberId: z.string().min(1),
  enabled: z.boolean(),
  priority: z.number().int().min(0).max(100),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1),
  hourStart: z.number().int().min(0).max(23),
  hourEnd: z.number().int().min(1).max(24),
  areas: z
    .array(z.enum(["SALES_RENTALS", "WORKS", "CONTRACTS", "CASH"]))
    .default([]),
});

const agentsPayloadSchema = z.object({
  agents: z.array(agentRowSchema),
});

function toggleWhatsAppModule(
  modules: string[],
  enabled: boolean,
): AppModuleKey[] {
  const set = new Set(
    modules.filter((m): m is AppModuleKey =>
      ORG_MODULE_KEYS.includes(m as AppModuleKey),
    ),
  );
  if (enabled) set.add("whatsapp");
  else set.delete("whatsapp");
  return [...set];
}

export async function updateWhatsAppOrgSettingsAction(
  input: z.infer<typeof orgSettingsSchema>,
): Promise<WhatsAppSettingsActionResult> {
  try {
    const session = await requireOrgAdmin();
    const parsed = orgSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Datos de configuración inválidos." };
    }

    const waPhoneNumberId = parsed.data.waPhoneNumberId?.trim() || null;
    const waDisplayPhone = parsed.data.waDisplayPhone?.trim() || null;
    const accessToken = parsed.data.accessToken?.trim();
    const verifyToken = parsed.data.verifyToken?.trim();

    if (waPhoneNumberId) {
      const taken = await prisma.organization.findFirst({
        where: {
          waPhoneNumberId,
          NOT: { id: session.organizationId },
        },
        select: { id: true },
      });
      if (taken) {
        return {
          ok: false,
          error: "Ese Phone Number ID ya está asignado a otra inmobiliaria.",
        };
      }
    }

    const data: Record<string, unknown> = {
      waPhoneNumberId,
      waDisplayPhone,
      waRoutingMode: parsed.data.routingMode,
      waGraphApiVersion: parsed.data.graphApiVersion?.trim() || "v21.0",
      waOpenerTemplateName: parsed.data.waOpenerTemplateName?.trim() || null,
      waOpenerTemplateLang:
        parsed.data.waOpenerTemplateLang?.trim() || "es_AR",
    };
    if (accessToken) data.waAccessToken = accessToken;
    if (verifyToken) data.waVerifyToken = verifyToken;

    try {
      await prisma.organization.update({
        where: { id: session.organizationId },
        data,
      });
    } catch {
      await prisma.organization.update({
        where: { id: session.organizationId },
        data: { waPhoneNumberId },
      });
      return {
        ok: false,
        error:
          "Guardá la configuración después de reiniciar el servidor (Prisma desactualizado).",
      };
    }

    revalidatePath("/whatsapp");
    revalidatePath("/whatsapp/configuracion");
    return { ok: true, message: "Conexión de WhatsApp guardada." };
  } catch {
    return { ok: false, error: "No se pudo guardar la configuración." };
  }
}

export async function updateWhatsAppAgentsSettingsAction(
  input: z.infer<typeof agentsPayloadSchema>,
): Promise<WhatsAppSettingsActionResult> {
  try {
    const session = await requireOrgAdmin();
    const parsed = agentsPayloadSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Datos de agentes inválidos." };
    }

    for (const row of parsed.data.agents) {
      if (row.hourEnd <= row.hourStart) {
        return {
          ok: false,
          error: "La hora de fin debe ser posterior a la de inicio en cada agente.",
        };
      }
      if (row.enabled && row.areas.length === 0) {
        return {
          ok: false,
          error:
            "Cada agente habilitado debe tener al menos un área (Ventas/Alquileres, Obras, Contratos o Caja).",
        };
      }
    }

    const memberIds = parsed.data.agents.map((a) => a.memberId);
    const members = await prisma.organizationMember.findMany({
      where: {
        organizationId: session.organizationId,
        id: { in: memberIds },
        role: "AGENT",
      },
      select: { id: true, allowedModules: true },
    });

    if (members.length !== memberIds.length) {
      return { ok: false, error: "Uno o más agentes no son válidos." };
    }

    const memberById = new Map(members.map((m) => [m.id, m]));

    await prisma.$transaction(
      parsed.data.agents.map((row) => {
        const member = memberById.get(row.memberId)!;
        return prisma.organizationMember.update({
          where: { id: row.memberId },
          data: {
            allowedModules: toggleWhatsAppModule(
              member.allowedModules,
              row.enabled,
            ),
          },
        });
      }),
    );

    try {
      await prisma.$transaction(
        parsed.data.agents.map((row) =>
          prisma.organizationMember.update({
            where: { id: row.memberId },
            data: {
              whatsappEnabled: row.enabled,
              whatsappPriority: row.priority,
              whatsappWeekdays: [...new Set(row.weekdays)].sort((a, b) => a - b),
              whatsappHourStart: row.hourStart,
              whatsappHourEnd: row.hourEnd,
              whatsappAreas: row.areas,
            },
          }),
        ),
      );
    } catch {
      /* Campos extendidos opcionales */
    }

    revalidatePath("/whatsapp");
    revalidatePath("/whatsapp/configuracion");
    return { ok: true, message: "Agentes de WhatsApp actualizados." };
  } catch {
    return { ok: false, error: "No se pudieron guardar los agentes." };
  }
}

const syncProfileSchema = z.object({
  updatePicture: z.boolean().optional().default(true),
  requestDisplayName: z.boolean().optional().default(true),
  updateOrgBrand: z.boolean().optional().default(true),
  displayName: z.string().trim().min(1).max(120).optional(),
  metaAppId: z.string().trim().max(64).optional().nullable(),
});

export type SyncWhatsAppBusinessProfileInput = {
  updatePicture?: boolean;
  requestDisplayName?: boolean;
  updateOrgBrand?: boolean;
  displayName?: string;
  metaAppId?: string | null;
  /** JPEG/PNG opcional elegido en el formulario. */
  image?: File | null;
};

function formFlag(form: FormData, key: string, fallback: boolean): boolean {
  const raw = form.get(key);
  if (raw == null || raw === "") return fallback;
  if (typeof raw !== "string") return fallback;
  return raw === "1" || raw.toLowerCase() === "true";
}

function parseSyncInput(
  input: SyncWhatsAppBusinessProfileInput | FormData,
): SyncWhatsAppBusinessProfileInput {
  if (input instanceof FormData) {
    const image = input.get("image");
    const metaAppIdRaw = input.get("metaAppId");
    return {
      updatePicture: formFlag(input, "updatePicture", true),
      requestDisplayName: formFlag(input, "requestDisplayName", true),
      updateOrgBrand: formFlag(input, "updateOrgBrand", true),
      displayName:
        typeof input.get("displayName") === "string"
          ? String(input.get("displayName"))
          : undefined,
      metaAppId:
        typeof metaAppIdRaw === "string" ? metaAppIdRaw.trim() || null : null,
      image: image instanceof File && image.size > 0 ? image : null,
    };
  }
  return input;
}

/**
 * Sube la foto Asistente (o una elegida) al perfil de WhatsApp Business y
 * solicita el nombre visible (revisión de Meta).
 */
export async function syncWhatsAppBusinessProfileAction(
  input: SyncWhatsAppBusinessProfileInput | FormData = {},
): Promise<WhatsAppSettingsActionResult> {
  try {
    const session = await requireOrgAdmin();
    const raw = parseSyncInput(input);
    const parsed = syncProfileSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: "Datos de sincronización inválidos." };
    }

    const credentials = await getOrganizationWhatsAppConfig(
      session.organizationId,
    );
    if (!credentials) {
      return {
        ok: false,
        error:
          "WhatsApp no está configurado. Guardá el token y el Phone Number ID primero.",
      };
    }

    const displayName =
      parsed.data.displayName?.trim() || WHATSAPP_DISPLAY_NAME;
    const parts: string[] = [];

    if (parsed.data.updateOrgBrand) {
      await prisma.organization.update({
        where: { id: session.organizationId },
        data: {
          name: ORG_BRAND_NAME,
          legalName: ORG_BRAND_LEGAL_NAME,
        },
      });
      parts.push(
        `Marca del bot: "${ORG_BRAND_NAME}" ${ORG_BRAND_LEGAL_NAME}.`,
      );
    }

    if (parsed.data.updatePicture) {
      const uploaded =
        raw.image && raw.image.size > 0
          ? Buffer.from(await raw.image.arrayBuffer())
          : null;
      const jpeg = await loadProfileJpegBuffer(uploaded);
      const handle = await uploadWhatsAppProfilePictureHandle({
        credentials,
        buffer: jpeg,
        mimeType: "image/jpeg",
        fileName: "poblar-asistente-profile.jpg",
        metaAppId: parsed.data.metaAppId,
      });
      await updateWhatsAppBusinessProfilePicture({
        credentials,
        profilePictureHandle: handle,
      });
      parts.push("Foto de perfil de WhatsApp actualizada.");
    }

    if (parsed.data.requestDisplayName) {
      await requestWhatsAppDisplayName({ credentials, displayName });
      let statusNote = "";
      try {
        const status = await getWhatsAppDisplayNameStatus(credentials);
        if (status.newNameStatus) {
          statusNote = ` Estado: ${status.newNameStatus}.`;
        }
      } catch {
        /* consulta opcional */
      }
      parts.push(
        `Nombre visible solicitado: “${displayName}”. Meta debe aprobarlo; después hay que re-registrar el número.${statusNote}`,
      );
    }

    revalidatePath("/whatsapp");
    revalidatePath("/whatsapp/configuracion");
    revalidatePath("/ajustes");
    return {
      ok: true,
      message: parts.join(" ") || "Perfil sincronizado.",
    };
  } catch (err) {
    if (err instanceof WhatsAppApiError) {
      const coexistenceHint =
        err.status === 409 ||
        /not supported|coexist|unsupported|profile picture/i.test(err.message)
          ? " Con coexistencia (app Business + API) la foto y el nombre se cambian en WhatsApp Business del celular, no por API."
          : "";
      return { ok: false, error: `${err.message}${coexistenceHint}` };
    }
    if (err instanceof Error && err.message) {
      return { ok: false, error: err.message };
    }
    console.error("syncWhatsAppBusinessProfileAction", err);
    return {
      ok: false,
      error: "No se pudo sincronizar el perfil de WhatsApp.",
    };
  }
}
