import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { escapeHtml, LIMITS, validateMessage } from "../src/index.js";

const BASE = "https://example.com";

function post(body, { origin = BASE, type = "application/x-www-form-urlencoded", fetchSite } = {}) {
  const headers = { "Content-Type": type };
  if (origin) headers.Origin = origin;
  if (fetchSite) headers["Sec-Fetch-Site"] = fetchSite;
  return SELF.fetch(`${BASE}/messages`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : new URLSearchParams(body).toString(),
    redirect: "manual",
  });
}

async function countMessages() {
  const row = await env.DB.prepare("SELECT count(*) AS n FROM messages").first();
  return row.n;
}

const keys = (r) => r.errors.map((e) => e.key);

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM messages").run();
});

// ---------- unit tests ----------

describe("escapeHtml", () => {
  it("escapes HTML special characters", () => {
    expect(escapeHtml(`<script>alert("x")</script>&'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;",
    );
  });
});

describe("validateMessage", () => {
  it("accepts valid input and trims whitespace", () => {
    expect(validateMessage({ name: "  Tuomo ", message: " Hei! " })).toEqual({
      ok: true,
      value: { name: "Tuomo", message: "Hei!" },
    });
  });
  it("rejects empty fields", () => {
    const r = validateMessage({ name: "  ", message: "" });
    expect(r.ok).toBe(false);
    expect(keys(r)).toEqual(["error.name.missing", "error.message.missing"]);
  });
  it("rejects a too long name and message, with the limit as a parameter", () => {
    const r = validateMessage({ name: "a".repeat(LIMITS.nameMax + 1), message: "b".repeat(LIMITS.messageMax + 1) });
    expect(r.errors).toEqual([
      { key: "error.name.tooLong", params: { max: LIMITS.nameMax } },
      { key: "error.message.tooLong", params: { max: LIMITS.messageMax } },
    ]);
  });
  it("counts Finnish letters and emoji as one character", () => {
    expect(validateMessage({ name: "ä".repeat(LIMITS.nameMax), message: "😀".repeat(LIMITS.messageMax) }).ok).toBe(true);
  });
  it("rejects control characters and a newline in the name", () => {
    expect(keys(validateMessage({ name: "a\u0000b", message: "x" }))).toEqual(["error.name.invalidChars"]);
    expect(keys(validateMessage({ name: "a\nb", message: "x" }))).toEqual(["error.name.invalidChars"]);
  });
  it("rejects non-string values", () => {
    expect(validateMessage({ name: null, message: 123 }).ok).toBe(false);
  });
});

// ---------- integration tests (Worker + local D1) ----------

describe("GET /", () => {
  it("returns the page with security headers", async () => {
    const res = await SELF.fetch(`${BASE}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
    expect(await res.text()).toContain("Ei vielä viestejä.");
  });
});

describe("POST /messages", () => {
  it("stores the message and redirects to the front page (303)", async () => {
    const res = await post({ name: "Tuomo", message: "Ensimmäinen viesti" });
    expect(res.status).toBe(303);
    expect(await countMessages()).toBe(1);
    const page = await (await SELF.fetch(`${BASE}/`)).text();
    expect(page).toContain("Ensimmäinen viesti");
  });

  it("XSS: script is never returned as executable markup", async () => {
    await post({ name: "<img src=x onerror=alert(1)>", message: "<script>alert(1)</script>" });
    const page = await (await SELF.fetch(`${BASE}/`)).text();
    expect(page).not.toContain("<script>alert(1)</script>");
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("SQL injection: input is stored as text and does not break the table", async () => {
    const evil = "x'); DROP TABLE messages; --";
    expect((await post({ name: "Attacker", message: evil })).status).toBe(303);
    const row = await env.DB.prepare("SELECT message FROM messages").first();
    expect(row.message).toBe(evil);
    expect(await countMessages()).toBe(1);
  });

  it("CSRF: rejects a request without Origin or Sec-Fetch-Site", async () => {
    expect((await post({ name: "a", message: "b" }, { origin: null })).status).toBe(403);
    expect(await countMessages()).toBe(0);
  });

  it("CSRF: rejects a request from another site", async () => {
    expect((await post({ name: "a", message: "b" }, { origin: "https://evil.example" })).status).toBe(403);
    expect(await countMessages()).toBe(0);
  });

  // Regression 0.1.0: Referrer-Policy: no-referrer made Chrome send "Origin: null" from our own
  // form, and every message was rejected (403).
  it("Referrer-Policy must not be no-referrer (browser would send Origin: null)", async () => {
    const res = await SELF.fetch(`${BASE}/`);
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
  });

  it("CSRF: accepts our own form when Origin is null (Sec-Fetch-Site: same-origin)", async () => {
    const res = await post({ name: "Tuomo", message: "Hei" }, { origin: "null", fetchSite: "same-origin" });
    expect(res.status).toBe(303);
    expect(await countMessages()).toBe(1);
  });

  it("CSRF: accepts when Origin is missing but Sec-Fetch-Site is same-origin", async () => {
    const res = await post({ name: "Tuomo", message: "Hei" }, { origin: null, fetchSite: "same-origin" });
    expect(res.status).toBe(303);
  });

  it("CSRF: rejects Origin: null from another site (Sec-Fetch-Site: cross-site)", async () => {
    const res = await post({ name: "a", message: "b" }, { origin: "null", fetchSite: "cross-site" });
    expect(res.status).toBe(403);
    expect(await countMessages()).toBe(0);
  });

  it("CSRF: rejects a same-site request (another *.workers.dev subdomain)", async () => {
    const res = await post({ name: "a", message: "b" }, { origin: "null", fetchSite: "same-site" });
    expect(res.status).toBe(403);
  });

  it("rejects a wrong content type (415)", async () => {
    const res = await post(JSON.stringify({ name: "a", message: "b" }), { type: "application/json" });
    expect(res.status).toBe(415);
  });

  it("rejects a too large request (413)", async () => {
    const res = await post({ name: "a", message: "x".repeat(LIMITS.bodyMaxBytes + 1) });
    expect(res.status).toBe(413);
    expect(await countMessages()).toBe(0);
  });

  it("returns errors (400) and does not store invalid input", async () => {
    const res = await post({ name: "", message: "b".repeat(LIMITS.messageMax + 1) });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Nimi puuttuu.");
    expect(await countMessages()).toBe(0);
  });

  it("honeypot: a bot's message is not stored", async () => {
    const res = await post({ name: "Bot", message: "spam", website: "http://spam.example" });
    expect(res.status).toBe(303);
    expect(await countMessages()).toBe(0);
  });
});

describe("other routes", () => {
  it("GET /api/messages returns JSON", async () => {
    await post({ name: "Tuomo", message: "Hei" });
    const res = await SELF.fetch(`${BASE}/api/messages`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.messages[0]).toMatchObject({ name: "Tuomo", message: "Hei" });
  });

  it("wrong method returns 405", async () => {
    expect((await SELF.fetch(`${BASE}/messages`)).status).toBe(405);
    expect((await SELF.fetch(`${BASE}/api/messages`, { method: "DELETE" })).status).toBe(405);
  });

  it("unknown path returns 404 with security headers", async () => {
    const res = await SELF.fetch(`${BASE}/admin`);
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
  });

  it("GET /health", async () => {
    expect(await (await SELF.fetch(`${BASE}/health`)).json()).toEqual({ status: "ok" });
  });
});
