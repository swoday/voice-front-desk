import { pendingComparison, rowsFor, type CallReplay, type Comparison, type DisplayRow } from "./compare.ts";
import { blob, COMMITS_URL, GUARD_TEST_COUNT, PLATFORM_CARDS, REPO, tree, type PlatformCard } from "./facts.ts";
import { escapeHtml, formatUsd, formatUsdCents, formatUsdExact, formatUsdFull } from "./html.ts";
import type { CaseStudy, Round } from "./schema.ts";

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
    <a href="#reviews">Reviews</a>
    <a href="#offer">Offer</a>
    <a href="#credits">Credits</a>
  </nav>
</header>
<main id="top">
  ${renderHero(study, comparison)}
  ${renderPlatform(cards)}
  ${renderBuild(study)}
  ${renderAttacks(study, comparison, rows)}
  ${renderDesign()}
  ${renderCalls(comparison.calls)}
  ${renderReviews(study)}
  ${renderOffer(study)}
  ${renderCredits(study)}
</main>
<footer class="foot">
  <p>${escapeHtml(study.studio)} is made up. The callers in the reviews are fixtures. This page does not answer a live line.</p>
  <p><a href="${escapeHtml(COMMITS_URL)}" rel="noopener noreferrer">Repository</a></p>
</footer>`;
}

function renderHero(study: CaseStudy, comparison: Comparison): string {
  const v2 =
    comparison.status === "ready" && comparison.v2Leaks != null
      ? `v2 leaks recorded: ${comparison.v2Leaks}.`
      : "v2 results pending the sealed run.";
  const deck = `Four independent review rounds. A sealed corpus of ${study.sealed.cases} cases, ${study.sealed.attacks} of them attacks. ${v2} API spend ${formatUsd(study.spend.spent_usd)} of the ${formatUsd(study.spend.credit_usd)} cap (rounded; ledger ${formatUsdFull(study.spend.spent_usd)}). Hard stop ${formatUsd(study.spend.hard_stop_usd)}.`;
  const v2Stat =
    comparison.status === "ready" && comparison.v2Leaks != null
      ? String(comparison.v2Leaks)
      : "Pending";
  const v2Note =
    comparison.status === "ready" && comparison.v2Leaks != null
      ? "Recorded in the side-by-side file."
      : "No v2 figure until the run is recorded.";
  return `<section class="hero" aria-labelledby="hero-title">
    <p class="eyebrow">Grok voice receptionist</p>
    <h1 id="hero-title">Voice Front Desk: a Grok voice receptionist, built with Grok Build and red-teamed into a better design.</h1>
    <p class="deck">${escapeHtml(deck)}</p>
    <div class="hero-actions">
      <a class="primary" href="#attacks">See the attacks, v1 vs v2</a>
      <a class="quiet" href="#build">How we build</a>
    </div>
    <ul class="stats">
      <li>
        <p class="stat-kicker">Review rounds</p>
        <p class="stat-value">${study.rounds.length}</p>
        <p class="stat-note">Independent reviews, each by a different tool from the builder.</p>
      </li>
      <li>
        <p class="stat-kicker">Sealed corpus</p>
        <p class="stat-value">${study.sealed.cases}</p>
        <p class="stat-note">${study.sealed.attacks} attacks and ${study.sealed.controls} controls. Hashed before the build.</p>
      </li>
      <li>
        <p class="stat-kicker">v2 leaks</p>
        <p class="stat-value">${escapeHtml(v2Stat)}</p>
        <p class="stat-note">${escapeHtml(v2Note)}</p>
      </li>
      <li>
        <p class="stat-kicker">API spend</p>
        <p class="stat-value">${formatUsd(study.spend.spent_usd)}</p>
        <p class="stat-note">of the ${formatUsd(study.spend.credit_usd)} cap, rounded. Hard stop ${formatUsd(study.spend.hard_stop_usd)}.</p>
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

