import assert from "node:assert/strict";
import { test } from "node:test";
import { EXAMPLE, ROLES, type Role } from "../src/champions.ts";
import { legalNow } from "../src/fearless.ts";
import { LEAGUE } from "../src/league.ts";
import { createOwnSeries, EMPTY_POOLS } from "../src/own.ts";
import { openRole, poolFit } from "../src/pool-fit.ts";
import { catalogOf, type RolePools, type SeriesState } from "../src/scenario.ts";
import { bestOpen, matches, narrow } from "../src/search.ts";
import { applyAction, STARTER_SERIES } from "../src/series.ts";
import { SHOWCASE_SERIES } from "../src/showcase.ts";
import { buildView } from "../src/view.ts";
import { buildWorld, isEntered, offComfort } from "../src/warroom.ts";

const world = buildWorld();
const look = (series: SeriesState, target: Role | null = null) => buildView(world, { series, line: null, game: null, shared: false, target, notice: null, unsaved: null, broken: null });
const BANS = ["Akali", "Draven", "Zed", "Fiora", "Yuumi", "Teemo"];
const own = (pools: Partial<RolePools>, picks: string[] = []) =>
  [...BANS, ...picks].reduce((s, name) => applyAction(s, name), createOwnSeries({ firstSide: "blue", firstPick: "blue", pools: { teamA: { ...EMPTY_POOLS, ...pools }, teamB: EMPTY_POOLS }, earlier: [] }));

test("an exact name beats the role filter, so Enter never bans a lookalike of a locked champion", () => {
  const mid = (c: { role: Role; flex: readonly Role[] }) => c.role === "MID" || c.flex.includes("MID");
  const found = narrow(matches(LEAGUE, "Vi"), mid);
  assert.equal(found[0].champion.name, "Vi");
  assert.ok(found.some((m) => m.champion.name === "Viktor"));
  assert.equal(bestOpen(found, (name) => name !== "Vi"), null);
  assert.equal(bestOpen(found, () => true), "Vi");
  assert.equal(bestOpen(narrow(matches(LEAGUE, "Vik"), mid), () => true), "Viktor");
  for (const catalog of [LEAGUE, EXAMPLE]) {
    for (const { name } of catalog.champions) {
      for (const role of ROLES) assert.equal(bestOpen(narrow(matches(catalog, name), (c) => c.role === role), (n) => n !== name), null, `${name} under ${role}`);
    }
  }
});

test("a champion counts as comfort only in the role whose pool holds it", () => {
  const series = own({ BOT: ["Ashe", "Jinx"], SUP: ["Braum", "Leona"], TOP: ["Varus"] });
  const support = poolFit(look(series, "SUP"), "SUP")!;
  assert.deepEqual(["Ashe", "Braum"].map(support.comfort), [false, true]);
  const top = poolFit(look(series), "TOP")!;
  const varus = LEAGUE.byName.get("Varus")!;
  assert.deepEqual([top.plays(varus, "TOP"), top.comfort("Varus"), top.role], [true, true, "TOP"]);
  assert.equal(poolFit(look(series), null)!.comfort("Ashe"), true);
  const filled = look(own({ TOP: ["Varus"] }, ["Garen", "Nocturne", "Syndra"]));
  assert.deepEqual([openRole(filled, "TOP"), openRole(filled, "SUP"), poolFit(filled, "TOP")!.role], [null, "SUP", null]);
});

test("the pool's comfort mark is the board's verdict for every champion, filter and slot", () => {
  const flexed = own({ TOP: ["Varus", "Sett"], BOT: ["Ashe", "Varus"], SUP: ["Pantheon", "Leona"], MID: ["Ahri", "Sett"] }, ["Ahri", "Nocturne", "Syndra"]);
  for (const series of [flexed, SHOWCASE_SERIES, STARTER_SERIES]) {
    for (const filter of [null, ...ROLES]) {
      for (const slot of [null, ...ROLES]) {
        const view = look(series, openRole(look(series), slot));
        const fit = poolFit(view, filter)!;
        const legal = legalNow(view.current.actions, view.room.locks, catalogOf(series));
        for (const { name } of catalogOf(series).champions.filter((c) => legal(c.name))) {
          const pick = applyAction(series, name, fit.role ?? undefined).game!.actions.at(-1)!;
          const praised = isEntered(view.room, fit.seat, pick.role!) && offComfort(view.room, pick) === null;
          assert.equal(fit.comfort(name), praised, `${name}, filter ${filter}, slot ${slot}`);
        }
      }
    }
  }
});

test("while banning, comfort is the other team's pool, narrowed by the role filter", () => {
  const series = createOwnSeries({ firstSide: "blue", firstPick: "blue", pools: { teamA: EMPTY_POOLS, teamB: { ...EMPTY_POOLS, BOT: ["Ashe"] } }, earlier: [] });
  const at = (filter: Role | null) => poolFit(look(series), filter)!;
  assert.deepEqual([at(null).seat, at(null).comfort("Ashe"), at("BOT").comfort("Ashe"), at("SUP").comfort("Ashe")], ["them", true, true, false]);
});
