import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { chromium } from "playwright";
import { layout, sheetLayout, warned, warning } from "./measure.mjs";
import { serve } from "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");
const dist = path.join(web, "dist");
const proof = path.join(web, "proof");
const reportDir = process.env.WARGRAPH_REPORT_DIR ? path.resolve(process.env.WARGRAPH_REPORT_DIR) : proof;
const TRIALS = Number(process.env.WARGRAPH_TRIALS ?? 5);
const TAKE_MS = 10_000;
const BARS = { ttv: 1000, p95Frame: 20, feedback: 100, preview: 500, export: 500, target: 44, phoneFont: 11 };
const SIZES = [
  { name: "desktop", width: 1440, height: 900, mobile: false },
  { name: "phone", width: 390, height: 844, mobile: true },
];

const INIT = () => {
  const need = () => {
    const q = (s) => [...document.querySelectorAll(s)];
    const inView = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5 && cs.visibility !== "hidden" && Number(cs.opacity) > 0;
    };
    const one = (s) => q(s).length === 1 && inView(q(s)[0]);
    const ready = (s) => one(s) && !q(s)[0].disabled;
    const stage = document.querySelector(".stage");
    return (
      one("[data-testid=hero-title]") &&
      one("[data-testid=source-badge]") &&
      q(".scenarios .scn").length === 2 &&
      q(".scenarios .scn").every(inView) &&
      one("[data-testid=rail]") &&
      q(".rail .stop").length === 3 &&
      q(".rail .stop").every(inView) &&
      q(".rail .stop-refusal").length === 1 &&
      q(".rail .stop-refusal").every(inView) &&
      one("[data-testid=cost]") &&
      q(".cost tbody tr").length === 3 &&
      q(".cost tbody td").every(inView) &&
      ready("[data-testid=lock-line]") &&
      ready("[data-testid=prep-line]") &&
      ready("[data-testid=why-open]") &&
      q("dialog[open]").length === 0 &&
      q(".vault .lock, .draft .pick, .pools td, .macro .schem").every((el) => !el.checkVisibility()) &&
      stage.scrollHeight <= stage.clientHeight + 1 &&
      document.scrollingElement.scrollHeight <= innerHeight + 1 &&
      document.scrollingElement.scrollWidth <= innerWidth + 1
    );
  };
  window.__ttv = null;
  window.__frames = [];
  window.__sampling = false;
  let last = null;
  const tick = (t) => {
    if (window.__ttv === null && document.body && need()) window.__ttv = performance.now();
    if (window.__sampling && last !== null) window.__frames.push(t - last);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const p95 = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(0.95 * (s.length - 1)))] : null;
};
const round = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);

const SESSION_KEY = "wargraph.session.v1";
const LINK_REFUSED = "That link does not match this series · showing your own draft.";
const RESET_REFUSED = "Couldn't clear tab storage. A saved draft may return on reload.";
const TEAMS = ["Cirrus Vanguard", "Halcyon Forge"];
const ROLE_ROWS = [["Top", "TOP"], ["Jungle", "JNG"], ["Mid", "MID"], ["Bot", "BOT"], ["Support", "SUP"]];
const stop = (b) => `.rail .stop[data-branch=${b}]`;
const scn = (id) => `.scenarios .scn[data-scenario=${id}]`;

const unlessTimeout = (error) => {
  if (error.name !== "TimeoutError") throw error;
};

async function waitPaints(page, n, timeout = 5000) {
  await page.waitForFunction((n) => window.__wargraph.feedback.length >= n, n, { timeout });
}

function driver(page, mobile) {
  const act = (sel) => (mobile ? page.tap(sel) : page.click(sel));
  const painted = () => page.evaluate(() => window.__wargraph.feedback.length);
  const step = async (sel) => {
    const n = await painted();
    await act(sel);
    await waitPaints(page, n + 1, 1500).catch(unlessTimeout);
    return snapshot(page);
  };
  const lock = async () => {
    await act("[data-testid=lock-line]");
    return snapshot(page);
  };
  const dossier = async () => {
    const n = await page.evaluate(() => window.__wargraph.preview.length);
    await act("[data-testid=prep-line]");
    await page.waitForFunction((n) => window.__wargraph.preview.length > n && document.querySelector("dialog.dossier").open, n);
    const text = await page.evaluate(() => document.querySelector(".dossier-body").innerText);
    return { text, close: () => page.evaluate(() => document.querySelector("dialog.dossier").close()) };
  };
  const reload = async () => {
    await page.reload({ waitUntil: "commit" });
    await page.waitForFunction(() => document.documentElement.dataset.ready === "true");
    return snapshot(page);
  };
  const stored = () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? "null"), SESSION_KEY);
  return { act, step, lock, dossier, reload, stored };
}

async function lockBinding(page, d) {
  const read = (st) => ({ scenario: st.scenario, branch: st.branch, locked: st.locked });
  const seen = [];
  for (const move of [stop("b"), "lock", stop("a"), scn("g4"), scn("g3"), scn("g4"), stop("b"), "lock", stop("a"), scn("g3"), scn("g4"), stop("a")]) seen.push(read(move === "lock" ? await d.lock() : await d.step(move)));
  const want = [
    ["g3", "b", false], ["g3", "b", true], ["g3", "a", false], ["g4", "a", false], ["g3", "b", true],
    ["g4", "a", false], ["g4", "b", false], ["g4", "b", true], ["g4", "a", false], ["g3", "b", true], ["g4", "b", true], ["g4", "a", false],
  ];
  return { seen, pass: want.every(([scenario, branch, locked], i) => seen[i].scenario === scenario && seen[i].branch === branch && seen[i].locked === locked) };
}

async function relock(page, d) {
  const fromB = await d.step(stop("b"));
  await d.step(scn("g3"));
  await d.step(stop("a"));
  const lockedA = await d.lock();
  const kept = await d.stored();
  const shortcut = await page.evaluate(() => document.querySelector("[data-testid=notice] [data-go]")?.checkVisibility() ?? false);
  const viaNotice = await d.step(shortcut ? "[data-testid=notice] [data-go]" : scn("g4"));
  const fromA = await snapshot(page);
  const pass =
    fromB.scenario === "g4" && fromB.locked && fromB.carry === "Continuing from locked Game 3 · Scaling front line" && ["Ironvale", "Kite"].every((n) => fromB.vaultG3.includes(n)) &&
    lockedA.locked && lockedA.lockedBranch === "a" && lockedA.notice === "Game 4 choices cleared · they were built on Scaling front line." &&
    JSON.stringify(kept?.locked) === JSON.stringify({ g3: "a" }) && kept?.selected.g4 === "a" &&
    viaNotice.scenario === "g4" && fromA.branch === "a" && !fromA.locked && fromA.lockedBranch === null &&
    fromA.carry === "Continuing from locked Game 3 · Early tempo jungle" && ["Harrow", "Strafe"].every((n) => fromA.vaultG3.includes(n)) && !fromA.vaultG3.includes("Ironvale") &&
    fromA.locks === 30 && fromB.locks === 30 && fromA.pools !== fromB.pools;
  return { pass, seen: [fromB.vaultG3.join(","), fromA.vaultG3.join(","), lockedA.notice] };
}

