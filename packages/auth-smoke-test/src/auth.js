import { createAuthClient } from "@neon/auth";
import { createRemoteJWKSet, jwtVerify } from "jose";

export const authClient = createAuthClient(import.meta.env.VITE_NEON_AUTH_URL);

const issuer = new URL(import.meta.env.VITE_NEON_AUTH_URL).origin;
const jwks = createRemoteJWKSet(new URL(import.meta.env.VITE_NEON_AUTH_JWKS_URL));

export async function verifySessionToken() {
  const { data, error } = await authClient.token();
  if (error) throw new Error(error.message || "Nie udało się pobrać tokenu.");
  const token = data?.token;
  if (!token || typeof token !== "string") {
    throw new Error("Neon Auth nie zwrócił JWT. Sprawdź, czy sesja jest aktywna.");
  }

  const verified = await jwtVerify(token, jwks, {
    issuer,
    audience: issuer,
    algorithms: ["EdDSA"],
    requiredClaims: ["sub", "iss", "aud", "iat", "exp"],
    maxTokenAge: "15m",
    clockTolerance: 5,
  });

  if (verified.protectedHeader.typ !== "JWT") {
    throw new Error("Nieprawidłowy typ tokenu.");
  }

  const { payload, protectedHeader } = verified;
  return {
    algorithm: protectedHeader.alg,
    type: protectedHeader.typ,
    issuer: payload.iss,
    audience: payload.aud,
    subject: payload.sub,
    issuedAt: payload.iat ? new Date(payload.iat * 1000).toISOString() : null,
    expiresAt: payload.exp ? new Date(payload.exp * 1000).toISOString() : null,
  };
}
