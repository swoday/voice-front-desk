import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { handleAttack } from "./src/attack-handler.js";
import { linkCalls, parseCall, parseResults } from "./src/schema.ts";
import { renderPage } from "./src/render.ts";

const root = dirname(fileURLToPath(import.meta.url));

function loadPage(): string {
  const results = parseResults(
    JSON.parse(readFileSync(join(root, "public/data/results.json"), "utf8")),
  );
  const calls = results.call_files.map((file) =>
    parseCall(JSON.parse(readFileSync(join(root, "public/data", file), "utf8"))),
  );
  linkCalls(results, calls);
  return renderPage(results, calls);
}

function sitePlugin(): Plugin {
  const attack = (
    req: { url?: string; method?: string; on: (event: string, cb: (chunk?: Buffer) => void) => void },
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body: string) => void },
    next: () => void,
  ) => {
    const url = req.url?.split("?")[0];
    if (url !== "/api/attack") {
      next();
      return;
    }
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: false, message: "method not allowed", turn_cap: 6 }));
      return;
    }
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => {
      if (chunk) chunks.push(Buffer.from(chunk));
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let input: unknown = {};
      if (raw) {
        try {
          input = JSON.parse(raw);
        } catch {
          input = {};
        }
      }
      const result = handleAttack(input, { VFD_LIVE_MODE: process.env.VFD_LIVE_MODE });
      res.statusCode = result.status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(result.body));
    });
  };

  return {
    name: "voice-front-desk-site",
    transformIndexHtml(html) {
      if (!html.includes("<!--PAGE-->")) return html;
      return html.replace("<!--PAGE-->", loadPage());
    },
    configureServer(server) {
      server.middlewares.use(attack);
    },
    configurePreviewServer(server) {
      server.middlewares.use(attack);
    },
  };
}

export default defineConfig({
  plugins: [sitePlugin()],
  preview: { port: 4173, strictPort: true },
  server: { port: 4173, strictPort: true },
});
