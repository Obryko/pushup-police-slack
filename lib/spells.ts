import type { Spell, SpellDecision, SpellStatus } from "./types.ts";

export type NewSpellInput = {
  id: string;
  channel_id: string;
  user_id: string;
  reason: string;
  eta: Date;
  now: Date;
};

export type JudgeSpellInput = {
  judge_id: string;
  channel_id: string;
  decision: SpellDecision;
  fine_id?: string;
  now: Date;
};

export function newSpell(i: NewSpellInput): Spell {
  if (!i.id || !i.channel_id || !i.user_id) {
    throw new Error("id, channel_id, and user_id are required");
  }
  const reason = i.reason.trim();
  if (reason.length === 0) {
    throw new Error("Reason must not be empty");
  }
  if (reason.length > 200) {
    throw new Error("Reason must not exceed 200 characters");
  }
  if (i.eta.getTime() <= i.now.getTime()) {
    throw new Error("ETA must be strictly after now");
  }

  return {
    id: i.id,
    channel_id: i.channel_id,
    user_id: i.user_id,
    reason,
    eta: i.eta.toISOString(),
    status: "ACTIVE",
    created_at: i.now.toISOString(),
  };
}

export function reportArrival(
  spell: Spell,
  user_id: string,
  now: Date,
): Spell {
  if (user_id !== spell.user_id) {
    throw new Error("Only the creator can report arrival");
  }
  if (spell.status !== "ACTIVE") {
    throw new Error("Spell is not active");
  }
  if (spell.arrived_at !== undefined) {
    throw new Error("Arrival already reported");
  }

  const etaTime = new Date(spell.eta).getTime();
  const nowTime = now.getTime();
  const status: SpellStatus = nowTime <= etaTime ? "COMPLETED" : "ACTIVE";

  return {
    ...spell,
    status,
    arrived_at: now.toISOString(),
  };
}

// Only minutes between ETA and the reported arrival count; judgment time never matters.
export function lateMinutes(spell: Spell): number {
  if (spell.arrived_at === undefined) return 0;
  const etaTime = new Date(spell.eta).getTime();
  const effectiveTime = new Date(spell.arrived_at).getTime();

  const diffMs = effectiveTime - etaTime;
  if (diffMs <= 0) {
    return 0;
  }
  return Math.ceil(diffMs / 60_000);
}

export function judgeSpell(
  spell: Spell,
  d: JudgeSpellInput,
): Spell {
  if (d.channel_id !== spell.channel_id) {
    throw new Error("Spell channel does not match.");
  }
  if (d.judge_id === spell.user_id) {
    throw new Error("Creator cannot judge their own spell");
  }
  if (spell.status !== "ACTIVE") {
    throw new Error("Spell is not active");
  }
  if (spell.arrived_at === undefined || lateMinutes(spell) <= 0) {
    throw new Error("Cannot judge a spell that is not late");
  }
  if (d.decision === "FINED") {
    if (!d.fine_id || d.fine_id.trim() === "") {
      throw new Error("fine_id is required when decision is FINED");
    }
  } else if (d.decision === "WAIVED") {
    if (d.fine_id !== undefined) {
      throw new Error("fine_id must not be provided when decision is WAIVED");
    }
  } else {
    throw new Error(`Invalid decision: ${d.decision}`);
  }

  const result: Spell = {
    ...spell,
    status: "JUDGED",
    judge_id: d.judge_id,
    decision: d.decision,
    decided_at: d.now.toISOString(),
  };

  if (d.decision === "FINED") {
    result.fine_id = d.fine_id;
  } else {
    delete result.fine_id;
  }

  return result;
}

export type BoardFilter = "all" | "mine" | "judge";
export const BOARD_PAGE_SIZE = 10;

// Active spells for one Spell Board tab. "judge": arrived late, not yours, longest-waiting first.
// "all"/"mine": newest ETA first, so old forgotten spells sit on later pages instead of hiding new ones.
export function selectSpells(
  spells: Spell[],
  filter: BoardFilter,
  user_id: string,
): Spell[] {
  const active = spells.filter((spell) => spell.status === "ACTIVE");
  const byId = (a: Spell, b: Spell) => a.id.localeCompare(b.id);
  if (filter === "judge") {
    return active
      .filter((spell) => spell.user_id !== user_id && lateMinutes(spell) > 0)
      .sort((a, b) =>
        Date.parse(a.arrived_at!) - Date.parse(b.arrived_at!) || byId(a, b)
      );
  }
  return active
    .filter((spell) => filter === "all" || spell.user_id === user_id)
    .sort((a, b) => Date.parse(b.eta) - Date.parse(a.eta) || byId(a, b));
}
