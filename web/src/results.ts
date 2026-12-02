import data from "./data/results.json";
import { scorecardHtml, topbar, type Scorecard } from "./scorecard.ts";

const card = data as Scorecard;

const reproduce = `
    <div class="two">
      <section class="card" id="judges">
        <h2>Judge receipts</h2>
        <p class="lede">The scorecard from the one offline run on the licensed LoL starter pack, the full gate ledger and the six release-floor cards are for judges and organizers only.</p>
        <a class="cta" href="/verified">Judge receipts sign-in → /verified</a>
      </section>
      <section class="card" id="reproduce">
        <h2>Run it on your own pack</h2>
        <p class="note">With your own copy of the LoL starter pack, everything runs offline on your machine:</p>
        <pre><code>cd engine
uv run --offline python day1_diagnostic.py --pack &lt;path&gt; --out &lt;private dir&gt;
uv run --offline wargraph local --pack &lt;path&gt;</code></pre>
        <p class="note">The first command prints only the allowlisted gate summary. The second opens late-series receipts on 127.0.0.1 only and keeps them in memory. No pack? <code>uv run --offline wargraph synthetic --out ../out/synthetic-pack</code> writes the invented pack this page uses.</p>
      </section>
    </div>`;

document.querySelector("#results")!.innerHTML = `${topbar("results", "Synthetic demo run")}
  <main class="rdoc">
    <section class="judge-cta"><p>The scorecard from the one offline run on the licensed LoL starter pack is for judges and organizers.</p><a class="cta" href="/verified">Judge receipts sign-in → /verified</a></section>
    ${scorecardHtml(card)}${reproduce}
    <footer class="rfoot">WARGRAPH · Invented teams, champions and data on every public page · No Riot assets · Real-pack results are for judges only</footer>
  </main>`;
document.documentElement.dataset.ready = "true";
