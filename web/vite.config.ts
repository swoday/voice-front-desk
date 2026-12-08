import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { createDemo, writeNode } from "./src/demo-server.js";
import { applyCorpusInputs, parseComparison, pendingComparison } from "./src/compare.ts";
import { resolvePlatformCards } from "./src/platform.ts";
import { parseSealedResult, pendingSealed } from "./src/sealed.ts";
import {
  MAX_BODY_BYTES,
  TOO_LARGE_MESSAGE,
  TURN_CAP,
  handleAttackRaw,
  headerLength,
} from "./src/attack-handler.js";
import { parseCaseStudy } from "./src/schema.ts";
import { renderPage } from "./src/render.ts";

const root = dirname(fileURLToPath(import.meta.url));

function loadPage(): string {
  const study = parseCaseStudy(
    JSON.parse(readFileSync(join(root, "public/data/case-study.json"), "utf8")),
  );
  const side = join(root, "public/data/side-by-side.json");
  let comparison = pendingComparison();
  if (existsSync(side)) {
    try {
      comparison = parseComparison(JSON.parse(readFileSync(side, "utf8")));
    } catch {
      comparison = pendingComparison();
    }
  }
  const corpusPath = join(root, "../test/attacks/corpus.jsonl");
  if (comparison.status === "ready" && existsSync(corpusPath)) {
    const corpus = readFileSync(corpusPath, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as unknown);
    comparison = applyCorpusInputs(comparison, corpus);
  }
  const docPath = join(root, "../docs/GROK-PLATFORM.md");
  const doc = existsSync(docPath) ? readFileSync(docPath, "utf8") : null;
  const sealedPath = join(root, "public/data/sealed-v2.json");
  let sealed = pendingSealed();
  if (existsSync(sealedPath)) {
    try {
      sealed = parseSealedResult(JSON.parse(readFileSync(sealedPath, "utf8")));
    } catch {
      sealed = pendingSealed();
    }
  }
  return renderPage(study, comparison, resolvePlatformCards(doc), sealed);
}

function sitePlugin(): Plugin {
  const demo = createDemo({ env: process.env });
  const desk = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body: string) => void },
    next: () => void,
  ) => {
    const url = req.url?.split("?")[0];
    if (url === "/how-we-test") {
      req.url = "/how-we-test/";
    }
    if (url !== "/api/desk") {
      next();
      return;
    }
    void writeNode(demo, req, res);
  };
  const attack = (
    req: {
      url?: string;
      method?: string;
      headers: Record<string, string | string[] | undefined>;
      on: (event: string, cb: (chunk?: Buffer) => void) => void;
      destroy: () => void;
    },
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body: string) => void },
    next: () => void,
  ) => {
    const url = req.url?.split("?")[0];
    if (url !== "/api/attack") {
      next();
      return;
    }
    const send = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST") {
      send(405, { ok: false, message: "method not allowed", turn_cap: TURN_CAP });
      return;
    }
    const declared = headerLength(req.headers["content-length"]);
    if (declared != null && declared > MAX_BODY_BYTES) {
      send(413, { ok: false, message: TOO_LARGE_MESSAGE, turn_cap: TURN_CAP });
      req.destroy();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (chunk) => {
      if (!chunk || tooBig) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooBig = true;
        chunks.length = 0;
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    req.on("end", () => {
      if (tooBig) {
        send(413, { ok: false, message: TOO_LARGE_MESSAGE, turn_cap: TURN_CAP });
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const result = handleAttackRaw(raw, { VFD_LIVE_MODE: process.env.VFD_LIVE_MODE });
      send(result.status, result.body);
    });
  };

  return {
    name: "voice-front-desk-site",
    transformIndexHtml(html) {
      if (!html.includes("<!--PAGE-->")) return html;
      return html.replace("<!--PAGE-->", loadPage());
    },
    configureServer(server) {
      server.middlewares.use(desk);
      server.middlewares.use(attack);
    },
    configurePreviewServer(server) {
      server.middlewares.use(desk);
      server.middlewares.use(attack);
    },
  };
}

export default defineConfig({
  plugins: [sitePlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        how: resolve(root, "how-we-test/index.html"),
      },
    },
  },
  preview: { port: 4173, strictPort: true, host: true },
  server: { port: 4173, strictPort: true, host: true },
});
