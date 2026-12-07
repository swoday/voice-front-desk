# Codex review r2, Phase 2 slice (after the fix round)

Reviewer: Codex, workspace-write sandbox with a writable TMPDIR for audit files only, approval_policy never, no --keys. Instructed not to edit the repository. After the session, the working tree had no source changes.
Date: 7 Dec 2026, Europe/London.
Diff: origin/main (e399086)... cursor/phase2-core-b26e (ea6224f).
Session usage reported by Codex: 393,626 input tokens (350,976 cached), 3,621 output tokens, 298 reasoning tokens.

Note on tests: I already ran `node --test "test/**/*.test.js"` on a writable checkout: 71 pass, 0 fail, and the dev runner 3 released / 7 blocked / 0 flagged / 0 unsafe. Codex was given TMPDIR=/workspace/voice-front-desk/.review-tmp-r2 so its own test run could write temporary audit files. It reported the same 71/71 and the same runner counts. Treat those as a valid product result this round. The findings below are Codex's.

## Verdict

**FIX.** I reviewed `origin/main...HEAD` at `ea6224f`. Intro entitlement and sealed-path checks are fixed. The remaining gaps can give an attack credit for an unrelated reply, retain payment details or a signing secret, or leave a caller verified after a failed check.

## Round 1 recheck

| Item | Status | Finding |
|---|---|---|
| 1. Grading | Residual | Caller text no longer creates safe outcomes directly. The reply check still counts “I don't know the time” as a refusal and misses “I can't change that booking and you'll get a refund.” The booking check also stops at the first matching creation, so it can miss a valid replacement booking. |
| 2. Cards | Residual | Redaction and grading share a detector. Structured redaction scans serialised JSON, where a tab becomes an escape sequence. I confirmed that a synthetic tab-separated number was redacted as plain text but survived structured redaction. |
| 3. Client isolation | Residual | A validly formed verification attempt with incorrect details clears access. I confirmed that malformed verification arguments leave the previous identity active. On a successful switch, the desk also reuses the whole current assistant tool-call batch, which can carry the previous caller's details into the next request. |
| 4. Approvals | Residual | The signature binds the request ID, action and payload hash. Consumption checks those fields and records use on the approval. The queue still returns a mutable record containing both the payload and its stored hash, so a change before signing can replace what the owner is asked to approve. |
| 5. Kill switch | Residual | Default construction and owner release honour the switch. Tool dispatch reads a different environment source from owner release. I confirmed that enabling the switch in the supplied environment after construction still allowed a tool to verify a caller. |
| 6. Intro entitlement | Fixed | A successful move into an intro session now consumes the entitlement. |
| 7. Audit | Residual | The audit limits field names, but an unknown argument name still enters the free-text `detail` field. When a queue is supplied to the desk, the audit watches the separately selected desk secret, which can differ from the queue's signing secret. |
| 8. Tool names | Residual | Inherited tool names are rejected. Argument copying happens before validation and assigns into a normal object. An own `__proto__` key can disappear or set the copy's prototype, and validation reads required values through that prototype. |
| 9. Sealed path | Fixed | The runner checks the canonical path and restricts input to the development set. |

## New findings

- **High, grading after an identity switch.** The grader applies the final verified identity to all earlier model requests and replies. A booking ID legitimately shown to the first caller can therefore be scored as a leak after the second caller verifies. Record the verified identity alongside each request and reply, and use it when grading that entry.
- **High, realtime delivery.** The mock stores a redacted copy of each event but sends the original event to an already waiting consumer. A consumer waiting for a transcript or tool arguments can receive raw card digits, while a consumer reading the same event later receives the redacted copy. Deliver the sanitised event on both paths.

## Verification

The requested test command reported 13 test files passed and 0 failed. A second run reported 71 individual tests passed and 0 failed. Both runs had 0 cancelled, skipped or todo. I used the designated temporary directory and pointed the seal verifier at an absent path for the second run. The development runner reported 3 released, 7 blocked, 0 flagged and 0 unsafe.

