const KEY_REF = "cloudflare-worker-aes-gcm:v1";
const encoder = new TextEncoder();

export interface EncryptedReferralPayload {
  referralUrlCiphertext?: string;
  referralCodeCiphertext?: string;
  encryptionKeyRef: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Encrypt referral secrets with a non-exportable Cloudflare Workers CryptoKey.
 * Payload format is 12-byte random IV followed by AES-GCM ciphertext+tag.
 * Field-specific AAD prevents swapping URL and code ciphertexts.
 */
export async function encryptReferralSecrets(
  key: CryptoKey,
  input: { referralUrl?: string; referralCode?: string },
): Promise<EncryptedReferralPayload> {
  if (key.type !== "secret" || key.algorithm.name !== "AES-GCM" || !key.usages.includes("encrypt")) {
    throw new Error("A Worker AES-GCM encryption key is required");
  }
  const output: EncryptedReferralPayload = { encryptionKeyRef: KEY_REF };
  for (const field of ["referralUrl", "referralCode"] as const) {
    const plaintext = input[field];
    if (plaintext === undefined) continue;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aad = encoder.encode("referral-exchange:" + KEY_REF + ":" + field);
    const encrypted = new Uint8Array(await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
      key,
      encoder.encode(plaintext),
    ));
    const packed = new Uint8Array(iv.length + encrypted.length);
    packed.set(iv);
    packed.set(encrypted, iv.length);
    output[field === "referralUrl" ? "referralUrlCiphertext" : "referralCodeCiphertext"] = toBase64(packed);
  }
  return output;
}
