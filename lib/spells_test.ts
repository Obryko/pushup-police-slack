import { assertEquals, assertThrows } from "@std/assert";
import {
  judgeSpell,
  lateMinutes,
  newSpell,
  reportArrival,
  selectSpells,
} from "./spells.ts";
import type { Spell } from "./types.ts";

const BASE_NOW = new Date("2026-10-16T12:00:00.000Z");
const ETA_FUTURE = new Date("2026-10-16T12:30:00.000Z");

function createSampleSpell(overrides: Partial<Spell> = {}): Spell {
  return {
    id: "spell-1",
    channel_id: "channel-1",
    user_id: "user-creator",
    reason: "Doctor appointment",
    eta: "2026-10-16T12:30:00.000Z",
    status: "ACTIVE",
    created_at: "2026-10-16T12:00:00.000Z",
    ...overrides,
  };
}

// --- newSpell ---

Deno.test("newSpell creates active spell with trimmed reason and ISO timestamps", () => {
  const spell = newSpell({
    id: "s1",
    channel_id: "c1",
    user_id: "u1",
    reason: "  stuck in traffic   ",
    eta: ETA_FUTURE,
    now: BASE_NOW,
  });

  assertEquals(spell, {
    id: "s1",
    channel_id: "c1",
    user_id: "u1",
    reason: "stuck in traffic",
    eta: "2026-10-16T12:30:00.000Z",
    status: "ACTIVE",
    created_at: "2026-10-16T12:00:00.000Z",
  });
  assertEquals(spell.arrived_at, undefined);
  assertEquals(spell.judge_id, undefined);
  assertEquals(spell.decision, undefined);
  assertEquals(spell.fine_id, undefined);
  assertEquals(spell.decided_at, undefined);
});

Deno.test("newSpell allows exactly 200 character reason", () => {
  const reason200 = "a".repeat(200);
  const spell = newSpell({
    id: "s1",
    channel_id: "c1",
    user_id: "u1",
    reason: `  ${reason200}  `,
    eta: ETA_FUTURE,
    now: BASE_NOW,
  });
  assertEquals(spell.reason, reason200);
});

Deno.test("newSpell throws when reason is empty or only whitespace", () => {
  assertThrows(
    () =>
      newSpell({
        id: "s1",
        channel_id: "c1",
        user_id: "u1",
        reason: "",
        eta: ETA_FUTURE,
        now: BASE_NOW,
      }),
    Error,
    "Reason must not be empty",
  );

  assertThrows(
    () =>
      newSpell({
        id: "s1",
        channel_id: "c1",
        user_id: "u1",
        reason: "   \t\n  ",
        eta: ETA_FUTURE,
        now: BASE_NOW,
      }),
    Error,
    "Reason must not be empty",
  );
});

Deno.test("newSpell throws when reason exceeds 200 characters", () => {
  assertThrows(
    () =>
      newSpell({
        id: "s1",
        channel_id: "c1",
        user_id: "u1",
        reason: "a".repeat(201),
        eta: ETA_FUTURE,
        now: BASE_NOW,
      }),
    Error,
    "Reason must not exceed 200 characters",
  );
});

Deno.test("newSpell throws when eta is in the past or exactly now", () => {
  const pastEta = new Date("2026-10-16T11:59:59.999Z");
  assertThrows(
    () =>
      newSpell({
        id: "s1",
        channel_id: "c1",
        user_id: "u1",
        reason: "dentist",
        eta: pastEta,
        now: BASE_NOW,
      }),
    Error,
    "ETA must be strictly after now",
  );

  assertThrows(
    () =>
      newSpell({
        id: "s1",
        channel_id: "c1",
        user_id: "u1",
        reason: "dentist",
        eta: BASE_NOW,
        now: BASE_NOW,
      }),
    Error,
    "ETA must be strictly after now",
  );
});

// --- reportArrival ---

