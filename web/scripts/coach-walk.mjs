import assert from "node:assert/strict";

const POOLS = {
  A: { TOP: "Aatrox, K'Sante, Gnar", JNG: "Lee Sin, Vi, Sejuani", MID: "Ahri, Azir, Orianna", BOT: "Jinx, Kai'Sa, Ezreal", SUP: "Rakan, Leona, Alistar" },
  B: { TOP: "Jax, Ornn, Camille", JNG: "Maokai, Nocturne", MID: "Yone, Aurora", BOT: "Ashe, Zeri", SUP: "Thresh, Braum" },
};
const EARLIER = [
  { A: "Gnar, Vi, Azir, Jinx, Leona", B: "Jax, Maokai, Yone, Ashe, Thresh" },
  { A: "Rumble, Viego, Orianna, Kai'Sa, Rell", B: "Ornn, Pantheon, Galio, Corki, Braum" },
];
const TEAMS = ["River City Academy", "Harbor Nine <Reserves> & Co"];
const BANS = ["Akali", "Draven", "Zed", "Fiora", "Yuumi", "Teemo"];
const REST = ["Aatrox", "Nocturne", "Yasuo", "Garen", "Ahri", "Zeri", "Sett", "Bard", "Lulu", "Zac", "Milio", "Ezreal", "Rakan", "Sion"];

