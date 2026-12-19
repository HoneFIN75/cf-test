import { createExecutionContext, createScheduledController, env, SELF, waitOnExecutionContext } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import worker, { RETENTION_MONTHS } from "../src/index.js";

const BASE = "https://example.com";

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM messages").run();
});

describe("privacy notice", () => {
  it("is served in Finnish by default with controller, contact and retention", async () => {
    const res = await SELF.fetch(`${BASE}/privacy`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain('<html lang="fi">');
    expect(html).toContain("Tietosuojaseloste");
    expect(html).toContain("Tuomo Rikman");
    expect(html).toContain("tuomo.rikman@gmail.com");
    expect(html).toContain("12 kuukautta");
  });

  it("is served in English with the cookie", async () => {
    const html = await (await SELF.fetch(`${BASE}/privacy`, { headers: { Cookie: "lang=en" } })).text();
    expect(html).toContain("Privacy notice");
    expect(html).toContain("12 months");
  });

  it("the front page tells that messages are public and links to the notice", async () => {
    const html = await (await SELF.fetch(`${BASE}/`)).text();
    expect(html).toContain('href="/privacy"');
    expect(html).toContain("näkyvät julkisesti");
  });
});

describe("retention: scheduled clean-up", () => {
  it(`keeps ${RETENTION_MONTHS} months and deletes older messages`, async () => {
    const insert = (when) =>
      env.DB.prepare("INSERT INTO messages (name, message, created_at) VALUES ('a', 'b', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?))")
        .bind(when).run();
    await insert("-13 months");
    await insert("-11 months");
    await insert("-1 day");

    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController({ cron: "17 3 * * *" }), env, ctx);
    await waitOnExecutionContext(ctx);

    const row = await env.DB.prepare("SELECT count(*) AS n FROM messages").first();
    expect(row.n).toBe(2);
  });
});
