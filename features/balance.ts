import { balanceOf } from "../lib/ledger.ts";
import type { Fine, Repayment } from "../lib/types.ts";
import type { Feature } from "./types.ts";
import { meta, queryChannel } from "./util.ts";
export const features: Feature[] = [{
  label: "Check Balance",
  actionId: "open_balance",
  async open(ctx) {
    const [fines, repayments] = await Promise.all([
      queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
      queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
    ]);
    const balance = balanceOf(ctx.user_id, fines, repayments);
    const r = await ctx.client.views.push({
      trigger_id: ctx.trigger_id,
      view: {
        type: "modal",
        private_metadata: meta(ctx),
        title: { type: "plain_text", text: "Your Balance" },
        close: { type: "plain_text", text: "Close" },
        blocks: [{
          type: "section",
          text: {
            type: "mrkdwn",
            text:
              `*Total fined:* ${balance.fined}\n*Total repaid:* ${balance.repaid}\n*Outstanding:* ${balance.outstanding}`,
          },
        }],
      },
    });
    if (!r.ok) throw new Error(`Could not open balance: ${r.error}`);
  },
}];
