import {
  balanceOf,
  decideRepayment,
  newRepayment,
  REVIEW_PAGE_SIZE,
  reviewQueue,
  validateEvidence,
} from "../lib/ledger.ts";
import {
  kmText,
  parseQuantity,
  rateText,
  repaymentText,
  step,
} from "../lib/economy.ts";
import {
  EMPTY_REVIEW,
  evidenceLink,
  repaymentApproved,
  repaymentRejected,
  repaymentSubmitted,
} from "../lib/messages.ts";
import { getRecord, putRecord } from "../lib/store.ts";
import type { EvidenceType, Exercise, Fine, Repayment } from "../lib/types.ts";
import type {
  Feature,
  FeatureActionContext,
  FeatureSubmissionContext,
} from "./types.ts";
import {
  fail,
  isChannelMember,
  loadConfig,
  meta,
  postMessage,
  queryChannel,
  tellUser,
} from "./util.ts";

const exercises: { exercise: Exercise; label: string }[] = [
  { exercise: "pushups", label: "💪 Push-ups" },
  { exercise: "squats", label: "🦵 Squats" },
  { exercise: "situps", label: "🔥 Sit-ups" },
  { exercise: "running", label: "🏃 Running (km)" },
];
const age = (created: string) => {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(created)) / 60_000),
  );
  return minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
};
const evidence = (r: Repayment) =>
  r.evidence_type === "witness" ? `<@${r.evidence}>` : evidenceLink(r.evidence);

