import type { Side } from "./fearless.ts";
import type { Dragon } from "./history.ts";
import { goldText, type GoldCurve, type MacroCohort } from "./macro.ts";

const CX = 200;
const CY = 146;

function arc(rate: number, side: "l" | "r"): string {
  const r = 30;
  const sweep = Math.max(0.04, rate) * Math.PI;
  const a0 = side === "l" ? Math.PI : 0;
  const dir = side === "l" ? 1 : -1;
  const x0 = CX + r * Math.cos(a0 - (dir * sweep) / 2);
  const y0 = CY + r * Math.sin(a0 - (dir * sweep) / 2);
  const x1 = CX + r * Math.cos(a0 + (dir * sweep) / 2);
  const y1 = CY + r * Math.sin(a0 + (dir * sweep) / 2);
  return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0 ${side === "l" ? 1 : 0} ${x1.toFixed(1)},${y1.toFixed(1)}`;
}

export function schematic(m: MacroCohort, rates: Record<Dragon, number> | null, us: Side): string {
  const left = us === "blue" ? "us" : "them";
  const right = us === "blue" ? "them" : "us";
  const leftKey = us === "blue" ? "CV" : "HF";
  const rightKey = us === "blue" ? "HF" : "CV";
  const pressure = rates
    ? `<path class="arc ${left}" d="${arc(rates.blue, "l")}"/><path class="arc ${right}" d="${arc(rates.red, "r")}"/><circle class="pulse ${rates[us] >= rates[us === "blue" ? "red" : "blue"] ? "us" : "them"}" cx="${CX}" cy="${CY}" r="20"/>`
    : `<circle class="pit-off" cx="${CX}" cy="${CY}" r="30"/>`;
  const towers = [92, 142, 258, 308].flatMap((x) => [42, 102, 162].map((y) => `<rect class="tower ${x < CX ? left : right}" x="${x - 4}" y="${y - 4}" width="8" height="8"/>`)).join("");
  return `<div class="schem-box"><svg class="schem" viewBox="0 0 400 214" role="img" aria-label="Macro pressure schematic · ${m.label}">
    <rect class="river" x="186" y="18" width="28" height="170"/>
    <path class="lane" d="M46,58 L60,42 H340 L354,58"/>
    <path class="lane" d="M46,102 H354"/>
    <path class="lane" d="M46,146 L60,162 H340 L354,146"/>
    ${towers}
    <rect class="base ${left}" x="14" y="62" width="32" height="80" rx="3"/>
    <rect class="base ${right}" x="354" y="62" width="32" height="80" rx="3"/>
    <polygon class="pit" points="200,58 214,66 214,82 200,90 186,82 186,66"/>
    <polygon class="pit dragon" points="200,128 216,137 216,155 200,164 184,155 184,137"/>
    ${pressure}
  </svg>${labels("d", [
    [leftKey, 30, 54, "middle", "key"],
    [rightKey, 370, 54, "middle", "key"],
    ["TOP", 64, 36, "start", ""],
    ["MID", 336, 96, "end", ""],
    ["BOT", 64, 198, "start", ""],
    ["UPPER PIT", 180, 82, "end", ""],
    ["DRAGON PIT", 336, 198, "end", "key"],
  ])}${labels("p", [
    [leftKey, 30, 54, "middle", "key"],
    [rightKey, 370, 54, "middle", "key"],
    ["TOP", 64, 36, "start", ""],
    ["MID", 336, 96, "end", ""],
    ["BOT", 64, 196, "start", ""],
    ["PIT", 180, 82, "end", ""],
    ["DRAGON", 336, 196, "end", "key"],
  ])}</div>`;
}

type Label = [string, number, number, "start" | "middle" | "end", string];

function labels(set: "d" | "p", items: Label[]): string {
  const shift = { start: "0", middle: "-50%", end: "-100%" };
  return `<div class="lbls ${set}" aria-hidden="true">${items
    .map(([text, x, y, anchor, cls]) => `<span class="lbl ${cls}" style="left:${((x / 400) * 100).toFixed(2)}%;top:${((y / 214) * 100).toFixed(2)}%;transform:translate(${shift[anchor]},-100%)">${text}</span>`)
    .join("")}</div>`;
}

const X0 = 8;
const X1 = 292;
const H = 108;
const MID = H / 2;

export function goldSpan(curve: GoldCurve, base: GoldCurve): number {
  const all = [...curve.lo, ...curve.hi, ...base.median].map(Math.abs);
  return Math.max(1000, Math.ceil(Math.max(...all) / 500) * 500);
}

export function goldChart(curve: GoldCurve, base: GoldCurve): string {
  const span = goldSpan(curve, base);
  const x = (m: number) => X0 + ((X1 - X0) * m) / 14;
  const y = (g: number) => MID - ((MID - 6) * g) / span;
  const path = (xs: number[]) => xs.map((g, m) => `${m ? "L" : "M"}${x(m).toFixed(1)},${y(g).toFixed(1)}`).join(" ");
  const band = `${path(curve.hi)} ${curve.lo.map((g, m) => [m, g] as const).reverse().map(([m, g]) => `L${x(m).toFixed(1)},${y(g).toFixed(1)}`).join(" ")} Z`;
  const checks = [6, 10, 14].map((m) => `<line class="chk${m === 14 ? " hot" : ""}" x1="${x(m)}" x2="${x(m)}" y1="4" y2="${H - 4}"/><circle class="dot" cx="${x(m)}" cy="${y(curve.median[m]).toFixed(1)}" r="3.2"/>`).join("");
  const values = [6, 10, 14].map((m) => `<span${m === 14 ? ' class="hot"' : ""}><i>${m}m</i>${goldText(curve.median[m])}</span>`).join("");
  return `<svg class="goldsvg" viewBox="0 0 300 ${H}" preserveAspectRatio="none" role="img" aria-label="14-minute earned gold difference, cohort median and middle half against all games">
      <line class="zero" x1="${X0}" x2="${X1}" y1="${MID}" y2="${MID}"/>
      ${checks}
      <path class="gband" d="${band}"/>
      <path class="gbase" d="${path(base.median)}"/>
      <path class="gline" d="${path(curve.median)}"/>
    </svg>
    <div class="gvals">${values}</div>`;
}
