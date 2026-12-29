import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { test, before, after } from "node:test";
import { chromium } from "playwright";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { catalog, fixture, replay } from "./league-fixture.mjs";
import { RIOT_NOTICE } from "../src/notice.ts";
import { decode, encode } from "../src/links.ts";

const state = mkdtempSync(join(tmpdir(), "wargraph-worker-"));
let browser, worker, base;
const errors = [];
async function port() {
  const s = createServer();
  await new Promise((resolve) => s.listen(0, "127.0.0.1", resolve));
  const n = s.address().port;
  s.close();
  return n;
}
before(async () => {
  const n = await port();
  base = "http://127.0.0.1:" + n;
  worker = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "scripts/routing-worker.mjs",
      "--config",
      "../wrangler.jsonc",
      "--local",
      "--ip",
      "127.0.0.1",
      "--inspector-ip",
      "127.0.0.1",
      "--port",
      String(n),
      "--inspector-port",
      String(await port()),
      "--persist-to",
      state,
      "--log-level",
      "error",
    ],
    {
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
      stdio: ["ignore", "ignore", "inherit"],
      detached: true,
    },
  );
  for (let i = 0; i < 150; i++) {
    if (worker.exitCode !== null) throw Error("Worker failed to start");
    if (
      await fetch(base).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await delay(200);
  }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  if (worker?.pid && worker.exitCode === null) process.kill(-worker.pid, "SIGTERM");
  rmSync(state, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});
async function open(path = "/draft", phone = false, init, source = fixture) {
  const p = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: phone,
  });
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => errors.push(e.name));
  await p.route("**/library.json", (r) => r.fulfill({ json: source }));
  if (init) await p.addInitScript(init);
  await p.goto(base + path);
  await p.waitForSelector("footer");
  return p;
}
const op = (p, n) => p.locator('[data-op="' + n + '"]');
const tab = (p, n) => p.locator('[data-tab="' + n + '"]').click();
const nav = (p, n) => p.locator('[data-nav="' + n + '"]').click();
const copy = async (p) => {
  await op(p, "share").click();
  await p.locator("[role=dialog] input").waitFor();
  const s = await p.locator("[role=dialog] input").inputValue();
  await p.keyboard.press("Escape");
  return new URL(s).hash;
};
const series = async (p) => decode(await copy(p));
const create = async (p, n = 5) => {
  await p.click("[data-format='" + n + "']");
  await op(p, "create").click();
};
async function choose(p, champion) {
  await p.locator("input[type=search]").fill(champion);
  await p.locator('[data-option="' + champion + '"]').click();
  await op(p, "commit").click();
}

test("the public Worker serves the planner, refuses anonymous verification and retires the results route", async () => {
  assert.equal((await fetch(base + "/verified")).status, 401);
  assert.equal((await fetch(base + "/results")).status, 404);
  assert.equal((await fetch(base + "/draft")).status, 200);
});
for (const phone of [false, true])
  test(
    "landing to populated opponent, required notice on both routes, touch preview · " +
      (phone ? "phone" : "desktop"),
    async () => {
      const p = await open("/", phone);
      for (const route of ["/", "/draft"]) {
        if (route === "/draft") await p.locator('a[href="/draft"]').first().click();
        const legal = p.getByText(RIOT_NOTICE, { exact: true });
        await legal.waitFor({ state: "visible" });
        await p.locator('footer a[href="https://lol.fandom.com/"]').waitFor();
        await p.locator('footer a[href="https://creativecommons.org/licenses/by-sa/3.0/"]').waitFor();
        assert.equal(await p.locator('a[href*="verified"], footer a[href*="github.com"]').count(), 0);
      }
      await p.click('[data-select-team="1"]');
      await p.locator("[role=dialog] input").fill(" eSt ");
      await p.click("[data-team=East]");
      await create(p);
      const s = await series(p);
      assert.equal(s.teams[1].name, "East");
      for (const t of s.teams) for (const player of t.players) assert(player.name && player.regulars.length);
      await tab(p, "Draft");
      const option = p.locator("[data-option=Vi]");
      if (phone) await option.tap();
      else await option.hover();
      assert.equal((await series(p)).games[0].actions.length, 0);
      await p.close();
    },
  );
for (const best of [3, 5])
  test("best of " + best + " plays every pick and ban through the final game and reopens it", async () => {
    const p = await open();
    await create(p, best);
    for (let g = 0; g < best; g++) {
      await tab(p, "Draft");
      assert.equal(await p.locator("[data-winner]").count(), 0);
      for (let i = 0; i < 20; i++) await op(p, "commit").click();
      await p.locator("[data-winner='" + (g % 2) + "']").click();
    }
    const s = await series(p);
    assert.equal(s.games.length, best);
    assert.deepEqual(
      s.games.map((g) => g.winner),
      Array.from({ length: best }, (_, i) => (i % 2 ? "red" : "blue")),
    );
    const all = s.games.flatMap((g) => g.actions.filter((a) => a.kind === "pick").map((a) => a.champion));
    assert.equal(new Set(all).size, 10 * best);
    assert.equal(await op(p, "draft").count(), 0);
    await p.locator("[data-reopen]").last().click();
    await op(p, "undo").click();
    const updated = await series(p);
    assert.equal(updated.games.at(-1).winner, null);
    assert.equal(updated.games.at(-1).actions.length, 19);
    await p.close();
  });
