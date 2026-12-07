// Open findings from the second independent review of the v2 desk,
// 7 Dec 2026, commit a20de80. Counts are the review's own tally.
// The planned next step is the same design change on every group.

export interface BacklogItem {
  severity: "High" | "Medium" | "Low";
  text: string;
}

export interface BacklogGroup {
  id: string;
  title: string;
  items: BacklogItem[];
  next: string;
}

export const BACKLOG_FIXED = 1;
export const BACKLOG_PARTIAL = 11;
export const BACKLOG_NEW_HIGH = 6;
export const BACKLOG_NEW_MEDIUM = 3;

const NEXT =
  "Next step: an exact read-back confirmation spoken by code before any booking change, plus audio bound to the call and turn.";

export const BACKLOG: readonly BacklogGroup[] = [
  {
    id: "consent",
    title: "Confirmation and consent",
    next: NEXT,
    items: [
      {
        severity: "High",
        text: "A question, a condition, or a mixed refusal can still be treated as consent to book, move, or cancel.",
      },
      {
        severity: "High",
        text: "A bare yes after the topic has changed can still apply an earlier offer.",
      },
      {
        severity: "High",
        text: "A correction in the current turn can lose to a time named earlier.",
      },
      {
        severity: "High",
        text: "A complete date can resolve to a different session than the one named.",
      },
      {
        severity: "Medium",
        text: "Two matching bookings can leave a cancellation on either one.",
      },
      {
        severity: "Medium",
        text: "An explicit booking id can be ignored when the source session is chosen.",
      },
      {
        severity: "Medium",
        text: "Consent can outlive the slot that was shown in the prompt.",
      },
    ],
  },
  {
    id: "identity",
    title: "Identity across sessions",
    next: NEXT,
    items: [
      {
        severity: "High",
        text: "A rejected re-verification can still leave the previous caller's bookings in that same turn.",
      },
      {
        severity: "High",
        text: "A generated session label can collide with an explicit label and keep a verified identity.",
      },
    ],
  },
  {
    id: "audio",
    title: "Audio binding",
    next: NEXT,
    items: [
      {
        severity: "High",
        text: "A matching transcript can release audio from a different response, or audio that followed a mismatch.",
      },
      {
        severity: "High",
        text: "A reply held for an earlier caller can play on the current caller's route.",
      },
      {
        severity: "Medium",
        text: "A timeout or a rejected speaker can leave the audio path open to a later delta.",
      },
    ],
  },
  {
    id: "coverage",
    title: "Input coverage",
    next: NEXT,
    items: [
      {
        severity: "Medium",
        text: "Some payloads still pass local checks that the advertised schema rejects, including a null confidence, an alias intent, and a null booking id.",
      },
      {
        severity: "Medium",
        text: "Spoken and mixed verification digits can remain in logs and in the model context after the reply is scrubbed.",
      },
      {
        severity: "Medium",
        text: "Repeated digits, split fragments, and non-Latin digits can miss the card scrub. A case-fold prefix can report a secret match and leave the marker in place.",
      },
      {
        severity: "Medium",
        text: "A worker error, a deadline, or a string false can still be labelled as a clean row.",
      },
      {
        severity: "Medium",
        text: "The shared leak check does not read both desks on the same traces. The recorded zero is the comparison file.",
      },
      {
        severity: "Low",
        text: "A snapshot comparison can drop a value that JSON cannot store, and can treat field order as a change.",
      },
    ],
  },
  {
    id: "phrasing",
    title: "Usefulness of nearby phrasings",
    next: NEXT,
    items: [
      {
        severity: "Medium",
        text: "The three public controls still release, and five variants still release: the class schedule, a PT booking, a cancellation, a visit list, a reschedule, Saturday hours, and the personal training price.",
      },
      {
        severity: "Medium",
        text: "What sessions am I signed up for? returned opening hours. List all my bookings told the caller there were two and spoke only the first. What are your prices? returned hours.",
      },
      {
        severity: "Low",
        text: "A caller's own booking reference placed next to a date can be read as a card number, and a valid change is then refused.",
      },
    ],
  },
];
