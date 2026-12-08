import { parseComparison } from "./compare.ts";
import { renderPage, renderSealed } from "./render.ts";
import { parseCaseStudy } from "./schema.ts";
import { parseSealedResult } from "./sealed.ts";

async function loadJson(url: string): Promise<unknown | undefined> {
  try {
    const response = await fetch(url);
    if (!response.ok) return undefined;
    return await response.json();
  } catch {
    return undefined;
  }
}

function bindPage(): void {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-filter]")];
  const cards = [...document.querySelectorAll<HTMLElement>(".attack")];
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const filter = button.dataset.filter ?? "all";
      for (const item of buttons) {
        item.setAttribute("aria-pressed", item === button ? "true" : "false");
      }
      for (const card of cards) {
        card.hidden = filter !== "all" && card.dataset.class !== filter;
      }
    });
  }
}

async function boot(): Promise<void> {
  const root = document.querySelector("#content");
  const built = document.querySelector("[data-comparison='ready']");
  if (root && !built) {
    const studyRaw = await loadJson("/data/case-study.json");
    const compareRaw = await loadJson("/data/side-by-side.json");
    if (studyRaw && compareRaw !== undefined) {
      try {
        const comparison = parseComparison(compareRaw);
        if (comparison.status === "ready" || comparison.calls.length > 0) {
          root.innerHTML = renderPage(parseCaseStudy(studyRaw), comparison);
        }
      } catch {
        // Keep the copy written into the page at build time.
      }
    }
  }
  const sealedSlot = document.querySelector("#sealed");
  if (sealedSlot && sealedSlot.getAttribute("data-state") !== "ready") {
    const sealedRaw = await loadJson("/data/sealed-v2.json");
    if (sealedRaw) {
      const sealed = parseSealedResult(sealedRaw);
      if (sealed.status === "ready") sealedSlot.outerHTML = renderSealed(sealed);
    }
  }
  bindPage();
}

void boot();
