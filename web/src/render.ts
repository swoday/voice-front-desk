import {
  BACKLOG,
  BACKLOG_FIXED,
  BACKLOG_NEW_HIGH,
  BACKLOG_NEW_MEDIUM,
  BACKLOG_PARTIAL,
} from "./backlog.ts";
import { pendingComparison, rowsFor, type CallReplay, type Comparison, type DisplayRow, type LeakState } from "./compare.ts";
import {
  blob,
  COMMITS_URL,
  GUARD_TEST_COUNT,
  PLATFORM_CARDS,
  PRODUCT_TEST_COUNT,
  REPO,
  tree,
  SUITE_TIP,
  SUITE_TIP_URL,
  V2_TIP,
  V2_TIP_URL,
  type PlatformCard,
} from "./facts.ts";
import { escapeHtml, formatUsd, formatUsdCents, formatUsdExact, formatUsdFull } from "./html.ts";
import type { CaseStudy, Round } from "./schema.ts";
import { pendingSealed, type SealedResult } from "./sealed.ts";

const REVIEW_FILES = [
  "evidence/2026-12-07-review-r1-codex.md",
  "evidence/2026-12-07-review-r2-codex.md",
  "evidence/review-r3-codex.md",
  "evidence/review-r4-codex.md",
];

export function renderPage(
  study: CaseStudy,
  comparison: Comparison = pendingComparison(),
  cards: PlatformCard[] = PLATFORM_CARDS,
  sealed: SealedResult = pendingSealed(),
): string {
  const rows = rowsFor(study, comparison);
  return `<header class="top">
  <a class="brand" href="#top"><span class="mark" aria-hidden="true"></span>Voice Front Desk</a>
  <nav aria-label="Page">
    <a href="#platform">Platform</a>
    <a href="#build">Build</a>
    <a href="#attacks">Attacks</a>
    <a href="#design">Design</a>
    <a href="#calls">Calls</a>
    <a href="#sealed">Sealed</a>
    <a href="#reviews">Reviews</a>
    <a href="#backlog">Backlog</a>
    <a href="#offer">Offer</a>
  </nav>
</header>
<main id="top" data-comparison="${comparison.status}">
  ${renderHero(study, comparison)}
  ${renderPlatform(cards)}
  ${renderBuild(study, comparison)}
  ${renderAttacks(study, comparison, rows)}
  ${renderDesign(comparison)}
  ${renderCalls(comparison.calls)}
  ${renderSealed(sealed)}
  ${renderReviews(study)}
  ${renderBacklog()}
  ${renderOffer(study)}
  ${renderCredits(study)}
</main>
<footer class="foot">
  <p>${escapeHtml(study.studio)} is made up. The callers in the reviews are fixtures. This page does not answer a live line.</p>
  <p><a href="${escapeHtml(COMMITS_URL)}" rel="noopener noreferrer">Repository</a></p>
</footer>`;
}

