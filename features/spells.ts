import { newFine } from "../lib/ledger.ts";
import { getRecord, newId, putRecord } from "../lib/store.ts";
import {
  judgeSpell,
  lateMinutes,
  newSpell,
  reportArrival,
} from "../lib/spells.ts";
import type { Spell } from "../lib/types.ts";
import type { Feature, FeatureActionContext } from "./types.ts";
import { fail, meta, postMessage, queryChannel, tellUser } from "./util.ts";

const spells = "spells";
const fines = "fines";

function boardView(
  ctx: Pick<FeatureActionContext, "channel_id" | "user_id">,
  spells: Spell[],
) {
  const active = spells.filter((spell) => spell.status === "ACTIVE").slice(
    0,
    10,
  );
  const blocks: Record<string, unknown>[] = active.length === 0
    ? [{
      type: "section",
      text: { type: "mrkdwn", text: "No active spells in this channel." },
    }]
    : active.flatMap((spell) => {
      const late = lateMinutes(spell, new Date());
      const epoch = Math.floor(new Date(spell.eta).getTime() / 1000);
      const buttons = spell.user_id === ctx.user_id
        ? (spell.arrived_at ? [] : [{
          type: "button",
          text: { type: "plain_text", text: "I've arrived" },
          action_id: "spell_arrived",
          value: spell.id,
        }])
        : late > 0
        ? [
          {
            type: "button",
            text: { type: "plain_text", text: "Waive" },
            action_id: "spell_waive",
            value: spell.id,
          },
          {
            type: "button",
            text: { type: "plain_text", text: "Fine" },
            action_id: "spell_fine",
            value: spell.id,
            style: "danger",
          },
        ]
        : [];
      return [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text:
              `<@${spell.user_id}> — ${spell.reason}\nETA <!date^${epoch}^{date_short_pretty} {time}|${spell.eta}>${
                late > 0 ? ` • *${late} min late*` : ""
              }`,
          },
        },
        ...(buttons.length === 0
          ? []
          : [{ type: "actions", elements: buttons }]),
      ];
    });
  return {
    type: "modal",
    callback_id: "spell_board",
    private_metadata: meta(ctx),
    title: { type: "plain_text", text: "Spell Board" },
    close: { type: "plain_text", text: "Close" },
    blocks,
  };
}

async function refreshBoard(ctx: FeatureActionContext): Promise<void> {
  // A failed refresh (modal closed, API blip) must not fail an already-recorded action.
  try {
    const view = boardView(
      ctx,
      await queryChannel<Spell>(ctx.client, spells, ctx.channel_id),
    );
    await ctx.client.views.update({ view_id: ctx.body.view!.id, view });
  } catch (error) {
    console.warn("Could not refresh Spell Board", error);
  }
}

async function judge(
  ctx: FeatureActionContext,
  spellId: string,
  decision: "WAIVED" | "FINED",
): Promise<void> {
  try {
    const spell = await getRecord<Spell>(ctx.client, spells, spellId);
    if (!spell) throw new Error("Spell no longer exists");
    const now = new Date();
    const late = lateMinutes(spell, now);
    const fineId = `fine-${spell.id}`;
    const judged = judgeSpell(spell, {
      judge_id: ctx.user_id,
      decision,
      ...(decision === "FINED" ? { fine_id: fineId } : {}),
      now,
    });
    // Validate the fine before touching the datastore.
    const fine = decision === "FINED"
      ? newFine({
        id: fineId,
        channel_id: spell.channel_id,
        target_user_id: spell.user_id,
        issuer_user_id: ctx.user_id,
        late_minutes: late,
        spell_id: spell.id,
        reason: `Late: ${spell.reason}`.slice(0, 200),
        now,
      })
      : undefined;
    // Decision first, fine only after we confirmed we won: a losing judge never leaves a fine behind.
    await putRecord(ctx.client, spells, judged);
    const saved = await getRecord<Spell>(ctx.client, spells, spell.id);
    if (saved?.status !== "JUDGED" || saved.judge_id !== ctx.user_id) {
      await tellUser(
        ctx.client,
        ctx.channel_id,
        ctx.user_id,
        "Another judge decided first.",
      );
    } else if (fine) {
      try {
        await putRecord(ctx.client, fines, fine);
      } catch (error) {
        await putRecord(ctx.client, spells, spell); // roll the decision back
        throw error;
      }
      await postMessage(
        ctx.client,
        ctx.channel_id,
        `⚖️ <@${ctx.user_id}> fined <@${spell.user_id}> ${fine.pushups} push-ups for being ${late} min late`,
      );
    } else {
      await postMessage(
        ctx.client,
        ctx.channel_id,
        `⚖️ <@${ctx.user_id}> waived <@${spell.user_id}>'s penalty`,
      );
    }
  } catch (error) {
    await tellUser(
      ctx.client,
      ctx.channel_id,
      ctx.user_id,
      error instanceof Error ? error.message : String(error),
    );
  }
  await refreshBoard(ctx);
}

