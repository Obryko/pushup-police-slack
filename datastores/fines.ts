import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

export const FinesDatastore = DefineDatastore({
  name: "fines",
  primary_key: "id",
  attributes: {
    id: { type: Schema.types.string },
    channel_id: { type: Schema.types.string },
    target_user_id: { type: Schema.types.string },
    issuer_user_id: { type: Schema.types.string },
    pushups: { type: Schema.types.integer },
    reason: { type: Schema.types.string },
    late_minutes: { type: Schema.types.integer },
    spell_id: { type: Schema.types.string },
    created_at: { type: Schema.types.string },
  },
});
