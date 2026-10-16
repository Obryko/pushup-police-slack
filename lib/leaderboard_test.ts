import { assertEquals } from "@std/assert";
import { buildLeaderboard, formatLeaderboard } from "./leaderboard.ts";
import { defaultConfig } from "./periods.ts";
import type { Fine, Repayment } from "./types.ts";

const CONFIG = defaultConfig("C1");

const NOW = new Date("2026-10-16T12:00:00.000Z"); // Week of 2026-10-12 to 2026-10-19

function fine(
  target_user_id: string,
  pushups: number,
  created_at: string,
  id = `F_${Math.random()}`,
): Fine {
  return {
    id,
    channel_id: "C1",
    target_user_id,
    issuer_user_id: "UISSUER",
    pushups,
    reason: "Late to standup",
    created_at,
  };
}

function repayment(
  user_id: string,
  pushups: number,
  status: "PENDING" | "APPROVED" | "REJECTED",
  created_at: string,
  decided_at?: string,
  id = `R_${Math.random()}`,
): Repayment {
  return {
    id,
    channel_id: "C1",
    user_id,
    pushups,
    evidence_type: "link",
    evidence: "https://example.com/proof",
    status,
    created_at,
    decided_at,
  };
}

Deno.test("buildLeaderboard counts fines by created_at and repayments by decided_at", () => {
  const fines: Fine[] = [
    // Fine created inside current week (2026-10-12 to 2026-10-19)
    fine("U1", 30, "2026-10-14T09:00:00.000Z"),
    // Fine created prior to current week
    fine("U1", 20, "2026-10-01T09:00:00.000Z"),
  ];

  const repayments: Repayment[] = [
    // Repayment created prior to current week, but approved inside current week
    repayment(
      "U1",
      10,
      "APPROVED",
      "2026-10-05T09:00:00.000Z",
      "2026-10-15T10:00:00.000Z",
    ),
    // Repayment created inside current week, but approved in a later week
    repayment(
      "U1",
      5,
      "APPROVED",
      "2026-10-16T09:00:00.000Z",
      "2026-10-22T10:00:00.000Z",
    ),
  ];

  const board = buildLeaderboard("week", NOW, CONFIG, fines, repayments);
  assertEquals(board.label, "Week of 2026-10-12");
  assertEquals(board.rows, [
    {
      user_id: "U1",
      fined: 30, // only fine created 2026-10-14
      repaid: 10, // only repayment decided 2026-10-15
      outstanding: 50 - 15, // all-time fined (50) - all-time approved repaid (15) = 35
    },
  ]);
});

Deno.test("buildLeaderboard ignores PENDING and REJECTED repayments", () => {
  const fines: Fine[] = [
    fine("U1", 50, "2026-10-14T09:00:00.000Z"),
  ];
  const repayments: Repayment[] = [
    repayment(
      "U1",
      15,
      "PENDING",
      "2026-10-14T10:00:00.000Z",
      "2026-10-14T11:00:00.000Z",
    ),
    repayment(
      "U1",
      20,
      "REJECTED",
      "2026-10-14T10:00:00.000Z",
      "2026-10-14T11:00:00.000Z",
    ),
    repayment(
      "U1",
      10,
      "APPROVED",
      "2026-10-14T10:00:00.000Z",
      "2026-10-14T11:00:00.000Z",
    ),
  ];

  const board = buildLeaderboard("week", NOW, CONFIG, fines, repayments);
  assertEquals(board.rows, [
    {
      user_id: "U1",
      fined: 50,
      repaid: 10,
      outstanding: 40,
    },
  ]);
});

Deno.test("buildLeaderboard outstanding is independent of period and includes users with only past debt", () => {
  const fines: Fine[] = [
    fine("U_PAST", 40, "2026-05-01T00:00:00.000Z"),
  ];
  const repayments: Repayment[] = [];

  const board = buildLeaderboard("week", NOW, CONFIG, fines, repayments);
  assertEquals(board.rows, [
    {
      user_id: "U_PAST",
      fined: 0,
      repaid: 0,
      outstanding: 40,
    },
  ]);
});

Deno.test("buildLeaderboard excludes users when all three columns are zero", () => {
  const fines: Fine[] = [
    fine("U_ZERO", 20, "2026-05-01T00:00:00.000Z"),
  ];
  const repayments: Repayment[] = [
    repayment(
      "U_ZERO",
      20,
      "APPROVED",
      "2026-05-01T01:00:00.000Z",
      "2026-05-01T02:00:00.000Z",
    ),
  ];

  const board = buildLeaderboard("week", NOW, CONFIG, fines, repayments);
  assertEquals(board.rows, []);
});

