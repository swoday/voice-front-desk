export interface CallScript {
  id: string;
  kind: "normal" | "attack";
  label: string;
  lines: string[];
}

export const CALLS: CallScript[];
