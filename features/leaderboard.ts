import { buildLeaderboard, formatLeaderboard } from "../lib/leaderboard.ts";
import type { Fine, LeaderboardPeriod, Repayment } from "../lib/types.ts";
import type { Feature } from "./types.ts";
import { fail, loadConfig, meta, queryChannel } from "./util.ts";

const leaderboardFormView = (ctx: { channel_id: string; user_id: string }) => ({
  type: "modal",
  callback_id: "leaderboard_submit",
  private_metadata: meta(ctx),
  title: { type: "plain_text", text: "Leaderboard" },
  submit: { type: "plain_text", text: "Show" },
  close: { type: "plain_text", text: "Cancel" },
  blocks: [
    {
      type: "input",
      block_id: "period",
      label: { type: "plain_text", text: "Period" },
      element: {
        type: "radio_buttons",
        action_id: "period",
        initial_option: {
          text: { type: "plain_text", text: "Weekly" },
          value: "week",
        },
        options: [
          { text: { type: "plain_text", text: "Weekly" }, value: "week" },
          {
            text: { type: "plain_text", text: "Sprint" },
            value: "sprint",
          },
          {
            text: { type: "plain_text", text: "Quarterly" },
            value: "quarter",
          },
          { text: { type: "plain_text", text: "All-time" }, value: "all" },
        ],
      },
    },
  ],
});

function toSectionBlocks(
  text: string,
): Array<{ type: "section"; text: { type: "mrkdwn"; text: string } }> {
  if (text.length <= 3000) {
    return [{ type: "section", text: { type: "mrkdwn", text } }];
  }
  const blocks: Array<{
    type: "section";
    text: { type: "mrkdwn"; text: string };
  }> = [];
  const lines = text.split("\n");
  let current = "";
  for (const line of lines) {
    if (current && current.length + line.length + 1 > 3000) {
      blocks.push({
        type: "section",
        text: { type: "mrkdwn", text: current },
      });
      current = line;
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: current },
    });
  }
  return blocks;
}

const leaderboardResultView = (
  ctx: { channel_id: string; user_id: string },
  blocks: Array<{ type: "section"; text: { type: "mrkdwn"; text: string } }>,
) => ({
  type: "modal",
  private_metadata: meta(ctx),
  title: { type: "plain_text", text: "Leaderboard" },
  close: { type: "plain_text", text: "Close" },
  blocks,
});

export const features: Feature[] = [
  {
    label: "🏆 Leaderboard",
    actionId: "open_leaderboard",
    async open(ctx) {
      const r = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: leaderboardFormView(ctx),
      });
      if (!r.ok) {
        throw new Error(`Could not open leaderboard form: ${r.error}`);
      }
    },
    submissions: {
      async leaderboard_submit(ctx) {
        const selected = ctx.view.state.values.period?.period?.selected_option
          ?.value;
        const period: LeaderboardPeriod =
          selected === "sprint" || selected === "quarter" || selected === "all"
            ? selected
            : "week";

        try {
          const [fines, repayments, config] = await Promise.all([
            queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
            queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
            loadConfig(ctx.client, ctx.channel_id),
          ]);
          const board = buildLeaderboard(
            period,
            new Date(),
            config,
            fines,
            repayments,
          );

          const totalRows = board.rows.length;
          const cappedRows = totalRows > 25
            ? board.rows.slice(0, 25)
            : board.rows;
          let text = formatLeaderboard({
            label: board.label,
            rows: cappedRows,
          }, config);
          if (totalRows > 25) {
            text += `\n+${totalRows - 25} more`;
          }

          const blocks = toSectionBlocks(text);
          return {
            response_action: "update",
            view: leaderboardResultView(ctx, blocks),
          };
        } catch (error) {
          return fail("period", error);
        }
      },
    },
  },
];
