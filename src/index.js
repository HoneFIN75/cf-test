// Guestbook – Cloudflare Worker + D1
// Flow: routing → validation → database → HTML/JSON response.
// Security principles are documented in SECURITY.md.

import { formatDate, formatDateTime, isSupported, langCookie, resolveLocale, t } from "./i18n.js";

// Messages are deleted automatically after this many months (privacy notice, scheduled clean-up).
export const RETENTION_MONTHS = 12;
const PRIVACY_UPDATED = "2026-12-19";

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
  // same-origin: the URL does not leak to other sites, but our own form still gets a real Origin header.
  // DO NOT change to no-referrer: browsers then send "Origin: null" from the form (see CSRF check).
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

const CSS = `body{font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;line-height:1.5}
form{display:grid;gap:.5rem;margin-bottom:2rem}input,textarea,button{font:inherit;padding:.5rem}
.hp{position:absolute;left:-10000px}.error{color:#b00020}.msg{border-top:1px solid #ddd;padding:.5rem 0}
.meta{color:#666;font-size:.85rem}.env{background:#fff3cd;padding:.25rem .5rem}
.lang{text-align:right;font-size:.9rem}.notice{font-size:.9rem;color:#555}footer{margin-top:2rem;font-size:.9rem}.lang a[aria-current]{font-weight:bold;text-decoration:none;color:inherit}`;

// ---------- helpers ----------

/** Escape text for HTML (XSS protection). All user data goes through this. */
export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Character count in Unicode code points (same as SQLite length()). */
function charCount(s) {
  return [...s].length;
}

// Control characters (except newline and tab) are rejected.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/**
 * Validate form fields. Returns { ok: true, value } or { ok: false, errors }.
 * Errors are translation keys with params, so the UI can show them in any language.
 * Never trusts browser-side checks: everything is validated on the server.
 */
export function validateMessage(input) {
  const errors = [];
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const message =
    typeof input.message === "string" ? input.message.replace(/\r\n/g, "\n").trim() : "";

  if (!name) errors.push({ key: "error.name.missing" });
  else if (charCount(name) > LIMITS.nameMax)
    errors.push({ key: "error.name.tooLong", params: { max: LIMITS.nameMax } });
  else if (CONTROL_CHARS.test(name) || name.includes("\n"))
    errors.push({ key: "error.name.invalidChars" });

  if (!message) errors.push({ key: "error.message.missing" });
  else if (charCount(message) > LIMITS.messageMax)
    errors.push({ key: "error.message.tooLong", params: { max: LIMITS.messageMax } });
  else if (CONTROL_CHARS.test(message)) errors.push({ key: "error.message.invalidChars" });

  return errors.length ? { ok: false, errors } : { ok: true, value: { name, message } };
}

function withSecurityHeaders(response) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  return r;
}

function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function redirect(location, extraHeaders = {}) {
  return new Response(null, { status: 303, headers: { Location: location, ...extraHeaders } });
}

async function listMessages(db) {
  // Parameterised query: user data is never concatenated into SQL.
  const { results } = await db
    .prepare("SELECT id, name, message, created_at FROM messages ORDER BY id DESC LIMIT ?")
    .bind(LIMITS.listSize)
    .all();
  return results;
}

function languageSwitch(locale, path = "/") {
  const link = (code, label) =>
    `<a href="${path}?lang=${code}" lang="${code}"${code === locale ? ' aria-current="true"' : ""}>${label}</a>`;
  return `<nav class="lang" aria-label="${escapeHtml(t(locale, "lang.switch"))}">${link("fi", "Suomi")} | ${link("en", "English")}</nav>`;
}

function page({ locale, messages, errors = [], form = {}, environment }) {
  const tr = (key, params) => escapeHtml(t(locale, key, params));
  const errorHtml = errors.length
    ? `<ul class="error" role="alert">${errors.map((e) => `<li>${tr(e.key, e.params)}</li>`).join("")}</ul>`
    : "";
  const envHtml =
    environment && environment !== "production"
      ? `<p class="env">${tr("env.label", { env: environment })}</p>`
      : "";
  const list = messages.length
    ? messages
        .map(
          (m) =>
            `<article class="msg"><div class="meta">${escapeHtml(m.name)} · <time datetime="${escapeHtml(m.created_at)}">${escapeHtml(formatDateTime(m.created_at, locale))}</time></div><p>${escapeHtml(m.message).replaceAll("\n", "<br>")}</p></article>`,
        )
        .join("")
    : `<p>${tr("list.empty")}</p>`;

  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${tr("app.title")}</title><link rel="stylesheet" href="/style.css"></head>
<body>${languageSwitch(locale)}${envHtml}<h1>${tr("app.title")}</h1>${errorHtml}
<form method="post" action="/messages">
<label>${tr("form.name")} <input name="name" maxlength="${LIMITS.nameMax}" required value="${escapeHtml(form.name ?? "")}"></label>
<label>${tr("form.message")} <textarea name="message" maxlength="${LIMITS.messageMax}" rows="4" required>${escapeHtml(form.message ?? "")}</textarea></label>
<label class="hp" aria-hidden="true">${tr("form.honeypot")} <input name="website" tabindex="-1" autocomplete="off"></label>
<p class="notice">${tr("form.publicNotice")} <a href="/privacy">${tr("privacy.link")}</a></p>
<button type="submit">${tr("form.submit")}</button>
</form>
<section><h2>${tr("list.heading")}</h2>${list}</section>
<footer><a href="/privacy">${tr("privacy.link")}</a></footer>
</body></html>`;
}

function privacyPage({ locale, env }) {
  const tr = (key, params) => escapeHtml(t(locale, key, params));
  const contact = env.PRIVACY_CONTACT || "";
  const section = (key, params) =>
    `<h2>${tr(`privacy.${key}.heading`)}</h2><p>${tr(`privacy.${key}.text`, params)}</p>`;
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${tr("privacy.title")}</title><link rel="stylesheet" href="/style.css"></head>
<body>${languageSwitch(locale, "/privacy")}<h1>${tr("privacy.title")}</h1>
<p class="notice">${tr("privacy.updated", { date: formatDate(PRIVACY_UPDATED, locale) })}</p>
${section("controller", { name: env.PRIVACY_CONTROLLER || "", email: contact })}
${section("data")}${section("purpose")}${section("basis")}${section("public")}
${section("retention", { months: RETENTION_MONTHS })}${section("location")}${section("rights", { email: contact })}
<p><a href="/">${tr("privacy.back")}</a></p>
</body></html>`;
}

