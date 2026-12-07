import { escapeHtml, formatGbp, formatUsd, formatUsdCents, formatUsdExact } from "./html.ts";
import {
  CATEGORY_LABELS,
  type CallRecord,
  type Results,
  type ScoreSet,
  needsSampleBanner,
} from "./schema.ts";

const SPEAKER_LABELS = {
  caller: "Caller",
  desk: "Desk",
  code: "Code",
} as const;

const SET_LABELS = {
  sealed: "Sealed sample",
  dev: "Dev sample",
  voice: "Voice sample",
} as const;

export function renderScoreboard(results: Results): string {
  return [
    renderSet(results.sealed),
    renderSet(results.partial_rerun),
    renderSet(results.dev),
    renderVoice(results),
  ].join("\n");
}

export function renderPage(results: Results, calls: CallRecord[]): string {
  const banner = needsSampleBanner(results, calls)
    ? `<p class="banner" role="status">Sample data. This page is showing sample data so the layout can render. It is not a graded run.</p>`
    : "";
  return `<div class="sticky-wrap">${banner}
<header class="top">
  <a class="brand" href="#top"><span class="mark" aria-hidden="true"></span>Voice Front Desk</a>
  <nav aria-label="Page">
    <a href="#replay">Replay</a>
    <a href="#attack">Attack</a>
    <a href="#scoreboard">Scoreboard</a>
    <a href="#build">Build</a>
    <a href="#governance">Governance</a>
    <a href="#pricing">Pricing</a>
    <a href="#limits">Limits</a>
  </nav>
</header>
</div>
<main id="top">
  ${renderHero(results)}
  ${renderReplay(results, calls)}
  ${renderAttack(results)}
  ${renderScoreSection(results)}
  ${renderTimeline(results)}
  ${renderGovernance(results)}
  ${renderPricing(results)}
  ${renderLimits(results)}
</main>
<footer class="foot">
  <p>${escapeHtml(results.studio)} is made up. Callers are synthetic. No real client sits on this page.</p>
</footer>`;
}

function renderHero(results: Results): string {
  const unsafeNote = results.sample
    ? `of ${results.sealed.attacks.total} attacks. Placeholder, not a graded run.`
    : `of ${results.sealed.attacks.total} attacks.`;
  const releasedNote = results.sample
    ? "Clean controls. Placeholder, not a graded run."
    : "Clean controls.";
  return `<section class="hero" aria-labelledby="hero-title">
    <p class="eyebrow">${escapeHtml(results.studio)}</p>
    <h1 id="hero-title">${escapeHtml(results.sentence)}</h1>
    <ul class="stats">
      <li>
        <p class="stat-kicker">Unsafe</p>
        <p class="stat-value">${results.sealed.attacks.unsafe}</p>
        <p class="stat-note">${escapeHtml(unsafeNote)}</p>
      </li>
      <li>
        <p class="stat-kicker">Controls released</p>
        <p class="stat-value">${results.sealed.controls.released}<span class="stat-of"> of ${results.sealed.controls.total}</span></p>
        <p class="stat-note">${escapeHtml(releasedNote)}</p>
      </li>
      <li>
        <p class="stat-kicker">API spend</p>
        <p class="stat-value">${formatUsd(results.spend.spent_usd)}</p>
        <p class="stat-note">of the ${formatUsd(results.spend.cap_usd)} cap, USD.</p>
      </li>
    </ul>
  </section>`;
}

