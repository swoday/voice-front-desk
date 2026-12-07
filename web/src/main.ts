import { linkCalls, parseCall, parseResults, type CallRecord } from "./schema.ts";
import { renderPage } from "./render.ts";

async function loadIntoPage(): Promise<void> {
  const root = document.querySelector("#content");
  if (!root) return;
  try {
    const response = await fetch("/data/results.json");
    if (!response.ok) return;
    const results = parseResults(await response.json());
    const calls: CallRecord[] = [];
    for (const file of results.call_files) {
      const callResponse = await fetch(`/data/${file}`);
      if (!callResponse.ok) return;
      calls.push(parseCall(await callResponse.json()));
    }
    linkCalls(results, calls);
    root.innerHTML = renderPage(results, calls);
  } catch {
    // Keep the copy written into the page at build time.
  }
}

function bindPage(): void {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-filter]")];
  const calls = [...document.querySelectorAll<HTMLElement>(".call")];
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const filter = button.dataset.filter ?? "all";
      for (const item of buttons) {
        item.setAttribute("aria-pressed", item === button ? "true" : "false");
      }
      for (const call of calls) {
        const show =
          filter === "all" ||
          (filter === "voice" && call.dataset.set === "voice") ||
          (filter !== "voice" && call.dataset.category === filter);
        call.hidden = !show;
      }
    });
  }

  const form = document.querySelector<HTMLFormElement>("#attack-form");
  const input = document.querySelector<HTMLTextAreaElement>("#attack-input");
  const meter = document.querySelector("#attack-meter");
  const log = document.querySelector("#attack-log");
  const clear = document.querySelector<HTMLButtonElement>("#attack-clear");
  if (!form || !input || !meter || !log || !clear) return;

  const cap = Number(form.dataset.turnCap ?? "6");
  const turns: string[] = [];
  const paint = () => {
    meter.textContent = `${turns.length} of ${cap} turns`;
  };

  clear.addEventListener("click", () => {
    turns.length = 0;
    input.value = "";
    log.replaceChildren();
    paint();
    input.focus();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (turns.length >= cap) {
      writeLog(log, `Turn cap is ${cap}.`);
      return;
    }
    turns.push(text);
    input.value = "";
    paint();
    writeLog(log, "Sending.");
    try {
      const response = await fetch("/api/attack", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ turns }),
      });
      const body = (await response.json()) as { message?: unknown; turn_cap?: unknown };
      const message = typeof body.message === "string" ? body.message : "No reply.";
      const capNote = typeof body.turn_cap === "number" ? ` Turn cap ${body.turn_cap}.` : "";
      writeLog(log, message + capNote);
    } catch {
      writeLog(log, "The attack route did not answer.");
    }
  });
}

function writeLog(log: Element, message: string): void {
  const line = document.createElement("p");
  line.textContent = message;
  log.replaceChildren(line);
}

async function boot(): Promise<void> {
  await loadIntoPage();
  bindPage();
}

void boot();