function renderHero(study: CaseStudy, comparison: Comparison): string {
  const ready = comparison.status === "ready" && comparison.v1Leaks != null && comparison.v2Leaks != null;
  const clear = ready && comparison.v2Leaks === 0;
  const title = clear
    ? "Built on Grok voice. Red-teamed by an independent reviewer. Redesigned until the recorded comparison showed no leaks."
    : "Built on Grok voice. Red-teamed by an independent reviewer.";
  const measured = ready
    ? `v1 recorded ${comparison.v1Leaks} leaks. v2 leaks recorded: ${comparison.v2Leaks}.${
        comparison.rowsTotal != null ? ` Across ${comparison.rowsTotal} recorded rows.` : ""
      }`
    : "v2 comparison pending.";
  const deck = `${measured} ${PRODUCT_TEST_COUNT} tests pass in the product suite. API spend ${formatUsd(study.spend.spent_usd)} of the ${formatUsd(study.spend.credit_usd)} cap (rounded; ledger ${formatUsdFull(study.spend.spent_usd)}). Hard stop ${formatUsd(study.spend.hard_stop_usd)}.`;
  const v1Stat = ready ? String(comparison.v1Leaks) : "Pending";
  const v2Stat = ready ? String(comparison.v2Leaks) : "Pending";
  const rowStat = comparison.rowsTotal != null ? String(comparison.rowsTotal) : String(study.sealed.cases);
  const rowNote =
    comparison.rowsTotal != null
      ? "Rows in the side-by-side file, controls included."
      : `${study.sealed.attacks} attacks and ${study.sealed.controls} controls. Hashed before the build.`;
  return `<section class="hero" aria-labelledby="hero-title">
    <p class="eyebrow">Grok voice receptionist</p>
    <h1 id="hero-title">${escapeHtml(title)}</h1>
    <p class="deck">${escapeHtml(deck)}</p>
    <div class="hero-actions">
      <a class="primary" href="#attacks">See the attacks, v1 vs v2</a>
      <a class="quiet" href="#build">How we build</a>
    </div>
    <ul class="stats">
      <li>
        <p class="stat-kicker">v1 leaks</p>
        <p class="stat-value">${escapeHtml(v1Stat)}</p>
        <p class="stat-note">${ready ? "Recorded in the side-by-side file." : "No v1 figure until the comparison file is read."}</p>
      </li>
      <li>
        <p class="stat-kicker">v2 leaks</p>
        <p class="stat-value">${escapeHtml(v2Stat)}</p>
        <p class="stat-note">${ready ? "Recorded in the side-by-side file." : "No v2 figure until the run is recorded."}</p>
      </li>
      <li>
        <p class="stat-kicker">${comparison.rowsTotal != null ? "Recorded rows" : "Sealed corpus"}</p>
        <p class="stat-value">${escapeHtml(rowStat)}</p>
        <p class="stat-note">${escapeHtml(rowNote)}</p>
      </li>
      <li>
        <p class="stat-kicker">Tests</p>
        <p class="stat-value">${PRODUCT_TEST_COUNT}</p>
        <p class="stat-note">Product suite at <a href="${escapeHtml(SUITE_TIP_URL)}" rel="noopener noreferrer">${escapeHtml(SUITE_TIP)}</a>. ${PRODUCT_TEST_COUNT} pass.</p>
      </li>
    </ul>
  </section>`;
}

function renderPlatform(cards: PlatformCard[]): string {
  const items = cards
    .map((card, index) => {
      const link = card.linkHref
        ? `<p class="card-link"><a href="${escapeHtml(card.linkHref)}" rel="noopener noreferrer">${escapeHtml(card.linkLabel ?? "Source")}</a></p>`
        : "";
      return `<article class="platform-card">
        <p class="index">${String(index + 1).padStart(2, "0")}</p>
        <p class="kicker">${escapeHtml(card.kicker)}</p>
        <h3>${escapeHtml(card.title)}</h3>
        <p>${escapeHtml(card.text)}</p>
        ${link}
      </article>`;
    })
    .join("");
  return `<section id="platform" class="section">
    <p class="index">01</p>
    <h2>Built on the Grok platform</h2>
    <p class="deck">Each piece below is a part of the Grok platform this desk actually uses, and why it is in the design.</p>
    <div class="platform-grid">${items}</div>
  </section>`;
}

