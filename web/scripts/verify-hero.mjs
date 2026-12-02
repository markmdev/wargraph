import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");
const dist = path.join(web, "dist");
const proof = path.join(web, "proof");
const reportDir = process.env.WARGRAPH_REPORT_DIR ? path.resolve(process.env.WARGRAPH_REPORT_DIR) : proof;
const TRIALS = Number(process.env.WARGRAPH_TRIALS ?? 5);
const TAKE_MS = 10_000;
const BARS = { ttv: 1000, p95Frame: 20, feedback: 100, settle: 500, preview: 500, export: 500, target: 44, phoneFont: 11 };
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
    const agents = q(".agent-list .agent");
    const prep = document.querySelector("[data-testid=prep-line]");
    return (
      one("[data-testid=hero-title]") &&
      one("[data-testid=source-badge]") &&
      one("[data-testid=vault]") &&
      q(".vault .lock").length === 20 &&
      q(".vault .lock").every(inView) &&
      one("[data-testid=draft]") &&
      q(".draft .pick").length === 10 &&
      one("[data-testid=rail]") &&
      q(".rail .stop").length === 3 &&
      q(".rail .stop").every(inView) &&
      q(".scenarios .scn").length === 2 &&
      q(".scenarios .scn").every(inView) &&
      one("[data-testid=macro]") &&
      inView(document.querySelector(".macro .schem")) &&
      agents.length === 3 &&
      agents.every(inView) &&
      prep !== null &&
      inView(prep) &&
      !prep.disabled &&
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

async function centre(page, sel) {
  return page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
}

async function dragPath(page, to) {
  const from = await centre(page, ".rail .stop.sel");
  const target = await centre(page, `.rail .stop[data-branch=${to}]`);
  const steps = 10;
  return { from, pts: Array.from({ length: steps }, (_, i) => ({ x: from.x + ((target.x - from.x) * (i + 1)) / steps, y: from.y })) };
}

async function mouseDrag(page, to) {
  const { from, pts } = await dragPath(page, to);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const p of pts) await page.mouse.move(p.x, p.y);
  await page.mouse.up();
}

async function touchDrag(page, cdp, to) {
  const { from, pts } = await dragPath(page, to);
  const point = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(from) });
  for (const p of pts) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(p) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function waitSettles(page, n) {
  await page.waitForFunction((n) => window.__wargraph.settle.length >= n && document.querySelector(".agent-list").dataset.settled === "true", n, { timeout: 5000 });
}

async function lockBinding(page, tapOrClick) {
  let settles = await page.evaluate(() => window.__wargraph.settle.length);
  const read = async () => {
    const st = await snapshot(page);
    return { scenario: st.scenario, branch: st.branch, locked: st.locked };
  };
  const step = async (sel) => {
    await tapOrClick(sel);
    await waitSettles(page, ++settles);
    return read();
  };
  const lock = async () => {
    await tapOrClick("[data-testid=lock-line]");
    return read();
  };
  const stop = (b) => `.rail .stop[data-branch=${b}]`;
  const scn = (id) => `.scenarios .scn[data-scenario=${id}]`;
  const seen = [];
  seen.push(await step(stop("b")), await lock(), await step(stop("a")), await step(scn("g4")), await step(scn("g3")));
  seen.push(await step(scn("g4")), await step(stop("b")), await lock(), await step(stop("a")), await step(scn("g3")), await step(scn("g4")), await step(stop("a")));
  const want = [
    ["g3", "b", false], ["g3", "b", true], ["g3", "a", false], ["g4", "a", false], ["g3", "b", true],
    ["g4", "a", false], ["g4", "b", false], ["g4", "b", true], ["g4", "a", false], ["g3", "b", true], ["g4", "b", true], ["g4", "a", false],
  ];
  return { seen, pass: want.every(([scenario, branch, locked], i) => seen[i].scenario === scenario && seen[i].branch === branch && seen[i].locked === locked) };
}

