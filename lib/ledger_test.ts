import { assertEquals, assertThrows } from "@std/assert";
import {
  balanceOf,
  decideRepayment,
  newFine,
  newRepayment,
  validatePushups,
} from "./ledger.ts";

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
  for (const value of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1, 10001]) {
    assertThrows(() => validatePushups(value), Error);
  }
  assertEquals(validatePushups(10000), 10000);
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
    pushups: 11,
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
    pushups: 10,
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
    pushups: 1,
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
      decided_at: NOW.toISOString(),
    }),
  );
  const rejected = decideRepayment(repayment(), {
    reviewer_id: "UREVIEWER",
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
      decided_at: NOW.toISOString(),
      comment: "Blurry",
    }),
  );
});

Deno.test("decideRepayment rejects self reviews missing rejection comments and second decisions", () => {
  assertThrows(() =>
    decideRepayment(repayment(), {
      reviewer_id: "UDEBTOR",
      decision: "APPROVE",
      fines: [fine()],
      repayments: [],
      now: NOW,
    }), Error);
  assertThrows(() =>
    decideRepayment(repayment(), {
      reviewer_id: "UREVIEWER",
      decision: "REJECT",
      fines: [fine()],
      repayments: [],
      now: NOW,
    }), Error);
  assertThrows(() =>
    decideRepayment(repayment({ status: "APPROVED" }), {
      reviewer_id: "UREVIEWER",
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
      decision: "APPROVE",
      fines: [fine()],
      repayments: [repayment({ status: "APPROVED", pushups: 10 })],
      now: NOW,
    }), Error);
});
