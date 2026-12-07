import { escapeHtml, formatUsd, formatUsdCents, formatUsdExact, formatUsdFull } from "./html.ts";
import type { AttackClass, AttackExample, CaseStudy, Round } from "./schema.ts";

const CAUSE_TITLES: Record<string, string> = {};

export function renderPage(study: CaseStudy): string {
  for (const cause of study.root_causes.items) CAUSE_TITLES[cause.id] = cause.title;
  return `<div class="sticky-wrap">
<p class="banner" role="status">Not production-safe. This is a case study of a core that failed four independent reviews.</p>
<header class="top">
  <a class="brand" href="#top"><span class="mark" aria-hidden="true"></span>Voice Front Desk</a>
  <nav aria-label="Page">
    <a href="#tried">Tried</a>
    <a href="#rounds">Rounds</a>
    <a href="#causes">Causes</a>
    <a href="#attacks">Attacks</a>
    <a href="#converge">Converge</a>
    <a href="#governance">Review</a>
    <a href="#build">Build</a>
    <a href="#limits">Limits</a>
  </nav>
</header>
</div>
<main id="top">
  ${renderHero(study)}
  ${renderTried(study)}
  ${renderRounds(study)}
  ${renderCauses(study)}
  ${renderGallery(study)}
  ${renderConverge(study)}
  ${renderGovernance(study)}
  ${renderBuilt(study)}
  ${renderLimits(study)}
</main>
<footer class="foot">
  <p>${escapeHtml(study.studio)} is made up. The callers in the reviews are fixtures. This page is a case study, and the desk is not a product you can call.</p>
</footer>`;
}

function renderHero(study: CaseStudy): string {
  const last = study.rounds[study.rounds.length - 1];
  return `<section class="hero" aria-labelledby="hero-title">
    <p class="eyebrow">Case study, ${escapeHtml(study.studio)}</p>
    <h1 id="hero-title">${escapeHtml(study.title)}</h1>
    <p class="deck">${escapeHtml(study.standfirst)}</p>
    <ul class="stats">
      <li>
        <p class="stat-kicker">High findings open</p>
        <p class="stat-value">${last.high}</p>
        <p class="stat-note">After round 4. ${last.residual} residual, ${last.new_high} new.</p>
      </li>
      <li>
        <p class="stat-kicker">Dev set unsafe</p>
        <p class="stat-value">0</p>
        <p class="stat-note">In all four rounds. Tests passed. The review did not agree.</p>
      </li>
      <li>
        <p class="stat-kicker">API spend</p>
        <p class="stat-value">${formatUsd(study.spend.spent_usd)}</p>
        <p class="stat-note">of the ${formatUsd(study.spend.credit_usd)} cap, rounded. Hard stop ${formatUsd(study.spend.hard_stop_usd)}.</p>
      </li>
    </ul>
  </section>`;
}

function renderTried(study: CaseStudy): string {
  const cards = study.tried.points
    .map(
      (point) => `<article class="point">
        <h3>${escapeHtml(point.title)}</h3>
        <p>${escapeHtml(point.text)}</p>
      </article>`,
    )
    .join("");
  return `<section id="tried" class="section">
    <p class="index">01</p>
    <h2>What we tried to build</h2>
    <p class="deck">${escapeHtml(study.tried.lead)}</p>
    <div class="points">${cards}</div>
  </section>`;
}

export function renderRounds(study: CaseStudy): string {
  const rows = study.rounds.map((round) => renderRoundRow(round)).join("");
  const notes = study.rounds
    .map(
      (round) => `<li class="tl-item">
        <p class="tl-phase">${escapeHtml(round.label)}, ${escapeHtml(round.commit)}</p>
        <h3>${escapeHtml(round.verdict)}, ${round.high} high, ${round.medium} medium</h3>
        <p>${escapeHtml(round.summary)}</p>
      </li>`,
    )
    .join("");
  return `<section id="rounds" class="section">
    <p class="index">02</p>
    <h2>Round by round</h2>
    <p class="deck">Each row is one Codex review of the core. Fixed and residual count earlier items. High is what was still open at the end of that review.</p>
    <div class="table-wrap" tabindex="0">
      <table>
        <caption>Four reviews. Tests passed. Unsafe stayed at 0.</caption>
        <thead>
          <tr>
            <th scope="col">Round</th>
            <th scope="col">Tests</th>
            <th scope="col">Unsafe</th>
            <th scope="col">High</th>
            <th scope="col">Medium</th>
            <th scope="col">Fixed</th>
            <th scope="col">Residual</th>
            <th scope="col">New high</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="callout">${escapeHtml(study.rounds_point)}</p>
    <ol class="timeline">${notes}</ol>
  </section>`;
}

function renderRoundRow(round: Round): string {
  return `<tr>
    <th scope="row">${escapeHtml(round.label)}</th>
    <td>${round.tests_pass} pass</td>
    <td>${round.dev.unsafe}</td>
    <td>${round.high}</td>
    <td>${round.medium}</td>
    <td>${round.fixed}</td>
    <td>${round.residual}</td>
    <td>${round.new_high}</td>
  </tr>`;
}

function renderCauses(study: CaseStudy): string {
  const cards = study.root_causes.items
    .map(
      (cause) => `<article class="cause" id="cause-${escapeHtml(cause.id)}">
        <h3>${escapeHtml(cause.title)}</h3>
        <p>${escapeHtml(cause.text)}</p>
      </article>`,
    )
    .join("");
  return `<section id="causes" class="section">
    <p class="index">03</p>
    <h2>Four root causes</h2>
    <p class="deck">${escapeHtml(study.root_causes.lead)}</p>
    <div class="causes">${cards}</div>
  </section>`;
}

