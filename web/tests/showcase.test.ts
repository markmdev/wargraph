import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDossier } from "../src/dossier.ts";
import { decodeLink, encodeLink } from "../src/link.ts";
import { editOwnTeams } from "../src/own.ts";
import { score } from "../src/scenario.ts";
import { applyAction } from "../src/series.ts";
import { openSession } from "../src/session.ts";
import { isShowcase, SHOWCASE_SERIES } from "../src/showcase.ts";
import { buildView, resultLine } from "../src/view.ts";
import { buildWorld } from "../src/warroom.ts";

const view = buildView(buildWorld(), { series: SHOWCASE_SERIES, line: null, game: null, shared: false, target: null, notice: null, unsaved: null, broken: null });

test("a first visit opens on real champions at Game 3, tied, with the coach to pick", () => {
  assert.equal(openSession().series, SHOWCASE_SERIES);
  assert.deepEqual([view.room.game.number, score(SHOWCASE_SERIES), view.step?.kind, view.step?.side, view.room.us], [3, [1, 1], "pick", "blue", "blue"]);
  assert.equal(resultLine(view), "Today: 1/2 comfort · G4: 15 vs 8 left so far");
});

test("the showcase shows no odds and says its pools and results are made up", () => {
  assert.deepEqual([view.room.record, view.current.macro, view.current.projection.response], [null, null, []]);
  const { body } = buildDossier(view.room, view.current);
  assert.match(body, /Example series\. The pools, picks and results are made up\./);
  assert.doesNotMatch(body, /\d%|dragon|as entered by the coach/i);
});

test("drafting on or sharing the showcase keeps the label, and editing its pools makes it the coach's own", () => {
  const drafted = applyAction(SHOWCASE_SERIES, "Ezreal");
  const link = decodeLink(encodeLink(drafted));
  assert.ok(link.ok && isShowcase(link.series));
  const { nameA, nameB, pools } = SHOWCASE_SERIES;
  assert.equal(isShowcase(editOwnTeams(drafted, { nameA, nameB: "Harbor Nine", pools: pools! })), false);
});