/** Delete messages older than the retention period. Runs daily from a Cron Trigger. */
export async function deleteExpiredMessages(db) {
  const { meta } = await db
    .prepare("DELETE FROM messages WHERE created_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)")
    .bind(`-${RETENTION_MONTHS} months`)
    .run();
  return meta?.changes ?? 0;
}

/**
 * CSRF protection: POST is accepted only from a same-origin form.
 * 1) Origin matches → accept.
 * 2) Origin missing or "null" (e.g. strict Referrer-Policy) → accept only if the browser says
 *    Sec-Fetch-Site: same-origin. Page scripts cannot set Sec-Fetch-* headers.
 *    "same-site" is NOT enough: other *.workers.dev subdomains count as the same site.
 * 3) Otherwise reject.
 */
function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== "null") return origin === new URL(request.url).origin;
  return request.headers.get("Sec-Fetch-Site") === "same-origin";
}

async function handleCreate(request, env, locale) {
  if (!isSameOrigin(request)) return html(t(locale, "http.forbidden"), 403);

  const type = request.headers.get("Content-Type") || "";
  if (!type.startsWith("application/x-www-form-urlencoded"))
    return html(t(locale, "http.unsupportedType"), 415);

  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > LIMITS.bodyMaxBytes) return html(t(locale, "http.tooLarge"), 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > LIMITS.bodyMaxBytes)
    return html(t(locale, "http.tooLarge"), 413);

  const params = new URLSearchParams(raw);

  // Honeypot: humans do not see the field, bots fill it. Respond as if it succeeded.
  if (params.get("website")) return redirect(new URL("/", request.url).toString());

  const result = validateMessage({ name: params.get("name"), message: params.get("message") });
  if (!result.ok) {
    const messages = await listMessages(env.DB);
    return html(
      page({
        locale,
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

  // Post/Redirect/Get: refreshing the page does not resend the message.
  return redirect(new URL("/", request.url).toString());
}

async function route(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method;
  const locale = resolveLocale(request);

  if (pathname === "/" && (method === "GET" || method === "HEAD")) {
    const lang = url.searchParams.get("lang");
    if (lang && isSupported(lang)) {
      return redirect(new URL("/", request.url).toString(), { "Set-Cookie": langCookie(lang) });
    }
    return html(page({ locale, messages: await listMessages(env.DB), environment: env.ENVIRONMENT }));
  }
  if (pathname === "/privacy" && (method === "GET" || method === "HEAD")) {
    const lang = url.searchParams.get("lang");
    if (lang && isSupported(lang)) {
      return redirect(new URL("/privacy", request.url).toString(), { "Set-Cookie": langCookie(lang) });
    }
    return html(privacyPage({ locale, env }));
  }
  if (pathname === "/style.css" && method === "GET") {
    return new Response(CSS, {
      headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=3600" },
    });
  }
  if (pathname === "/messages") {
    if (method === "POST") return handleCreate(request, env, locale);
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  }
  if (pathname === "/api/messages") {
    if (method === "GET") return json({ messages: await listMessages(env.DB) });
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
  }
  if (pathname === "/health" && method === "GET") return json({ status: "ok" });

  return html(t(locale, "http.notFound"), 404);
}

export default {
  async fetch(request, env) {
    try {
      return withSecurityHeaders(await route(request, env));
    } catch (err) {
      // Details go to the log; the user only sees a generic error (no internal details leak).
      console.error("Unhandled error", err);
      return withSecurityHeaders(html(t(resolveLocale(request), "http.serverError"), 500));
    }
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      deleteExpiredMessages(env.DB).then((deleted) =>
        console.log(JSON.stringify({ event: "retention.cleanup", deleted, cron: controller.cron })),
      ),
    );
  },
};
