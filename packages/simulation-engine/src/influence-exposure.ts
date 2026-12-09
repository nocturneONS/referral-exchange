import type { SyntheticAccount, SyntheticExchange } from "../../domain/src/types.js";

/**
 * Scenario-only stress-test metric. This is NOT a reputation score, risk score,
 * classifier, enforcement rule, or production policy.
 */
export const INFLUENCE_EXPOSURE_VERSION = "1.0.0";
export const EXPOSURE_WINDOW_DAYS = 30;
export const EXPOSURE_ACCOUNT_WINDOW_CAP = 3;
export const EXPOSURE_COUNTERPARTY_WINDOW_CAP = 1;
export const EXPOSURE_SOURCE_WINDOW_CAP = 5;

export interface InfluenceExposurePolicy {
  windowDays: number;
  accountWindowCap: number;
  counterpartyWindowCap: number;
  sourceWindowCap: number;
  diminishingReturnsExponent: number;
}

export const DEFAULT_INFLUENCE_EXPOSURE_POLICY: InfluenceExposurePolicy = {
  windowDays: EXPOSURE_WINDOW_DAYS,
  accountWindowCap: EXPOSURE_ACCOUNT_WINDOW_CAP,
  counterpartyWindowCap: EXPOSURE_COUNTERPARTY_WINDOW_CAP,
  sourceWindowCap: EXPOSURE_SOURCE_WINDOW_CAP,
  diminishingReturnsExponent: 0.5,
};

export interface AccountExposure {
  accountId: string;
  receivedExposure: number;
  acceptedContributions: number;
  cappedContributions: number;
  distinctSources: number;
}
export interface InfluenceExposureReport {
  schemaVersion: typeof INFLUENCE_EXPOSURE_VERSION;
  methodology: "direct_activity_snapshot_no_transitive_reputation";
  parameters: {
    windowDays: number;
    accountWindowCap: number;
    counterpartyWindowCap: number;
    sourceWindowCap: number;
    diminishingReturnsExponent: number;
    kycInfluenceMultiplier: 1;
  };
  totals: {
    completedExchanges: number;
    candidateContributions: number;
    acceptedContributions: number;
    cappedContributions: number;
    totalExposure: number;
    maxLifetimeAccountExposure: number;
    maxLifetimeSingleSourceExposure: number;
    maxAccountWindowExposure: number;
    maxSingleSourceWindowExposure: number;
  };
  accounts: AccountExposure[];
}

/**
 * Measures hypothetical bounded influence at exchange start. A participant's
 * source influence is derived only from their own prior completed activity;
 * incoming exposure is never fed back into that value (no reputation cascade).
 * Verification/KYC status is deliberately ignored.
 */
