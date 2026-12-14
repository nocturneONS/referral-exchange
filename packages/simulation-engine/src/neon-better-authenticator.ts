import { createHash } from "node:crypto";
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
} from "jose";
import type {
  MarketplaceAuthenticator,
  VerifiedMarketplaceIdentity,
} from "./marketplace-authenticator.js";

export interface NeonBetterAuthOptions {
  /** Neon Managed Better Auth JWKS endpoint from Neon Auth configuration. */
  jwksUrl: string;
  /** Expected issuer. For Neon Managed Better Auth, use the auth URL origin. */
  issuer: string;
  /** Optional verifier injection for deterministic cryptographic tests. */
  jwks?: Parameters<typeof jwtVerify>[1];
}

const ALLOWED_ALGORITHMS = ["EdDSA"] as const;
const TOKEN_TYPE = "JWT";
const MAX_AUTHORIZATION_HEADER_LENGTH = 8 * 1024;

function requiredClaimString(payload: JWTPayload, key: "sub"): string {
  const value = payload[key];
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 255) {
    throw new Error("Invalid identity token");
  }
  return value;
}

function safeText(value: unknown, fallback: string, maxLength: number): string {
  if (typeof value !== "string") return fallback;
  const normalized = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return normalized ? normalized.slice(0, maxLength) : fallback;
}

function createStableHandle(payload: JWTPayload, subjectId: string): string {
  // Never derive a public handle from an email address. Use an explicit trusted
  // username claim when available; otherwise issue a non-identifying member handle.
  const usernameClaim = payload.preferred_username ?? payload.username;
  const preferred = typeof usernameClaim === "string" && usernameClaim.includes("@")
    ? "member"
    : safeText(usernameClaim, "member", 80);
  let base = preferred.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^[_-]+|[_-]+$/g, "");
  if (!base || !/^[a-z0-9]/.test(base)) base = "member";
  const suffix = createHash("sha256").update(subjectId).digest("hex").slice(0, 7);
  return `${base.slice(0, 22)}_${suffix}`.slice(0, 30);
}

function mapIdentity(payload: JWTPayload, issuer: string): VerifiedMarketplaceIdentity {
  const subjectId = requiredClaimString(payload, "sub");
  const profileName = payload.name ?? payload.preferred_username;
  const displayName = typeof profileName === "string" && profileName.includes("@")
    ? "Referral Exchange member"
    : safeText(profileName, "Referral Exchange member", 80);
  return {
    // Keep the provider namespace within the database 80-character limit while
    // retaining issuer isolation across Neon projects/branches.
    authProvider: `neon-managed-better-auth:${createHash("sha256").update(issuer).digest("hex").slice(0, 16)}`,
    subjectId,
    handle: createStableHandle(payload, subjectId),
    displayName,
  };
}

/**
 * Verifies Neon Managed Better Auth JWTs with the branch-scoped JWKS.
 *
 * This deliberately accepts JWT bearer tokens only. Better Auth session cookies
 * and opaque tokens are not accepted by this API. The client must obtain a JWT
 * from the Managed Better Auth JWT endpoint and send it as Authorization: Bearer.
 */
export function createNeonBetterAuthAuthenticator(
  options: NeonBetterAuthOptions,
): MarketplaceAuthenticator {
  const issuerUrl = new URL(options.issuer);
  const jwksUrl = new URL(options.jwksUrl);
  if (issuerUrl.protocol !== "https:" || jwksUrl.protocol !== "https:") {
    throw new Error("Neon Auth issuer and JWKS URL must use HTTPS");
  }
  if (issuerUrl.username || issuerUrl.password || jwksUrl.username || jwksUrl.password) {
    throw new Error("Neon Auth URLs must not contain credentials");
  }
  // The verifier's signing keys must come from the same Neon Auth origin as
  // the expected issuer. This prevents a misconfigured JWKS URL from turning
  // token verification into a trust decision against an unrelated host.
  if (issuerUrl.origin !== jwksUrl.origin) {
    throw new Error("Neon Auth JWKS URL must share the issuer origin");
  }

  const jwks = options.jwks ?? createRemoteJWKSet(jwksUrl);
  const normalizedIssuer = issuerUrl.origin;

  return {
    async verifyAuthorizationHeader(value: string): Promise<VerifiedMarketplaceIdentity> {
      // Bound work before splitting/parsing attacker-controlled JWT segments.
      if (typeof value !== "string" || value.length > MAX_AUTHORIZATION_HEADER_LENGTH) {
        throw new Error("Invalid bearer token");
      }
      const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(value.trim());
      if (!match) throw new Error("Invalid bearer token");

      const { payload, protectedHeader } = await jwtVerify(match[1], jwks, {
        issuer: normalizedIssuer,
        algorithms: [...ALLOWED_ALGORITHMS],
        requiredClaims: ["sub", "iss", "iat", "exp"],
        maxTokenAge: "15m",
        clockTolerance: 5,
      });

      // Neon may omit the optional typ header. If present, require the
      // ordinary JWT type and reject access-token purpose markers.
      if (protectedHeader.typ !== undefined && protectedHeader.typ !== TOKEN_TYPE) {
        throw new Error("Invalid token purpose");
      }
      return mapIdentity(payload, normalizedIssuer);
    },
  };
}