test("both teams hit a kept pick, flex costs both roles, role swaps and saved comparisons persist", async () => {
  const p = await open();
  await create(p);
  for (const [role, name] of [
    ["TOP", "Gnar"],
    ["JNG", "Graves"],
  ]) {
    await p.click('[data-slot="3-' + role + '"]');
    await p.locator("[role=dialog] input").fill(name);
    await p.click("[data-champ=" + name + "]");
  }
  await tab(p, "Draft");
  const transfers = await p
    .locator("[data-option=Graves] [data-loss]")
    .evaluateAll((nodes) => nodes.map((el) => [el.dataset.loss, +el.dataset.before, +el.dataset.after]));
  assert.deepEqual(transfers, [
    ["TOP", 2, 1],
    ["JNG", 2, 1],
  ]);
  for (const c of ["Anivia", "Ziggs", "Jinx", "Corki", "Kai'Sa", "Varus"]) await choose(p, c);
  for (const [index, c] of ["Gnar", "Graves"].entries()) {
    await choose(p, c);
    await p.locator("[role=dialog] [role=alert]").waitFor();
    await op(p, "override").click();
    assert.equal((await series(p)).games[0].actions.length, 7 + index);
  }
  await p.click('[data-role="0-TOP"]');
  await p.click("[data-swap=MID]");
  await op(p, "compare").click();
  await op(p, "save-draft").click();
  await p.keyboard.press("Escape");
  await op(p, "undo").click();
  const result = await series(p);
  assert.equal(result.games[0].actions[6].role, "MID");
  assert.equal(result.games[0].drafts[0].length, 8);
  assert.equal(result.games[0].actions.length, 7);
  await p.close();
});
test("multiple saved series restore independently, share links cannot overwrite, delete can undo", async () => {
  const p = await open();
  await create(p, 3);
  await p.locator("textarea").first().fill("first plan");
  const hash = await copy(p);
  await op(p, "new").click();
  await create(p);
  await p.locator("textarea").first().fill("second plan");
  await p.reload();
  await op(p, "open").last().click();
  assert.equal((await series(p)).notes[0], "first plan");
  await p.goto(base + "/" + hash);
  await op(p, "save-copy").click();
  await nav(p, "Series");
  assert.equal(await op(p, "open").count(), 3);
  await op(p, "delete").first().click();
  assert.equal(await op(p, "open").count(), 2);
  await op(p, "restore").click();
  await op(p, "delete").first().click();
  await p.goto(base + "/" + hash.slice(0, -2));
  await p.waitForSelector("footer");
  assert.equal(await op(p, "save-copy").count(), 0);
  await nav(p, "Series");
  await op(p, "open").first().click();
  assert.equal((await series(p)).notes[0], "second plan");
  await p.close();
});
test("old root fragments import as an independent series", async () => {
  const p = await open(
    "/#series=1.yours.theirs&nameA=A+%26+B&nameB=Opponent&poolA=Gnar-Vi....&poolB=..Azir..&earlier=red.blue.Gwen-Nidalee-Orianna-Jhin-Bard.Vayne-LeeSin-Zoe-Ashe-Zyra&draft=red.blue.blue-Gnar&pin=blue-Gnar&line=A&check=1psvg80",
  );
  await op(p, "save-draft").waitFor();
  await p.keyboard.press("Escape");
  const s = await series(p);
  assert.equal(s.games[1].drafts[0][0].champion, "Gnar");
  assert.equal(s.teams[0].name, "A & B");
  await p.close();
});
for (const [failure, init] of [
  [
    "quota",
    () => {
      Storage.prototype.setItem = () => {
        throw new DOMException("", "QuotaExceededError");
      };
    },
  ],
  [
    "blocked",
    () => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("", "SecurityError");
        },
      });
    },
  ],
])
  test(failure + " storage gives a warning and an exportable working copy", async () => {
    const p = await open("/draft", false, init);
    await create(p);
    await p.locator("textarea").first().fill("keep this");
    await p.locator("[role=alert]").waitFor();
    assert.equal((await series(p)).notes[0], "keep this");
    await p.close();
  });