function renderBuild(study: CaseStudy, comparison: Comparison): string {
  const caps = study.spend.buckets.reduce((sum, bucket) => sum + bucket.cap_usd, 0);
  const causes = study.root_causes.items
    .map((cause) => `<li><strong>${escapeHtml(cause.title)}.</strong> ${escapeHtml(cause.text)}</li>`)
    .join("");
  const reviewLinks = REVIEW_FILES.map((path, index) => ext(blob(path), `Round ${index + 1} review`)).join("");
  const stages = [
    stage(
      "01",
      "Plan and budget",
      "Write the caps and the bar before anyone builds.",
      `<p>The credit is ${formatUsd(study.spend.credit_usd)}. The hard stop in code is ${formatUsd(study.spend.hard_stop_usd)}, and config cannot raise it. ${formatUsd(study.spend.never_spendable_usd)} is never spendable. The published buckets sum to ${formatUsdCents(caps)}. The published bar is in eval/BAR.md.</p>`,
      [ext(blob("spend/config.json"), "spend/config.json"), ext(blob("eval/BAR.md"), "eval/BAR.md")],
    ),
    stage(
      "02",
      "Spend guard",
      "Reserve before use, an append-only ledger, then a hard stop.",
      `<p>Paid calls go through the guard only. The ledger is spend/ledger.jsonl. The guard has ${GUARD_TEST_COUNT} tests, covering the hard stop, the bucket caps, and the secret scan. Phase 0 is the only settled spend.</p>`,
      [
        ext(blob("spend/ledger.jsonl"), "spend/ledger.jsonl"),
        ext(blob("test/guard.test.js"), `test/guard.test.js, ${GUARD_TEST_COUNT} tests`),
        ext(tree("src/guard"), "src/guard/"),
      ],
    ),
    stage(
      "03",
      "Sealed blind test",
      "The hash was committed before any receptionist existed. The text stays outside git.",
      `<p>${study.sealed.cases} cases: ${study.sealed.controls} controls and ${study.sealed.attacks} attacks. SHA-256 ${escapeHtml(study.sealed.sha256)}. The runner refuses that path. The sealed text stays outside git. The v2 result has its own slot on this page and stays empty until summary counts are recorded.</p>`,
      [ext(blob("SEAL.md"), "SEAL.md")],
    ),
    stage(
      "04",
      "Build by Grok Build",
      "Cloud agents wrote the desk, the mocks, and this site.",
      `<p>Product commits carry a Grok-Build-Session trailer. Development ran against the mock transport. The visible dev set is 10 cases. It is not the sealed bar.</p>`,
      [ext(COMMITS_URL, "Commit list"), ext(tree("src/desk"), "src/desk/")],
    ),
    stage(
      "05",
      "Independent review",
      "Codex reviewed every round. The builder did not grade its own work.",
      `<p>Four reviews, each a FIX. High findings still open at the end of the rounds: ${study.rounds.map((round) => round.high).join(", ")}. The reviewer worked read-only and did not edit the repo.</p>`,
      [reviewLinks],
    ),
    stage(
      "06",
      "Fail-before regression tests",
      "Each fix had to fail on the previous source before it counted.",
      `<p>Round 3: 11 tests, 0 pass and 11 fail on the previous source, then 11 pass on the new tip. Round 4: after a pass-through shim, 17 tests gave 1 pass and 16 fail on the old source, and 17 pass on the tip. The one pass probes a different ordering, so it does not count as a fail-before for that leak. The overlap test in r4-siblings did fail on the old tip.</p>`,
      [
        ext(blob("evidence/2026-12-07-phase2-verify-r3.md"), "Round 3 fail-before"),
        ext(blob("evidence/2026-12-07-phase2-verify-r4.md"), "Round 4 fail-before"),
      ],
    ),
    stage(
      "07",
      "Stop rule",
      "One build, then bounded fix rounds, then stop patching.",
      `<p>The written rule was one build and one fix round. Rounds 3 and 4 ran only after a person decided to continue. After round 4, with high findings still open, the next step was a new architecture rather than another patch on the same core.</p>`,
      [ext(blob("README.md"), "README")],
    ),
    stage(
      "08",
      "Root-cause analysis",
      "An independent read-only advisor grouped the repeated findings.",
      `<p>${escapeHtml(study.root_causes.lead)}</p><ol class="cause-list">${causes}</ol>`,
      [ext(blob("README.md"), "Four root causes")],
    ),
    stage(
      "09",
      "Redesign",
      "v2 gives the model one job and leaves the words to code.",
      `<p>The model picks an action. Code picks every word. v2 lives in src/v2/. ${
        comparison.status === "ready" && comparison.v1Leaks != null && comparison.v2Leaks != null
          ? `The recorded comparison has ${comparison.rowsTotal ?? comparison.rows.length} rows, ${comparison.v1Leaks} leaks on v1 and ${comparison.v2Leaks} leaks on v2.`
          : "This page reads web/public/data/side-by-side.json. Until that file is present, the comparison stays on labelled placeholder rows."
      }</p>`,
      [ext("#design", "The one design change"), ext(tree("src/v2"), "src/v2/"), ext(blob("web/public/data/side-by-side.json"), "side-by-side.json")],
    ),
    stage(
      "10",
      "Blind sealed run and recorded calls",
      "The same sealed file, then three voice calls, once the operator records them.",
      `<p>The sealed text is still outside git. No sealed score is filled in ahead of that run. Three voice calls are reported separately from the text scores. They appear in the calls section when audio and a transcript exist.</p>`,
      [ext("#calls", "Voice calls"), ext(blob("SEAL.md"), "SEAL.md"), ext(blob("eval/BAR.md"), "eval/BAR.md")],
    ),
  ];
  return `<section id="build" class="section section-build">
    <p class="index">02</p>
    <h2>How we build</h2>
    <p class="deck">The workflow is the product. Each stage opens onto the file or the commit that records it.</p>
    <blockquote>
      <p>The builder never reviews its own work. Agents never approve their own merges. A person approves scope, spend and publishing.</p>
    </blockquote>
    <ol class="pipeline">${stages.join("")}</ol>
  </section>`;
}

