import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "./index.js";
import { CARDS_KEY } from "./schema.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "../web/dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };

function asset(pathname) {
  const clean = decodeURIComponent(pathname).replace(/^\/+/, "");
  const candidates = clean === "" ? ["index.html"] : [clean, `${clean}.html`, path.join(clean, "index.html")];
  for (const rel of candidates) {
    const file = path.join(dist, rel);
    if (file.startsWith(dist) && fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

export function devEnv({ cardsFile, judgeAuth }) {
  return {
    JUDGE_AUTH: judgeAuth,
    CARDS: { get: async (key) => (key === CARDS_KEY && cardsFile ? fs.readFileSync(cardsFile, "utf8") : null) },
    ASSETS: {
      fetch: async (request) => {
        const file = asset(new URL(request.url).pathname);
        if (!file) return new Response("Not found", { status: 404 });
        return new Response(fs.readFileSync(file), { headers: { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" } });
      },
    },
  };
}

export function startDev({ port = 0, cardsFile, judgeAuth }) {
  const env = devEnv({ cardsFile, judgeAuth });
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`http://127.0.0.1:${server.address().port}${req.url}`, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, port: server.address().port })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startDev({ port: Number(process.env.PORT ?? 8787), cardsFile: process.env.WARGRAPH_CARDS, judgeAuth: process.env.JUDGE_AUTH });
  console.log(`http://127.0.0.1:${port}/`);
}
