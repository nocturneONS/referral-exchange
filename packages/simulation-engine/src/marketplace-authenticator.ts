/**
 * Provider-neutral authentication contract for the Marketplace API.
 *
 * Implementations belong in provider adapters (for example Neon Managed Auth).
 * An adapter must verify the credential cryptographically and validate its
 * issuer, audience, expiry and intended token purpose before returning identity.
 * The API must never accept caller-supplied account or subject identifiers.
 */
export interface VerifiedMarketplaceIdentity {
  /** Stable provider/issuer namespace chosen by the trusted server-side adapter. */
  authProvider: string;
  /** Stable subject identifier extracted only from a successfully verified credential. */
  subjectId: string;
  /** Validated public handle from a trusted profile source or server-side fallback. */
  handle: string;
  /** Display name from a trusted profile source or server-side fallback. */
  displayName: string;
}

/**
 * Verifies an HTTP Authorization header and returns a trusted external identity.
 * This interface intentionally contains no provider SDK types or provider config.
 */
export interface MarketplaceAuthenticator {
  verifyAuthorizationHeader(value: string): Promise<VerifiedMarketplaceIdentity>;
}