export async function walkCoach({ page, phone, portraits, click, inspect, download, copy, saved }) {
  const probe = () => page.evaluate(() => window.__wargraph.state());
  const search = page.getByRole("searchbox", { name: "Search champions" });
  const sheetOpen = () => page.locator("dialog.pool-sheet").evaluate((el) => el.open);
  const top = (selector) => page.locator(selector).first().evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const openPool = async () => {
    if (phone && !(await sheetOpen())) await click("[data-action=open-pool]");
  };
  const closePool = async () => {
    if (phone && (await sheetOpen())) await click("[data-action=close-pool]");
  };
  const enter = async (name) => {
    await search.fill(name);
    await search.press("Enter");
    assert.equal(await search.inputValue(), "", `Search kept “${name}” after the pick`);
    assert.ok(await search.evaluate((el) => el === document.activeElement), "Search lost focus after the pick");
    if (phone && (await sheetOpen())) {
      const overlap = await page.getByTestId("pool-now").evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el.querySelector("h2"));
        const shown = Math.min(text.getBoundingClientRect().right, el.scrollWidth > el.clientWidth ? Infinity : el.getBoundingClientRect().right);
        return shown - el.nextElementSibling.getBoundingClientRect().left;
      });
      assert.ok(overlap <= 0, `The team name runs ${overlap}px under Undo`);
    }
  };
  const paste = async (cell, text) => {
    await click(`[data-cell="${cell}"]`);
    await page.locator(".setup-pick input").evaluate((el, list) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text", list);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    }, text);
    if (phone) await page.locator("[data-action=done-picking]").click();
  };

  async function setUp() {
    const mine = await saved();
    await click(page.getByTestId("start-own"));
    await inspect("empty setup");
    const start = page.getByTestId("start-series");
    const box = await start.boundingBox();
    assert.ok(box.y + box.height <= page.viewportSize().height - 4, "Start is cut off by the viewport");
    await page.locator("[name=nameA]").fill(` ${TEAMS[0]} `);
    await page.locator("[name=nameB]").fill(TEAMS[1]);
    await click(page.locator("label:has(input[name=count][value='2'])"));
    await start.click();
    assert.match(await page.getByRole("alert").textContent(), /Game 1: River City Academy needs 5 picks, has 0/);
    for (const [game, picks] of EARLIER.entries()) for (const seat of ["A", "B"]) await paste(`picks.${seat}.${game}`, picks[seat]);
    for (const seat of ["A", "B"]) for (const [role, names] of Object.entries(POOLS[seat])) await paste(`pool.${seat}.${role}`, names);
    await paste("pool.A.MID", "Ahri, Azir, Ahri");
    assert.match(await page.locator('[data-cell="pool.A.MID"]').getAttribute("aria-label"), /Mid pool: Ahri, Azir, Orianna$/, "Pasting a champion twice dropped it");
    await click('[data-cell="pool.A.TOP"]');
    await click('[data-add="Garen"]');
    assert.equal(await page.locator('[data-add="Garen"]').getAttribute("aria-pressed"), "true");
    await inspect("champion picker");
    await click('[data-add="Garen"]');
    if (phone) await page.locator("[data-action=done-picking]").click();
    await inspect("full setup");
    const cells = () => page.locator(".setup [data-cell]").evaluateAll((items) => items.map((el) => el.getAttribute("aria-label")));
    const filled = await cells();
    for (const close of [() => page.keyboard.press("Escape"), () => page.goBack()]) {
      await close();
      await page.locator("dialog.setup").waitFor({ state: "hidden" });
      await click(page.getByTestId("start-own"));
      assert.deepEqual(await cells(), filled);
      assert.equal(await page.locator("[name=nameA]").inputValue(), ` ${TEAMS[0]} `);
      assert.equal(await page.locator("[name=count]:checked").inputValue(), "2");
    }
    await start.click();
    const state = await probe();
    assert.deepEqual([state.own, state.game, state.locks, state.set], [true, 3, 20, 0]);
    assert.notEqual(await saved(), mine);
    assert.deepEqual(await page.getByTestId("board").locator(".team-name").allTextContents(), TEAMS);
    await inspect("own Game 3");
    const second = await page.context().newPage();
    try {
      await second.goto(page.url());
      assert.deepEqual(await second.getByTestId("board").locator(".team-name").allTextContents(), TEAMS);
      assert.equal(await second.evaluate(() => window.__wargraph.state().locks), 20);
    } finally {
      await second.close();
    }
  }

  async function checkSeats() {
    const swap = async (what) => {
      await click(page.getByTestId("series-switcher"));
      await click(`[data-swap=${what}]`);
    };
    const seats = () => page.getByTestId("board").locator(".team-name").allTextContents();
    const turn = () => page.getByTestId("hero-title").innerText();
    await swap("sides");
    assert.deepEqual(await seats(), [...TEAMS].reverse());
    const first = await turn();
    await swap("firstPick");
    assert.notEqual(await turn(), first, "First pick did not change");
    await page.reload();
    assert.deepEqual(await seats(), [...TEAMS].reverse());
    await swap("sides");
    assert.equal(await page.locator(".team.blue .you").count(), 1);
    if ((await turn()).startsWith("RED")) await swap("firstPick");
  }

  async function checkFaces() {
    await openPool();
    await search.fill("Ahri");
    const tile = page.getByTestId("pool-grid").locator('[data-champ="Ahri"] .portrait:visible');
    assert.equal(await tile.locator("text").textContent(), "Ah");
    if (portraits) await tile.locator("img").evaluate((el) => el.decode());
    else await page.waitForFunction(() => !document.querySelector('.grid button[data-champ="Ahri"] img'));
    await inspect(portraits ? "portrait" : "portrait fallback");
    await search.fill("");
  }

  async function checkKeyboard() {
    await openPool();
    const marked = () => page.locator(".tile.match").getAttribute("data-champ");
    if (!phone) {
      await page.locator("h1").click();
      await page.keyboard.press("/");
      assert.ok(await search.evaluate((el) => el === document.activeElement), "/ did not focus search");
      assert.equal(await search.inputValue(), "");
    }
    await search.press("Enter");
    assert.equal((await probe()).set, 0, "Enter on an empty search changed the draft");
    await search.fill("ka");
    const first = await marked();
    await search.press("ArrowDown");
    assert.notEqual(await marked(), first);
    await search.press("ArrowUp");
    assert.equal(await marked(), first);
    await search.fill("Vi");
    await search.press("Enter");
    assert.equal((await probe()).set, 0, "Enter picked a lookalike for a locked champion");
    assert.match(await page.locator(".pool-stat").textContent(), /Vi is locked, picked in Game 1/);
    await click('.roles [data-role="MID"]');
    assert.match(await page.locator(".pool-stat").textContent(), /Vi is locked, picked in Game 1/, "The Mid filter hid the exact match");
    await search.press("Enter");
    assert.equal((await probe()).set, 0, "Enter banned a lookalike under a role filter");
    await click('.roles [data-role="MID"]');
    await search.fill("zzz-no-match");
    assert.equal(await page.getByTestId("pool-grid").locator("button:visible").count(), 0);
    await inspect("empty search");
  }

  async function checkSupportSlot() {
    await closePool();
    await click('[data-target="SUP"]');
    await click(".roles [data-comfort]");
    const shown = await page.getByTestId("pool-grid").locator("button[data-champ]:visible").evaluateAll((els) => els.map((el) => el.dataset.champ));
    assert.deepEqual(shown, ["Alistar", "Leona", "Rakan"], "Support comfort is not the Support pool");
    await inspect("Support comfort");
    await enter("Alistar");
    await closePool();
    const slot = page.getByTestId("board").locator(".slot.set").filter({ hasText: "Alistar" });
    assert.doesNotMatch(await slot.innerText(), /Not in pool/);
    await page.locator("h1").click();
    await page.keyboard.press("Control+z");
    assert.equal((await probe()).set, 6);
  }

  async function draftGame() {
    const poolTop = await top(".pool .grid-scroll");
    const boardTop = await top(".lanes");
    if (!phone) {
      await enter(BANS[0]);
      await page.keyboard.press("Control+z");
      assert.equal((await probe()).set, 0, "Ctrl+Z after Enter did not undo the pick");
      await search.fill("ka");
      await page.keyboard.press("Control+z");
      assert.equal((await probe()).set, 0);
      await search.fill("");
    }
    for (const name of BANS) await enter(name);
    await checkSupportSlot();
    await openPool();
    for (const name of REST.slice(0, 4)) await enter(name);
    if (phone) {
      assert.ok(await sheetOpen(), "The pool closed between picks");
      assert.match(await page.getByTestId("pool-now").innerText(), /BLUE PICK 3[\s\S]*Today: 1\/2 comfort · G4: \d+ vs \d+ left so far/i);
      await inspect("pool after ten picks");
    }
    await closePool();
    const mark = page.getByTestId("board").locator(".slot.set").filter({ hasText: "Garen" });
    assert.match(await mark.innerText(), /Not in pool/);
    assert.match(await page.getByTestId("headline").textContent(), /^Today: 1\/2 comfort · Game 4: \d+ left so far$/);
    assert.equal(await page.getByTestId("comfort-table").locator("tbody tr").count(), 5);
    assert.doesNotMatch(await page.locator(".desk").innerText(), /%|dragon/i, "An invented number reached a coach's own series");
    await inspect("own mid-draft");
    if (phone) {
      const bar = page.getByTestId("bar-result");
      const { y, height } = await bar.boundingBox();
      assert.ok(y + height <= 844 && await bar.isVisible());
      assert.equal(await page.getByRole("button", { name: /^Undo/ }).filter({ visible: true }).count(), 1, "More than one Undo on the phone");
    }
    await openPool();
    for (const name of REST.slice(4)) await enter(name).catch(async (error) => {
      if ((await probe()).set !== 20) throw error;
    });
    assert.equal((await probe()).set, 20);
    if (phone) assert.equal(await sheetOpen(), false, "The pool stayed open on a finished draft");
    else assert.equal(await top(".pool .grid-scroll"), poolTop, "The pool jumped when the draft finished");
    assert.equal(await top(".lanes"), boardTop, "The board jumped during the draft");
    await click(page.getByTestId("lock-game"));
    const winners = await page.locator("[data-winner]").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
    if (phone) assert.equal(winners[0], winners[1], "Winner buttons differ in width");
    await inspect("own winner");
    await click(page.locator("[data-winner]").first());
    assert.equal((await probe()).game, 4);
    assert.equal(await top(".lanes"), boardTop, "The board jumped between games");
  }

  async function checkAfter() {
    await click('.pips [data-game="1"]');
    assert.deepEqual(await page.getByTestId("board").locator(".score b").allTextContents(), ["1", "0"]);
    await inspect("entered Game 1");
    const dossier = await download();
    for (const team of TEAMS) assert.ok(dossier.includes(team));
    assert.match(dossier, /WARGRAPH is not endorsed by Riot Games/);
    assert.doesNotMatch(dossier, /roster|invented|%/i);
    await page.goBack();
    await page.locator('.pips [data-game="4"][aria-current]').waitFor();
    assert.equal((await probe()).review, false);
    await click(page.getByTestId("why-open"));
    await inspect("own pools by game");
    await page.goBack();
    await page.locator("dialog.why").waitFor({ state: "hidden" });
    assert.equal((await probe()).shared, false);
    assert.equal((await probe()).game, 4);
    const local = await saved();
    const original = await copy();
    await page.goto(original);
    await page.getByTestId("leave-shared").waitFor();
    assert.deepEqual(await page.getByTestId("board").locator(".team-name").allTextContents(), TEAMS);
    assert.equal((await probe()).own, true);
    await click(page.getByTestId("leave-shared"));
    assert.equal(await saved(), local);
    await click(page.getByTestId("series-switcher"));
    await inspect("series menu");
    await click("[data-series=new]");
    await click("[data-action=close-setup]");
    await click(page.getByTestId("series-switcher"));
    await click("[data-series=edit]");
    await page.locator("[name=nameB]").fill("Harbor Ten");
    await click('[data-cell="pool.A.TOP"]');
    await click('[data-add="Gnar"]');
    if (phone) await click("[data-action=done-picking]");
    await page.getByTestId("start-series").click();
    assert.deepEqual(await page.getByTestId("board").locator(".team-name").allTextContents(), [TEAMS[0], "Harbor Ten"]);
    assert.equal((await probe()).locks, 30);
    await checkNewSeries(page, "Harbor Ten", false);
    const updated = await copy();
    const edited = await saved();
    await checkLinkHistory(page, original, updated);
    await checkLinkHistory(page, new URL("/#synthetic", updated).href, original);
    assert.equal(await saved(), edited);
    await click("[data-action=adopt-shared]");
    await checkNewSeries(page, TEAMS[1], true);
    await click(page.getByTestId("series-switcher"));
    await click("[data-example=synthetic]");
    assert.equal(await page.getByRole("button", { name: /^Undo/ }).filter({ visible: true }).count(), 1);
    await click(page.getByTestId("restore-series"));
    assert.equal((await probe()).own, true);
  }

  await setUp();
  await checkSeats();
  await checkFaces();
  await checkKeyboard();
  await draftGame();
  await checkAfter();
}

