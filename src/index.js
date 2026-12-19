// Vieraskirja – Cloudflare Worker + D1
// Rakenne: reititys → validointi → tietokanta → HTML/JSON-vastaus.
// Turvallisuusperiaatteet on kuvattu tiedostossa docs/TURVALLISUUS.md.

export const LIMITS = {
  nameMax: 50,
  messageMax: 500,
  bodyMaxBytes: 4096,
  listSize: 20,
};

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "X-Content-Type-Options": "nosniff",
  // same-origin: ei vuoda osoitetta muille sivustoille, mutta oma lomake saa oikean Origin-otsakkeen.
  // ÄLÄ vaihda no-referreriin: selain lähettää silloin lomakkeesta "Origin: null" (ks. CSRF-tarkistus).
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

const CSS = `body{font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;line-height:1.5}
form{display:grid;gap:.5rem;margin-bottom:2rem}input,textarea,button{font:inherit;padding:.5rem}
.hp{position:absolute;left:-10000px}.error{color:#b00020}.msg{border-top:1px solid #ddd;padding:.5rem 0}
.meta{color:#666;font-size:.85rem}.env{background:#fff3cd;padding:.25rem .5rem}`;

// ---------- apufunktiot ----------

/** Escapoi tekstin HTML:ää varten (XSS-suojaus). Kaikki käyttäjän data kulkee tämän kautta. */
export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Merkkimäärä Unicode-koodipisteinä (sama tapa kuin SQLiten length()). */
function charCount(s) {
  return [...s].length;
}

// Ohjausmerkit (paitsi rivinvaihto ja sarkain) hylätään.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/**
 * Tarkistaa lomakkeen kentät. Palauttaa { ok: true, value } tai { ok: false, errors }.
 * Ei luota selaimen tarkistuksiin: kaikki tarkistetaan palvelimella.
 */
export function validateMessage(input) {
  const errors = [];
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const message =
    typeof input.message === "string" ? input.message.replace(/\r\n/g, "\n").trim() : "";

  if (!name) errors.push("Nimi puuttuu.");
  else if (charCount(name) > LIMITS.nameMax) errors.push(`Nimi on yli ${LIMITS.nameMax} merkkiä.`);
  else if (CONTROL_CHARS.test(name) || name.includes("\n")) errors.push("Nimessä on kiellettyjä merkkejä.");

  if (!message) errors.push("Viesti puuttuu.");
  else if (charCount(message) > LIMITS.messageMax)
    errors.push(`Viesti on yli ${LIMITS.messageMax} merkkiä.`);
  else if (CONTROL_CHARS.test(message)) errors.push("Viestissä on kiellettyjä merkkejä.");

  return errors.length ? { ok: false, errors } : { ok: true, value: { name, message } };
}

function withSecurityHeaders(response) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  return r;
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function listMessages(db) {
  // Parametrisoitu kysely: käyttäjän dataa ei koskaan liitetä SQL-merkkijonoon.
  const { results } = await db
    .prepare("SELECT id, name, message, created_at FROM messages ORDER BY id DESC LIMIT ?")
    .bind(LIMITS.listSize)
    .all();
  return results;
}

function page({ messages, errors = [], form = {}, environment }) {
  const errorHtml = errors.length
    ? `<ul class="error" role="alert">${errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>`
    : "";
  const envHtml =
    environment && environment !== "production"
      ? `<p class="env">Ympäristö: ${escapeHtml(environment)}</p>`
      : "";
  const list = messages.length
    ? messages
        .map(
          (m) =>
            `<article class="msg"><div class="meta">${escapeHtml(m.name)} · ${escapeHtml(m.created_at)}</div><p>${escapeHtml(m.message).replaceAll("\n", "<br>")}</p></article>`,
        )
        .join("")
    : "<p>Ei vielä viestejä.</p>";

  return `<!doctype html>
<html lang="fi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vieraskirja</title><link rel="stylesheet" href="/style.css"></head>
<body>${envHtml}<h1>Vieraskirja</h1>${errorHtml}
<form method="post" action="/messages">
<label>Nimi <input name="name" maxlength="${LIMITS.nameMax}" required value="${escapeHtml(form.name ?? "")}"></label>
<label>Viesti <textarea name="message" maxlength="${LIMITS.messageMax}" rows="4" required>${escapeHtml(form.message ?? "")}</textarea></label>
<label class="hp" aria-hidden="true">Älä täytä <input name="website" tabindex="-1" autocomplete="off"></label>
<button type="submit">Lähetä</button>
</form>
<section><h2>Viimeisimmät viestit</h2>${list}</section>
</body></html>`;
}

