import type { SlackAPIClient } from "deno-slack-api/types.ts";
import { queryAll } from "../lib/store.ts";

// Every modal a feature opens must set private_metadata with this, or police.ts cannot recover the channel/user.
export const meta = (
  ctx: { channel_id: string; user_id: string },
  extra: Record<string, unknown> = {},
): string =>
  JSON.stringify({
    channel_id: ctx.channel_id,
    user_id: ctx.user_id,
    ...extra,
  });

export const queryChannel = <T>(
  client: SlackAPIClient,
  datastore: string,
  channel_id: string,
): Promise<T[]> =>
  queryAll<T>(client, datastore, {
    expression: "#c = :c",
    values: { ":c": channel_id },
    names: { "#c": "channel_id" },
  });

export async function postMessage(
  client: SlackAPIClient,
  channel: string,
  text: string,
): Promise<void> {
  const r = await client.chat.postMessage({ channel, text });
  if (!r.ok) throw new Error(`Could not post to Slack: ${r.error}`);
}

// For errors raised from button actions, where there is no input block to attach an error to.
export async function tellUser(
  client: SlackAPIClient,
  channel: string,
  user: string,
  text: string,
): Promise<void> {
  await client.chat.postEphemeral({ channel, user, text });
}

// View-submission error attached to an input block_id.
export const fail = (block_id: string, e: unknown) => ({
  response_action: "errors" as const,
  errors: { [block_id]: e instanceof Error ? e.message : String(e) },
});
