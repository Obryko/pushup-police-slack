import { toUnits } from "./economy.ts";
import {
  type ChannelConfig,
  type EvidenceType,
  type Exercise,
  type Fine,
  PUSHUPS_PER_MINUTE,
  type Repayment,
} from "./types.ts";

// Largest single fine or repayment, in currency units. Must clear the biggest valid rate-derived amounts:
// 1000/min x 100000 min late, and parseQuantity's 1,000,000 reps at the cheapest rate (10 units per rep).
export const MAX_AMOUNT = 100_000_000;

type NewFineInput = {
  id: string;
  channel_id: string;
  target_user_id: string;
  issuer_user_id: string;
  reason: string;
  pushups?: number;
  late_minutes?: number;
  per_minute?: number;
  spell_id?: string;
  now: Date;
};

type NewRepaymentInput = {
  id: string;
  channel_id: string;
  user_id: string;
  exercise: Exercise;
  quantity: number;
  config: ChannelConfig;
  evidence_type: EvidenceType;
  evidence: string;
  fines: Fine[];
  repayments: Repayment[];
  now: Date;
};

type RepaymentDecision = {
  reviewer_id: string;
  channel_id: string;
  decision: "APPROVE" | "REJECT";
  comment?: string;
  fines: Fine[];
  repayments: Repayment[];
  now: Date;
};

export function validatePushups(n: unknown): number {
  if (
    typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0 ||
    n > MAX_AMOUNT
  ) {
    throw new Error(
      `Amount must be a positive whole number up to ${MAX_AMOUNT}.`,
    );
  }
  return n;
}

export function newFine(i: NewFineInput): Fine {
  const hasPushups = i.pushups !== undefined;
  const hasLateMinutes = i.late_minutes !== undefined;
  if (hasPushups === hasLateMinutes) {
    throw new Error("Provide either push-ups or late minutes.");
  }
  if (i.issuer_user_id === i.target_user_id) {
    throw new Error("You cannot fine yourself.");
  }
  const reason = i.reason.trim();
  if (!reason || reason.length > 200) {
    throw new Error("Reason must be 1 to 200 characters.");
  }
  if (
    hasLateMinutes &&
    (!Number.isSafeInteger(i.late_minutes) || i.late_minutes! <= 0)
  ) {
    throw new Error("Late minutes must be a positive whole number.");
  }
  const perMinute = i.per_minute ?? PUSHUPS_PER_MINUTE;
  const pushups = hasLateMinutes
    ? validatePushups(i.late_minutes! * perMinute)
    : validatePushups(i.pushups);
  return {
    id: i.id,
    channel_id: i.channel_id,
    target_user_id: i.target_user_id,
    issuer_user_id: i.issuer_user_id,
    pushups,
    reason,
    ...(hasLateMinutes ? { late_minutes: i.late_minutes } : {}),
    ...(i.spell_id === undefined ? {} : { spell_id: i.spell_id }),
    created_at: i.now.toISOString(),
  };
}

export function balanceOf(
  user_id: string,
  fines: Fine[],
  repayments: Repayment[],
) {
  const fined = fines.filter((fine) => fine.target_user_id === user_id)
    .reduce((total, fine) => total + fine.pushups, 0);
  const repaid = repayments
    .filter((repayment) =>
      repayment.user_id === user_id && repayment.status === "APPROVED"
    )
    .reduce((total, repayment) => total + repayment.pushups, 0);
  return { fined, repaid, outstanding: Math.max(0, fined - repaid) };
}

export function newRepayment(i: NewRepaymentInput): Repayment {
  const pushups = validatePushups(toUnits(i.config, i.exercise, i.quantity));
  validateEvidence(i.evidence_type, i.evidence, i.user_id);
  const outstanding = balanceOf(i.user_id, i.fines, i.repayments).outstanding;
  const pending = i.repayments
    .filter((repayment) =>
      repayment.user_id === i.user_id && repayment.status === "PENDING"
    )
    .reduce((total, repayment) => total + repayment.pushups, 0);
  if (pushups > outstanding - pending) {
    throw new Error("Repayment cannot exceed outstanding debt.");
  }
  return {
    id: i.id,
    channel_id: i.channel_id,
    user_id: i.user_id,
    pushups,
    exercise: i.exercise,
    quantity: i.quantity,
    evidence_type: i.evidence_type,
    evidence: i.evidence,
    status: "PENDING",
    created_at: i.now.toISOString(),
  };
}

export function decideRepayment(r: Repayment, d: RepaymentDecision): Repayment {
  if (r.channel_id !== d.channel_id) {
    throw new Error("Repayment channel does not match.");
  }
  if (r.status !== "PENDING") {
    throw new Error("This repayment has already been decided.");
  }
  if (d.reviewer_id === r.user_id) {
    throw new Error("You cannot review your own repayment.");
  }
  const comment = d.comment?.trim();
  if (d.decision === "REJECT" && !comment) {
    throw new Error("A rejection comment is required.");
  }
  if (
    d.decision === "APPROVE" &&
    r.pushups > balanceOf(r.user_id, d.fines, d.repayments).outstanding
  ) {
    throw new Error("Approval would exceed outstanding debt.");
  }
  return {
    ...r,
    status: d.decision === "APPROVE" ? "APPROVED" : "REJECTED",
    reviewer_id: d.reviewer_id,
    decided_at: d.now.toISOString(),
    ...(comment === undefined ? {} : { comment }),
  };
}

export function validateEvidence(
  type: EvidenceType,
  evidence: string,
  submitterId: string,
): void {
  if (type === "witness") {
    if (!/^[UW][A-Z0-9]{2,}$/.test(evidence) || evidence === submitterId) {
      throw new Error("Witness must be another valid Slack user.");
    }
    return;
  }
  try {
    const url = new URL(evidence);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error();
    }
  } catch {
    throw new Error("Evidence must be a valid HTTP or HTTPS URL.");
  }
}

export const REVIEW_PAGE_SIZE = 8;

// Pending repayments someone else can review, oldest first so nothing waits forever.
export function reviewQueue(
  repayments: Repayment[],
  user_id: string,
): Repayment[] {
  return repayments
    .filter((r) => r.status === "PENDING" && r.user_id !== user_id)
    .sort((a, b) =>
      Date.parse(a.created_at) - Date.parse(b.created_at) ||
      a.id.localeCompare(b.id)
    );
}
