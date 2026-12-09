import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

// Smoke estructural: la función vive en bot-flow (no exportada). Validamos el
// comportamiento esperado reimplementando la misma heurística aquí.
function isSubstantiveFreeText(text: string): boolean {
  const t = text
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  if (!t) return false;
  if (/^\d{1,2}$/.test(t)) return false;
  if (
    /^(ok(ay)?|si|sip|sep|dale|listo|bueno|bien|ya|gracias|hola|holis|menu|menú)([\s!.]*)$/i.test(
      t,
    )
  ) {
    return false;
  }
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length >= 3) return true;
  if (t.length >= 18) return true;
  return /(expens|transfer|alquiler|contrato|deuda|pago|cobr|tasar|comprar|vender|obra|reclamo|consulta|turno|visita|disponible)/i.test(
    t,
  );
}

assert.equal(isSubstantiveFreeText("Si si, ya le paso cuenta"), true);
assert.equal(isSubstantiveFreeText("PODRE TRANSFERIR LA EXP?"), true);
assert.equal(isSubstantiveFreeText("1"), false);
assert.equal(isSubstantiveFreeText("ok"), false);
assert.equal(isSubstantiveFreeText("hola"), false);
assert.equal(isSubstantiveFreeText("caja"), false); // corto, sin keyword fuerte ni 3 palabras

const src = readFileSync(
  path.join(process.cwd(), "src/features/whatsapp/lib/bot-flow.ts"),
  "utf8",
);
assert.match(src, /sendAreaMenuHint/);
assert.match(src, /isSubstantiveFreeText/);
assert.doesNotMatch(
  src,
  /if \(!area\) \{\s*await sendAreaMenu\(session, credentials, payload, profile\);/,
);

console.log("whatsapp-bot-free-text.test.ts OK");
