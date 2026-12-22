export function watchMotion() {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  function frame() {
    const moving = document.getAnimations().find((a) => a.playState === "running" && a.currentTime > 0);
    if (moving) {
      console.error("Animation running with reduced motion", moving.effect?.target);
      return;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

export function watchClick() {
  window.clickFeedback = null;
  window.addEventListener("click", () => {
    window.clickFeedback = new Promise((resolve) => {
      const start = performance.now();
      const rendered = () => [
        document.body.innerText,
        ...[...document.querySelectorAll(":modal, :popover-open, :checked, [aria-pressed=true]")]
          .map((el) => el.outerHTML.split(">")[0]),
      ].join("\n");
      const before = rendered();
      function frame() {
        if (rendered() !== before) {
          resolve(performance.now() - start);
        } else if (performance.now() - start >= 100) {
          resolve(null);
        } else {
          requestAnimationFrame(frame);
        }
      }
      requestAnimationFrame(frame);
    });
  }, { capture: true, once: true });
}

export async function measure(config) {
  const { minimum, width } = typeof config === "number" ? { minimum: config, width: innerWidth } : config;
  const errors = new Set();
  const behindBar = [];
  const visible = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const describe = (el) => el.tagName.toLowerCase() + " " +
    (el.getAttribute("aria-label") || el.textContent || el.className).toString().trim().replaceAll("\n", " ").slice(0, 45);

  await document.fonts.ready;
  const faces = [...document.fonts];
  await Promise.allSettled(faces.map((face) => face.load()));
  for (const face of faces) if (face.status !== "loaded") errors.add(`Font failed to load: ${face.family}`);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const page = document.scrollingElement;
  const limit = Math.min(innerWidth, width);
  if (page.scrollWidth > limit) errors.add(`Page is ${page.scrollWidth - limit}px too wide`);
  const root = document.querySelector(":modal, :popover-open") ?? document.body;
  const controls = [...root.querySelectorAll([
    "a[href]", "button", "input", "select", "textarea", "summary", "[contenteditable=true]", "[tabindex]",
    "[role=button]", "[role=link]", "[role=radio]", "[role=checkbox]", "[role=tab]", "[role=menuitem]",
  ].join(","))].filter((el) => visible(el) && !el.closest("[inert]") && !el.matches(":disabled"));

  const targets = new Set(controls);
  for (const label of root.querySelectorAll("label")) {
    if (label.control?.matches(":enabled") && !label.closest("[inert]") && !visible(label.control) && visible(label)) targets.add(label);
  }

  const center = (r) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  function pageEdges(el, r) {
    const hit = center(r);
    if (!el.contains(hit)) {
      for (let node = hit; node; node = node.parentElement) {
        const position = getComputedStyle(node).position;
        if (position !== "fixed" && position !== "sticky") continue;
        const bar = node.getBoundingClientRect();
        if (bar.left > 0 || bar.right < innerWidth) continue;
        if (bar.top === 0 && bar.bottom < innerHeight) return [bar.bottom, innerHeight];
        if (bar.bottom === innerHeight && bar.top > 0) return [0, bar.top];
      }
    }
    return [0, innerHeight];
  }

  function checkTarget(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width < minimum || rect.height < minimum) {
      errors.add(`${describe(el)} is ${rect.width}×${rect.height}, minimum ${minimum}×${minimum}`);
    }
    const scrolls = [];
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const canScroll = (overflow) => overflow === "auto" || overflow === "scroll" ||
        (parent === page && overflow === "visible");
      const x = canScroll(style.overflowX) && parent.scrollWidth > parent.clientWidth;
      const y = canScroll(style.overflowY) && parent.scrollHeight > parent.clientHeight;
      if (!x && !y) continue;
      const bounds = parent.getBoundingClientRect();
      const left = parent === page ? 0 : bounds.left + parent.clientLeft;
      const r = el.getBoundingClientRect();
      // WHY: A docked bar shortens the scrollport. Reveal targets behind it before hit testing.
      const [top, bottom] = parent === page ? pageEdges(el, r) :
        [bounds.top + parent.clientTop, bounds.top + parent.clientTop + parent.clientHeight];
      if (parent === page && (top > 0 || bottom < innerHeight)) behindBar.push(describe(el));
      const dx = x && (r.left < left || r.right > left + parent.clientWidth) ?
        r.left - left + (r.width - parent.clientWidth) / 2 : 0;
      const dy = y && (r.top < top || r.bottom > bottom) ? (r.top + r.bottom - top - bottom) / 2 : 0;
      if (dx || dy) {
        scrolls.push([parent, parent.scrollLeft, parent.scrollTop]);
        parent.scrollBy({ left: dx, top: dy, behavior: "instant" });
      }
    }
    const r = el.getBoundingClientRect();
    const hit = center(r);
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) {
      errors.add(`${describe(el)} cannot scroll fully into view`);
    } else if (!el.contains(hit) && hit !== el.control) {
      errors.add(`${describe(el)} covered by ${hit ? describe(hit) : "nothing at its center"}`);
    }
    for (const [parent, left, top] of scrolls.reverse()) parent.scrollTo({ left, top, behavior: "instant" });
  }
  for (const el of targets) checkTarget(el);

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim() || !visible(node.parentElement)) continue;
    range.selectNodeContents(node);
    for (let el = node.parentElement; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.clipPath === "inset(50%)") break;
      const clips = (overflow) => overflow === "hidden" || overflow === "clip";
      const x = clips(style.overflowX) && style.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth;
      const y = clips(style.overflowY) && style.webkitLineClamp === "none" && el.scrollHeight > el.clientHeight;
      if (!x && !y) continue;
      const box = el.getBoundingClientRect();
      const left = box.left + el.clientLeft;
      const top = box.top + el.clientTop;
      const cut = [...range.getClientRects()].some((r) =>
        (x && (r.left < left - 1 || r.right > left + el.clientWidth + 1)) ||
        (y && (r.top < top - 1 || r.bottom > top + el.clientHeight + 1)));
      if (cut) errors.add(`Clipped text "${node.textContent.trim().slice(0, 40)}" in ${describe(el)}`);
    }
  }
  return { errors: [...errors], targets: targets.size, behindBar };
}
