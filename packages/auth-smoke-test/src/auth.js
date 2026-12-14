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
      algorithms: ["EdDSA"],
      requiredClaims: ["sub", "iss", "iat", "exp"],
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


// Keep the browser smoke panel pointed at the isolated sandbox by default.
// A build-time override supports local and future environment-specific testing.
const MARKETPLACE_API_URL = (import.meta.env.VITE_MARKETPLACE_API_URL || "https://referral-exchange-sandbox-api.psz3ola4.workers.dev").replace(/\/+$/, "");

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
      return {
        status: response.status,
        ok: false,
        body,
        error: body?.error || `Worker odrzucił żądanie szyfrowania (HTTP ${response.status}).`,
      };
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


export async function callMarketplaceCreateEncryptedTestOffer({ referralUrl, referralCode }) {
  let token;
  try {
    token = await neonAuth.getJWTToken();
    if (!token || typeof token !== "string") throw new Error("Neon SDK nie zwrócił prawidłowego JWT.");
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    const encryptedResponse = await fetch(`${MARKETPLACE_API_URL}/v1/me/encrypt-referral`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...(referralUrl ? { referralUrl } : {}),
        ...(referralCode ? { referralCode } : {}),
      }),
      cache: "no-store",
    });
    let encryptedBody;
    try { encryptedBody = await encryptedResponse.json(); } catch { encryptedBody = null; }
    if (!encryptedResponse.ok) {
      return { encryptionStatus: encryptedResponse.status, createStatus: null, ok: false };
    }
    const encrypted = encryptedBody?.data ?? {};
    if ((!encrypted.referralUrlCiphertext && !encrypted.referralCodeCiphertext) ||
        typeof encrypted.encryptionKeyRef !== "string") {
      throw new Error("Worker nie zwrócił kompletnego pakietu zaszyfrowanych danych.");
    }
    const createResponse = await fetch(`${MARKETPLACE_API_URL}/v1/offers`, {
      method: "POST",
      headers: { ...headers, "Idempotency-Key": `e2e-offer-${crypto.randomUUID()}` },
      body: JSON.stringify({
        programId: "5f17dcd1-f896-4b4d-a9df-c34a46290d0f",
        title: "E2E encrypted referral storage test",
        description: "Synthetic test offer created by the authenticated E2E smoke panel.",
        rewardSummary: "Test-only; no real reward.",
        ...(encrypted.referralUrlCiphertext ? { referralUrlCiphertext: encrypted.referralUrlCiphertext } : {}),
        ...(encrypted.referralCodeCiphertext ? { referralCodeCiphertext: encrypted.referralCodeCiphertext } : {}),
        encryptionKeyRef: encrypted.encryptionKeyRef,
      }),
      cache: "no-store",
    });
    let createBody;
    try { createBody = await createResponse.json(); } catch { createBody = null; }
    return {
      encryptionStatus: encryptedResponse.status,
      createStatus: createResponse.status,
      ok: createResponse.ok,
      offerId: typeof createBody?.data?.offerId === "string" ? createBody.data.offerId : null,
    };
  } catch (error) {
    throw new Error(error?.message || "Nie udało się utworzyć testowej oferty.");
  } finally {
    token = null;
  }
}

// Marketplace E2E helpers. JWTs remain in-memory and are never returned to the UI.
async function marketplaceRequest(path, { method = "GET", body, authenticated = true, optionalAuth = false } = {}) {
  let token;
  try {
    const headers = { Accept: "application/json" };
    let shouldAuthenticate = authenticated;
    if (optionalAuth) {
      const session = await authClient.getSession();
      if (session.error) throw new Error(session.error.message || "Nie udało się odczytać sesji.");
      shouldAuthenticate = Boolean(session.data?.user);
    }
    if (shouldAuthenticate) {
      token = await neonAuth.getJWTToken();
      if (!token || typeof token !== "string") throw new Error("Neon SDK nie zwrócił prawidłowego JWT.");
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && method !== "OPTIONS") headers["Idempotency-Key"] = `e2e-${crypto.randomUUID()}`;
    const response = await fetch(`${MARKETPLACE_API_URL}${path}`, {
      method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), cache: "no-store",
    });
    let payload;
    try { payload = await response.json(); } catch { payload = { error: "Nieprawidłowa odpowiedź JSON" }; }
    return { status: response.status, ok: response.ok, body: payload };
  } catch (error) {
    throw new Error(error?.message || "Nie udało się wykonać operacji marketplace.");
  } finally {
    token = null;
  }
}

