import { DEFAULT_ECONOMY } from "./economy.ts";
import {
  type ChannelConfig,
  DEFAULT_SPRINT_DAYS,
  type LeaderboardPeriod,
} from "./types.ts";

export const DEFAULT_SPRINT_START = "2026-01-05";

const MS_PER_DAY = 86_400_000;

function formatUtcYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function defaultConfig(channel_id: string): ChannelConfig {
  if (!channel_id || typeof channel_id !== "string") {
    throw new Error("Channel ID is required.");
  }
  return {
    channel_id,
    sprint_start: DEFAULT_SPRINT_START,
    sprint_length_days: DEFAULT_SPRINT_DAYS,
    ...DEFAULT_ECONOMY,
  };
}

// Stored records from before the economy existed lack its fields; fill them with defaults.
export function normalizeConfig(
  channel_id: string,
  stored?: Partial<ChannelConfig>,
): ChannelConfig {
  return { ...defaultConfig(channel_id), ...stored };
}

export function validateSprintConfig(
  start: unknown,
  length: unknown,
): { sprint_start: string; sprint_length_days: number } {
  if (typeof start !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    throw new Error("Sprint start must be a date in YYYY-MM-DD format.");
  }
  const [yStr, mStr, dStr] = start.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    throw new Error("Sprint start must be a valid calendar date.");
  }

  if (
    typeof length !== "number" ||
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > 90
  ) {
    throw new Error(
      "Sprint length must be a positive integer of at most 90 days.",
    );
  }

  return { sprint_start: start, sprint_length_days: length };
}

export function periodRange(
  period: LeaderboardPeriod,
  now: Date,
  config: ChannelConfig,
): { start: Date | null; end: Date | null; label: string } {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new Error("Invalid date provided for now.");
  }

  switch (period) {
    case "week": {
      const day = now.getUTCDay(); // 0 is Sunday, 1 is Monday, ..., 6 is Saturday
      const daysSinceMonday = (day + 6) % 7;
      const startMs = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() - daysSinceMonday,
        0,
        0,
        0,
        0,
      );
      const endMs = startMs + 7 * MS_PER_DAY;
      const start = new Date(startMs);
      const end = new Date(endMs);
      return {
        start,
        end,
        label: `Week of ${formatUtcYmd(start)}`,
      };
    }

    case "sprint": {
      const [syStr, smStr, sdStr] = config.sprint_start.split("-");
      const anchorMs = Date.UTC(
        Number(syStr),
        Number(smStr) - 1,
        Number(sdStr),
        0,
        0,
        0,
        0,
      );
      const sprintMs = config.sprint_length_days * MS_PER_DAY;
      const diff = now.getTime() - anchorMs;
      const sprintIndex = Math.floor(diff / sprintMs);
      const startMs = anchorMs + sprintIndex * sprintMs;
      const endMs = startMs + sprintMs;
      const start = new Date(startMs);
      const end = new Date(endMs);
      const inclusiveEnd = new Date(endMs - MS_PER_DAY);
      return {
        start,
        end,
        label: `Sprint ${formatUtcYmd(start)} \u2013 ${
          formatUtcYmd(inclusiveEnd)
        }`,
      };
    }

    case "quarter": {
      const qIndex = Math.floor(now.getUTCMonth() / 3);
      const startYear = now.getUTCFullYear();
      const startMonth = qIndex * 3;
      const start = new Date(Date.UTC(startYear, startMonth, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(startYear, startMonth + 3, 1, 0, 0, 0, 0));
      return {
        start,
        end,
        label: `Q${qIndex + 1} ${startYear}`,
      };
    }

    case "all": {
      return {
        start: null,
        end: null,
        label: "All time",
      };
    }

    default: {
      const _exhaustiveCheck: never = period;
      throw new Error(`Unknown leaderboard period: ${_exhaustiveCheck}`);
    }
  }
}
