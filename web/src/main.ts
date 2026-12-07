import { parseCaseStudy } from "./schema.ts";
import { renderPage } from "./render.ts";

async function loadIntoPage(): Promise<void> {
  const root = document.querySelector("#content");
  if (!root) return;
  try {
    const response = await fetch("/data/case-study.json");
    if (!response.ok) return;
    const study = parseCaseStudy(await response.json());
    root.innerHTML = renderPage(study);
  } catch {
    // Keep the copy written into the page at build time.
  }
}

function bindPage(): void {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-filter]")];
  const cards = [...document.querySelectorAll<HTMLElement>(".example")];
  const groups = [...document.querySelectorAll<HTMLElement>(".class-block")];
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const filter = button.dataset.filter ?? "all";
      for (const item of buttons) {
        item.setAttribute("aria-pressed", item === button ? "true" : "false");
      }
      for (const card of cards) {
        const fixed = card.dataset.fixed === "true";
        card.hidden = filter === "open" ? fixed : filter === "fixed" ? !fixed : false;
      }
      for (const group of groups) {
        const visible = [...group.querySelectorAll<HTMLElement>(".example")].some((card) => !card.hidden);
        group.hidden = !visible;
      }
    });
  }
}

async function boot(): Promise<void> {
  await loadIntoPage();
  bindPage();
}

void boot();
