import { assertEquals, assertThrows } from "@std/assert";
import {
  balanceOf,
  decideRepayment,
  MAX_AMOUNT,
  newFine,
  newRepayment,
  reviewQueue,
  validatePushups,
} from "./ledger.ts";

import { defaultConfig } from "./periods.ts";

const CONFIG = defaultConfig("C1");
const NOW = new Date("2026-10-16T12:00:00.000Z");
const fine = (overrides = {}) =>
  newFine({
    id: "F1",
    channel_id: "C1",
    target_user_id: "UDEBTOR",
    issuer_user_id: "UISSUER",
    reason: "Missed push-ups",
    pushups: 20,
    now: NOW,
    ...overrides,
  });
const repayment = (overrides = {}) => ({
  id: "R1",
  channel_id: "C1",
  user_id: "UDEBTOR",
  pushups: 10,
  exercise: "pushups" as const,
  quantity: 10,
  evidence_type: "link" as const,
  evidence: "https://example.com/proof",
  status: "PENDING" as const,
  created_at: NOW.toISOString(),
  ...overrides,
});

Deno.test("newFine converts late minutes at 10 push-ups per minute", () => {
  assertEquals(
    newFine({
      id: "F1",
      channel_id: "C1",
      target_user_id: "UTARGET",
      issuer_user_id: "UISSUER",
      reason: "  Late  ",
      late_minutes: 3,
      per_minute: 10,
      spell_id: "S1",
      now: NOW,
    }),
    {
      id: "F1",
      channel_id: "C1",
      target_user_id: "UTARGET",
      issuer_user_id: "UISSUER",
      reason: "Late",
      late_minutes: 3,
      spell_id: "S1",
      pushups: 30,
      created_at: NOW.toISOString(),
    },
  );
});

Deno.test("validatePushups rejects negative zero and non-integer values", () => {
  for (
    const value of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1, MAX_AMOUNT + 1]
  ) {
    assertThrows(
      () => validatePushups(value),
      Error,
      "Amount must be a positive whole number up to 100000000.",
    );
  }
  assertEquals(validatePushups(MAX_AMOUNT), MAX_AMOUNT);
});

Deno.test("newFine rejects invalid fine inputs", () => {
  const base = {
    id: "F1",
    channel_id: "C1",
    target_user_id: "UTARGET",
    issuer_user_id: "UISSUER",
    reason: "reason",
    now: NOW,
  };
  assertThrows(() => newFine({ ...base, pushups: 1, late_minutes: 1 }), Error);
  assertThrows(() => newFine({ ...base }), Error);
  assertThrows(() => newFine({ ...base, pushups: 1, reason: "  " }), Error);
  assertThrows(
    () => newFine({ ...base, pushups: 1, issuer_user_id: "UTARGET" }),
    Error,
  );
});

Deno.test("balanceOf counts only approved repayments for the selected user", () => {
  assertEquals(
    balanceOf("UDEBTOR", [fine()], [
      repayment({ status: "APPROVED" }),
      repayment({ id: "R2", status: "PENDING" }),
      repayment({ id: "R3", status: "REJECTED" }),
      repayment({ id: "R4", user_id: "UOTHER", status: "APPROVED" }),
    ]),
    { fined: 20, repaid: 10, outstanding: 10 },
  );
});

Deno.test("newRepayment rejects over-repayment including existing pending amounts", () => {
  const input = {
    id: "R2",
    channel_id: "C1",
    user_id: "UDEBTOR",
    exercise: "pushups" as const,
    quantity: 11,
    config: CONFIG,
    evidence_type: "link" as const,
    evidence: "https://example.com/proof",
    fines: [fine()],
    repayments: [repayment()],
    now: NOW,
  };
  assertThrows(() => newRepayment(input), Error);
});

Deno.test("newRepayment creates a pending repayment with valid evidence", () => {
  const result = newRepayment({
    id: "R1",
    channel_id: "C1",
    user_id: "UDEBTOR",
    exercise: "pushups" as const,
    quantity: 10,
    config: CONFIG,
    evidence_type: "witness",
    evidence: "UABC123",
    fines: [fine()],
    repayments: [],
    now: NOW,
  });
  assertEquals(
    result,
    repayment({ evidence_type: "witness", evidence: "UABC123" }),
  );
});