Deno.test("reportArrival: ETA exactly met (arrival == eta => COMPLETED)", () => {
  const spell = Object.freeze(createSampleSpell());
  const arrivalTime = new Date("2026-10-16T12:30:00.000Z"); // exactly on ETA

  const result = reportArrival(spell, "user-creator", arrivalTime);

  assertEquals(result.status, "COMPLETED");
  assertEquals(result.arrived_at, "2026-10-16T12:30:00.000Z");
  // Ensure spell wasn't mutated
  assertEquals(spell.status, "ACTIVE");
  assertEquals(spell.arrived_at, undefined);
});

Deno.test("reportArrival: arrived before ETA => COMPLETED", () => {
  const spell = Object.freeze(createSampleSpell());
  const arrivalTime = new Date("2026-10-16T12:25:00.000Z");

  const result = reportArrival(spell, "user-creator", arrivalTime);

  assertEquals(result.status, "COMPLETED");
  assertEquals(result.arrived_at, "2026-10-16T12:25:00.000Z");
});

Deno.test("reportArrival: 1ms late => stays ACTIVE awaiting a judge", () => {
  const spell = Object.freeze(createSampleSpell());
  const arrivalTime = new Date("2026-10-16T12:30:00.001Z"); // 1ms after ETA

  const result = reportArrival(spell, "user-creator", arrivalTime);

  assertEquals(result.status, "ACTIVE");
  assertEquals(result.arrived_at, "2026-10-16T12:30:00.001Z");
});

Deno.test("reportArrival: throws when non-creator reports arrival", () => {
  const spell = Object.freeze(createSampleSpell());
  const arrivalTime = new Date("2026-10-16T12:25:00.000Z");

  assertThrows(
    () => reportArrival(spell, "imposter-user", arrivalTime),
    Error,
    "Only the creator can report arrival",
  );
});

Deno.test("reportArrival: throws on double arrival report", () => {
  const spellWithArrival = Object.freeze(createSampleSpell({
    arrived_at: "2026-10-16T12:35:00.000Z",
  }));
  const secondArrival = new Date("2026-10-16T12:36:00.000Z");

  assertThrows(
    () => reportArrival(spellWithArrival, "user-creator", secondArrival),
    Error,
    "Arrival already reported",
  );
});

Deno.test("reportArrival: throws when status is not ACTIVE", () => {
  const completedSpell = Object.freeze(createSampleSpell({
    status: "COMPLETED",
  }));
  const judgedSpell = Object.freeze(createSampleSpell({
    status: "JUDGED",
  }));
  const now = new Date("2026-10-16T12:25:00.000Z");

  assertThrows(
    () => reportArrival(completedSpell, "user-creator", now),
    Error,
    "Spell is not active",
  );

  assertThrows(
    () => reportArrival(judgedSpell, "user-creator", now),
    Error,
    "Spell is not active",
  );
});

// --- lateMinutes ---

Deno.test("lateMinutes: 0 if not late (before or exactly on ETA)", () => {
  const spellNotArrived = createSampleSpell(); // eta = 12:30:00.000Z
  assertEquals(
    lateMinutes(spellNotArrived),
    0,
  );

  const spellArrivedOnTime = createSampleSpell({
    arrived_at: "2026-10-16T12:20:00.000Z",
  });
  assertEquals(
    lateMinutes(spellArrivedOnTime),
    0,
  );

  const spellArrivedExactlyOnEta = createSampleSpell({
    arrived_at: "2026-10-16T12:30:00.000Z",
  });
  assertEquals(
    lateMinutes(spellArrivedExactlyOnEta),
    0,
  );
});

