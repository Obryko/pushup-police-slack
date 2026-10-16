import { assertEquals, assertRejects } from "@std/assert";
import type { SlackAPIClient } from "deno-slack-api/types.ts";
import { isChannelMember, MEMBERSHIP_UNVERIFIED } from "./util.ts";

const clientWith = (
  pages: Array<Record<string, unknown> | Error>,
): SlackAPIClient => {
  let i = 0;
  return {
    conversations: {
      members: () => {
        const page = pages[i++];
        return page instanceof Error
          ? Promise.reject(page)
          : Promise.resolve(page);
      },
    },
  } as unknown as SlackAPIClient;
};

Deno.test("isChannelMember finds members across pages and rejects strangers", async () => {
  const pages = () => [
    { ok: true, members: ["U1"], response_metadata: { next_cursor: "n" } },
    { ok: true, members: ["U2"], response_metadata: { next_cursor: "" } },
  ];
  assertEquals(await isChannelMember(clientWith(pages()), "C1", "U2"), true);
  assertEquals(await isChannelMember(clientWith(pages()), "C1", "U9"), false);
});

Deno.test("isChannelMember does not fail open when Slack errors", async () => {
  for (
    const page of [{ ok: false, error: "missing_scope" }, new Error("network")]
  ) {
    await assertRejects(
      () => isChannelMember(clientWith([page]), "C1", "U1"),
      Error,
      MEMBERSHIP_UNVERIFIED,
    );
  }
});