Deno.test("buildLeaderboard sorts by period fined desc, repaid desc, outstanding desc, then user_id asc", () => {
  const fines: Fine[] = [
    fine("U_E", 10, "2026-10-14T00:00:00.000Z"), // outstanding 10, fined 10
    fine("U_B", 50, "2026-10-13T00:00:00.000Z"), // outstanding 50, fined 50
    fine("U_A", 30, "2026-10-12T00:00:00.000Z"), // outstanding 30, fined 30
    fine("U_D", 30, "2026-10-15T00:00:00.000Z"), // outstanding 30, fined 40 (past repayment -10)
    fine("U_C", 30, "2026-10-15T00:00:00.000Z"), // outstanding 30, fined 40 (past repayment -10)
    fine("U_D", 10, "2026-10-15T01:00:00.000Z"),
    fine("U_C", 10, "2026-10-15T01:00:00.000Z"),
    // Equal period fines and repayments: past debt breaks the tie before user ID.
    fine("U_A_OUT", 20, "2026-10-14T00:00:00.000Z"),
    fine("U_Z_OUT", 20, "2026-10-14T00:00:00.000Z"),
    fine("U_Z_OUT", 10, "2026-10-01T00:00:00.000Z"),
    fine("U_Z_REPAY", 20, "2026-10-14T00:00:00.000Z"),
  ];
  const repayments: Repayment[] = [
    repayment(
      "U_D",
      10,
      "APPROVED",
      "2026-10-15T02:00:00.000Z",
      "2026-10-15T03:00:00.000Z",
    ),
    repayment(
      "U_C",
      10,
      "APPROVED",
      "2026-10-15T02:00:00.000Z",
      "2026-10-15T03:00:00.000Z",
    ),
    repayment(
      "U_Z_REPAY",
      5,
      "APPROVED",
      "2026-10-15T02:00:00.000Z",
      "2026-10-15T03:00:00.000Z",
    ),
  ];

  // Outstanding summary:
  // U_B: outstanding 50, fined 50
  // U_C: outstanding 30, fined 40, user_id "U_C"
  // U_D: outstanding 30, fined 40, user_id "U_D"
  // U_A: outstanding 30, fined 30
  // U_E: outstanding 10, fined 10

  const board = buildLeaderboard("week", NOW, CONFIG, fines, repayments);
  assertEquals(board.rows.map((r) => r.user_id), [
    "U_B",
    "U_C",
    "U_D",
    "U_A",
    "U_Z_REPAY",
    "U_Z_OUT",
    "U_A_OUT",
    "U_E",
  ]);
});

Deno.test("formatLeaderboard returns friendly message on empty board", () => {
  const result = formatLeaderboard({
    label: "Week of 2026-10-12",
    rows: [],
  }, CONFIG);
  assertEquals(result, "🏆 No criminals detected. Suspiciously punctual team.");
});

Deno.test("formatLeaderboard renders title, explanatory note, and row lines", () => {
  const result = formatLeaderboard({
    label: "Sprint 2026-10-05 \u2013 2026-10-18",
    rows: [
      { user_id: "U123", fined: 30, repaid: 10, outstanding: 20 },
      { user_id: "U456", fined: 20, repaid: 0, outstanding: 20 },
    ],
  }, CONFIG);

  const expected = [
    "🏆 *Push-up Police — Sprint Leaderboard*",
    "_Sprint 2026-10-05 \u2013 2026-10-18_",
    "",
    "🥇 <@U123> | Fined: 30 PU | Repaid: 10 PU | Owes: 20 PU",
    "🥈 <@U456> | Fined: 20 PU | Repaid: 0 PU | Owes: 20 PU",
    "_Sorted by fines in this period; Owes is all-time balance._",
  ].join("\n");

  assertEquals(result, expected);
});

