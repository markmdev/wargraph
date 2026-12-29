export const style = String.raw`:root {
  --bg: #0c0c0c;
  --panel: #151515;
  --panel-2: #1d1d1d;
  --line: #242424;
  --line-2: #333333;
  --text: #f5f5f5;
  --text-2: #b2b2b2;
  --text-3: #828282;
  --us: #f5f5f5;
  --them: #f0465a;
  --call: #3ecf8e;
  --thin: #f2b33d;
  --blue: #4f8cff;
  --red: #f0465a;
  --font: "Hanken Grotesk", system-ui, -apple-system, "Segoe UI", sans-serif;
  --display: "Barlow Condensed", "Arial Narrow", "Roboto Condensed", sans-serif;
  --mono: "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace;
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --press: 140ms var(--ease-out);
}

* {
  box-sizing: border-box;
}

body.doc {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 14px/1.5 var(--font);
  -webkit-font-smoothing: antialiased;
}

h1,
h2,
h3,
p,
ul,
dl,
dd {
  margin: 0;
}

ul {
  padding: 0;
  list-style: none;
}

a {
  color: inherit;
}

a:focus-visible,
button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}

code {
  font: 500 12.5px/1 var(--mono);
  color: var(--text);
  background: var(--panel-2);
  border: 1px solid var(--line-2);
  border-radius: 4px;
  padding: 2px 5px;
}

.rtop {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 22px;
  height: 52px;
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
  background: rgba(12, 12, 12, 0.92);
  backdrop-filter: blur(8px);
}

.rtop .brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 44px;
  min-height: 44px;
  text-decoration: none;
  font: 700 22px/1 var(--display);
  letter-spacing: 0.06em;
}

.rdoc {
  max-width: 828px;
  margin: 0 auto;
  padding: 40px 24px 48px;
  display: grid;
}

.kicker {
  font: 600 13px/1 var(--font);
  color: var(--text-3);
}

.hero {
  padding-bottom: 32px;
}

.hero .cta {
  margin-top: 18px;
}

.hero h1 {
  margin: 0 0 12px;
  font-size: 30px;
  line-height: 1.15;
  letter-spacing: -0.02em;
  font-weight: 650;
}

.hero .kicker + h1 {
  margin-top: 10px;
}

.summary {
  font-size: 14.5px;
  color: var(--text-2);
}

.hero .summary {
  margin-top: 20px;
}

.summary b {
  margin-right: 6px;
  font-weight: 650;
  color: var(--text);
}

.verdict {
  display: flex;
  gap: 14px;
  align-items: baseline;
  flex-wrap: wrap;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  font-size: 14px;
  color: var(--text-2);
}

.verdict b {
  font: 700 13px/1 var(--font);
}

.verdict.nogo {
  border-color: rgba(242, 179, 61, 0.6);
  background: rgba(242, 179, 61, 0.07);
}

.verdict.nogo b {
  color: var(--thin);
}

.verdict.go b {
  color: var(--call);
}

.verdict strong {
  color: var(--text);
}

.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px 20px;
  margin: 16px 0;
}

.kpis div {
  display: grid;
  align-content: start;
  gap: 4px;
  padding-left: 14px;
  border-left: 1px solid var(--line-2);
}

.kpis b {
  font: 700 32px/1 var(--display);
  color: var(--us);
  font-variant-numeric: tabular-nums;
}

.kpis span {
  font-size: 13px;
  color: var(--text);
}

.kpis small {
  font: 500 12px/1.3 var(--font);
  color: var(--text-3);
}

.lede {
  color: var(--text);
  font-size: 16px;
}

.engine {
  margin-top: 10px;
  color: var(--text-2);
  font-size: 14px;
}

.card {
  padding: 28px 0 32px;
  border-top: 1px solid var(--line);
  display: grid;
  gap: 14px;
  align-content: start;
  min-width: 0;
}

.card h2 {
  font: 650 18px/1.25 var(--font);
  letter-spacing: -0.01em;
}

.splitbar {
  display: flex;
  gap: 3px;
  height: 40px;
  font: 500 12px/1 var(--font);
}

.splitbar span {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border-radius: 4px;
  white-space: nowrap;
  overflow: hidden;
  min-width: 0;
}

.splitbar b {
  font-size: 14px;
}

.s-train {
  background: #1d1d1d;
  color: var(--text-2);
}

.s-dev {
  background: #272727;
  color: var(--text-2);
}

.s-hold {
  background: rgba(245, 245, 245, 0.18);
  color: var(--us);
  box-shadow: inset 0 0 0 1px rgba(245, 245, 245, 0.55);
}

.s-pro {
  background: rgba(242, 179, 61, 0.12);
  color: var(--thin);
}

.facts {
  display: grid;
  gap: 7px;
}

.facts div {
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
  gap: 12px;
  font-size: 13.5px;
}

.facts dt {
  font: 500 12px/1.6 var(--font);
  color: var(--text-3);
}

.facts dd {
  color: var(--text-2);
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

th {
  text-align: left;
  font: 600 11px/1.3 var(--font);
  color: var(--text-3);
  padding: 6px 8px;
  border-bottom: 1px solid var(--line-2);
}

td {
  padding: 8px;
  border-bottom: 1px solid var(--line);
  color: var(--text-2);
  vertical-align: top;
}

td b {
  color: var(--text);
  font: 600 15px/1.3 var(--display);
  font-variant-numeric: tabular-nums;
}

td small {
  display: block;
  color: var(--text-3);
  font: 500 11.5px/1.4 var(--font);
}

tr.ood td:first-child {
  color: var(--thin);
}

tr.miss td b {
  color: var(--them);
}

.miss-note {
  padding: 10px 12px;
  border: 1px solid rgba(240, 70, 90, 0.45);
  border-radius: 6px;
  background: rgba(240, 70, 90, 0.07);
  font-size: 13.5px;
  color: var(--text-2);
}

.miss-note b {
  color: var(--them);
}

.note {
  font-size: 13px;
  color: var(--text-3);
}

.hbars {
  display: grid;
  gap: 8px;
}

.hbars li {
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr) 64px 56px;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--text-2);
}

.ht {
  height: 10px;
  border-radius: 5px;
  background: #1d1d1d;
  overflow: hidden;
}

.ht i {
  display: block;
  height: 100%;
  border-radius: 5px;
  background: var(--text-3);
}

.hbars li:first-child .ht i,
#policy .hbars li.hot .ht i {
  background: var(--us);
}

#depth .hbars li .ht i {
  background: #4d4d4d;
}

#depth .hbars li.hot .ht i {
  background: var(--thin);
}

.hbars b {
  font: 700 16px/1 var(--display);
  color: var(--text);
  text-align: right;
}

.hbars em {
  font: 500 11.5px/1 var(--font);
  font-style: normal;
  color: var(--text-3);
}

#depth .hbars li.hot b,
#depth .hbars li.hot em {
  color: var(--thin);
}

.bigstat {
  display: flex;
  gap: 16px;
  align-items: center;
}

.bigstat b {
  font: 700 48px/1 var(--display);
  color: var(--us);
}

.bigstat span {
  color: var(--text-2);
  font-size: 13.5px;
}

.gates td:nth-child(2),
.gates td:nth-child(3) {
  font: 600 15px/1.3 var(--display);
  font-variant-numeric: tabular-nums;
  font-size: 12.5px;
  white-space: nowrap;
}

.gates tr.fail td {
  background: rgba(242, 179, 61, 0.07);
  color: var(--text);
}

.pill {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 4px;
  font: 700 11px/1 var(--font);
}

.pill.no {
  color: var(--thin);
  background: rgba(242, 179, 61, 0.14);
}

.plain {
  display: grid;
  gap: 5px 24px;
  font-size: 13px;
  color: var(--text-2);
}

.plain.two-up {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.misses {
  display: grid;
  gap: 6px;
  font-size: 13.5px;
  color: var(--text);
}

.misses li {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.rules {
  display: grid;
  gap: 6px;
  font-size: 13px;
  color: var(--text-2);
  padding-left: 16px;
  list-style: disc;
}

.cols {
  display: grid;
  gap: 18px;
}

.cols h3 {
  font-size: 14px;
  margin-bottom: 6px;
}

.cols p {
  font-size: 13.5px;
  color: var(--text-2);
}

@media (max-width: 600px) {
  .rtop {
    gap: 6px;
    padding: 0 10px;
  }
  .rtop .brand {
    gap: 7px;
    font-size: 20px;
  }
  .lede {
    font-size: 15px;
  }
  .rdoc {
    padding: 24px 14px 36px;
  }
  .kpis {
    grid-template-columns: 1fr 1fr;
  }
  .hero h1 {
    font-size: 22px;
  }
  .kpis b {
    font-size: 21px;
  }
  .card {
    padding: 22px 0 24px;
  }
  .facts div {
    grid-template-columns: 1fr;
    gap: 0;
  }
  .hbars li {
    grid-template-columns: 112px minmax(0, 1fr) 52px;
  }
  .hbars em {
    display: none;
  }
  .plain.two-up {
    grid-template-columns: 1fr;
  }
  .splitbar {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    height: auto;
    font-size: 11px;
  }
  .splitbar span {
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 8px;
    white-space: normal;
  }
  table {
    font-size: 12px;
  }
  th,
  td {
    padding: 6px 4px;
  }
  #policy table th:nth-child(2),
  #policy table td:nth-child(2),
  #macro table th:nth-child(2),
  #macro table td:nth-child(2) {
    display: none;
  }
}

.verdict.nogo {
  color: var(--thin);
  font: 600 13.5px/1.4 var(--font);
}

.verdict.go {
  color: var(--call);
  font: 600 13.5px/1.4 var(--font);
}

.cta {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 16px;
  border-radius: 6px;
  background: var(--us);
  color: #0c0c0c;
  font: 650 14px/1 var(--font);
  text-decoration: none;
  transition: background-color var(--press), transform var(--press);
}

pre {
  margin: 0;
  padding: 12px 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border: 1px solid var(--line-2);
  border-radius: 6px;
  background: var(--panel-2);
}

pre code {
  padding: 0;
  border: 0;
  background: none;
  font-size: 12.5px;
  line-height: 1.6;
}

.receipts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.receipt {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel);
  padding: 18px 20px;
  display: grid;
  gap: 12px;
  align-content: start;
  min-width: 0;
}

.receipt.lead {
  grid-column: 1 / -1;
  border-color: rgba(245, 245, 245, 0.45);
}

.receipt h3 {
  font-size: 16px;
  line-height: 1.3;
  font-weight: 620;
}

.receipt .head {
  display: flex;
  gap: 14px;
  align-items: baseline;
  flex-wrap: wrap;
}

.receipt .head b {
  font: 700 32px/1 var(--display);
  color: var(--us);
  font-variant-numeric: tabular-nums;
}

.receipt .head span {
  color: var(--text-2);
  font-size: 13px;
}

.receipt dl {
  display: grid;
  gap: 6px;
}

.receipt dl div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 14px;
  border-bottom: 1px solid var(--line);
  padding-bottom: 6px;
  font-size: 13px;
}

.receipt dt {
  color: var(--text-2);
}

.receipt dd {
  font: 600 16px/1.3 var(--display);
  text-align: right;
}

.limits {
  display: grid;
  gap: 5px;
  font-size: 12.5px;
  color: var(--text-3);
}

.limits li {
  position: relative;
  padding-left: 14px;
}

.limits li::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0.65em;
  width: 6px;
  height: 1px;
  background: var(--thin);
}

.signout {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
  color: var(--text-3);
  font-size: 12.5px;
}

.signout button {
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--line-2);
  border-radius: 6px;
  background: var(--panel-2);
  color: var(--text);
  font: 500 13px/1 var(--font);
  cursor: pointer;
}

.login {
  max-width: 420px;
  margin: 12vh auto;
  padding: 28px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--panel);
  display: grid;
  gap: 14px;
}

.login h1 {
  font-size: 24px;
  line-height: 1.15;
  letter-spacing: -0.01em;
}

.login .lede {
  color: var(--text-2);
  font-size: 14.5px;
}

.login label {
  display: grid;
  gap: 6px;
  font-size: 13px;
  color: var(--text-2);
}

.login input {
  height: 44px;
  border-radius: 6px;
  border: 1px solid var(--line-2);
  background: var(--bg);
  color: var(--text);
  padding: 0 12px;
  font: 15px var(--mono);
}

.login button {
  height: 46px;
  border: 0;
  border-radius: 6px;
  background: var(--us);
  color: #0c0c0c;
  font: 650 15px/1 var(--font);
  cursor: pointer;
  transition: background-color var(--press), transform var(--press);
}

.error {
  color: var(--thin);
  font-size: 13px;
}

@media (max-width: 900px) {
  .receipts {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .receipt {
    padding: 14px 12px;
  }
  .receipt .head b {
    font-size: 21px;
  }
  .login {
    margin: 6vh 14px;
    padding: 20px;
  }
}

.copyblock {
  position: relative;
}

.copyblock pre {
  padding-right: 76px;
}

.copy {
  position: absolute;
  top: 6px;
  right: 6px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--line-2);
  border-radius: 6px;
  background: var(--panel);
  color: var(--text);
  font: 600 12px/1 var(--font);
  cursor: pointer;
  transition: background-color var(--press), transform var(--press);
}

.notfound {
  max-width: 560px;
  margin: 0 auto;
  padding: 16vh 24px 48px;
  display: grid;
  gap: 24px;
  justify-items: start;
}

.notfound h1 {
  font: 700 64px/0.95 var(--display);
  letter-spacing: 0.01em;
}

.notfound .lede {
  margin-top: -8px;
  max-width: 46ch;
  font-size: 16px;
  line-height: 1.5;
  color: var(--text-2);
}

.cta:active,
.copy:active,
.login button:active,
.signout button:active {
  transform: scale(0.97);
}

@media (hover: hover) {
  .cta:hover,
  .login button:hover {
    background: #d9d9d9;
  }
  .copy:hover,
  .signout button:hover {
    background: #272727;
  }
}

@media (max-width: 600px) {
  .copyblock pre {
    padding-right: 14px;
    padding-bottom: 58px;
  }
  .copy {
    top: auto;
    bottom: 7px;
    min-height: 44px;
  }
  .notfound {
    padding: 12vh 14px 36px;
  }
  .notfound h1 {
    font-size: 48px;
  }
}

@media (max-width: 379px) {
  .rtop .brand span {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition-duration: 0.01ms !important;
  }
}

details.card {
  padding: 0;
  gap: 0;
}

details.card[open] {
  padding-bottom: 28px;
}

details.card::details-content {
  display: grid;
  gap: 14px;
}

.card summary {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 52px;
  border-radius: 6px;
  cursor: pointer;
  list-style: none;
}

.card summary::-webkit-details-marker {
  display: none;
}

.card summary h2 {
  font-size: 16px;
}

.card summary span {
  margin-left: auto;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  color: var(--text-2);
}

.card summary::after {
  content: "";
  width: 7px;
  height: 7px;
  margin: -4px 4px 0 4px;
  border: solid var(--text-3);
  border-width: 0 1.6px 1.6px 0;
  transform: rotate(45deg);
  flex: none;
}

.card[open] summary::after {
  margin-top: 4px;
  transform: rotate(-135deg);
}

.card summary:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}
`;