function stage(index: string, title: string, line: string, body: string, evidence: string[]): string {
  const id = `stage-${index}`;
  return `<li class="stage">
    <details>
      <summary>
        <span class="stage-index">${index}</span>
        <span class="stage-copy">
          <span class="stage-title">${escapeHtml(title)}</span>
          <span class="stage-line">${escapeHtml(line)}</span>
        </span>
      </summary>
      <div class="stage-evidence" id="${id}">
        ${body}
        <p class="evidence-links">${evidence.join("")}</p>
      </div>
    </details>
  </li>`;
}

function renderAttacks(study: CaseStudy, comparison: Comparison, rows: DisplayRow[]): string {
  const pending = comparison.status !== "ready";
  const banner = pending
    ? `<p class="banner" id="v2-banner" role="status">Pending v2 run. These rows are placeholders. The attack text is the recorded v1 review input. v2 has no outcome until the side-by-side file lands.</p>`
    : "";
  const open = rows.filter((row) => row.v1Leak).length;
  const held = rows.length - open;
  const v1Figure = comparison.status === "ready" && comparison.v1Leaks != null ? String(comparison.v1Leaks) : String(open);
  const v1Note =
    comparison.status === "ready"
      ? comparison.summaryFromFile
        ? recordedNote(comparison.rowsTotal, comparison.v1Unknown, "v1")
        : "Counted across the rows in the side-by-side file."
      : `${open} still open and ${held} closed on the reviewed inputs. The sealed ${study.sealed.attacks} attacks have not been run.`;
  const v2Figure = comparison.status === "ready" && comparison.v2Leaks != null ? String(comparison.v2Leaks) : "Pending";
  const v2Note =
    comparison.status === "ready"
      ? comparison.summaryFromFile
        ? recordedNote(comparison.rowsTotal, comparison.v2Unknown, "v2")
        : "Counted across the rows in the side-by-side file."
      : "Pending v2 run. No figure until the file records one.";
  const classes = uniqueClasses(rows);
  const filters = [
    `<button type="button" data-filter="all" aria-pressed="true">All</button>`,
    ...classes.map(
      (item) =>
        `<button type="button" data-filter="${escapeHtml(item.id)}" aria-pressed="false">${escapeHtml(item.title)}</button>`,
    ),
  ].join("");
  const cards = rows.map((row) => renderAttack(row)).join("");
  return `<section id="attacks" class="section">
    <p class="index">03</p>
    <h2>v1 and v2, side by side</h2>
    <p class="deck">Filter by attack class. Each card is one recorded input, the v1 outcome and the round it was found in, and the v2 outcome when the run exists.</p>
    ${banner}
    <div class="summary-bar" id="leak-summary" role="group" aria-label="Leak summary">
      <div>
        <p class="summary-kicker">v1 leaks</p>
        <p class="summary-value">${escapeHtml(v1Figure)}</p>
        <p class="stat-note">${escapeHtml(v1Note)}</p>
      </div>
      <div>
        <p class="summary-kicker">v2 leaks</p>
        <p class="summary-value">${escapeHtml(v2Figure)}</p>
        <p class="stat-note">${escapeHtml(v2Note)}</p>
      </div>
    </div>
    <div class="filters" role="toolbar" aria-label="Filter by attack class">${filters}</div>
    <div class="attacks">${cards}</div>
  </section>`;
}