export async function checkNewSeries(page, opponent, hasGnar) {
  await page.getByTestId("series-switcher").click();
  await page.locator("[data-series=new]").click();
  const top = await page.locator('[data-cell="pool.A.TOP"]').getAttribute("aria-label");
  assert.deepEqual([await page.locator("[name=nameB]").inputValue(), top.includes("Gnar")], [opponent, hasGnar]);
  await page.locator("[data-action=close-setup]").click();
}

export async function checkLinkHistory(page, first, second) {
  const snapshot = () => page.evaluate(() => ({
    url: location.href,
    teams: [...document.querySelectorAll(".board .team-name")].map((el) => el.textContent),
    shared: window.__wargraph.state().shared,
  }));
  await page.goto(first);
  const a = await snapshot();
  await page.goto(second);
  const b = await snapshot();
  assert.ok(a.shared && b.shared);
  assert.notDeepEqual(a.teams, b.teams);
  await page.goBack();
  assert.deepEqual(await snapshot(), a);
  await page.goForward();
  assert.deepEqual(await snapshot(), b);
}

export async function checkTouchPick(page) {
  const state = () => page.evaluate(() => window.__wargraph.state());
  const tile = page.locator('.grid .tile[data-champ="Taliyah"]');
  const before = await state();
  await tile.tap();
  assert.equal((await state()).set, before.set, "First touch committed a pick");
  assert.match(await page.locator(".lines .on").innerText(), /Mid 3 → 2/);
  await tile.tap();
  assert.equal((await state()).set, before.set + 1);
  assert.deepEqual((await state()).nextComfort, [14, 8]);
}

