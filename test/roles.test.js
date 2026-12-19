import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { can } from "../src/access.js";
import { admin, BASE, editor, get, noRole, post, testEnv, viewer } from "./helpers.js";

const count = async () => (await env.DB.prepare("SELECT count(*) AS n FROM messages").first()).n;
const addMessage = async () =>
  (await env.DB.prepare("INSERT INTO messages (name, message) VALUES ('Someone', 'Hello') RETURNING id").first()).id;

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM messages").run();
});

describe("can()", () => {
  it("maps the default roles to actions", () => {
    expect(can({ roles: ["viewer"] }, "read")).toBe(true);
    expect(can({ roles: ["viewer"] }, "write")).toBe(false);
    expect(can({ roles: ["editor"] }, "write")).toBe(true);
    expect(can({ roles: ["editor"] }, "delete")).toBe(false);
    expect(can({ roles: ["admin"] }, "delete")).toBe(true);
    expect(can({ roles: [] }, "read")).toBe(false);
    expect(can(null, "read")).toBe(false);
    expect(can({ roles: ["admin"] }, "unknown-action")).toBe(false);
  });
});

describe("sign-in required (Cloudflare Access)", () => {
  it("without an identity everything but /health, /style.css and /privacy is 401", async () => {
    expect((await SELF.fetch(`${BASE}/`)).status).toBe(401);
    expect((await SELF.fetch(`${BASE}/api/messages`)).status).toBe(401);
    expect((await post("/messages", { message: "x" }, { actor: null })).status).toBe(401);
    expect(await count()).toBe(0);
    expect((await SELF.fetch(`${BASE}/health`)).status).toBe(200);
    expect((await SELF.fetch(`${BASE}/privacy`)).status).toBe(200);
  });
});

describe("roles from user-management", () => {
  it("no role: 403 page with a sign-out link; nothing can be read or written", async () => {
    const res = await get("/", noRole);
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).toContain("Ei käyttöoikeutta");
    expect(html).toContain('href="/cdn-cgi/access/logout"');
    expect((await get("/api/messages", noRole)).status).toBe(403);
    expect((await post("/messages", { message: "x" }, { actor: noRole })).status).toBe(403);
    expect(await count()).toBe(0);
  });

  it("viewer: reads, sees no form and no delete buttons; cannot write or delete", async () => {
    const id = await addMessage();
    const html = await (await get("/", viewer)).text();
    expect(html).toContain("Hello");
    expect(html).not.toContain('action="/messages"');
    expect(html).not.toContain("/delete");
    expect(html).toContain("Katselija");
    expect((await post("/messages", { message: "x" }, { actor: viewer })).status).toBe(403);
    expect((await post(`/messages/${id}/delete`, {}, { actor: viewer })).status).toBe(403);
    expect(await count()).toBe(1);
  });

  it("editor: writes, but sees no delete buttons and cannot delete", async () => {
    const id = await addMessage();
    const html = await (await get("/", editor)).text();
    expect(html).toContain('action="/messages"');
    expect(html).not.toContain("/delete");
    expect((await post(`/messages/${id}/delete`, {}, { actor: editor })).status).toBe(403);
    expect(await count()).toBe(1);
  });

  it("admin: sees delete buttons and deletes a message", async () => {
    const id = await addMessage();
    const html = await (await get("/", admin)).text();
    expect(html).toContain(`action="/messages/${id}/delete"`);
    const res = await post(`/messages/${id}/delete`, {}, { actor: admin });
    expect(res.status).toBe(303);
    expect(await count()).toBe(0);
    expect((await post(`/messages/${id}/delete`, {}, { actor: admin })).status).toBe(404);
  });

  it("delete from another site is rejected (CSRF)", async () => {
    const id = await addMessage();
    expect((await post(`/messages/${id}/delete`, {}, { actor: admin, origin: "https://evil.example" })).status).toBe(403);
    expect(await count()).toBe(1);
  });

  it("fails closed (503) when user-management cannot be reached", async () => {
    const broken = { ...testEnv, USER_MANAGEMENT: { getAccess: async () => { throw new Error("down"); } } };
    expect((await get("/", admin, {}, broken)).status).toBe(503);
    expect((await post("/messages", { message: "x" }, { actor: editor }, broken)).status).toBe(503);
    expect(await count()).toBe(0);
  });

  it("shows who is signed in, with the role, and a sign-out link", async () => {
    const html = await (await get("/", editor)).text();
    expect(html).toContain("Kirjautunut: Eero Editor (Muokkaaja)");
    expect(html).toMatch(/<a href="\/cdn-cgi\/access\/logout">Kirjaudu ulos<\/a>/);
  });
});

describe("configuration", () => {
  it("binds to user-management's AccessApi as the app cf-test", async () => {
    const config = await (await import("../wrangler.jsonc?raw")).default;
    expect(config).toMatch(/"entrypoint": "AccessApi", "props": \{ "app": "cf-test" \}/);
  });
});
