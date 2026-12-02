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

const OWN_PACK = [
  "uv --directory engine run --offline python day1_diagnostic.py --pack <absolute pack path> --out <private dir>",
  "uv --directory engine run --offline wargraph local --pack <absolute pack path>",
].join("\n");

const block = (id: string, text: string) =>
  `<div class="copyblock"><pre id="${id}"><code>${esc(text)}</code></pre><button type="button" class="copy" data-copy="${id}">Copy</button></div>`;

const reproduce = `
    <div class="two">
      <section class="card" id="reproduce">
        <h2>Reproduce this page</h2>
        <p class="note">From an empty folder, with git and uv installed. Everything runs offline on invented data, in about a minute.</p>
        ${block("try-it", TRY_IT)}
        <p class="note"><code>demo</code> rebuilds this exact scorecard. <code>local</code> opens the Fearless sparring view on 127.0.0.1 only, labelled “Synthetic pack — invented series”.</p>
      </section>
      <section class="card" id="own-pack">
        <h2>Run it on your own pack</h2>
        <p class="note">With your own authorized copy of the LoL starter pack, the same two commands run the judged pipeline and the local sparring view on your machine. Nothing leaves it.</p>
        ${block("own-pack-cmds", OWN_PACK)}
        <p class="note">The first command prints only the allowlisted gate summary. The second serves late-series receipts and sparring on 127.0.0.1, labelled “Local pack”, and keeps them in memory.</p>
      </section>
    </div>
    <section class="card" id="judges">
      <h2>Judge receipts</h2>
      <p class="lede">The scorecard from the one offline run on the licensed LoL starter pack, its full gate ledger and the six release-floor cards are for judges and organizers only.</p>
      <a class="cta" href="/verified">Judge receipts sign-in → /verified</a>
    </section>`;

const root = document.querySelector("#results")!;
root.innerHTML = `${topbar("results", "Synthetic self-test")}
  <main class="rdoc">
    <section class="judge-cta"><p>The real-pack scorecard is for judges and organizers. Everything on this page is an invented-pack self-test.</p><a class="cta" href="/verified">Judge receipts sign-in → /verified</a></section>
    ${scorecardHtml(card)}${reproduce}
    <footer class="rfoot">WARGRAPH · Invented leagues, teams, champions and data on every public page · No Riot assets · Real-pack results are for judges only</footer>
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