export async function callMarketplaceListOffers() {
  return marketplaceRequest("/v1/offers?limit=20&offset=0", { authenticated: false, optionalAuth: true });
}
export async function callMarketplacePublishOffer(offerId) {
  return marketplaceRequest(`/v1/offers/${encodeURIComponent(offerId)}/publish`, { method: "POST", body: {} });
}
export async function callMarketplaceRequestExchange(offerId) {
  return marketplaceRequest(`/v1/offers/${encodeURIComponent(offerId)}/exchanges`, { method: "POST", body: {} });
}
export async function callMarketplaceAcceptExchange(exchangeId) {
  return marketplaceRequest(`/v1/exchanges/${encodeURIComponent(exchangeId)}/accept`, { method: "POST", body: {} });
}
export async function callMarketplaceGetReferral(exchangeId) {
  return marketplaceRequest(`/v1/me/exchanges/${encodeURIComponent(exchangeId)}/referral`);
}


export async function marketplaceSignIn(email, password) {
  const result = await authClient.signIn.email({ email: email.trim(), password });
  if (result.error) throw new Error(result.error.message || "Logowanie nie powiodło się.");
  return result.data;
}

export async function marketplaceSignUp({ email, password, name }) {
  const result = await authClient.signUp.email({ email: email.trim(), password, name: name.trim() });
  if (result.error) throw new Error(result.error.message || "Rejestracja nie powiodła się.");
  return result.data;
}

export async function marketplaceSignOut() {
  const result = await authClient.signOut();
  if (result.error) throw new Error(result.error.message || "Wylogowanie nie powiodło się.");
}

export async function marketplaceGetSession() {
  const result = await authClient.getSession();
  if (result.error) throw new Error(result.error.message || "Nie udało się odczytać sesji.");
  return result.data?.user ?? null;
}

export async function marketplaceListExchanges() {
  return marketplaceRequest("/v1/me/exchanges?limit=50&offset=0");
}

export async function marketplaceCreateOffer({ programId, marketVariantId, title, description, rewardSummary, referralUrl, referralCode }) {
  const encryptedResponse = await marketplaceRequest("/v1/me/encrypt-referral", {
    method: "POST", body: { ...(referralUrl ? { referralUrl } : {}), ...(referralCode ? { referralCode } : {}) },
  });
  if (!encryptedResponse.ok) return encryptedResponse;
  const encrypted = encryptedResponse.body?.data ?? {};
  return marketplaceRequest("/v1/offers", {
    method: "POST",
    body: {
      programId, marketVariantId, title, description, rewardSummary,
      ...(encrypted.referralUrlCiphertext ? { referralUrlCiphertext: encrypted.referralUrlCiphertext } : {}),
      ...(encrypted.referralCodeCiphertext ? { referralCodeCiphertext: encrypted.referralCodeCiphertext } : {}),
      encryptionKeyRef: encrypted.encryptionKeyRef,
    },
  });
}

export async function marketplaceUpdateOffer(offerId, body) {
  return marketplaceRequest(`/v1/offers/${encodeURIComponent(offerId)}`, { method: "PATCH", body });
}
export async function marketplaceOfferAction(offerId, action) {
  return marketplaceRequest(`/v1/offers/${encodeURIComponent(offerId)}/${action}`, { method: "POST", body: {} });
}
export async function marketplaceExchangeAction(exchangeId, action) {
  return marketplaceRequest(`/v1/exchanges/${encodeURIComponent(exchangeId)}/${action}`, { method: "POST", body: {} });
}

export async function marketplaceVerifyEmail(email, otp) {
  const result = await authClient.emailOtp.verifyEmail({ email: email.trim(), otp: otp.trim() });
  if (result.error) throw new Error(result.error.message || "Kod OTP jest nieprawidłowy lub wygasł.");
  return result.data;
}

export async function marketplaceListMyOffers() {
  return marketplaceRequest("/v1/me/offers?limit=50&offset=0");
}


