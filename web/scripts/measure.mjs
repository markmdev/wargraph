const SMALLEST_TEXT = `(() => {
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
  return { size: smallest, text: smallestText };
})()`;

export async function layout(page) {
  const smallest = await page.evaluate(SMALLEST_TEXT);
  return page.evaluate(({ smallest }) => {
    const all = (sel) => [...document.querySelectorAll(sel)];
    const sizes = (sel) => all(sel).filter((el) => el.checkVisibility()).map((el) => {
      const r = el.getBoundingClientRect();
      return Math.min(r.width, r.height);
    });
    const least = (sel) => Math.min(...sizes(sel));
    const stage = document.querySelector(".stage");
    const inView = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5;
    };
    const clipped = [".rail", ".cost", ".actions"].filter((sel) => {
      const el = document.querySelector(sel);
      return el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 || !inView(el);
    }).concat(["[data-testid=hero-title]", "[data-testid=reset-session]", "[data-testid=carry]"].filter((sel) => {
      const el = document.querySelector(sel);
      return el.checkVisibility() && (!inView(el) || el.scrollWidth > el.clientWidth + 1);
    }));
    const actions = document.querySelector(".actions").getBoundingClientRect();
    const covered = all(".cost tbody td, .cost-note, .rail .stop").filter((el) => {
      const r = el.getBoundingClientRect();
      return getComputedStyle(document.querySelector(".actions")).position === "sticky" && r.bottom > actions.top + 0.5;
    }).length;
    return {
      targets: {
        stops: least(".rail .stop"),
        prep: least("[data-testid=prep-line]"),
        lock: least("[data-testid=lock-line]"),
        why: least("[data-testid=why-open]"),
        reset: least("[data-testid=reset-session]"),
        scenarios: least(".scenarios .scn"),
        evidence: least(".toplinks a"),
        home: least(".topbar .brand"),
      },
      evidenceLinks: (() => {
        const links = all(".toplinks a");
        const hrefs = links.map((a) => a.getAttribute("href")).join(" ");
        return hrefs === "/results /verified" && links.every((a) => {
          const r = a.getBoundingClientRect();
          return a.checkVisibility() && a.getAttribute("aria-label") && /^(Backtest|Judges)$/.test(a.innerText.trim()) && r.left >= 0 && r.right <= innerWidth && r.top >= 0;
        });
      })(),
      decision: all(".rail .stop").length === 3 && all(".rail .stop").every(inView) && all(".rail .stop-refusal").every(inView) && all(".cost tbody td").every(inView) && ["lock-line", "prep-line", "why-open"].every((id) => inView(document.querySelector(`[data-testid=${id}]`))),
      evidenceHidden: all(".vault .lock, .draft .pick, .pools td, .macro .schem").every((el) => !el.checkVisibility()),
      stageScroll: stage.scrollHeight - stage.clientHeight,
      overflowX: document.scrollingElement.scrollWidth - innerWidth,
      pageScroll: document.scrollingElement.scrollHeight - innerHeight,
      covered,
      clipped,
      minFont: smallest,
    };
  }, { smallest });
}

export async function sheetLayout(page) {
  const smallest = await page.evaluate(SMALLEST_TEXT);
  return page.evaluate(({ smallest }) => {
    const all = (sel) => [...document.querySelectorAll(sel)];
    const dialog = document.querySelector("dialog.why");
    const body = dialog.querySelector(".why-body");
    const frame = dialog.getBoundingClientRect();
    const least = (sel) => Math.min(...all(sel).filter((el) => el.checkVisibility()).map((el) => Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height)));
    const current = dialog.querySelector(".why-nav a[aria-current]")?.dataset.section;
    const section = body.querySelector(`[data-section=${current}]`);
    const view = body.getBoundingClientRect();
    const top = section.getBoundingClientRect().top;
    const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 1;
    const labels = (() => {
      const boxes = all(".schem-box .lbl").filter((el) => el.checkVisibility()).map((el) => ({ text: el.textContent, r: el.getBoundingClientRect(), px: parseFloat(getComputedStyle(el).fontSize) }));
      const overlap = boxes.some((a, i) => boxes.some((b, j) => j > i && a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom));
      const texts = boxes.map((b) => b.text);
      return { count: boxes.length, minPx: Math.min(...boxes.map((b) => b.px)), overlap, lanes: ["TOP", "MID", "BOT"].every((t) => texts.includes(t)) };
    })();
    const header = document.querySelector(".macro .sub.keep");
    return {
      contents:
        all(".vault .lock").length === 20 && all(".draft .pick").length === 10 && all(".pools thead th").length === 3 &&
        all(".pools tbody th[scope=row]").map((th) => th.textContent.trim()).join(",") === "Top,Jungle,Mid,Bot,Support" &&
        all(".why-nav a").map((a) => a.dataset.section).join(",") === "draft,answer,vault,macro,pools" && all(".why-switch [data-branch]").length === 3,
      fits: frame.left >= 0 && frame.right <= innerWidth + 0.5 && frame.bottom <= innerHeight + 0.5 && body.scrollWidth <= body.clientWidth + 1 && all(".why-body > section").every((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= frame.right + 0.5) && document.scrollingElement.scrollWidth <= innerWidth + 1,
      sectionInView: top < view.bottom && (atEnd || Math.abs(top - view.top - parseFloat(getComputedStyle(body).paddingTop)) <= 2),
      labels,
      macroHeader: Boolean(header) && header.textContent === "First Dragon & 14m Gold" && header.scrollWidth <= header.clientWidth + 1 && header.getBoundingClientRect().right <= document.querySelector(".macro").getBoundingClientRect().right,
      targets: { nav: least(".why-nav a"), close: least(".why-close"), lines: least(".why-switch [data-branch]") },
      minFont: smallest,
    };
  }, { smallest });
}

export async function warning(page) {
  return page.evaluate(() => {
    const notice = document.querySelector("[data-testid=notice]");
    const r = (notice.querySelector("span") ?? notice).getBoundingClientRect();
    const y = (r.top + r.bottom) / 2;
    return {
      inView: notice.checkVisibility() && r.width > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5,
      uncovered: [r.left + 2, (r.left + r.right) / 2, r.right - 2].every((x) => notice.contains(document.elementFromPoint(x, y))),
      amber: notice.classList.contains("warn") && getComputedStyle(notice).color === "rgb(255, 181, 71)",
      dialogs: document.querySelectorAll("dialog[open]").length,
    };
  });
}

export const warned = (w) => w.inView && w.uncovered && w.amber && w.dialogs === 0;
