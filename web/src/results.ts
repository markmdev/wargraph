import data from "./data/results.json";
import { esc, scorecardHtml, topbar, type Scorecard } from "./scorecard.ts";

const card = data as Scorecard;
const REPO = "https://github.com/markmdev/wargraph.git";

const TRY_IT = [
  `git clone ${REPO} && cd wargraph`,
  "uv --directory engine sync",
  "uv --directory engine run --offline wargraph synthetic --out ../out/synthetic-pack",
  "uv --directory engine run --offline wargraph demo --out ../out/results.json",
  "uv --directory engine run --offline wargraph local --pack ../out/synthetic-pack",
].join("\n");

const OWN_PACK = "uv --directory engine run --offline wargraph local --pack <absolute pack path>";

const block = (id: string, text: string) =>
  `<div class="copyblock"><pre id="${id}"><code>${esc(text)}</code></pre><button type="button" class="copy" data-copy="${id}">Copy</button></div>`;

const reproduce = `
    <section class="card" id="reproduce">
      <h2>Reproduce this page</h2>
      <p class="note">From an empty folder, with git and uv installed. Everything runs offline on invented data, in about a minute.</p>
      ${block("try-it", TRY_IT)}
      <p class="note"><code>demo</code> rebuilds this exact scorecard, frozen at <code>${esc(card.freeze_hash)}</code>. <code>local</code> opens the Fearless sparring view on 127.0.0.1 only, labelled “Synthetic pack — invented series”.</p>
    </section>
    <section class="card" id="own-pack">
      <h2>Run it on your own pack</h2>
      <p class="note">With your own authorized copy of the LoL starter pack, the same command opens late-series receipts and sparring on your machine, labelled “Local pack”. It listens on 127.0.0.1 only and keeps everything in memory.</p>
      ${block("own-pack-cmds", OWN_PACK)}
    </section>`;

const root = document.querySelector("#results")!;
root.innerHTML = `${topbar("results")}
  <main class="rdoc">
    ${scorecardHtml(card)}${reproduce}
    <footer class="rfoot">
      <p>Every public page runs on invented leagues, teams, champions and games.</p>
      <nav aria-label="Footer"><a href="/">Draft desk</a><a href="/verified">Judges</a></nav>
    </footer>
  </main>`;

root.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-copy]");
  if (!button) return;
  const text = document.getElementById(button.dataset.copy!)!.textContent!;
  navigator.clipboard.writeText(text).then(
    () => (button.textContent = "Copied"),
    () => (button.textContent = "Select and copy"),
  );
});
document.documentElement.dataset.ready = "true";