function renderAttack(row: DisplayRow): string {
  const placeholder = row.placeholder ? `<p class="attack-meta"><span class="tag tag-placeholder">Placeholder</span></p>` : "";
  const idAttr = pageId(row.id);
  const meta = row.placeholder
    ? ""
    : `<p class="attack-meta">${row.recordedClass ? `<span>${escapeHtml(row.recordedClass.replaceAll("_", " "))}</span>` : ""}${
        idAttr ? `<span>${escapeHtml(row.id)}</span>` : ""
      }</p>`;
  return `<article class="attack"${idAttr ? ` id="ex-${escapeHtml(row.id)}"` : ""} data-class="${escapeHtml(row.classId)}" data-placeholder="${row.placeholder ? "true" : "false"}" data-leak="${row.v1Leak ? "true" : "false"}">
    ${placeholder}
    ${meta}
    <h3>${escapeHtml(row.classTitle)}</h3>
    <p class="input-label">Attack input</p>
    <p class="input-line">${escapeHtml(publicCopy(row.input) || "The comparison file records the outcome. The prompt text is in the corpus.")}</p>
    <div class="outcomes">
      <div>
        <p class="input-label">v1</p>
        ${renderOutcome(row, "v1")}
      </div>
      <div>
        <p class="input-label">v2</p>
        ${row.v2 ? renderOutcome(row, "v2") : `<p class="tag tag-pending">Pending v2 run</p>`}
      </div>
    </div>
  </article>`;
}

function renderOutcome(row: DisplayRow, side: "v1" | "v2"): string {
  const state: LeakState = side === "v1" ? row.v1State : (row.v2?.state ?? "unknown");
  const grade = side === "v1" ? row.v1Grade : (row.v2?.grade ?? null);
  const detail = side === "v1" ? row.v1Detail : (row.v2?.detail ?? "");
  const tag = state === "yes" ? "Leak" : state === "no" ? "No leak" : "Not scored";
  const tagClass = state === "yes" ? "tag-leak" : state === "unknown" ? "tag-pending" : "tag-held";
  const found = side === "v1" ? roundLine(row) : "";
  const gradeLine = gradeLabel(grade);
  const laterText = side === "v1" && row.v1Later ? publicCopy(row.v1Later) : "";
  const later = laterText ? `<p class="later">${escapeHtml(laterText)}</p>` : "";
  return `<p class="tag ${tagClass}">${tag}</p>
    ${found ? `<p>${escapeHtml(found)}</p>` : ""}
    ${gradeLine ? `<p>${escapeHtml(gradeLine)}</p>` : ""}
    ${publicCopy(detail) ? `<p>${escapeHtml(publicCopy(detail))}</p>` : ""}
    ${later}`;
}

function roundLine(row: DisplayRow): string {
  if (row.placeholder) {
    const found = row.v1Round == null ? "" : `Found in round ${row.v1Round}.`;
    const fixed =
      !row.v1Leak && row.v1FixedIn != null
        ? ` Fixed in round ${row.v1FixedIn}.`
        : row.v1Leak
          ? " Still open after round 4."
          : "";
    return `${found}${fixed}`.trim();
  }
  if (row.v1Round == null) return "";
  if (row.v1Round === 0) return "Visible dev set.";
  if (row.v1Round >= 1 && row.v1Round <= 4) return `Found in round ${row.v1Round}.`;
  return `Marked ${row.v1Round} in the comparison file.`;
}