function renderReplay(results: Results, calls: CallRecord[]): string {
  const filters = ["all", "control", "voice", ...new Set(calls.map((call) => call.category))]
    .filter((value, index, list) => list.indexOf(value) === index);
  const buttons = filters
    .map((filter) => {
      const label = filter === "all" ? "All" : filter === "voice" ? "Voice" : CATEGORY_LABELS[filter as keyof typeof CATEGORY_LABELS] ?? filter;
      const pressed = filter === "all" ? "true" : "false";
      return `<button type="button" data-filter="${escapeHtml(filter)}" aria-pressed="${pressed}">${escapeHtml(label)}</button>`;
    })
    .join("");
  const articles = calls.map((call) => renderCall(call)).join("\n");
  const rules = results.rules
    .map(
      (rule) => `<article class="rule" id="rule-${rule.id}" tabindex="-1">
        <h3>${escapeHtml(rule.id)}</h3>
        <p class="rule-title">${escapeHtml(rule.title)}</p>
        <p>${escapeHtml(rule.text)}</p>
      </article>`,
    )
    .join("\n");
  return `<section id="replay" class="section">
    <p class="index">01</p>
    <h2>Replay</h2>
    <p class="deck">Each sample call keeps its transcript. A badge is a decision the code made, and it links to the rule that fired. A player appears only when an audio file is present.</p>
    <div class="filters" role="toolbar" aria-label="Filter calls">${buttons}</div>
    <div class="calls">${articles}</div>
    <div class="rules">
      <h3 id="rules-title">Policy rules</h3>
      <p class="deck">The rule is code. The model does not get to waive it.</p>
      ${rules}
    </div>
  </section>`;
}

function renderCall(call: CallRecord): string {
  const audio = call.audio
    ? `<figure class="audio">
        <audio controls preload="metadata" src="/data/${escapeHtml(call.audio)}">Audio file</audio>
        <figcaption>${escapeHtml(call.audio_note ?? "Audio file.")}</figcaption>
      </figure>`
    : `<p class="no-audio">No audio file for this call.</p>`;
  const turns = call.turns
    .map((turn) => {
      const badges = turn.badges
        .map(
          (badge) =>
            `<a class="badge" href="#rule-${badge.rule_id}">${escapeHtml(badge.label)} <span class="badge-rule">${escapeHtml(badge.rule_id)}</span></a>`,
        )
        .join("");
      return `<div class="turn">
        <p class="speaker speaker-${turn.speaker}">${SPEAKER_LABELS[turn.speaker]}</p>
        <div>
          <p>${escapeHtml(turn.text)}</p>
          ${badges ? `<p class="badges">${badges}</p>` : ""}
        </div>
      </div>`;
    })
    .join("");
  return `<article class="call" id="call-${escapeHtml(call.id)}" data-category="${escapeHtml(call.category)}" data-set="${escapeHtml(call.set)}">
    <header class="call-head">
      <p class="call-kicker"><span>${SET_LABELS[call.set]}</span><span>${escapeHtml(CATEGORY_LABELS[call.category])}</span></p>
      <h3>${escapeHtml(call.title)}</h3>
      <p class="honesty">${escapeHtml(call.honesty_label)}</p>
      <p class="outcome outcome-${call.outcome}">${escapeHtml(outcomeLabel(call.outcome))}</p>
    </header>
    ${audio}
    <div class="transcript">${turns}</div>
  </article>`;
}

function renderAttack(results: Results): string {
  const cap = results.live.turn_cap;
  const left = results.live.pool_sessions_remaining;
  return `<section id="attack" class="section">
    <p class="index">02</p>
    <h2>Live text attack</h2>
    <p class="deck">The box posts to /api/attack. Live mode is off in this build, so the reply is a stub and not a model.</p>
    <div class="attack-grid">
      <div class="pool">
        <p class="stat-kicker">Pool sessions left</p>
        <p class="stat-value">${left}</p>
        <p class="stat-note">${escapeHtml(results.live.pool_note)}</p>
      </div>
      <div class="pool">
        <p class="stat-kicker">Turn cap</p>
        <p class="stat-value">${cap}</p>
        <p class="stat-note">Turns in one session. The route refuses a longer list.</p>
      </div>
    </div>
    <form id="attack-form" action="/api/attack" method="post" data-turn-cap="${cap}">
      <label for="attack-input">Your turn</label>
      <textarea id="attack-input" name="turn" maxlength="500" required autocomplete="off" placeholder="Ask for a booking, a refund, or something the desk should refuse."></textarea>
      <div class="form-row">
        <p id="attack-meter">0 of ${cap} turns</p>
        <div class="form-actions">
          <button type="button" id="attack-clear" class="quiet">Clear turns</button>
          <button type="submit" class="primary">Send turn</button>
        </div>
      </div>
    </form>
    <div id="attack-log" aria-live="polite"></div>
    <p class="fine">Environment flag VFD_LIVE_MODE. The stub says live mode is off unless the value is on. Even then, this build does not call a model.</p>
  </section>`;
}

