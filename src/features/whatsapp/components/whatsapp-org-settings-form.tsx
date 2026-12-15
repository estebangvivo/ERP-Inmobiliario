"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  CircleDashed,
  Copy,
  Download,
  ExternalLink,
  ImageIcon,
  Smartphone,
  Shield,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  WHATSAPP_ROUTING_MODE_LABELS,
  type WhatsAppOrgConfig,
} from "@/features/whatsapp/lib/agent-config";
import {
  syncWhatsAppBusinessProfileAction,
  updateWhatsAppOrgSettingsAction,
} from "@/features/whatsapp/actions/settings-actions";
import {
  ORG_BRAND_LEGAL_NAME,
  ORG_BRAND_NAME,
  WHATSAPP_DISPLAY_NAME,
  WHATSAPP_PROFILE_IMAGE_PUBLIC_PATH,
} from "@/features/whatsapp/lib/profile-brand";
import type { WhatsAppRoutingMode } from "@prisma/client";

function ConnectionStatus({ org }: { org: WhatsAppOrgConfig }) {
  const steps = [
    { label: "Token de acceso Meta", done: org.hasAccessToken },
    { label: "ID del número", done: Boolean(org.waPhoneNumberId?.trim()) },
    { label: "Token de verificación", done: org.hasVerifyToken },
  ];
  const completed = steps.filter((s) => s.done).length;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
          org.configured
            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            : "bg-amber-500/10 text-amber-800 dark:text-amber-400"
        }`}
      >
        {org.configured ? (
          <CheckCircle2 className="h-3.5 w-3.5" />
        ) : (
          <CircleDashed className="h-3.5 w-3.5" />
        )}
        {org.configured ? "WhatsApp conectado" : "Configuración pendiente"}
      </span>
      {!org.configured ? (
        <span className="text-xs text-[var(--muted-foreground)]">
          {completed} de {steps.length} pasos completos
        </span>
      ) : null}
    </div>
  );
}

function WebhookUrlField({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="space-y-2">
      <Label>URL del webhook</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <p className="min-w-0 flex-1 break-all rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-xs sm:text-sm">
          {url}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? (
            <>
              <Check className="mr-1.5 h-4 w-4" /> Copiado
            </>
          ) : (
            <>
              <Copy className="mr-1.5 h-4 w-4" /> Copiar
            </>
          )}
        </Button>
      </div>
      <p className="text-xs text-[var(--muted-foreground)]">
        Pegá esta URL en Meta Developers → WhatsApp → Configuración → Webhook.
        Usá el mismo token de verificación que cargás abajo. Obligatorio si
        escriben desde el celular o WhatsApp Web: suscribí{" "}
        <span className="font-mono">smb_message_echoes</span> (coexistencia).
        Sin ese campo Meta no avisa esos mensajes y el bot puede seguir
        mandando el menú.
      </p>
    </div>
  );
}

export function WhatsAppOrgSettingsForm({ org }: { org: WhatsAppOrgConfig }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [profilePending, startProfileTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState<string | null>(null);
  const [profileFile, setProfileFile] = useState<File | null>(null);
  const [profilePreview, setProfilePreview] = useState(
    WHATSAPP_PROFILE_IMAGE_PUBLIC_PATH,
  );
  const [metaAppId, setMetaAppId] = useState("");

  const [accessToken, setAccessToken] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [waPhoneNumberId, setWaPhoneNumberId] = useState(
    org.waPhoneNumberId ?? "",
  );
  const [waDisplayPhone, setWaDisplayPhone] = useState(
    org.waDisplayPhone ?? "",
  );
  const [routingMode, setRoutingMode] = useState<WhatsAppRoutingMode>(
    org.routingMode,
  );
  const [waOpenerTemplateName, setWaOpenerTemplateName] = useState(
    org.waOpenerTemplateName ?? "",
  );
  const [waOpenerTemplateLang, setWaOpenerTemplateLang] = useState(
    org.waOpenerTemplateLang ?? "es_AR",
  );

  function save() {
    setError(null);
    setSaved(null);
    startTransition(async () => {
      const result = await updateWhatsAppOrgSettingsAction({
        accessToken: accessToken.trim() || undefined,
        verifyToken: verifyToken.trim() || undefined,
        waPhoneNumberId: waPhoneNumberId.trim() || null,
        waDisplayPhone: waDisplayPhone.trim() || null,
        routingMode,
        waOpenerTemplateName: waOpenerTemplateName.trim() || null,
        waOpenerTemplateLang: waOpenerTemplateLang.trim() || "es_AR",
      });
      if (!result.ok) {
        setError(result.error ?? "Error al guardar.");
        return;
      }
      setAccessToken("");
      setVerifyToken("");
      setSaved(result.message ?? "Guardado.");
      router.refresh();
    });
  }

  function onProfileFileChange(file: File | null) {
    setProfileFile(file);
    if (!file) {
      setProfilePreview(WHATSAPP_PROFILE_IMAGE_PUBLIC_PATH);
      return;
    }
    const url = URL.createObjectURL(file);
    setProfilePreview(url);
  }

  function syncProfile() {
    setProfileError(null);
    setProfileSaved(null);
    startProfileTransition(async () => {
      const form = new FormData();
      form.set("updatePicture", "true");
      form.set("requestDisplayName", "true");
      form.set("updateOrgBrand", "true");
      form.set("displayName", WHATSAPP_DISPLAY_NAME);
      if (metaAppId.trim()) form.set("metaAppId", metaAppId.trim());
      if (profileFile) form.set("image", profileFile);
      const result = await syncWhatsAppBusinessProfileAction(form);
      if (!result.ok) {
        setProfileError(result.error ?? "No se pudo sincronizar el perfil.");
        return;
      }
      setProfileSaved(result.message ?? "Perfil sincronizado.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>Conexión con Meta</CardTitle>
              <CardDescription className="mt-1 max-w-2xl">
                Vinculá tu cuenta de WhatsApp Business Cloud API. Los datos se
                guardan de forma segura para esta inmobiliaria.
              </CardDescription>
            </div>
            <ConnectionStatus org={org} />
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <ol className="grid gap-3 text-sm sm:grid-cols-3">
            {[
              "Entrá a developers.facebook.com con tu cuenta de Meta Business.",
              "En WhatsApp → Configuración de la API, copiá el token y el Phone Number ID.",
              "Pegá la URL del webhook abajo y verificá con tu token de verificación.",
            ].map((step, i) => (
              <li
                key={step}
                className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/30 px-3 py-2.5"
              >
                <span className="font-medium text-[var(--foreground)]">
                  {i + 1}.{" "}
                </span>
                {step}
                {i === 0 ? (
                  <a
                    href="https://developers.facebook.com/apps/"
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-xs text-[var(--primary)] hover:underline"
                  >
                    Abrir Meta Developers
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </li>
            ))}
          </ol>

          <WebhookUrlField url={org.webhookUrl} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="accessToken">Token de acceso (Meta)</Label>
              <Input
                id="accessToken"
                type="password"
                autoComplete="off"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={
                  org.hasAccessToken
                    ? "•••••••••••• (dejá vacío para mantener el actual)"
                    : "Pegá el token permanente de la API"
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="waPhoneNumberId">Phone Number ID</Label>
              <Input
                id="waPhoneNumberId"
                value={waPhoneNumberId}
                onChange={(e) => setWaPhoneNumberId(e.target.value)}
                placeholder="Ej. 123456789012345"
              />
              <p className="text-xs text-[var(--muted-foreground)]">
                Lo encontrás en la configuración del número en Meta.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="verifyToken">Token de verificación</Label>
              <Input
                id="verifyToken"
                type="password"
                autoComplete="off"
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                placeholder={
                  org.hasVerifyToken
                    ? "•••••••• (dejá vacío para mantener el actual)"
                    : "Elegí una clave y usala también en Meta"
                }
              />
              <p className="text-xs text-[var(--muted-foreground)]">
                Debe coincidir con el token que cargás en el webhook de Meta.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="waOpenerTemplateName">Plantilla para escribir primero</Label>
              <Input
                id="waOpenerTemplateName"
                value={waOpenerTemplateName}
                onChange={(e) => setWaOpenerTemplateName(e.target.value)}
                placeholder="inicio_conversacion"
              />
              <p className="text-xs text-[var(--muted-foreground)]">
                Nombre exacto de una plantilla aprobada en Meta. El cuerpo tiene que ser solo {"{{1}}"} para mandar el texto que escribas.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="waOpenerTemplateLang">Idioma de la plantilla</Label>
              <Input
                id="waOpenerTemplateLang"
                value={waOpenerTemplateLang}
                onChange={(e) => setWaOpenerTemplateLang(e.target.value)}
                placeholder="es_AR"
              />
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="waDisplayPhone">Teléfono visible (opcional)</Label>
              <Input
                id="waDisplayPhone"
                value={waDisplayPhone}
                onChange={(e) => setWaDisplayPhone(e.target.value)}
                placeholder="+54 9 11 1234-5678"
              />
              <p className="text-xs text-[var(--muted-foreground)]">
                Solo referencia interna para el equipo.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/20 px-3 py-2.5 text-xs text-[var(--muted-foreground)]">
            <Shield className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Los tokens no se muestran completos después de guardarlos. Solo
              un administrador puede actualizarlos desde esta pantalla.
            </p>
          </div>

          {error ? (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          ) : null}
          {saved ? (
            <p className="text-sm text-emerald-600 dark:text-emerald-400">
              {saved}
            </p>
          ) : null}

          <Button type="button" onClick={save} disabled={pending}>
            {pending ? "Guardando…" : "Guardar conexión"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="space-y-3">
          <div>
            <CardTitle>Perfil público de WhatsApp</CardTitle>
            <CardDescription className="mt-1 max-w-2xl">
              Con coexistencia (WhatsApp Business en el celular + Cloud API),
              Meta{" "}
              <span className="font-medium text-[var(--foreground)]">
                no deja cambiar la foto ni el nombre desde la API
              </span>
              . Hay que hacerlo en la app del teléfono.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--muted)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={profilePreview}
                alt="Foto de perfil Asistente Poblar"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="space-y-1 text-sm text-[var(--muted-foreground)]">
              <p className="inline-flex items-center gap-1.5 font-medium text-[var(--foreground)]">
                <ImageIcon className="h-4 w-4" />
                Foto objetivo: Asistente Poblar
              </p>
              <p>
                Nombre objetivo:{" "}
                <span className="font-medium text-[var(--foreground)]">
                  {WHATSAPP_DISPLAY_NAME}
                </span>
              </p>
              <p>
                Saludo del bot en el ERP: “{ORG_BRAND_NAME}”{" "}
                {ORG_BRAND_LEGAL_NAME}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/25 px-3 py-3 text-sm">
            <p className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--foreground)]">
              <Smartphone className="h-4 w-4" />
              Pasos en el celular (WhatsApp Business)
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 text-[var(--muted-foreground)]">
              <li>
                Descargá la imagen del Asistente y guardala en el teléfono.
              </li>
              <li>
                Abrí <span className="font-medium text-[var(--foreground)]">WhatsApp Business</span>{" "}
                con el número del bot → menú →{" "}
                <span className="font-medium text-[var(--foreground)]">
                  Herramientas de negocio / Perfil de la empresa
                </span>
                .
              </li>
              <li>Cambiá la foto de perfil eligiendo la imagen descargada.</li>
              <li>
                Editá el nombre de la empresa a{" "}
                <span className="font-medium text-[var(--foreground)]">
                  {WHATSAPP_DISPLAY_NAME}
                </span>
                . Meta puede pedirte revisión.
              </li>
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={WHATSAPP_PROFILE_IMAGE_PUBLIC_PATH}
                download="poblar-asistente-profile.jpg"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <Download className="h-4 w-4" />
                Descargar foto Asistente
              </a>
              <a
                href="/whatsapp/poblar-asistente-profile.png"
                download="poblar-asistente-profile.png"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <Download className="h-4 w-4" />
                Descargar PNG
              </a>
            </div>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Si en tu celular ves “Poblar Bot”, suele ser el nombre del
              contacto guardado en ese teléfono, no el nombre del negocio.
            </p>
          </div>

          <div className="space-y-3 border-t border-[var(--border)] pt-4">
            <p className="text-sm font-medium text-[var(--foreground)]">
              Solo marca del bot en el ERP / intento por API
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">
              Esto actualiza el saludo del chatbot en el sistema. La foto/nombre
              públicos solo funcionan por API si el número es Cloud API puro
              (sin app Business). Con coexistencia Meta responde error.
            </p>

            <div className="grid max-w-xl gap-4">
              <div className="space-y-2">
                <Label htmlFor="waProfileImage">Foto para intento API (opcional)</Label>
                <Input
                  id="waProfileImage"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) =>
                    onProfileFileChange(e.target.files?.[0] ?? null)
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="metaAppId">App ID de Meta (opcional)</Label>
                <Input
                  id="metaAppId"
                  value={metaAppId}
                  onChange={(e) => setMetaAppId(e.target.value)}
                  placeholder="Ej. 123456789012345"
                />
              </div>
            </div>

            {profileError ? (
              <p className="text-sm text-red-600 dark:text-red-400">
                {profileError}
              </p>
            ) : null}
            {profileSaved ? (
              <p className="text-sm text-emerald-600 dark:text-emerald-400">
                {profileSaved}
              </p>
            ) : null}

            <Button
              type="button"
              variant="outline"
              onClick={syncProfile}
              disabled={profilePending || !org.configured}
            >
              {profilePending
                ? "Sincronizando…"
                : "Actualizar marca del bot e intentar API"}
            </Button>
            {!org.configured ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                Primero completá la conexión con Meta arriba.
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Derivación de chats</CardTitle>
          <CardDescription>
            Definí cómo se asignan las conversaciones a los agentes cuando el
            bot deriva a un humano.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xl space-y-2">
            <Label htmlFor="routingMode">Modo de asignación</Label>
            <Select
              id="routingMode"
              value={routingMode}
              onChange={(e) =>
                setRoutingMode(e.target.value as WhatsAppRoutingMode)
              }
            >
              {(
                Object.entries(WHATSAPP_ROUTING_MODE_LABELS) as Array<
                  [WhatsAppRoutingMode, string]
                >
              ).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <p className="text-xs text-[var(--muted-foreground)]">
              En modo manual los agentes toman chats desde la bandeja. Los
              modos automáticos respetan horarios y agentes habilitados.
            </p>
          </div>

          {error ? (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          ) : null}
          {saved ? (
            <p className="text-sm text-emerald-600 dark:text-emerald-400">
              {saved}
            </p>
          ) : null}

          <Button type="button" onClick={save} disabled={pending}>
            {pending ? "Guardando…" : "Guardar configuración"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
