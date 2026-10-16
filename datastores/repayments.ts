import { DefineDatastore, Schema } from "deno-slack-sdk/mod.ts";

export const RepaymentsDatastore = DefineDatastore({
  name: "repayments",
  primary_key: "id",
  attributes: {
    id: { type: Schema.types.string },
    channel_id: { type: Schema.types.string },
    user_id: { type: Schema.types.string },
    pushups: { type: Schema.types.integer },
    exercise: { type: Schema.types.string },
    quantity: { type: Schema.types.integer },
    evidence_type: { type: Schema.types.string },
    evidence: { type: Schema.types.string },
    status: { type: Schema.types.string },
    created_at: { type: Schema.types.string },
    reviewer_id: { type: Schema.types.string },
    decided_at: { type: Schema.types.string },
    comment: { type: Schema.types.string },
  },
});