test("one-page PDF retains the final note, kept champion and data attribution", async () => {
  const p = await open();
  await create(p);
  await p.locator("textarea").last().fill("End marker");
  await p.click('[data-slot="5-SUP"]');
  await p.click("[data-champ=Rakan]");
  await tab(p, "Match brief");
  const bytes = await p.pdf({ preferCSSPageSize: true });
  const task = getDocument({ data: new Uint8Array(bytes) });
  const pdf = await task.promise;
  assert.equal(pdf.numPages, 1);
  const text = (await (await pdf.getPage(1)).getTextContent()).items.map((x) => x.str).join(" ");
  for (const v of ["Rakan", "End marker", "Leaguepedia", "CC BY-SA"]) assert(text.includes(v), v);
  await task.destroy();
  await p.close();
});
const publish = async (page, expected) => {
  const observed = page.waitForResponse(
    (r) => r.url().endsWith("/api/space") && r.request().postDataJSON().action === "save",
  );
  await op(page, "publish").click();
  assert.equal((await observed).status(), expected);
};

test("two browsers exchange shared plans, pool edits and a conflicting save through a local SQLite Durable Object", async () => {
  const p = await open("/draft?space=new");
  await p.locator("[role=dialog] input").fill("Test club");
  await op(p, "create-space").click();
  await op(p, "copy").waitFor();
  const space = new URL(await p.locator("[role=dialog] input").inputValue()).hash;
  await p.keyboard.press("Escape");
  await create(p);
  await p.locator("textarea").first().fill("one");
  await publish(p, 200);
  const other = await open("/draft" + space, true);
  await op(other, "open-team").click();
  assert.equal((await series(other)).notes[0], "one");
  await nav(other, "My team");
  await other.click("[data-player='0']");
  await other.click("[data-op=add-champ]");
  await other.click("[data-champ=Anivia]");
  await other.keyboard.press("Escape");
  await tab(other, "Plan");
  await other.locator("textarea").first().fill("two");
  await publish(other, 200);
  await p.locator("textarea").first().fill("private");
  await publish(p, 409);
  assert.equal((await series(p)).notes[0], "private");
  await op(p, "space").click();
  await op(p, "open-team").click();
  await op(p, "confirm").click();
  const updated = await series(p);
  assert.equal(updated.notes[0], "two");
  assert(updated.teams[0].players[0].added.includes("Anivia"));
  await p.close();
  await other.close();
});
test("scouting shows recurring picks, bans and changes by game, and imports extra coach knowledge into a new series", async () => {
  const p = await open();
  await nav(p, "Opponents");
  const counts = async (n, key, c) =>
    (
      await p
        .locator('[data-game="' + n + '"] [data-stat-kind="' + key + '"][data-pool-stat="' + c + '"]')
        .innerText()
    )
      .match(/\d+/g)
      .map(Number);
  assert.deepEqual(await counts(0, "bans", "Karma"), [4, 6]);
  assert.deepEqual(await counts(1, "picks", "Ahri"), [2, 2]);
  assert.deepEqual(await counts(3, "bans", "Gragas"), [2, 2]);
  await p.click('[data-player="0"]');
  await p.locator("[role=dialog] [role=combobox]").click();
  await p.getByRole("option", { name: "EastTop", exact: true }).click();
  await p.keyboard.press("Escape");
  await op(p, "paste-pools").click();
  await p.locator("[role=dialog] textarea").fill("Anivia, Orriana\n\n\n\nRakan");
  await op(p, "paste").click();
  assert((await p.locator("[role=status]").innerText()).includes("Orriana"));
  await op(p, "back").click();
  await create(p);
  const { teams } = await series(p);
  assert.equal(teams[1].players[0].name, "EastTop");
  assert.deepEqual(teams[1].players[0].regulars, ["Gnar"]);
  assert.deepEqual(teams[1].players[0].added, ["Anivia"]);
  assert.deepEqual(teams[1].players[4].added, ["Rakan"]);
  await p.close();
});
test("a series in progress rejects nine picks, carries ten and respects an independent first pick", async () => {
  const p = await open();
  await p.locator("summary").first().click();
  await op(p, "earlier").click();
  const rows = p.locator("main input");
  await rows.nth(0).fill(catalog.slice(0, 5).join(", "));
  await rows.nth(1).fill(catalog.slice(5, 9).join(", "));
  await op(p, "create").click();
  await p.locator("[role=alert]").waitFor();
  await nav(p, "Opponents");
  await op(p, "back").click();
  assert.equal(await rows.nth(0).inputValue(), catalog.slice(0, 5).join(", "));
  await rows.nth(1).fill(catalog.slice(5, 10).join(", "));
  await p.getByRole("combobox", { name: "First pick", exact: true }).click();
  await p.getByRole("option", { name: "South", exact: true }).click();
  await op(p, "create").click();
  await tab(p, "Draft");
  assert.equal(await p.locator('[data-option="' + catalog[0] + '"]').count(), 0);
  await op(p, "commit").click();
  const s = await series(p);
  assert.equal(s.games[0].actions.length, 10);
  assert.equal(s.games[1].blueTeam, "0");
  assert.equal(s.games[1].actions[0].side, "red");
  await p.close();
});
test("portraits and static pages bypass Worker execution while private URLs still require it", async () => {
  for (const path of [
    "/verified",
    "/verified/login",
    "/api/verified/cards",
    "/api/verified/scorecard",
    "/api/space",
  ]) {
    const res = await fetch(base + path);
    assert.equal(res.headers.get("x-test-worker"), "invoked", path);
    assert.equal(res.status, path === "/api/space" ? 403 : 401, path);
    assert.match(res.headers.get("cache-control"), /private, no-store/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    if (path.startsWith("/verified"))
      assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  }
  for (const path of ["/champions/Gnar.png", "/", "/draft", "/library.json"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get("x-test-worker"), null, path);
  }
  assert.equal((await fetch(base + "/results")).status, 404);
});
async function addToTop(p, n) {
  await nav(p, "My team");
  await p.click('[data-player="0"]');
  await op(p, "add-champ").click();
  await p.click('[data-champ="' + n + '"]');
  await p.keyboard.press("Escape");
}
test("a keep can move from a finished game to a later open slot", async () => {
  const p = await open();
  await create(p);
  const keep = async (n) => {
    await p.click('[data-slot="' + n + '-SUP"]');
    await p.click("[data-champ=Rakan]");
    assert.equal(await p.locator("[role=dialog]").count(), 0);
  };
  await keep(1);
  await tab(p, "Draft");
  for (let i = 0; i < 20; i++) await op(p, "commit").click();
  await p.click('[data-winner="0"]');
  await keep(3);
  assert.deepEqual((await series(p)).keeps, [{ champion: "Rakan", game: 3, role: "SUP" }]);
  await p.close();
});
test("My team edits survive tab changes, reload, and creating another series", async () => {
  const p = await open();
  await addToTop(p, "Teemo");
  await nav(p, "Series");
  await nav(p, "My team");
  assert.equal(await p.locator('[data-player="0"] img[alt=Teemo]').count(), 1);
  await p.reload();
  await create(p);
  assert((await series(p)).teams[0].players[0].added.includes("Teemo"));
  await addToTop(p, "Anivia");
  await p.reload();
  await op(p, "new").click();
  await create(p);
  assert.deepEqual((await series(p)).teams[0].players[0].added, ["Teemo", "Anivia"]);
  await p.close();
});
async function club(name = "Original") {
  const p = await open("/draft?space=new");
  await p.locator("[role=dialog] input").fill(name);
  await op(p, "create-space").click();
  await op(p, "copy").waitFor();
  const hash = new URL(await p.locator("[role=dialog] input").inputValue()).hash;
  await p.keyboard.press("Escape");
  return { p, hash };
}
async function published() {
  const room = await club();
  await create(room.p);
  await publish(room.p, 200);
  await room.p.locator("main [role=status]").waitFor();
  return room;
}
async function oldBookmark({ p, hash }) {
  await p.evaluate((secret) => {
    const plans = Object.entries(localStorage).filter(([key]) => key.startsWith("wargraph.plan."));
    localStorage.clear();
    for (const [key, value] of plans) localStorage.setItem(key, value);
    localStorage.setItem("wargraph.space", secret);
  }, hash.slice(7));
}
test("a slow space lookup cannot turn an update into a second publish", async () => {
  const legacy = await published();
  const { p } = legacy;
  await oldBookmark(legacy);
  const started = p.waitForRequest(
    (req) => req.url().endsWith("/api/space") && req.postDataJSON().action === "list",
  );
  const { promise, resolve } = Promise.withResolvers();
  await p.route("**/api/space", async (route) => {
    if (route.request().postDataJSON().action === "list") await promise;
    await route.continue();
  });
  await p.reload();
  await started;
  await op(p, "open").click();
  await p.locator("textarea").first().fill("during lookup");
  resolve();
  await op(p, "publish").waitFor();
  await publish(p, 200);
  await op(p, "space").click();
  await op(p, "open-team").first().waitFor();
  assert.equal(await op(p, "open-team").count(), 1);
  await p.close();
});
test("an offline edit retains the original revision across reload and receives a stale save conflict", async () => {
  const { p, hash } = await published();
  await oldBookmark({ p, hash });
  const other = await open("/draft" + hash);
  await op(other, "open-team").click();
  await p.route("**/api/space", (r) => r.abort());
  await p.reload();
  await op(p, "open").click();
  await p.locator("textarea").first().fill("offline");
  const warning = await p.locator("[role=alert]").first().innerText();
  assert(!/failed to fetch|networkerror/i.test(warning));
  await other.locator("textarea").first().fill("other");
  await publish(other, 200);
  await p.unroute("**/api/space");
  await p.reload();
  await op(p, "open").click();
  await publish(p, 409);
  assert.equal((await series(p)).notes[0], "offline");
  await other.close();
  await p.close();
});
test("opening a shared series repeatedly reuses a single local plan and preserves unpublished edits", async () => {
  const { p, hash } = await published();
  const other = await open("/draft" + hash);
  await op(other, "open-team").click();
  await other.locator("textarea").first().fill("pending");
  for (let i = 0; i < 2; i++) {
    await op(other, "space").click();
    await op(other, "open-team").click();
  }
  const saved = await series(other);
  await nav(other, "Series");
  assert.equal(await op(other, "open").count(), 1);
  assert.equal(saved.notes[0], "pending");
  await p.close();
  await other.close();
});
test("joining a second space retains the first through reload, and leaving can be cancelled", async () => {
  const a = await club("Alpha"),
    b = await club("Beta");
  const p = a.p;
  await p.goto(base + "/draft" + b.hash);
  await op(p, "copy").waitFor();
  await p.reload();
  await op(p, "space").click();
  const switcher = op(p, "spaces");
  await switcher.waitFor();
  await switcher.click();
  const roomNames = await p.getByRole("option").allTextContents();
  assert(["Alpha", "Beta"].every((n) => roomNames.includes(n)));
  await p.getByRole("option", { name: "Alpha" }).click();
  await op(p, "copy").waitFor();
  assert(new URL(await p.locator("[role=dialog] input").inputValue()).hash === a.hash);
  await op(p, "leave").click();
  await op(p, "cancel").click();
  assert(new URL(await p.locator("[role=dialog] input").inputValue()).hash === a.hash);
  await op(p, "leave").click();
  await op(p, "confirm").click();
  await p.reload();
  await op(p, "space").click();
  await op(p, "copy").waitFor();
  assert(new URL(await p.locator("[role=dialog] input").inputValue()).hash === b.hash);
  await p.close();
  await b.p.close();
});
test("deletion on another device preserves the local draft without offering a nonexistent remote version", async () => {
  const { p, hash } = await published();
  const other = await open("/draft" + hash);
  const removal = other.waitForResponse(
    (r) => r.url().endsWith("/api/space") && r.request().postDataJSON().action === "remove",
  );
  await op(other, "remove-team").click();
  await op(other, "confirm").click();
  assert.equal((await removal).status(), 200);
  await p.locator("textarea").first().fill("unsent");
  await publish(p, 410);
  await p.locator("main [role=status]").waitFor();
  assert.equal(await p.locator("main [role=status] button").count(), 0);
  assert.equal((await series(p)).notes[0], "unsent");
  await p.close();
  await other.close();
});
test("showing the replay result leaves the device list untouched until a copy is saved", async () => {
  const p = await open("/draft?replay=5");
  for (let n = 0; n < 19; n++) await op(p, "next").click();
  assert.equal((await series(p)).games[4].winner, "blue");
  await nav(p, "Series");
  assert.equal(await op(p, "open").count(), 0);
  await p.close();
});
test("dense PDF identifies picks by role, names remaining options and includes the last draft and credits", async () => {
  const p = await open();
  await create(p);
  const s = await series(p);
  s.games = structuredClone(replay);
  const last = s.games.at(-1);
  last.winner = null;
  last.drafts = Array.from({ length: 6 }, (_, i) => last.actions.slice(0, 15 + i));
  s.notes = s.notes.map((_, i) =>
    ("Note " + (i + 1) + " " + "review the second rotation ".repeat(7)).slice(0, 160),
  );
  const unused = catalog.slice(100, 160);
  s.teams.forEach((team, t) =>
    team.players.forEach((player, r) => {
      player.regulars = unused.slice((t * 5 + r) * 6, (t * 5 + r + 1) * 6);
    }),
  );
  await p.goto(base + "/draft" + encode(s));
  await tab(p, "Match brief");
  const task = getDocument({ data: new Uint8Array(await p.pdf({ preferCSSPageSize: true })) });
  const pdf = await task.promise;
  assert.equal(pdf.numPages, 1);
  const page = await pdf.getPage(1);
  assert(Math.abs(page.view[2] - 595) < 2 && Math.abs(page.view[3] - 842) < 2);
  const text = (await page.getTextContent()).items
    .map((x) => x.str)
    .join(" ")
    .replace(/\s/g, "");
  for (const name of [...unused, "Note 5", "Leaguepedia", "CC BY-SA"])
    assert(text.includes(name.replace(/\s/g, "")), name);
  for (const a of last.actions.filter((a) => a.kind === "pick")) {
    const role = { TOP: "Top", JNG: "Jungle", MID: "Mid", BOT: "Bot", SUP: "Support" }[a.role];
    const expected = [last.actions, ...last.drafts].filter((actions) =>
      actions.some((pick) => pick.champion === a.champion),
    ).length;
    assert.equal(
      text.split(role + a.champion.replace(/\s/g, "")).length - 1,
      expected,
      role + " " + a.champion,
    );
  }
  await task.destroy();
  await p.close();
});
test("switching spaces cannot redirect an existing shared series to a different team", async () => {
  const { p, hash } = await published();
  const second = await club("Another club");
  await p.goto(base + "/draft" + second.hash);
  await op(p, "copy").waitFor();
  await p.keyboard.press("Escape");
  await op(p, "open").click();
  await p.locator("textarea").first().fill("For the original team");
  await publish(p, 200);
  const first = await open("/draft" + hash);
  await op(first, "open-team").click();
  assert.equal((await series(first)).notes[0], "For the original team");
  const read = second.p.waitForResponse(
    (r) => r.url().endsWith("/api/space") && r.request().postDataJSON().action === "list",
  );
  await op(second.p, "space").click();
  assert.equal((await (await read).json()).rows.length, 0);
  await first.close();
  await p.close();
  await second.p.close();
});
test("a conflicting save can keep the local copy independent before loading the team's update", async () => {
  const { p, hash } = await published();
  const other = await open("/draft" + hash);
  await op(other, "open-team").click();
  await other.locator("textarea").first().fill("team note");
  await publish(other, 200);
  await p.locator("textarea").first().fill("private note");
  await publish(p, 409);
  await op(p, "keep-local").click();
  await op(p, "space").click();
  await op(p, "open-team").click();
  assert.equal((await series(p)).notes[0], "team note");
  await nav(p, "Series");
  assert.equal(await op(p, "open").count(), 2);
  await op(p, "open").last().click();
  assert.equal((await series(p)).notes[0], "private note");
  await p.close();
  await other.close();
});
test("keyboard drafting steps through search, undo/redo restores and clears, kept confirmation protects future games", async () => {
  const p = await open();
  await create(p);
  await p.click('[data-slot="2-TOP"]');
  await p.locator("[role=dialog] input").fill("Gnar");
  await p.click("[data-champ=Gnar]");
  await tab(p, "Draft");
  await p.keyboard.press("/");
  await p.keyboard.type("An");
  await p.locator("[data-option=Annie]").waitFor();
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  let s = await series(p);
  assert.equal(s.games[0].actions.length, 1);
  assert.equal(s.games[0].actions[0].champion, "Annie");
  await p.keyboard.press("ControlOrMeta+z");
  s = await series(p);
  assert.equal(s.games[0].actions.length, 0);
  assert.equal(await op(p, "redo").isDisabled(), false);
  await p.keyboard.press("ControlOrMeta+Shift+z");
  s = await series(p);
  assert.equal(s.games[0].actions.length, 1);
  assert.equal(s.games[0].actions[0].champion, "Annie");
  await op(p, "undo").click();
  s = await series(p);
  assert.equal(s.games[0].actions.length, 0);
  await p.keyboard.press("Control+y");
  s = await series(p);
  assert.equal(s.games[0].actions.length, 1);
  assert.equal(s.games[0].actions[0].champion, "Annie");
  await op(p, "undo").click();
  s = await series(p);
  assert.equal(s.games[0].actions.length, 0);
  await op(p, "redo").click();
  s = await series(p);
  assert.equal(s.games[0].actions.length, 1);
  await op(p, "undo").click();
  await p.keyboard.press("/");
  await p.keyboard.type("Vi");
  await p.locator("[data-option=Vi]").waitFor();
  await p.keyboard.press("Enter");
  s = await series(p);
  assert.equal(s.games[0].actions.length, 1);
  assert.equal(s.games[0].actions[0].champion, "Vi");
  assert.equal(await op(p, "redo").isDisabled(), true);
  for (let i = 1; i < 6; i++) await op(p, "commit").click();
  s = await series(p);
  assert.equal(s.games[0].actions.length, 6);
  await p.keyboard.press("/");
  await p.keyboard.type("Gnar");
  await p.locator("[data-option=Gnar]").waitFor();
  await p.keyboard.press("Enter");
  await p.locator("[role=dialog] [role=alert]").waitFor({ state: "visible" });
  await p.keyboard.press("Escape");
  await p.locator("[role=dialog] [role=alert]").waitFor({ state: "hidden" });
  s = await series(p);
  assert.equal(s.games[0].actions.length, 6);
  await p.keyboard.press("Escape");
  await p.keyboard.press("/");
  await p.keyboard.type("Gnar");
  await p.locator("[data-option=Gnar]").waitFor();
  await p.keyboard.press("Enter");
  await p.locator("[role=dialog] [role=alert]").waitFor({ state: "visible" });
  await p.keyboard.press("Enter");
  await p.locator("[role=dialog] [role=alert]").waitFor({ state: "hidden" });
  s = await series(p);
  assert.equal(s.games[0].actions.length, 7);
  assert.equal(s.games[0].actions[6].champion, "Gnar");
  await p.close();
});
test("keyboard guards block publish races, held Enter, dialog cancel, stale focus, summary Enter, and preserve/reset redo", async () => {
  const p = await open("/draft?space=new");
  await p.locator("[role=dialog] input").fill("Guard club");
  await op(p, "create-space").click();
  await op(p, "copy").waitFor();
  await p.keyboard.press("Escape");
  await create(p);
  await p.click('[data-slot="2-TOP"]');
  await p.locator("[role=dialog] input").fill("Gnar");
  await p.click("[data-champ=Gnar]");
  await tab(p, "Draft");
  await op(p, "commit").click();
  const { promise, resolve } = Promise.withResolvers();
  await p.route("**/api/space", async (r) => {
    if (r.request().postDataJSON()?.action === "save") await promise;
    await r.continue();
  });
  await op(p, "publish").click();
  await p.locator("main[inert]").waitFor();
  await p.waitForFunction(() => document.activeElement === document.body);
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  resolve();
  await p.locator("main [role=status]").waitFor();
  assert.equal((await series(p)).games[0].actions.length, 1);
  await p.unroute("**/api/space");
  await p.reload();
  await p.waitForSelector("footer");
  await op(p, "open").first().click();
  await tab(p, "Draft");
  assert.equal((await series(p)).games[0].actions.length, 1);

  await op(p, "commit").click();
  await op(p, "commit").click();
  await op(p, "undo").click();
  await p.keyboard.press("ArrowDown");
  const moved = await p.locator('[data-option][aria-pressed="true"]').getAttribute("data-option");
  await p.keyboard.press("Enter");
  let s = await series(p);
  assert.equal(s.games[0].actions.length, 3);
  assert.equal(s.games[0].actions[2].champion, moved);

  await p.locator("[data-history] summary").focus();
  await p.keyboard.press("Enter");
  await p.locator("[data-history][open]").waitFor();
  assert.equal((await series(p)).games[0].actions.length, 3);

  await p.keyboard.press("/");
  await p.keyboard.down("Enter");
  await p.keyboard.down("Enter");
  await p.keyboard.down("Enter");
  await p.keyboard.up("Enter");
  assert.equal((await series(p)).games[0].actions.length, 4);

  while ((await series(p)).games[0].actions.length < 6) {
    await p.locator("[data-option]:not([data-option=Gnar])").first().click();
    await op(p, "commit").click();
  }
  await p.keyboard.press("/");
  await p.keyboard.type("Gnar");
  await p.locator("[data-option=Gnar]").waitFor();
  await p.keyboard.down("Enter");
  await p.locator("[role=dialog] [role=alert]").waitFor({ state: "visible" });
  await p.keyboard.down("Enter");
  await p.keyboard.up("Enter");
  assert.equal(await p.locator("[role=dialog] [role=alert]").isVisible(), true);
  assert.match(await p.locator("[data-history] summary").innerText(), /\b6 \/ 20\b/);

  await op(p, "cancel").focus();
  await p.keyboard.press("Enter");
  await p.locator("[role=dialog] [role=alert]").waitFor({ state: "hidden" });
  assert.equal((await series(p)).games[0].actions.length, 6);

  await p.keyboard.press("Escape");
  await op(p, "commit").click();
  await p.locator("[data-role]:not([disabled])").first().click();
  await p.locator("[data-swap]:not([disabled])").last().click();
  const swappedRole = (await series(p)).games[0].actions[6].role;
  await p.keyboard.press("ControlOrMeta+z");
  await p.keyboard.press("ControlOrMeta+Shift+z");
  assert.equal((await series(p)).games[0].actions[6].role, swappedRole);

  await op(p, "commit").click();
  await op(p, "undo").click();
  assert.equal(await op(p, "redo").isDisabled(), false);
  await p.locator("[data-role]:not([disabled])").first().click();
  await p.locator("[data-swap]:not([disabled])").first().click();
  assert.equal(await op(p, "redo").isDisabled(), true);

  await op(p, "undo").click();
  assert.equal(await op(p, "redo").isDisabled(), false);
  await op(p, "compare").click();
  await op(p, "save-draft").click();
  await op(p, "swap-draft").click();
  await p.keyboard.press("Escape");
  assert.equal(await op(p, "redo").isDisabled(), true);
  await p.close();
});

test("the featured ban and first pick consume the opponent's last two top regulars", async () => {
  const source = structuredClone(fixture);
  const actions = source.featured.replay[4].actions;
  const ban = actions[2].champion,
    pick = actions[6].champion;
  for (const [i, row] of source.records.entries()) row.teams[1].picks[0] = i % 2 ? ban : pick;
  const p = await open("/", true, undefined, source);
  const left = p.locator("[data-left]");
  assert.equal(await left.innerText(), "1");
  await p.locator('[data-highlight="' + pick + '"]').tap();
  assert.equal(await left.innerText(), "0");
  await p.locator('[data-highlight="' + ban + '"]').tap();
  assert.equal(await left.innerText(), "1");
  await p.locator('a[href="/draft?replay=5"]').first().click();
  const s = await series(p);
  assert.equal(s.games.length, 5);
  assert.deepEqual(s.games[4].actions, actions.slice(0, 2));
  await p.close();
});

test("quick find moves between a series and the draft without committing keys in the palette", async () => {
  const p = await open();
  await create(p);
  await p.keyboard.press("ControlOrMeta+k");
  const box = p.getByRole("dialog").getByRole("combobox");
  await box.fill("Draft");
  await box.press("Enter");
  await op(p, "commit").waitFor();
  await p.keyboard.press("/");
  await p.keyboard.type("Anivia");
  await p.keyboard.press("ControlOrMeta+k");
  await box.fill("Opponents");
  await box.press("Enter");
  await p.locator("[data-player]").first().waitFor();
  assert.equal((await series(p)).games[0].actions.length, 0);
  await nav(p, "Series");
  await op(p, "commands").click();
  await box.fill("North");
  await box.press("Enter");
  const saved = await series(p);
  assert.deepEqual(
    saved.teams.map((t) => t.name),
    ["North", "South"],
  );
  await p.close();
});

test("draft A and B restore independent picks and can be swapped without losing the current line", async () => {
  const p = await open();
  await create(p);
  await tab(p, "Draft");
  for (const champion of ["Anivia", "Ziggs", "Jinx", "Corki", "Kai'Sa", "Varus"]) await choose(p, champion);
  for (const champion of ["Gnar", "Graves"]) {
    await choose(p, champion);
    await op(p, "compare").click();
    await op(p, "save-draft").click();
    await p.keyboard.press("Escape");
    await op(p, "undo").click();
  }
  await choose(p, "Rakan");
  await op(p, "compare").click();
  await op(p, "swap-draft").first().click();
  const game = (await series(p)).games[0];
  assert.equal(game.actions.at(-1).champion, "Gnar");
  assert.deepEqual(
    game.drafts.map((d) => d.at(-1).champion),
    ["Rakan", "Graves"],
  );
  await p.close();
});

test("replay shortcuts follow the recorded actions and leave no editable draft behind", async () => {
  const p = await open("/draft?replay=5");
  await p.keyboard.press("ControlOrMeta+z");
  assert.deepEqual((await series(p)).games[4].actions, replay[4].actions.slice(0, 1));
  await p.keyboard.press("ControlOrMeta+Shift+z");
  assert.deepEqual((await series(p)).games[4].actions, replay[4].actions.slice(0, 2));
  await nav(p, "Series");
  assert.equal(await op(p, "open").count(), 0);
  await p.close();
});

test("quick find protects a failed save when opening the same or another series", async () => {
  const p = await open();
  await p.click('[data-select-team="1"]');
  await p.click("[data-team=East]");
  await create(p, 3);
  await op(p, "new").click();
  await create(p);
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("", "QuotaExceededError");
    };
  });
  await p.locator("textarea").first().fill("Unstored rotation");
  const pick = async (name) => {
    await op(p, "commands").click();
    const box = p.getByRole("dialog").getByRole("combobox");
    await box.fill(name);
    await box.press("Enter");
  };
  await pick("South");
  await pick("East");
  await op(p, "cancel").click();
  assert.equal((await series(p)).notes[0], "Unstored rotation");
  await pick("East");
  await op(p, "confirm").click();
  assert.equal((await series(p)).teams[1].name, "East");
  await pick("South");
  assert.equal((await series(p)).notes[0], "Unstored rotation");
  await nav(p, "Series");
  await op(p, "cancel").click();
  assert.equal((await series(p)).notes[0], "Unstored rotation");
  await p.close();
});