export function measureInfluenceExposure(
  accounts: SyntheticAccount[],
  exchanges: SyntheticExchange[],
  policy: InfluenceExposurePolicy = DEFAULT_INFLUENCE_EXPOSURE_POLICY,
): InfluenceExposureReport {
  if (![policy.windowDays, policy.accountWindowCap, policy.counterpartyWindowCap, policy.sourceWindowCap, policy.diminishingReturnsExponent].every(Number.isFinite) || policy.windowDays <= 0 || policy.accountWindowCap < 0 || policy.counterpartyWindowCap < 0 || policy.sourceWindowCap < 0 || policy.diminishingReturnsExponent < 0) throw new RangeError("Invalid influence exposure policy");
  const accountIds = new Set(accounts.map(a => a.id));
  if (accountIds.size !== accounts.length) throw new Error("Duplicate account ids");
  const ordered = [...exchanges].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const seenExchangeIds = new Set<string>();
  const directCompleted = new Map<string, number>(accounts.map(account => [account.id, account.completedExchangeCount]));
  const pairCounts = new Map<string, number>();
  const accountWindows = new Map<string, Array<{ at: number; amount: number }>>();
  const pairWindows = new Map<string, Array<{ at: number; amount: number }>>();
  const received = new Map<string, number>();
  const accepted = new Map<string, number>();
  const capped = new Map<string, number>();
  const sources = new Map<string, Set<string>>();
  const sourceTotals = new Map<string, number>();
  const sourceWindows = new Map<string, Array<{ at: number; amount: number }>>();
  let candidateContributions = 0;
  let acceptedContributions = 0;
  let cappedContributions = 0;
  let maxAccountWindowExposure = 0;
  let maxSingleSourceWindowExposure = 0;
  const windowMs = policy.windowDays * 86_400_000;

  const prune = (rows: Array<{ at: number; amount: number }>, now: number) => {
    while (rows.length && rows[0]!.at < now - windowMs) rows.shift();
    return rows;
  };
  for (const exchange of ordered) {
    if (seenExchangeIds.has(exchange.id)) throw new Error(`Duplicate exchange id: ${exchange.id}`);
    seenExchangeIds.add(exchange.id);
    if (!accountIds.has(exchange.participantA) || !accountIds.has(exchange.participantB)) throw new Error(`Unknown account in exchange ${exchange.id}`);
    if (exchange.participantA === exchange.participantB) throw new Error("Self-exchanges are not valid");
    const at = Date.parse(exchange.createdAt);
    if (!Number.isFinite(at)) throw new Error(`Invalid exchange timestamp: ${exchange.id}`);
    if (exchange.status !== "completed" || exchange.outcome !== "success") continue;

    const pair = [exchange.participantA, exchange.participantB].sort().join("::");
    const priorPairCount = pairCounts.get(pair) ?? 0;
    const diminishing = 1 / Math.pow(1 + priorPairCount, policy.diminishingReturnsExponent);
    const participants = [exchange.participantA, exchange.participantB];
    for (const recipient of participants) {
      const source = recipient === exchange.participantA ? exchange.participantB : exchange.participantA;
      const priorDirect = directCompleted.get(source) ?? 0;
      // Activity maturity proxy only; no KYC multiplier and no incoming exposure.
      const sourceInfluence = Math.min(1, Math.log1p(priorDirect) / Math.log1p(10));
      const candidate = sourceInfluence * diminishing;
      candidateContributions++;
      const accountRows = prune(accountWindows.get(recipient) ?? [], at);
      const pairKey = `${recipient}::${source}`;
      const pairRows = prune(pairWindows.get(pairKey) ?? [], at);
      const sourceRows = prune(sourceWindows.get(source) ?? [], at);
      const accountUsed = accountRows.reduce((sum, row) => sum + row.amount, 0);
      const pairUsed = pairRows.reduce((sum, row) => sum + row.amount, 0);
      const sourceUsed = sourceRows.reduce((sum, row) => sum + row.amount, 0);
      const allowed = Math.max(0, Math.min(candidate, policy.accountWindowCap - accountUsed, policy.counterpartyWindowCap - pairUsed, policy.sourceWindowCap - sourceUsed));
      if (allowed > 0) {
        accountRows.push({ at, amount: allowed });
        pairRows.push({ at, amount: allowed });
        accountWindows.set(recipient, accountRows);
        pairWindows.set(pairKey, pairRows);
        sourceRows.push({ at, amount: allowed });
        sourceWindows.set(source, sourceRows);
        maxAccountWindowExposure = Math.max(maxAccountWindowExposure, accountUsed + allowed);
        maxSingleSourceWindowExposure = Math.max(maxSingleSourceWindowExposure, sourceUsed + allowed);
        received.set(recipient, (received.get(recipient) ?? 0) + allowed);
        accepted.set(recipient, (accepted.get(recipient) ?? 0) + 1);
        sources.set(recipient, sources.get(recipient) ?? new Set());
        sources.get(recipient)!.add(source);
        sourceTotals.set(source, (sourceTotals.get(source) ?? 0) + allowed);
        acceptedContributions++;
        if (allowed + 1e-12 < candidate) {
          capped.set(recipient, (capped.get(recipient) ?? 0) + 1);
          cappedContributions++;
        }
      } else {
        capped.set(recipient, (capped.get(recipient) ?? 0) + 1);
        cappedContributions++;
      }
    }
    pairCounts.set(pair, priorPairCount + 1);
    for (const participant of participants) directCompleted.set(participant, (directCompleted.get(participant) ?? 0) + 1);
  }
  const rows = accounts.map(account => ({
    accountId: account.id,
    receivedExposure: received.get(account.id) ?? 0,
    acceptedContributions: accepted.get(account.id) ?? 0,
    cappedContributions: capped.get(account.id) ?? 0,
    distinctSources: sources.get(account.id)?.size ?? 0,
  })).sort((a, b) => a.accountId.localeCompare(b.accountId));
  const totalExposure = rows.reduce((sum, row) => sum + row.receivedExposure, 0);
  return {
    schemaVersion: INFLUENCE_EXPOSURE_VERSION,
    methodology: "direct_activity_snapshot_no_transitive_reputation",
    parameters: {
      windowDays: policy.windowDays,
      accountWindowCap: policy.accountWindowCap,
      counterpartyWindowCap: policy.counterpartyWindowCap,
      sourceWindowCap: policy.sourceWindowCap,
      diminishingReturnsExponent: policy.diminishingReturnsExponent,
      kycInfluenceMultiplier: 1,
    },
    totals: {
      completedExchanges: ordered.filter(e => e.status === "completed" && e.outcome === "success").length,
      candidateContributions, acceptedContributions, cappedContributions, totalExposure,
      maxLifetimeAccountExposure: Math.max(0, ...rows.map(row => row.receivedExposure)),
      maxLifetimeSingleSourceExposure: Math.max(0, ...sourceTotals.values()),
      maxAccountWindowExposure,
      maxSingleSourceWindowExposure,
    },
    accounts: rows,
  };
}
