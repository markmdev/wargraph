import { style } from "./style.js";
import { space } from "./space.js";
export { TeamSpace } from "./space.js";
import { esc, scorecardHtml, topbar } from "./scorecard.ts";
import { CARD_IDS, CARDS_KEY, COOKIE, USERNAME, INVALID, payload as payloadShape } from "./schema.js";

const MIN_SECRET = 32;
const SESSION_SECONDS = 60 * 60 * 24 * 14;
const PROTECTED = /^\/(verified|api\/verified)(\/|$)/;
const CARD_PATH = /^\/api\/verified\/cards\/([a-z0-9-]{1,40})$/;
const COOKIE_VALUE = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;
const MAX_FORM = 1024;
const encoder = new TextEncoder();
const validPayload = payloadShape(CARD_IDS);

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie, Authorization",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
};
const HTML_CSP =
  "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const toB64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromB64url = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );

const strongSecret = (env) => typeof env.JUDGE_AUTH === "string" && env.JUDGE_AUTH.length >= MIN_SECRET;

const macKey = (secret) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

async function equalsSecretly(env, label, given, expected) {
  const key = await macKey(env.JUDGE_AUTH);
  const tag = await crypto.subtle.sign("HMAC", key, encoder.encode(`${label}:${expected}`));
  return crypto.subtle.verify("HMAC", key, tag, encoder.encode(`${label}:${given}`));
}

async function sessionCookie(env) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const tag = await crypto.subtle.sign("HMAC", await macKey(env.JUDGE_AUTH), encoder.encode(`session:${expires}`));
  return `${COOKIE}=${expires}.${toB64url(tag)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

async function cookieOk(request, env) {
  const values = (request.headers.get("Cookie") ?? "").split(/;\s*/).filter((c) => c.startsWith(`${COOKIE}=`));
  if (values.length !== 1) return false;
  const m = COOKIE_VALUE.exec(values[0].slice(COOKIE.length + 1));
  if (!m || Number(m[1]) < Date.now() / 1000) return false;
  const tag = fromB64url(m[2]);
  if (toB64url(tag) !== m[2]) return false;
  return crypto.subtle.verify("HMAC", await macKey(env.JUDGE_AUTH), tag, encoder.encode(`session:${m[1]}`));
}

async function basicOk(request, env) {
  const header = request.headers.get("Authorization") ?? "";
  if (!header.startsWith("Basic ")) return false;
  const token = header.slice(6).trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(token) || token.length % 4 !== 0 || token.length > 512) return false;
  const decoded = new TextDecoder().decode(Uint8Array.from(atob(token), (c) => c.charCodeAt(0)));
  const i = decoded.indexOf(":");
  if (i < 0) return false;
  const [user, pass] = await Promise.all([
    equalsSecretly(env, "user", decoded.slice(0, i), USERNAME),
    equalsSecretly(env, "code", decoded.slice(i + 1), env.JUDGE_AUTH),
  ]);
  return user && pass;
}

async function signedIn(request, env) {
  if (!strongSecret(env)) return false;
  return (await basicOk(request, env)) || (await cookieOk(request, env));
}

function sameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  if (origin !== null) return origin === url.origin;
  const site = request.headers.get("Sec-Fetch-Site");
  return site === null || site === "same-origin" || site === "none";
}

function privateResponse(body, status, type, extra = {}) {
  const headers = { ...PRIVATE_HEADERS, "Content-Type": type, ...extra };
  if (type.startsWith("text/html")) headers["Content-Security-Policy"] = HTML_CSP;
  return new Response(body, { status, headers });
}

const json = (value, status = 200, extra = {}) =>
  privateResponse(JSON.stringify(value), status, "application/json; charset=utf-8", extra);
const redirect = (extra = {}) =>
  privateResponse(null, 303, "text/plain; charset=utf-8", { Location: "/verified", ...extra });

const HEAD = [
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="robots" content="noindex">',
  '<meta name="color-scheme" content="dark">',
  '<meta name="theme-color" content="#0c0c0c">',
  '<link rel="icon" type="image/svg+xml" href="/favicon.svg">',
  '<link rel="preload" as="font" type="font/woff2" href="/fonts/hanken-grotesk.woff2" crossorigin>',
  '<link rel="preload" as="font" type="font/woff2" href="/fonts/barlow-condensed-700.woff2" crossorigin>',
  '<link rel="stylesheet" href="/fonts/ui.css">',
  '<link rel="stylesheet" href="/fonts/mono.css">',
  `<style>${style}</style>`,
].join("");

function shell(title, description, body) {
  return `<!doctype html><html lang="en"><head>${HEAD}<title>${esc(title)}</title><meta name="description" content="${esc(description)}"></head><body class="doc">${body}</body></html>`;
}

function loginPage(failed) {
  const body = `${topbar()}<form class="login" method="post" action="/verified/login">
<h1>Judges’ scorecard</h1>
<p class="lede">Enter the access code from the submission to see how WARGRAPH scored on the licensed League of Legends starter pack.</p>
<label>Access code<input name="code" type="password" autocomplete="current-password" required maxlength="256"></label>
${failed ? '<p class="error" role="alert">That access code doesn’t match.</p>' : ""}
<button type="submit">Sign in</button></form>`;
  return privateResponse(
    shell(
      "Sign in · WARGRAPH judges’ scorecard",
      "Judges and organizers sign in here to see how WARGRAPH scored on the licensed League of Legends starter pack.",
      body,
    ),
    401,
    "text/html; charset=utf-8",
  );
}

function notFoundPage(request) {
  const body = `${topbar()}<main class="notfound">