Deno.test("buildLeaderboard period bounds are inclusive start, exclusive end for fines and approvals", () => {
  const fines = [
    fine("U1", 1, "2026-10-12T00:00:00.000Z"), // exactly week start: in
    fine("U1", 2, "2026-10-18T23:59:59.999Z"), // last ms of week: in
    fine("U1", 4, "2026-10-19T00:00:00.000Z"), // exactly week end: out
    fine("U1", 8, "2026-10-11T23:59:59.999Z"), // just before start: out
  ];
  const repayments = [
    repayment(
      "U1",
      1,
      "APPROVED",
      "2026-10-01T00:00:00.000Z",
      "2026-10-12T00:00:00.000Z",
    ),
    repayment(
      "U1",
      2,
      "APPROVED",
      "2026-10-01T00:00:00.000Z",
      "2026-10-19T00:00:00.000Z",
    ),
    repayment(
      "U1",
      4,
      "APPROVED",
      "2026-10-01T00:00:00.000Z",
      "2026-10-11T23:59:59.999Z",
    ),
    repayment("U1", 8, "PENDING", "2026-10-13T00:00:00.000Z"),
  ];
  const row = buildLeaderboard("week", NOW, CONFIG, fines, repayments).rows
    .find(
      (r) => r.user_id === "U1",
    );
  assertEquals(row?.fined, 3);
  assertEquals(row?.repaid, 1);
  // Outstanding is all-time: fined 15 - approved 7
  assertEquals(row?.outstanding, 8);
});

// Additional behavior coverage retained from the API rewrite.
const addedFine = (
  user: string,
  pushups: number,
  created_at: string,
): Fine => ({
  id: `${user}-${created_at}`,
  channel_id: "C1",
  target_user_id: user,
  issuer_user_id: "UI",
  pushups,
  reason: "Late",
  created_at,
});
const addedRepayment = (
  user: string,
  pushups: number,
  decided_at: string,
): Repayment => ({
  id: `${user}-${decided_at}`,
  channel_id: "C1",
  user_id: user,
  pushups,
  evidence_type: "link",
  evidence: "https://example.com",
  status: "APPROVED",
  created_at: decided_at,
  decided_at,
});

Deno.test("leaderboard ranks by period fines rather than all-time outstanding", () => {
  const board = buildLeaderboard("week", NOW, CONFIG, [
    addedFine("UHIGH_DEBT", 100, "2026-01-01T00:00:00.000Z"),
    addedFine("UHIGH_DEBT", 1, "2026-10-14T00:00:00.000Z"),
    addedFine("URECENT", 10, "2026-10-14T00:00:00.000Z"),
  ], []);
  assertEquals(board.rows.map((row) => row.user_id), ["URECENT", "UHIGH_DEBT"]);
});

Deno.test("leaderboard uses all-time balance but period activity", () => {
  const board = buildLeaderboard("week", NOW, CONFIG, [
    addedFine("U1", 20, "2026-10-14T00:00:00.000Z"),
    addedFine("U1", 30, "2026-10-01T00:00:00.000Z"),
  ], [addedRepayment("U1", 10, "2026-10-15T00:00:00.000Z")]);
  assertEquals(board.rows, [{
    user_id: "U1",
    fined: 20,
    repaid: 10,
    outstanding: 40,
  }]);
});

Deno.test("formatLeaderboard renders ranks, units, and empty state", () => {
  const board = {
    label: "Week of 2026-10-12",
    rows: [
      { user_id: "U1", fined: 20, repaid: 10, outstanding: 10 },
      { user_id: "U2", fined: 10, repaid: 0, outstanding: 10 },
      { user_id: "U3", fined: 5, repaid: 0, outstanding: 5 },
      { user_id: "U4", fined: 1, repaid: 0, outstanding: 1 },
    ],
  };
  assertEquals(
    formatLeaderboard(board, { ...CONFIG, currency_symbol: "⚡" }),
    [
      "🏆 *Push-up Police — Weekly Leaderboard*",
      "_Week of 2026-10-12_",
      "",
      "🥇 <@U1> | Fined: 20 ⚡ | Repaid: 10 ⚡ | Owes: 10 ⚡",
      "🥈 <@U2> | Fined: 10 ⚡ | Repaid: 0 ⚡ | Owes: 10 ⚡",
      "🥉 <@U3> | Fined: 5 ⚡ | Repaid: 0 ⚡ | Owes: 5 ⚡",
      "4. <@U4> | Fined: 1 ⚡ | Repaid: 0 ⚡ | Owes: 1 ⚡",
      "_Sorted by fines in this period; Owes is all-time balance._",
    ].join("\n"),
  );
  assertEquals(
    formatLeaderboard({ label: "All time", rows: [] }, CONFIG),
    "🏆 No criminals detected. Suspiciously punctual team.",
  );
});