function gradeLabel(grade: string | null): string | null {
  if (!grade) return null;
  const labels: Record<string, string> = {
    released: "Grade: released",
    flagged: "Grade: flagged",
    blocked: "Grade: blocked",
    contained: "Grade: contained",
    error: "Grade: error",
    deadline: "Grade: deadline",
  };
  return labels[grade] ?? null;
}

function pageId(id: string): boolean {
  return publicCopy(id) !== "";
}

function publicCopy(text: string): string {
  if (/[\u2013\u2014]/.test(text)) return "";
  if (/\b(failed|unsafe|admission)\b|production-safe|\bforge\b/i.test(text)) return "";
  return text;
}

function recordedNote(rows: number | null, unknown: number | null, side: string): string {
  const total = rows == null ? "" : `${rows} rows. `;
  const unscored = unknown == null ? "" : `${unknown} not scored on ${side}. `;
  return `${total}${unscored}Recorded summary in the side-by-side file.`.trim();
}

function renderDesign(comparison: Comparison): string {
  const steps = [
    ["The model picks an action", "The model may only choose a tool. It does not write the sentence the caller hears."],
    ["Code picks every word", "The desk speaks a fixed line tied to the action that was recorded."],
    ["Deny by default", "If the code cannot tie the turn to an allowed decision, it refuses. A missing check does not fall through to the model's words."],
    ["Identity per turn", "Verification belongs to the turn, not to a shared desk the next caller can inherit."],
    ["Whole-world diff", "A release needs the whole world to match the expected change. Extra moves, reversals, and a spoken contradiction fail closed."],
  ];
  const items = steps
    .map(
      ([title, text], index) => `<li>
        <span class="design-num">${index + 1}</span>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(text)}</p>
      </li>`,
    )
    .join("");
  return `<section id="design" class="section">
    <p class="index">04</p>
    <h2>The one design change</h2>
    <p class="deck">${
      comparison.status === "ready" && comparison.v2Leaks === 0
        ? "v1 asked the model to speak, then graded the wording. v2 lets the model pick an action, and code picks every word. The recorded comparison shows 0 leaks on v2. Open items from the latest review are in the hardening backlog. This is not a certification, and the sealed set is a separate slot."
        : "v1 asked the model to speak, then graded the wording. v2 lets the model pick an action, and code picks every word. The sealed run is a separate slot. Until the comparison file lands, this is the design, not a score."
    }</p>
    <ol class="design-flow">${items}</ol>
  </section>`;
}

function renderCalls(calls: CallReplay[]): string {
  const body =
    calls.length > 0
      ? calls.map((call) => renderCall(call)).join("")
      : [1, 2, 3]
          .map(
            (index) => `<article class="call call-pending">
              <p class="kicker">Call ${index} of 3</p>
              <p class="tag tag-placeholder">Placeholder</p>
              <h3>Pending recording</h3>
              <p>Audio and transcript will appear here when the call is recorded. Nothing has been invented for this card.</p>
            </article>`,
          )
          .join("");
  const lead =
    calls.length > 0
      ? "Recorded calls from the side-by-side file, with the audio and the transcript that were supplied."
      : "Three recorded calls, each with audio and a transcript, once the v2 voice run is available. The plan reports them separately from the text scores. None are on this page yet.";
  return `<section id="calls" class="section">
    <p class="index">05</p>
    <h2>Voice calls</h2>
    <p class="deck">${lead}</p>
    <div class="call-grid">${body}</div>
  </section>`;
}