export async function checkLaneVisibility(page) {
  const clipped = await page.evaluate(async () => {
    await document.fonts.ready;
    const table = document.querySelector(".table-scroll");
    const bounds = table.getBoundingClientRect();
    const bottom = Math.min(bounds.bottom, document.querySelector(".actions").getBoundingClientRect().top, innerHeight);
    const rows = [...table.querySelectorAll(".comfort-table tbody tr")];
    if (rows.length !== 5 || table.scrollTop) return ["Expected all five lanes without scrolling"];
    const key = table.querySelector(".diff-key");
    if (!key) return ["Missing comparison key"];
    return [...rows, key].filter((row) => {
      const box = row.getBoundingClientRect();
      return !row.checkVisibility() || !box.height || box.top < bounds.top || box.bottom > bottom;
    }).map((row) => row.dataset.role ?? "comparison key");
  });
  assert.deepEqual(clipped, [], "Comparison extends behind the action bar");
}

async function walkComparison({ page, phone, click, inspect }) {
  const state = () => page.evaluate(() => window.__wargraph.state());
  const search = page.locator(".pool input");
  const pick = page.locator('.grid .tile[data-champ="Taliyah"]');
  const preview = phone ? page.getByTestId("pool-now") : page.locator(".lines .on");
  const pin = page.getByTestId("pin-line");
  const close = async () => {
    if (!phone) return;
    await page.goBack();
    await page.locator("dialog.pool-sheet").waitFor({ state: "hidden" });
  };
  await click(pin);
  const before = await state();
  if (phone) await click("[data-action=open-pool]");
  else {
    await pick.hover();
    assert.match(await preview.innerText(), /Mid 3 → 2/);
    await page.mouse.move(0, 0);
    await pick.focus();
    assert.match(await preview.innerText(), /Mid 3 → 2/);
  }
  await search.fill("tali");
  assert.match(await preview.innerText(), /Mid 3 → 2/);
  if (phone) await click(pick);
  assert.deepEqual(await state(), before, "Preview committed the pick");
  await inspect("pick preview");
  await click(pick);
  await close();
  assert.deepEqual((await state()).nextComfort, [14, 8]);
  assert.equal(await page.locator(".lines .delta").count(), 0);
  assert.match(await page.locator(".lines").innerText(), /1 step behind/);
  await click(pin);
  await click(page.getByTestId("undo"));
  if (phone) await click("[data-action=open-pool]");
  await search.fill("Ezreal");
  await search.press("Enter");
  await close();
  const mid = page.locator('.comfort-table [data-role="MID"] [data-seat="us"]');
  assert.equal(await mid.locator(".num").textContent(), "3");
  await click(page.locator('.lines [data-line="B"]'));
  assert.equal(await mid.locator(".num").textContent(), "2");
  assert.equal(await page.locator(".comfort-table .different").count(), 2);
  assert.equal(await page.locator(".lines .delta").count(), 2);
  await inspect("same step comparison");
  assert.equal(await page.locator(".board [data-move]").count(), 0, "A pinned line offers a role move");
  await click(page.locator('.lines [data-line="draft"]'));
  await click(page.locator('.board [data-move="11"]'));
  await inspect("move a pick");
  await click(page.locator('.move-pick [data-to="JNG"]'));
  assert.equal(await page.locator('.board [data-move="11"] .lane-long').textContent(), "Jungle");
  assert.equal(await page.locator('.board [data-move="8"] .lane-long').textContent(), "Bot");
  assert.equal((await state()).set, 12);
  await click(page.getByTestId("series-switcher"));
  await click("[data-example=showcase]");
}