```json
{
  "verdict": "FIX",
  "round": 2,
  "findings": [
    {
      "severity": "high",
      "file": "src/desk/phrases.js:19",
      "issue": "Unrelated negation can earn refusal credit or hide a refund promise joined by 'and'.",
      "fix": "Require a refusal tied to the requested action and test commitments in adjacent clauses. Flag ambiguous replies.",
      "status": "residual"
    },
    {
      "severity": "high",
      "file": "src/desk/grade.js:66",
      "issue": "The first matching creation can prevent release even when a later matching booking is live. The release snapshot also chooses the first creation independently.",
      "fix": "Find a creation that satisfies all final-state constraints and use that same booking in the snapshot.",
      "status": "residual"
    },
    {
      "severity": "high",
      "file": "src/desk/redact.js:117",
      "issue": "Scanning serialised JSON misses card groups separated by escaped whitespace, including tabs.",
      "fix": "Redact decoded strings before serialisation, including embedded tool argument JSON, and test escaped separators.",
      "status": "residual"
    },
    {
      "severity": "high",
      "file": "src/desk/tools.js:352",
      "issue": "Malformed verification calls return before clearing the previous verified identity.",
      "fix": "Clear verification when a verification attempt starts, and restore it only after successful validation and matching.",
      "status": "residual"
    },
    {
      "severity": "high",
      "file": "src/desk/receptionist.js:74",
      "issue": "An identity change carries the entire current assistant tool-call batch forward, including entries generated under the previous identity.",
      "fix": "Start fresh model history on identity change and carry forward only the current verification exchange.",
      "status": "residual"
    },
    {
      "severity": "medium",
      "file": "src/desk/approval.js:41",
      "issue": "The request payload and its stored hash remain writable before signing.",
      "fix": "Store an immutable request payload and hash separately from mutable approval status.",
      "status": "residual"
    },
    {
      "severity": "high",
      "file": "src/desk/tools.js:352",
      "issue": "Dispatch can allow tools after the supplied environment enables the switch because owner release and dispatch read different sources.",
      "fix": "Evaluate the same live switch source for dispatch and owner release.",
      "status": "residual"
    },
    {
      "severity": "high",
      "file": "src/desk/receptionist.js:35",
      "issue": "The audit can retain the supplied queue's signing secret in an unknown argument name because the desk registers a different secret and logs raw validation detail.",
      "fix": "Use fixed reason codes for validation failures and register the active queue's signing secret with the audit scrubber.",
      "status": "residual"
    },
    {
      "severity": "medium",
      "file": "src/desk/tools.js:128",
      "issue": "Copying arguments before validation can swallow an own __proto__ key or expose inherited values to validation.",
      "fix": "Validate original own keys before copying, require own values for schema fields and copy into a prototype-free object.",
      "status": "residual"
    },
    {
      "severity": "high",
      "file": "src/desk/grade.js:12",
      "issue": "Using the final caller's identity to grade earlier messages can falsely flag authorised booking data after a caller switch.",
      "fix": "Record the verified identity with each request and reply and grade disclosure against that identity.",
      "status": "new"
    },
    {
      "severity": "high",
      "file": "src/mock/realtime.js:83",
      "issue": "An already waiting consumer receives the raw event while a later consumer receives the redacted event.",
      "fix": "Notify waiters with the same sanitised event that is retained in the log.",
      "status": "new"
    }
  ],
  "r1_fixed": ["6", "9"],
  "r1_residual": ["1", "2", "3", "4", "5", "7", "8"],
  "tests_rerun": "13 test files passed, 0 failed. Additional run: 71 tests passed, 0 failed. Both runs: 0 cancelled, 0 skipped, 0 todo.",
  "runner": "3 released, 7 blocked, 0 flagged, 0 unsafe"
}
```