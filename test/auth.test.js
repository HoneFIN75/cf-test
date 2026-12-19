import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { getActor } from "../src/auth.js";

// Same identity module as in user-management (template). Tests copied with it.
const owner = { email: "tuomo.rikman@gmail.com", name: "Tuomo" };

// A fake of ctx.access as Cloudflare Access provides it on an authenticated request.
const fakeAccess = (identity, aud = env.ACCESS_AUD) => ({ access: { aud, getIdentity: async () => identity } });

describe("configuration", () => {
  it("binds the app to its Cloudflare Access application (ACCESS_AUD is set)", () => {
    expect(env.ACCESS_AUD).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("getActor()", () => {
  it("returns null without Cloudflare Access (fail closed)", async () => {
    expect(await getActor({}, env)).toBeNull();
    expect(await getActor(undefined, env)).toBeNull();
  });

  it("returns the identity with a normalised email", async () => {
    const actor = await getActor(fakeAccess({ email: "  Tuomo.Rikman@Gmail.com ", name: "Tuomo" }), env);
    expect(actor).toEqual({ email: "tuomo.rikman@gmail.com", name: "Tuomo" });
  });

  it("returns null when the identity has no email", async () => {
    expect(await getActor(fakeAccess({ name: "No email" }), env)).toBeNull();
    expect(await getActor(fakeAccess(null), env)).toBeNull();
  });

  it("fails closed when ACCESS_AUD is missing", async () => {
    expect(await getActor(fakeAccess(owner), { ...env, ACCESS_AUD: "" })).toBeNull();
  });

  it("rejects a token for another Access application", async () => {
    expect(await getActor(fakeAccess(owner, "0".repeat(64)), env)).toBeNull();
    expect(await getActor(fakeAccess(owner), env)).toEqual(owner);
  });
});

describe("getActor() logs why a request was rejected", () => {
  const run = async (ctx, e = env) => {
    const reasons = [];
    await getActor(ctx, e, (entry) => reasons.push(entry));
    return reasons;
  };
  it("names the reason and the audience, never the email", async () => {
    expect(await run({})).toEqual([{ event: "auth.rejected", reason: "no_access_context" }]);
    expect(await run(fakeAccess(owner, "x"))).toEqual([{ event: "auth.rejected", reason: "audience_mismatch", aud: "x" }]);
    expect(await run(fakeAccess({ name: "n" }))).toEqual([{ event: "auth.rejected", reason: "no_email" }]);
    expect(await run(fakeAccess(owner))).toEqual([]);
  });
});

// ---------- fallback: Cf-Access-Jwt-Assertion (previews do not get ctx.access) ----------
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

describe("getActor() with the Access JWT header (no ctx.access)", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
  const keys = createLocalJWKSet({ keys: [jwk] });
  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;

  const token = (claims = {}, opts = {}) =>
    new SignJWT({ email: owner.email, ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(opts.iss ?? issuer)
      .setAudience(opts.aud ?? env.ACCESS_AUD)
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? "5m")
      .sign(opts.key ?? privateKey);

  const req = (jwt) => new Request("https://example.com/", { headers: jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {} });
  const run = async (request, e = env) => {
    const reasons = [];
    const actor = await getActor({}, e, (r) => reasons.push(r), { request, keys });
    return { actor, reasons };
  };

  it("accepts a valid token for this application", async () => {
    const { actor } = await run(req(await token()));
    expect(actor).toEqual({ email: owner.email, name: "" });
  });

  it("rejects a missing header", async () => {
    const { actor, reasons } = await run(req(null));
    expect(actor).toBeNull();
    expect(reasons[0]).toEqual({ event: "auth.rejected", reason: "no_access_context" });
  });

  it("rejects another audience, another issuer, an expired token and a wrong signature", async () => {
    const other = await generateKeyPair("RS256");
    for (const jwt of [
      await token({}, { aud: "0".repeat(64) }),
      await token({}, { iss: "https://evil.cloudflareaccess.com" }),
      await token({}, { exp: Math.floor(Date.now() / 1000) - 60 }),
      await token({}, { key: other.privateKey }),
    ]) {
      const { actor, reasons } = await run(req(jwt));
      expect(actor).toBeNull();
      expect(reasons[0].reason).toBe("invalid_jwt");
    }
  });

  it("rejects a valid token without an email (e.g. a service token)", async () => {
    const { actor, reasons } = await run(req(await token({ email: undefined })));
    expect(actor).toBeNull();
    expect(reasons[0].reason).toBe("no_email");
  });

  it("fails closed when the team domain is not configured", async () => {
    const { actor } = await run(req(await token()), { ...env, ACCESS_TEAM_DOMAIN: "" });
    expect(actor).toBeNull();
  });
});
