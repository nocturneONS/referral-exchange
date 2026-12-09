export type AccountKind = "founding" | "newcomer";
export type VerificationTier = "none" | "email" | "phone" | "kyc";
export type BehaviorArchetype =
  | "steady" | "sporadic" | "inactive_aged" | "rapid_burst"
  | "multi_partner" | "single_partner" | "returning";
export type ExchangeStatus =
  | "proposed" | "accepted" | "both_confirmed" | "completed"
  | "disputed" | "cancelled";

export interface SyntheticAccount {
  id: string;
  kind: AccountKind;
  createdAt: string;
  verification: VerificationTier;
  archetype: BehaviorArchetype;
  /** Ground-truth cohort label for experiments; never a production trust score. */
  cohort: "trusted_seed" | "ordinary" | "adversarial_candidate";
  activityStartedAt: string | null;
  completedExchangeCount: number;
  uniquePartnerCount: number;
}

export interface SyntheticExchange {
  id: string;
  participantA: string;
  participantB: string;
  /** Account that initiated the exchange; optional for legacy fixtures. */
  initiatorId?: string;
  createdAt: string;
  status: ExchangeStatus;
  outcome: "success" | "failure" | "pending";
}

export type SimulationEventType =
  | "account.created" | "account.verified" | "exchange.proposed"
  | "exchange.accepted" | "exchange.completed" | "exchange.disputed"
  | "security.flagged";

export interface SimulationEvent<T = Record<string, unknown>> {
  id: string;
  runId: string;
  sequence: number;
  occurredAt: string;
  type: SimulationEventType;
  aggregateId: string;
  payload: T;
}

export interface PopulationConfig {
  seed: number;
  totalUsers: number;
  foundingUsers: number;
  asOf: string;
}

export interface SimulationPopulation {
  seed: number;
  asOf: string;
  accounts: SyntheticAccount[];
}
