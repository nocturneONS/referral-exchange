import type { SyntheticAccount, SyntheticExchange, VerificationTier } from "../../domain/src/types.js";

export const FEATURE_SCHEMA_VERSION = "1.2.0";
export const VELOCITY_WINDOWS_HOURS = [24, 168, 720] as const;

export interface AccountBehaviorFeatures {
  accountId: string;
  verificationTier: VerificationTier;
  accountAgeDays: number;
  activityMaturityDays: number;
  hasRecordedActivity: boolean;
  activitySpanDays: number;
  activeDaysIn30d: number;
  daysSinceLastExchange: number | null;
  exchangeCount: number;
  completedCount: number;
  disputedCount: number;
  cancelledCount: number;
  pendingCount: number;
  completionShare: number;
  disputeShare: number;
  uniqueCounterpartyCount: number;
  topCounterpartyShare: number;
  counterpartyHhi: number;
  exchangesLast24h: number;
  exchangesLast7d: number;
  exchangesLast30d: number;
  exchangesLast48h: number;
  exchangesPrevious7d: number;
  exchangesPrevious30d: number;
  recent7dVsPrior30dRateRatio: number | null;
  activityReturnAfter14dGap: boolean;
  activeDaysLast7d: number;
  createdAccountsSameDay: number;
  createdAccountsLast7d: number;
  firstExchangeLagHours: number | null;
  sameDayCohortFirstExchangeWithin48hShare: number;
  sameDayCohortMedianFirstExchangeLagHours: number | null;
  sameDayCohortActivationLagIqrHours: number | null;
  velocityAcceleration7dVs30d: number;
  directionalExchangeCount: number;
  directionalPartnerCount: number;
  reciprocalPartnerCount: number;
  reciprocalPartnerShare: number | null;
  uniqueNetworkDegree: number;
  localClusteringCoefficient: number;
  componentSize: number;
}

export interface FeatureDataset {
  schemaVersion: string;
  asOf: string;
  accountCount: number;
  exchangeCount: number;
  directionalExchangeCoverage: number;
  features: AccountBehaviorFeatures[];
}

const DAY = 86_400_000;
const HOUR = 3_600_000;