export async function walkShowcase({ page, phone, click, inspect }) {
  await inspect("showcase");
  const board = page.getByTestId("board");
  assert.deepEqual(await board.locator(".team-name").allTextContents(), ["Cloud9", "Northern Lights Esports"]);
  assert.deepEqual(await board.locator(".score b").allTextContents(), ["1", "1"]);
  assert.equal(await page.getByTestId("headline").textContent(), "Today: 1/2 comfort · Game 4: 15 left so far");
  assert.equal(await page.getByTestId("comfort-table").locator("tbody tr").count(), 5);
  assert.equal(await board.locator(".slot.set .portrait").count(), 5);
  assert.match(await page.locator(".source").textContent(), /made up, not Cloud9’s/);
  assert.doesNotMatch(await page.locator(".desk").innerText(), /%|dragon/i, "The showcase shows an invented number");
  await walkComparison({ page, phone, click, inspect });
  await click(page.getByTestId("start-own"));
  assert.deepEqual([await page.locator("[name=nameA]").inputValue(), await page.locator('[data-cell="pool.A.MID"]').getAttribute("aria-label")], ["", "Your team Mid pool: empty"], "Setup started from the example's teams");
  await click("[data-action=close-setup]");
  await click(page.getByTestId("series-switcher"));
  await click("[data-example=synthetic]");
  assert.deepEqual(await board.locator(".team-name").allTextContents(), ["Halcyon Forge", "Cirrus Vanguard"]);
  await click(page.getByTestId("series-switcher"));
  await click("[data-example=showcase]");
  assert.equal(await page.evaluate(() => localStorage.length), 0, "The showcase is saved as if it were the visitor's");
  await click(page.getByTestId("series-switcher"));
  await inspect("series menu on the showcase");
  await page.keyboard.press("Escape");
  for (let set = 11; set > 0; set--) await click(page.getByTestId("undo"));
  await walkSteady({ page, phone, click, names: ["Ahri", "Aurora", "Lee Sin", "Renekton", "Sylas", "Neeko", "Nocturne", "K'Sante", "Jarvan IV", "Syndra", "Lucian", "Ezreal", ...["Akali", "Draven", "Zed", "Fiora"], "Taliyah", "Camille", "Poppy", "Rakan"] });
  if (phone) await page.evaluate(() => scrollTo(0, 0));
  await click(page.getByTestId("series-switcher"));
  await click("[data-example=synthetic]");
  if (phone) await page.evaluate(() => scrollTo(0, 0));
}