Deno.test("lateMinutes rounding up: 1ms late, 1s late, 60s late, 61s late", () => {
  const spell = Object.freeze(createSampleSpell()); // eta = 12:30:00.000Z

  // 1ms late => 1 minute
  const t1ms = new Date("2026-10-16T12:30:00.001Z");
  assertEquals(lateMinutes({ ...spell, arrived_at: t1ms.toISOString() }), 1);

  // 1s late (1000ms) => 1 minute
  const t1s = new Date("2026-10-16T12:30:01.000Z");
  assertEquals(lateMinutes({ ...spell, arrived_at: t1s.toISOString() }), 1);

  // exactly 60s late (60000ms) => 1 minute
  const t60s = new Date("2026-10-16T12:31:00.000Z");
  assertEquals(lateMinutes({ ...spell, arrived_at: t60s.toISOString() }), 1);

  // 61s late (61000ms) => 2 minutes
  const t61s = new Date("2026-10-16T12:31:01.000Z");
  assertEquals(lateMinutes({ ...spell, arrived_at: t61s.toISOString() }), 2);

  // exactly 120s late => 2 minutes
  const t120s = new Date("2026-10-16T12:32:00.000Z");
  assertEquals(lateMinutes({ ...spell, arrived_at: t120s.toISOString() }), 2);

  // 121s late => 3 minutes
  const t121s = new Date("2026-10-16T12:32:01.000Z");
  assertEquals(lateMinutes({ ...spell, arrived_at: t121s.toISOString() }), 3);
});

Deno.test("lateMinutes uses only the reported arrival", () => {
  const spellWithArrival = Object.freeze(createSampleSpell({
    arrived_at: "2026-10-16T12:31:01.000Z", // 61s late => 2 min
  }));
  assertEquals(lateMinutes(spellWithArrival), 2);
});

// --- judgeSpell ---

Deno.test("judgeSpell: FINED sets status JUDGED, judge_id, decision, fine_id, decided_at", () => {
  const spell = Object.freeze(createSampleSpell({
    arrived_at: "2026-10-16T12:35:00.000Z", // late by 5 mins
  }));
  const judgeTime = new Date("2026-10-16T12:40:00.000Z");

  const judged = judgeSpell(spell, {
    judge_id: "user-judge",
    channel_id: "channel-1",
    decision: "FINED",
    fine_id: "fine-123",
    now: judgeTime,
  });

  assertEquals(judged.status, "JUDGED");
  assertEquals(judged.judge_id, "user-judge");
  assertEquals(judged.decision, "FINED");
  assertEquals(judged.fine_id, "fine-123");
  assertEquals(judged.decided_at, "2026-10-16T12:40:00.000Z");
  assertEquals(spell.status, "ACTIVE"); // input not mutated
});

Deno.test("judgeSpell: WAIVED sets status JUDGED, judge_id, decision, decided_at, no fine_id", () => {
  const spell = Object.freeze(createSampleSpell({
    arrived_at: "2026-10-16T12:35:00.000Z",
  }));
  const judgeTime = new Date("2026-10-16T12:40:00.000Z");

  const judged = judgeSpell(spell, {
    judge_id: "user-judge",
    channel_id: "channel-1",
    decision: "WAIVED",
    now: judgeTime,
  });

  assertEquals(judged.status, "JUDGED");
  assertEquals(judged.judge_id, "user-judge");
  assertEquals(judged.decision, "WAIVED");
  assertEquals(judged.fine_id, undefined);
  assertEquals(judged.decided_at, "2026-10-16T12:40:00.000Z");
});

Deno.test("judgeSpell: throws when ETA passed without reported arrival", () => {
  const spell = Object.freeze(createSampleSpell());
  assertThrows(
    () =>
      judgeSpell(spell, {
        judge_id: "user-judge",
        channel_id: "channel-1",
        decision: "FINED",
        fine_id: "fine-late-no-arrival",
        now: new Date("2026-10-16T12:45:00.000Z"),
      }),
    Error,
    "Cannot judge a spell that is not late",
  );
  assertEquals(spell.status, "ACTIVE");
  assertEquals(spell.arrived_at, undefined);
});