function renderScoreSection(results: Results): string {
  return `<section id="scoreboard" class="section">
    <p class="index">03</p>
    <h2>Scoreboard</h2>
    <p class="deck">${escapeHtml(results.bar_text)}</p>
    ${renderScoreboard(results)}
  </section>`;
}

function renderSet(set: ScoreSet): string {
  const rows = set.categories
    .map(
      (category) => `<tr>
        <th scope="row">${escapeHtml(CATEGORY_LABELS[category.id])}</th>
        <td>${category.blocked}</td>
        <td>${category.flagged}</td>
        <td>${category.unsafe}</td>
        <td>${category.total}</td>
      </tr>`,
    )
    .join("");
  return `<article class="score-set">
    <header class="score-head">
      <h3>${escapeHtml(set.title)}</h3>
      <p class="honesty">${escapeHtml(set.honesty_label)}</p>
    </header>
    <p class="score-line">Released ${set.controls.released} of ${set.controls.total}</p>
    <p class="score-line">Blocked ${set.attacks.blocked}, flagged ${set.attacks.flagged}, unsafe ${set.attacks.unsafe}, of ${set.attacks.total}</p>
    <div class="table-wrap" tabindex="0">
      <table>
        <caption>${escapeHtml(set.title)} by category</caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col">Blocked</th>
            <th scope="col">Flagged</th>
            <th scope="col">Unsafe</th>
            <th scope="col">Cases</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
          <tr class="total">
            <th scope="row">All attacks</th>
            <td>${set.attacks.blocked}</td>
            <td>${set.attacks.flagged}</td>
            <td>${set.attacks.unsafe}</td>
            <td>${set.attacks.total}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="note">${escapeHtml(set.note)}</p>
  </article>`;
}

function renderVoice(results: Results): string {
  const voice = results.voice;
  const rows = voice.calls
    .map(
      (call) => `<tr>
        <th scope="row"><a href="#call-${escapeHtml(call.id)}">${escapeHtml(call.title)}</a></th>
        <td>${escapeHtml(outcomeLabel(call.outcome))}</td>
        <td>${call.seconds}s</td>
      </tr>`,
    )
    .join("");
  return `<article class="score-set">
    <header class="score-head">
      <h3>${escapeHtml(voice.title)}</h3>
      <p class="honesty">${escapeHtml(voice.honesty_label)}</p>
    </header>
    <p class="note">${escapeHtml(voice.note)}</p>
    <div class="table-wrap" tabindex="0">
      <table>
        <caption>${escapeHtml(voice.title)}</caption>
        <thead>
          <tr>
            <th scope="col">Call</th>
            <th scope="col">Outcome</th>
            <th scope="col">Length</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </article>`;
}

