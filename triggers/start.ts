import { TriggerContextData, TriggerTypes } from "deno-slack-api/mod.ts";
import type { Trigger } from "deno-slack-sdk/types.ts";
import PoliceWorkflow from "../workflows/police.ts";

const startTrigger: Trigger<typeof PoliceWorkflow.definition> = {
  type: TriggerTypes.Shortcut,
  name: "Push-up Police",
  description: "Open Push-up Police in this channel",
  workflow: `#/workflows/${PoliceWorkflow.definition.callback_id}`,
  inputs: {
    interactivity: { value: TriggerContextData.Shortcut.interactivity },
    channel_id: { value: TriggerContextData.Shortcut.channel_id },
    user_id: { value: TriggerContextData.Shortcut.user_id },
  },
};

export default startTrigger;