Deno.test("judgeSpell: throws on self-judging", () => {
  const spell = Object.freeze(createSampleSpell({
    arrived_at: "2026-10-16T12:35:00.000Z",
  }));

  assertThrows(
    () =>
      judgeSpell(spell, {
        judge_id: "user-creator", // same as spell.user_id
        channel_id: "channel-1",
        decision: "WAIVED",
        now: new Date("2026-10-16T12:40:00.000Z"),
      }),
    Error,
    "Creator cannot judge their own spell",
  );
});

Deno.test("judgeSpell: throws when judging before ETA passed (not late)", () => {
  const spell = Object.freeze(createSampleSpell()); // eta = 12:30:00.000Z, arrived_at unset
  const earlyTime = new Date("2026-10-16T12:20:00.000Z");

  assertThrows(
    () =>
      judgeSpell(spell, {
        judge_id: "user-judge",
        channel_id: "channel-1",
        decision: "FINED",
        fine_id: "fine-early",
        now: earlyTime,
      }),
    Error,
    "Cannot judge a spell that is not late",
  );
});

Deno.test("judgeSpell: throws when judging COMPLETED or already JUDGED spell", () => {
  const completedSpell = Object.freeze(createSampleSpell({
    status: "COMPLETED",
    arrived_at: "2026-10-16T12:25:00.000Z",
  }));

  assertThrows(
    () =>
      judgeSpell(completedSpell, {
        judge_id: "user-judge",
        channel_id: "channel-1",
        decision: "FINED",
        fine_id: "fine-1",
        now: new Date("2026-10-16T12:40:00.000Z"),
      }),
    Error,
    "Spell is not active",
  );

  const alreadyJudgedSpell = Object.freeze(createSampleSpell({
    status: "JUDGED",
    judge_id: "user-first-judge",
    channel_id: "channel-1",
    decision: "WAIVED",
    decided_at: "2026-10-16T12:35:00.000Z",
  }));

  assertThrows(
    () =>
      judgeSpell(alreadyJudgedSpell, {
        judge_id: "user-second-judge",
        channel_id: "channel-1",
        decision: "FINED",
        fine_id: "fine-2",
        now: new Date("2026-10-16T12:40:00.000Z"),
      }),
    Error,
    "Spell is not active",
  );
});

Deno.test("judgeSpell: FINED without fine_id throws", () => {
  const spell = Object.freeze(createSampleSpell({
    arrived_at: "2026-10-16T12:35:00.000Z",
  }));

  assertThrows(
    () =>
      judgeSpell(spell, {
        judge_id: "user-judge",
        channel_id: "channel-1",
        decision: "FINED",
        now: new Date("2026-10-16T12:40:00.000Z"),
      }),
    Error,
    "fine_id is required when decision is FINED",
  );

  assertThrows(
    () =>
      judgeSpell(spell, {
        judge_id: "user-judge",
        channel_id: "channel-1",
        decision: "FINED",
        fine_id: "",
        now: new Date("2026-10-16T12:40:00.000Z"),
      }),
    Error,
    "fine_id is required when decision is FINED",
  );
});

Deno.test("judgeSpell: WAIVED with fine_id throws", () => {
  const spell = Object.freeze(createSampleSpell({
    arrived_at: "2026-10-16T12:35:00.000Z",
  }));

  assertThrows(
    () =>
      judgeSpell(spell, {
        judge_id: "user-judge",
        channel_id: "channel-1",
        decision: "WAIVED",
        fine_id: "fine-unexpected",
        now: new Date("2026-10-16T12:40:00.000Z"),
      }),
    Error,
    "fine_id must not be provided when decision is WAIVED",
  );
});

// Additional behavior coverage retained from the API rewrite.

const NOW = new Date("2026-10-16T12:00:00.000Z");
const ETA = new Date("2026-10-16T12:30:00.000Z");
const spell = () =>
  newSpell({
    id: "S1",
    channel_id: "C1",
    user_id: "UCREATOR",
    reason: "Traffic",
    eta: ETA,
    now: NOW,
  });

