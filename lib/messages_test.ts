import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert";
import {
  balanceText,
  EMPTY_BOARD,
  EMPTY_REVIEW,
  esc,
  evidenceLink,
  fineIssued,
  hash,
  pickVariant,
  repaymentApproved,
  repaymentRejected,
  repaymentSubmitted,
  settingsChanged,
  spellCast,
  spellFined,
  spellLate,
  spellOnTime,
  spellWaived,
} from "./messages.ts";

const currency = { currency_symbol: "PU" };

Deno.test("helpers escape mrkdwn inputs and make safe evidence links", () => {
  assertEquals(esc("<&>"), "&lt;&amp;&gt;");
  assertEquals(
    evidenceLink("https://example.com/a|b?<x>=y"),
    "<https://example.com/a%7Cb?%3Cx%3E=y|evidence link>",
  );
  assertEquals(hash("case-1"), hash("case-1"));
  assertEquals(
    pickVariant(["a", "b"], "case-1"),
    pickVariant(["a", "b"], "case-1"),
  );
});

Deno.test("fine and spell messages retain their required facts for every variant", () => {
  for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
    const fine = fineIssued(currency, {
      issuer: "UISSUER",
      target: "UTARGET",
      amount: 20,
      reason: "<!channel> & <@U1>",
      lateMinutes: 2,
      outstanding: 30,
      seed,
    });
    assertStringIncludes(fine, "<@UTARGET>");
    assertStringIncludes(fine, "20 PU");
    assertStringIncludes(fine, "&lt;!channel&gt; &amp; &lt;@U1&gt;");
    assertStringIncludes(fine, "30 PU");
    assertStringIncludes(fine, "2 min");

    const cast = spellCast({
      user: "UWIZARD",
      reason: "<!channel>",
      etaEpoch: 1_790_000_000,
      etaIso: "2026-10-16T12:30:00.000Z",
      seed,
    });
    assertStringIncludes(cast, "<@UWIZARD>");
    assertStringIncludes(cast, "&lt;!channel&gt;");
    assertStringIncludes(
      cast,
      "<!date^1790000000^{date_short_pretty} {time}|2026-10-16T12:30:00.000Z>",
    );

    assertStringIncludes(
      spellLate({ user: "UWIZARD", minutes: 3, seed }),
      "3 min",
    );
    assertStringIncludes(
      spellFined(currency, {
        judge: "UJUDGE",
        user: "UWIZARD",
        minutes: 3,
        amount: 30,
        seed,
      }),
      "30 PU",
    );
  }
});

Deno.test("repayment, balance, and settings messages include status and amounts", () => {
  const activity = "💪 20 push-ups = 20 PU";
  for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
    assertStringIncludes(
      repaymentSubmitted(currency, { user: "U1", activity, seed }),
      "review",
    );
    const approved = repaymentApproved(currency, {
      reviewer: "U2",
      user: "U1",
      activity,
      outstanding: 10,
      seed,
    });
    assertStringIncludes(approved, "10 PU");
    const rejected = repaymentRejected({
      reviewer: "U2",
      user: "U1",
      activity,
      comment: "<!channel>",
      seed,
    });
    assertStringIncludes(rejected, "&lt;!channel&gt;");
  }
  assertStringIncludes(
    balanceText(currency, { fined: 20, repaid: 20, outstanding: 0 }),
    "debt-free",
  );
  assertStringIncludes(
    settingsChanged(currency, { user: "U1", summary: "Fine rate: 10 PU" }),
    "Fine rate: 10 PU",
  );
  assertStringIncludes(spellOnTime({ user: "U1", seed: "a" }), "<@U1>");
  assertStringIncludes(
    spellWaived({ judge: "U2", user: "U1", seed: "a" }),
    "<@U2>",
  );
  assertStringIncludes(EMPTY_REVIEW, "courtroom");
  assertStringIncludes(EMPTY_BOARD, "spell");
});

Deno.test("variants are deterministic and varied", () => {
  const same = fineIssued(currency, {
    issuer: "U2",
    target: "U1",
    amount: 10,
    reason: "late",
    outstanding: 10,
    seed: "stable",
  });
  assertEquals(
    same,
    fineIssued(currency, {
      issuer: "U2",
      target: "U1",
      amount: 10,
      reason: "late",
      outstanding: 10,
      seed: "stable",
    }),
  );
  const variants = new Set(
    ["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) =>
      fineIssued(currency, {
        issuer: "U2",
        target: "U1",
        amount: 10,
        reason: "late",
        outstanding: 10,
        seed,
      })
    ),
  );
  assert(variants.size > 1);
});
