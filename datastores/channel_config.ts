import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

export const ChannelConfigDatastore = DefineDatastore({
  name: "channel_config",
  primary_key: "channel_id",
  attributes: {
    channel_id: { type: Schema.types.string },
    sprint_start: { type: Schema.types.string },
    sprint_length_days: { type: Schema.types.integer },
    currency_name: { type: Schema.types.string },
    currency_symbol: { type: Schema.types.string },
    fine_per_minute: { type: Schema.types.integer },
    pushups_per_10: { type: Schema.types.integer },
    squats_per_10: { type: Schema.types.integer },
    situps_per_10: { type: Schema.types.integer },
    running_m_per_10: { type: Schema.types.integer },
  },
});
