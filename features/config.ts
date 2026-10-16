import { defaultConfig, validateSprintConfig } from "../lib/periods.ts";
import { getRecord, putRecord } from "../lib/store.ts";
import type { ChannelConfig } from "../lib/types.ts";
import type { Feature } from "./types.ts";
import { fail, meta, postMessage } from "./util.ts";

const configView = (
  ctx: { channel_id: string; user_id: string },
  config: ChannelConfig,
) => ({
  type: "modal",
  callback_id: "config_submit",
  private_metadata: meta(ctx),
  title: { type: "plain_text", text: "Configure Sprint" },
  submit: { type: "plain_text", text: "Save" },
  close: { type: "plain_text", text: "Cancel" },
  blocks: [
    {
      type: "input",
      block_id: "sprint_start",
      label: { type: "plain_text", text: "Sprint start date" },
      element: {
        type: "datepicker",
        action_id: "sprint_start",
        initial_date: config.sprint_start,
      },
    },
    {
      type: "input",
      block_id: "sprint_length_days",
      label: { type: "plain_text", text: "Sprint length (days)" },
      hint: { type: "plain_text", text: "Default is 14 days." },
      element: {
        type: "number_input",
        action_id: "sprint_length_days",
        is_decimal_allowed: false,
        initial_value: String(config.sprint_length_days),
      },
    },
  ],
});

export const features: Feature[] = [
  {
    label: "Configure Sprint",
    actionId: "open_config",
    async open(ctx) {
      const existing = await getRecord<ChannelConfig>(
        ctx.client,
        "channel_config",
        ctx.channel_id,
      );
      const config = existing ?? defaultConfig(ctx.channel_id);
      const r = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: configView(ctx, config),
      });
      if (!r.ok) {
        throw new Error(`Could not open config form: ${r.error}`);
      }
    },
    submissions: {
      async config_submit(ctx) {
        const values = ctx.view.state.values;
        const start = values.sprint_start?.sprint_start?.selected_date;
        const rawLength = values.sprint_length_days?.sprint_length_days?.value;
        const length = rawLength !== undefined && rawLength !== ""
          ? Number(rawLength)
          : undefined;

        let validated: { sprint_start: string; sprint_length_days: number };
        try {
          validated = validateSprintConfig(start, length);
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          const blockId = msg.includes("Sprint start")
            ? "sprint_start"
            : "sprint_length_days";
          return fail(blockId, error);
        }

        try {
          await putRecord<ChannelConfig>(ctx.client, "channel_config", {
            channel_id: ctx.channel_id,
            sprint_start: validated.sprint_start,
            sprint_length_days: validated.sprint_length_days,
          });
          await postMessage(
            ctx.client,
            ctx.channel_id,
            `🗓️ <@${ctx.user_id}> set the sprint to start ${validated.sprint_start}, ${validated.sprint_length_days} days long.`,
          );
          return { response_action: "clear" };
        } catch (error) {
          return fail("sprint_start", error);
        }
      },
    },
  },
];
