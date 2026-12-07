import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { redact } from '../src/xai.js';

const OUT = new URL('../spend/smoke/', import.meta.url);

/** Save a redacted JSON evidence file under spend/smoke/. Audio is never stored, only counts. */
export function saveEvidence(name, obj) {
  mkdirSync(OUT, { recursive: true });
  const text = redact(JSON.stringify(obj, null, 2));
  writeFileSync(new URL(name, OUT), text + '\n');
  return text;
}
export function loadEvidence(name) {
  const u = new URL(name, OUT);
  return existsSync(u) ? JSON.parse(readFileSync(u, 'utf8')) : null;
}
