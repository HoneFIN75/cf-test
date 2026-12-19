import { env } from "cloudflare:test";
import { handle } from "../src/index.js";

export const BASE = "https://example.com";

// Fake user-management: roles per email, as AccessApi.getAccess would return them.
const ROLES = {
  "ville@example.org": { roles: ["viewer"], displayName: "Ville Viewer" },
  "eero@example.org": { roles: ["editor"], displayName: "Eero Editor" },
  "aino@example.org": { roles: ["admin"], displayName: "Aino Admin" },
};
export const fakeUserManagement = {
  async getAccess(email) {
    const r = ROLES[email];
    return r ? { status: "active", locale: "fi", ...r } : { status: "none", roles: [] };
  },
};
export const testEnv = { ...env, USER_MANAGEMENT: fakeUserManagement };

export const viewer = { email: "ville@example.org", name: "" };
export const editor = { email: "eero@example.org", name: "" };
export const admin = { email: "aino@example.org", name: "" };
export const noRole = { email: "stranger@example.org", name: "Stranger" };

export function get(path, actor = editor, headers = {}, e = testEnv) {
  return handle(new Request(`${BASE}${path}`, { headers }), e, actor);
}

export function post(path, body, { actor = editor, origin = BASE, type = "application/x-www-form-urlencoded", fetchSite, cookie } = {}, e = testEnv) {
  const headers = { "Content-Type": type };
  if (origin) headers.Origin = origin;
  if (fetchSite) headers["Sec-Fetch-Site"] = fetchSite;
  if (cookie) headers.Cookie = cookie;
  return handle(
    new Request(`${BASE}${path}`, {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : new URLSearchParams(body).toString(),
    }),
    e,
    actor,
  );
}
