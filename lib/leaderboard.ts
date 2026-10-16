import { periodRange } from "./periods.ts";
import type {
  ChannelConfig,
  Fine,
  LeaderboardPeriod,
  Repayment,
} from "./types.ts";

export type LeaderboardRow = {
  user_id: string;
  fined: number;
  repaid: number;
  outstanding: number;
};

function inRange(
  isoString: string,
  start: Date | null,
  end: Date | null,
): boolean {
  if (start === null || end === null) {
    return true;
  }
  const t = new Date(isoString).getTime();
  return t >= start.getTime() && t < end.getTime();
}

export function buildLeaderboard(
  period: LeaderboardPeriod,
  now: Date,
  config: ChannelConfig,
  fines: Fine[],
  repayments: Repayment[],
): { label: string; rows: LeaderboardRow[] } {
  const { start, end, label } = periodRange(period, now, config);

  const userStats = new Map<
    string,
    {
      periodFined: number;
      periodRepaid: number;
      allTimeFined: number;
      allTimeRepaid: number;
    }
  >();

  function getUser(userId: string) {
    let stats = userStats.get(userId);
    if (!stats) {
      stats = {
        periodFined: 0,
        periodRepaid: 0,
        allTimeFined: 0,
        allTimeRepaid: 0,
      };
      userStats.set(userId, stats);
    }
    return stats;
  }

  for (const f of fines) {
    const stats = getUser(f.target_user_id);
    stats.allTimeFined += f.pushups;
    if (inRange(f.created_at, start, end)) {
      stats.periodFined += f.pushups;
    }
  }

  for (const r of repayments) {
    if (r.status !== "APPROVED") {
      continue;
    }
    const stats = getUser(r.user_id);
    stats.allTimeRepaid += r.pushups;
    const inPeriod = r.decided_at
      ? inRange(r.decided_at, start, end)
      : (start === null && end === null);
    if (inPeriod) {
      stats.periodRepaid += r.pushups;
    }
  }

  const rows: LeaderboardRow[] = [];
  for (const [userId, stats] of userStats) {
    const outstanding = stats.allTimeFined - stats.allTimeRepaid;
    if (
      stats.periodFined !== 0 ||
      stats.periodRepaid !== 0 ||
      outstanding !== 0
    ) {
      rows.push({
        user_id: userId,
        fined: stats.periodFined,
        repaid: stats.periodRepaid,
        outstanding,
      });
    }
  }

  rows.sort((a, b) => {
    if (b.outstanding !== a.outstanding) {
      return b.outstanding - a.outstanding;
    }
    if (b.fined !== a.fined) {
      return b.fined - a.fined;
    }
    if (a.user_id < b.user_id) return -1;
    if (a.user_id > b.user_id) return 1;
    return 0;
  });

  return { label, rows };
}

export function formatLeaderboard(board: {
  label: string;
  rows: LeaderboardRow[];
}): string {
  if (board.rows.length === 0) {
    return "No push-ups recorded for this period 🎉";
  }

  const lines = [
    `*Leaderboard — ${board.label}*`,
    "_Fined/Repaid are for this period; Outstanding is the current all-time balance._",
    "",
    ...board.rows.map(
      (row, idx) =>
        `${
          idx + 1
        }. <@${row.user_id}>  fined ${row.fined} · repaid ${row.repaid} · owes ${row.outstanding}`,
    ),
  ];

  return lines.join("\n");
}
