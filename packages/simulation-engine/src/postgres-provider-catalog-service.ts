import { createHash } from "node:crypto";
import type { PgPool } from "./postgres-event-store.js";

export interface ProviderMarketInput {
  countryCode: string;
  locale: string;
  currency: string;
  rewardType: string;
  rewardValue: string;
  rewardDescription: string;
}

export interface SubmitProviderProposalInput {
  accountId: string;
  idempotencyKey: string;
  providerName: string;
  providerCategory: string;
  officialWebsite: string;
  programName: string;
  countryMarkets: ProviderMarketInput[];
  companyDescription: string;
  referralMechanics: string;
  eligibilityAndConditions: string;
  termsUrl?: string;
  evidenceUrls: string[];
  submitterNote?: string;
}

const safeWebsite = (value: string): URL => {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error("A valid official HTTPS website is required"); }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
      !host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal") ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    throw new Error("The official website must use a public HTTPS hostname");
  }
  return parsed;
};

const safeOptionalHttps = (value: string | undefined): string | null => {
  if (!value) return null;
  safeWebsite(value);
  return value;
};

const slug = (value: string): string => value.normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "")
  .slice(0, 100) || "referral-program";

export class PostgresProviderCatalogService {
  constructor(private readonly pool: PgPool) {}

  async listCatalog(): Promise<Array<{
    providerId: string; providerKey: string; providerName: string; officialWebsite: string | null;
    programs: Array<{ programId: string; programName: string; variants: Array<{
      variantId: string; countryCode: string; locale: string; currency: string;
      rewardSchema: Record<string, unknown>; eligibilitySummary: string; termsUrl: string | null;
    }> }>;
  }>> {
    const client = await this.pool.connect();
    try {
      const result = await client.query<{
        provider_id: string; provider_key: string; provider_name: string; official_website: string | null;
        program_id: string; program_name: string; variant_id: string; country_code: string;
        locale: string; currency: string; reward_schema: Record<string, unknown>;
        eligibility_summary: string; terms_url: string | null;
      }>(
        `SELECT p.provider_id, p.provider_key, p.display_name AS provider_name, p.official_website,
                rp.program_id, rp.program_name, mv.variant_id, mv.country_code, mv.locale, mv.currency,
                mv.reward_schema, mv.eligibility_summary, mv.terms_url
         FROM referral_providers p
         JOIN referral_programs rp ON rp.provider_id = p.provider_id AND rp.program_status = 'active'
         JOIN program_market_variants mv ON mv.program_id = rp.program_id AND mv.status = 'active'
         WHERE p.status = 'active'
         ORDER BY p.display_name, rp.program_name, mv.country_code, mv.locale`,
      );
      const providers = new Map<string, {
        providerId: string; providerKey: string; providerName: string; officialWebsite: string | null;
        programs: Map<string, { programId: string; programName: string; variants: Array<{
          variantId: string; countryCode: string; locale: string; currency: string;
          rewardSchema: Record<string, unknown>; eligibilitySummary: string; termsUrl: string | null;
        }> }>;
      }>();
      for (const row of result.rows) {
        let provider = providers.get(row.provider_id);
        if (!provider) {
          provider = { providerId: row.provider_id, providerKey: row.provider_key, providerName: row.provider_name,
            officialWebsite: row.official_website, programs: new Map() };
          providers.set(row.provider_id, provider);
        }
        let program = provider.programs.get(row.program_id);
        if (!program) {
          program = { programId: row.program_id, programName: row.program_name, variants: [] };
          provider.programs.set(row.program_id, program);
        }
        program.variants.push({
          variantId: row.variant_id, countryCode: row.country_code, locale: row.locale,
          currency: row.currency, rewardSchema: row.reward_schema ?? {},
          eligibilitySummary: row.eligibility_summary, termsUrl: row.terms_url,
        });
      }
      return [...providers.values()].map(provider => ({
        ...provider, programs: [...provider.programs.values()],
      }));
    } finally { client.release(); }
  }