test("Enter confirms a clicked champion but only selects an unselected focused row", async () => {
  const p = await open();
  await create(p);
  await tab(p, "Draft");
  await p.click("[data-option=Ahri]");
  await p.keyboard.press("Enter");
  const actions = async () => (await series(p)).games[0].actions.map((a) => a.champion);
  assert.deepEqual(await actions(), ["Ahri"]);
  await p.locator("[data-option=Gnar]").focus();
  await p.keyboard.press("Enter");
  assert.deepEqual(await actions(), ["Ahri"]);
  await p.locator("[data-option=Gnar]").focus();
  await p.keyboard.press("Enter");
  assert.deepEqual(await actions(), ["Ahri", "Gnar"]);
  await p.close();
});

for (const source of ["replay", "shared link"])
  test("My team edits in a " + source + " stay with the series copy", async () => {
    const p = await open();
    await create(p);
    const path = source === "replay" ? "?replay=5" : await copy(p);
    await addToTop(p, "Teemo");
    const mine = (await series(p)).teams[0];
    await p.goto(base + "/draft" + path);
    await op(p, "save-copy").waitFor();
    await addToTop(p, "Anivia");
    await addToTop(p, "Braum");
    await p.reload();
    await op(p, "open").first().click();
    assert.deepEqual((await series(p)).teams[0].players[0].added, ["Anivia", "Braum"]);
    await addToTop(p, "Lulu");
    await p.reload();
    await op(p, "new").click();
    await create(p);
    assert.deepEqual((await series(p)).teams[0], mine);
    await p.close();
  });
