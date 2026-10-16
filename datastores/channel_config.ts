import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

export const ChannelConfigDatastore = DefineDatastore({
  name: "channel_config",
  primary_key: "channel_id",
  attributes: {
    channel_id: { type: Schema.types.string },
    sprint_start: { type: Schema.types.string },
    sprint_length_days: { type: Schema.types.integer },
  },
});