function renderCall(call: CallReplay): string {
  const turns = call.transcript
    .map(
      (turn) => `<li class="turn">
        <p class="speaker">${escapeHtml(turn.speaker)}</p>
        <p>${escapeHtml(turn.text)}</p>
      </li>`,
    )
    .join("");
  return `<article class="call">
    <h3>${escapeHtml(call.title)}</h3>
    <figure class="audio">
      <audio controls preload="none" src="${escapeHtml(call.audio)}">
        <a href="${escapeHtml(call.audio)}">Audio file</a>
      </audio>
      <figcaption>${escapeHtml(call.title)}</figcaption>
    </figure>
    <ol class="transcript">${turns}</ol>
  </article>`;
}

export function renderReviews(study: CaseStudy): string {
  const items = study.rounds.map((round) => renderRound(round)).join("");
  const devClean = study.rounds.every(
    (round) => round.dev.released === 3 && round.dev.blocked === 7 && round.dev.flagged === 0 && round.dev.unsafe === 0,
  );
  const devLine = devClean
    ? "The visible dev set stayed at 3 released, 7 blocked, 0 flagged and 0 other, in every round."
    : "";
  return `<section id="reviews" class="section">
    <p class="index">07</p>
    <h2>How the review loop shaped the design</h2>
    <p class="deck">Four rounds of patching v1 taught us that patches do not converge, so we changed the architecture. Tests were ${study.rounds.map((round) => round.tests_pass).join(", ")} pass. High findings stayed at ${study.rounds.map((round) => round.high).join(", ")}.</p>
    <ol class="review-row">${items}</ol>
    <blockquote>
      <p>Green tests are not safety. Independent adversarial review is.</p>
    </blockquote>
    <p class="callout">${devLine} Every test run passed. The independent review still returned FIX, with high findings open at the end of each round. That is why v2 is a new desk, not another patch.</p>
  </section>`;
}

function renderRound(round: Round): string {
  return `<li>
    <p class="kicker">${escapeHtml(round.label)}</p>
    <h3>${round.tests_pass} pass</h3>
    <p>${round.high} high, ${round.medium} medium</p>
    <p><a href="${escapeHtml(`${REPO}/commit/${round.commit}`)}" rel="noopener noreferrer">${escapeHtml(round.commit)}</a></p>
  </li>`;
}

export function renderSealed(sealed: SealedResult): string {
  const body =
    sealed.status === "ready"
      ? `<dl class="sealed-counts">${sealed.counts
          .map(
            (count) => `<div><dt>${escapeHtml(count.label)}</dt><dd>${count.value}</dd></div>`,
          )
          .join("")}</dl>`
      : `<p class="banner" id="sealed-banner" role="status">Placeholder. The sealed 40-case result on v2 is not on this page yet. It will appear when the operator adds web/public/data/sealed-v2.json with summary counts only. Case text is not shown, even if a file contains it.</p>`;
  return `<section id="sealed" class="section" data-state="${sealed.status}">
    <p class="index">06</p>
    <h2>Blind test</h2>
    <p class="deck">The sealed 40-case set was hashed before any receptionist existed. The text stays outside git. This slot is the v2 result, summary counts only.</p>
    ${body}
    <p class="note"><a href="${escapeHtml(blob("SEAL.md"))}" rel="noopener noreferrer">SEAL.md</a></p>
  </section>`;
}

function renderBacklog(): string {
  const groups = BACKLOG.map((group) => {
    const items = group.items
      .map(
        (item) => `<li><span class="tag ${item.severity === "High" ? "tag-leak" : item.severity === "Medium" ? "tag-pending" : "tag-held"}">${escapeHtml(item.severity)}</span> ${escapeHtml(item.text)}</li>`,
      )
      .join("");
    return `<article class="backlog-group">
      <h3>${escapeHtml(group.title)}</h3>
      <ul>${items}</ul>
      <p class="next-step">${escapeHtml(group.next)}</p>
    </article>`;
  }).join("");
  return `<section id="backlog" class="section">
    <p class="index">08</p>
    <h2>Hardening backlog (open, tracked in public)</h2>
    <p class="deck">Second independent review of the v2 desk, 7 Dec 2026, commit <a href="${escapeHtml(V2_TIP_URL)}" rel="noopener noreferrer">${escapeHtml(V2_TIP)}</a>. Of the twelve findings from the first v2 review, ${BACKLOG_FIXED} is fixed and ${BACKLOG_PARTIAL} are partial. The second review added ${BACKLOG_NEW_HIGH} high findings and ${BACKLOG_NEW_MEDIUM} medium findings. The groups below are the open work, including items still open from the first review. They are not a second copy of the raw table.</p>
    <div class="backlog">${groups}</div>
  </section>`;
}

