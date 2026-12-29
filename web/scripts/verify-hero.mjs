import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { checkLaneVisibility, checkTouchPick, walkBrokenLink, walkCoach, walkOnePool, walkShowcase, walkSteady } from "./coach-walk.mjs";
import { serve } from "./serve.mjs";
import { measure, watchClick, watchMotion } from "./measure.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_PATH || "playwright");
const web = path.resolve(import.meta.dirname, "..");
const sizes = [[1440, 900], [1280, 800], [390, 844]];
const PORTRAITS = "https://ddragon.leagueoflegends.com/**";
const FACE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1H0z" fill="#456"/></svg>`;

async function walk(page, origin, phone) {
  let state = "loading";
  const failures = [];
  const timings = [];
  const behindBar = new Set();
  let states = 0;
  let targets = 0;
  const fail = (message) => failures.push(`${state}: ${message}`);
  page.on("console", (message) => {
    if (message.type() === "error" && !message.location().url.startsWith("https://ddragon.")) fail(message.text());
  });
  page.on("pageerror", (error) => fail(error.message));
  page.on("requestfailed", (request) => {
    if (new URL(request.url()).origin === origin) fail(`${request.url()} ${request.failure().errorText}`);
  });
  page.on("response", (response) => {
    if (new URL(response.url()).origin === origin && response.status() >= 400) {
      fail(`${response.status()} ${response.url()}`);
    }
  });
  page.setDefaultTimeout(5000);
  const portraits = !phone;
  await page.route(PORTRAITS, (route) => (portraits ? route.fulfill({ contentType: "image/svg+xml", body: FACE }) : route.abort()));
  await page.addInitScript(watchMotion);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { async writeText(text) { window.copiedURL = text; } } });
  });

  const inspect = async (name) => {
    state = name;
    const result = await page.evaluate(measure, { minimum: phone ? 44 : 28, width: page.viewportSize().width });
    result.errors.forEach(fail);
    for (const control of result.behindBar) behindBar.add(control);
    targets += result.targets;
    states++;
  };
  const click = async (target) => {
    const locator = typeof target === "string" ? page.locator(target) : target;
    await page.evaluate(watchClick);
    if (phone) await locator.tap();
    else await locator.click();
    const ms = await page.evaluate(() => window.clickFeedback);
    if (ms == null) fail(`${locator} painted no change within 100ms`);
    else {
      timings.push(ms);
      if (ms > 100) fail(`${locator} painted a change after ${ms.toFixed(1)}ms`);
    }
  };
  const tiles = page.getByTestId("pool-grid").locator("button[data-champ]:visible");
  const sheetOpen = () => page.locator("dialog.pool-sheet").evaluate((el) => el.open);
  const pool = async () => {
    if (phone && !(await sheetOpen())) await click("[data-action=open-pool]");
    await tiles.first().waitFor();
  };
  const closePool = async () => {
    if (phone && (await sheetOpen())) await click("[data-action=close-pool]");
  };
  const board = () => page.getByTestId("board").evaluate((el) => {
    const names = (selector) => [...el.querySelectorAll(selector)].map((e) => e.textContent.trim());
    return { picks: names(".slot.set .nm"), bans: names(".ban.set .nm") };
  });
  const locked = [];
  const saved = () => page.evaluate(() => JSON.stringify(localStorage));
  const line = (letter) => page.getByTestId("cost").locator(`button[data-line="${letter}"]`);
  const gamePip = (number) => page.locator(`.pips [data-game="${number}"]`);
  const lock = page.getByTestId("lock-game");
  const reopen = page.locator("[data-action=reopen]");
  const pin = page.getByTestId("pin-line");
  const auto = page.getByTestId("auto-draft");
  const copy = async () => {
    await page.evaluate(() => { window.copiedURL = null; });
    await click(page.getByTestId("series-switcher"));
    await click("[data-series=copy]");
    const url = await page.evaluate(() => window.copiedURL);
    assert.ok(url && new URL(url).hash, "Copy did not produce a draft link");
    return url;
  };
  const download = async () => {
    await click(page.getByTestId("prep-line"));
    const dialog = page.getByTestId("dossier");
    await dialog.waitFor();
    await inspect("dossier");
    const [file] = await Promise.all([page.waitForEvent("download"), dialog.locator("[data-action=download]").click()]);
    assert.match(file.suggestedFilename(), /\.html$/);
    const html = await readFile(await file.path(), "utf8");
    const preview = await dialog.locator("article").textContent();
    const output = await page.evaluate((source) => new DOMParser().parseFromString(source, "text/html").querySelector("article")?.textContent, html);
    assert.equal(output, preview, "Downloaded dossier differs from preview");
    await click("dialog[open] [data-action=close]");
    return output;
  };
  const verifyDraft = async (game, steps) => {
    const current = await page.evaluate(() => window.__wargraph.state());
    assert.deepEqual([current.game, current.set, current.locks], [game, steps, locked.length]);
    const { picks, bans } = await board();
    assert.equal(picks.length + bans.length, steps, "Draft steps missing from the board");
    assert.equal(new Set([...locked, ...picks, ...bans]).size, locked.length + steps, "Illegal champion on the board");
    return { picks, bans };
  };
  const verifyPool = async ({ picks, bans }) => {
    const unavailable = await tiles.evaluateAll((nodes) => nodes.filter((e) => e.disabled).map((e) => e.dataset.champ));
    assert.deepEqual(new Set(unavailable), new Set([...locked, ...picks, ...bans]), "Incorrect unavailable champions");
  };

  const choose = async () => {
    const name = await tiles.evaluateAll((nodes) => nodes.filter((e) => !e.disabled)
      .map((e) => e.dataset.champ).sort((a, b) => b.length - a.length)[0]);
    const tile = page.getByTestId("pool-grid").locator(`button[data-champ="${name}"]`);
    await click(tile);
    if (phone && await tile.evaluate((el) => el.classList.contains("armed"))) await click(tile);
    if (phone) assert.ok(await sheetOpen(), "The pool closed after one step");
    await closePool();
    return name;
  };

  async function checkSharing(starter, pastBoards) {
    state = "shared starter";
    await click(line("B"));
    const sharedB = await copy();
    const boardB = await board();
    await click(line("A"));
    const boardA = await board();
    const local = await saved();
    await page.goto(sharedB);
    await page.locator("[data-action=adopt-shared]").waitFor();
    await inspect("shared preview");
    assert.deepEqual(await board(), boardB);
    assert.ok(await auto.isDisabled() && await lock.isDisabled());
    await page.keyboard.press("Control+z");
    assert.deepEqual(await board(), boardB);
    await click(line("A"));
    assert.notEqual(page.url(), sharedB);
    await page.reload();
    assert.deepEqual(await board(), boardA);
    assert.equal(await line("A").getAttribute("aria-checked"), "true");
    await click(gamePip(2));
    const reviewLink = await copy();
    await click(page.getByTestId("leave-shared"));
    assert.deepEqual(await board(), boardA);
    await page.goto(reviewLink);
    await page.locator("[data-action=adopt-shared]").waitFor();
    assert.deepEqual(await board(), pastBoards[1]);
    assert.equal(await reopen.count(), 0, "A shared review offered Reopen");
    await click(gamePip(1));
    await click(page.getByTestId("why-open"));
    const evidence = await page.getByTestId("why").innerText();
    const evidenceURL = page.url();
    await page.reload();
    assert.equal(await page.getByTestId("why").innerText(), evidence);
    assert.equal(page.url(), evidenceURL);
    assert.deepEqual(await board(), pastBoards[0]);
    await inspect("reloaded Game 1 evidence");
    await click("[data-action=close-why]");
    assert.equal(await saved(), local, "Preview overwrote recipient storage");
    await click("[data-action=adopt-shared]");
    assert.equal(new URL(page.url()).hash, "");
    assert.deepEqual(await board(), boardA);
    assert.ok(await auto.isEnabled() && await lock.isDisabled());
    await inspect("adopted pin");
    await click(line("draft"));
    assert.deepEqual(await board(), starter);
    return { boardA, boardB };
  }

  async function playStarter(starter, steps) {
    await pool();
    if (phone) await inspect("champion pool");
    await verifyPool(starter);
    for (const champion of [locked[0], starter.bans[0], starter.picks[0]]) {
      state = `reject ${champion}`;
      const tile = page.getByTestId("pool-grid").locator(`button[data-champ="${champion}"]`);
      await tile.click({ force: true });
      assert.deepEqual(await verifyDraft(3, steps), starter, `Accepted illegal pick ${champion}`);
    }
    state = "pick";
    const pick = await choose();
    assert.ok((await verifyDraft(3, steps + 1)).picks.includes(pick));
    await inspect("pick");

    await click(page.getByTestId("why-open"));
    await page.getByTestId("why").waitFor();
    await inspect("evidence");
    await click("[data-action=close-why]");
    await download();
    await click("[data-action=undo]");
    assert.deepEqual(await board(), starter);
    await click(line("A"));
    const slot = page.locator("[data-target=SUP]");
    const role = await slot.locator(".slot-role").textContent();
    await click(slot);
    const suggestion = page.getByTestId("likely").locator("button:not([data-role=SUP])").first();
    const champion = await suggestion.getAttribute("data-champ");
    await click(suggestion);
    if (phone) await click(suggestion);
    await closePool();
    const selected = page.getByTestId("board").locator(".slot.set").filter({ hasText: champion });
    assert.equal(await selected.locator(".slot-role").textContent(), role, "Suggestion replaced the explicit slot");
    await inspect("chosen role");
    await click(line("B"));
  }

  async function advanceToDecider({ boardA, boardB }) {
    let winner;
    for (const game of [3, 4]) {
      if (game === 4) {
        await click(pin);
        assert.equal(await page.locator("[data-swap]:not([hidden])").count(), 0);
      }
      await click(auto);
      const full = await verifyDraft(game, 20);
      const { picks } = full;
      assert.equal(picks.length, 10);
      await click(pin);
      assert.ok(await pin.isDisabled(), "The same draft can be pinned twice");
      assert.equal(await pin.textContent(), "Already pinned");
      await inspect(`full Game ${game}`);
      if (game === 3) {
        await click(lock);
        await click(line("C"));
        assert.equal(await page.locator("[data-winner]").count(), 0, "Winner prompt moved to another complete line");
        assert.ok(await lock.isEnabled());
      }
      await click(lock);
      await click(line("A"));
      assert.equal(await page.locator("[data-winner]").count(), 0, "Winner prompt survived changing lines");
      assert.ok(await lock.isDisabled());
      if (game === 4) {
        assert.equal(await reopen.count(), 0, "Empty pin offered Reopen");
        const keep = await saved();
        for (const shortcut of ["Meta+z", "Control+z"]) {
          await page.keyboard.press(shortcut);
          assert.equal(await saved(), keep, `${shortcut} overwrote the full live draft`);
        }
        await page.reload();
        await verifyDraft(4, 0);
        await inspect("reloaded empty pin");
        await click(line("B"));
        assert.deepEqual(await board(), full);
      }
      await click(line("draft"));
      assert.deepEqual(await board(), full);
      await click(lock);
      await inspect(`Game ${game} winner`);
      const next = page.locator(winner ? `[data-winner]:not([data-winner="${winner}"])` : "[data-winner]").first();
      winner = await next.getAttribute("data-winner");
      await click(next);
      if (game === 3) {
        await click(reopen);
        assert.deepEqual(await verifyDraft(3, 20), full);
        await click(lock);
        await click(`[data-winner="${winner}"]`);
        await page.reload();
        await click(gamePip(3));
        await inspect("latest locked review");
        await page.keyboard.press("Meta+z");
        assert.ok(await page.getByTestId("next-game").isVisible(), "Review shortcut reopened the draft");
        await click(reopen);
        assert.deepEqual(await verifyDraft(3, 20), full);
        for (const [letter, snapshot] of [["A", boardA], ["B", boardB], ["C", full]]) {
          await click(line(letter));
          assert.deepEqual(await board(), snapshot, `Lost pinned line ${letter} on reopen`);
        }
        await click(line("draft"));
        await inspect("reopened Game 3");
        await click(lock);
        await click(`[data-winner="${winner}"]`);
      }
      locked.push(...picks);
    }
  }

  async function checkDecider() {
    const deciding = await verifyDraft(5, 0);
    assert.equal(locked.length, 40);
    await inspect("Game 5");
    await pool();
    await verifyPool(deciding);
    if (phone) {
      await inspect("Game 5 pool");
      await click("[data-action=close-pool]");
    }
    await click(auto);
    const final = await verifyDraft(5, 20);
    await click(pin);
    await click(lock);
    const blueIsUs = await page.locator(".team.blue .you").isVisible();
    await click(page.locator("[data-winner].blue"));
    await inspect("clinched series");
    const score = page.getByTestId("board").locator(".score b");
    const tally = await score.allTextContents();
    assert.deepEqual(tally, ["3", "2"]);
    await click(gamePip(1));
    assert.deepEqual([await score.allTextContents(), await page.locator(".step-meta").textContent()], [["1", "0"], `Series complete · ${blueIsUs ? "3–2" : "2–3"}`]);
    await gamePip(5).click();
    assert.deepEqual(await score.allTextContents(), tally);
    const result = await download();
    assert.ok(result.includes(blueIsUs ? "3–2" : "2–3"), "Wrong final score in downloaded dossier");
    for (const name of final.picks) assert.ok(result.includes(name), `Missing ${name} in final dossier`);
    await page.reload();
    await click(reopen);
    await click(line("A"));
    assert.deepEqual(await verifyDraft(5, 20), final);
    await inspect("reopened clincher");
  }

  async function checkNewSeries() {
    const mine = await saved();
    for (const undo of [() => click(page.getByTestId("restore-series")), () => page.keyboard.press("Meta+z")]) {
      await click(page.getByTestId("series-switcher"));
      await click("[data-example=synthetic]");
      assert.notEqual(await saved(), mine, "Starter series did not load");
      await inspect("starter over a changed series");
      await undo();
      assert.equal(await saved(), mine, "Undo did not bring the replaced series back");
    }
    await click(page.getByTestId("series-switcher"));
    await click("[data-example=synthetic]");
    await click(gamePip(1));
    assert.deepEqual(await page.getByTestId("board").locator(".score b").allTextContents(), ["1", "0"], "A locked game shows the score before it");
    await click(gamePip(3));
    await walkSteady({ page, phone, click, names: ["Vantor", "Ferro", "Cairn"] });
    await click(page.getByTestId("series-switcher"));
    await click("[data-example=synthetic]");
    await pool();
    const before = await page.evaluate(() => window.__wargraph.state());
    await tiles.first().focus();
    const open = await tiles.evaluateAll((nodes) => nodes.filter((e) => !e.disabled).map((e) => e.dataset.champ));
    await page.getByTestId("pool-grid").locator(`button[data-champ="${open[0]}"]`).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator(":focus").getAttribute("data-champ"), open[1]);
    await page.keyboard.press("Enter");
    assert.equal((await page.evaluate(() => window.__wargraph.state())).set, before.set + 1);
    await closePool();
    await page.keyboard.press("Control+z");
    assert.equal((await page.evaluate(() => window.__wargraph.state())).set, before.set);
    if (phone) {
      while (await pin.isEnabled()) {
        await click(pin);
        await pool();
        await choose();
      }
      assert.ok(await pin.isDisabled(), "A seventh line can be pinned");
      assert.equal(await pin.textContent(), "Max 6 lines pinned");
      await click(page.getByTestId("why-open"));
      await inspect("six pins in Evidence");
      await click(page.getByTestId("why").locator('[data-line="F"]'));
      await click("[data-action=close-why]");
      assert.equal((await page.evaluate(() => window.__wargraph.state())).line, "F");
    }
    await click(page.getByTestId("series-switcher"));
    await click("[data-example=synthetic]");
  }

  try {
    await page.goto(origin);
    await page.getByTestId("board").waitFor();
    await walkShowcase({ page, phone, click, inspect });
    await inspect("starter");
    assert.match(await page.getByTestId("riot-notice").innerText(), /WARGRAPH is not endorsed by Riot Games/);
    assert.equal(await page.locator('a[href="/verified"]').count(), 0, "The desk links coaches to the judges' page");
    assert.ok(await page.locator(".ban .nm").first().isVisible(), "Bans carry no champion name");
    const pastBoards = [];
    for (const number of [1, 2]) {
      await click(gamePip(number));
      const past = await verifyDraft(number, 20);
      pastBoards.push(past);
      assert.equal(past.picks.length, 10);
      locked.push(...past.picks);
    }
    await click(page.getByTestId("next-game"));
    const steps = await page.getByTestId("board").locator(".slot.set, .ban.set").count();
    assert.ok(steps > 0 && steps < 20, "Expected a partial starter draft");
    const starter = await verifyDraft(3, steps);
    assert.ok(await lock.isDisabled(), "Lock accepts a partial draft");

    const pins = await checkSharing(starter, pastBoards);
    await playStarter(starter, steps);
    await advanceToDecider(pins);
    await checkDecider();
    await checkNewSeries();
    await walkCoach({ page, phone, portraits, click, inspect, download, copy, saved });
    await click(page.getByTestId("series-switcher"));
    await click("[data-example=showcase]");
    await walkOnePool({ page, phone, click, inspect, download });
    await page.evaluate(() => localStorage.clear());
    await page.goto("about:blank");
    await walkBrokenLink({ page, origin, inspect });

    state = "results";
    await page.goto(`${origin}/results`);
    await page.locator("h1").first().waitFor();
    await inspect(state);
    assert.equal(await page.locator("details[open]").count(), 0);
    await page.locator("details summary").first().click();
    await inspect("results, one section open");
    await page.locator('a[href="/#synthetic"]').click();
    await page.getByTestId("board").waitFor();
    assert.deepEqual(await page.getByTestId("board").locator(".team-name").allTextContents(), ["Halcyon Forge", "Cirrus Vanguard"]);
    assert.equal(await page.evaluate(() => localStorage.length), 0, "Opening the example saved it over the coach's series");
    if (phone) {
      await click("[data-action=adopt-shared]");
      await pool();
      await page.goBack();
      await page.locator("dialog.pool-sheet").waitFor({ state: "hidden" });
      await page.getByTestId("board").waitFor();
    }
  } catch (error) {
    fail(error.message);
  }
  return { states, targets, timings, failures, behindBar };
}

