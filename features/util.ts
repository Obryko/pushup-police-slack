import type { SlackAPIClient } from "deno-slack-api/types.ts";
import { normalizeConfig } from "../lib/periods.ts";
import { getRecord, queryAll } from "../lib/store.ts";
import type { ChannelConfig } from "../lib/types.ts";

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

// The channel's economy settings with defaults filled in (also for records saved before the economy existed).
export async function loadConfig(
  client: SlackAPIClient,
  channel_id: string,
): Promise<ChannelConfig> {
  return normalizeConfig(
    channel_id,
    await getRecord<ChannelConfig>(client, "channel_config", channel_id),
  );
}

// Announcements never throw: by the time we announce, the record is already saved, so a failed
// post must not turn into a user-facing error (and a retry). Returns whether the post worked.
export async function postMessage(
  client: SlackAPIClient,
  channel: string,
  text: string,
): Promise<boolean> {
  try {
    const r = await client.chat.postMessage({ channel, text });
    if (r.ok) return true;
    console.warn("Could not post to Slack:", r.error);
  } catch (error) {
    console.warn("Could not post to Slack:", error);
  }
  return false;
}

// For errors raised from button actions, where there is no input block to attach an error to.
export async function tellUser(
  client: SlackAPIClient,
  channel: string,
  user: string,
  text: string,
): Promise<void> {
  try {
    await client.chat.postEphemeral({ channel, user, text });
  } catch (error) {
    console.warn("Could not notify user:", error);
  }
}

// View-submission error attached to an input block_id.
export const fail = (block_id: string, e: unknown) => ({
  response_action: "errors" as const,
  errors: { [block_id]: e instanceof Error ? e.message : String(e) },
});

export const MEMBERSHIP_UNVERIFIED =
  "🕵️ Couldn't verify channel membership right now. Try again in a moment.";

// True/false when Slack answers; throws MEMBERSHIP_UNVERIFIED when it can't, so a failed
// lookup is never mistaken for "is a member".
export async function isChannelMember(
  client: SlackAPIClient,
  channel: string,
  user: string,
): Promise<boolean> {
  try {
    let cursor: string | undefined;
    do {
      const response = await client.conversations.members({ channel, cursor });
      if (!response.ok) throw new Error(response.error);
      if (response.members?.includes(user)) return true;
      cursor = response.response_metadata?.next_cursor;
    } while (cursor);
    return false;
  } catch (error) {
    console.warn("Could not verify channel membership:", error);
    throw new Error(MEMBERSHIP_UNVERIFIED);
  }
}