async function persistence(page, d, shot) {
  await d.step(stop("b"));
  const live = await d.lock();
  const liveDoc = await d.dossier();
  await liveDoc.close();
  const reloaded = await d.reload();
  const reloadedDoc = await d.dossier();
  if (shot) await page.screenshot({ path: shot });
  await reloadedDoc.close();
  const g3 = await d.step(scn("g3"));
  const same = (x, y) => ["scenario", "branch", "locked", "lockedBranch", "carry", "locks", "pools", "macro", "coachLine", "alternative"].every((k) => x[k] === y[k]) && JSON.stringify(x.cost) === JSON.stringify(y.cost);
  const reloadPass =
    live.scenario === "g4" && live.branch === "b" && live.locked && same(live, reloaded) && reloaded.saved && reloaded.carry === "Continuing from locked Game 3 · Early tempo jungle" &&
    reloadedDoc.text === liveDoc.text && /Continuing from locked Game 3 · Early tempo jungle/.test(reloadedDoc.text) && /YOUR SELECTED LINE · LOCKED/i.test(reloadedDoc.text) && /FEARLESS VAULT · 30 PICKS/i.test(reloadedDoc.text) &&
    g3.branch === "a" && g3.locked;

  await d.step(stop("b"));
  const relocked = await d.lock();
  const g4 = await d.step(scn("g4"));
  const relockDoc = await d.dossier();
  await relockDoc.close();
  const again = await d.reload();
  const againDoc = await d.dossier();
  await againDoc.close();
  const relockPass =
    relocked.notice === "Game 4 choices cleared · they were built on Early tempo jungle." &&
    g4.branch === "a" && !g4.locked && g4.lockedBranch === null && g4.carry === "Continuing from locked Game 3 · Scaling front line" && same(g4, again) &&
    againDoc.text === relockDoc.text && relockDoc.text !== liveDoc.text && /Continuing from locked Game 3 · Scaling front line/.test(relockDoc.text) && /YOUR SELECTED LINE · PREVIEW, NOT LOCKED/i.test(relockDoc.text);

  await page.evaluate((key) => sessionStorage.setItem(key, JSON.stringify({ v: 1, scenario: "g4", selected: { g3: "c", g4: "b" }, locked: { g3: "c", g4: "b" } })), SESSION_KEY);
  const forged = await d.reload();
  const forgedPass = forged.scenario === "g4" && forged.branch === "a" && !forged.locked && forged.lockedBranch === null && forged.carry === "Default Game 4 preview · lock a Game 3 line to carry it forward";

  await d.step(scn("g3"));
  await d.step(stop("b"));
  await d.lock();
  const reset = await d.step("[data-testid=reset-session]");
  const cleared = await d.stored();
  const fresh = await d.reload();
  const pristine = (st) => st.scenario === "g3" && st.branch === "a" && !st.locked && st.lockedBranch === null && !st.saved;
  const resetPass = pristine(reset) && reset.notice === "Series reset · no line is locked." && cleared === null && pristine(fresh) && fresh.notice === null;
  return { reloadPass, relockPass, forgedPass, resetPass, fresh };
}

async function whySheet(page, d, mobile, shot) {
  await d.act("[data-testid=why-open]");
  await page.waitForFunction(() => document.querySelector("dialog.why").open && document.querySelector("dialog.why").getAnimations().length === 0);
  const opened = await snapshot(page);
  const lay = await sheetLayout(page);
  if (shot) await page.screenshot({ path: shot });
  await d.act(".why-nav a[data-section=macro]");
  const macro = await snapshot(page);
  const macroLay = await sheetLayout(page);
  const onB = await d.step(".why-switch [data-branch=b]");
  await d.act(".why-nav a[data-section=pools]");
  const pools = await snapshot(page);
  const poolsLay = await sheetLayout(page);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("dialog.why").open && window.location.hash === "", null, { timeout: 2000 }).catch(unlessTimeout);
  const closed = await snapshot(page);
  const back = await d.step(stop("a"));
  const pass =
    opened.whyOpen && opened.whySection === "draft" && opened.hash === "#why=draft&game=g3&line=a" && lay.contents && lay.fits && lay.sectionInView &&
    macro.whySection === "macro" && macro.hash === "#why=macro&game=g3&line=a" && macroLay.sectionInView && macroLay.macroHeader && macroLay.labels.count >= 7 && macroLay.labels.lanes && !macroLay.labels.overlap && macroLay.labels.minPx >= BARS.phoneFont &&
    onB.branch === "b" && onB.whyOpen && onB.hash === "#why=macro&game=g3&line=b" &&
    pools.whySection === "pools" && pools.hash === "#why=pools&game=g3&line=b" && poolsLay.sectionInView && poolsLay.fits &&
    !closed.whyOpen && closed.hash === "" && closed.branch === "b" && back.branch === "a";
  return { pass, lay, macroLay, poolsLay };
}

async function deepLink(context, base) {
  const page = await context.newPage();
  await page.goto(`${base}#why=pools&game=g4&line=b`, { waitUntil: "commit" });
  await page.waitForFunction(() => document.documentElement.dataset.ready === "true" && document.querySelector("dialog.why").open);
  const st = await snapshot(page);
  const lay = await sheetLayout(page);
  await page.goto(`${base}#why=vault&game=g4&line=b`);
  await page.waitForFunction(() => window.__wargraph.state().whySection === "vault");
  const moved = await snapshot(page);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("dialog.why").open && window.location.hash === "", null, { timeout: 2000 }).catch(unlessTimeout);
  const closed = await snapshot(page);
  await page.close();
  const retired = await openTab(context, `${base}#why=strategists&game=g3&line=b`);
  await settledSheet(retired);
  const old = await snapshot(retired);
  await retired.close();
  const retiredSection = old.whyOpen && old.whySection === "draft" && old.scenario === "g3" && old.branch === "b" && !old.shared && old.notice === null && old.hash === "#why=draft&game=g3&line=b";
  return retiredSection && st.whyOpen && st.whySection === "pools" && st.scenario === "g4" && st.branch === "b" && st.locks === 30 && lay.sectionInView && moved.whyOpen && moved.scenario === "g4" && closed.hash === "" && !closed.whyOpen && closed.scenario === "g4" && closed.branch === "b";
}

async function reachByTab(page, selectors) {
  await page.focus(".brand");
  const reached = new Set();
  for (let i = 0; i < 8 && reached.size < selectors.length; i++) {
    await page.keyboard.press("Tab");
    const hit = await page.evaluate((sels) => sels.find((sel) => document.activeElement?.matches(sel)) ?? null, selectors);
    if (hit) reached.add(hit);
  }
  return reached.size === selectors.length;
}

async function snapshot(page) {
  return page.evaluate(() => window.__wargraph.state());
}

