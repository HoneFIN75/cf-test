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

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM messages").run();
});

// ---------- yksikkötestit ----------

describe("escapeHtml", () => {
  it("escapoi HTML-erikoismerkit", () => {
    expect(escapeHtml(`<script>alert("x")</script>&'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;",
    );
  });
});

describe("validateMessage", () => {
  it("hyväksyy kelvollisen syötteen ja trimmaa välilyönnit", () => {
    expect(validateMessage({ name: "  Tuomo ", message: " Hei! " })).toEqual({
      ok: true,
      value: { name: "Tuomo", message: "Hei!" },
    });
  });
  it("hylkää tyhjät kentät", () => {
    const r = validateMessage({ name: "  ", message: "" });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(2);
  });
  it("hylkää liian pitkän nimen ja viestin", () => {
    const r = validateMessage({ name: "a".repeat(LIMITS.nameMax + 1), message: "b".repeat(LIMITS.messageMax + 1) });
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(2);
  });
  it("laskee ääkköset ja emojit yhdeksi merkiksi", () => {
    expect(validateMessage({ name: "ä".repeat(LIMITS.nameMax), message: "😀".repeat(LIMITS.messageMax) }).ok).toBe(true);
  });
  it("hylkää ohjausmerkit ja rivinvaihdon nimessä", () => {
    expect(validateMessage({ name: "a\u0000b", message: "x" }).ok).toBe(false);
    expect(validateMessage({ name: "a\nb", message: "x" }).ok).toBe(false);
  });
  it("hylkää muut kuin merkkijonot", () => {
    expect(validateMessage({ name: null, message: 123 }).ok).toBe(false);
  });
});

// ---------- integraatiotestit (Worker + paikallinen D1) ----------

describe("GET /", () => {
  it("palauttaa sivun ja tietoturvaotsakkeet", async () => {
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
  it("tallentaa viestin ja ohjaa etusivulle (303)", async () => {
    const res = await post({ name: "Tuomo", message: "Ensimmäinen viesti" });
    expect(res.status).toBe(303);
    expect(await countMessages()).toBe(1);
    const page = await (await SELF.fetch(`${BASE}/`)).text();
    expect(page).toContain("Ensimmäinen viesti");
  });

  it("XSS: skriptiä ei palauteta suoritettavana", async () => {
    await post({ name: "<img src=x onerror=alert(1)>", message: "<script>alert(1)</script>" });
    const page = await (await SELF.fetch(`${BASE}/`)).text();
    expect(page).not.toContain("<script>alert(1)</script>");
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("SQL-injektio: syöte tallentuu tekstinä eikä riko taulua", async () => {
    const evil = "x'); DROP TABLE messages; --";
    expect((await post({ name: "Hyökkääjä", message: evil })).status).toBe(303);
    const row = await env.DB.prepare("SELECT message FROM messages").first();
    expect(row.message).toBe(evil);
    expect(await countMessages()).toBe(1);
  });

  it("CSRF: hylkää pyynnön ilman Origin-otsaketta", async () => {
    expect((await post({ name: "a", message: "b" }, { origin: null })).status).toBe(403);
    expect(await countMessages()).toBe(0);
  });

  it("CSRF: hylkää pyynnön toiselta sivustolta", async () => {
    expect((await post({ name: "a", message: "b" }, { origin: "https://evil.example" })).status).toBe(403);
    expect(await countMessages()).toBe(0);
  });

  // Regressio 0.1.0: Referrer-Policy: no-referrer sai Chromen lähettämään oman sivun
  // lomakkeesta "Origin: null", ja kaikki viestit hylättiin (403).
  it("Referrer-Policy ei saa olla no-referrer (selain lähettäisi Origin: null)", async () => {
    const res = await SELF.fetch(`${BASE}/`);
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
  });

  it("CSRF: hyväksyy oman sivun lomakkeen, kun Origin on null (Sec-Fetch-Site: same-origin)", async () => {
    const res = await post({ name: "Tuomo", message: "Hei" }, { origin: "null", fetchSite: "same-origin" });
    expect(res.status).toBe(303);
    expect(await countMessages()).toBe(1);
  });

  it("CSRF: hyväksyy, kun Origin puuttuu mutta Sec-Fetch-Site on same-origin", async () => {
    const res = await post({ name: "Tuomo", message: "Hei" }, { origin: null, fetchSite: "same-origin" });
    expect(res.status).toBe(303);
  });

  it("CSRF: hylkää Origin: null toiselta sivustolta (Sec-Fetch-Site: cross-site)", async () => {
    const res = await post({ name: "a", message: "b" }, { origin: "null", fetchSite: "cross-site" });
    expect(res.status).toBe(403);
    expect(await countMessages()).toBe(0);
  });

  it("CSRF: hylkää same-site-pyynnön (toinen *.workers.dev-aliverkkotunnus)", async () => {
    const res = await post({ name: "a", message: "b" }, { origin: "null", fetchSite: "same-site" });
    expect(res.status).toBe(403);
  });

  it("hylkää väärän sisältötyypin (415)", async () => {
    const res = await post(JSON.stringify({ name: "a", message: "b" }), { type: "application/json" });
    expect(res.status).toBe(415);
  });

  it("hylkää liian suuren pyynnön (413)", async () => {
    const res = await post({ name: "a", message: "x".repeat(LIMITS.bodyMaxBytes + 1) });
    expect(res.status).toBe(413);
    expect(await countMessages()).toBe(0);
  });

  it("palauttaa virheet (400) eikä tallenna virheellistä syötettä", async () => {
    const res = await post({ name: "", message: "b".repeat(LIMITS.messageMax + 1) });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Nimi puuttuu.");
    expect(await countMessages()).toBe(0);
  });

  it("hunajapurkki: botin viestiä ei tallenneta", async () => {
    const res = await post({ name: "Botti", message: "spam", website: "http://spam.example" });
    expect(res.status).toBe(303);
    expect(await countMessages()).toBe(0);
  });
});

describe("muut reitit", () => {
  it("GET /api/messages palauttaa JSONin", async () => {
    await post({ name: "Tuomo", message: "Hei" });
    const res = await SELF.fetch(`${BASE}/api/messages`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.messages[0]).toMatchObject({ name: "Tuomo", message: "Hei" });
  });

  it("väärä metodi palauttaa 405", async () => {
    expect((await SELF.fetch(`${BASE}/messages`)).status).toBe(405);
    expect((await SELF.fetch(`${BASE}/api/messages`, { method: "DELETE" })).status).toBe(405);
  });

  it("tuntematon polku palauttaa 404 tietoturvaotsakkeineen", async () => {
    const res = await SELF.fetch(`${BASE}/admin`);
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
  });

  it("GET /health", async () => {
    expect(await (await SELF.fetch(`${BASE}/health`)).json()).toEqual({ status: "ok" });
  });
});