export const features: Feature[] = [{
  label: "Cast Spell 🪄",
  actionId: "open_spell",
  async open(ctx) {
    const eta = Math.floor((Date.now() + 30 * 60_000) / 1000);
    const response = await ctx.client.views.push({
      trigger_id: ctx.trigger_id,
      view: {
        type: "modal",
        callback_id: "spell_submit",
        private_metadata: meta(ctx),
        title: { type: "plain_text", text: "Cast Spell" },
        submit: { type: "plain_text", text: "Cast" },
        close: { type: "plain_text", text: "Cancel" },
        blocks: [{
          type: "input",
          block_id: "reason",
          label: { type: "plain_text", text: "Reason" },
          element: {
            type: "plain_text_input",
            action_id: "reason",
            multiline: true,
          },
        }, {
          type: "input",
          block_id: "eta",
          label: { type: "plain_text", text: "Arrival ETA" },
          element: {
            type: "datetimepicker",
            action_id: "eta",
            initial_date_time: eta,
          },
        }],
      },
    });
    if (!response.ok) {
      throw new Error(`Could not open spell form: ${response.error}`);
    }
  },
  submissions: {
    async spell_submit(ctx) {
      try {
        const values = ctx.view.state.values as Record<
          string,
          Record<string, Record<string, unknown>>
        >;
        const reason = values.reason.reason.value as string;
        const epoch = values.eta.eta.selected_date_time as number | null;
        if (!epoch) return fail("eta", new Error("Arrival ETA is required."));
        const spell = newSpell({
          id: newId(),
          channel_id: ctx.channel_id,
          user_id: ctx.user_id,
          reason,
          eta: new Date(epoch * 1000),
          now: new Date(),
        });
        await putRecord(ctx.client, spells, spell);
        const eta = Math.floor(new Date(spell.eta).getTime() / 1000);
        await postMessage(
          ctx.client,
          ctx.channel_id,
          `🪄 <@${ctx.user_id}> cast a spell: ${spell.reason} — ETA <!date^${eta}^{date_short_pretty} {time}|${spell.eta}>.`,
        );
        return { response_action: "clear" };
      } catch (error) {
        return fail("reason", error);
      }
    },
  },
}, {
  label: "Spell Board",
  actionId: "open_spell_board",
  async open(ctx) {
    const response = await ctx.client.views.push({
      trigger_id: ctx.trigger_id,
      view: boardView(
        ctx,
        await queryChannel<Spell>(ctx.client, spells, ctx.channel_id),
      ),
    });
    if (!response.ok) {
      throw new Error(`Could not open Spell Board: ${response.error}`);
    }
  },
  actions: {
    async spell_arrived(ctx) {
      try {
        const spell = await getRecord<Spell>(
          ctx.client,
          spells,
          ctx.body.actions[0].value!,
        );
        if (!spell) throw new Error("Spell no longer exists");
        const saved = reportArrival(spell, ctx.user_id, new Date());
        await putRecord(ctx.client, spells, saved);
        const confirmed = await getRecord<Spell>(ctx.client, spells, spell.id);
        if (confirmed?.status === "COMPLETED") {
          await postMessage(
            ctx.client,
            ctx.channel_id,
            `✅ <@${ctx.user_id}> arrived within ETA — no penalty`,
          );
        } else if (confirmed?.status === "ACTIVE") {
          await postMessage(
            ctx.client,
            ctx.channel_id,
            `⏰ <@${ctx.user_id}> arrived late — waiting for a Push-up Judge`,
          );
        }
      } catch (error) {
        await tellUser(
          ctx.client,
          ctx.channel_id,
          ctx.user_id,
          error instanceof Error ? error.message : String(error),
        );
      }
      await refreshBoard(ctx);
    },
    async spell_waive(ctx) {
      await judge(ctx, ctx.body.actions[0].value!, "WAIVED");
    },
    async spell_fine(ctx) {
      await judge(ctx, ctx.body.actions[0].value!, "FINED");
    },
  },
}];
