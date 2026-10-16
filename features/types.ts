import type { SlackAPIClient } from "deno-slack-api/types.ts";
import type {
  ActionContext,
  ViewSubmissionContext,
} from "deno-slack-sdk/functions/interactivity/types.ts";

export type PoliceInputs = {
  interactivity: { interactivity_pointer: string };
  channel_id: string;
  user_id: string;
};

type FeatureIdentity = {
  channel_id: string;
  user_id: string;
  trigger_id: string;
  client: SlackAPIClient;
};

export type FeatureOpenContext = ActionContext<PoliceInputs> & FeatureIdentity;
export type FeatureActionContext =
  & ActionContext<PoliceInputs>
  & FeatureIdentity;
export type FeatureSubmissionContext =
  & ViewSubmissionContext<PoliceInputs>
  & FeatureIdentity;

export type ViewSubmissionResponse = {
  response_action: "update" | "errors" | "clear";
  view?: Record<string, unknown>;
  errors?: Record<string, string>;
};

export type Feature = {
  label: string;
  actionId: string;
  open(ctx: FeatureOpenContext): Promise<void>;
  submissions?: Record<
    string,
    (ctx: FeatureSubmissionContext) => Promise<ViewSubmissionResponse | void>
  >;
  actions?: Record<string, (ctx: FeatureActionContext) => Promise<void>>;
};
