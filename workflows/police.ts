import { DefineWorkflow, Schema } from "deno-slack-sdk/mod.ts";
import { PoliceFunction } from "../functions/police.ts";

const PoliceWorkflow = DefineWorkflow({
  callback_id: "police_workflow",
  title: "Push-up Police",
  description: "Open Push-up Police in this channel",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      channel_id: { type: Schema.slack.types.channel_id },
      user_id: { type: Schema.slack.types.user_id },
    },
    required: ["interactivity", "channel_id", "user_id"],
  },
});

PoliceWorkflow.addStep(PoliceFunction, {
  interactivity: PoliceWorkflow.inputs.interactivity,
  channel_id: PoliceWorkflow.inputs.channel_id,
  user_id: PoliceWorkflow.inputs.user_id,
});

export default PoliceWorkflow;