async function openTab(context, url, { init = null, errors = null } = {}) {
  const page = await context.newPage();
  if (errors) page.on("pageerror", (e) => errors.push(e.message));
  if (init) await page.addInitScript(init);
  await page.goto(url, { waitUntil: "commit" });
  await page.waitForFunction(() => document.documentElement.dataset.ready === "true", null, { timeout: 4000 }).catch(unlessTimeout);
  return page;
}

const settledSheet = (page) => page.waitForFunction(() => document.querySelector("dialog.why").open && document.querySelector("dialog.why").getAnimations().length === 0, null, { timeout: 3000 }).catch(unlessTimeout);

async function goHash(page, hash, done) {
  await page.evaluate((h) => {
    window.location.hash = h;
  }, hash);
  await page.waitForFunction(done, null, { timeout: 3000 }).catch(unlessTimeout);
  return snapshot(page);
}

const squash = (text) => text.replace(/\s+/g, "").toLowerCase();

async function pdfText(page) {
  const data = new Uint8Array(await page.pdf({ format: "A4" }));
  const task = getDocument({ data, useSystemFonts: true, verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map((item) => item.str).join(""));
  const count = doc.numPages;
  await task.destroy();
  const text = squash(pages.join(""));
  return { pages: count, text, has: (phrase) => text.includes(squash(phrase)) };
}

const evidence = (st) => JSON.stringify([st.scenario, st.branch, st.locks, st.coachLine, st.response, st.pools, st.macro, st.cost, st.vaultG3]);

async function evidenceLinks(context, base, mobile) {
  const tabA = await openTab(context, base);
  const moved = await goHash(tabA, "#why=pools&game=g4&line=b", () => window.__wargraph.state().whySection === "pools" && window.__wargraph.state().scenario === "g4");
  const again = await goHash(tabA, "#why=draft&game=g3&line=c", () => window.__wargraph.state().whySection === "draft" && window.__wargraph.state().scenario === "g3");
  await tabA.close();
  const sameTab = moved.whyOpen && moved.whySection === "pools" && moved.scenario === "g4" && moved.branch === "b" && moved.locks === 30 && moved.hash === "#why=pools&game=g4&line=b" && again.scenario === "g3" && again.branch === "c" && again.whySection === "draft";

  const sender = await openTab(context, base);
  const send = driver(sender, mobile);
  await send.step(stop("b"));
  await send.lock();
  await send.step(scn("g4"));
  await send.step(stop("b"));
  await send.act("[data-testid=why-open]");
  await settledSheet(sender);
  await send.act(".why-nav a[data-section=pools]");
  const sent = await snapshot(sender);
  const copied = await sender.evaluate(() => ({ href: document.querySelector(".why-nav a[data-section=pools]").href, address: window.location.href, others: [...document.querySelectorAll(".why-nav a")].map((a) => a.href.split("#")[1]) }));
  await sender.close();

  const clean = await openTab(context, copied.href);
  await settledSheet(clean);
  const got = await snapshot(clean);
  const cleanStored = await clean.evaluate((key) => JSON.parse(window.sessionStorage.getItem(key) ?? "null"), SESSION_KEY);
  await clean.close();
  const shared =
    copied.href === copied.address && /[#&]basis=b(&|$)/.test(copied.href) && copied.others.every((h) => /game=g4/.test(h) && /line=b/.test(h) && /basis=b/.test(h)) &&
    got.whyOpen && got.whySection === "pools" && evidence(got) === evidence(sent) && sent.locks === 30 && ["Ironvale", "Kite"].every((n) => got.vaultG3.includes(n)) &&
    Object.keys(cleanStored?.locked ?? {}).length === 0;

  const owner = await openTab(context, base);
  const own = driver(owner, mobile);
  await own.lock();
  const preview = await goHash(owner, new URL(copied.href).hash, () => window.__wargraph.state().whySection === "pools" && window.__wargraph.state().scenario === "g4");
  const ownerStored = await own.stored();
  await owner.keyboard.press("Escape");
  await owner.waitForFunction(() => !document.querySelector("dialog.why").open, null, { timeout: 2000 }).catch(unlessTimeout);
  const inPreview = await snapshot(owner);
  const leave = owner.locator("[data-testid=leave-shared]");
  if (await leave.isVisible()) await own.step("[data-testid=leave-shared]");
  const home = await snapshot(owner);
  const homeG4 = await own.step(scn("g4"));
  await owner.close();
  const keepsLocks =
    evidence(preview) === evidence(sent) && JSON.stringify(ownerStored?.locked) === JSON.stringify({ g3: "a" }) && inPreview.shared === true && inPreview.lockDisabled && /shared link/i.test(inPreview.carry ?? "") &&
    home.shared === false && home.scenario === "g3" && home.lockedBranch === "a" && homeG4.carry === "Continuing from locked Game 3 · Early tempo jungle" && !homeG4.lockDisabled;

  const judge = await openTab(context, base);
  const j = driver(judge, mobile);
  await j.step(stop("b"));
  await j.lock();
  await j.step(stop("c"));
  await j.act("[data-testid=why-open]");
  await settledSheet(judge);
  await j.act(".why-nav a[data-section=macro]");
  const sentC = await snapshot(judge);
  const linkC = await judge.evaluate(() => document.querySelector(".why-nav a[data-section=macro]").href);
  await judge.close();
  const reader = await openTab(context, linkC);
  await settledSheet(reader);
  const gotC = await snapshot(reader);
  const readerStored = await reader.evaluate((key) => JSON.parse(window.sessionStorage.getItem(key) ?? "null"), SESSION_KEY);
  const refusedLink = await goHash(reader, "#why=pools&game=g4&line=z", () => window.__wargraph.state().notice !== null);
  await reader.close();
  const sameComparison =
    /[#&]lock=b(&|$)/.test(linkC) && sentC.branch === "c" && sentC.alternative === "b" && gotC.alternative === "b" && gotC.shared === true && gotC.lockedBranch === "b" &&
    JSON.stringify(gotC.cost) === JSON.stringify(sentC.cost) && evidence(gotC) === evidence(sentC) && Object.keys(readerStored?.locked ?? {}).length === 0;
  const refusedLeavesPreview = refusedLink.notice === "That link does not match this series · showing your own draft." && refusedLink.shared === false && refusedLink.lockedBranch === null && refusedLink.scenario === "g3" && refusedLink.carry === null;
  return { sameTab, shared, keepsLocks, sameComparison, refusedLeavesPreview };
}

async function refusedLinks(context, base, mobile) {
  const shared = "#why=pools&game=g4&line=b&basis=b&lock=a";
  const inPreview = () => window.__wargraph.state().shared && window.__wargraph.state().whySection === "pools";
  const refusal = () => window.__wargraph.state().notice !== null;
  const owner = await openTab(context, base);
  const d = driver(owner, mobile);
  await d.lock();
  await d.step(scn("g4"));
  await d.step(stop("b"));
  const preview = await goHash(owner, shared, inPreview);
  const heading = () => owner.evaluate(() => document.querySelector(".why-line").textContent);
  const previewHeading = await heading();
  const refused = await goHash(owner, "#why=pools&game=g4&line=b&basis=b&lock=c", refusal);
  const seen = await warning(owner);
  const sameHeading =
    preview.whyOpen && preview.hash === shared && preview.vaultG3.includes("Ironvale") && !preview.vaultG3.includes("Harrow") &&
    refused.scenario === "g4" && refused.branch === "b" && refused.vaultG3.includes("Harrow") && !refused.vaultG3.includes("Ironvale") && (await heading()) === previewHeading;
  const landed = (st, w) => st.notice === LINK_REFUSED && !st.shared && !st.whyOpen && st.hash === "" && warned(w);
  const onChange = sameHeading && landed(refused, seen) && refused.carry === "Continuing from locked Game 3 · Early tempo jungle" && JSON.stringify(await d.stored().then((x) => x?.locked)) === JSON.stringify({ g3: "a" });

  const missing = [];
  for (const hash of ["#why=pools&lock=c", "#why=macro&line=c&basis=z"]) {
    await goHash(owner, shared, inPreview);
    missing.push(landed(await goHash(owner, hash, refusal), await warning(owner)));
  }
  await goHash(owner, shared, inPreview);
  const section = await goHash(owner, "#why=macro", () => window.__wargraph.state().whySection === "macro");
  const line = await goHash(owner, "#why=macro&line=c", () => window.__wargraph.state().branch === "c");
  await owner.close();
  const plainMoves = section.shared && section.whyOpen && section.branch === "b" && section.notice === null && line.shared && line.whyOpen && line.branch === "c" && line.hash === "#why=macro&game=g4&line=c&basis=b&lock=a";

  const cold = await openTab(context, `${base}#why=pools&game=g4&line=b&basis=b&lock=c`);
  const onLoad = landed(await snapshot(cold), await warning(cold));
  await cold.close();
  return { warns: onChange && onLoad, withoutGame: missing.every(Boolean) && plainMoves };
}

async function downloaded(context, file) {
  const page = await context.newPage();
  await page.goto(pathToFileURL(file).href);
  const seen = await page.evaluate(() => {
    const text = (el) => el.innerText.replace(/\s+/g, " ").trim();
    const [head, ...rows] = [...document.querySelectorAll(".pools-t tr")].map((tr) => [...tr.cells].map(text));
    return { width: innerWidth, scale: visualViewport.scale, scrollWidth: document.scrollingElement.scrollWidth, tableFont: parseFloat(getComputedStyle(document.querySelector("td")).fontSize), head, rows };
  });
  await page.close();
  return seen;
}

async function printing(context, base, mobile) {
  const page = await openTab(context, base);
  const d = driver(page, mobile);
  await d.step(stop("b"));
  await d.lock();
  const cRefusals = (await snapshot(page)).cardRefusals.c;
  const open = await d.dossier();
  const openPdf = await pdfText(page);
  await d.act("dialog.dossier [data-action=close]");
  await d.step("[data-testid=reset-session]");
  const resetState = await snapshot(page);
  const closedPdf = await pdfText(page);
  const leftover = await page.evaluate(() => document.querySelector(".dossier-body").childElementCount);
  const fresh = await d.dossier();
  const freshPdf = await pdfText(page);
  await fresh.close();
  await page.close();
  const openDossier =
    openPdf.pages >= 1 && openPdf.has("Your selected line · locked") && openPdf.has("Branch B · Scaling front line: Ironvale · Kite · Halo · Fenwick") && openPdf.has("What Branch B costs · against Branch A") &&
    openPdf.has("13 left · loses Sigil, Kite, Halo") && cRefusals.length > 0 && cRefusals.every((r) => openPdf.has(`Branch C · Off-meta flex: ${r}`)) && /your selected line · locked/i.test(open.text);
  const afterReset =
    !resetState.locked && resetState.lockedBranch === null && !closedPdf.has("Your selected line · locked") && !closedPdf.has("Locked Game 3 line") &&
    closedPdf.has("Your selected line · preview, not locked") && closedPdf.has("Branch A · Early tempo jungle: Harrow · Strafe · Tidebell · Cairn") && closedPdf.text === freshPdf.text && leftover === 0;
  return { openDossier, afterReset };
}

const visibleStatus = (page) => page.evaluate(() => document.querySelector(".stage").innerText.replace(/\s+/g, " "));

async function failingStorage(context, base, mobile) {
  const errors = [];
  const page = await openTab(context, base, { errors });
  const d = driver(page, mobile);
  await d.step(stop("b"));
  const full = await page.evaluate((key) => {
    const used = window.sessionStorage.getItem(key).length;
    window.sessionStorage.setItem("x", "z".repeat(5 * 1024 * 1024 - 1 - key.length - used));
    try {
      window.sessionStorage.setItem("y", "1");
      return "has room";
    } catch (error) {
      return error.name;
    }
  }, SESSION_KEY);
  const locked = await d.lock();
  const status = await visibleStatus(page);
  const stored = await d.stored();
  const dossier = await d.dossier();
  await dossier.close();
  const g4 = await d.step(scn("g4"));
  await d.step(scn("g3"));
  const reset = await d.step("[data-testid=reset-session]");
  const quota =
    full === "QuotaExceededError" && locked.locked && locked.lockedBranch === "b" && /your selected line · locked/i.test(dossier.text) && Object.keys(stored?.locked ?? {}).length === 0 &&
    /not saved/i.test(status) && !/draft saved in this tab/i.test(status) && g4.carry === "Continuing from locked Game 3 · Scaling front line" && reset.scenario === "g3" && reset.branch === "a" && !reset.locked && reset.lockedBranch === null && errors.length === 0;

  await page.evaluate(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem("x", "z".repeat(5 * 1024 * 1024 - 1));
  });
  await page.reload({ waitUntil: "commit" });
  await page.waitForFunction(() => document.documentElement.dataset.ready === "true", null, { timeout: 4000 }).catch(unlessTimeout);
  const cold = await d.step(stop("b"));
  const coldLocked = await d.lock();
  const coldG4 = await d.step(scn("g4"));
  const coldStatus = await visibleStatus(page);
  await page.close();
  const quotaAtStart = cold.branch === "b" && coldLocked.locked && coldLocked.lockedBranch === "b" && coldG4.scenario === "g4" && coldG4.locks === 30 && /not saved/i.test(coldStatus) && !/draft saved in this tab/i.test(coldStatus) && errors.length === 0;

  const blockedErrors = [];
  const blockedPage = await openTab(context, base, {
    errors: blockedErrors,
    init: () => Object.defineProperty(window, "sessionStorage", { configurable: true, get: () => { throw new DOMException("The operation is insecure.", "SecurityError"); } }),
  });
  const b = driver(blockedPage, mobile);
  await b.step(stop("b"));
  const bLocked = await b.lock();
  const bStatus = await visibleStatus(blockedPage);
  const bG4 = await b.step(scn("g4"));
  await b.step(scn("g3"));
  const bReset = await b.step("[data-testid=reset-session]");
  const bWarning = await warning(blockedPage);
  const bLay = await layout(blockedPage);
  await b.step(stop("b"));
  await b.lock();
  const bReloaded = await b.reload();
  await blockedPage.close();
  const blocked =
    bLocked.locked && bLocked.lockedBranch === "b" && /not saved/i.test(bStatus) && !/draft saved in this tab/i.test(bStatus) && bG4.carry === "Continuing from locked Game 3 · Scaling front line" &&
    !bReset.locked && bReset.lockedBranch === null && bReset.branch === "a" && bReset.notice === RESET_REFUSED && warned(bWarning) && bLay.clipped.length === 0 && bLay.covered === 0 && bLay.stageScroll <= 1 && !bReloaded.locked && bReloaded.lockedBranch === null && blockedErrors.length === 0;

  const deniedErrors = [];
  const denied = await openTab(context, base, {
    errors: deniedErrors,
    init: () => {
      for (const method of ["setItem", "removeItem"]) {
        const real = Storage.prototype[method];
        Storage.prototype[method] = function (...args) {
          window.__storageWrites = (window.__storageWrites ?? 0) + 1;
          if (window.__denyStorage) throw new DOMException("The operation is insecure.", "SecurityError");
          return real.apply(this, args);
        };
      }
    },
  });
  const n = driver(denied, mobile);
  await n.step(stop("b"));
  await n.lock();
  await denied.evaluate(() => {
    window.__denyStorage = true;
  });
  const nReset = await n.step("[data-testid=reset-session]");
  const nStatus = await visibleStatus(denied);
  const nWarning = await warning(denied);
  const nLay = await layout(denied);
  const nReloaded = await n.reload();
  const reloadWrites = await denied.evaluate(() => window.__storageWrites ?? 0);
  await denied.close();
  const resetRefused =
    nReset.branch === "a" && !nReset.locked && nReset.lockedBranch === null && nReset.saved && nReset.notice === RESET_REFUSED && warned(nWarning) && !/series reset/i.test(nStatus) &&
    /not saved · tab storage is blocked/i.test(nStatus) && nLay.clipped.length === 0 && nLay.covered === 0 && nLay.stageScroll <= 1 &&
    nReloaded.branch === "b" && nReloaded.locked && nReloaded.lockedBranch === "b" && nReloaded.unsaved === null && deniedErrors.length === 0;
  return { quota, quotaAtStart, blocked, resetRefused, reloadWritesNothing: reloadWrites === 0 };
}

async function drawerPolish(context, base, mobile) {
  const page = await openTab(context, base);
  const d = driver(page, mobile);
  await d.act("[data-testid=why-open]");
  await settledSheet(page);
  const focused = () => page.evaluate(() => (document.activeElement?.closest(".why-switch") ? document.activeElement.dataset.branch : document.activeElement?.tagName ?? null));
  const press = async (key) => {
    const n = await page.evaluate(() => window.__wargraph.feedback.length);
    await page.keyboard.press(key);
    await waitPaints(page, n + 1, 1500).catch(unlessTimeout);
    return [(await snapshot(page)).branch, await focused()];
  };
  await page.focus(".why-switch [data-branch=b]");
  const enter = await press("Enter");
  const arrow = await press("ArrowLeft");
  await page.focus(".why-switch [data-branch=c]");
  const space = await press("Space");
  const switchFocus = enter.join() === "b,b" && arrow.join() === "a,a" && space.join() === "c,c";

  const tabInView = () => page.evaluate(() => {
    const nav = document.querySelector(".why-nav").getBoundingClientRect();
    const tab = document.querySelector(".why-nav a[aria-current]").getBoundingClientRect();
    return tab.left >= nav.left - 0.5 && tab.right <= nav.right + 0.5;
  });
  const scrollTo = async (top, section) => {
    await page.evaluate((y) => {
      const body = document.querySelector(".why-body");
      body.scrollTop = y === "end" ? body.scrollHeight : y;
    }, top);
    await page.waitForFunction((want) => window.__wargraph.state().whySection === want, section, { timeout: 2000 }).catch(unlessTimeout);
    const st = await snapshot(page);
    return [st.whySection, new URLSearchParams(st.hash.slice(1)).get("why"), await page.evaluate(() => document.querySelector(".why-nav a[aria-current]").dataset.section), await tabInView()].join();
  };
  await d.act(".why-nav a[data-section=draft]");
  const bottom = await scrollTo("end", "pools");
  const top = await scrollTo(0, "draft");
  await page.close();
  const linked = await openTab(context, `${base}#why=pools&game=g4&line=b`);
  await settledSheet(linked);
  const landed = (await snapshot(linked)).whySection === "pools" && (await linked.evaluate(() => {
    const nav = document.querySelector(".why-nav").getBoundingClientRect();
    const tab = document.querySelector(".why-nav a[aria-current]").getBoundingClientRect();
    return tab.left >= nav.left - 0.5 && tab.right <= nav.right + 0.5;
  }));
  await linked.close();
  const activeTab = landed && bottom === "pools,pools,pools,true" && top === "draft,draft,draft,true";

  const doc = await openTab(context, base);
  const dd = driver(doc, mobile);
  const widths = [];
  for (const moves of [[stop("b")], [scn("g4")]]) {
    for (const move of moves) await dd.step(move);
    const opened = await dd.dossier();
    widths.push(await doc.evaluate(() => [".dossier-body", ".dossier-doc"].map((sel) => {
      const el = document.querySelector(sel);
      return el.scrollWidth - el.clientWidth;
    })));
    await opened.close();
  }
  await doc.close();
  const dossierFits = widths.flat().every((extra) => extra <= 0);
  return { switchFocus, activeTab, dossierFits, widths };
}

async function trial(browser, base, size, index, shotsDir, downloadsDir, video) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: 2,
    isMobile: size.mobile,
    hasTouch: size.mobile,
    acceptDownloads: true,
    ...(video ? { recordVideo: { dir: video, size: { width: size.width, height: size.height } } } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  const external = [];
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`page: ${e.message}`));
  page.on("request", (r) => {
    const u = r.url();
    if (!(u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:"))) external.push(u);
  });
  await context.addInitScript(INIT);
  await page.goto(base, { waitUntil: "commit" });
  await page.waitForFunction(() => window.__ttv !== null, null, { timeout: 5000 });
  const ttv = await page.evaluate(() => window.__ttv);
  await page.waitForFunction(() => document.documentElement.dataset.ready === "true");
  const d = driver(page, size.mobile);
  const initial = await snapshot(page);
  const lay0 = await layout(page);

  const start = Date.now();
  await page.evaluate(() => {
    window.__frames = [];
    window.__sampling = true;
  });
  const at = async (ms) => {
    const until = start + ms;
    if (until > Date.now()) await page.waitForFunction((t) => Date.now() >= t, until, { polling: 16, timeout: ms + 5000 });
  };
  const shots = [];
  const shoot = async (ms) => {
    await at(ms);
    const file = path.join(shotsDir, `${size.name}-t${index}-${ms / 1000}s.png`);
    await page.screenshot({ path: file });
    shots.push({ t: ms / 1000, file });
  };

  await shoot(0);
  await at(1800);
  const snapB = await d.step(stop("b"));
  const layB = await layout(page);

  await shoot(3000);
  await at(3600);
  if (size.mobile) await page.tap(stop("a"));
  else {
    await page.focus(stop("b"));
    await page.keyboard.press("ArrowLeft");
  }
  await waitPaints(page, 2);
  const snapA = await snapshot(page);

  await at(4800);
  if (size.mobile) await page.tap(stop("c"));
  else await page.keyboard.press("ArrowLeft");
  await waitPaints(page, 3);
  const snapC = await snapshot(page);
  const layC = await layout(page);

  await shoot(6000);
  await at(7200);
  await d.step(stop("a"));
  await d.act("[data-testid=prep-line]");
  await page.waitForFunction(() => window.__wargraph.preview.length >= 1 && document.querySelector("dialog.dossier").open);
  const dossierTargets = await page.evaluate(() => Math.min(...[...document.querySelectorAll(".dossier-bar button")].map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))));
  const t0 = Date.now();
  const [download] = await Promise.all([page.waitForEvent("download"), d.act("dialog.dossier [data-action=download]")]);
  const exportWall = Date.now() - t0;
  const saved = path.join(downloadsDir, `${size.name}-t${index}.html`);
  await download.saveAs(saved);
  const doc = fs.readFileSync(saved, "utf8");
  await shoot(9000);
  await at(TAKE_MS);
  const frames = await page.evaluate(() => {
    window.__sampling = false;
    return window.__frames;
  });
  const metrics = await page.evaluate(() => ({ feedback: window.__wargraph.feedback, preview: window.__wargraph.preview, export: window.__wargraph.export }));
  const finalState = await snapshot(page);
  await page.evaluate(() => document.querySelector("dialog.dossier").close());

  const proofShot = (name) => (index === 1 ? path.join(shotsDir, `${size.name}-${name}.png`) : null);
  const sheet = await whySheet(page, d, size.mobile, proofShot("why"));
  const g4A = await d.step(scn("g4"));
  const layG4 = await layout(page);
  const g4Shot = path.join(shotsDir, `${size.name}-t${index}-g4.png`);
  await page.screenshot({ path: g4Shot });
  shots.push({ t: 11, file: g4Shot, label: "Game 4 scenario" });
  const g4B = await d.step(stop("b"));
  const g4C = await d.step(stop("c"));
  const layG4C = await layout(page);
  await d.step(stop("a"));
  const g4Dossier = await d.dossier();
  const g4Doc = g4Dossier.text;
  await g4Dossier.close();
  const backG3 = await d.step(scn("g3"));
  const g4Feedback = await page.evaluate(() => window.__wargraph.feedback);
  const lockFlow = await lockBinding(page, d);
  const layLocked = await layout(page);
  const carry = await relock(page, d);
  const layCleared = await layout(page);
  const persist = await persistence(page, d, proofShot("dossier-after-reload"));
  const deep = await deepLink(context, base);
  const links = await evidenceLinks(context, base, size.mobile);
  const refusedLink = await refusedLinks(context, base, size.mobile);
  const file = await downloaded(context, saved);
  const print = await printing(context, base, size.mobile);
  const storage = await failingStorage(context, base, size.mobile);
  const drawer = await drawerPolish(context, base, size.mobile);
  const keyboardReach = await reachByTab(page, ['.toplinks a[href="/results"]', '.toplinks a[href="/verified"]']);
  const videoPath = video ? await page.video()?.path() : null;
  await context.close();

  const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  const plain = decode(doc);
  const pools = Object.fromEntries(finalState.pools.split(";").map((cell) => {
    const [key, v] = cell.split(":");
    return [key, v];
  }));
  const cRefusals = snapC.cardRefusals.c;
  const teamColumns = TEAMS.every((team, t) => {
    const col = file.head.indexOf(`Game 4 · ${team}`);
    return col > 0 && ROLE_ROWS.every(([label, role], i) => file.rows[i]?.[0] === label && file.rows[i][col] === ((pools[`g4${role}`] ?? "").split("|")[t].split(",").filter(Boolean).join(", ") || "none left"));
  });
  const dossier = {
    chosenLine: plain.includes(finalState.coachLine) && plain.includes("Your selected line · preview, not locked") && plain.includes("Branch A · Early tempo jungle"),
    simulatedCohort: !/historical/i.test(plain),
    alternatives: ["Scaling front line", "Off-meta flex"].every((s) => plain.includes(s)) && !/Early-Tempo|Scaling Teamfight|Pool-Starvation|Referee|nodes searched/.test(plain),
    pools: plain.includes("Comfort picks left by role") && file.rows.length === ROLE_ROWS.length && teamColumns,
    deviceWidth: file.width === size.width && file.scale === 1 && file.scrollWidth <= size.width && file.tableFont >= BARS.phoneFont,
    macro: plain.includes("First Dragon by 14:00") && Boolean(finalState.macro) && (finalState.macro.match(/\d+–\d+%/g) ?? []).every((b) => plain.includes(b)),
    source: plain.includes("Evidence source: <strong>Simulated series</strong>"),
    cost: plain.includes("What Branch A costs · against Branch B") && plain.includes("16 left · spends Cairn, Harrow, Strafe, Tidebell") && plain.includes("13 left · loses Sigil, Kite, Halo"),
    refusedLine: cRefusals.length > 0 && cRefusals.every((r) => plain.includes(`Branch C · Off-meta flex: ${r}`)),
    noGame5Pool: plain.includes("Game 5 is not projected from Game 3") && !/Game 5 will be played|Game 5, if it happens/.test(plain),
    banReturns: plain.includes("is legal again in Game 4"),
    noCausal: !/series equity|causes|guarantee/i.test(plain),
  };
  const snaps = [initial, snapB, snapA, snapC, finalState];
  const g4Snaps = [g4A, g4B, g4C];
  const lays = [lay0, layB, layC, layG4, layG4C, layLocked, layCleared];
  const changed = (x, y) => x.response.join() !== y.response.join() && x.pools !== y.pools && x.macro !== null && y.macro !== null && x.macro !== y.macro;
  const cell = (st, row, col) => st.cost[row]?.[col] ?? "";
  const nextComfort = (st, team) => new Set(st.pools.split(";").filter((c) => c.startsWith("g4")).flatMap((c) => c.split(":")[1].split("|")[team].split(",")).filter(Boolean)).size;
  const checks = {
    ttv: ttv <= BARS.ttv,
    p95Frame: p95(frames) <= BARS.p95Frame,
    feedback: metrics.feedback.length === 4 && Math.max(...metrics.feedback) <= BARS.feedback,
    scenarioSwitch: g4Feedback.length > metrics.feedback.length && Math.max(...g4Feedback.slice(metrics.feedback.length)) <= BARS.feedback,
    preview: metrics.preview.length === 1 && metrics.preview[0] <= BARS.preview,
    export: exportWall <= BARS.export,
    legalSwitchB: initial.branch === "a" && snapB.branch === "b" && snapB.supported && changed(initial, snapB),
    legalSwitchBackA: snapA.branch === "a" && snapA.supported && changed(snapB, snapA) && snapA.pools === initial.pools && snapA.macro === initial.macro,
    offSupport: snapC.branch === "c" && !snapC.supported && snapC.macro === null && snapC.stamp && snapC.lockDisabled,
    decisionFirst: lays.every((l) => l.decision && l.evidenceHidden) && [initial, snapB, snapC, g4A].every((s) => !s.whyOpen && s.hash === ""),
    costOfB:
      snapB.alternative === "a" && initial.alternative === "b" &&
      snapB.response.slice(0, 3).every((n) => cell(snapB, "reply", 0).includes(n)) && initial.response.slice(0, 3).every((n) => cell(snapB, "reply", 1).includes(n)) &&
      cell(snapB, "us", 0) === "16spends Ironvale, Fenwick, Kite, Halo" && cell(snapB, "us", 1) === "16spends Cairn, Harrow, Strafe, Tidebell" &&
      cell(snapB, "them", 0) === "13loses Sigil, Kite, Halo" && cell(snapB, "them", 1) === "16" &&
      nextComfort(snapB, 0) === 16 && nextComfort(snapB, 1) === 13 && nextComfort(initial, 0) === 16 && nextComfort(initial, 1) === 16 &&
      snapB.cardDragon.b === "20–25%" && snapB.cardDragon.a === "55–60%" && snapB.cardDragon.c === null &&
      snapB.macro.includes(snapB.cardDragon.b) && initial.macro.includes(snapB.cardDragon.a) &&
      snapB.cost.reply.length === 2,
    oneTelling: [initial, snapB, snapC, g4A].every((s) => Object.keys(s.cost).join() === "reply,us,them" && JSON.stringify(s.cardDragon) === JSON.stringify(s.scenario === "g3" ? initial.cardDragon : g4A.cardDragon)),
    refusalBeforeEvidence:
      [initial, snapB, snapC, g4A, g4C].every((s) => !s.whyOpen && s.cardRefusals.c.length >= 1 && s.cardRefusals.a.length === 0 && s.cardRefusals.b.length === 0) &&
      JSON.stringify(cRefusals) === JSON.stringify(snapC.refusals) && snapC.cardDragon.c === null && g4C.cardDragon.c === null &&
      JSON.stringify(g4C.cardRefusals.c) === JSON.stringify(g4C.refusals.slice(0, g4C.cardRefusals.c.length)),
    lockNamesTheLine: [initial, snapB, snapC, g4A, g4B, g4C].every((s) => s.lockLabel === `Lock line ${s.branch.toUpperCase()}` && s.lockDisabled === !s.supported),
    game5OnlyFromGame4:
      snaps.every((s) => s.laterNote === "Game 5 is not projected from Game 3: it depends on the Game 4 draft, which continues from the line locked here." && /g4TOP:/.test(s.pools) && !/g5/.test(s.pools)) &&
      g4Snaps.every((s) => s.laterNote === null && /g5TOP:/.test(s.pools)),
    banDoesNotCarry: [...snaps, ...g4Snaps].every((s) => s.banChip && s.banReturnsNext),
    goldOnlyWhenSupported: [...snaps, ...g4Snaps].every((s) => (s.supported ? /^[+−±]/.test(s.gold ?? "") : s.gold === null)),
    secondScenario:
      initial.scenario === "g3" && initial.locks === 20 && g4A.scenario === "g4" && g4A.locks === 30 && g4A.supported && g4B.supported && changed(g4A, g4B) && !g4C.supported && g4C.stamp && g4C.lockDisabled && g4C.macro === null &&
      g4Snaps.every((s) => s.sourceBadge === "Simulated series" && !s.g5Guaranteed) &&
      /Game 4, series 2–1/.test(g4Doc) && /Game 5 happens only if/.test(g4Doc) && !/Game 5 will be played/.test(g4Doc) && /What Branch A costs · against Branch B/i.test(g4Doc) && /Game 5, if it happens · /.test(g4Doc) &&
      backG3.scenario === "g3" && backG3.pools === initial.pools && backG3.macro === initial.macro && backG3.response.join() === initial.response.join(),
    lockBinding: lockFlow.pass,
    relockClearsGame4: carry.pass && g4A.carry === "Default Game 4 preview · lock a Game 3 line to carry it forward",
    reloadKeepsLock: persist.reloadPass,
    relockDossier: persist.relockPass,
    forgedLockRefused: persist.forgedPass,
    reset: persist.resetPass,
    whySheet: sheet.pass,
    deepLink: deep,
    sameTabLink: links.sameTab,
    sharedLinkCarriesBasis: links.shared,
    sharedLinkKeepsLocks: links.keepsLocks,
    sharedLinkSameComparison: links.sameComparison,
    refusedLinkLeavesPreview: links.refusedLeavesPreview,
    refusedLinkWarnsUncovered: refusedLink.warns,
    linkWithoutGameRefused: refusedLink.withoutGame,
    printOpenDossier: print.openDossier,
    printAfterReset: print.afterReset,
    storageFull: storage.quota,
    storageFullAtStart: storage.quotaAtStart,
    storageBlocked: storage.blocked,
    resetRefusedWarns: storage.resetRefused,
    reloadWritesNothing: storage.reloadWritesNothing,
    switchKeepsFocus: drawer.switchFocus,
    activeSectionTab: drawer.activeTab,
    dossierFits: drawer.dossierFits,
    lockWhy: snapC.lockWhy !== null && snapC.lockWhy.includes(snapC.refusals[0]) && snapA.lockWhy === null,
    evidenceLinks: keyboardReach && [lay0, layG4].every((l) => l.evidenceLinks),
    noGuaranteedGame5: [...snaps, ...g4Snaps].every((s) => !s.g5Guaranteed),
    dossier: Object.values(dossier).every(Boolean),
    sourceBadge: snaps.every((s) => s.sourceBadge === "Simulated series"),
    noClipping: lays.every((l) => l.clipped.length === 0 && l.covered === 0),
    noScroll: lays.every((l) => l.stageScroll <= 1 && l.pageScroll <= 1),
    noOverflowX: lays.every((l) => l.overflowX <= 0),
    targets: !size.mobile || ([lay0, layC, layG4, layLocked].every((l) => Object.values(l.targets).every((v) => v >= BARS.target)) && dossierTargets >= BARS.target && [sheet.lay, sheet.poolsLay].every((l) => Object.values(l.targets).every((v) => v >= BARS.target))),
    phoneFont: !size.mobile || (lays.every((l) => l.minFont.size >= BARS.phoneFont) && [sheet.lay, sheet.macroLay, sheet.poolsLay].every((l) => l.minFont.size >= BARS.phoneFont)),
    noErrors: errors.length === 0,
    noExternal: external.length === 0,
  };
  return {
    size: size.name,
    trial: index,
    ttv: round(ttv),
    p95Frame: round(p95(frames)),
    maxFrame: round(Math.max(...frames)),
    frames: frames.length,
    feedback: metrics.feedback.map(round),
    preview: round(metrics.preview[0]),
    exportInPage: round(metrics.export[0]),
    exportWall,
    targets: Object.fromEntries(Object.entries({ ...lay0.targets, ...Object.fromEntries(Object.entries(sheet.lay.targets).map(([k, v]) => [`sheet-${k}`, v])) }).map(([k, v]) => [k, round(v)])),
    dossierTargets: round(dossierTargets),
    minFont: [...lays.map((l) => l.minFont), sheet.lay.minFont, sheet.macroLay.minFont, sheet.poolsLay.minFont].map((m) => ({ size: round(m.size), text: m.text })),
    labels: { ...sheet.macroLay.labels, minPx: round(sheet.macroLay.labels.minPx) },
    scroll: lays.map((l) => ({ stage: round(l.stageScroll), page: round(l.pageScroll), x: round(l.overflowX), covered: l.covered })),
    scenarioFeedback: g4Feedback.slice(metrics.feedback.length).map(round),
    g4: g4Snaps.map((s) => ({ branch: s.branch, supported: s.supported, locks: s.locks, gold: s.gold, macro: s.macro })),
    clipped: lays.map((l) => l.clipped),
    cost: { alternative: snapB.alternative, rows: snapB.cost },
    cardRefusals: cRefusals,
    snaps: snaps.map((s) => ({ branch: s.branch, supported: s.supported, response: s.response.slice(0, 3), macro: s.macro, stamp: s.stamp, lockDisabled: s.lockDisabled, lockLabel: s.lockLabel, cardDragon: s.cardDragon })),
    dossier,
    lockFlow: lockFlow.seen.map((x) => `${x.scenario}${x.branch}${x.locked ? "L" : ""}`).join(" "),
    carry: carry.seen,
    errors,
    external,
    checks,
    pass: Object.values(checks).every(Boolean),
    shots,
    video: videoPath,
  };
}