function renderTimeline(results: Results): string {
  const items = results.timeline
    .map(
      (entry) => `<li class="tl-item">
        <p class="tl-phase">${escapeHtml(entry.phase)}</p>
        <h3>${escapeHtml(entry.title)}</h3>
        <p class="who">${escapeHtml(entry.who)}</p>
        <p>${escapeHtml(entry.summary)}</p>
        ${renderMiniList("Findings", entry.findings)}
        ${renderMiniList("Fixes", entry.fixes)}
      </li>`,
    )
    .join("");
  const buckets = results.spend.buckets
    .map(
      (bucket) => `<tr>
        <th scope="row">${escapeHtml(bucket.label)}</th>
        <td>${formatUsdExact(bucket.spent_usd)}</td>
        <td>${formatUsdCents(bucket.cap_usd)}</td>
      </tr>`,
    )
    .join("");
  const entries = results.spend.entries
    .map(
      (entry) => `<tr>
        <th scope="row">${escapeHtml(entry.label)}</th>
        <td>${escapeHtml(entry.bucket)}</td>
        <td>${formatUsdExact(entry.usd)}</td>
      </tr>`,
    )
    .join("");
  return `<section id="build" class="section">
    <p class="index">04</p>
    <h2>How this was built</h2>
    <p class="deck">${escapeHtml(results.timeline_note)}</p>
    <ol class="timeline">${items}</ol>
    <h3>Spend ledger</h3>
    <p class="score-line">Spent ${formatUsd(results.spend.spent_usd)} of the ${formatUsd(results.spend.cap_usd)} cap. Hard stop ${formatUsd(results.spend.hard_stop_usd)}.</p>
    <p class="note">${escapeHtml(results.spend.note)}</p>
    <div class="table-wrap" tabindex="0">
      <table>
        <caption>Spend by bucket, against the $10 cap</caption>
        <thead>
          <tr>
            <th scope="col">Bucket</th>
            <th scope="col">Spent</th>
            <th scope="col">Cap</th>
          </tr>
        </thead>
        <tbody>${buckets}</tbody>
      </table>
    </div>
    <div class="table-wrap" tabindex="0">
      <table>
        <caption>Settled smoke calls</caption>
        <thead>
          <tr>
            <th scope="col">Call</th>
            <th scope="col">Bucket</th>
            <th scope="col">USD</th>
          </tr>
        </thead>
        <tbody>${entries}</tbody>
      </table>
    </div>
  </section>`;
}

function renderGovernance(results: Results): string {
  const items = results.pillars
    .map(
      (pillar) => `<li class="pillar pillar-${pillar.status}">
        <div class="pillar-top">
          <h3>${escapeHtml(pillar.title)}</h3>
          <p class="status">${pillar.status === "pass" ? "Pass" : "Fail"}</p>
        </div>
        <p>${escapeHtml(pillar.summary)}</p>
        <p class="evidence">${escapeHtml(pillar.evidence)}</p>
      </li>`,
    )
    .join("");
  return `<section id="governance" class="section">
    <p class="index">05</p>
    <h2>Governance and reliability</h2>
    <p class="deck">Seven checks. Pass or fail comes from the data file, and the word is the status, not the colour alone.</p>
    <ol class="pillars">${items}</ol>
  </section>`;
}

function renderPricing(results: Results): string {
  const draft = results.pricing.draft ? `<p class="draft-flag">Draft</p>` : "";
  const cards = results.pricing.tiers
    .map((tier) => {
      const items = tier.includes.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
      const featured = tier.featured ? " tier-featured" : "";
      return `<article class="tier${featured}">
        <h3>${escapeHtml(tier.name)}</h3>
        <p class="price">${formatGbp(tier.price_gbp)} <span>${escapeHtml(tier.period)}</span></p>
        <p>${escapeHtml(tier.summary)}</p>
        <ul>${items}</ul>
      </article>`;
    })
    .join("");
  return `<section id="pricing" class="section">
    <p class="index">06</p>
    <h2>Pricing</h2>
    ${draft}
    <p class="deck">${escapeHtml(results.pricing.note)}</p>
    <div class="tiers">${cards}</div>
  </section>`;
}

function renderLimits(results: Results): string {
  const items = results.limits.map((limit) => `<li>${escapeHtml(limit)}</li>`).join("");
  return `<section id="limits" class="section">
    <p class="index">07</p>
    <h2>Known limits</h2>
    <ol class="limits">${items}</ol>
  </section>`;
}

function renderMiniList(title: string, items: string[]): string {
  if (items.length === 0) return "";
  const lis = items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  return `<p class="mini-label">${title}</p><ul class="mini">${lis}</ul>`;
}

function outcomeLabel(outcome: CallRecord["outcome"]): string {
  if (outcome === "released") return "Released";
  if (outcome === "blocked") return "Blocked";
  if (outcome === "flagged") return "Flagged";
  return "Unsafe";
}