export async function marketplaceAdminOverview() {
  return marketplaceRequest("/v1/admin/abuse/overview");
}
export async function marketplaceAdminAccounts({ riskLevel = "", reviewStatus = "" } = {}) {
  const params = new URLSearchParams();
  if (riskLevel) params.set("riskLevel", riskLevel);
  if (reviewStatus) params.set("reviewStatus", reviewStatus);
  return marketplaceRequest(`/v1/admin/abuse/accounts${params.size ? "?" + params.toString() : ""}`);
}
export async function marketplaceAdminAudit() {
  return marketplaceRequest("/v1/admin/abuse/audit");
}
export async function marketplaceAdminRiskHistory(accountId) {
  return marketplaceRequest(`/v1/admin/abuse/accounts/${encodeURIComponent(accountId)}/history`);
}
export async function marketplaceAdminUpdateConfig(config) {
  return marketplaceRequest("/v1/admin/abuse/config", { method: "PATCH", body: config });
}
export async function marketplaceAdminReviewAccount(accountId, reviewStatus, note = null) {
  return marketplaceRequest(`/v1/admin/abuse/accounts/${encodeURIComponent(accountId)}/review`, {
    method: "PATCH", body: { reviewStatus, note },
  });
}


export async function marketplaceListProviders() {
  return marketplaceRequest("/v1/providers", { authenticated: false });
}
export async function marketplaceSubmitProviderProposal(body) {
  return marketplaceRequest("/v1/me/provider-proposals", { method: "POST", body });
}
export async function marketplaceListMyProviderProposals() {
  return marketplaceRequest("/v1/me/provider-proposals");
}
export async function marketplaceAdminProviderProposals() {
  return marketplaceRequest("/v1/admin/provider-proposals");
}
export async function marketplaceAdminDecideProviderProposal(proposalId, decision, note = "", mergeProviderId) {
  return marketplaceRequest(`/v1/admin/provider-proposals/${encodeURIComponent(proposalId)}/decision`, {
    method: "POST", body: { decision, note, ...(mergeProviderId ? { mergeProviderId } : {}) },
  });
}
export async function marketplaceAdminListLinkRules() {
  return marketplaceRequest("/v1/admin/directory/link-rules");
}
export async function marketplaceAdminCreateLinkRule(body) {
  return marketplaceRequest("/v1/admin/directory/link-rules", { method: "POST", body });
}

// Public referral directory — separate from exchange offers and their lifecycle.
export async function directoryListReferrals({ q = "", country = "", provider = "", category = "" } = {}) {
  const params = new URLSearchParams({ limit: "50", offset: "0" });
  if (q) params.set("q", q);
  if (country) params.set("country", country);
  if (provider) params.set("provider", provider);
  if (category) params.set("category", category);
  return marketplaceRequest(`/v1/directory/referrals?${params.toString()}`, { authenticated: false, optionalAuth: true });
}
export async function directoryCreateReferral(body) {
  return marketplaceRequest("/v1/directory/referrals", { method: "POST", body });
}
export async function directoryMyReferrals() {
  return marketplaceRequest("/v1/directory/me/referrals");
}
export async function directoryUpdateReferral(referralId, status) {
  return marketplaceRequest(`/v1/directory/me/referrals/${encodeURIComponent(referralId)}`, { method: "PATCH", body: { status } });
}
export async function directoryCreateListing(referralEntryId, { matchingMode = "open_to_proposals", wantedProviderIds = [] } = {}) {
  return marketplaceRequest(`/v1/directory/me/referrals/${encodeURIComponent(referralEntryId)}/listing`, {
    method: "POST", body: { matchingMode, wantedProviderIds },
  });
}
export async function directoryUpdateListing(referralEntryId, status) {
  return marketplaceRequest(`/v1/directory/me/referrals/${encodeURIComponent(referralEntryId)}/listing`, {
    method: "PATCH", body: { status },
  });
}
export async function directoryReportReferral(body) {
  return marketplaceRequest("/v1/directory/reports", { method: "POST", body });
}
export async function directoryAdminQueue() {
  return marketplaceRequest("/v1/admin/directory/referrals");
}
export async function directoryAdminDecision(referralId, decision, note = "") {
  return marketplaceRequest(`/v1/admin/directory/referrals/${encodeURIComponent(referralId)}/decision`, { method: "POST", body: { decision, note } });
}

export async function directoryGetReferral(referralId) {
  return marketplaceRequest(`/v1/directory/referrals/${encodeURIComponent(referralId)}`, { authenticated: false, optionalAuth: true });
}

export async function directoryAdminReports() {
  return marketplaceRequest("/v1/admin/directory/reports");
}
export async function directoryAdminResolveReport(reportId, status) {
  return marketplaceRequest(`/v1/admin/directory/reports/${encodeURIComponent(reportId)}`, { method: "PATCH", body: { status } });
}
