// Shared data contract for Push-up Police. Timestamps are ISO-8601 UTC strings
// (sortable, and valid Datastore string attributes). Optional fields are omitted, not null.

export const PUSHUPS_PER_MINUTE = 10; // default fine rate (currency units per minute late)
export const DEFAULT_SPRINT_DAYS = 14;

export type Fine = {
  id: string;
  channel_id: string;
  target_user_id: string;
  issuer_user_id: string;
  pushups: number; // positive integer; legacy field name, this is the amount in the channel currency (PU by default)
  reason: string;
  late_minutes?: number; // set when the fine came from lateness
  spell_id?: string; // set when a judge issued it for a spell
  created_at: string;
};

export type Exercise = "pushups" | "squats" | "situps" | "running";

export type EvidenceType = "photo" | "video" | "link" | "witness";
export type RepaymentStatus = "PENDING" | "APPROVED" | "REJECTED";

export type Repayment = {
  id: string;
  channel_id: string;
  user_id: string;
  pushups: number; // positive integer currency amount, fixed at submission (rates may change later)
  exercise?: Exercise; // absent on legacy records, which were push-ups
  quantity?: number; // reps, or metres for running
  evidence_type: EvidenceType;
  evidence: string; // URL (photo/video/link) or witness Slack user id
  status: RepaymentStatus;
  created_at: string;
  reviewer_id?: string;
  decided_at?: string; // approval time; leaderboards count repayments by this
  comment?: string; // required when REJECTED
};

export type SpellStatus = "ACTIVE" | "COMPLETED" | "JUDGED";
export type SpellDecision = "WAIVED" | "FINED";

export type Spell = {
  id: string;
  channel_id: string;
  user_id: string;
  reason: string;
  eta: string; // promised arrival time
  status: SpellStatus;
  created_at: string;
  arrived_at?: string; // set when the creator reports arrival
  judge_id?: string;
  decision?: SpellDecision;
  fine_id?: string; // set when decision is FINED
  decided_at?: string;
};

export type ChannelConfig = {
  channel_id: string;
  sprint_start: string; // YYYY-MM-DD (UTC)
  sprint_length_days: number; // positive integer, default DEFAULT_SPRINT_DAYS
  currency_name: string;
  currency_symbol: string;
  fine_per_minute: number; // currency units per minute late
  // Exchange rates: this many reps (metres for running) are worth RATE_BLOCK (10) currency units.
  pushups_per_10: number;
  squats_per_10: number;
  situps_per_10: number;
  running_m_per_10: number;
};

export type LeaderboardPeriod = "week" | "sprint" | "quarter" | "all";
