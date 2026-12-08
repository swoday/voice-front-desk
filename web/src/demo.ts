import { CALLS } from "./calls.js";

interface Turn {
  caller: string;
  reply: string;
  action: string;
  intent: string;
  identity: "unverified" | "verified";
  identity_name: string | null;
  outcome: string;
  outcome_label: string;
  reason: string;
}

interface Slot {
  id: string;
  name: string;
  time: string;
  spaces: number;
  mine: boolean;
  booking_id: string | null;
}

interface Day {
  date: string;
  label: string;
  slots: Slot[];
}

interface Payload {
  ok?: boolean;
  mode?: string;
  message?: string;
  reason?: string;
  outcome?: string;
  outcome_label?: string;
  session_token?: string;
  restarted?: boolean;
  turns?: Turn[];
  usage?: { turns: number; cap: number };
  diary?: { caller: string | null; days: Day[] };
}

interface RecEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface Rec {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

let token: string | null = null;
let busy = false;
let fromMic = false;
let recognition: Rec | null = null;

const transcript = document.querySelector<HTMLElement>("#transcript");
const decisions = document.querySelector<HTMLOListElement>("#decisions");
const diary = document.querySelector<HTMLElement>("#diary");
const badge = document.querySelector<HTMLElement>("#mode-badge");
const usage = document.querySelector<HTMLElement>("#usage");
const callerNote = document.querySelector<HTMLElement>("#diary-caller");
const line = document.querySelector<HTMLInputElement>("#line");
const mic = document.querySelector<HTMLButtonElement>("#mic");
const voiceNote = document.querySelector<HTMLElement>("#voice-note");

function shortName(name: string): string {
  if (name.startsWith("HYROX")) return "HYROX";
  if (name.startsWith("Strength")) return "Strength";
  if (name.startsWith("Personal")) return "PT 1:1";
  if (name.startsWith("Intro")) return "Intro";
  return name;
}

function setMode(mode: string | undefined): void {
  if (!badge) return;
  const live = mode === "live";
  badge.textContent = live ? "Live Grok" : "Local planner";
  badge.dataset.mode = live ? "live" : "local";
}

function setUsage(value: { turns: number; cap: number } | undefined): void {
  if (!usage || !value) return;
  usage.textContent = `${value.turns} of ${value.cap} turns`;
}

function setBusy(value: boolean): void {
  busy = value;
  document.body.classList.toggle("is-busy", value);
}

function bubble(kind: "caller" | "desk" | "note", text: string): void {
  if (!transcript) return;
  const row = document.createElement("p");
  row.className = `bubble ${kind}`;
  if (kind !== "note") {
    const who = document.createElement("span");
    who.className = "who";
    who.textContent = kind === "caller" ? "You" : "Desk";
    const say = document.createElement("span");
    say.className = "say";
    say.textContent = text;
    row.append(who, say);
  } else {
    row.textContent = text;
  }
  transcript.append(row);
  transcript.scrollTop = transcript.scrollHeight;
}

function identityLine(turn: Turn): string {
  if (turn.identity === "verified" && turn.identity_name) return `Verified as ${turn.identity_name}`;
  return "Unverified";
}

function showDecision(turn: Turn): void {
  if (!decisions) return;
  decisions.querySelector(".empty")?.remove();
  for (const item of decisions.querySelectorAll<HTMLElement>("[data-decision='latest']")) {
    delete item.dataset.decision;
  }
  const row = document.createElement("li");
  row.dataset.outcome = turn.outcome;
  row.dataset.decision = "latest";
  const top = document.createElement("div");
  top.className = "decision-top";
  const pill = document.createElement("span");
  pill.className = `pill pill-${turn.outcome}`;
  pill.textContent = turn.outcome_label;
  const action = document.createElement("span");
  action.className = "action";
  action.textContent = turn.action;
  top.append(pill, action);
  const who = document.createElement("p");
  who.className = "who-line";
  who.textContent = identityLine(turn);
  row.append(top, who);
  if (turn.reason) {
    const why = document.createElement("p");
    why.className = "why";
    why.textContent = turn.reason;
    row.append(why);
  }
  decisions.append(row);
  row.scrollIntoView({ block: "nearest" });
}

function showDiary(payload: Payload["diary"]): void {
  if (!diary || !payload) return;
  diary.replaceChildren();
  diary.setAttribute("aria-busy", "false");
  if (callerNote) {
    callerNote.textContent = payload.caller
      ? `Verified as ${payload.caller}. Yours is marked on the week.`
      : "Fixture week. No caller verified yet.";
  }
  for (const day of payload.days) {
    const card = document.createElement("article");
    card.className = "day";
    const title = document.createElement("h3");
    title.textContent = day.label;
    card.append(title);
    for (const slot of day.slots) {
      const row = document.createElement("div");
      row.className = slot.mine ? "slot mine" : "slot";
      const time = document.createElement("span");
      time.className = "time";
      time.textContent = slot.time;
      const name = document.createElement("span");
      name.className = "class-name";
      name.textContent = shortName(slot.name);
      name.title = slot.name;
      const spaces = document.createElement("span");
      spaces.className = "spaces";
      spaces.textContent = slot.mine ? "Yours" : slot.spaces === 0 ? "Full" : `${slot.spaces} left`;
      row.append(time, name, spaces);
      card.append(row);
    }
    diary.append(card);
  }
}

async function post(body: Record<string, unknown>): Promise<Payload> {
  const response = await fetch("/api/desk", {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ ...body, session_token: token }),
  });
  const data = (await response.json()) as Payload;
  if (data.session_token) token = data.session_token;
  return data;
}

