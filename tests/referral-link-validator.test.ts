import { describe, expect, it } from "vitest";
import { validateProviderReferralLink } from "../packages/simulation-engine/src/referral-link-validator.js";

const rule = {
  allowedHosts: ["refer.example.com"],
  allowedPathPrefixes: ["/invite"],
  requiredQueryKeys: ["code"],
};

describe("validateProviderReferralLink", () => {
  it("requires review when no provider rule is active", () => {
    expect(validateProviderReferralLink({ referralUrl: "https://refer.example.com/invite?code=abc" }))
      .toMatchObject({ status: "review_required", reasonCode: "no_active_rule" });
  });

  it("verifies an exact host, allowed path and required referral query key", () => {
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite?code=abc",
      rule,
    })).toMatchObject({
      status: "verified",
      reasonCode: "verified_url",
      safeDetails: { hostAllowed: true, pathAllowed: true, queryKeysPresent: true, referralSignalPresent: true },
    });
  });

  it("rejects lookalike or unrelated hosts", () => {
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com.attacker.test/invite?code=abc",
      rule,
    })).toMatchObject({ status: "rejected", reasonCode: "host_not_allowed" });
  });

  it("uses path boundaries rather than unsafe prefix contains matching", () => {
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invited?code=abc",
      rule,
    })).toMatchObject({ status: "rejected", reasonCode: "path_not_allowed" });
  });

  it("requires manual review when the referral marker is missing", () => {
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite",
      rule,
    })).toMatchObject({ status: "review_required", reasonCode: "referral_signal_missing" });
  });

  it("rejects non-HTTPS URLs and embedded credentials", () => {
    expect(validateProviderReferralLink({ referralUrl: "http://refer.example.com/invite?code=abc", rule }))
      .toMatchObject({ status: "rejected", reasonCode: "unsupported_scheme" });
    expect(validateProviderReferralLink({ referralUrl: "https://user:pass@refer.example.com/invite?code=abc", rule }))
      .toMatchObject({ status: "rejected", reasonCode: "credentials_not_allowed" });
  });

  it("allows code-only referrals only when the admin rule explicitly enables them", () => {
    expect(validateProviderReferralLink({ referralCode: "ABC123", rule: { ...rule, allowCodeOnly: true } }))
      .toMatchObject({ status: "verified", reasonCode: "verified_code_only" });
    expect(validateProviderReferralLink({ referralCode: "ABC123", rule }))
      .toMatchObject({ status: "review_required", reasonCode: "code_only_not_approved" });
  });

  it("requires all configured query and path referral signals", () => {
    const combinedRule = {
      ...rule,
      requiredPathPrefixes: ["/invite/referral"],
    };
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite/referral",
      rule: combinedRule,
    })).toMatchObject({ status: "review_required", reasonCode: "referral_signal_missing" });
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite/referral?code=abc",
      rule: combinedRule,
    })).toMatchObject({ status: "verified", reasonCode: "verified_url" });
  });

  it("rejects duplicate required query parameters as ambiguous", () => {
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite?code=one&code=two",
      rule,
    })).toMatchObject({ status: "review_required", reasonCode: "referral_signal_missing" });
  });

  it("allows host-only URLs only when the administrator explicitly enables that mode", () => {
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite",
      rule: { ...rule, requiredQueryKeys: [], allowHostOnly: true },
    })).toMatchObject({ status: "verified", reasonCode: "verified_url" });
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite",
      rule: { ...rule, requiredQueryKeys: [] },
    })).toMatchObject({ status: "review_required", reasonCode: "referral_signal_missing" });
  });

  it("rejects ambiguous backslashes and encoded path separators", () => {
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com\\invite?code=abc",
      rule,
    })).toMatchObject({ status: "rejected", reasonCode: "invalid_url" });
    expect(validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite%2fadmin?code=abc",
      rule: { ...rule, allowedPathPrefixes: ["/invite"] },
    })).toMatchObject({ status: "rejected", reasonCode: "ambiguous_path_encoding" });
  });

  it("never exposes submitted URL or referral code in validation details", () => {
    const result = validateProviderReferralLink({
      referralUrl: "https://refer.example.com/invite?code=secret-token",
      referralCode: "secret-token",
      rule,
    });
    expect(JSON.stringify(result)).not.toContain("secret-token");
  });
});
