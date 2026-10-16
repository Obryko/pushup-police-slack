import { assertEquals } from "@std/assert";
import { buildLeaderboard, formatLeaderboard } from "./leaderboard.ts";
import type { ChannelConfig, Fine, Repayment } from "./types.ts";

const CONFIG: ChannelConfig = {
  channel_id: "C1",
  sprint_start: "2026-01-05",
  sprint_length_days: 14,
};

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

Deno.test("buildLeaderboard sorts by outstanding desc, then fined desc, then user_id asc", () => {
  const fines: Fine[] = [
    fine("U_E", 10, "2026-10-14T00:00:00.000Z"), // outstanding 10, fined 10
    fine("U_B", 50, "2026-10-13T00:00:00.000Z"), // outstanding 50, fined 50
    fine("U_A", 30, "2026-10-12T00:00:00.000Z"), // outstanding 30, fined 30
    fine("U_D", 30, "2026-10-15T00:00:00.000Z"), // outstanding 30, fined 40 (past repayment -10)
    fine("U_C", 30, "2026-10-15T00:00:00.000Z"), // outstanding 30, fined 40 (past repayment -10)
    fine("U_D", 10, "2026-10-15T01:00:00.000Z"),
    fine("U_C", 10, "2026-10-15T01:00:00.000Z"),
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
    "U_E",
  ]);
});

Deno.test("formatLeaderboard returns friendly message on empty board", () => {
  const result = formatLeaderboard({
    label: "Week of 2026-10-12",
    rows: [],
  });
  assertEquals(result, "No push-ups recorded for this period 🎉");
});

Deno.test("formatLeaderboard renders title, explanatory note, and row lines", () => {
  const result = formatLeaderboard({
    label: "Sprint 2026-10-05 \u2013 2026-10-18",
    rows: [
      { user_id: "U123", fined: 30, repaid: 10, outstanding: 20 },
      { user_id: "U456", fined: 20, repaid: 0, outstanding: 20 },
    ],
  });

  const expected = [
    "*Leaderboard — Sprint 2026-10-05 \u2013 2026-10-18*",
    "_Fined/Repaid are for this period; Outstanding is the current all-time balance._",
    "",
    "1. <@U123>  fined 30 · repaid 10 · owes 20",
    "2. <@U456>  fined 20 · repaid 0 · owes 20",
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
