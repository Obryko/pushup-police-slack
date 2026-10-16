import { newFine } from "../lib/ledger.ts";
import {
  EMPTY_BOARD,
  esc,
  spellCast,
  spellFined,
  spellLate,
  spellOnTime,
  spellWaived,
} from "../lib/messages.ts";
import { getRecord, putRecord } from "../lib/store.ts";
import {
  judgeSpell,
  lateMinutes,
  newSpell,
  reportArrival,
} from "../lib/spells.ts";
import type { Spell } from "../lib/types.ts";
import type { Feature, FeatureActionContext } from "./types.ts";
import {
  fail,
  loadConfig,
  meta,
  postMessage,
  queryChannel,
  tellUser,
} from "./util.ts";

const SPELLS = "spells";
const FINES = "fines";
function board(
  ctx: Pick<FeatureActionContext, "channel_id" | "user_id">,
  spells: Spell[],
) {
  const active = spells.filter((spell) => spell.status === "ACTIVE").slice(
    0,
    10,
  );
  const blocks: Record<string, unknown>[] = active.length === 0
    ? [{ type: "section", text: { type: "mrkdwn", text: EMPTY_BOARD } }]
    : active.flatMap((spell) => {
      const epoch = Math.floor(new Date(spell.eta).getTime() / 1000);
      const late = lateMinutes(spell);
      const state = !spell.arrived_at
        ? new Date(spell.eta).getTime() > Date.now()
          ? "🚶 on the way"
          : `⏰ ETA breached — waiting <@${spell.user_id}> to report arrival`
        : late > 0
        ? `⏰ arrived ${late} min late — awaiting judgment`
        : "✅ arrived on time";
      const elements: Record<string, unknown>[] =
        spell.user_id === ctx.user_id && !spell.arrived_at
          ? [{
            type: "button",
            text: { type: "plain_text", text: "I've arrived" },
            action_id: "spell_arrived",
            value: spell.id,
            style: "primary",
          }]
          : spell.user_id !== ctx.user_id && spell.arrived_at && late > 0
          ? [
            {
              type: "button",
              text: { type: "plain_text", text: "🕊️ Waive" },
              action_id: "spell_waive",
              value: spell.id,
            },
            {
              type: "button",
              text: { type: "plain_text", text: "🔨 Fine" },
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
            text: `*<@${spell.user_id}>* — ${
              esc(spell.reason)
            }\nETA: <!date^${epoch}^{date_short_pretty} {time}|${spell.eta}> · ${state}`,
          },
        },
        ...(elements.length
          ? [{ type: "actions", block_id: `spell_${spell.id}`, elements }]
          : []),
      ];
    });
  return {
    type: "modal",
    private_metadata: meta(ctx),
    title: { type: "plain_text", text: "Spell Board" },
    close: { type: "plain_text", text: "Close" },
    blocks,
  };
}
async function refresh(ctx: FeatureActionContext) {
  try {
    await ctx.client.views.update({
      view_id: ctx.body.view!.id,
      view: board(
        ctx,
        await queryChannel<Spell>(ctx.client, SPELLS, ctx.channel_id),
      ),
    });
  } catch (error) {
    console.warn("Could not refresh Spell Board", error);
  }
}
async function judge(
  ctx: FeatureActionContext,
  id: string,
  decision: "WAIVED" | "FINED",
) {
  try {
    const spell = await getRecord<Spell>(ctx.client, SPELLS, id);
    if (!spell) throw new Error("Spell no longer exists.");
    const now = new Date();
    const config = await loadConfig(ctx.client, ctx.channel_id);
    const fineId = `fine-${spell.id}`;
    const judged = judgeSpell(spell, {
      channel_id: ctx.channel_id,
      judge_id: ctx.user_id,
      decision,
      ...(decision === "FINED" ? { fine_id: fineId } : {}),
      now,
    });
    const fine = decision === "FINED"
      ? newFine({
        id: fineId,
        channel_id: ctx.channel_id,
        target_user_id: spell.user_id,
        issuer_user_id: ctx.user_id,
        late_minutes: lateMinutes(spell),
        per_minute: config.fine_per_minute,
        spell_id: spell.id,
        reason: `Late: ${spell.reason}`.slice(0, 200),
        now,
      })
      : undefined;
    await putRecord(ctx.client, SPELLS, judged);
    const saved = await getRecord<Spell>(ctx.client, SPELLS, id);
    if (saved?.status !== "JUDGED" || saved.judge_id !== ctx.user_id) {
      await tellUser(
        ctx.client,
        ctx.channel_id,
        ctx.user_id,
        "Another judge decided first.",
      );
    } else if (fine) {
      try {
        await putRecord(ctx.client, FINES, fine);
      } catch (error) {
        await putRecord(ctx.client, SPELLS, spell);
        throw error;
      }
      await postMessage(
        ctx.client,
        ctx.channel_id,
        spellFined(config, {
          judge: ctx.user_id,
          user: spell.user_id,
          minutes: lateMinutes(spell),
          amount: fine.pushups,
          seed: spell.id,
        }),
      );
    } else {
      await postMessage(
        ctx.client,
        ctx.channel_id,
        spellWaived({
          judge: ctx.user_id,
          user: spell.user_id,
          seed: spell.id,
        }),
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
  await refresh(ctx);
}

export const features: Feature[] = [
  {
    label: "🪄 Cast Spell",
    actionId: "open_spell",
    async open(ctx) {
      const response = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: {
          type: "modal",
          callback_id: "spell_submit",
          private_metadata: meta(ctx),
          title: { type: "plain_text", text: "Cast Spell" },
          submit: { type: "plain_text", text: "Cast" },
          close: { type: "plain_text", text: "Cancel" },
          blocks: [
            {
              type: "input",
              block_id: "reason",
              label: { type: "plain_text", text: "Reason" },
              element: {
                type: "plain_text_input",
                action_id: "reason",
                multiline: true,
              },
            },
            {
              type: "input",
              block_id: "eta",
              label: { type: "plain_text", text: "Arrival ETA" },
              element: {
                type: "datetimepicker",
                action_id: "eta",
                initial_date_time: Math.floor(
                  (Date.now() + 30 * 60_000) / 1000,
                ),
              },
            },
          ],
        },
      });
      if (!response.ok) {
        throw new Error(`Could not open spell form: ${response.error}`);
      }
    },
    submissions: {
      async spell_submit(ctx) {
        try {
          const id = `spell-${ctx.view.id}`;
          if (await getRecord<Spell>(ctx.client, SPELLS, id)) {
            return { response_action: "clear" };
          }
          const reason = ctx.view.state.values.reason.reason.value ?? "";
          const epoch = ctx.view.state.values.eta.eta.selected_date_time;
          if (!epoch) return fail("eta", new Error("Arrival ETA is required."));
          const spell = newSpell({
            id,
            channel_id: ctx.channel_id,
            user_id: ctx.user_id,
            reason,
            eta: new Date(epoch * 1000),
            now: new Date(),
          });
          await putRecord(ctx.client, SPELLS, spell);
          await postMessage(
            ctx.client,
            ctx.channel_id,
            spellCast({
              user: ctx.user_id,
              reason: spell.reason,
              etaEpoch: Math.floor(new Date(spell.eta).getTime() / 1000),
              etaIso: spell.eta,
              seed: spell.id,
            }),
          );
          return { response_action: "clear" };
        } catch (error) {
          return fail("reason", error);
        }
      },
    },
  },
  {
    label: "🔮 Spell Board",
    actionId: "open_spell_board",
    async open(ctx) {
      const response = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: board(
          ctx,
          await queryChannel<Spell>(ctx.client, SPELLS, ctx.channel_id),
        ),
      });
      if (!response.ok) {
        throw new Error(`Could not open Spell Board: ${response.error}`);
      }
    },
    actions: {
      async spell_arrived(ctx) {
        try {
          const id = ctx.body.actions[0]?.value;
          if (!id) throw new Error("Missing spell ID.");
          const spell = await getRecord<Spell>(ctx.client, SPELLS, id);
          if (!spell) throw new Error("Spell no longer exists.");
          const arrived = reportArrival(spell, ctx.user_id, new Date());
          await putRecord(ctx.client, SPELLS, arrived);
          const saved = await getRecord<Spell>(ctx.client, SPELLS, id);
          if (!saved || saved.arrived_at !== arrived.arrived_at) return;
          const minutes = lateMinutes(saved);
          await postMessage(
            ctx.client,
            ctx.channel_id,
            minutes === 0
              ? spellOnTime({ user: ctx.user_id, seed: saved.id })
              : spellLate({ user: ctx.user_id, minutes, seed: saved.id }),
          );
        } catch (error) {
          await tellUser(
            ctx.client,
            ctx.channel_id,
            ctx.user_id,
            error instanceof Error ? error.message : String(error),
          );
        }
        await refresh(ctx);
      },
      async spell_waive(ctx) {
        const id = ctx.body.actions[0]?.value;
        if (id) await judge(ctx, id, "WAIVED");
      },
      async spell_fine(ctx) {
        const id = ctx.body.actions[0]?.value;
        if (id) await judge(ctx, id, "FINED");
      },
    },
  },
];
