import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOrganizationSession } from "@/lib/auth";
import { hasModule } from "@/features/auth/lib/modules";
import { isStaffRole } from "@/lib/session";
import { recoverWhatsAppMessageMedia } from "@/features/whatsapp/services/media-recovery-service";

type Params = Promise<{ id: string }>;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function contentDisposition(fileName: string, inline: boolean) {
  const safe = fileName.replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]+/g, "_").slice(0, 120);
  const disposition = inline ? "inline" : "attachment";
  return `${disposition}; filename="${safe}"`;
}

export async function GET(
  request: Request,
  { params }: { params: Params },
) {
  const { id } = await params;
  const session = await getOrganizationSession().catch(() => null);
  if (!session) {
    return new NextResponse("No autorizado", { status: 401 });
  }
  if (
    !isStaffRole(session.organizationRole) ||
    (session.organizationRole !== "ADMIN" &&
      !hasModule(session.allowedModules, "whatsapp"))
  ) {
    return new NextResponse("Sin permiso", { status: 403 });
  }

  let message = await prisma.whatsAppMessage.findFirst({
    where: {
      id,
      organizationId: session.organizationId,
    },
    select: {
      mediaData: true,
      mediaMimeType: true,
      mediaFileName: true,
      messageType: true,
    },
  });

  if (!message) {
    return new NextResponse("No encontrado", { status: 404 });
  }

  if (!message.mediaData || message.mediaData.length === 0) {
    const recovered = await recoverWhatsAppMessageMedia({
      messageId: id,
      organizationId: session.organizationId,
    });
    if (!recovered.recovered) {
      return new NextResponse(
        recovered.reason === "missing_media_id"
          ? "Este mensaje no tiene ID de media para recuperar"
          : "Archivo no disponible en Meta o ya expiró",
        { status: 404 },
      );
    }
    message = await prisma.whatsAppMessage.findFirst({
      where: {
        id,
        organizationId: session.organizationId,
      },
      select: {
        mediaData: true,
        mediaMimeType: true,
        mediaFileName: true,
        messageType: true,
      },
    });
  }

  if (!message?.mediaData || message.mediaData.length === 0) {
    return new NextResponse("Archivo no disponible", { status: 404 });
  }

  const wantDownload =
    new URL(request.url).searchParams.get("download") === "1";
  const mimeType = message.mediaMimeType || "application/octet-stream";
  const fileName =
    message.mediaFileName ||
    `whatsapp-${message.messageType || "file"}-${id.slice(-6)}`;

  return new NextResponse(new Uint8Array(message.mediaData), {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(message.mediaData.length),
      "Content-Disposition": contentDisposition(fileName, !wantDownload),
      "Cache-Control": "private, max-age=3600",
    },
  });
}
