import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

export const SpellsDatastore = DefineDatastore({
  name: "spells",
  primary_key: "id",
  attributes: {
    id: { type: Schema.types.string },
    channel_id: { type: Schema.types.string },
    user_id: { type: Schema.types.string },
    reason: { type: Schema.types.string },
    eta: { type: Schema.types.string },
    status: { type: Schema.types.string },
    created_at: { type: Schema.types.string },
    arrived_at: { type: Schema.types.string },
    judge_id: { type: Schema.types.string },
    decision: { type: Schema.types.string },
    fine_id: { type: Schema.types.string },
    decided_at: { type: Schema.types.string },
  },
});
