// Cost maths from documented prices. Pure functions, no I/O.
import { readFileSync } from 'node:fs';

const PRICES = JSON.parse(readFileSync(new URL('./prices.json', import.meta.url), 'utf8'));

export function loadPrices() {
  return PRICES;
}

/** Every rate in the table must carry a numeric usd, a source URL and a check date. */
export function validatePriceTable(p = PRICES) {
  const problems = [];
  const check = (path, node) => {
    if (typeof node !== 'object' || node === null) return;
    if ('usd' in node) {
      if (typeof node.usd !== 'number' || !(node.usd >= 0)) problems.push(`${path}: usd missing or invalid`);
      if (typeof node.source !== 'string' || !/^https:\/\//.test(node.source)) problems.push(`${path}: source URL missing`);
      if (typeof node.checked_on !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(node.checked_on)) problems.push(`${path}: checked_on missing`);
      return;
    }
    for (const [k, v] of Object.entries(node)) check(`${path}.${k}`, v);
  };
  check('text_models', p.text_models);
  check('voice', p.voice);
  check('fees', p.fees);
  return problems;
}

/**
 * Text cost from a chat-completions style usage object.
 * prompt_tokens includes cached tokens. completion_tokens may or may not include reasoning tokens;
 * we bill reasoning tokens at the output rate and avoid double counting when the API says they are included.
 */
export function textCostUsd(model, usage, prices = PRICES) {
  const m = prices.text_models[model];
  if (!m) throw new Error(`no price for text model ${model}`);
  const prompt = usage.prompt_tokens ?? 0;
  const cached = usage.prompt_tokens_details?.cached_tokens ?? usage.cached_tokens ?? 0;
  const completion = usage.completion_tokens ?? 0;
  const reasoning = usage.completion_tokens_details?.reasoning_tokens ?? 0;
  if (prompt >= m.applies_below_prompt_tokens) throw new Error('long-context pricing not modelled; refuse');
  const uncached = Math.max(0, prompt - cached);
  const out = completion + (usage.total_tokens && usage.total_tokens >= prompt + completion + reasoning ? reasoning : 0);
  const usd =
    (uncached * m.input_per_million.usd + cached * m.cached_input_per_million.usd + out * m.output_per_million.usd) / 1e6;
  return round10(usd);
}

/** Voice cost: duration rounded UP to whole seconds, plus text items. pushToTalk bills audio only (caller supplies audioSeconds). */
export function voiceCostUsd({ seconds, textItems = 0, pushToTalk = false, audioSeconds = 0 }, prices = PRICES) {
  const perMin = prices.voice.realtime_per_minute.usd;
  const billedSeconds = pushToTalk ? Math.ceil(audioSeconds) : Math.ceil(seconds);
  const usd = (billedSeconds * perMin) / 60 + textItems * prices.voice.text_input_per_item.usd;
  return round10(usd);
}

export function violationFeeUsd(count = 1, prices = PRICES) {
  return round10(count * prices.fees.usage_guideline_violation_per_request.usd);
}

export function ticksToUsd(ticks, prices = PRICES) {
  return round10(Number(ticks) / prices.ticks_per_usd);
}

export function round10(x) {
  return Math.round(x * 1e10) / 1e10;
}
