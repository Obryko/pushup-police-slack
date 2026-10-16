import { balanceOf, newFine } from "../lib/ledger.ts";
import { fineIssued } from "../lib/messages.ts";
import { getRecord, putRecord } from "../lib/store.ts";
import type { Fine, Repayment } from "../lib/types.ts";
import type { Feature } from "./types.ts";
import { fail, loadConfig, meta, postMessage, queryChannel } from "./util.ts";

const numberValue = (value: string | null | undefined): number | undefined =>
  value == null || value === "" ? undefined : Number(value);

const fineView = (
  ctx: { channel_id: string; user_id: string },
  finePerMinute: number,
  symbol: string,
) => ({
  type: "modal" as const,
  callback_id: "fine_submit",
  private_metadata: meta(ctx),
  title: { type: "plain_text" as const, text: "Issue Fine" },
  submit: { type: "plain_text" as const, text: "Issue" },
  close: { type: "plain_text" as const, text: "Cancel" },
  blocks: [
    {
      type: "input" as const,
      block_id: "target",
      label: { type: "plain_text" as const, text: "Person" },
      element: { type: "users_select" as const, action_id: "target" },
    },
    {
      type: "input" as const,
      block_id: "late_minutes",
      optional: true,
      label: {
        type: "plain_text" as const,
        text: `Minutes late (${finePerMinute} ${symbol} each)`,
      },
      element: {
        type: "number_input" as const,
        action_id: "late_minutes",
        is_decimal_allowed: false,
      },
    },
    {
      type: "input" as const,
      block_id: "pushups",
      optional: true,
      label: { type: "plain_text" as const, text: `Fine amount (${symbol})` },
      element: {
        type: "number_input" as const,
        action_id: "pushups",
        is_decimal_allowed: false,
      },
    },
    {
      type: "input" as const,
      block_id: "reason",
      label: { type: "plain_text" as const, text: "Reason" },
      element: {
        type: "plain_text_input" as const,
        action_id: "reason",
        multiline: true,
      },
    },
  ],
});

async function isChannelMember(
  client: Parameters<Feature["open"]>[0]["client"],
  channel: string,
  user: string,
): Promise<boolean> {
  try {
    let cursor: string | undefined;
    do {
      const response = await client.conversations.members({ channel, cursor });
      if (!response.ok) return true;
      if (response.members?.includes(user)) return true;
      cursor = response.response_metadata?.next_cursor;
    } while (cursor);
    return false;
  } catch {
    return true;
  }
}

export const features: Feature[] = [{
  label: "🚨 Issue Fine",
  actionId: "open_fine",
  async open(ctx) {
    const config = await loadConfig(ctx.client, ctx.channel_id);
    const response = await ctx.client.views.push({
      trigger_id: ctx.trigger_id,
      view: fineView(ctx, config.fine_per_minute, config.currency_symbol),
    });
    if (!response.ok) {
      throw new Error(`Could not open fine form: ${response.error}`);
    }
  },
  submissions: {
    async fine_submit(ctx) {
      const id = `fine-${ctx.view.id}`;
      if (await getRecord<Fine>(ctx.client, "fines", id)) {
        return { response_action: "clear" };
      }
      const values = ctx.view.state.values;
      const target = values.target.target.selected_user;
      if (
        !target || !(await isChannelMember(ctx.client, ctx.channel_id, target))
      ) {
        return fail("target", new Error("That person is not in this channel."));
      }
      try {
        const config = await loadConfig(ctx.client, ctx.channel_id);
        const fine = newFine({
          id,
          channel_id: ctx.channel_id,
          target_user_id: target,
          issuer_user_id: ctx.user_id,
          late_minutes: numberValue(values.late_minutes.late_minutes.value),
          pushups: numberValue(values.pushups.pushups.value),
          per_minute: config.fine_per_minute,
          reason: values.reason.reason.value ?? "",
          now: new Date(),
        });
        await putRecord(ctx.client, "fines", fine);
        const [fines, repayments] = await Promise.all([
          queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
          queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
        ]);
        const balance = balanceOf(target, fines, repayments);
        await postMessage(
          ctx.client,
          ctx.channel_id,
          fineIssued(config, {
            issuer: ctx.user_id,
            target,
            amount: fine.pushups,
            reason: fine.reason,
            lateMinutes: fine.late_minutes,
            outstanding: balance.outstanding,
            seed: fine.id,
          }),
        );
        return { response_action: "clear" };
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        return fail(
          message.includes("yourself")
            ? "target"
            : message.includes("Reason")
            ? "reason"
            : "pushups",
          error,
        );
      }
    },
  },
}];