  async submitProposal(input: SubmitProviderProposalInput): Promise<string> {
    const idempotencyKey = input.idempotencyKey;
    if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length < 8 || idempotencyKey.length > 200) {
      throw new Error("idempotencyKey must be 8–200 characters");
    }
    const { idempotencyKey: _ignoredIdempotencyKey, ...fingerprintPayload } = input;
    const requestFingerprint = createHash("sha256").update(JSON.stringify(fingerprintPayload)).digest();
    const client = await this.pool.connect();
    let inTransaction = false;
    try {
      const website = safeWebsite(input.officialWebsite);
      const termsUrl = safeOptionalHttps(input.termsUrl);
      const host = website.hostname.toLowerCase().replace(/\.$/, "");
      const normalizedMarkets = input.countryMarkets.map(market => ({
        ...market,
        countryCode: market.countryCode.toUpperCase(),
        currency: market.currency.toUpperCase(),
      }));
      if (!normalizedMarkets.length || normalizedMarkets.length > 20) throw new Error("At least one and at most 20 market variants are required");
      if (new Set(normalizedMarkets.map(m => m.countryCode + ":" + m.locale)).size !== normalizedMarkets.length) {
        throw new Error("Duplicate country and locale variants are not allowed");
      }
      for (const market of normalizedMarkets) {
        if (!/^[A-Z]{2}$/.test(market.countryCode) || !/^[A-Z]{3}$/.test(market.currency) ||
            market.locale.length < 2 || market.locale.length > 20 ||
            market.rewardType.length < 2 || market.rewardType.length > 60 ||
            market.rewardValue.length > 160 || market.rewardDescription.length > 1000) {
          throw new Error("A market variant contains invalid country, locale, currency or reward details");
        }
      }
      if (!input.evidenceUrls || input.evidenceUrls.length > 10) throw new Error("At most 10 evidence URLs are allowed");
      const evidence = input.evidenceUrls.map(url => safeWebsite(url).toString());
      await client.query("BEGIN"); inTransaction = true;
      // Serialize quota and idempotency checks for this account. This closes the
      // race where concurrent requests could both observe one remaining slot.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [input.accountId]);
      const previous = await client.query<{ proposal_id: string; request_fingerprint: Buffer | null }>(
        `SELECT proposal_id, request_fingerprint FROM provider_proposals
         WHERE submitter_account_id = $1::uuid AND idempotency_key = $2
         FOR UPDATE`,
        [input.accountId, idempotencyKey],
      );
      if (previous.rows[0]) {
        const previousFingerprint = previous.rows[0].request_fingerprint;
        if (!previousFingerprint || !Buffer.from(previousFingerprint).equals(requestFingerprint)) {
          throw new Error("Idempotency key was already used with different request content");
        }
        await client.query("COMMIT"); inTransaction = false;
        return previous.rows[0].proposal_id;
      }
      const count = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM provider_proposals
         WHERE submitter_account_id = $1::uuid AND created_at > clock_timestamp() - interval '30 days'`,
        [input.accountId],
      );
      if (Number(count.rows[0]?.count ?? 0) >= 2) throw new Error("Proposal limit reached. You may submit at most 2 provider proposals in 30 days.");
      // Serialize domain checks across accounts as well; otherwise two users
      // could race and submit the same provider domain simultaneously.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('provider-domain:' || $1::text, 0))",
        [host.replace(/^www\\./, "")],
      );
      const duplicate = await client.query(
        `SELECT 1 FROM referral_providers
         WHERE lower(regexp_replace(regexp_replace(split_part(regexp_replace(official_website, '^https?://', ''), '/', 1), '^www\\.', ''), ':[0-9]+$', '')) = $1
         UNION ALL
         SELECT 1 FROM provider_proposals
         WHERE lower(regexp_replace(regexp_replace(split_part(regexp_replace(official_website, '^https?://', ''), '/', 1), '^www\\.', ''), ':[0-9]+$', '')) = $1
           AND status IN ('pending_review', 'needs_changes', 'approved')
         LIMIT 1`,
        [host.replace(/^www\./, "")],
      );
      if (duplicate.rows.length) throw new Error("This provider domain is already listed or has a proposal under review");
      const result = await client.query<{ proposal_id: string }>(
        `INSERT INTO provider_proposals (
          submitter_account_id, idempotency_key, request_fingerprint,
          proposed_provider_name, provider_category, official_website,
          proposed_program_name, country_codes, company_description, referral_mechanics,
          reward_details, eligibility_and_conditions, terms_url, evidence_urls, submitter_note, status
        ) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11::jsonb, $12, $13, $14::jsonb, $15, 'pending_review')
        RETURNING proposal_id`,
        [input.accountId, idempotencyKey, requestFingerprint,
          input.providerName.trim(), input.providerCategory.trim(), website.toString(),
          input.programName.trim(), JSON.stringify(normalizedMarkets.map(m => m.countryCode)),
          input.companyDescription.trim(), input.referralMechanics.trim(), JSON.stringify(normalizedMarkets),
          input.eligibilityAndConditions.trim(), termsUrl, JSON.stringify(evidence), input.submitterNote?.trim() ?? ""],
      );
      const proposalId = result.rows[0]!.proposal_id;
      await client.query(
        `INSERT INTO provider_proposal_audit_log (proposal_id, actor_account_id, action, after_state)
         VALUES ($1::uuid, $2::uuid, 'submitted', $3::jsonb)`,
        [proposalId, input.accountId, JSON.stringify({ status: "pending_review", websiteHost: host, marketCount: normalizedMarkets.length })],
      );
      await client.query("COMMIT"); inTransaction = false;
      return proposalId;
    } catch (error) {
      if (inTransaction) { try { await client.query("ROLLBACK"); } catch { /* preserve original */ } }
      throw error;
    } finally { client.release(); }
  }

  async listMyProposals(accountId: string): Promise<Array<Record<string, unknown>>> {
    const client = await this.pool.connect();
    try {
      const result = await client.query(
        `SELECT proposal_id AS "proposalId", proposed_provider_name AS "providerName",
                proposed_program_name AS "programName", official_website AS "officialWebsite",
                country_codes AS "countryCodes", status, review_note AS "reviewNote",
                created_at AS "createdAt", reviewed_at AS "reviewedAt"
         FROM provider_proposals WHERE submitter_account_id = $1::uuid
         ORDER BY created_at DESC LIMIT 50`,
        [accountId],
      );
      return result.rows;
    } finally { client.release(); }
  }

  async listAdminProposals(): Promise<Array<Record<string, unknown>>> {
    const client = await this.pool.connect();
    try {
      const result = await client.query(
        `SELECT pp.proposal_id AS "proposalId", pp.proposed_provider_name AS "providerName",
                pp.provider_category AS "providerCategory", pp.official_website AS "officialWebsite",
                pp.proposed_program_name AS "programName", pp.country_codes AS "countryCodes",
                pp.company_description AS "companyDescription", pp.referral_mechanics AS "referralMechanics",
                pp.reward_details AS "rewardDetails", pp.eligibility_and_conditions AS "eligibilityAndConditions",
                pp.terms_url AS "termsUrl", pp.evidence_urls AS "evidenceUrls",
                pp.submitter_note AS "submitterNote", pp.status, pp.created_at AS "createdAt",
                a.handle_normalized AS "submitterHandle"
         FROM provider_proposals pp
         JOIN accounts a ON a.account_id = pp.submitter_account_id
         WHERE pp.status IN ('pending_review', 'needs_changes')
         ORDER BY pp.created_at ASC LIMIT 100`,
      );
      return result.rows;
    } finally { client.release(); }
  }

  async decideProposal(input: {
    actorAccountId: string; proposalId: string; decision: "approve" | "needs_changes" | "reject";
    note: string; mergeProviderId?: string;
  }): Promise<{ proposalId: string; providerId?: string }> {
    const client = await this.pool.connect();
    let inTransaction = false;
    try {
      await client.query("BEGIN"); inTransaction = true;
      const selected = await client.query<{
        submitter_account_id: string; proposed_provider_name: string; provider_category: string;
        official_website: string; proposed_program_name: string; country_codes: string[];
        reward_details: ProviderMarketInput[]; eligibility_and_conditions: string;
        terms_url: string | null; status: string;
      }>(
        `SELECT submitter_account_id, proposed_provider_name, provider_category, official_website,
                proposed_program_name, country_codes, reward_details, eligibility_and_conditions,
                terms_url, status
         FROM provider_proposals WHERE proposal_id = $1::uuid FOR UPDATE`,
        [input.proposalId],
      );
      const proposal = selected.rows[0];
      if (!proposal || !["pending_review", "needs_changes"].includes(proposal.status)) throw new Error("Proposal is not available for review");
      let resultingProviderId: string | undefined;
      if (input.decision === "needs_changes") {
        await client.query(
          `UPDATE provider_proposals SET status = 'needs_changes', review_note = $2, reviewed_by = $3::uuid,
             reviewed_at = NULL, updated_at = clock_timestamp() WHERE proposal_id = $1::uuid`,
          [input.proposalId, input.note, input.actorAccountId],
        );
      } else if (input.decision === "reject") {
        await client.query(
          `UPDATE provider_proposals SET status = 'rejected', review_note = $2, reviewed_by = $3::uuid,
             reviewed_at = clock_timestamp(), updated_at = clock_timestamp() WHERE proposal_id = $1::uuid`,
          [input.proposalId, input.note, input.actorAccountId],
        );
      } else {
        const website = safeWebsite(proposal.official_website);
        let providerId = input.mergeProviderId;
        if (providerId) {
          const existing = await client.query<{ provider_id: string }>(
            "SELECT provider_id FROM referral_providers WHERE provider_id = $1::uuid AND status = 'active' FOR UPDATE",
            [providerId],
          );
          if (!existing.rows[0]) throw new Error("The selected provider cannot be merged because it is not active");
        } else {
          const providerKey = slug(website.hostname.replace(/^www\./, ""));
          const inserted = await client.query<{ provider_id: string }>(
            `INSERT INTO referral_providers (provider_key, display_name, official_website, status, approved_at, approved_by)
             VALUES ($1, $2, $3, 'active', clock_timestamp(), $4::uuid)
             RETURNING provider_id`,
            [providerKey, proposal.proposed_provider_name, website.toString(), input.actorAccountId],
          );
          providerId = inserted.rows[0]!.provider_id;
        }
        resultingProviderId = providerId;
        const programKey = slug(proposal.proposed_program_name);
        const existingProgram = await client.query<{ program_id: string }>(
          `SELECT program_id FROM referral_programs
           WHERE provider_id = $1::uuid AND program_key = $2
           FOR UPDATE`,
          [providerId, programKey],
        );
        if (existingProgram.rows[0]) {
          throw new Error("This provider already has a program with the proposed name; review the existing program before approving");
        }
        const program = await client.query<{ program_id: string }>(
          `INSERT INTO referral_programs (provider_id, provider_key, program_key, program_name, program_status)
           SELECT $1::uuid, p.provider_key, $2, $3, 'active'
           FROM referral_providers p WHERE p.provider_id = $1::uuid
           RETURNING program_id`,
          [providerId, programKey, proposal.proposed_program_name],
        );
        const programId = program.rows[0]!.program_id;
        for (const market of proposal.reward_details ?? []) {
          const countryCode = String(market.countryCode).toUpperCase();
          const locale = String(market.locale);
          const currency = String(market.currency).toUpperCase();
          await client.query(
            `INSERT INTO program_market_variants (
              program_id, country_code, locale, currency, reward_schema,
              eligibility_summary, terms_url, status, approved_at, approved_by
            ) VALUES ($1::uuid, $2, $3, $4, $5::jsonb, $6, $7, 'active', clock_timestamp(), $8::uuid)`,
            [programId, countryCode, locale, currency,
              JSON.stringify({ type: market.rewardType, value: market.rewardValue, description: market.rewardDescription }),
              proposal.eligibility_and_conditions ?? "", proposal.terms_url ?? null, input.actorAccountId],
          );
        }
        await client.query(
          `UPDATE provider_proposals SET status = 'approved', review_note = $2, reviewed_by = $3::uuid,
             reviewed_at = clock_timestamp(), resulting_provider_id = $4::uuid,
             updated_at = clock_timestamp() WHERE proposal_id = $1::uuid`,
          [input.proposalId, input.note, input.actorAccountId, providerId],
        );
      }
      const action = input.decision === "approve" ? "approved" : input.decision;
      await client.query(
        `INSERT INTO provider_proposal_audit_log (proposal_id, actor_account_id, action, before_state, after_state, note)
         VALUES ($1::uuid, $2::uuid, $3, $4::jsonb, $5::jsonb, $6)`,
        [input.proposalId, input.actorAccountId, action,
          JSON.stringify({ status: proposal.status }),
          JSON.stringify({ status: input.decision === "approve" ? "approved" : input.decision }),
          input.note],
      );
      await client.query("COMMIT"); inTransaction = false;
      return { proposalId: input.proposalId, ...(resultingProviderId ? { providerId: resultingProviderId } : {}) };
    } catch (error) {
      if (inTransaction) { try { await client.query("ROLLBACK"); } catch { /* preserve original */ } }
      throw error;
    } finally { client.release(); }
  }
}
