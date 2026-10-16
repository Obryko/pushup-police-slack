import type { ChannelConfig } from "./types.ts";

type Currency = Pick<ChannelConfig, "currency_symbol">;

export const hash = (seed: string): number => {
  let value = 0;
  for (let index = 0; index < seed.length; index++) {
    value = ((value << 5) - value + seed.charCodeAt(index)) | 0;
  }
  return value >>> 0;
};

export const pickVariant = <T>(variants: T[], seed: string): T =>
  variants[hash(seed) % variants.length];

export const esc = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const evidenceLink = (url: string): string => {
  const href = new URL(url).href.replace(
    /[|<>]/g,
    (character) => encodeURIComponent(character),
  );
  return `<${href}|evidence link>`;
};

const money = (currency: Currency, amount: number): string =>
  `${amount} ${currency.currency_symbol}`;
const mention = (user: string): string => `<@${user}>`;
const eta = (epoch: number, iso: string): string =>
  `<!date^${epoch}^{date_short_pretty} {time}|${iso}>`;

export function fineIssued(
  currency: Currency,
  input: {
    issuer: string;
    target: string;
    amount: number;
    reason: string;
    lateMinutes?: number;
    outstanding: number;
    seed: string;
  },
): string {
  const late = input.lateMinutes === undefined
    ? ""
    : ` *Late by:* ${input.lateMinutes} min\n`;
  const detail = `*Reason:* ${esc(input.reason)}\n${late}*Fine:* ${
    money(currency, input.amount)
  }\n*Outstanding:* ${money(currency, input.outstanding)}`;
  return pickVariant([
    `🚨 *Case filed:* ${mention(input.issuer)} fined ${
      mention(input.target)
    }.\n${detail}`,
    `👮 *Push-up Police ruling:* ${
      mention(input.target)
    } owes a fitness tribute, issued by ${mention(input.issuer)}.\n${detail}`,
    `💪 *Court order for* ${mention(input.target)} — ${
      mention(input.issuer)
    } has blown the whistle.\n${detail}`,
  ], input.seed);
}

export function spellCast(input: {
  user: string;
  reason: string;
  etaEpoch: number;
  etaIso: string;
  seed: string;
}): string {
  const detail = `*Reason:* ${esc(input.reason)}\n*ETA:* ${
    eta(input.etaEpoch, input.etaIso)
  }`;
  return pickVariant([
    `🪄 ${mention(input.user)} cast a punctuality spell.\n${detail}`,
    `🧙 ${mention(input.user)} has invoked a temporary alibi spell.\n${detail}`,
    `✨ Spell logged for ${
      mention(input.user)
    }. The wizard clock is ticking.\n${detail}`,
  ], input.seed);
}

export const spellOnTime = (input: { user: string; seed: string }): string =>
  pickVariant([
    `✨ ${
      mention(input.user)
    } arrived on time. The spell dissolves without a hearing.`,
    `🧙 ${mention(input.user)} beat the wizard clock — case closed.`,
  ], input.seed);

export const spellLate = (
  input: { user: string; minutes: number; seed: string },
): string =>
  pickVariant([
    `⏰ ${
      mention(input.user)
    } arrived *${input.minutes} min late*. A judge must now decide the spell.`,
    `⚖️ Wizard clock verdict: ${
      mention(input.user)
    } is *${input.minutes} min late*. Awaiting a judge.`,
  ], input.seed);

export const spellWaived = (
  input: { judge: string; user: string; seed: string },
): string =>
  pickVariant([
    `🕊️ ${mention(input.judge)} waived ${
      mention(input.user)
    }'s spell lateness. Court is merciful today.`,
    `👨‍⚖️ ${mention(input.judge)} dismissed ${
      mention(input.user)
    }'s spell case. No fitness sentence.`,
  ], input.seed);

