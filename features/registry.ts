import { features as balanceFeatures } from "./balance.ts";
import { features as configFeatures } from "./config.ts";
import { features as fineFeatures } from "./fine.ts";
import { features as leaderboardFeatures } from "./leaderboard.ts";
import { features as repaymentFeatures } from "./repayment.ts";
import { features as spellsFeatures } from "./spells.ts";
import type { Feature } from "./types.ts";

export const features: Feature[] = [
  ...fineFeatures,
  ...balanceFeatures,
  ...repaymentFeatures,
  ...spellsFeatures,
  ...leaderboardFeatures,
  ...configFeatures,
];