async function contactSheet(browser, size, shots, out) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const tiles = shots
    .map((s) => `<figure><img src="data:image/png;base64,${fs.readFileSync(s.file).toString("base64")}"><figcaption>${s.label ?? `${s.t.toFixed(0)} s`}</figcaption></figure>`)
    .join("");
  const cols = size.mobile ? 5 : 3;
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:#05070a;color:#a7b1bd;font:600 14px ui-monospace,Menlo,monospace;padding:20px}
    h1{font:700 15px ui-monospace,Menlo,monospace;letter-spacing:.14em;color:#e9edf2;margin:0 0 14px;text-transform:uppercase}
    .g{display:grid;grid-template-columns:repeat(${cols},1fr);gap:14px}
    figure{margin:0}img{width:100%;display:block;border:1px solid #1a2029}figcaption{margin-top:6px;color:#39e4ff}
  </style><h1>WARGRAPH hero take · ${size.name} ${size.width}×${size.height} · headless Chromium</h1><div class="g">${tiles}</div>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};

async function main() {
  if (!process.argv.includes("--no-build")) execFileSync("npx", ["vite", "build"], { cwd: web, stdio: "ignore" });
  const shotsDir = path.join(proof, "shots");
  const downloadsDir = path.join(proof, "downloads");
  const videoDir = path.join(proof, "video");
  for (const d of [shotsDir, downloadsDir, videoDir, reportDir]) fs.mkdirSync(d, { recursive: true });
  const { server, port } = await serve(dist);
  const base = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const size of SIZES) {
      for (let i = 1; i <= TRIALS; i++) {
        const r = await trial(browser, base, size, i, shotsDir, downloadsDir, null);
        results.push(r);
        console.log(`${size.name} trial ${i}: ${r.pass ? "PASS" : "FAIL"} ttv=${r.ttv} p95=${r.p95Frame} feedback=${r.feedback.join("/")} preview=${r.preview} export=${r.exportWall}${r.pass ? "" : " failed=" + Object.entries(r.checks).filter(([, v]) => !v).map(([k]) => k).join(",") + " lockFlow=" + r.lockFlow + " carry=" + r.carry.join(" / ") + " clipped=" + JSON.stringify(r.clipped) + " scroll=" + JSON.stringify(r.scroll) + " min=" + JSON.stringify(r.minFont) + " targets=" + JSON.stringify(r.targets) + " errors=" + JSON.stringify(r.errors)}`);
      }
      const first = results.find((r) => r.size === size.name && r.trial === 1);
      for (const s of first.shots) fs.copyFileSync(s.file, path.join(reportDir, s.label ? `${size.name}-g4.png` : `${size.name}-${s.t}s.png`));
      for (const name of ["why", "dossier-after-reload"]) fs.copyFileSync(path.join(shotsDir, `${size.name}-${name}.png`), path.join(reportDir, `${size.name}-${name}.png`));
      await contactSheet(browser, size, first.shots, path.join(reportDir, `contact-${size.name}.png`));
      if (!process.argv.includes("--no-video")) {
        const film = await trial(browser, base, size, 0, shotsDir, downloadsDir, videoDir);
        if (film.video) fs.copyFileSync(film.video, path.join(reportDir, `take-${size.name}.webm`));
      }
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  const summary = {};
  for (const size of SIZES) {
    const rs = results.filter((r) => r.size === size.name);
    const gates = Object.keys(rs[0].checks);
    summary[size.name] = {
      viewport: `${size.width}x${size.height}`,
      trialsPassed: `${rs.filter((r) => r.pass).length}/${rs.length}`,
      gates: Object.fromEntries(gates.map((g) => [g, `${rs.filter((r) => r.checks[g]).length}/${rs.length}`])),
      ttv: { median: median(rs.map((r) => r.ttv)), max: Math.max(...rs.map((r) => r.ttv)) },
      p95Frame: { median: median(rs.map((r) => r.p95Frame)), max: Math.max(...rs.map((r) => r.p95Frame)) },
      feedback: { max: Math.max(...rs.flatMap((r) => r.feedback)) },
      preview: { max: Math.max(...rs.map((r) => r.preview)) },
      export: { max: Math.max(...rs.map((r) => r.exportWall)) },
      minPhoneFont: size.mobile ? Math.min(...rs.flatMap((r) => r.minFont.map((m) => m.size))) : null,
      minTarget: size.mobile ? Math.min(...rs.flatMap((r) => [...Object.values(r.targets), r.dossierTargets])) : null,
    };
  }
  const all = results.filter((r) => r.pass).length;
  const out = { generatedBy: "web/scripts/verify-hero.mjs", browser: "headless Chromium (Playwright)", bars: BARS, overall: `${all}/${results.length}`, summary, trials: results.map(({ shots, video, ...r }) => r) };
  fs.writeFileSync(path.join(proof, "metrics.json"), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(reportDir, "hero-metrics.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ overall: out.overall, summary }, null, 2));
  process.exitCode = all === results.length ? 0 : 1;
}

await main();
