import { balanceOf, decideRepayment, newRepayment } from "../lib/ledger.ts";
import { getRecord, newId, putRecord } from "../lib/store.ts";
import type { EvidenceType, Fine, Repayment } from "../lib/types.ts";
import type {
  Feature,
  FeatureActionContext,
  FeatureSubmissionContext,
} from "./types.ts";
import { fail, meta, postMessage, queryChannel, tellUser } from "./util.ts";

const pendingForReview = (repayments: Repayment[], user: string) =>
  repayments.filter((r) => r.status === "PENDING" && r.user_id !== user).slice(
    0,
    10,
  );
const age = (createdAt: string) => {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(createdAt)) / 60_000),
  );
  return minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
};
const evidenceText = (r: Repayment) =>
  r.evidence_type === "witness" ? `<@${r.evidence}>` : r.evidence;
const reviewView = (
  ctx: { channel_id: string; user_id: string },
  repayments: Repayment[],
) => ({
  type: "modal",
  private_metadata: meta(ctx),
  title: { type: "plain_text", text: "Review Repayments" },
  close: { type: "plain_text", text: "Close" },
  blocks: pendingForReview(repayments, ctx.user_id).length === 0
    ? [{
      type: "section",
      text: { type: "mrkdwn", text: "No repayments need your review." },
    }]
    : pendingForReview(repayments, ctx.user_id).flatMap((r) => [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${r.pushups} push-ups* from <@${r.user_id}>\nEvidence: ${
            evidenceText(r)
          } · ${age(r.created_at)}`,
        },
      },
      {
        type: "actions",
        elements: [{
          type: "button",
          text: { type: "plain_text", text: "Approve" },
          action_id: "repayment_approve",
          value: r.id,
          style: "primary",
        }, {
          type: "button",
          text: { type: "plain_text", text: "Reject" },
          action_id: "repayment_reject",
          value: r.id,
          style: "danger",
        }],
      },
    ]),
});
const repaymentView = (ctx: { channel_id: string; user_id: string }) => ({
  type: "modal",
  callback_id: "repayment_submit",
  private_metadata: meta(ctx),
  title: { type: "plain_text", text: "Submit Repayment" },
  submit: { type: "plain_text", text: "Submit" },
  close: { type: "plain_text", text: "Cancel" },
  blocks: [
    {
      type: "input",
      block_id: "pushups",
      label: { type: "plain_text", text: "Push-ups completed" },
      element: {
        type: "number_input",
        action_id: "pushups",
        is_decimal_allowed: false,
      },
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
            text: value === "photo"
              ? "Photo link"
              : value === "video"
              ? "Video link"
              : value === "link"
              ? "Link"
              : "Witness",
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
      hint: {
        type: "plain_text",
        text:
          "For photos or video, paste a link to uploaded media; function modals cannot reliably persist file uploads.",
      },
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
const rejectView = (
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
async function decideFresh(
  ctx: FeatureActionContext | FeatureSubmissionContext,
  repaymentId: string,
  decision: "APPROVE" | "REJECT",
  comment?: string,
): Promise<Repayment | undefined> {
  const repayment = await getRecord<Repayment>(
    ctx.client,
    "repayments",
    repaymentId,
  );
  if (!repayment) throw new Error("That repayment no longer exists.");
  const [fines, repayments] = await Promise.all([
    queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
    queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
  ]);
  const decided = decideRepayment(repayment, {
    reviewer_id: ctx.user_id,
    decision,
    comment,
    fines,
    repayments,
    now: new Date(),
  });
  await putRecord(ctx.client, "repayments", decided);
  const saved = await getRecord<Repayment>(
    ctx.client,
    "repayments",
    repaymentId,
  );
  return saved?.status === decided.status && saved.reviewer_id === ctx.user_id
    ? saved
    : undefined;
}
async function refreshReview(ctx: FeatureActionContext) {
  // A failed refresh must not fail an already-recorded decision.
  try {
    const repayments = await queryChannel<Repayment>(
      ctx.client,
      "repayments",
      ctx.channel_id,
    );
    await ctx.client.views.update({
      view_id: ctx.body.view!.id,
      view: reviewView(ctx, repayments),
    });
  } catch (error) {
    console.warn("Could not refresh repayment list", error);
  }
}
export const features: Feature[] = [
  {
    label: "Submit Repayment",
    actionId: "open_repayment",
    async open(ctx) {
      const r = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: repaymentView(ctx),
      });
      if (!r.ok) throw new Error(`Could not open repayment form: ${r.error}`);
    },
    submissions: {
      async repayment_submit(ctx) {
        const values = ctx.view.state.values;
        const type = values.evidence_type.evidence_type.selected_option
          ?.value as EvidenceType | undefined;
        try {
          if (!type) throw new Error("Choose an evidence type.");
          const [fines, repayments] = await Promise.all([
            queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
            queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
          ]);
          const repayment = newRepayment({
            id: newId(),
            channel_id: ctx.channel_id,
            user_id: ctx.user_id,
            pushups: Number(values.pushups.pushups.value),
            evidence_type: type,
            evidence: type === "witness"
              ? values.witness.witness.selected_user ?? ""
              : values.url.url.value ?? "",
            fines,
            repayments,
            now: new Date(),
          });
          await putRecord(ctx.client, "repayments", repayment);
          await postMessage(
            ctx.client,
            ctx.channel_id,
            `💪 <@${ctx.user_id}> submitted a repayment of ${repayment.pushups} push-ups (evidence: ${
              evidenceText(repayment)
            }) — waiting for a reviewer.`,
          );
          return { response_action: "clear" };
        } catch (error) {
          return fail("pushups", error);
        }
      },
    },
  },
  {
    label: "Review Repayment",
    actionId: "open_review",
    async open(ctx) {
      const repayments = await queryChannel<Repayment>(
        ctx.client,
        "repayments",
        ctx.channel_id,
      );
      const r = await ctx.client.views.push({
        trigger_id: ctx.trigger_id,
        view: reviewView(ctx, repayments),
      });
      if (!r.ok) throw new Error(`Could not open repayment review: ${r.error}`);
    },
    actions: {
      async repayment_approve(ctx) {
        const repaymentId = ctx.body.actions[0]?.value;
        try {
          if (!repaymentId) throw new Error("Missing repayment ID.");
          const repayment = await decideFresh(ctx, repaymentId, "APPROVE");
          if (!repayment) {
            await tellUser(
              ctx.client,
              ctx.channel_id,
              ctx.user_id,
              "Another reviewer decided this repayment first.",
            );
          } else {
            const [fines, repayments] = await Promise.all([
              queryChannel<Fine>(ctx.client, "fines", ctx.channel_id),
              queryChannel<Repayment>(ctx.client, "repayments", ctx.channel_id),
            ]);
            const balance = balanceOf(repayment.user_id, fines, repayments);
            await postMessage(
              ctx.client,
              ctx.channel_id,
              `✅ <@${ctx.user_id}> approved <@${repayment.user_id}>'s repayment of ${repayment.pushups} push-ups. <@${repayment.user_id}> now owes ${balance.outstanding}.`,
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
        await refreshReview(ctx);
      },
      async repayment_reject(ctx) {
        const repaymentId = ctx.body.actions[0]?.value;
        if (!repaymentId) {
          await tellUser(
            ctx.client,
            ctx.channel_id,
            ctx.user_id,
            "Missing repayment ID.",
          );
          return;
        }
        const r = await ctx.client.views.push({
          trigger_id: ctx.trigger_id,
          view: rejectView(ctx, repaymentId),
        });
        if (!r.ok) throw new Error(`Could not open rejection form: ${r.error}`);
      },
    },
    submissions: {
      async repayment_reject_submit(ctx) {
        const repaymentId = JSON.parse(ctx.view.private_metadata ?? "{}")
          .repayment_id as string | undefined;
        const comment = ctx.view.state.values.comment.comment.value ?? "";
        try {
          if (!repaymentId) throw new Error("Missing repayment ID.");
          const repayment = await decideFresh(
            ctx,
            repaymentId,
            "REJECT",
            comment,
          );
          if (!repayment) {
            throw new Error("Another reviewer decided this repayment first.");
          }
          await postMessage(
            ctx.client,
            ctx.channel_id,
            `❌ <@${ctx.user_id}> rejected <@${repayment.user_id}>'s repayment of ${repayment.pushups} push-ups: ${repayment.comment}`,
          );
          return { response_action: "clear" };
        } catch (error) {
          return fail("comment", error);
        }
      },
    },
  },
];