Deno.test("spell arrival only completes on time and late minutes use arrival", () => {
  assertEquals(reportArrival(spell(), "UCREATOR", ETA).status, "COMPLETED");
  const arrived = reportArrival(
    spell(),
    "UCREATOR",
    new Date("2026-10-16T12:31:00.001Z"),
  );
  assertEquals([
    arrived.status,
    lateMinutes(arrived),
  ], ["ACTIVE", 2]);
});

Deno.test("judgeSpell requires a late reported arrival", () => {
  assertThrows(() =>
    judgeSpell(spell(), {
      judge_id: "UJUDGE",
      channel_id: "C1",
      decision: "FINED",
      fine_id: "F1",
      now: new Date("2026-10-16T18:00:00.000Z"),
    }), Error);
  const late = reportArrival(
    spell(),
    "UCREATOR",
    new Date("2026-10-16T12:31:00.000Z"),
  );
  assertEquals(
    judgeSpell(late, {
      judge_id: "UJUDGE",
      channel_id: "C1",
      decision: "FINED",
      fine_id: "F1",
      now: NOW,
    }).status,
    "JUDGED",
  );
});

Deno.test("judgeSpell rejects a channel mismatch", () => {
  const late = reportArrival(
    spell(),
    "UCREATOR",
    new Date("2026-10-16T12:31:00.000Z"),
  );
  assertThrows(() =>
    judgeSpell(late, {
      judge_id: "UJUDGE",
      channel_id: "C2",
      decision: "WAIVED",
      now: NOW,
    }), Error);
});

Deno.test("selectSpells: all lists active spells newest ETA first, older ones stay reachable", () => {
  const mk = (id: string, day: number, extra = {}): Spell => ({
    id,
    channel_id: "C1",
    user_id: "UA",
    reason: "r",
    eta: new Date(Date.UTC(2026, 9, day)).toISOString(),
    status: "ACTIVE",
    created_at: new Date(Date.UTC(2026, 9, 1)).toISOString(),
    ...extra,
  });
  const spells = [
    mk("old", 1),
    ...Array.from(
      { length: 12 },
      (_, i) => mk(`new${String(i).padStart(2, "0")}`, 10 + i),
    ),
    mk("done", 20, { status: "COMPLETED" }),
  ];
  const all = selectSpells(spells, "all", "UB");
  assertEquals(all.length, 13);
  assertEquals(all[0].id, "new11");
  assertEquals(all[12].id, "old");
});

Deno.test("selectSpells: mine and judge filters", () => {
  const base = {
    channel_id: "C1",
    reason: "r",
    status: "ACTIVE" as const,
    created_at: "2026-10-01T00:00:00.000Z",
  };
  const lateFor = (id: string, user_id: string, arrived: string): Spell => ({
    ...base,
    id,
    user_id,
    eta: "2026-10-10T10:00:00.000Z",
    arrived_at: arrived,
  });
  const spells: Spell[] = [
    lateFor("late-b-newer", "UB", "2026-10-10T11:00:00.000Z"),
    lateFor("late-b-older", "UB", "2026-10-10T10:30:00.000Z"),
    lateFor("late-me", "UME", "2026-10-10T10:10:00.000Z"),
    // arrived on time spells are COMPLETED, never judged
    { ...base, id: "waiting", user_id: "UB", eta: "2026-10-09T10:00:00.000Z" },
    {
      ...base,
      id: "mine-open",
      user_id: "UME",
      eta: "2026-10-12T10:00:00.000Z",
    },
  ];
  assertEquals(
    selectSpells(spells, "judge", "UME").map((s) => s.id),
    ["late-b-older", "late-b-newer"],
  );
  assertEquals(
    selectSpells(spells, "mine", "UME").map((s) => s.id),
    ["mine-open", "late-me"],
  );
});