function validTimestamp(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid ${label} timestamp: ${value}`);
  return parsed;
}

function safeShare(numerator: number, denominator: number): number {
  return denominator ? numerator / denominator : 0;
}

export function extractBehaviorFeatures(
  accounts: SyntheticAccount[],
  exchanges: SyntheticExchange[],
  asOf: string,
): FeatureDataset {
  const now = validTimestamp(asOf, "asOf");
  const accountById = new Map<string, SyntheticAccount>();
  for (const account of accounts) {
    if (accountById.has(account.id)) throw new Error(`Duplicate account id: ${account.id}`);
    const created = validTimestamp(account.createdAt, `account ${account.id} createdAt`);
    if (created > now) throw new Error(`Account ${account.id} is created after asOf`);
    if (account.activityStartedAt) {
      const activityStart = validTimestamp(account.activityStartedAt, `account ${account.id} activityStartedAt`);
      if (activityStart < created || activityStart > now) throw new Error(`Invalid activityStartedAt for account ${account.id}`);
    }
    accountById.set(account.id, account);
  }

  const byAccount = new Map<string, SyntheticExchange[]>();
  const adjacency = new Map<string, Set<string>>();
  const directional = new Map<string, Map<string, { out: number; incoming: number }>>();
  for (const id of accountById.keys()) {
    byAccount.set(id, []);
    adjacency.set(id, new Set());
    directional.set(id, new Map());
  }

  let directionalExchangeCount = 0;
  for (const exchange of exchanges) {
    if (exchange.participantA === exchange.participantB) throw new Error(`Self exchange: ${exchange.id}`);
    const a = accountById.get(exchange.participantA);
    const b = accountById.get(exchange.participantB);
    if (!a || !b) throw new Error(`Exchange ${exchange.id} references an unknown account`);
    const timestamp = validTimestamp(exchange.createdAt, `exchange ${exchange.id} createdAt`);
    if (timestamp > now) throw new Error(`Exchange ${exchange.id} occurs after asOf`);
    if (timestamp < Date.parse(a.createdAt) || timestamp < Date.parse(b.createdAt)) throw new Error(`Exchange ${exchange.id} occurs before a participant account was created`);
    if (exchange.initiatorId && exchange.initiatorId !== exchange.participantA && exchange.initiatorId !== exchange.participantB) {
      throw new Error(`Exchange ${exchange.id} initiator is not a participant`);
    }
    byAccount.get(a.id)!.push(exchange);
    byAccount.get(b.id)!.push(exchange);
    adjacency.get(a.id)!.add(b.id);
    adjacency.get(b.id)!.add(a.id);
    if (exchange.initiatorId) {
      directionalExchangeCount++;
      const initiator = exchange.initiatorId;
      const recipient = initiator === a.id ? b.id : a.id;
      const outgoing = directional.get(initiator)!;
      const incoming = directional.get(recipient)!;
      const outPair = outgoing.get(recipient) ?? { out: 0, incoming: 0 };
      outPair.out++;
      outgoing.set(recipient, outPair);
      const inPair = incoming.get(initiator) ?? { out: 0, incoming: 0 };
      inPair.incoming++;
      incoming.set(initiator, inPair);
    }
  }

  const componentSizeByAccount = new Map<string, number>();
  const visited = new Set<string>();
  for (const id of accountById.keys()) {
    if (visited.has(id)) continue;
    const stack = [id];
    const component: string[] = [];
    visited.add(id);
    while (stack.length) {
      const current = stack.pop()!;
      component.push(current);
      for (const neighbor of adjacency.get(current)!) {
        if (!visited.has(neighbor)) { visited.add(neighbor); stack.push(neighbor); }
      }
    }
    for (const member of component) componentSizeByAccount.set(member, component.length);
  }

  const creationTimes = accounts.map(account => Date.parse(account.createdAt));
  const cohortLifecycle = new Map<string, { accountCount: number; within48h: number; activationLagsHours: number[] }>();
  const firstExchangeAt = new Map<string, number | null>();
  for (const account of accounts) {
    const own = byAccount.get(account.id)!;
    const first = own.length ? Math.min(...own.map(exchange => Date.parse(exchange.createdAt))) : null;
    firstExchangeAt.set(account.id, first);
    const day = new Date(Date.parse(account.createdAt)).toISOString().slice(0, 10);
    const cohort = cohortLifecycle.get(day) ?? { accountCount: 0, within48h: 0, activationLagsHours: [] };
    cohort.accountCount++;
    if (first !== null) {
      const lagHours = (first - Date.parse(account.createdAt)) / HOUR;
      cohort.activationLagsHours.push(lagHours);
      if (lagHours <= 48) cohort.within48h++;
    }
    cohortLifecycle.set(day, cohort);
  }
  const percentile = (values: number[], p: number): number | null => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const position = (sorted.length - 1) * p;
    const lower = Math.floor(position), upper = Math.ceil(position);
    return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (position - lower);
  };
  const features = accounts.map(account => {
    const ownExchanges = byAccount.get(account.id)!;
    const partnerCounts = new Map<string, number>();
    const timestamps: number[] = [];
    let completedCount = 0, disputedCount = 0, cancelledCount = 0, pendingCount = 0;
    let exchangesLast24h = 0, exchangesLast7d = 0, exchangesLast30d = 0, exchangesLast48h = 0;
    let exchangesPrevious7d = 0, exchangesPrevious30d = 0;
    for (const exchange of ownExchanges) {
      const partner = exchange.participantA === account.id ? exchange.participantB : exchange.participantA;
      partnerCounts.set(partner, (partnerCounts.get(partner) ?? 0) + 1);
      const ts = Date.parse(exchange.createdAt);
      timestamps.push(ts);
      if (exchange.status === "completed") completedCount++;
      else if (exchange.status === "disputed") disputedCount++;
      else if (exchange.status === "cancelled") cancelledCount++;
      else pendingCount++;
      const age = now - ts;
      if (age <= 24 * HOUR) exchangesLast24h++;
      if (age <= 48 * HOUR) exchangesLast48h++;
      if (age <= 7 * DAY) exchangesLast7d++;
      if (age > 7 * DAY && age <= 14 * DAY) exchangesPrevious7d++;
      if (age > 7 * DAY && age <= 37 * DAY) exchangesPrevious30d++;
      if (age <= 30 * DAY) exchangesLast30d++;
    }
    const total = ownExchanges.length;
    const counts = [...partnerCounts.values()];
    const maxPartnerCount = counts.length ? Math.max(...counts) : 0;
    const counterpartyHhi = total ? counts.reduce((sum, count) => sum + (count / total) ** 2, 0) : 0;
    const first = timestamps.length ? Math.min(...timestamps) : null;
    const last = timestamps.length ? Math.max(...timestamps) : null;
    const maturityStart = account.activityStartedAt ? Date.parse(account.activityStartedAt) : null;
    const directionalPartners = directional.get(account.id)!;
    const directionalPartnerCount = directionalPartners.size;
    const reciprocalPartnerCount = [...directionalPartners.values()].filter(pair => pair.out > 0 && pair.incoming > 0).length;
    const neighbors = [...adjacency.get(account.id)!];
    let closedNeighborLinks = 0;
    for (let i = 0; i < neighbors.length; i++) {
      for (let j = i + 1; j < neighbors.length; j++) {
        if (adjacency.get(neighbors[i]!)!.has(neighbors[j]!)) closedNeighborLinks++;
      }
    }
    const possibleNeighborLinks = neighbors.length * (neighbors.length - 1) / 2;
    const ageDays = (now - Date.parse(account.createdAt)) / DAY;
    const activitySpanDays = first === null || last === null ? 0 : (last - first) / DAY;
    const exchangesLast30dPerWeek = exchangesLast30d / (30 / 7);
    const recent7dPerDay = exchangesLast7d / 7;
    const prior30dPerDay = exchangesPrevious30d / 30;
    const priorEvents = timestamps.filter(ts => ts < now - 7 * DAY).sort((a, b) => b - a);
    const firstRecentEvent = timestamps.filter(ts => ts >= now - 7 * DAY).sort((a, b) => a - b)[0];
    const inactivityGapDays = firstRecentEvent !== undefined && priorEvents.length
      ? (firstRecentEvent - priorEvents[0]!) / DAY : null;
    const createdAt = Date.parse(account.createdAt);
    const createdAccountsSameDay = creationTimes.filter(ts =>
      new Date(ts).toISOString().slice(0, 10) === new Date(createdAt).toISOString().slice(0, 10)).length;
    const createdAccountsLast7d = creationTimes.filter(ts => ts >= now - 7 * DAY && ts <= now).length;
    const cohortDay = new Date(createdAt).toISOString().slice(0, 10);
    const lifecycle = cohortLifecycle.get(cohortDay)!;
    const firstAt = firstExchangeAt.get(account.id)!;
    const activationLags = lifecycle.activationLagsHours;
    const q1 = percentile(activationLags, 0.25), q3 = percentile(activationLags, 0.75);
    return {
      accountId: account.id,
      verificationTier: account.verification,
      accountAgeDays: ageDays,
      activityMaturityDays: maturityStart === null ? 0 : (now - maturityStart) / DAY,
      hasRecordedActivity: total > 0,
      activitySpanDays,
      activeDaysIn30d: new Set(timestamps.filter(ts => now - ts <= 30 * DAY).map(ts => new Date(ts).toISOString().slice(0, 10))).size,
      daysSinceLastExchange: last === null ? null : (now - last) / DAY,
      exchangeCount: total,
      completedCount,
      disputedCount,
      cancelledCount,
      pendingCount,
      completionShare: safeShare(completedCount, total),
      disputeShare: safeShare(disputedCount, total),
      uniqueCounterpartyCount: partnerCounts.size,
      topCounterpartyShare: safeShare(maxPartnerCount, total),
      counterpartyHhi,
      exchangesLast24h,
      exchangesLast7d,
      exchangesLast30d,
      exchangesLast48h,
      exchangesPrevious7d,
      exchangesPrevious30d,
      recent7dVsPrior30dRateRatio: prior30dPerDay > 0 ? recent7dPerDay / prior30dPerDay : null,
      activityReturnAfter14dGap: inactivityGapDays !== null && inactivityGapDays >= 14,
      activeDaysLast7d: new Set(timestamps.filter(ts => now - ts <= 7 * DAY).map(ts => new Date(ts).toISOString().slice(0, 10))).size,
      createdAccountsSameDay,
      createdAccountsLast7d,
      firstExchangeLagHours: firstAt === null ? null : (firstAt - createdAt) / HOUR,
      sameDayCohortFirstExchangeWithin48hShare: safeShare(lifecycle.within48h, lifecycle.accountCount),
      sameDayCohortMedianFirstExchangeLagHours: percentile(activationLags, 0.5),
      sameDayCohortActivationLagIqrHours: q1 === null || q3 === null ? null : q3 - q1,
      velocityAcceleration7dVs30d: exchangesLast30dPerWeek ? (exchangesLast7d / exchangesLast30dPerWeek) : 0,
      directionalExchangeCount: [...directionalPartners.values()].reduce((sum, pair) => sum + pair.out, 0),
      directionalPartnerCount,
      reciprocalPartnerCount,
      reciprocalPartnerShare: directionalPartnerCount ? reciprocalPartnerCount / directionalPartnerCount : null,
      uniqueNetworkDegree: neighbors.length,
      localClusteringCoefficient: possibleNeighborLinks ? closedNeighborLinks / possibleNeighborLinks : 0,
      componentSize: componentSizeByAccount.get(account.id) ?? 1,
    } satisfies AccountBehaviorFeatures;
  });

  return {
    schemaVersion: FEATURE_SCHEMA_VERSION,
    asOf: new Date(now).toISOString(),
    accountCount: accounts.length,
    exchangeCount: exchanges.length,
    directionalExchangeCoverage: exchanges.length ? directionalExchangeCount / exchanges.length : 0,
    features,
  };
}

export interface FeatureSummary {
  medianAccountAgeDays: number;
  medianActivityMaturityDays: number;
  meanExchangesLast7d: number;
  maxExchangesLast7d: number;
  meanUniqueCounterparties: number;
  medianCounterpartyHhi: number;
  meanReciprocalPartnerShare: number | null;
  directionalExchangeCoverage: number;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function summarizeFeatureDataset(dataset: FeatureDataset): FeatureSummary {
  const rows = dataset.features;
  const reciprocal = rows.map(row => row.reciprocalPartnerShare).filter((value): value is number => value !== null);
  return {
    medianAccountAgeDays: median(rows.map(row => row.accountAgeDays)),
    medianActivityMaturityDays: median(rows.map(row => row.activityMaturityDays)),
    meanExchangesLast7d: rows.length ? rows.reduce((sum, row) => sum + row.exchangesLast7d, 0) / rows.length : 0,
    maxExchangesLast7d: rows.length ? Math.max(...rows.map(row => row.exchangesLast7d)) : 0,
    meanUniqueCounterparties: rows.length ? rows.reduce((sum, row) => sum + row.uniqueCounterpartyCount, 0) / rows.length : 0,
    medianCounterpartyHhi: median(rows.map(row => row.counterpartyHhi)),
    meanReciprocalPartnerShare: reciprocal.length ? reciprocal.reduce((sum, value) => sum + value, 0) / reciprocal.length : null,
    directionalExchangeCoverage: dataset.directionalExchangeCoverage,
  };
}
