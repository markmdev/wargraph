import { $ } from "./dom.ts";
import { buildDossier, type Dossier } from "./dossier.ts";
import { ICON } from "./svg.ts";
import type { DeskView } from "./view.ts";

let built: Dossier | null = null;

const dialog = () => $<HTMLDialogElement>("dialog.dossier");

function fill(view: DeskView) {
  built = buildDossier(view.room, view.current, view.lines.filter((line) => line !== view.current));
  $(".dossier-body").innerHTML = built.body;
}

function empty() {
  built = null;
  $(".dossier-body").innerHTML = "";
}

export function openDossier(view: DeskView) {
  fill(view);
  dialog().showModal();
}

export function closeDossier() {
  if (dialog().open) dialog().close();
}

export function mountDossier(view: () => DeskView, exported: (ms: number) => void) {
  $("#app").insertAdjacentHTML(
    "beforeend",
    `<dialog class="dossier" data-testid="dossier" aria-label="Prep dossier">
      <header class="dossier-bar">
        <h2>Prep dossier</h2>
        <div class="dossier-actions"><button type="button" class="btn small" data-action="print">Print</button><button type="button" class="btn small primary" data-action="download">Download</button><button type="button" class="icon-btn" data-action="close" aria-label="Close dossier">${ICON.close}</button></div>
      </header>
      <div class="dossier-body"></div>
    </dialog>`,
  );
  const sheet = dialog();
  sheet.addEventListener("close", empty);
  window.addEventListener("beforeprint", () => fill(view()));
  window.addEventListener("afterprint", () => {
    if (!sheet.open) empty();
  });
  sheet.addEventListener("click", (ev) => {
    const action = (ev.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
    if (ev.target === sheet || action === "close") sheet.close();
    if (action === "print") window.print();
    if (action === "download" && built) {
      const t0 = performance.now();
      const url = URL.createObjectURL(new Blob([built.document], { type: "text/html" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = built.filename;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      exported(performance.now() - t0);
    }
  });
}
