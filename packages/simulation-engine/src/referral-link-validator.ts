export type ReferralLinkValidationStatus = "verified" | "review_required" | "rejected";

export interface ProviderReferralLinkRule {
  allowedHosts: readonly string[];
  allowedPathPrefixes: readonly string[];
  requiredQueryKeys: readonly string[];
  requiredPathPrefixes?: readonly string[];
  allowHostOnly?: boolean;
  allowCodeOnly?: boolean;
}

export interface ReferralLinkValidationInput {
  referralUrl?: string | null;
  referralCode?: string | null;
  rule?: ProviderReferralLinkRule | null;
}

export interface ReferralLinkValidationResult {
  status: ReferralLinkValidationStatus;
  reasonCode: string;
  safeDetails: {
    hasUrl: boolean;
    hasCode: boolean;
    hostAllowed: boolean;
    pathAllowed: boolean;
    queryKeysPresent: boolean;
    referralSignalPresent: boolean;
  };
}

function pathMatches(pathname: string, prefix: string): boolean {
  const normalized = prefix.startsWith("/") ? prefix : `/${prefix}`;
  if (normalized === "/") return true;
  const withoutTrailingSlash = normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  return pathname === withoutTrailingSlash || pathname.startsWith(`${withoutTrailingSlash}/`);
}

function result(
  status: ReferralLinkValidationStatus,
  reasonCode: string,
  safeDetails: ReferralLinkValidationResult["safeDetails"],
): ReferralLinkValidationResult {
  return { status, reasonCode, safeDetails };
}

/**
 * Validates only against administrator-approved static allowlists.
 * It deliberately performs no network requests and never follows user-supplied redirects,
 * so URL validation cannot be used as an SSRF primitive.
 */
export function validateProviderReferralLink(
  input: ReferralLinkValidationInput,
): ReferralLinkValidationResult {
  const rawUrl = input.referralUrl?.trim() || "";
  const hasCode = Boolean(input.referralCode?.trim());
  const base = {
    hasUrl: Boolean(rawUrl),
    hasCode,
    hostAllowed: false,
    pathAllowed: false,
    queryKeysPresent: false,
    referralSignalPresent: false,
  } satisfies ReferralLinkValidationResult["safeDetails"];

  if (!input.rule) {
    return result("review_required", "no_active_rule", base);
  }

  if (!rawUrl) {
    if (!hasCode) return result("rejected", "missing_referral_material", base);
    if (input.rule.allowCodeOnly) {
      return result("verified", "verified_code_only", { ...base, referralSignalPresent: true });
    }
    return result("review_required", "code_only_not_approved", base);
  }

  if (rawUrl.length > 2048 || /[\u0000-\u001f\u007f]/.test(rawUrl)) {
    return result("rejected", "invalid_url", base);
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return result("rejected", "invalid_url", base);
  }

  if (url.protocol !== "https:") return result("rejected", "unsupported_scheme", base);
  if (url.username || url.password) return result("rejected", "credentials_not_allowed", base);
  if (url.port && url.port !== "443") return result("rejected", "port_not_allowed", base);

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const allowedHosts = input.rule.allowedHosts.map(host => host.toLowerCase().replace(/\.$/, ""));
  const hostAllowed = allowedHosts.includes(hostname);
  if (!hostAllowed) return result("rejected", "host_not_allowed", { ...base, hostAllowed: false });

  const allowedPathPrefixes = input.rule.allowedPathPrefixes.length
    ? input.rule.allowedPathPrefixes
    : ["/"];
  const pathAllowed = allowedPathPrefixes.some(prefix => pathMatches(url.pathname, prefix));
  if (!pathAllowed) return result("rejected", "path_not_allowed", { ...base, hostAllowed, pathAllowed: false });

  const requiredKeys = input.rule.requiredQueryKeys;
  const queryKeysPresent = requiredKeys.every(key => {
    const value = url.searchParams.get(key);
    return value !== null && value.trim().length > 0;
  });
  const requiredPaths = input.rule.requiredPathPrefixes ?? [];
  const requiredPathPresent = requiredPaths.some(prefix => pathMatches(url.pathname, prefix));
  const hasConfiguredSignal = requiredKeys.length > 0 || requiredPaths.length > 0 || Boolean(input.rule.allowHostOnly);
  const referralSignalPresent = (requiredKeys.length > 0 && queryKeysPresent) ||
    (requiredPaths.length > 0 && requiredPathPresent) ||
    Boolean(input.rule.allowHostOnly);

  const details = { ...base, hostAllowed, pathAllowed, queryKeysPresent, referralSignalPresent };
  if (!hasConfiguredSignal || !referralSignalPresent) {
    return result("review_required", "referral_signal_missing", details);
  }
  return result("verified", "verified_url", details);
}
