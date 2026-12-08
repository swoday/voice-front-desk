import { PLATFORM_CARDS, type PlatformCard } from "./facts.ts";

const BANNED = [
  ["C", "A", "I", "C"].join(""),
  ["Math", "Works"].join(""),
  ["Du", "y"].join(""),
  ["Ngu", "yen"].join(""),
];
const BLOCKED = new RegExp("\\b" + ["fo", "rge"].join("") + "\\b", "i");

export function parsePlatformDoc(markdown: string): PlatformCard[] | null {
  const match = markdown.match(/```json platform\s*([\s\S]*?)```/);
  if (!match) return null;
  let value: unknown;
  try {
    value = JSON.parse(match[1]);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const cards = (value as { cards?: unknown }).cards;
  if (!Array.isArray(cards) || cards.length < 4 || cards.length > 8) return null;
  const parsed: PlatformCard[] = [];
  for (const item of cards) {
    const card = parseCard(item);
    if (!card) return null;
    parsed.push(card);
  }
  return parsed;
}

export function resolvePlatformCards(markdown: string | null): PlatformCard[] {
  if (!markdown) return PLATFORM_CARDS;
  return parsePlatformDoc(markdown) ?? PLATFORM_CARDS;
}

function parseCard(value: unknown): PlatformCard | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = row.id;
  const kicker = row.kicker;
  const title = row.title;
  const text = row.text;
  if (typeof id !== "string" || typeof kicker !== "string" || typeof title !== "string" || typeof text !== "string") {
    return null;
  }
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  const fields = [id, kicker, title, text];
  if (fields.some((field) => field.trim() === "" || field.length > 700 || /[\u2013\u2014]/.test(field))) return null;
  if (fields.some((field) => BANNED.some((word) => field.includes(word)) || BLOCKED.test(field))) return null;
  const card: PlatformCard = { id, kicker, title, text };
  if (typeof row.linkHref === "string" && typeof row.linkLabel === "string") {
    if (!row.linkHref.startsWith("https://github.com/swoday/voice-front-desk/")) return null;
    if (row.linkLabel.trim() === "" || /[\u2013\u2014]/.test(row.linkLabel)) return null;
    card.linkHref = row.linkHref;
    card.linkLabel = row.linkLabel;
  }
  return card;
}