<h1>Page not found</h1>
<a class="cta" href="/">Return home</a></main>`;
  const html = shell("Page not found · WARGRAPH", "This WARGRAPH page does not exist.", body);
  return privateResponse(request.method === "HEAD" ? null : html, 404, "text/html; charset=utf-8");
}

function unavailablePage(request) {
  const body = `${topbar()}<main class="notfound">
<h1>Scorecard not ready</h1>
<p class="lede">You’re signed in, but the judges’ scorecard hasn’t been published here yet. Please try again in a little while.</p>
<a class="cta" href="/">Return home</a></main>`;
  const html = shell(
    "Scorecard not ready · WARGRAPH",
    "The WARGRAPH judges’ scorecard has not been published yet.",
    body,
  );
  return privateResponse(request.method === "HEAD" ? null : html, 503, "text/html; charset=utf-8");
}

const wantsHtml = (request) => (request.headers.get("Accept") ?? "").includes("text/html");

function cardHtml(card, lead) {
  const figures = card.figures.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join("");
  const limits = card.limits.map((l) => `<li>${esc(l)}</li>`).join("");
  return `<article class="receipt${lead ? " lead" : ""}" id="${esc(card.id)}" data-card="${esc(card.id)}">
<p class="kicker">${esc(card.kicker)}</p><h3>${esc(card.title)}</h3>
<div class="head"><b>${esc(card.headline.value)}</b><span>${esc(card.headline.label)}</span></div>
<dl>${figures}</dl><ul class="limits">${limits}</ul></article>`;
}

function receiptsPage(p) {
  const body = `${topbar()}<main class="rdoc">${scorecardHtml(p.scorecard)}
<section class="card" id="receipts"><h2>Release-floor receipts</h2>
<p class="note">${esc(p.cohort)}. Fixed cards from one frozen offline run. Counts are 25-wide bands and rates 5-point bands where a cohort is shown. No per-match rows, names or model weights are stored here.</p>
<div class="receipts">${p.cards.map((c, i) => cardHtml(c, i === 0)).join("")}</div></section>
<form class="signout" method="post" action="/verified/logout"><span>Shown to judges and organizers for this event only. Exact late-series receipts stay on your own machine: <code>uv --directory engine run --offline wargraph local --pack &lt;path&gt;</code>.</span><button type="submit">Sign out</button></form>
</main>`;
  return privateResponse(
    shell(
      "WARGRAPH — Judges’ scorecard",
      "How WARGRAPH scored on the licensed League of Legends starter pack, for judges and organizers.",
      body,
    ),
    200,
    "text/html; charset=utf-8",
  );
}

function parseStored(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return INVALID;
    throw error;
  }
}

async function loadPayload(env) {
  const text = await env.CARDS.get(CARDS_KEY);
  if (text === null) return null;
  const raw = parseStored(text);
  const projected = raw === INVALID ? INVALID : validPayload(raw);
  return projected === INVALID ? null : projected;
}

async function readCode(request) {
  if (!(request.headers.get("Content-Type") ?? "").startsWith("application/x-www-form-urlencoded")) return null;
  const text = await request.text();
  if (text.length === 0 || text.length > MAX_FORM || /%(?![0-9A-Fa-f]{2})/.test(text)) return null;
  const codes = new URLSearchParams(text).getAll("code");
  return codes.length === 1 && codes[0].length <= 256 ? codes[0] : null;
}

async function login(request, env, url) {
  if (request.method !== "POST") return (await signedIn(request, env)) ? redirect() : loginPage(false);
  if (!sameOrigin(request, url)) return json({ error: "cross_site" }, 403);
  const code = await readCode(request);
  if (code === null) return json({ error: "malformed_sign_in" }, 400);
  const ok = strongSecret(env) && (await equalsSecretly(env, "code", code, env.JUDGE_AUTH));
  return ok ? redirect({ "Set-Cookie": await sessionCookie(env) }) : loginPage(true);
}

function logout(request, url) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (!sameOrigin(request, url)) return json({ error: "cross_site" }, 403);
  return redirect({ "Set-Cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
}

async function handleProtected(request, env, url) {
  if (url.pathname === "/verified/login") return login(request, env, url);
  if (url.pathname === "/verified/logout") return logout(request, url);
  const isApi = url.pathname.startsWith("/api/");
  if (!(await signedIn(request, env))) {
    return isApi
      ? json({ error: "sign_in_required" }, 401, {
          "WWW-Authenticate": 'Basic realm="WARGRAPH judges", charset="UTF-8"',
        })
      : loginPage(false);
  }
  if (request.method !== "GET" && request.method !== "HEAD")
    return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  if (url.search) return json({ error: "not_found" }, 404);
  const match = CARD_PATH.exec(url.pathname);
  const known =
    ["/verified", "/api/verified/cards", "/api/verified/scorecard"].includes(url.pathname) ||
    (match && CARD_IDS.includes(match[1]));
  if (!known) return json({ error: "not_found" }, 404);
  const p = await loadPayload(env);
  if (!p)
    return url.pathname === "/verified" && wantsHtml(request)
      ? unavailablePage(request)
      : json({ error: "receipts_unavailable" }, 503);
  if (url.pathname === "/verified") return receiptsPage(p);
  if (url.pathname === "/api/verified/scorecard") return json(p.scorecard);
  if (match) return json(p.cards.find((c) => c.id === match[1]));
  return json({
    schema: p.schema,
    provenance: p.provenance,
    freeze_hash: p.freeze_hash,
    cohort: p.cohort,
    cards: p.cards,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/space") return space(request, env);
    if (PROTECTED.test(url.pathname)) return handleProtected(request, env, url);
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    const asset = await env.ASSETS.fetch(request);
    return asset.status === 404 ? notFoundPage(request) : asset;
  },
};
