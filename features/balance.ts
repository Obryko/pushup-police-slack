import { balanceOf } from "../lib/ledger.ts";
import { balanceText } from "../lib/messages.ts";
import type { Fine, Repayment } from "../lib/types.ts";
import type { Feature } from "./types.ts";
import { loadConfig, meta, queryChannel } from "./util.ts";

export const features: Feature[] = [{
  label: "💸 Check Balance",
  actionId: "open_balance",
  async open(ctx) {
    const [fines, repayments, config] = await Promise.all([
      queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
      queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
      loadConfig(ctx.client, ctx.channel_id),
    ]);
    const balance = balanceOf(ctx.user_id, fines, repayments);
    const response = await ctx.client.views.push({
      trigger_id: ctx.trigger_id,
      view: {
        type: "modal",
        private_metadata: meta(ctx),
        title: { type: "plain_text", text: "Your Balance" },
        close: { type: "plain_text", text: "Close" },
        blocks: [{
          type: "section",
          text: { type: "mrkdwn", text: balanceText(config, balance) },
        }],
      },
    });
    if (!response.ok) {
      throw new Error(`Could not open balance: ${response.error}`);
    }
  },
}];
