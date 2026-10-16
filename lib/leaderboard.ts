import { fmt } from "./economy.ts";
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
  if (start === null || end === null) return true;
  const time = new Date(isoString).getTime();
  return time >= start.getTime() && time < end.getTime();
}

export function buildLeaderboard(
  period: LeaderboardPeriod,
  now: Date,
  config: ChannelConfig,
  fines: Fine[],
  repayments: Repayment[],
): { label: string; rows: LeaderboardRow[] } {
  const { start, end, label } = periodRange(period, now, config);
  const users = new Map<string, {
    periodFined: number;
    periodRepaid: number;
    allTimeFined: number;
    allTimeRepaid: number;
  }>();
  const getUser = (userId: string) => {
    let stats = users.get(userId);
    if (!stats) {
      stats = {
        periodFined: 0,
        periodRepaid: 0,
        allTimeFined: 0,
        allTimeRepaid: 0,
      };
      users.set(userId, stats);
    }
    return stats;
  };

  for (const fine of fines) {
    const stats = getUser(fine.target_user_id);
    stats.allTimeFined += fine.pushups;
    if (inRange(fine.created_at, start, end)) stats.periodFined += fine.pushups;
  }
  for (const repayment of repayments) {
    if (repayment.status !== "APPROVED") continue;
    const stats = getUser(repayment.user_id);
    stats.allTimeRepaid += repayment.pushups;
    if (repayment.decided_at && inRange(repayment.decided_at, start, end)) {
      stats.periodRepaid += repayment.pushups;
    }
  }

  const rows = [...users.entries()].flatMap(([user_id, stats]) => {
    const outstanding = Math.max(0, stats.allTimeFined - stats.allTimeRepaid);
    return stats.periodFined || stats.periodRepaid || outstanding
      ? [{
        user_id,
        fined: stats.periodFined,
        repaid: stats.periodRepaid,
        outstanding,
      }]
      : [];
  });
  rows.sort((a, b) =>
    b.fined - a.fined || b.repaid - a.repaid ||
    b.outstanding - a.outstanding || a.user_id.localeCompare(b.user_id)
  );
  return { label, rows };
}

function titleFor(label: string): string {
  if (label.startsWith("Week")) return "Weekly";
  if (label.startsWith("Sprint")) return "Sprint";
  if (label.startsWith("Q")) return "Quarterly";
  return "All-time";
}

export function formatLeaderboard(
  board: { label: string; rows: LeaderboardRow[] },
  config: Pick<ChannelConfig, "currency_symbol">,
): string {
  if (board.rows.length === 0) {
    return "🏆 No criminals detected. Suspiciously punctual team.";
  }
  const ranks = ["🥇", "🥈", "🥉"];
  return [
    `🏆 *Push-up Police — ${titleFor(board.label)} Leaderboard*`,
    `_${board.label}_`,
    "",
    ...board.rows.map((row, index) =>
      `${ranks[index] ?? `${index + 1}.`} <@${row.user_id}> | Fined: ${
        fmt(config, row.fined)
      } | Repaid: ${fmt(config, row.repaid)} | Owes: ${
        fmt(config, row.outstanding)
      }`
    ),
    "_Sorted by fines in this period; Owes is all-time balance._",
  ].join("\n");
}
