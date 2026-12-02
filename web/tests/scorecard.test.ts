import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scorecardHtml, type Scorecard } from "../src/scorecard.ts";

const synthetic: Scorecard = JSON.parse(readFileSync(new URL("../src/data/results.json", import.meta.url), "utf8"));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const variant = (patch: (d: Scorecard) => void): Scorecard => {
  const d: Scorecard = structuredClone(synthetic);
  patch(d);
  return d;
};
const NO_NEITHER = "no held-out game reached 14:00 without a dragon";

test("the neither-class caveat follows the active pack's own class share", () => {
  assert.ok(synthetic.macro.holdout.class_share.neither > 0);
  const shown = text(scorecardHtml(synthetic));
  assert.ok(!shown.includes(NO_NEITHER), "synthetic pack has neither games, so the caveat must not appear");
  assert.match(shown, /neither \d+\.\d% — scored as its own class/);
  const empty = text(scorecardHtml(variant((d) => (d.macro.holdout.class_share.neither = 0))));
  assert.ok(empty.includes(NO_NEITHER));
});

test("Game 4/5 depth says where the counts come from instead of 'not simulated'", () => {
  const generated = text(scorecardHtml(synthetic));
  assert.ok(generated.includes("counted from generated game records, not extrapolated"));
  assert.ok(!generated.includes("not simulated"));
  const observed = text(scorecardHtml(variant((d) => (d.provenance = "real_pack"))));
  assert.ok(observed.includes("counted from observed game records, not extrapolated"));
});

test("the public synthetic page leads with the self-test framing, never a GO headline", () => {
  const html = scorecardHtml(synthetic);
  const h1 = text(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)![1]).trim();
  assert.equal(h1, "Synthetic pipeline self-test · real-pack scorecard is behind /verified");
  assert.ok(html.indexOf("Invented-pack sanity check") > html.indexOf("<h1"));
  assert.ok(!/class="verdict[^"]*go/.test(html), "no GO verdict banner on the synthetic page");
  assert.ok(!text(html).includes("Synthetic demo ·"));
});

test("pack names come from the scorecard, not from a hard-coded league", () => {
  const shown = text(scorecardHtml(variant((d) => (d.macro.promotion.delta = -0.02))));
  assert.ok(shown.includes(`On the ${synthetic.macro.promotion.series} ${synthetic.split.promotion_name} series`));
  assert.ok(!/\bLCS\b|\bLEC\b/.test(text(scorecardHtml(synthetic))));
  assert.ok(shown.includes(`train · ${synthetic.split.train_season}`));
});

test("intervals round outwards and wall time reads in seconds", () => {
  const d = variant((v) => {
    v.provenance = "real_pack";
    v.macro.holdout.ci95 = [0.0123951, 0.0456101];
  });
  const shown = text(scorecardHtml(d));
  assert.ok(shown.includes("0.0123 to 0.0457"));
  const wall = d.gates.find((g) => g.id === "wall_minutes")!;
  assert.equal(wall.label, "Wall time (seconds)");
  assert.ok(shown.includes(`${Math.round((wall.value as number) * 60)} s ≤ ${((wall.threshold as number) * 60).toLocaleString("en-US")} s`));
});

test("First Selection unknowns are described as games, with the Game 1 reason", () => {
  const shown = text(scorecardHtml(synthetic));
  assert.ok(shown.includes(`First Selection holder is unknown for ${synthetic.first_selection_unknown} held-out games`));
  assert.ok(shown.includes("a Game 1 has no earlier loser to hand it to"));
});