async function carryForward(page, tapOrClick) {
  let settles = await page.evaluate(() => window.__wargraph.settle.length);
  const step = async (sel) => {
    await tapOrClick(sel);
    await waitSettles(page, ++settles);
    return snapshot(page);
  };
  const scn = (id) => `.scenarios .scn[data-scenario=${id}]`;
  const fromB = await snapshot(page);
  await step(scn("g3"));
  await step(".rail .stop[data-branch=a]");
  await tapOrClick("[data-testid=lock-line]");
  const fromA = await step(scn("g4"));
  const g4b = await step(".rail .stop[data-branch=b]");
  const pass =
    fromB.scenario === "g4" && fromB.carry === "Continuing from locked Game 3 · Scaling front line" && ["Ironvale", "Kite"].every((n) => fromB.vaultG3.includes(n)) &&
    fromA.carry === "Continuing from locked Game 3 · Early tempo jungle" && ["Harrow", "Strafe"].every((n) => fromA.vaultG3.includes(n)) && !fromA.vaultG3.includes("Ironvale") &&
    fromA.locks === 30 && fromB.locks === 30 && fromA.pools !== fromB.pools && !g4b.locked;
  return { pass, seen: [fromB.vaultG3.join(","), fromA.vaultG3.join(",")] };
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

async function layout(page) {
  return page.evaluate((minFont) => {
    const sizes = (sel) => [...document.querySelectorAll(sel)].map((el) => {
      const r = el.getBoundingClientRect();
      return Math.min(r.width, r.height);
    });
    const stage = document.querySelector(".stage");
    const scrolls = getComputedStyle(stage).overflowY === "auto";
    const clipped = [".vault", ".draft", ".macro", ".pools", ".rail", ".answer", ".strategists", ".actions"].filter((sel) => {
      const el = document.querySelector(sel);
      const r = el.getBoundingClientRect();
      const below = scrolls && sel !== ".actions" ? r.bottom > stage.getBoundingClientRect().top + stage.scrollHeight + 0.5 : r.bottom > innerHeight + 0.5;
      return el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 || below || r.right > innerWidth + 0.5;
    });
    let smallest = Infinity;
    let smallestText = "";
    const walker = document.createTreeWalker(document.querySelector("#app"), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const el = node.parentElement;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) continue;
      const cs = getComputedStyle(el);
      if (!el.checkVisibility() || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      let size = parseFloat(cs.fontSize);
      if (el instanceof SVGElement) {
        const m = el.getScreenCTM();
        size *= Math.hypot(m.a, m.b);
      }
      if (size < smallest) {
        smallest = size;
        smallestText = node.textContent.trim().slice(0, 30);
      }
    }
    return {
      targets: {
        stops: Math.min(...sizes(".rail .stop")),
        prep: Math.min(...sizes("[data-testid=prep-line]")),
        lock: Math.min(...sizes("[data-testid=lock-line]")),
        agents: Math.min(...sizes(".agent-list .agent")),
        scenarios: Math.min(...sizes(".scenarios .scn")),
        evidence: Math.min(...sizes(".toplinks a")),
        home: Math.min(...sizes(".topbar .brand")),
      },
      evidenceLinks: (() => {
        const links = [...document.querySelectorAll(".toplinks a")];
        const hrefs = links.map((a) => a.getAttribute("href")).join(" ");
        return hrefs === "/results /verified" && links.every((a) => {
          const r = a.getBoundingClientRect();
          return a.checkVisibility() && a.getAttribute("aria-label") && /^(Backtest|Judges)$/.test(a.innerText.trim()) && r.left >= 0 && r.right <= innerWidth && r.top >= 0;
        });
      })(),
      poolNames: [...document.querySelectorAll(".pools tbody th[scope=row]")].map((th) => th.textContent.trim()).join(",") === "Top,Jungle,Mid,Bot,Support",
      labels: (() => {
        const els = [...document.querySelectorAll(".schem-box .lbl")].filter((el) => el.checkVisibility());
        const boxes = els.map((el) => ({ text: el.textContent, r: el.getBoundingClientRect(), px: parseFloat(getComputedStyle(el).fontSize) }));
        const overlap = boxes.some((a, i) => boxes.some((b, j) => j > i && a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom));
        const texts = boxes.map((b) => b.text);
        return { count: boxes.length, minPx: Math.min(...boxes.map((b) => b.px)), overlap, lanes: ["TOP", "MID", "BOT"].every((t) => texts.includes(t)) };
      })(),
      macroHeader: (() => {
        const el = document.querySelector(".macro .sub.keep");
        return Boolean(el) && el.textContent === "First Dragon & 14m Gold" && el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= document.querySelector(".macro").getBoundingClientRect().right;
      })(),
      clipped,
      minFont: { size: smallest, text: smallestText, pass: smallest >= minFont },
    };
  }, BARS.phoneFont);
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
  const cdp = size.mobile ? await context.newCDPSession(page) : null;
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
  if (size.mobile) await touchDrag(page, cdp, "b");
  else await mouseDrag(page, "b");
  await waitSettles(page, 1);
  const snapB = await snapshot(page);
  const layB = await layout(page);

  await shoot(3000);
  await at(3600);
  if (size.mobile) await page.tap(".rail .stop[data-branch=a]");
  else await mouseDrag(page, "a");
  await waitSettles(page, 2);
  const snapA = await snapshot(page);

  await at(4800);
  if (size.mobile) await page.tap(".rail .stop[data-branch=c]");
  else {
    await page.focus(".rail .stop[data-branch=b]");
    await page.keyboard.press("ArrowRight");
  }
  await waitSettles(page, 3);
  const snapC = await snapshot(page);
  const layC = await layout(page);

  await shoot(6000);
  await at(7200);
  if (size.mobile) await page.tap(".rail .stop[data-branch=a]");
  else await page.click(".rail .stop[data-branch=a]");
  await waitSettles(page, 4);
  const prepSel = "[data-testid=prep-line]";
  if (size.mobile) await page.tap(prepSel);
  else await page.click(prepSel);
  await page.waitForFunction(() => window.__wargraph.preview.length >= 1 && document.querySelector("dialog.dossier").open);
  const dossierTargets = await page.evaluate(() => Math.min(...[...document.querySelectorAll(".dossier-bar button")].map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))));
  const t0 = Date.now();
  const [download] = await Promise.all([page.waitForEvent("download"), size.mobile ? page.tap("dialog.dossier [data-action=download]") : page.click("dialog.dossier [data-action=download]")]);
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
  const metrics = await page.evaluate(() => ({ feedback: window.__wargraph.feedback, settle: window.__wargraph.settle, preview: window.__wargraph.preview, export: window.__wargraph.export }));
  const finalState = await snapshot(page);
  const tapOrClick = (sel) => (size.mobile ? page.tap(sel) : page.click(sel));
  await page.evaluate(() => document.querySelector("dialog.dossier").close());
  await tapOrClick(".scenarios .scn[data-scenario=g4]");
  await waitSettles(page, 5);
  const g4A = await snapshot(page);
  const layG4 = await layout(page);
  const g4Shot = path.join(shotsDir, `${size.name}-t${index}-g4.png`);
  await page.screenshot({ path: g4Shot });
  shots.push({ t: 11, file: g4Shot, label: "Game 4 scenario" });
  await tapOrClick(".rail .stop[data-branch=b]");
  await waitSettles(page, 6);
  const g4B = await snapshot(page);
  await tapOrClick(".rail .stop[data-branch=c]");
  await waitSettles(page, 7);
  const g4C = await snapshot(page);
  const layG4C = await layout(page);
  await tapOrClick(".rail .stop[data-branch=a]");
  await waitSettles(page, 8);
  await tapOrClick(prepSel);
  await page.waitForFunction(() => window.__wargraph.preview.length >= 2 && document.querySelector("dialog.dossier").open);
  const g4Doc = await page.evaluate(() => document.querySelector(".dossier-body").textContent);
  await page.evaluate(() => document.querySelector("dialog.dossier").close());
  await tapOrClick(".scenarios .scn[data-scenario=g3]");
  await waitSettles(page, 9);
  const backG3 = await snapshot(page);
  const g4Metrics = await page.evaluate(() => ({ feedback: window.__wargraph.feedback, settle: window.__wargraph.settle }));
  const lockFlow = await lockBinding(page, tapOrClick);
  const carry = await carryForward(page, tapOrClick);
  const keyboardReach = await reachByTab(page, ['.toplinks a[href="/results"]', '.toplinks a[href="/verified"]']);
  const videoPath = video ? await page.video()?.path() : null;
  await context.close();

  const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  const plain = decode(doc);
  const pools = Object.fromEntries(finalState.pools.split(";").map((cell) => {
    const [key, v] = cell.split(":");
    return [key, v];
  }));
  const dossier = {
    chosenLine: plain.includes(finalState.coachLine) && plain.includes("Your selected line · preview, not locked") && plain.includes("Branch A · Early tempo jungle"),
    referee: plain.includes("Referee alternative: "),
    simulatedCohort: !/historical/i.test(plain),
    alternatives: ["Scaling front line", "Off-meta flex", "Early-Tempo", "Scaling Teamfight", "Pool-Starvation"].every((s) => plain.includes(s)),
    pools: plain.includes("Remaining legal role pools") && (pools.g4JNG ?? "").split("|")[0].split(",").filter(Boolean).every((n) => plain.includes(n)),
    macro: plain.includes("First Dragon by 14:00") && Boolean(finalState.macro) && (finalState.macro.match(/\d+–\d+%/g) ?? []).every((b) => plain.includes(b)),
    source: plain.includes("Evidence source: <strong>Simulated series</strong>"),
    refusals: finalState.refusals.length > 0 && finalState.refusals.every((r) => plain.includes(r)),
    g5Conditional: plain.includes("Game 5 happens only if") && !/Game 5 will be played/.test(plain),
    banReturns: plain.includes("is legal again in Game 4"),
    noCausal: !/series equity|causes|guarantee/i.test(plain),
  };
  const snaps = [initial, snapB, snapA, snapC, finalState];
  const g4Snaps = [g4A, g4B, g4C];
  const changed = (x, y) => x.response.join() !== y.response.join() && x.pools !== y.pools && x.macro !== null && y.macro !== null && x.macro !== y.macro;
  const checks = {
    ttv: ttv <= BARS.ttv,
    p95Frame: p95(frames) <= BARS.p95Frame,
    feedback: metrics.feedback.length >= 4 && Math.max(...metrics.feedback) <= BARS.feedback,
    settle: metrics.settle.length === 4 && Math.max(...metrics.settle) <= BARS.settle,
    scenarioSwitch: Math.max(...g4Metrics.settle.slice(4), ...g4Metrics.feedback.slice(metrics.feedback.length)) <= BARS.settle && Math.max(...g4Metrics.feedback.slice(metrics.feedback.length)) <= BARS.feedback,
    preview: metrics.preview.length === 1 && metrics.preview[0] <= BARS.preview,
    export: exportWall <= BARS.export,
    legalSwitchB: initial.branch === "a" && snapB.branch === "b" && snapB.supported && changed(initial, snapB),
    legalSwitchBackA: snapA.branch === "a" && snapA.supported && changed(snapB, snapA) && snapA.pools === initial.pools && snapA.macro === initial.macro,
    offSupport: snapC.branch === "c" && !snapC.supported && snapC.macro === null && snapC.stamp && snapC.lockDisabled,
    plannersScoredAndRefused: snaps.every((s) => s.planners.some((p) => p.status === "scored") && s.planners.some((p) => p.status === "refused")),
    plannersDistinct: snaps.every((s) => new Set(s.planners.map((p) => p.line)).size === 3),
    prepCallChanges: snaps.some((s) => s.callChange === "changes"),
    banDoesNotCarry: [...snaps, ...g4Snaps].every((s) => s.banChip && s.banReturnsNext),
    goldOnlyWhenSupported: [...snaps, ...g4Snaps].every((s) => (s.supported ? /^[+−±]/.test(s.gold ?? "") : s.gold === null)),
    scalingAdapts: new Set([initial, snapB, snapC].map((s) => s.planners.find((p) => p.id === "scaling").line)).size === 3 && new Set(g4Snaps.map((s) => s.planners.find((p) => p.id === "scaling").line)).size === 3,
    secondScenario:
      initial.scenario === "g3" && initial.locks === 20 && g4A.scenario === "g4" && g4A.locks === 30 && g4A.supported && g4B.supported && changed(g4A, g4B) && !g4C.supported && g4C.stamp && g4C.lockDisabled && g4C.macro === null &&
      g4Snaps.every((s) => s.sourceBadge === "Simulated series" && !s.g5Guaranteed && s.planners.some((p) => p.status === "scored") && s.planners.some((p) => p.status === "refused")) &&
      /Game 4, series 2–1/.test(g4Doc) && /Game 5 happens only if/.test(g4Doc) && !/Game 5 will be played/.test(g4Doc) &&
      backG3.scenario === "g3" && backG3.pools === initial.pools && backG3.macro === initial.macro && backG3.response.join() === initial.response.join(),
    lockBinding: lockFlow.pass,
    carryForward: carry.pass && g4A.carry === "Default Game 4 preview · lock a Game 3 line to carry it forward",
    lockWhy: snapC.lockWhy !== null && snapC.lockWhy.includes(snapC.refusals[0]) && /band and gold hidden/.test(snapC.lockWhy) && snapA.lockWhy === null,
    consequence: [initial, snapB, snapC, g4A].every((s) => /^Pick .+ now → .+ CV keeps \d+ \w+ and \d+ \w+ comfort picks$/.test(s.consequence)),
    evidenceLinks: keyboardReach && [lay0, layG4].every((l) => l.evidenceLinks && l.poolNames),
    macroHeader: [lay0, layB, layC, layG4].every((l) => l.macroHeader),
    labels: [lay0, layB, layG4, layG4C].every((l) => l.labels.count >= 7 && l.labels.lanes && !l.labels.overlap && l.labels.minPx >= BARS.phoneFont),
    noGuaranteedGame5: [...snaps, ...g4Snaps].every((s) => !s.g5Guaranteed),
    dossier: Object.values(dossier).every(Boolean),
    sourceBadge: snaps.every((s) => s.sourceBadge === "Simulated series"),
    noClipping: [lay0, layB, layC, layG4, layG4C].every((l) => l.clipped.length === 0),
    targets: !size.mobile || ([lay0, layC, layG4].every((l) => Object.values(l.targets).every((v) => v >= BARS.target)) && dossierTargets >= BARS.target),
    phoneFont: !size.mobile || [lay0, layB, layC, layG4, layG4C].every((l) => l.minFont.pass),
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
    settle: metrics.settle.map(round),
    preview: round(metrics.preview[0]),
    exportInPage: round(metrics.export[0]),
    exportWall,
    targets: Object.fromEntries(Object.entries(lay0.targets).map(([k, v]) => [k, round(v)])),
    dossierTargets: round(dossierTargets),
    minFont: [lay0, layB, layC].map((l) => ({ size: round(l.minFont.size), text: l.minFont.text })),
    labels: [lay0, layG4, layG4C].map((l) => ({ ...l.labels, minPx: round(l.labels.minPx) })),
    scenarioSettle: g4Metrics.settle.slice(4).map(round),
    g4: g4Snaps.map((s) => ({ branch: s.branch, supported: s.supported, locks: s.locks, gold: s.gold, macro: s.macro, planners: s.planners.map((p) => `${p.id}:${p.status}:${p.line}`) })),
    clipped: [lay0, layB, layC, layG4, layG4C].map((l) => l.clipped),
    snaps: snaps.map((s) => ({ branch: s.branch, supported: s.supported, response: s.response.slice(0, 3), macro: s.macro, stamp: s.stamp, lockDisabled: s.lockDisabled, call: s.callChange, planners: s.planners.map((p) => `${p.id}:${p.status}${p.call ? `:${p.call}` : ""}`) })),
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
        console.log(`${size.name} trial ${i}: ${r.pass ? "PASS" : "FAIL"} ttv=${r.ttv} p95=${r.p95Frame} feedback=${r.feedback.join("/")} settle=${r.settle.join("/")} preview=${r.preview} export=${r.exportWall}${r.pass ? "" : " failed=" + Object.entries(r.checks).filter(([, v]) => !v).map(([k]) => k).join(",") + " lockFlow=" + r.lockFlow + " carry=" + r.carry.join(" / ") + " clipped=" + JSON.stringify(r.clipped) + " min=" + JSON.stringify(r.minFont) + " targets=" + JSON.stringify(r.targets)}`);
      }
      const first = results.find((r) => r.size === size.name && r.trial === 1);
      for (const s of first.shots) fs.copyFileSync(s.file, path.join(reportDir, s.label ? `${size.name}-g4.png` : `${size.name}-${s.t}s.png`));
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
      settle: { max: Math.max(...rs.flatMap((r) => r.settle)) },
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
