// Per-channel exercise economy. All maths is integer-only: a rate says "N reps (or metres)
// are worth RATE_BLOCK currency units", so value = quantity * RATE_BLOCK / N must divide exactly.
import type { ChannelConfig, Exercise, Repayment } from "./types.ts";

export const RATE_BLOCK = 10;
export const EXERCISES: Exercise[] = ["pushups", "squats", "situps", "running"];

export const DEFAULT_ECONOMY = {
  currency_name: "Push-up Units",
  currency_symbol: "PU",
  fine_per_minute: 10,
  pushups_per_10: 10,
  squats_per_10: 20,
  situps_per_10: 30,
  running_m_per_10: 1000,
};

type Economy = Pick<
  ChannelConfig,
  | "currency_name"
  | "currency_symbol"
  | "fine_per_minute"
  | "pushups_per_10"
  | "squats_per_10"
  | "situps_per_10"
  | "running_m_per_10"
>;

export const RATE_KEY = {
  pushups: "pushups_per_10",
  squats: "squats_per_10",
  situps: "situps_per_10",
  running: "running_m_per_10",
} as const;

const EXERCISE_LABEL: Record<Exercise, { emoji: string; unit: string }> = {
  pushups: { emoji: "💪", unit: "push-ups" },
  squats: { emoji: "🦵", unit: "squats" },
  situps: { emoji: "🔥", unit: "sit-ups" },
  running: { emoji: "🏃", unit: "running" },
};
export const exerciseName = (e: Exercise): string => EXERCISE_LABEL[e].unit;
export const exerciseEmoji = (e: Exercise): string => EXERCISE_LABEL[e].emoji;

const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);

// "12 PU"
export const fmt = (c: Pick<ChannelConfig, "currency_symbol">, n: number) =>
  `${n} ${c.currency_symbol}`;

// Metres -> "2 km", "0.5 km", "1.25 km" (exact, no float maths).
export function kmText(metres: number): string {
  const whole = Math.floor(metres / 1000);
  const frac = String(metres % 1000).padStart(3, "0").replace(/0+$/, "");
  return `${whole}${frac ? `.${frac}` : ""} km`;
}

// "20 squats", "2 km running"
export function quantityText(e: Exercise, quantity: number): string {
  return e === "running"
    ? `${kmText(quantity)} running`
    : `${quantity} ${EXERCISE_LABEL[e].unit}`;
}

// "🏃 2 km running = 20 PU"
export const activityText = (
  c: Pick<ChannelConfig, "currency_symbol">,
  e: Exercise,
  quantity: number,
  value: number,
) => `${exerciseEmoji(e)} ${quantityText(e, quantity)} = ${fmt(c, value)}`;

// Legacy repayments (no exercise) were push-ups.
export const repaymentText = (
  c: Pick<ChannelConfig, "currency_symbol">,
  r: Repayment,
) =>
  activityText(c, r.exercise ?? "pushups", r.quantity ?? r.pushups, r.pushups);

// "20 squats = 10 PU"
export const rateText = (c: ChannelConfig, e: Exercise) =>
  `${quantityText(e, c[RATE_KEY[e]])} = ${fmt(c, RATE_BLOCK)}`;

// Smallest allowed quantity step (reps, or metres for running).
export const step = (c: ChannelConfig, e: Exercise): number => {
  const rate = c[RATE_KEY[e]];
  return rate / gcd(rate, RATE_BLOCK);
};

const stepText = (c: ChannelConfig, e: Exercise) =>
  e === "running" ? kmText(step(c, e)) : `${step(c, e)}`;

// Parse a user-entered amount into reps, or metres for running ("2.5" km -> 2500).
export function parseQuantity(e: Exercise, raw: string | null | undefined) {
  const text = (raw ?? "").trim();
  const pattern = e === "running" ? /^\d+(\.\d{1,3})?$/ : /^\d+$/;
  if (!pattern.test(text)) {
    throw new Error(
      e === "running"
        ? "Distance must be in km with at most 3 decimals, like 2 or 1.5."
        : `${EXERCISE_LABEL[e].unit} must be a whole number.`,
    );
  }
  const [whole, frac = ""] = text.split(".");
  const quantity = e === "running"
    ? Number(whole) * 1000 + Number(frac.padEnd(3, "0"))
    : Number(text);
  if (
    !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1_000_000
  ) {
    throw new Error("That amount is out of range.");
  }
  return quantity;
}

// Exact conversion; throws (naming the allowed step) when the amount does not divide evenly.
export function toUnits(
  c: ChannelConfig,
  e: Exercise,
  quantity: number,
): number {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new Error("Amount must be positive.");
  }
  const scaled = quantity * RATE_BLOCK;
  const rate = c[RATE_KEY[e]];
  if (scaled % rate !== 0) {
    throw new Error(
      `${EXERCISE_LABEL[e].unit} must come in multiples of ${stepText(c, e)} (${
        rateText(c, e)
      }).`,
    );
  }
  return scaled / rate;
}

const FORBIDDEN = /[<>&*_~`|\n\r]/;

// Validates the settings form. `errors` is keyed by form field name; `value` is set only when valid.
export function validateEconomy(input: Record<keyof Economy, unknown>): {
  value?: Economy;
  errors: Partial<Record<keyof Economy, string>>;
} {
  const errors: Partial<Record<keyof Economy, string>> = {};
  const text = (
    key: "currency_name" | "currency_symbol",
    max: number,
    label: string,
  ) => {
    const v = typeof input[key] === "string"
      ? (input[key] as string).trim()
      : "";
    if (!v || v.length > max || FORBIDDEN.test(v)) {
      errors[key] =
        `${label} must be 1-${max} characters, without < > & * _ ~ \` |.`;
    }
    return v;
  };
  const whole = (key: keyof Economy, max: number, label: string) => {
    const v = input[key];
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > max) {
      errors[key] = `${label} must be a whole number from 1 to ${max}.`;
    }
    return v as number;
  };
  const value: Economy = {
    currency_name: text("currency_name", 24, "Currency name"),
    currency_symbol: text("currency_symbol", 8, "Currency symbol"),
    fine_per_minute: whole("fine_per_minute", 1000, "Fine per minute"),
    pushups_per_10: whole("pushups_per_10", 100_000, "Push-ups"),
    squats_per_10: whole("squats_per_10", 100_000, "Squats"),
    situps_per_10: whole("situps_per_10", 100_000, "Sit-ups"),
    running_m_per_10: whole("running_m_per_10", 100_000_000, "Running"),
  };
  return Object.keys(errors).length ? { errors } : { value, errors };
}