const form = (
  ctx: { channel_id: string; user_id: string },
  config: Awaited<ReturnType<typeof loadConfig>>,
) => ({
  type: "modal",
  callback_id: "repayment_submit",
  private_metadata: meta(ctx),
  title: { type: "plain_text", text: "Repay Debt" },
  submit: { type: "plain_text", text: "Submit" },
  close: { type: "plain_text", text: "Cancel" },
  blocks: [
    {
      type: "input",
      block_id: "exercise",
      label: { type: "plain_text", text: "Exercise" },
      element: {
        type: "radio_buttons",
        action_id: "exercise",
        options: exercises.map(({ exercise, label }) => ({
          text: { type: "plain_text", text: label },
          value: exercise,
        })),
      },
    },
    {
      type: "input",
      block_id: "amount",
      label: { type: "plain_text", text: "Amount completed" },
      hint: {
        type: "plain_text",
        text: exercises.map(({ exercise }) =>
          `${rateText(config, exercise)}; step ${
            exercise === "running"
              ? kmText(step(config, exercise))
              : step(config, exercise)
          }`
        ).join(". "),
      },
      element: { type: "plain_text_input", action_id: "amount" },
    },
    {
      type: "input",
      block_id: "evidence_type",
      label: { type: "plain_text", text: "Evidence type" },
      element: {
        type: "radio_buttons",
        action_id: "evidence_type",
        options: ["photo", "video", "link", "witness"].map((value) => ({
          text: {
            type: "plain_text",
            text: value === "witness"
              ? "Witness"
              : `${value[0].toUpperCase()}${value.slice(1)} URL`,
          },
          value,
        })),
      },
    },
    {
      type: "input",
      block_id: "url",
      optional: true,
      label: { type: "plain_text", text: "Evidence URL" },
      element: { type: "plain_text_input", action_id: "url" },
    },
    {
      type: "input",
      block_id: "witness",
      optional: true,
      label: { type: "plain_text", text: "Witness" },
      element: { type: "users_select", action_id: "witness" },
    },
  ],
});
// The page offset lives in private_metadata so Next/Previous and decisions redraw the same page.
const reviewOffset = (view: { private_metadata?: string } | undefined) => {
  try {
    const o = JSON.parse(view?.private_metadata ?? "{}").offset;
    return Number.isSafeInteger(o) && o > 0 ? o : 0;
  } catch {
    return 0;
  }
};
const review = (
  ctx: { channel_id: string; user_id: string },
  config: Awaited<ReturnType<typeof loadConfig>>,
  rs: Repayment[],
  requested = 0,
) => {
  const queue = reviewQueue(rs, ctx.user_id);
  // Clamp so the page still exists after decisions shrink the queue.
  const offset = Math.min(
    requested,
    Math.floor(Math.max(0, queue.length - 1) / REVIEW_PAGE_SIZE) *
      REVIEW_PAGE_SIZE,
  );
  const cases = queue.slice(offset, offset + REVIEW_PAGE_SIZE);
  const nav: Record<string, unknown>[] = [
    ...(offset > 0
      ? [{
        type: "button",
        text: { type: "plain_text", text: "‹ Previous" },
        action_id: "review_prev",
        value: String(offset - REVIEW_PAGE_SIZE),
      }]
      : []),
    ...(offset + REVIEW_PAGE_SIZE < queue.length
      ? [{
        type: "button",
        text: { type: "plain_text", text: "Next ›" },
        action_id: "review_next",
        value: String(offset + REVIEW_PAGE_SIZE),
      }]
      : []),
  ];
  const blocks: Record<string, unknown>[] = cases.length === 0
    ? [{ type: "section", text: { type: "mrkdwn", text: EMPTY_REVIEW } }]
    : cases.flatMap((r) => [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*<@${r.user_id}>* — ${repaymentText(config, r)}\nEvidence: ${
            evidence(r)
          } · ${age(r.created_at)}`,
        },
      },
      {
        type: "actions",
        block_id: `review_${r.id}`,
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Approve" },
            action_id: "repayment_approve",
            value: r.id,
            style: "primary",
          },
          {
            type: "button",
            text: { type: "plain_text", text: "Reject" },
            action_id: "repayment_reject",
            value: r.id,
            style: "danger",
          },
        ],
      },
    ]);
  if (queue.length > REVIEW_PAGE_SIZE) {
    if (nav.length) blocks.push({ type: "actions", elements: nav });
    blocks.push({
      type: "context",
      elements: [{
        type: "mrkdwn",
        text: `Cases ${offset + 1}–${
          offset + cases.length
        } of ${queue.length}, oldest first`,
      }],
    });
  }
  return {
    type: "modal",
    private_metadata: meta(ctx, { offset }),
    title: { type: "plain_text", text: "Review Cases" },
    close: { type: "plain_text", text: "Close" },
    blocks,
  };
};
const rejection = (
  ctx: { channel_id: string; user_id: string },
  repaymentId: string,
) => ({
  type: "modal",
  callback_id: "repayment_reject_submit",
  private_metadata: meta(ctx, { repayment_id: repaymentId }),
  title: { type: "plain_text", text: "Reject Repayment" },
  submit: { type: "plain_text", text: "Reject" },
  close: { type: "plain_text", text: "Cancel" },
  blocks: [{
    type: "input",
    block_id: "comment",
    label: { type: "plain_text", text: "Reason for rejection" },
    element: {
      type: "plain_text_input",
      action_id: "comment",
      multiline: true,
    },
  }],
});
async function decide(
  ctx: FeatureActionContext | FeatureSubmissionContext,
  id: string,
  decision: "APPROVE" | "REJECT",
  comment?: string,
) {
  const repayment = await getRecord<Repayment>(ctx.client, "repayments", id);
  if (!repayment) throw new Error("That repayment no longer exists.");
  const [fines, repayments] = await Promise.all([
    queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
    queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
  ]);
  const result = decideRepayment(repayment, {
    channel_id: ctx.channel_id,
    reviewer_id: ctx.user_id,
    decision,
    comment,
    fines,
    repayments,
    now: new Date(),
  });
  await putRecord(ctx.client, "repayments", result);
  const saved = await getRecord<Repayment>(ctx.client, "repayments", id);
  // Best effort only (no conditional writes): act only if the stored decision is still ours.
  return saved?.status === result.status && saved.reviewer_id === ctx.user_id &&
      saved.decided_at === result.decided_at
    ? saved
    : undefined;
}
async function refresh(
  ctx: FeatureActionContext,
  offset = reviewOffset(ctx.body.view),
) {
  try {
    const [config, repayments] = await Promise.all([
      loadConfig(ctx.client, ctx.channel_id),
      queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
    ]);
    await ctx.client.views.update({
      view_id: ctx.body.view!.id,
      view: review(ctx, config, repayments, offset),
    });
  } catch (error) {
    console.warn("Could not refresh repayment list", error);
  }
}

export const features: Feature[] = [
  {
    label: "💪 Repay Debt",
    actionId: "open_repayment",
    async open(ctx) {
      const response = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: form(ctx, await loadConfig(ctx.client, ctx.channel_id)),
      });
      if (!response.ok) {
        throw new Error(`Could not open repayment form: ${response.error}`);
      }
    },
    submissions: {
      async repayment_submit(ctx) {
        const values = ctx.view.state.values;
        const exercise = values.exercise.exercise.selected_option?.value as
          | Exercise
          | undefined;
        const evidenceType = values.evidence_type.evidence_type.selected_option
          ?.value as EvidenceType | undefined;
        // Each step reports its error on the input the user needs to fix.
        if (!exercise) {
          return fail("exercise", new Error("Choose an exercise."));
        }
        if (!evidenceType) {
          return fail("evidence_type", new Error("Choose an evidence type."));
        }
        const id = `repayment-${ctx.view.id}`;
        let quantity: number;
        try {
          quantity = parseQuantity(exercise, values.amount.amount.value);
        } catch (error) {
          return fail("amount", error);
        }
        const evidenceBlock = evidenceType === "witness" ? "witness" : "url";
        const evidenceValue = evidenceType === "witness"
          ? values.witness?.witness?.selected_user ?? ""
          : (values.url?.url?.value ?? "").trim();
        try {
          if (!evidenceValue) {
            throw new Error(
              evidenceType === "witness"
                ? "Pick a witness."
                : "Add the evidence URL.",
            );
          }
          validateEvidence(evidenceType, evidenceValue, ctx.user_id);
          if (
            evidenceType === "witness" &&
            !(await isChannelMember(ctx.client, ctx.channel_id, evidenceValue))
          ) {
            throw new Error("Witness must be a member of this channel.");
          }
        } catch (error) {
          return fail(evidenceBlock, error);
        }
        try {
          if (await getRecord<Repayment>(ctx.client, "repayments", id)) {
            return { response_action: "clear" as const };
          }
          const config = await loadConfig(ctx.client, ctx.channel_id);
          const [fines, repayments] = await Promise.all([
            queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
            queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
          ]);
          // Remaining errors are about the amount (step, size, or more than the outstanding debt).
          const repayment = newRepayment({
            id,
            channel_id: ctx.channel_id,
            user_id: ctx.user_id,
            exercise,
            quantity,
            config,
            evidence_type: evidenceType,
            evidence: evidenceValue,
            fines,
            repayments,
            now: new Date(),
          });
          await putRecord(ctx.client, "repayments", repayment);
          await postMessage(
            ctx.client,
            ctx.channel_id,
            repaymentSubmitted(config, {
              user: ctx.user_id,
              activity: repaymentText(config, repayment),
              seed: repayment.id,
            }),
          );
          return { response_action: "clear" as const };
        } catch (error) {
          return fail("amount", error);
        }
      },
    },
  },
  {
    label: "⚖️ Review Cases",
    actionId: "open_review",
    async open(ctx) {
      const [config, repayments] = await Promise.all([
        loadConfig(ctx.client, ctx.channel_id),
        queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
      ]);
      const response = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: review(ctx, config, repayments),
      });
      if (!response.ok) {
        throw new Error(`Could not open repayment review: ${response.error}`);
      }
    },
    actions: {
      async review_prev(ctx) {
        await refresh(
          ctx,
          Math.max(0, Number(ctx.body.actions[0]?.value) || 0),
        );
      },
      async review_next(ctx) {
        await refresh(
          ctx,
          Math.max(0, Number(ctx.body.actions[0]?.value) || 0),
        );
      },
      async repayment_approve(ctx) {
        try {
          const id = ctx.body.actions[0]?.value;
          if (!id) throw new Error("Missing repayment ID.");
          const repayment = await decide(ctx, id, "APPROVE");
          if (!repayment) {
            await tellUser(
              ctx.client,
              ctx.channel_id,
              ctx.user_id,
              "Another reviewer decided this repayment first.",
            );
          } else {
            const [config, fines, repayments] = await Promise.all([
              loadConfig(ctx.client, ctx.channel_id),
              queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
              queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
            ]);
            await postMessage(
              ctx.client,
              ctx.channel_id,
              repaymentApproved(config, {
                reviewer: ctx.user_id,
                user: repayment.user_id,
                activity: repaymentText(config, repayment),
                outstanding:
                  balanceOf(repayment.user_id, fines, repayments).outstanding,
                seed: repayment.id,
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
      },
      async repayment_reject(ctx) {
        try {
          const id = ctx.body.actions[0]?.value;
          if (!id) throw new Error("Missing repayment ID.");
          const response = await ctx.client.views.push({
            trigger_id: ctx.trigger_id,
            view: rejection(ctx, id),
          });
          if (!response.ok) {
            throw new Error(`Could not open rejection form: ${response.error}`);
          }
        } catch (error) {
          await tellUser(
            ctx.client,
            ctx.channel_id,
            ctx.user_id,
            error instanceof Error ? error.message : String(error),
          );
        }
      },
    },
    submissions: {
      async repayment_reject_submit(ctx) {
        try {
          const { repayment_id } = JSON.parse(
            ctx.view.private_metadata ?? "{}",
          ) as {
            repayment_id?: string;
          };
          if (!repayment_id) throw new Error("Missing repayment ID.");
          const repayment = await decide(
            ctx,
            repayment_id,
            "REJECT",
            ctx.view.state.values.comment.comment.value ?? "",
          );
          if (!repayment) {
            throw new Error("Another reviewer decided this repayment first.");
          }
          const config = await loadConfig(ctx.client, ctx.channel_id);
          await postMessage(
            ctx.client,
            ctx.channel_id,
            repaymentRejected({
              reviewer: ctx.user_id,
              user: repayment.user_id,
              activity: repaymentText(config, repayment),
              comment: repayment.comment ?? "",
              seed: repayment.id,
            }),
          );
          return { response_action: "clear" };
        } catch (error) {
          return fail("comment", error);
        }
      },
    },
  },
];
