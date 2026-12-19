import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import en from "../locales/en.json";
import fi from "../locales/fi.json";
import { formatDateTime, resolveLocale, t } from "../src/i18n.js";

const BASE = "https://example.com";

describe("locale files", () => {
  it("fi and en have exactly the same keys", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fi).sort());
  });

  it("no translation is empty", () => {
    for (const [locale, dict] of Object.entries({ fi, en })) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim(), `${locale}:${key}`).not.toBe("");
      }
    }
  });

  it("placeholders match between languages", () => {
    const vars = (s) => (s.match(/\{\w+\}/g) || []).sort();
    for (const key of Object.keys(fi)) expect(vars(en[key]), key).toEqual(vars(fi[key]));
  });
});

describe("t()", () => {
  it("returns the translation and fills placeholders", () => {
    expect(t("fi", "error.name.tooLong", { max: 50 })).toBe("Nimi on yli 50 merkkiä.");
    expect(t("en", "error.name.tooLong", { max: 50 })).toBe("Name is longer than 50 characters.");
  });

  it("throws on an unknown key so missing translations are caught in tests", () => {
    expect(() => t("fi", "does.not.exist")).toThrow();
  });
});

describe("resolveLocale()", () => {
  const req = (url, cookie) =>
    new Request(url, { headers: cookie ? { Cookie: cookie } : {} });

  it("defaults to Finnish", () => {
    expect(resolveLocale(req(`${BASE}/`))).toBe("fi");
  });
  it("uses the lang cookie", () => {
    expect(resolveLocale(req(`${BASE}/`, "lang=en"))).toBe("en");
  });
  it("ignores unsupported values", () => {
    expect(resolveLocale(req(`${BASE}/`, "lang=sv"))).toBe("fi");
  });
  it("does not follow Accept-Language (Finnish is always the default)", () => {
    const r = new Request(`${BASE}/`, { headers: { "Accept-Language": "en-US" } });
    expect(resolveLocale(r)).toBe("fi");
  });
});

describe("formatDateTime()", () => {
  it("formats in Helsinki time per locale", () => {
    // 2026-12-19 10:05 UTC = 12:05 in Helsinki (UTC+2)
    expect(formatDateTime("2026-12-19T10:05:00Z", "fi")).toBe("19.12.2026 klo 12.05");
    expect(formatDateTime("2026-12-19T10:05:00Z", "en")).toBe("19 Dec 2026, 12:05");
  });
});

describe("language switching in the UI", () => {
  it("renders Finnish by default with lang=fi", async () => {
    const html = await (await SELF.fetch(`${BASE}/`)).text();
    expect(html).toContain('<html lang="fi">');
    expect(html).toContain("Vieraskirja");
  });

  it("?lang=en sets a cookie and redirects to a clean URL", async () => {
    const res = await SELF.fetch(`${BASE}/?lang=en`, { redirect: "manual" });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(`${BASE}/`);
    const cookie = res.headers.get("Set-Cookie");
    expect(cookie).toContain("lang=en");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("?lang with an unsupported value is ignored", async () => {
    const res = await SELF.fetch(`${BASE}/?lang=xx`, { redirect: "manual" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("renders English when the cookie says so", async () => {
    const html = await (await SELF.fetch(`${BASE}/`, { headers: { Cookie: "lang=en" } })).text();
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("Guestbook");
    expect(html).toContain("No messages yet.");
  });

  it("validation errors are shown in the selected language", async () => {
    const res = await SELF.fetch(`${BASE}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: BASE,
        Cookie: "lang=en",
      },
      body: "name=&message=x",
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Name is missing.");
  });
});