/**
 * CSRF-suojaus: POST hyväksytään vain saman originin lomakkeelta.
 * 1) Origin täsmää → hyväksytään.
 * 2) Origin puuttuu tai on "null" (esim. tiukka Referrer-Policy) → hyväksytään vain, jos
 *    selain kertoo Sec-Fetch-Site: same-origin. Sivuston skriptit eivät voi asettaa Sec-Fetch-*-otsakkeita.
 *    "same-site" EI kelpaa: muut *.workers.dev-aliverkkotunnukset ovat samaa sivustoa.
 * 3) Muuten hylätään.
 */
function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== "null") return origin === new URL(request.url).origin;
  return request.headers.get("Sec-Fetch-Site") === "same-origin";
}

async function handleCreate(request, env) {
  if (!isSameOrigin(request)) return html("Pyyntö hylätty.", 403);

  const type = request.headers.get("Content-Type") || "";
  if (!type.startsWith("application/x-www-form-urlencoded")) return html("Väärä sisältötyyppi.", 415);

  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > LIMITS.bodyMaxBytes) return html("Pyyntö on liian suuri.", 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > LIMITS.bodyMaxBytes) return html("Pyyntö on liian suuri.", 413);

  const params = new URLSearchParams(raw);

  // Hunajapurkki: ihminen ei näe kenttää, botti täyttää sen. Vastataan kuin onnistuisi.
  if (params.get("website")) return Response.redirect(new URL("/", request.url).toString(), 303);

  const result = validateMessage({ name: params.get("name"), message: params.get("message") });
  if (!result.ok) {
    const messages = await listMessages(env.DB);
    return html(
      page({
        messages,
        errors: result.errors,
        form: { name: params.get("name") ?? "", message: params.get("message") ?? "" },
        environment: env.ENVIRONMENT,
      }),
      400,
    );
  }

  await env.DB.prepare("INSERT INTO messages (name, message) VALUES (?, ?)")
    .bind(result.value.name, result.value.message)
    .run();

  // Post/Redirect/Get: sivun päivitys ei lähetä viestiä uudelleen.
  return Response.redirect(new URL("/", request.url).toString(), 303);
}

async function route(request, env) {
  const { pathname } = new URL(request.url);
  const method = request.method;

  if (pathname === "/" && (method === "GET" || method === "HEAD")) {
    return html(page({ messages: await listMessages(env.DB), environment: env.ENVIRONMENT }));
  }
  if (pathname === "/style.css" && method === "GET") {
    return new Response(CSS, {
      headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=3600" },
    });
  }
  if (pathname === "/messages") {
    if (method === "POST") return handleCreate(request, env);
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  }
  if (pathname === "/api/messages") {
    if (method === "GET") return json({ messages: await listMessages(env.DB) });
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
  }
  if (pathname === "/health" && method === "GET") return json({ status: "ok" });

  return html("Sivua ei löytynyt.", 404);
}

export default {
  async fetch(request, env) {
    try {
      return withSecurityHeaders(await route(request, env));
    } catch (err) {
      // Yksityiskohdat lokiin, käyttäjälle vain yleinen virhe (ei vuoda sisäisiä tietoja).
      console.error("Unhandled error", err);
      return withSecurityHeaders(html("Palvelussa tapahtui virhe.", 500));
    }
  },
};