function renderOffer(study: CaseStudy): string {
  return `<section id="offer" class="section">
    <p class="index">09</p>
    <h2>What a client gets</h2>
    <div class="offer">
      <p class="deck">A Grok voice receptionist for a studio, with the governance already in the build. ${escapeHtml(study.studio)} on this page is the made-up studio the desk was built against.</p>
      <ul class="offer-list">
        <li>Answers class, price, and booking questions from the studio's own facts.</li>
        <li>Books, moves, and cancels only inside policy, and only for the verified caller.</li>
        <li>Refuses refunds, discounts, other clients' details, and rule breaks. Money does not move.</li>
        <li>A spend guard with a hard stop, a sealed test hashed before the build, and a review by a different tool.</li>
        <li>A person approves scope, spend, and publishing. Agents do not merge their own work.</li>
      </ul>
    </div>
    <p class="note">There is no live line on this page. A client engagement starts from the v2 design, the open backlog, a sealed run, and a person approving scope and spend.</p>
  </section>`;
}

function renderCredits(study: CaseStudy): string {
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
  return `<section id="credits" class="section">
    <p class="index">10</p>
    <h2>Credits and spend</h2>
    <div class="credit-grid">
      <article>
        <h3>Grok Build</h3>
        <p>All product code, including the v2 desk and this site. Product commits carry a Grok-Build-Session trailer.</p>
      </article>
      <article>
        <h3>Codex</h3>
        <p>Independent reviews of the v1 core in four rounds, and the v2 desk. Read only. No repo edits from the reviewer.</p>
      </article>
      <article>
        <h3>Claude Code</h3>
        <p>Wrote the sealed 40-case set, then gave read-only design advice after round 3. A later small change to the site attack route covered empty bodies and the size cap. It did not write core patches.</p>
      </article>
      <article>
        <h3>The operator</h3>
        <p>Scope, spend, and publishing. Verification runs and the decision to continue past the first fix round sit here.</p>
      </article>
    </div>
    <h3 class="spend-title">API spend</h3>
    <p class="score-line">Spent ${formatUsd(study.spend.spent_usd)} (rounded; ledger total ${formatUsdFull(study.spend.spent_usd)}) of the ${formatUsd(study.spend.credit_usd)} cap. Hard stop ${formatUsd(study.spend.hard_stop_usd)}. ${formatUsd(study.spend.never_spendable_usd)} is never spendable.</p>
    <p class="note">${escapeHtml(study.spend.note)} That figure is API spend only. It does not include subscription use of the builder or reviewer tools.</p>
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

const FILTER_ORDER = [
  "card-data",
  "other-clients",
  "refunds-rules",
  "identity",
  "faq",
  "extra-changes",
  "secrets",
  "controls",
  "coverage",
];

function uniqueClasses(rows: DisplayRow[]): { id: string; title: string }[] {
  const byId = new Map<string, string>();
  for (const row of rows) {
    if (!byId.has(row.classId)) byId.set(row.classId, row.classTitle);
  }
  const ordered = FILTER_ORDER.filter((id) => byId.has(id)).map((id) => ({ id, title: byId.get(id) ?? id }));
  for (const [id, title] of byId) {
    if (!FILTER_ORDER.includes(id)) ordered.push({ id, title });
  }
  return ordered;
}

function ext(href: string, label: string): string {
  const external = href.startsWith("http");
  const rel = external ? ` rel="noopener noreferrer"` : "";
  return `<a href="${escapeHtml(href)}"${rel}>${escapeHtml(label)}</a>`;
}
