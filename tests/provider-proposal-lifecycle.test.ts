import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { PostgresProviderCatalogService, type SubmitProviderProposalInput } from "../packages/simulation-engine/src/postgres-provider-catalog-service.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const proposalId = "22222222-2222-4222-8222-222222222222";

function proposal(overrides: Partial<SubmitProviderProposalInput> = {}): SubmitProviderProposalInput {
  return {
    accountId,
    idempotencyKey: "provider-proposal-001",
    providerName: "Synthetic Partner",
    providerCategory: "retail",
    officialWebsite: "https://synthetic-partner.example",
    programName: "Synthetic Rewards",
    countryMarkets: [{
      countryCode: "PL", locale: "pl-PL", currency: "PLN",
      rewardType: "percentage", rewardValue: "10", rewardDescription: "10% reward",
    }],
    companyDescription: "Synthetic company for isolated acceptance tests.",
    referralMechanics: "Share a referral link.",
    eligibilityAndConditions: "New customers only.",
    termsUrl: "https://synthetic-partner.example/terms",
    evidenceUrls: ["https://synthetic-partner.example/help/referrals"],
    submitterNote: "Please review this synthetic provider.",
    ...overrides,
  };
}

function poolWithQuery(query: ReturnType<typeof vi.fn>) {
  const client = { query, release: vi.fn() };
  return { connect: vi.fn().mockResolvedValue(client), client };
}