export function spellFined(
  currency: Currency,
  input: {
    judge: string;
    user: string;
    minutes: number;
    amount: number;
    seed: string;
  },
): string {
  return pickVariant([
    `🔨 ${mention(input.judge)} fined ${
      mention(input.user)
    } for *${input.minutes} min late*: *${money(currency, input.amount)}*.`,
    `⚖️ Spell judgment: ${mention(input.user)} owes *${
      money(currency, input.amount)
    }* for *${input.minutes} min*; ruled by ${mention(input.judge)}.`,
    `👨‍⚖️ ${mention(input.judge)} converted ${
      mention(input.user)
    }'s *${input.minutes} min* delay into a *${
      money(currency, input.amount)
    }* fitness fine.`,
  ], input.seed);
}

export function repaymentSubmitted(
  _currency: Currency,
  input: { user: string; activity: string; seed: string },
): string {
  return pickVariant([
    `💪 ${
      mention(input.user)
    } submitted a repayment: *${input.activity}*. It awaits another member's review.`,
    `🏋️ Repayment filed by ${
      mention(input.user)
    }: *${input.activity}*. A fellow court member must review it.`,
    `✅ ${
      mention(input.user)
    } logged *${input.activity}* toward the debt. Pending another member's review.`,
  ], input.seed);
}

export function repaymentApproved(
  currency: Currency,
  input: {
    reviewer: string;
    user: string;
    activity: string;
    outstanding: number;
    seed: string;
  },
): string {
  return pickVariant([
    `✅ ${mention(input.reviewer)} approved ${
      mention(input.user)
    }'s repayment: *${input.activity}*. *Outstanding:* ${
      money(currency, input.outstanding)
    }.`,
    `🎉 Court-approved by ${mention(input.reviewer)}: ${
      mention(input.user)
    } completed *${input.activity}*. *Outstanding:* ${
      money(currency, input.outstanding)
    }.`,
    `💪 ${mention(input.reviewer)} accepted ${
      mention(input.user)
    }'s *${input.activity}*. *Outstanding:* ${
      money(currency, input.outstanding)
    }.`,
  ], input.seed);
}

export const repaymentRejected = (input: {
  reviewer: string;
  user: string;
  activity: string;
  comment: string;
  seed: string;
}): string =>
  pickVariant([
    `❌ ${mention(input.reviewer)} rejected ${
      mention(input.user)
    }'s repayment (*${input.activity}*). *Comment:* ${esc(input.comment)}`,
    `⚖️ ${mention(input.reviewer)} sent ${
      mention(input.user)
    }'s *${input.activity}* back for review. *Comment:* ${esc(input.comment)}`,
    `🏋️ Repayment rejected by ${mention(input.reviewer)} for ${
      mention(input.user)
    }. *Activity:* ${input.activity}\n*Comment:* ${esc(input.comment)}`,
  ], input.seed);

export const balanceText = (
  currency: Currency,
  input: { fined: number; repaid: number; outstanding: number },
): string =>
  input.outstanding === 0
    ? `💸 *Fined:* ${money(currency, input.fined)}\n✅ *Repaid:* ${
      money(currency, input.repaid)
    }\n🎉 *Outstanding:* ${money(currency, 0)} — debt-free.`
    : `💸 *Fined:* ${money(currency, input.fined)}\n✅ *Repaid:* ${
      money(currency, input.repaid)
    }\n📉 *Outstanding:* ${
      money(currency, input.outstanding)
    }. Keep those reps coming.`;

export const settingsChanged = (
  _currency: Currency,
  input: { user: string; summary: string },
): string =>
  `⚙️ ${
    mention(input.user)
  } updated the Push-up Police economy.\n${input.summary}\n_New rates apply to future fines and repayments only; existing records keep their value._`;

export const EMPTY_REVIEW =
  "⚖️ The courtroom is empty. Justice is taking a coffee break.";
export const EMPTY_BOARD =
  "🔮 The spell board is clear. Suspiciously punctual wizards.";
