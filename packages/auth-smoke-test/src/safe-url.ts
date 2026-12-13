/**
 * Only allow navigable external links with an explicit HTTP(S) scheme.
 * Treat persisted/decrypted referral URLs as untrusted display data.
 */
export function safeExternalHref(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim() || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}