Deno.test("newRepayment validates URL and witness evidence", () => {
  const input = {
    id: "R1",
    channel_id: "C1",
    user_id: "UDEBTOR",
    exercise: "pushups" as const,
    quantity: 1,
    config: CONFIG,
    fines: [fine()],
    repayments: [],
    now: NOW,
  };
  for (const evidence_type of ["photo", "video", "link"] as const) {
    assertThrows(
      () => newRepayment({ ...input, evidence_type, evidence: "ftp://bad" }),
      Error,
    );
  }
  assertThrows(
    () =>
      newRepayment({ ...input, evidence_type: "witness", evidence: "UDEBTOR" }),
    Error,
  );
  assertThrows(
    () =>
      newRepayment({
        ...input,
        evidence_type: "witness",
        evidence: "not-a-user",
      }),
    Error,
  );
});

Deno.test("decideRepayment approves and rejects pending repayments", () => {
  const approved = decideRepayment(repayment(), {
    reviewer_id: "UREVIEWER",
    channel_id: "C1",
    decision: "APPROVE",
    fines: [fine()],
    repayments: [],
    now: NOW,
  });
  assertEquals(
    approved,
    repayment({
      status: "APPROVED",
      reviewer_id: "UREVIEWER",
      channel_id: "C1",
      decided_at: NOW.toISOString(),
    }),
  );
  const rejected = decideRepayment(repayment(), {
    reviewer_id: "UREVIEWER",
    channel_id: "C1",
    decision: "REJECT",
    comment: "  Blurry  ",
    fines: [fine()],
    repayments: [],
    now: NOW,
  });
  assertEquals(
    rejected,
    repayment({
      status: "REJECTED",
      reviewer_id: "UREVIEWER",
      channel_id: "C1",
      decided_at: NOW.toISOString(),
      comment: "Blurry",
    }),
  );
});

Deno.test("decideRepayment rejects self reviews missing rejection comments and second decisions", () => {
  assertThrows(() =>
    decideRepayment(repayment(), {
      reviewer_id: "UDEBTOR",
      channel_id: "C1",
      decision: "APPROVE",
      fines: [fine()],
      repayments: [],
      now: NOW,
    }), Error);
  assertThrows(() =>
    decideRepayment(repayment(), {
      reviewer_id: "UREVIEWER",
      channel_id: "C1",
      decision: "REJECT",
      fines: [fine()],
      repayments: [],
      now: NOW,
    }), Error);
  assertThrows(() =>
    decideRepayment(repayment({ status: "APPROVED" }), {
      reviewer_id: "UREVIEWER",
      channel_id: "C1",
      decision: "REJECT",
      comment: "No",
      fines: [fine()],
      repayments: [],
      now: NOW,
    }), Error);
});

Deno.test("decideRepayment prevents approvals beyond the current outstanding debt", () => {
  assertThrows(() =>
    decideRepayment(repayment({ id: "R2", pushups: 11 }), {
      reviewer_id: "UREVIEWER",
      channel_id: "C1",
      decision: "APPROVE",
      fines: [fine()],
      repayments: [repayment({ status: "APPROVED", pushups: 10 })],
      now: NOW,
    }), Error);
});

// Additional behavior coverage retained from the API rewrite.
Deno.test("newFine uses the supplied rate and validates amounts", () => {
  assertEquals(
    fine({ pushups: undefined, late_minutes: 3, per_minute: 7 }).pushups,
    21,
  );
  for (const value of [-1, 0, 1.5, MAX_AMOUNT + 1]) {
    assertThrows(
      () => validatePushups(value),
      Error,
      "Amount must be a positive whole number up to 100000000.",
    );
  }
});

Deno.test("newRepayment converts each exercise and stores its activity", () => {
  const fines = [fine({ pushups: 100 })];
  for (
    const [exercise, quantity] of [
      ["pushups", 10],
      ["squats", 20],
      ["situps", 30],
      ["running", 1000],
    ] as const
  ) {
    const result = newRepayment({
      id: `R-${exercise}`,
      channel_id: "C1",
      user_id: "UDEBTOR",
      exercise,
      quantity,
      config: CONFIG,
      evidence_type: "link",
      evidence: "https://example.com/proof",
      fines,
      repayments: [],
      now: NOW,
    });
    assertEquals([result.pushups, result.exercise, result.quantity], [
      10,
      exercise,
      quantity,
    ]);
  }
});

Deno.test("newRepayment rejects an exact-step violation and over-repayment", () => {
  const input = {
    id: "R1",
    channel_id: "C1",
    user_id: "UDEBTOR",
    exercise: "squats" as const,
    quantity: 1,
    config: CONFIG,
    evidence_type: "link" as const,
    evidence: "https://example.com/proof",
    fines: [fine()],
    repayments: [],
    now: NOW,
  };
  assertThrows(() => newRepayment(input), Error);
  assertThrows(
    () => newRepayment({ ...input, exercise: "pushups", quantity: 30 }),
    Error,
  );
});

