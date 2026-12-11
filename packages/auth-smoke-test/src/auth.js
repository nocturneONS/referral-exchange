import { createInternalNeonAuth } from "@neon/auth";
import { createRemoteJWKSet, jwtVerify } from "jose";

// createAuthClient() returns only the Better Auth adapter. The internal
// Neon factory additionally exposes getJWTToken(), which obtains Neon's
// short-lived RLS/API JWT without exposing it to the UI.
const neonAuth = createInternalNeonAuth(import.meta.env.VITE_NEON_AUTH_URL);
export const authClient = neonAuth.adapter;

const issuer = new URL(import.meta.env.VITE_NEON_AUTH_URL).origin;
const jwks = createRemoteJWKSet(new URL(import.meta.env.VITE_NEON_AUTH_JWKS_URL));

export async function verifySessionToken() {
  let token;
  try {
    token = await neonAuth.getJWTToken();
  } catch (error) {
    throw new Error(
      "Neon SDK getJWTToken() nie zwrócił tokenu: " +
      (error?.message || "nieznany błąd")
    );
  }

  if (!token || typeof token !== "string") {
    throw new Error(
      "Neon SDK getJWTToken() zwrócił pustą wartość. Sprawdź endpoint JWT i konfigurację Neon Auth."
    );
  }

  try {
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
      source: "Neon SDK getJWTToken()",
      algorithm: protectedHeader.alg,
      type: protectedHeader.typ,
      issuer: payload.iss,
      audience: payload.aud,
      subject: payload.sub,
      issuedAt: payload.iat ? new Date(payload.iat * 1000).toISOString() : null,
      expiresAt: payload.exp ? new Date(payload.exp * 1000).toISOString() : null,
    };
  } catch (error) {
    throw new Error(
      "JWT pobrano, ale weryfikacja JWKS/claims nie powiodła się: " +
      (error?.message || "nieznany błąd")
    );
  } finally {
    // Drop the local reference as soon as verification completes.
    token = null;
  }
}
