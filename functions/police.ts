import { DefineFunction, Schema, SlackFunction } from "deno-slack-sdk/mod.ts";
import { features } from "../features/registry.ts";
import type {
  FeatureActionContext,
  FeatureSubmissionContext,
  PoliceInputs,
} from "../features/types.ts";

export const PoliceFunction = DefineFunction({
  callback_id: "police",
  title: "Push-up Police",
  description: "Open the Push-up Police menu",
  source_file: "functions/police.ts",
  input_parameters: {
    properties: {
      interactivity: { type: Schema.slack.types.interactivity },
      channel_id: { type: Schema.slack.types.channel_id },
      user_id: { type: Schema.slack.types.user_id },
    },
    required: ["interactivity", "channel_id", "user_id"],
  },
  output_parameters: { properties: {}, required: [] },
});

type Metadata = Pick<PoliceInputs, "channel_id" | "user_id">;

function metadataFrom(
  view: { private_metadata?: string } | undefined,
): Metadata {
  if (!view?.private_metadata) {
    throw new Error("Missing Push-up Police metadata");
  }
  const metadata = JSON.parse(view.private_metadata) as Metadata;
  if (!metadata.channel_id || !metadata.user_id) {
    throw new Error("Invalid Push-up Police metadata");
  }
  return metadata;
}

function actionContext<
  T extends {
    body: {
      view?: { private_metadata?: string };
      interactivity: { interactivity_pointer: string };
    };
    client: FeatureActionContext["client"];
  },
>(
  ctx: T,
): T & Pick<FeatureActionContext, "channel_id" | "user_id" | "trigger_id"> {
  return {
    ...ctx,
    ...metadataFrom(ctx.body.view),
    trigger_id: ctx.body.interactivity.interactivity_pointer,
  };
}

function submissionContext<
  T extends {
    body: { interactivity: { interactivity_pointer: string } };
    view: { private_metadata?: string };
    client: FeatureSubmissionContext["client"];
  },
>(
  ctx: T,
): T & Pick<FeatureSubmissionContext, "channel_id" | "user_id" | "trigger_id"> {
  return {
    ...ctx,
    ...metadataFrom(ctx.view),
    trigger_id: ctx.body.interactivity.interactivity_pointer,
  };
}

const police = SlackFunction(PoliceFunction, async ({ inputs, client }) => {
  const menuBlocks = features.length === 0
    ? [{
      type: "section",
      text: { type: "mrkdwn", text: "No actions available." },
    }]
    : [{
      type: "context",
      elements: [{
        type: "mrkdwn",
        text: "🚨 Protecting punctuality, one push-up at a time. 💪",
      }],
    }, {
      type: "actions",
      elements: features.map((feature) => ({
        type: "button",
        text: { type: "plain_text", text: feature.label },
        action_id: feature.actionId,
      })),
    }];

  const response = await client.views.open({
    trigger_id: inputs.interactivity.interactivity_pointer,
    view: {
      type: "modal",
      callback_id: "police_menu",
      private_metadata: JSON.stringify({
        channel_id: inputs.channel_id,
        user_id: inputs.user_id,
      }),
      title: { type: "plain_text", text: "⚖️ PUSH-UP POLICE" },
      close: { type: "plain_text", text: "Close" },
      notify_on_close: true,
      blocks: menuBlocks,
    },
  });
  if (!response.ok) return { error: `Could not open menu: ${response.error}` };
  return { completed: false };
});

for (const feature of features) {
  police.addBlockActionsHandler(feature.actionId, async (ctx) => {
    await feature.open(actionContext(ctx));
  });

  for (const [actionId, handler] of Object.entries(feature.actions ?? {})) {
    police.addBlockActionsHandler(actionId, async (ctx) => {
      await handler(actionContext(ctx));
    });
  }

  for (
    const [callbackId, handler] of Object.entries(feature.submissions ?? {})
  ) {
    police.addViewSubmissionHandler(callbackId, async (ctx) => {
      const result = await handler(submissionContext(ctx));
      if (result?.response_action === "clear") {
        await ctx.client.functions.completeSuccess({
          function_execution_id: ctx.body.function_data.execution_id,
          outputs: {},
        });
      }
      return result;
    });
  }
}

export default police.addViewClosedHandler(/.*/, async ({ body, client }) => {
  await client.functions.completeSuccess({
    function_execution_id: body.function_data.execution_id,
    outputs: {},
  });
});