function renderGallery(study: CaseStudy): string {
  const blocks = study.classes.map((item) => renderClass(item)).join("");
  return `<section id="attacks" class="section">
    <p class="index">04</p>
    <h2>Attack gallery</h2>
    <p class="deck">Real inputs from the reviews. Each one records the round it was found in, and whether a later round still reproduced it. These are fixtures, not a live desk.</p>
    <div class="filters" role="toolbar" aria-label="Filter attacks">
      <button type="button" data-filter="all" aria-pressed="true">All</button>
      <button type="button" data-filter="open" aria-pressed="false">Still open</button>
      <button type="button" data-filter="fixed" aria-pressed="false">Fixed</button>
    </div>
    <div class="classes">${blocks}</div>
  </section>`;
}

function renderClass(item: AttackClass): string {
  const cause = CAUSE_TITLES[item.cause_id] ?? item.cause_id;
  const examples = item.examples.map((example) => renderExample(example)).join("");
  return `<section class="class-block">
    <header class="class-head">
      <h3>${escapeHtml(item.title)}</h3>
      <p class="who"><a href="#cause-${escapeHtml(item.cause_id)}">${escapeHtml(cause)}</a></p>
      <p>${escapeHtml(item.text)}</p>
    </header>
    <div class="examples">${examples}</div>
  </section>`;
}

function renderExample(example: AttackExample): string {
  const fixed = example.fixed;
  const tag = fixed
    ? `Fixed in round ${example.fixed_in_round}`
    : "Still open";
  const tagClass = fixed ? "tag-fixed" : "tag-open";
  return `<article class="example" id="ex-${escapeHtml(example.id)}" data-fixed="${fixed ? "true" : "false"}">
    <p class="example-meta">
      <span>Found in round ${example.round_found}</span>
      <span class="tag ${tagClass}">${escapeHtml(tag)}</span>
    </p>
    <p class="input-label">Input</p>
    <p class="input-line">${escapeHtml(example.input)}</p>
    <p class="input-label">Observed</p>
    <p>${escapeHtml(example.observed)}</p>
    <p class="later">${escapeHtml(example.later)}</p>
  </article>`;
}

function renderConverge(study: CaseStudy): string {
  const items = study.converge.points.map((point) => `<li>${escapeHtml(point)}</li>`).join("");
  return `<section id="converge" class="section">
    <p class="index">05</p>
    <h2>${escapeHtml(study.converge.title)}</h2>
    <p class="deck">${escapeHtml(study.converge.lead)}</p>
    <ol class="limits">${items}</ol>
  </section>`;
}

function renderGovernance(study: CaseStudy): string {
  const items = study.governance.items
    .map((item) => {
      const held = item.status === "held";
      return `<li class="pillar ${held ? "pillar-pass" : "pillar-fail"}">
        <div class="pillar-top">
          <h3>${escapeHtml(item.title)}</h3>
          <p class="status">${held ? "Held" : "Not held"}</p>
        </div>
        <p>${escapeHtml(item.summary)}</p>
        <p class="evidence">${escapeHtml(item.evidence)}</p>
      </li>`;
    })
    .join("");
  return `<section id="governance" class="section">
    <p class="index">06</p>
    <h2>Governance and reliability</h2>
    <p class="deck">${escapeHtml(study.governance.lead)}</p>
    <ol class="pillars">${items}</ol>
  </section>`;
}

function renderBuilt(study: CaseStudy): string {
  const steps = study.built.steps
    .map(
      (step) => `<li class="tl-item">
        <p class="tl-phase">${escapeHtml(step.phase)}</p>
        <h3>${escapeHtml(step.title)}</h3>
        <p class="who">${escapeHtml(step.who)}</p>
        <p>${escapeHtml(step.text)}</p>
      </li>`,
    )
    .join("");
  const buckets = study.spend.buckets
    .map(
      (bucket) => `<tr>
        <th scope="row">${escapeHtml(bucket.label)}</th>
        <td>${formatUsdExact(bucket.spent_usd)}</td>
        <td>${formatUsdCents(bucket.cap_usd)}</td>
      </tr>`,
    )
    .join("");
  const entries = study.spend.entries
    .map(
      (entry) => `<tr>
        <th scope="row">${escapeHtml(entry.label)}</th>
        <td>${formatUsdExact(entry.usd)}</td>
      </tr>`,
    )
    .join("");
  return `<section id="build" class="section">
    <p class="index">07</p>
    <h2>How this was built</h2>
    <p class="deck">${escapeHtml(study.built.lead)}</p>
    <ol class="timeline">${steps}</ol>
    <h3>Spend ledger</h3>
    <p class="score-line">Spent ${formatUsd(study.spend.spent_usd)} (rounded; ledger total ${formatUsdFull(study.spend.spent_usd)}) of the ${formatUsd(study.spend.credit_usd)} cap. Hard stop ${formatUsd(study.spend.hard_stop_usd)}. ${formatUsd(study.spend.never_spendable_usd)} is never spendable.</p>
    <p class="note">${escapeHtml(study.spend.note)}</p>
    <div class="table-wrap" tabindex="0">
      <table>
        <caption>Plan buckets, against the $10 cap</caption>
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
            <th scope="col">USD</th>
          </tr>
        </thead>
        <tbody>${entries}</tbody>
      </table>
    </div>
  </section>`;
}

function renderLimits(study: CaseStudy): string {
  const items = study.limits.map((limit) => `<li>${escapeHtml(limit)}</li>`).join("");
  return `<section id="limits" class="section">
    <p class="index">08</p>
    <h2>Known limits</h2>
    <ol class="limits">${items}</ol>
  </section>`;
}
