import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  humanAgentOwnsConversation,
  isBotMenuBody,
  looksLikeOffMenuConversation,
} from "../../src/features/whatsapp/lib/agent-ownership";
import { extractMessageEchoes } from "../../src/features/whatsapp/lib/webhook-parse";

describe("humanAgentOwnsConversation", () => {
  it("false si nunca habló un agente", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: null,
        lastBotAt: new Date("2026-12-10T12:00:00Z"),
      }),
      false,
    );
  });

  it("true si el agente habló y el bot nunca", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: new Date("2026-12-10T12:15:00Z"),
        lastBotAt: null,
      }),
      true,
    );
  });

  it("true si el agente habló después del bot (chat iniciado/retomado por nosotros)", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: new Date("2026-12-10T12:15:00Z"),
        lastBotAt: new Date("2026-12-10T09:42:00Z"),
      }),
      true,
    );
  });

  it("false si el bot habló después (devolver al bot / reinicio)", () => {
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: new Date("2026-12-10T12:15:00Z"),
        lastBotAt: new Date("2026-12-10T12:18:00Z"),
      }),
      false,
    );
  });

  it("true si empatan en el mismo instante", () => {
    const t = new Date("2026-12-10T12:15:00Z");
    assert.equal(
      humanAgentOwnsConversation({
        lastHumanAgentAt: t,
        lastBotAt: t,
      }),
      true,
    );
  });
});

describe("looksLikeOffMenuConversation", () => {
  it("false para elecciones cortas de menú", () => {
    assert.equal(looksLikeOffMenuConversation("1"), false);
    assert.equal(looksLikeOffMenuConversation("caja"), false);
    assert.equal(looksLikeOffMenuConversation("Ventas y Alquileres"), false);
  });

  it("true para mensajes personales largos (caso WhatsApp Web)", () => {
    assert.equal(
      looksLikeOffMenuConversation(
        "Buen dia Dai como estas? queria avisarte que no voy a poder asistir mañana al desayuno",
      ),
      true,
    );
    assert.equal(
      looksLikeOffMenuConversation(
        "Si, queria ir a conocerlas de paso.. pero se me complico con mi niño",
      ),
      true,
    );
  });
});

describe("isBotMenuBody", () => {
  it("detecta el menú de áreas", () => {
    assert.equal(
      isBotMenuBody(
        "¡Hola! Soy el asistente de la inmobiliaria. ¿Con qué área te podemos ayudar?\n1. Caja\n\nRespondé con el número o el nombre de la opción.",
      ),
      true,
    );
    assert.equal(isBotMenuBody("Hola Trei!!"), false);
  });
});

describe("extractMessageEchoes", () => {
  it("parsea ecos de WhatsApp Business / Web / celular", () => {
    const echoes = extractMessageEchoes({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "smb_message_echoes",
              value: {
                metadata: { phone_number_id: "106540352242922" },
                contacts: [
                  {
                    profile: { name: "Tracy" },
                    wa_id: "5491112345678",
                  },
                ],
                message_echoes: [
                  {
                    id: "wamid.echo1",
                    from: "15550783881",
                    to: "5491112345678",
                    timestamp: "1739321024",
                    type: "text",
                    text: { body: "Tracy, sí, decime así le anoto" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    assert.equal(echoes.length, 1);
    assert.equal(echoes[0]?.toPhone, "5491112345678");
    assert.equal(echoes[0]?.body, "Tracy, sí, decime así le anoto");
    assert.equal(echoes[0]?.phoneNumberId, "106540352242922");
    assert.equal(echoes[0]?.contactName, "Tracy");
  });

  it("usa wa_id del contacto si el eco no trae to", () => {
    const echoes = extractMessageEchoes({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "smb_message_echoes",
              value: {
                metadata: { phone_number_id: "1" },
                contacts: [{ wa_id: "5491199999999" }],
                message_echoes: [
                  {
                    id: "wamid.echo2",
                    from: "15550783881",
                    type: "text",
                    text: { body: "hola" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    assert.equal(echoes[0]?.toPhone, "5491199999999");
  });
});
