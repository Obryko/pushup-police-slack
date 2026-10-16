import {
  fmt,
  kmText,
  parseQuantity,
  rateText,
  validateEconomy,
} from "../lib/economy.ts";
import { settingsChanged } from "../lib/messages.ts";
import { validateSprintConfig } from "../lib/periods.ts";
import { putRecord } from "../lib/store.ts";
import type { ChannelConfig, Exercise } from "../lib/types.ts";
import type { Feature } from "./types.ts";
import { fail, loadConfig, meta, postMessage } from "./util.ts";

const numberValue = (value: string | null | undefined): number =>
  Number(value ?? "");
const exercises: Exercise[] = ["pushups", "squats", "situps", "running"];

function textInput(
  id: "currency_name" | "currency_symbol",
  label: string,
  value: string,
) {
  return {
    type: "input" as const,
    block_id: id,
    label: { type: "plain_text" as const, text: label },
    element: {
      type: "plain_text_input" as const,
      action_id: id,
      initial_value: value,
    },
  };
}
function numberInput(
  id:
    | "fine_per_minute"
    | "pushups_per_10"
    | "squats_per_10"
    | "situps_per_10"
    | "sprint_length_days",
  label: string,
  value: number,
) {
  return {
    type: "input" as const,
    block_id: id,
    label: { type: "plain_text" as const, text: label },
    element: {
      type: "number_input" as const,
      action_id: id,
      is_decimal_allowed: false,
      initial_value: String(value),
    },
  };
}
const configView = (
  ctx: { channel_id: string; user_id: string },
  config: ChannelConfig,
) => ({
  type: "modal" as const,
  callback_id: "config_submit",
  private_metadata: meta(ctx),
  title: { type: "plain_text" as const, text: "⚙️ Economy Settings" },
  submit: { type: "plain_text" as const, text: "Save" },
  close: { type: "plain_text" as const, text: "Cancel" },
  blocks: [
    {
      type: "section" as const,
      text: {
        type: "mrkdwn" as const,
        text: "*Current rates*\nFine: " + fmt(config, config.fine_per_minute) +
          " per minute\n" +
          exercises.map((exercise) => rateText(config, exercise)).join("\n"),
      },
    },
    textInput("currency_name", "Currency name", config.currency_name),
    textInput("currency_symbol", "Currency symbol", config.currency_symbol),
    numberInput("fine_per_minute", "Fine per minute", config.fine_per_minute),
    numberInput(
      "pushups_per_10",
      "Push-ups per 10 units",
      config.pushups_per_10,
    ),
    numberInput("squats_per_10", "Squats per 10 units", config.squats_per_10),
    numberInput("situps_per_10", "Sit-ups per 10 units", config.situps_per_10),
    {
      type: "input" as const,
      block_id: "running_m_per_10",
      label: { type: "plain_text" as const, text: "Running km per 10 units" },
      hint: {
        type: "plain_text" as const,
        text: "Running is in km (e.g. 1 or 0.5).",
      },
      element: {
        type: "plain_text_input" as const,
        action_id: "running_m_per_10",
        initial_value: kmText(config.running_m_per_10).replace(" km", ""),
      },
    },
    {
      type: "input" as const,
      block_id: "sprint_start",
      label: { type: "plain_text" as const, text: "Sprint start date" },
      element: {
        type: "datepicker" as const,
        action_id: "sprint_start",
        initial_date: config.sprint_start,
      },
    },
    numberInput(
      "sprint_length_days",
      "Sprint length (days)",
      config.sprint_length_days,
    ),
  ],
});

export const features: Feature[] = [{
  label: "⚙️ Economy Settings",
  actionId: "open_config",
  async open(ctx) {
    const response = await ctx.client.views.push({
      trigger_id: ctx.trigger_id,
      view: configView(ctx, await loadConfig(ctx.client, ctx.channel_id)),
    });
    if (!response.ok) {
      throw new Error("Could not open config form: " + response.error);
    }
  },
  submissions: {
    async config_submit(ctx) {
      const values = ctx.view.state.values;
      let running_m_per_10 = Number.NaN;
      let runningError: string | undefined;
      try {
        running_m_per_10 = parseQuantity(
          "running",
          values.running_m_per_10.running_m_per_10.value,
        );
      } catch (error) {
        runningError = error instanceof Error ? error.message : String(error);
      }
      const economy = validateEconomy({
        currency_name: values.currency_name.currency_name.value ?? "",
        currency_symbol: values.currency_symbol.currency_symbol.value ?? "",
        fine_per_minute: numberValue(
          values.fine_per_minute.fine_per_minute.value,
        ),
        pushups_per_10: numberValue(values.pushups_per_10.pushups_per_10.value),
        squats_per_10: numberValue(values.squats_per_10.squats_per_10.value),
        situps_per_10: numberValue(values.situps_per_10.situps_per_10.value),
        running_m_per_10,
      });
      const errors: Record<string, string> = { ...economy.errors };
      if (runningError) errors.running_m_per_10 = runningError;
      let sprint:
        | { sprint_start: string; sprint_length_days: number }
        | undefined;
      try {
        sprint = validateSprintConfig(
          values.sprint_start.sprint_start.selected_date,
          numberValue(values.sprint_length_days.sprint_length_days.value),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors[
          message.includes("Sprint start")
            ? "sprint_start"
            : "sprint_length_days"
        ] = message;
      }
      if (Object.keys(errors).length) {
        return { response_action: "errors" as const, errors };
      }
      try {
        const config: ChannelConfig = {
          ...await loadConfig(ctx.client, ctx.channel_id),
          ...economy.value!,
          ...sprint!,
          channel_id: ctx.channel_id,
        };
        await putRecord(ctx.client, "channel_config", config);
        const summary = [
          "Fine: " + fmt(config, config.fine_per_minute) + " per minute",
          ...exercises.map((exercise) => rateText(config, exercise)),
          "Sprint: " + config.sprint_start + ", " + config.sprint_length_days +
          " days",
        ].join("\n");
        await postMessage(
          ctx.client,
          ctx.channel_id,
          settingsChanged(config, { user: ctx.user_id, summary }),
        );
        return { response_action: "clear" };
      } catch (error) {
        return fail("sprint_start", error);
      }
    },
  },
}];
