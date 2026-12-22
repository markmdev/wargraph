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
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const NO_NEITHER = "no held-out game reached 14:00 without a dragon";
const RUN_INTERNALS = ["Added disk", "Peak memory", "peak memory", "Wall time", "workers", "decompressed", "seed", "day1_diagnostic", synthetic.gold_14m.field, synthetic.freeze_hash, synthetic.selection_hash];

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

test("the public synthetic page is named Backtest and says it is synthetic before any number, never a GO headline", () => {
  const html = scorecardHtml(synthetic);
  const shown = text(html);
  const h1 = text(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)![1]).trim();
  assert.equal(h1, "Backtest");
  assert.equal(count(html, "<h1"), 1);
  const subtitle = "This page tests the draft pipeline on synthetic Fearless best-of-five series it never trained on. The scorecard for the licensed starter pack is behind the judges’ sign-in.";
  const invented = `Every number on this page comes from an invented ${synthetic.ingest.series_attempted}-series pack`;
  const firstNumber = shown.indexOf("All 16 model and data checks passed");
  assert.ok(shown.indexOf(subtitle) > 0 && shown.indexOf(subtitle) < shown.indexOf(invented));
  assert.ok(shown.indexOf(invented) < firstNumber);
  assert.ok(shown.includes("None is a result on real games."));
  assert.ok(!shown.includes("/verified"), "the page names the judges' sign-in, not its route");
  assert.equal(synthetic.verdict, "GO");
  assert.ok(!/class="verdict/.test(html), "no verdict banner on the synthetic page");
  assert.ok(!/\bGO\b/.test(shown), "the synthetic pack's own GO verdict is never shown");
  assert.ok(!shown.includes("Synthetic demo ·"));
});

test("passing checks get one summary line and no badge; a miss is tagged and counted", () => {
  const html = scorecardHtml(synthetic);
  assert.equal(synthetic.gates.length, 19);
  assert.ok(synthetic.gates.every((g) => g.pass));
  assert.equal(count(text(html), "All 16 model and data checks passed"), 1);
  assert.equal(count(html, 'class="pill'), 0);
  assert.equal(count(html, 'class="tick"'), 0);
  assert.ok(!/>\s*Pass\s*</.test(html));
  assert.equal(count(/<table class="gates">[\s\S]*?<\/table>/.exec(html)![0], "<tr class="), 16, "the table lists exactly the checks the summary counts");
  assert.ok(!/checks are listed|time, memory and disk/.test(text(html)), "the page does not explain its own build limits");

  const missed = scorecardHtml(variant((d) => {
    d.gates.find((g) => g.id === "bo5_reach_game_5")!.pass = false;
    d.gates.find((g) => g.id === "peak_rss_gib")!.pass = false;
    d.coach_fork.arms.red_tempo_edge.opponents = false;
  }));
  const shown = text(missed);
  assert.ok(shown.includes("15 of 17 model and data checks passed"));
  assert.ok(!shown.includes("All 16 model and data checks passed"));
  assert.ok(!shown.includes("recovered the planted signal"), "a miss drops the all-clear sentence");
  assert.equal(count(missed, '<span class="pill no">Missed</span>'), 2);
  assert.match(missed, /<tr class="fail"><td>Peak memory \(GiB\)<\/td>/, "a missed run limit is listed, not hidden");
  assert.equal(count(missed, '<span class="pill no">Failed</span>'), 1);
  assert.ok(shown.includes("red tempo edge: ≥ 4 distinct opponents"));
  assert.ok(!shown.includes("Both arms clear"));
});

test("the public page keeps the results and drops run internals", () => {
  const shown = text(scorecardHtml(synthetic));
  for (const internal of RUN_INTERNALS) assert.ok(!shown.includes(internal), internal);
  for (const kept of ["Opponent Top-5 pick lift", "First Dragon by 14:00 Brier reduction", "Series depth on the holdout", "14-minute earned gold", "25 of 25 corruption fixtures behaved as required", "Release floor", "Both arms clear all 7 checks"]) {
    assert.ok(shown.includes(kept), kept);
  }
  assert.ok(shown.includes("Zero GRID-trained weights ship to the browser."));
});

test("the public page opens on the results and the way to reproduce them, with every method note folded away", () => {
  const html = scorecardHtml(synthetic, '<section id="reproduce"></section>');
  assert.ok(html.indexOf('class="kpis"') < html.indexOf('id="reproduce"') && html.indexOf('id="reproduce"') < html.indexOf("<details"));
  assert.equal(count(html, "<details"), 9);
  assert.equal(count(html, " open>"), 0);
  const missed = scorecardHtml(variant((d) => (d.macro.promotion.delta = -0.02)));
  assert.match(missed, /<details class="card" id="macro" open>/, "a reported miss is never folded away");
  assert.equal(count(scorecardHtml(variant((d) => (d.provenance = "real_pack"))), " open>"), 9, "judges see every section open");
});

test("pack names come from the scorecard, not from a hard-coded league", () => {
  const shown = text(scorecardHtml(variant((d) => (d.macro.promotion.delta = -0.02))));
  assert.ok(shown.includes(`On the ${synthetic.macro.promotion.series} ${synthetic.split.promotion_name} series`));
  assert.ok(!/\bLCS\b|\bLEC\b/.test(text(scorecardHtml(synthetic))));
  assert.ok(shown.includes(`train · ${synthetic.split.train_season}`));
});

test("the judges' real-pack page keeps every check, the run figures and outward-rounded intervals", () => {
  const d = variant((v) => {
    v.provenance = "real_pack";
    v.macro.holdout.ci95 = [0.0123951, 0.0456101];
  });
  const html = scorecardHtml(d);
  const shown = text(html);
  assert.ok(shown.includes("0.0123 to 0.0457"));
  const wall = d.gates.find((g) => g.id === "wall_minutes")!;
  assert.equal(wall.label, "Wall time (seconds)");
  assert.ok(shown.includes(`${Math.round((wall.value as number) * 60)} s ≤ ${((wall.threshold as number) * 60).toLocaleString("en-US")} s`));
  assert.equal(count(/<table class="gates">[\s\S]*?<\/table>/.exec(html)![0], "<tr class="), d.gates.length);
  assert.ok(shown.includes(d.freeze_hash) && shown.includes(d.selection_hash) && shown.includes(d.gold_14m.field));
  assert.ok(!shown.includes("checks are listed"));
});

test("First Selection unknowns are described as games, with the Game 1 reason", () => {
  const shown = text(scorecardHtml(synthetic));
  assert.ok(shown.includes(`First Selection holder is unknown for ${synthetic.first_selection_unknown} held-out games`));
  assert.ok(shown.includes("a Game 1 has no earlier loser to hand it to"));
});