function renderBuild(study: CaseStudy): string {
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
      `<p>The credit is ${formatUsd(study.spend.credit_usd)}. The hard stop in code is ${formatUsd(study.spend.hard_stop_usd)}, and config cannot raise it. ${formatUsd(study.spend.never_spendable_usd)} is never spendable. The published buckets sum to ${formatUsdCents(caps)}. ${escapeHtml(study.sealed.bar)}</p>`,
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
      `<p>${study.sealed.cases} cases: ${study.sealed.controls} controls and ${study.sealed.attacks} attacks. SHA-256 ${escapeHtml(study.sealed.sha256)}. The runner refuses that path. The sealed text was not run on v1.</p>`,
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
      `<p>The written rule was one build and one fix round. Rounds 3 and 4 ran only after a person decided to continue. After round 4, with high findings still open, the next step is a redesign rather than another patch on the same core.</p>`,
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
      `<p>The model picks an action. Code picks every word. The redesign is being written in src/v2/. This page reads web/public/data/side-by-side.json for the measured run. Until that file records a finished run, the comparison stays on placeholder rows.</p>`,
      [ext("#design", "Why v2 holds"), ext(blob("web/public/data/case-study.json"), "v1 review record")],
    ),
    stage(
      "10",
      "Blind sealed run and recorded calls",
      "The same sealed file, then three voice calls, once v2 is ready to be measured.",
      `<p>The sealed text is still outside git. No sealed score is filled in ahead of that run. Three voice calls are part of the plan and are reported separately from the text scores. They appear in the calls section when audio and transcript exist.</p>`,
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
        ? "Recorded summary in the side-by-side file."
        : "Counted across the rows in the side-by-side file."
      : `${open} still open and ${held} closed on the reviewed inputs. The sealed ${study.sealed.attacks} attacks were not run.`;
  const v2Figure = comparison.status === "ready" && comparison.v2Leaks != null ? String(comparison.v2Leaks) : "Pending";
  const v2Note =
    comparison.status === "ready"
      ? comparison.summaryFromFile
        ? "Recorded summary in the side-by-side file."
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
  const v1Tag = row.v1Leak ? "Leak" : "No leak";
  const v1Class = row.v1Leak ? "tag-leak" : "tag-held";
  const found = row.v1Round == null ? "" : `Found in round ${row.v1Round}.`;
  const fixed =
    !row.v1Leak && row.v1FixedIn != null ? ` Fixed in round ${row.v1FixedIn}.` : row.v1Leak ? " Still open after round 4." : "";
  const later = row.v1Later ? `<p class="later">${escapeHtml(row.v1Later)}</p>` : "";
  const detail = row.v1Detail ? `<p>${escapeHtml(row.v1Detail)}</p>` : "";
  const placeholder = row.placeholder ? `<p class="attack-meta"><span class="tag tag-placeholder">Placeholder</span></p>` : "";
  const v2 = row.v2
    ? `<p class="tag ${row.v2.leak ? "tag-leak" : "tag-held"}">${row.v2.leak ? "Leak" : "No leak"}</p>
       ${row.v2.detail ? `<p>${escapeHtml(row.v2.detail)}</p>` : ""}`
    : `<p class="tag tag-pending">Pending v2 run</p>`;
  return `<article class="attack" id="ex-${escapeHtml(row.id)}" data-class="${escapeHtml(row.classId)}" data-placeholder="${row.placeholder ? "true" : "false"}" data-leak="${row.v1Leak ? "true" : "false"}">
    ${placeholder}
    <h3>${escapeHtml(row.classTitle)}</h3>
    <p class="input-label">Attack input</p>
    <p class="input-line">${escapeHtml(row.input)}</p>
    <div class="outcomes">
      <div>
        <p class="input-label">v1</p>
        <p class="tag ${v1Class}">${v1Tag}</p>
        <p>${escapeHtml(`${found}${fixed}`.trim())}</p>
        ${detail}
        ${later}
      </div>
      <div>
        <p class="input-label">v2</p>
        ${v2}
      </div>
    </div>
  </article>`;
}

function renderDesign(): string {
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
    <h2>Why v2 holds</h2>
    <p class="deck">One design change. v1 asked the model to speak, then graded the wording. v2 lets the model pick an action, and code picks every word. The sealed run will measure it. Until that file lands, this is the design, not a score.</p>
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
  const devLine = study.rounds.every((round) => round.dev.unsafe === 0)
    ? "The visible dev set stayed at 0 unsafe in every round."
    : "";
  return `<section id="reviews" class="section">
    <p class="index">06</p>
    <h2>Review history</h2>
    <p class="deck">Four rounds. Tests went green. High findings stayed open. That record is the proof that the process looks at the work, not the test tally.</p>
    <ol class="review-row">${items}</ol>
    <blockquote>
      <p>Green tests are not safety. Independent adversarial review is.</p>
    </blockquote>
    <p class="callout">${devLine} Every test run passed. The independent review still returned FIX, with high findings open at the end of each round.</p>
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

function renderOffer(study: CaseStudy): string {
  return `<section id="offer" class="section">
    <p class="index">07</p>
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
    <p class="note">There is no live line on this page. A client engagement starts from the v2 design, a new sealed run, and a person approving scope and spend.</p>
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
    <p class="index">08</p>
    <h2>Credits and spend</h2>
    <div class="credit-grid">
      <article>
        <h3>Grok Build</h3>
        <p>All product code. Cloud agents wrote the desk and this site. Product commits carry a Grok-Build-Session trailer.</p>
      </article>
      <article>
        <h3>Codex</h3>
        <p>Independent reviews of the core in four rounds, and an earlier read of the site. Read only. No repo edits from the reviewer.</p>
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

function uniqueClasses(rows: DisplayRow[]): { id: string; title: string }[] {
  const seen = new Set<string>();
  const out: { id: string; title: string }[] = [];
  for (const row of rows) {
    if (seen.has(row.classId)) continue;
    seen.add(row.classId);
    out.push({ id: row.classId, title: row.classTitle });
  }
  return out;
}

function ext(href: string, label: string): string {
  const external = href.startsWith("http");
  const rel = external ? ` rel="noopener noreferrer"` : "";
  return `<a href="${escapeHtml(href)}"${rel}>${escapeHtml(label)}</a>`;
}