if (!process.argv.includes("--no-build")) execFileSync("npm", ["run", "build"], { cwd: web, stdio: "inherit" });
const { server, port } = await serve(path.join(web, "dist"));
server.prependListener("request", (request) => {
  if (request.url === "/results") request.url = "/results.html";
});
let browser;
let passed = 0;
try {
  browser = await chromium.launch();
  const tablet = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true, reducedMotion: "reduce" });
  await tablet.route(PORTRAITS, (route) => route.fulfill({ contentType: "image/svg+xml", body: FACE }));
  await tablet.goto(`http://127.0.0.1:${port}`);
  await checkTouchPick(tablet);
  await tablet.getByTestId("pin-line").tap();
  await tablet.getByTestId("undo").tap();
  await tablet.locator('.grid .tile[data-champ="Ezreal"]').click();
  assert.equal(await tablet.locator(".comfort-table .different").count(), 2);
  for (const [width, height] of sizes) {
    if (width <= 900) continue;
    await tablet.setViewportSize({ width, height });
    await checkLaneVisibility(tablet);
  }
  await tablet.close();
  console.log("PASS · landscape touch preview and desktop lane visibility");
  const results = await Promise.all(sizes.map(async ([width, height]) => {
    const phone = width === 390;
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: phone, hasTouch: phone, reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const result = await walk(page, `http://127.0.0.1:${port}`, phone);
    await context.close();
    return { name: `${width}×${height}`, ...result };
  }));
  for (const { name, states, targets, timings, failures, behindBar } of results) {
    if (!failures.length) passed++;
    console.log(`${name} ${failures.length ? "FAIL" : "PASS"} · ${states} states · ${targets} targets · ${timings.length} clicks, slowest ${Math.max(0, ...timings).toFixed(1)}ms`);
    if (behindBar.size) console.log(`  Scrolled past a docked bar to test: ${behindBar.size} controls`);
    for (const message of failures) console.error(`  ${message}`);
  }
} finally {
  await browser?.close();
  server.close();
}
console.log(`${passed}/${sizes.length} viewports passed`);
if (passed !== sizes.length) process.exitCode = 1;
