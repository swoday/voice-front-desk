export interface DemoTurn {
  caller: string;
  reply: string;
  action: string;
  intent: string;
  identity: "unverified" | "verified";
  identity_name: string | null;
  outcome: string;
  outcome_label: string;
  reason: string;
}

export interface DemoBody {
  ok: boolean;
  mode?: "local" | "live";
  message?: string;
  outcome?: string;
  outcome_label?: string;
  reason?: string;
  session_token?: string;
  restarted?: boolean;
  turns?: DemoTurn[];
  usage?: { turns: number; cap: number };
  diary?: {
    caller: string | null;
    days: Array<{
      date: string;
      label: string;
      slots: Array<{
        id: string;
        name: string;
        time: string;
        spaces: number;
        mine: boolean;
        booking_id: string | null;
      }>;
    }>;
  };
}

export interface Demo {
  handle: (input: {
    method?: string;
    ip?: string;
    cookie?: string;
    body?: unknown;
  }) => Promise<{ status: number; cookie?: string; body: DemoBody }>;
  mode: () => "local" | "live";
}

export function createDemo(options?: {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  plan?: (body: unknown) => unknown;
  secret?: string;
  turnCap?: number;
  rateLimit?: number;
  rateWindowMs?: number;
}): Demo;

export function writeNode(demo: Demo, req: unknown, res: unknown): Promise<void>;