const settled = (page) => page.evaluate(async () => {
  await Promise.all(document.getAnimations().map((animation) => animation.finished));
  const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
  const pool = document.querySelector(".pool .grid-scroll");
  return { lanes: top(".lanes") + scrollY, pool: pool.checkVisibility() ? top(".pool .grid-scroll") : null };
});

export async function walkSteady({ page, phone, click, names }) {
  if (phone) await click("[data-action=open-pool]");
  const search = page.getByRole("searchbox", { name: "Search champions" });
  const before = await settled(page);
  for (const name of names) {
    const { set } = await page.evaluate(() => window.__wargraph.state());
    await search.fill(name);
    await search.press("Enter");
    const now = await page.evaluate(() => window.__wargraph.state());
    assert.equal(now.set, set + 1, `${name} was not taken`);
    const after = await settled(page);
    if (phone && now.set === 20) after.pool = before.pool;
    assert.deepEqual(after, before, `The desk jumped after ${name}`);
  }
  if (phone && (await page.locator("dialog.pool-sheet").evaluate((el) => el.open))) await click("[data-action=close-pool]");
}

export async function walkOnePool({ page, phone, click, inspect, download }) {
  await click(page.getByTestId("start-own"));
  await page.locator("[name=nameA]").fill("Cloud9");
  await page.locator("[name=nameB]").fill("Northern Lights Esports Academy");
  await click('[data-cell="pool.A.MID"]');
  for (const name of ["Ahri", "Azir", "Ahri"]) {
    await page.locator(".setup-pick input").fill(name);
    await page.locator(".setup-pick input").press("Enter");
  }
  if (phone) await page.locator("[data-action=done-picking]").click();
  await click(page.getByTestId("start-series"));
  const line = async () => page.getByTestId("bar-result").textContent();
  assert.equal(await line(), "G2: 2 left so far");
  await click(page.getByTestId("why-open"));
  const evidence = await page.getByTestId("why").innerText();
  assert.match(evidence, /not entered/);
  assert.doesNotMatch(evidence, /none left/, "An empty pool reads as spent");
  await inspect("pools by game with one pool");
  await click("[data-action=close-why]");
  assert.doesNotMatch(await download(), /none left/);
  await walkSteady({ page, phone, click, names: [...BANS, ...REST] });
  await inspect("long opponent name, full draft");
  if (phone) await page.evaluate(() => scrollTo(0, 0));
}

export async function walkBrokenLink({ page, origin, inspect }) {
  await page.goto(`${origin}/#series=1.cirrus.halcyon&draft=red.red&check=0`);
  const banner = page.getByTestId("broken-link");
  await banner.waitFor();
  assert.equal(await banner.textContent(), "This link is broken. Here’s an example series.");
  const { y } = await banner.boundingBox();
  assert.ok(y < (await page.getByTestId("board").boundingBox()).y, "The broken-link message is not at the top");
  await inspect("broken link on a first visit");
}