function apply(data: Payload, spoken: boolean): void {
  setMode(data.mode);
  setUsage(data.usage);
  if (data.restarted) bubble("note", "This caller started again. The diary is the fixture.");
  const turns = data.turns ?? [];
  if (!turns.length && data.ok === false) {
    showDecision({
      caller: "",
      reply: data.message ?? "",
      action: "Stop",
      intent: "stop",
      identity: "unverified",
      identity_name: null,
      outcome: "refused",
      outcome_label: data.outcome_label ?? "Refused",
      reason: data.reason || data.message || "The desk did not take that.",
    });
    return;
  }
  for (const turn of turns) {
    if (turn.reply) bubble("desk", turn.reply);
    showDecision(turn);
    if (spoken && turn.reply) speak(turn.reply);
  }
  showDiary(data.diary);
}

async function sendLine(text: string, spoken: boolean, held = false): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed || (busy && !held)) return;
  if (!held) setBusy(true);
  bubble("caller", trimmed);
  try {
    const data = await post({ text: trimmed });
    apply(data, spoken);
  } catch {
    showDecision({
      caller: trimmed,
      reply: "",
      action: "Stop",
      intent: "stop",
      identity: "unverified",
      identity_name: null,
      outcome: "refused",
      outcome_label: "Refused",
      reason: "The desk did not answer. Nothing has been changed.",
    });
  } finally {
    if (!held) setBusy(false);
  }
}

async function runCall(id: string): Promise<void> {
  const call = CALLS.find((row) => row.id === id);
  if (!call || busy) return;
  setBusy(true);
  try {
    for (const text of call.lines) {
      await sendLine(text, false, true);
      await wait(280);
    }
  } finally {
    setBusy(false);
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function speechCtor(): (new () => Rec) | null {
  const host = window as unknown as {
    SpeechRecognition?: new () => Rec;
    webkitSpeechRecognition?: new () => Rec;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

function speak(text: string): void {
  if (!fromMic || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "en-GB";
  window.speechSynthesis.speak(utter);
}

function setMic(listening: boolean): void {
  if (!mic) return;
  mic.setAttribute("aria-pressed", listening ? "true" : "false");
  mic.textContent = listening ? "Listening" : "Mic";
}

function listen(): void {
  const Ctor = speechCtor();
  if (!Ctor) {
    if (voiceNote) voiceNote.textContent = "This browser has no speech recognition. You can still type.";
    return;
  }
  if (recognition) recognition.stop();
  const rec = new Ctor();
  recognition = rec;
  rec.lang = "en-GB";
  rec.interimResults = false;
  rec.continuous = false;
  rec.onresult = (event) => {
    const said = event.results[0]?.[0]?.transcript?.trim() ?? "";
    if (line) line.value = said;
    fromMic = true;
    void sendLine(said, true).finally(() => {
      fromMic = false;
    });
  };
  rec.onerror = () => setMic(false);
  rec.onend = () => setMic(false);
  setMic(true);
  try {
    rec.start();
  } catch {
    setMic(false);
  }
}

async function boot(): Promise<void> {
  try {
    const response = await fetch("/api/desk", { credentials: "same-origin" });
    const data = (await response.json()) as Payload;
    setMode(data.mode);
    setUsage(data.usage ?? { turns: 0, cap: 30 });
    showDiary(data.diary);
  } catch {
    if (badge) {
      badge.textContent = "Desk offline";
      badge.dataset.mode = "off";
    }
  }
}

document.querySelector("#composer")?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (busy) return;
  const text = line?.value ?? "";
  if (line) line.value = "";
  fromMic = false;
  void sendLine(text, false);
});

document.querySelector("#reset")?.addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  try {
    const data = await post({ reset: true });
    transcript?.querySelectorAll(".bubble:not([data-greeting])").forEach((node) => node.remove());
    if (decisions) {
      decisions.replaceChildren();
      const waiting = document.createElement("li");
      waiting.className = "empty";
      waiting.dataset.decision = "latest";
      waiting.dataset.outcome = "waiting";
      waiting.textContent = "Waiting for a caller.";
      decisions.append(waiting);
    }
    setMode(data.mode);
    setUsage(data.usage ?? { turns: 0, cap: 30 });
    showDiary(data.diary);
  } finally {
    setBusy(false);
  }
});

mic?.addEventListener("click", () => {
  if (busy) return;
  if (mic.getAttribute("aria-pressed") === "true") {
    recognition?.stop();
    setMic(false);
    return;
  }
  listen();
});

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-call]")) {
  button.addEventListener("click", () => {
    const id = button.dataset.call;
    if (id) void runCall(id);
  });
}

void boot();
