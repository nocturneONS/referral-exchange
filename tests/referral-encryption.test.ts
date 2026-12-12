import { describe, expect, it } from "vitest";
import { decryptReferralSecrets, encryptReferralSecrets } from "../packages/cloudflare-worker/src/referral-encryption.js";

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

describe("Cloudflare referral envelope encryption", () => {
  it("encrypts URL and code independently with AES-GCM and field-bound AAD", async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const encrypted = await encryptReferralSecrets(key, {
      referralUrl: "https://example.com/ref/secret",
      referralCode: "PRIVATE-CODE",
    });
    expect(encrypted.encryptionKeyRef).toBe("cloudflare-worker-aes-gcm:v1");
    expect(encrypted.referralUrlCiphertext).toBeTruthy();
    expect(encrypted.referralCodeCiphertext).toBeTruthy();

    const decrypt = async (value: string, field: string) => {
      const packed = fromBase64(value);
      const iv = packed.slice(0, 12);
      const ciphertext = packed.slice(12);
      const plaintext = await crypto.subtle.decrypt({
        name: "AES-GCM", iv,
        additionalData: new TextEncoder().encode("referral-exchange:cloudflare-worker-aes-gcm:v1:" + field),
        tagLength: 128,
      }, key, ciphertext);
      return new TextDecoder().decode(plaintext);
    };
    expect(await decrypt(encrypted.referralUrlCiphertext!, "referralUrl")).toBe("https://example.com/ref/secret");
    expect(await decrypt(encrypted.referralCodeCiphertext!, "referralCode")).toBe("PRIVATE-CODE");
    await expect(decrypt(encrypted.referralUrlCiphertext!, "referralCode")).rejects.toThrow();
  });

  it("uses a fresh nonce for every encryption", async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]);
    const a = await encryptReferralSecrets(key, { referralCode: "same" });
    const b = await encryptReferralSecrets(key, { referralCode: "same" });
    expect(a.referralCodeCiphertext).not.toBe(b.referralCodeCiphertext);
  });


  it("decrypts AES-GCM referral values with field-bound AAD", async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const encrypted = await encryptReferralSecrets(key, {
      referralUrl: "https://example.com/ref/private",
      referralCode: "PRIVATE-CODE",
    });
    const decrypted = await decryptReferralSecrets(key, {
      referralUrlCiphertext: Uint8Array.from(atob(encrypted.referralUrlCiphertext!), c => c.charCodeAt(0)),
      referralCodeCiphertext: Uint8Array.from(atob(encrypted.referralCodeCiphertext!), c => c.charCodeAt(0)),
      encryptionKeyRef: encrypted.encryptionKeyRef,
    });
    expect(decrypted).toEqual({
      referralUrl: "https://example.com/ref/private",
      referralCode: "PRIVATE-CODE",
    });
    const swapped = await decryptReferralSecrets(key, {
      referralUrlCiphertext: Uint8Array.from(atob(encrypted.referralCodeCiphertext!), c => c.charCodeAt(0)),
      encryptionKeyRef: encrypted.encryptionKeyRef,
    });
    await expect(swapped).rejects.toThrow();
  });
});