describe("provider proposal lifecycle", () => {
  it("submits a pending proposal with parameterized values and an audit event", async () => {
    const query = vi.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes("SELECT proposal_id, request_fingerprint")) return { rows: [] };
      if (sql.includes("SELECT count(*)")) return { rows: [{ count: 0 }] };
      if (sql.includes("SELECT 1 FROM referral_providers")) return { rows: [] };
      if (sql.includes("INSERT INTO provider_proposals")) return { rows: [{ proposal_id: proposalId }] };
      return { rows: [] };
    });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    const result = await service.submitProposal(proposal());

    expect(result).toBe(proposalId);
    expect(query).toHaveBeenCalledWith("BEGIN");
    expect(query).toHaveBeenCalledWith("COMMIT");
    const insert = query.mock.calls.find(([sql]) => sql.includes("INSERT INTO provider_proposals"));
    expect(insert).toBeTruthy();
    expect(insert![0]).toContain("VALUES ($1::uuid, $2, $3");
    expect(insert![1]).toContain("Synthetic Partner");
    expect(insert![1]).toContain("https://synthetic-partner.example/");
    expect(query.mock.calls.some(([sql]) => sql.includes("INSERT INTO provider_proposal_audit_log"))).toBe(true);
    expect(pool.client.release).toHaveBeenCalledOnce();
  });

  it.each([
    "http://synthetic-partner.example",
    "https://127.0.0.1/admin",
    "https://localhost",
    "https://user:pass@synthetic-partner.example",
    "file:///etc/passwd",
  ])("rejects unsafe official website %s before opening a transaction", async website => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    await expect(service.submitProposal(proposal({ officialWebsite: website }))).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
    expect(pool.client.release).toHaveBeenCalledOnce();
  });

  it("rejects duplicate market variants before opening a transaction", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    const market = proposal().countryMarkets[0]!;
    await expect(service.submitProposal(proposal({ countryMarkets: [market, { ...market }] })))
      .rejects.toThrow(/Duplicate country and locale/);
    expect(query).not.toHaveBeenCalled();
  });

  it("returns the original proposal for an identical idempotent retry", async () => {
    const input = proposal();
    const { idempotencyKey: _key, ...fingerprintPayload } = input;
    const fingerprint = createHash("sha256").update(JSON.stringify(fingerprintPayload)).digest();
    const query = vi.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes("SELECT proposal_id, request_fingerprint")) return {
        rows: [{ proposal_id: proposalId, request_fingerprint: fingerprint }],
      };
      return { rows: [] };
    });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    await expect(service.submitProposal(input)).resolves.toBe(proposalId);
    expect(query).toHaveBeenCalledWith("COMMIT");
    expect(query.mock.calls.some(([sql]) => sql.includes("INSERT INTO provider_proposals"))).toBe(false);
  });

  it("rolls back when the same idempotency key is reused with changed content", async () => {
    const query = vi.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes("SELECT proposal_id, request_fingerprint")) return {
        rows: [{ proposal_id: proposalId, request_fingerprint: Buffer.from("different-request") }],
      };
      return { rows: [] };
    });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    await expect(service.submitProposal(proposal())).rejects.toThrow(/Idempotency key/);
    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(query.mock.calls.some(([sql]) => sql.includes("INSERT INTO provider_proposals"))).toBe(false);
  });

  it.each(["needs_changes", "reject"] as const)("records administrator decision %s and audit history", async decision => {
    const query = vi.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes("SELECT submitter_account_id")) return {
        rows: [{
          submitter_account_id: accountId, proposed_provider_name: "Synthetic Partner",
          provider_category: "retail", official_website: "https://synthetic-partner.example/",
          proposed_program_name: "Synthetic Rewards", country_codes: ["PL"],
          reward_details: [], eligibility_and_conditions: "New customers only.",
          terms_url: null, status: "pending_review",
        }],
      };
      return { rows: [] };
    });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    await expect(service.decideProposal({
      actorAccountId: "33333333-3333-4333-8333-333333333333",
      proposalId, decision, note: "Synthetic moderation decision",
    })).resolves.toMatchObject({ proposalId });
    expect(query).toHaveBeenCalledWith("COMMIT");
    expect(query.mock.calls.some(([sql]) => sql.includes("INSERT INTO provider_proposal_audit_log"))).toBe(true);
    expect(query.mock.calls.some(([sql, values]) =>
      sql.includes("UPDATE provider_proposals") && values?.includes("Synthetic moderation decision"),
    )).toBe(true);
  });


  it("approves a proposal into provider, program and market catalog records exactly once", async () => {
    const providerId = "44444444-4444-4444-8444-444444444444";
    const programId = "55555555-5555-4555-8555-555555555555";
    const query = vi.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes("SELECT submitter_account_id")) return { rows: [{
        submitter_account_id: accountId, proposed_provider_name: "Synthetic Partner",
        provider_category: "retail", official_website: "https://synthetic-partner.example/",
        proposed_program_name: "Synthetic Rewards", country_codes: ["PL"],
        reward_details: [{
          countryCode: "PL", locale: "pl-PL", currency: "PLN",
          rewardType: "percentage", rewardValue: "10", rewardDescription: "10% reward",
        }],
        eligibility_and_conditions: "New customers only.", terms_url: null, status: "pending_review",
      }] };
      if (sql.includes("INSERT INTO referral_providers")) return { rows: [{ provider_id: providerId }] };
      if (sql.includes("SELECT program_id FROM referral_programs")) return { rows: [] };
      if (sql.includes("INSERT INTO referral_programs")) return { rows: [{ program_id: programId }] };
      return { rows: [] };
    });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    await expect(service.decideProposal({
      actorAccountId: "33333333-3333-4333-8333-333333333333",
      proposalId, decision: "approve", note: "Verified synthetic provider.",
    })).resolves.toEqual({ proposalId, providerId });

    expect(query.mock.calls.filter(([sql]) => sql.includes("INSERT INTO referral_providers"))).toHaveLength(1);
    expect(query.mock.calls.filter(([sql]) => sql.includes("INSERT INTO referral_programs"))).toHaveLength(1);
    expect(query.mock.calls.filter(([sql]) => sql.includes("INSERT INTO program_market_variants"))).toHaveLength(1);
    expect(query.mock.calls.some(([sql]) => sql.includes("UPDATE provider_proposals"))).toBe(true);
    expect(query.mock.calls.some(([sql]) => sql.includes("INSERT INTO provider_proposal_audit_log"))).toBe(true);
    expect(query).toHaveBeenCalledWith("COMMIT");
  });

  it("refuses to decide a proposal outside the review queue and rolls back", async () => {
    const query = vi.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes("SELECT submitter_account_id")) return { rows: [{
        submitter_account_id: accountId, proposed_provider_name: "Already reviewed", status: "approved",
      }] };
      return { rows: [] };
    });
    const pool = poolWithQuery(query);
    const service = new PostgresProviderCatalogService(pool as never);
    await expect(service.decideProposal({
      actorAccountId: accountId, proposalId, decision: "reject", note: "Too late",
    })).rejects.toThrow(/not available for review/);
    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(query.mock.calls.some(([sql]) => sql.includes("UPDATE provider_proposals"))).toBe(false);
  });
});
