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

    const { payload, protectedHeader } = verified;
    return {
      source: "Neon SDK getJWTToken()",
      algorithm: protectedHeader.alg,
      type: protectedHeader.typ ?? "(nieustawiony)",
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


const MARKETPLACE_API_URL = "https://referral-exchange-api-test.psz3ola4.workers.dev";

export async function callMarketplaceMeExchanges() {
  let token;
  try {
    token = await neonAuth.getJWTToken();
    if (!token || typeof token !== "string") {
      throw new Error("Neon SDK nie zwrócił prawidłowego JWT.");
    }
    const response = await fetch(`${MARKETPLACE_API_URL}/v1/me/exchanges`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    let body;
    try { body = await response.json(); }
    catch { body = { error: "API zwróciło nieprawidłową odpowiedź JSON" }; }
    return { status: response.status, ok: response.ok, body };
  } catch (error) {
    throw new Error(error?.message || "Nie udało się wykonać testu API.");
  } finally {
    token = null;
  }
}


export async function callMarketplaceEncryptReferral({ referralUrl, referralCode }) {
  let token;
  try {
    token = await neonAuth.getJWTToken();
    if (!token || typeof token !== "string") {
      throw new Error("Neon SDK nie zwrócił prawidłowego JWT.");
    }
    const response = await fetch(`${MARKETPLACE_API_URL}/v1/me/encrypt-referral`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        ...(referralUrl ? { referralUrl } : {}),
        ...(referralCode ? { referralCode } : {}),
      }),
      cache: "no-store",
    });
    let body;
    try { body = await response.json(); } catch { body = null; }
    if (!response.ok) {
      return { status: response.status, ok: false, error: "Worker odrzucił żądanie szyfrowania." };
    }
    const data = body?.data ?? {};
    const urlCiphertext = typeof data.referralUrlCiphertext === "string" ? data.referralUrlCiphertext : "";
    const codeCiphertext = typeof data.referralCodeCiphertext === "string" ? data.referralCodeCiphertext : "";
    return {
      status: response.status,
      ok: true,
      encryptionKeyRef: typeof data.encryptionKeyRef === "string" ? data.encryptionKeyRef : null,
      referralUrlCiphertextPresent: urlCiphertext.length > 0,
      referralUrlCiphertextLength: urlCiphertext.length,
      referralCodeCiphertextPresent: codeCiphertext.length > 0,
      referralCodeCiphertextLength: codeCiphertext.length,
    };
  } catch (error) {
    throw new Error(error?.message || "Nie udało się wykonać testu szyfrowania.");
  } finally {
    token = null;
  }
}
