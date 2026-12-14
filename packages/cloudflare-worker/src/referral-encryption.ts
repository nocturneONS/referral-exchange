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


/**
 * Decrypts only the two known referral fields. The key reference and field-bound AAD
 * are checked before returning plaintext to the authenticated exchange requester.
 */
export async function decryptReferralSecrets(
  key: CryptoKey,
  input: {
    referralUrlCiphertext?: Uint8Array;
    referralCodeCiphertext?: Uint8Array;
    encryptionKeyRef: string;
  },
): Promise<{ referralUrl?: string; referralCode?: string }> {
  if (key.type !== "secret" || key.algorithm.name !== "AES-GCM" || !key.usages.includes("decrypt")) {
    throw new Error("A Worker AES-GCM decryption key is required");
  }
  if (input.encryptionKeyRef !== KEY_REF) throw new Error("Unsupported referral encryption key reference");
  const output: { referralUrl?: string; referralCode?: string } = {};
  for (const [field, packed] of [
    ["referralUrl", input.referralUrlCiphertext],
    ["referralCode", input.referralCodeCiphertext],
  ] as const) {
    if (!packed) continue;
    if (packed.byteLength < 12 + 16) throw new Error("Encrypted referral payload is malformed");
    const iv = packed.slice(0, 12);
    const ciphertext = packed.slice(12);
    const aad = encoder.encode("referral-exchange:" + KEY_REF + ":" + field);
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
      key,
      ciphertext,
    );
    output[field] = new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  }
  if (!output.referralUrl && !output.referralCode) throw new Error("No referral secret is available");
  return output;
}