Deno.test("repayment values remain fixed after rate changes", () => {
  const submitted = newRepayment({
    id: "R1",
    channel_id: "C1",
    user_id: "UDEBTOR",
    exercise: "squats",
    quantity: 20,
    config: CONFIG,
    evidence_type: "link",
    evidence: "https://example.com/proof",
    fines: [fine()],
    repayments: [],
    now: NOW,
  });
  assertEquals(submitted.pushups, 10);
  assertEquals(
    balanceOf("UDEBTOR", [fine()], [{ ...submitted, status: "APPROVED" }])
      .outstanding,
    10,
  );
});

Deno.test("newRepayment validates evidence and records a pending repayment", () => {
  const result = newRepayment({
    id: "R1",
    channel_id: "C1",
    user_id: "UDEBTOR",
    exercise: "pushups",
    quantity: 10,
    config: CONFIG,
    evidence_type: "witness",
    evidence: "UABC123",
    fines: [fine()],
    repayments: [],
    now: NOW,
  });
  assertEquals(result.status, "PENDING");
  assertEquals(result.evidence, "UABC123");
  assertThrows(
    () =>
      newRepayment({
        id: "R2",
        channel_id: "C1",
        user_id: "UDEBTOR",
        exercise: "pushups",
        quantity: 10,
        config: CONFIG,
        evidence_type: "link",
        evidence: "ftp://bad",
        fines: [fine()],
        repayments: [],
        now: NOW,
      }),
    Error,
  );
});

Deno.test("decideRepayment guards channels, self-review, and excess approvals", () => {
  const decision = {
    reviewer_id: "UREVIEWER",
    decision: "APPROVE" as const,
    fines: [fine()],
    repayments: [],
    now: NOW,
  };
  assertThrows(
    () => decideRepayment(repayment(), { ...decision, channel_id: "C2" }),
    Error,
  );
  assertThrows(
    () =>
      decideRepayment(repayment(), {
        ...decision,
        reviewer_id: "UDEBTOR",
        channel_id: "C1",
      }),
    Error,
  );
  assertThrows(
    () =>
      decideRepayment(repayment({ pushups: 21 }), {
        ...decision,
        channel_id: "C1",
      }),
    Error,
  );
  assertEquals(
    decideRepayment(repayment(), { ...decision, channel_id: "C1" }).status,
    "APPROVED",
  );
});

Deno.test("balance cannot become negative", () => {
  assertEquals(
    balanceOf("UDEBTOR", [fine({ pushups: 10 })], [
      repayment({ pushups: 20, status: "APPROVED" }),
    ]).outstanding,
    0,
  );
});

Deno.test("amount cap clears the largest valid rate-derived fines and repayments", () => {
  // Max fine rate for an 11 minute delay (the old 10000 cap broke at 10 min).
  assertEquals(
    fine({ pushups: undefined, late_minutes: 11, per_minute: 1000 }).pushups,
    11_000,
  );
  // A week late at the max rate.
  assertEquals(
    fine({ pushups: undefined, late_minutes: 10_080, per_minute: 1000 })
      .pushups,
    10_080_000,
  );
  // Largest accepted quantity at the cheapest rate (1 rep = 10 units) is repayable.
  const config = { ...CONFIG, pushups_per_10: 1 };
  const fines = [fine({ pushups: 10_000_000 })];
  assertEquals(
    newRepayment({
      id: "R1",
      channel_id: "C1",
      user_id: "UDEBTOR",
      exercise: "pushups",
      quantity: 1_000_000,
      config,
      evidence_type: "link",
      evidence: "https://example.com/proof",
      fines,
      repayments: [],
      now: NOW,
    }).pushups,
    10_000_000,
  );
  assertThrows(() => fine({ pushups: MAX_AMOUNT + 1 }), Error, "up to");
  assertEquals(fine({ pushups: MAX_AMOUNT }).pushups, MAX_AMOUNT);
});

Deno.test("reviewQueue lists every pending case of others, oldest first", () => {
  const at = (n: number) => new Date(Date.UTC(2026, 9, 1, 0, n)).toISOString();
  const rs = [
    ...Array.from(
      { length: 12 },
      (_, i) =>
        repayment({
          id: `R${String(i).padStart(2, "0")}`,
          created_at: at(12 - i),
        }),
    ),
    repayment({ id: "mine", user_id: "UME", created_at: at(0) }),
    repayment({ id: "done", status: "APPROVED", created_at: at(0) }),
  ];
  const queue = reviewQueue(rs, "UME");
  assertEquals(queue.length, 12);
  assertEquals(queue[0].id, "R11");
  assertEquals(queue[11].id, "R00");
});
