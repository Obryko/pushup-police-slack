import { balanceOf, newFine } from "../lib/ledger.ts";
import { newId, putRecord } from "../lib/store.ts";
import type { Fine, Repayment } from "../lib/types.ts";
import type { Feature } from "./types.ts";
import { fail, meta, postMessage, queryChannel } from "./util.ts";

const fineView = (ctx: { channel_id: string; user_id: string }) => ({
  type: "modal",
  callback_id: "fine_submit",
  private_metadata: meta(ctx),
  title: { type: "plain_text", text: "Issue Fine" },
  submit: { type: "plain_text", text: "Issue" },
  close: { type: "plain_text", text: "Cancel" },
  blocks: [
    {
      type: "input",
      block_id: "target",
      label: { type: "plain_text", text: "Person" },
      element: { type: "users_select", action_id: "target" },
    },
    {
      type: "input",
      block_id: "late_minutes",
      optional: true,
      label: { type: "plain_text", text: "Minutes late" },
      element: {
        type: "number_input",
        action_id: "late_minutes",
        is_decimal_allowed: false,
      },
    },
    {
      type: "input",
      block_id: "pushups",
      optional: true,
      label: { type: "plain_text", text: "Push-ups" },
      element: {
        type: "number_input",
        action_id: "pushups",
        is_decimal_allowed: false,
      },
    },
    {
      type: "input",
      block_id: "reason",
      label: { type: "plain_text", text: "Reason" },
      element: {
        type: "plain_text_input",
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
      const r = await client.conversations.members({ channel, cursor });
      if (!r.ok) return true;
      if (r.members?.includes(user)) return true;
      cursor = r.response_metadata?.next_cursor;
    } while (cursor);
    return false;
  } catch {
    return true;
  }
}
// Slack sends null for an empty optional number_input; Number(null) would be 0.
const numberValue = (value: string | null | undefined): number | undefined =>
  value == null || value === "" ? undefined : Number(value);
export const features: Feature[] = [{
  label: "Issue Fine",
  actionId: "open_fine",
  async open(ctx) {
    const r = await ctx.client.views.push({
      trigger_id: ctx.trigger_id,
      view: fineView(ctx),
    });
    if (!r.ok) throw new Error(`Could not open fine form: ${r.error}`);
  },
  submissions: {
    async fine_submit(ctx) {
      const values = ctx.view.state.values;
      const target = values.target.target.selected_user;
      if (
        !target || !(await isChannelMember(ctx.client, ctx.channel_id, target))
      ) return fail("target", new Error("That person is not in this channel."));
      try {
        const fine = newFine({
          id: newId(),
          channel_id: ctx.channel_id,
          target_user_id: target,
          issuer_user_id: ctx.user_id,
          late_minutes: numberValue(values.late_minutes.late_minutes.value),
          pushups: numberValue(values.pushups.pushups.value),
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
          `🚨 <@${ctx.user_id}> fined <@${target}> ${fine.pushups} push-ups — ${fine.reason}${
            fine.late_minutes ? ` (${fine.late_minutes} min late)` : ""
          }. <@${target}> now owes ${balance.outstanding}.`,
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
