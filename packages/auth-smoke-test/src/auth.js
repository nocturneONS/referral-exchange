import { createAuthClient } from "@neon/auth";
import { createRemoteJWKSet, jwtVerify } from "jose";

export const authClient = createAuthClient(import.meta.env.VITE_NEON_AUTH_URL);

const issuer = new URL(import.meta.env.VITE_NEON_AUTH_URL).origin;
const jwks = createRemoteJWKSet(new URL(import.meta.env.VITE_NEON_AUTH_JWKS_URL));

function isCompactJwt(value) {
  return typeof value === "string" &&
    /^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/.test(value);
}

async function verifyJwt(token, source) {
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
    source,
    algorithm: protectedHeader.alg,
    type: protectedHeader.typ,
    issuer: payload.iss,
    audience: payload.aud,
    subject: payload.sub,
    issuedAt: payload.iat ? new Date(payload.iat * 1000).toISOString() : null,
    expiresAt: payload.exp ? new Date(payload.exp * 1000).toISOString() : null,
  };
}

export async function verifySessionToken() {
  // Neon SDK versions expose the short-lived JWT through slightly different
  // response shapes. Prefer the explicit token endpoint, then inspect the
  // session response. Never display or persist the raw token.
  const candidates = [];
  const diagnostics = [];

  try {
    if (typeof authClient.token === "function") {
      const result = await authClient.token();
      if (result?.error) diagnostics.push("token(): " + (result.error.message || "błąd endpointu"));
      if (isCompactJwt(result?.data?.token)) {
        candidates.push({ token: result.data.token, source: "authClient.token()" });
      }
    } else {
      diagnostics.push("Brak metody authClient.token()");
    }
  } catch (error) {
    diagnostics.push("token(): " + (error?.message || "błąd wywołania"));
  }

  try {
    const result = await authClient.getSession();
    if (result?.error) diagnostics.push("getSession(): " + (result.error.message || "błąd odczytu sesji"));
    const session = result?.data?.session;
    if (isCompactJwt(session?.token)) {
      candidates.push({ token: session.token, source: "getSession().data.session.token" });
    }
    if (isCompactJwt(session?.access_token)) {
      candidates.push({ token: session.access_token, source: "getSession().data.session.access_token" });
    }
    if (isCompactJwt(session?.accessToken)) {
      candidates.push({ token: session.accessToken, source: "getSession().data.session.accessToken" });
    }
  } catch (error) {
    diagnostics.push("getSession(): " + (error?.message || "błąd wywołania"));
  }

  if (candidates.length === 0) {
    const detail = diagnostics.length ? " Szczegóły: " + diagnostics.join("; ") : "";
    throw new Error("Sesja może być aktywna, ale SDK nie udostępnił JWT w żadnym obsługiwanym polu." + detail);
  }

  let lastVerificationError;
  for (const candidate of candidates) {
    try {
      return await verifyJwt(candidate.token, candidate.source);
    } catch (error) {
      lastVerificationError = error;
    }
  }

  throw new Error(
    "JWT został pobrany, ale nie przeszedł weryfikacji podpisu lub claims: " +
    (lastVerificationError?.message || "nieznany błąd")
  );
}
