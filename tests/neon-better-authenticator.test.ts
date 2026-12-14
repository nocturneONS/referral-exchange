import { beforeAll, describe, expect, it } from "vitest";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from "jose";
import { createNeonBetterAuthAuthenticator } from "../packages/simulation-engine/src/neon-better-authenticator.js";

const issuer = "https://ep-sweet-moon-bdehabzy.neonauth.c-8.us-east-2.aws.neon.tech";
let privateKey: CryptoKey;
let authenticator: ReturnType<typeof createNeonBetterAuthAuthenticator>;

async function token(overrides: {
  issuer?: string;
  withoutAudience?: boolean;
  typ?: string;
  subject?: string;
  expiration?: string;
  withoutUsername?: boolean;
  usernameClaim?: string;
} = {}) {
  const jwt = new SignJWT({
    name: "Test User",
    email: "test.user@example.com",
    ...(overrides.withoutUsername ? {} : { preferred_username: overrides.usernameClaim ?? "Test.User" }),
  })
    .setProtectedHeader({ alg: "EdDSA", kid: "test-key", typ: overrides.typ ?? "JWT" })
    .setIssuer(overrides.issuer ?? issuer);
  if (!overrides.withoutAudience) jwt.setAudience(issuer);
  return jwt
    .setSubject(overrides.subject ?? "user-subject-123456")
    .setIssuedAt()
    .setExpirationTime(overrides.expiration ?? "5m")
    .sign(privateKey);
}

beforeAll(async () => {
  const keys = await generateKeyPair("EdDSA");
  privateKey = keys.privateKey;
  const publicJwk = await exportJWK(keys.publicKey);
  const jwks = createLocalJWKSet({
    keys: [{ ...publicJwk, kid: "test-key", alg: "EdDSA", use: "sig" }],
  });
  authenticator = createNeonBetterAuthAuthenticator({
    jwksUrl: `${issuer}/.well-known/jwks.json`,
    issuer,
    jwks,
  });
});

describe("Neon Managed Better Auth authenticator", () => {
  it("verifies the signature and maps only signed identity claims", async () => {
    const jwt = await token();
    const identity = await authenticator.verifyAuthorizationHeader(`Bearer ${jwt}`);
    expect(identity).toEqual({
      authProvider: expect.stringMatching(/^neon-managed-better-auth:[a-f0-9]{16}$/),
      subjectId: "user-subject-123456",
      handle: expect.stringMatching(/^[a-z0-9][a-z0-9_-]{2,29}$/),
      displayName: "Test User",
    });
    expect(identity.authProvider.length).toBeLessThanOrEqual(80);
  });

  it("does not derive a public handle from the user's email address", async () => {
    const identity = await authenticator.verifyAuthorizationHeader(`Bearer ${await token({ withoutUsername: true })}`);
    expect(identity.handle).toMatch(/^member_[a-f0-9]{7}$/);
  });

  it("does not expose an email supplied as the username claim", async () => {
    const identity = await authenticator.verifyAuthorizationHeader(`Bearer ${await token({ usernameClaim: "private.address@example.com" })}`);
    expect(identity.handle).toMatch(/^member_[a-f0-9]{7}$/);
  });

  it("rejects a token signed for a different issuer", async () => {
    await expect(authenticator.verifyAuthorizationHeader(`Bearer ${await token({ issuer: "https://attacker.example" })}`)).rejects.toThrow();
  });

  it("accepts a Neon Managed Better Auth token without an audience claim", async () => {
    const jwt = await token({ withoutAudience: true });
    await expect(authenticator.verifyAuthorizationHeader(`Bearer ${jwt}`)).resolves.toMatchObject({
      subjectId: "user-subject-123456",
    });
  });

  it("accepts a signed Neon JWT when the optional typ header is omitted", async () => {
    const jwt = await new SignJWT({ name: "Test User", preferred_username: "Test.User" })
      .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
      .setIssuer(issuer)
      .setSubject("user-subject-123456")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    await expect(authenticator.verifyAuthorizationHeader(`Bearer ${jwt}`)).resolves.toMatchObject({
      subjectId: "user-subject-123456",
    });
  });

  it("rejects a token explicitly marked for a different purpose", async () => {
    await expect(authenticator.verifyAuthorizationHeader(`Bearer ${await token({ typ: "at+jwt" })}`)).rejects.toThrow("Invalid token purpose");
  });

  it("rejects oversized authorization headers before JWT parsing", async () => {
    await expect(authenticator.verifyAuthorizationHeader(`Bearer ${"a".repeat(8192)}`)).rejects.toThrow("Invalid bearer token");
  });

  it("rejects expired, malformed and non-bearer credentials", async () => {
    await expect(authenticator.verifyAuthorizationHeader(`Bearer ${await token({ expiration: "-1h" })}`)).rejects.toThrow();
    await expect(authenticator.verifyAuthorizationHeader("Bearer not.a.jwt")).rejects.toThrow();
    await expect(authenticator.verifyAuthorizationHeader("Basic abc")).rejects.toThrow("Invalid bearer token");
  });
});

describe("Neon Better Auth configuration", () => {
  it("rejects a JWKS endpoint hosted outside the configured issuer origin", () => {
    expect(() => createNeonBetterAuthAuthenticator({
      issuer,
      jwksUrl: "https://attacker.example/.well-known/jwks.json",
    })).toThrow("Neon Auth JWKS URL must share the issuer origin");
  });
});
