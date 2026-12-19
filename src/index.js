// Guestbook – Cloudflare Worker + D1, behind Cloudflare Access, roles from user-management.
// Flow: identity (Access) → roles (user-management) → routing → validation → database → HTML/JSON.
// Security principles are documented in SECURITY.md.

import { can, getAccess } from "./access.js";
import { getActor } from "./auth.js";
import { formatDate, formatDateTime, isSupported, langCookie, resolveLocale, t } from "./i18n.js";

// Cloudflare Access logout: ends the session in every Access app at once (no per-app logout).
export const LOGOUT_PATH = "/cdn-cgi/access/logout";

// Messages are deleted automatically after this many months (privacy notice, scheduled clean-up).
export const RETENTION_MONTHS = 12;
const PRIVACY_UPDATED = "2026-12-19"; // also covers the sign-in change (0.4.0)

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
.lang{text-align:right;font-size:.9rem}.notice{font-size:.9rem;color:#555}footer{margin-top:2rem;font-size:.9rem}.lang a[aria-current]{font-weight:bold;text-decoration:none;color:inherit}
.who{font-size:.9rem;color:#555}.msg form{display:inline;margin:0}.msg button{font-size:.8rem;padding:.1rem .5rem}`;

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

function documentHtml(locale, title, body) {
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><link rel="stylesheet" href="/style.css"></head>
<body>${body}</body></html>`;
}

/** Display name for a message: from user-management, else from Access, else the email's first part. */
export function authorName(access, actor) {
  const name = (access?.displayName || actor?.name || String(actor?.email ?? "").split("@")[0] || "").trim();
  return [...name].slice(0, LIMITS.nameMax).join("");
}

function roleLabel(locale, access) {
  const best = ["admin", "editor", "viewer"].find((r) => access.roles.includes(r));
  return best ? t(locale, `roles.${best}`) : "";
}

function page({ locale, messages, errors = [], form = {}, environment, access, who }) {
  const tr = (key, params) => escapeHtml(t(locale, key, params));
  const errorHtml = errors.length
    ? `<ul class="error" role="alert">${errors.map((e) => `<li>${tr(e.key, e.params)}</li>`).join("")}</ul>`
    : "";
  const envHtml =
    environment && environment !== "production"
      ? `<p class="env">${tr("env.label", { env: environment })}</p>`
      : "";
  const canDelete = can(access, "delete");
  const deleteForm = (m) =>
    canDelete
      ? ` · <form method="post" action="/messages/${m.id}/delete"><button type="submit" aria-label="${tr("message.deleteLabel", { name: m.name })}">${tr("message.delete")}</button></form>`
      : "";
  const list = messages.length
    ? messages
        .map(
          (m) =>
            `<article class="msg"><div class="meta">${escapeHtml(m.name)} · <time datetime="${escapeHtml(m.created_at)}">${escapeHtml(formatDateTime(m.created_at, locale))}</time>${deleteForm(m)}</div><p>${escapeHtml(m.message).replaceAll("\n", "<br>")}</p></article>`,
        )
        .join("")
    : `<p>${tr("list.empty")}</p>`;
  const formHtml = can(access, "write")
    ? `<form method="post" action="/messages">
<label>${tr("form.message")} <textarea name="message" maxlength="${LIMITS.messageMax}" rows="4" required>${escapeHtml(form.message ?? "")}</textarea></label>
<p class="notice">${tr("form.visibilityNotice", { name: who })} <a href="/privacy">${tr("privacy.link")}</a></p>
<button type="submit">${tr("form.submit")}</button>
</form>`
    : `<p class="notice">${tr("form.readOnly")}</p>`;

  return documentHtml(locale, t(locale, "app.title"), `${languageSwitch(locale)}${envHtml}<h1>${tr("app.title")}</h1>
<p class="who">${tr("auth.signedInAs", { name: who, role: roleLabel(locale, access) })} · <a href="${LOGOUT_PATH}">${tr("auth.signOut")}</a></p>${errorHtml}
${formHtml}
<section><h2>${tr("list.heading")}</h2>${list}</section>
<footer><a href="/privacy">${tr("privacy.link")}</a></footer>`);
}

function noRolePage(locale) {
  const tr = (key, params) => escapeHtml(t(locale, key, params));
  return documentHtml(locale, t(locale, "auth.noRoleTitle"), `${languageSwitch(locale)}<h1>${tr("auth.noRoleTitle")}</h1>
<p>${tr("auth.noRole")}</p><p><a href="${LOGOUT_PATH}">${tr("auth.signOut")}</a> · <a href="/privacy">${tr("privacy.link")}</a></p>`);
}

function privacyPage({ locale, env }) {
  const tr = (key, params) => escapeHtml(t(locale, key, params));
  const contact = env.PRIVACY_CONTACT || "";
  const section = (key, params) =>
    `<h2>${tr(`privacy.${key}.heading`)}</h2><p>${tr(`privacy.${key}.text`, params)}</p>`;
  return documentHtml(locale, t(locale, "privacy.title"), `${languageSwitch(locale, "/privacy")}<h1>${tr("privacy.title")}</h1>
<p class="notice">${tr("privacy.updated", { date: formatDate(PRIVACY_UPDATED, locale) })}</p>
${section("controller", { name: env.PRIVACY_CONTROLLER || "", email: contact })}
${section("data")}${section("purpose")}${section("basis")}${section("public")}
${section("retention", { months: RETENTION_MONTHS })}${section("location")}${section("rights", { email: contact })}
<p><a href="/">${tr("privacy.back")}</a></p>`);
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

async function handleCreate(request, env, locale, ctx) {
  const type = request.headers.get("Content-Type") || "";
  if (!type.startsWith("application/x-www-form-urlencoded"))
    return html(t(locale, "http.unsupportedType"), 415);

  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > LIMITS.bodyMaxBytes) return html(t(locale, "http.tooLarge"), 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > LIMITS.bodyMaxBytes)
    return html(t(locale, "http.tooLarge"), 413);

  const params = new URLSearchParams(raw);
  // The name comes from the sign-in, not from the form: nobody can post in someone else's name.
  const result = validateMessage({ name: ctx.who, message: params.get("message") });
  if (!result.ok) {
    const messages = await listMessages(env.DB);
    return html(
      page({ locale, messages, errors: result.errors, form: { message: params.get("message") ?? "" }, environment: env.ENVIRONMENT, ...ctx }),
      400,
    );
  }

  await env.DB.prepare("INSERT INTO messages (name, message) VALUES (?, ?)")
    .bind(result.value.name, result.value.message)
    .run();

  // Post/Redirect/Get: refreshing the page does not resend the message.
  return redirect(new URL("/", request.url).toString());
}

async function handleDelete(request, env, locale, id) {
  const { meta } = await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(id).run();
  if (!meta?.changes) return html(t(locale, "http.notFound"), 404);
  // No email in logs: the deletion is traceable by time and message id.
  console.log(JSON.stringify({ event: "message.deleted", id }));
  return redirect(new URL("/", request.url).toString());
}

/**
 * Handle a request for a known actor (or null). Exported so tests can pass an identity;
 * in production the actor always comes from Cloudflare Access via getActor().
 */
export async function handle(request, env, actor) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method;
  const isGet = method === "GET" || method === "HEAD";
  const locale = resolveLocale(request);

  // Language switch on any page: set the cookie and come back to the same page without ?lang.
  const lang = url.searchParams.get("lang");
  if (isGet && lang && isSupported(lang)) {
    const back = new URL(url);
    back.searchParams.delete("lang");
    return redirect(back.toString(), { "Set-Cookie": langCookie(lang) });
  }

  // No role needed (Access still requires sign-in in front of the whole app).
  if (pathname === "/style.css" && method === "GET") {
    return new Response(CSS, {
      headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=3600" },
    });
  }
  if (pathname === "/health" && method === "GET") return json({ status: "ok" });
  if (pathname === "/privacy" && isGet) return html(privacyPage({ locale, env }));

  // Everything else: a verified identity and a role from user-management. Fail closed.
  if (!actor) return html(t(locale, "http.unauthorized"), 401);
  const access = await getAccess(env, actor.email);
  if (!access) return html(t(locale, "http.accessUnavailable"), 503);
  if (!can(access, "read")) return html(noRolePage(locale), 403);
  const who = authorName(access, actor);
  const ctx = { access, who };

  if (pathname === "/" && isGet) {
    return html(page({ locale, messages: await listMessages(env.DB), environment: env.ENVIRONMENT, ...ctx }));
  }
  if (pathname === "/messages") {
    if (method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
    if (!isSameOrigin(request)) return html(t(locale, "http.forbidden"), 403);
    if (!can(access, "write")) return html(t(locale, "http.noPermission"), 403);
    return handleCreate(request, env, locale, ctx);
  }
  const del = pathname.match(/^\/messages\/([1-9]\d{0,15})\/delete$/);
  if (del) {
    if (method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
    if (!isSameOrigin(request)) return html(t(locale, "http.forbidden"), 403);
    if (!can(access, "delete")) return html(t(locale, "http.noPermission"), 403);
    return handleDelete(request, env, locale, Number(del[1]));
  }
  if (pathname === "/api/messages") {
    if (method === "GET") return json({ messages: await listMessages(env.DB) });
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
  }

  return html(t(locale, "http.notFound"), 404);
}

export default {
  async fetch(request, env, ctx) {
    try {
      const actor = await getActor(ctx, env, undefined, { request });
      return withSecurityHeaders(await handle(request, env, actor));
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
