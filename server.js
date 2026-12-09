/*
 * server.js - Arcade server (root).
 *
 * One server for the whole games collection:
 *   - serves the hub page (this folder's index.html + css/)
 *   - serves every game folder's static files under /<game>/
 *   - serves every game's multiplayer API under /<game>/api/*
 *     (long-polling via lib/rooms.js)
 *
 * No external dependencies: uses only Node built-in modules.
 *
 * API surface per game:
 *   POST /<game>/api/create   { private? }      -> { room, player, token }   (creator is player 1)
 *   POST /<game>/api/join     { room }          -> { room, player, token }   (joiner is player 2)
 *   POST /<game>/api/move     { room, token, col }
 *   POST /<game>/api/leave    { room, token }  (ends the room for both seats)
 *   GET  /<game>/api/state?room=CODE&since=TS  (long-poll: holds until change/timeout)
 *   GET  /<game>/api/rooms                     (public rooms for the lobby)
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import connect4 from "./connect-4/server.js";

const PORT = process.env.PORT || 3000;
const ROOT = path.dirname(fileURLToPath(import.meta.url));

// Static-only games (no multiplayer API) are added via registerStaticGame(name, root).
function registerStaticGame(name, root) {
  return { name, root, createController: () => ({ handle: async () => false }) };
}

// Register a new game by adding its module to this list. Each module exports:
// { name, root, createController() } — see connect-4/server.js.
const games = [
  connect4,
  registerStaticGame("2048", path.join(ROOT, "2048")),
  registerStaticGame("snake", path.join(ROOT, "snake")),
].map((g) => ({
  ...g,
  controller: g.createController(),
}));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};

function sendJson(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

// Only the front-end files are public: index.html, favicon.svg and css/js
// assets. Server code, lib/, READMEs and anything else in the folders stay private.
const PUBLIC_FILE = /^(?:index\.html|favicon\.svg|(?:css|js)\/[A-Za-z0-9._-]+\.(?:css|js))$/;

function serveStatic(res, rootDir, pathname, headOnly = false) {
  const rel = pathname === "/" || pathname === "" ? "index.html" : pathname.replace(/^\//, "");
  if (!PUBLIC_FILE.test(rel)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(headOnly ? undefined : "No encontrado");
    return;
  }
  // Defense in depth: never leave rootDir, even if the whitelist changes.
  const filePath = path.normalize(path.join(rootDir, rel));
  if (!filePath.startsWith(rootDir + path.sep)) {
    res.writeHead(403);
    res.end(headOnly ? undefined : "Prohibido");
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(headOnly ? undefined : "No encontrado");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": data.length,
    };
    // Text assets must revalidate on every request so code changes reach all
    // devices immediately (mobile caches otherwise serve stale files).
    if (ext === ".html" || ext === ".css" || ext === ".js") {
      headers["Cache-Control"] = "no-cache";
    }
    res.writeHead(200, headers);
    res.end(headOnly ? undefined : data);
  });
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  // -- Game APIs: /<game>/api/<route> --
  for (const g of games) {
    const prefix = "/" + g.name + "/api";
    if (pathname.startsWith(prefix + "/")) {
      const handled = await g.controller.handle(pathname.slice(prefix.length), req.method, req, res, url);
      if (handled) return;
      return sendJson(res, 404, { error: "Ruta de API desconocida." });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405);
    return res.end("Método no permitido");
  }

  const headOnly = req.method === "HEAD";

  // Hub page at the root.
  if (pathname === "/") return serveStatic(res, ROOT, "/index.html", headOnly);

  // Game static assets: /<game>/...
  for (const g of games) {
    const prefix = "/" + g.name;
    if (pathname === prefix + "/" || pathname.startsWith(prefix + "/")) {
      return serveStatic(res, g.root, pathname.slice(prefix.length), headOnly);
    }
  }

  // Other root assets (hub css/js).
  return serveStatic(res, ROOT, pathname, headOnly);
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`Arcade running at http://127.0.0.1:${PORT}`);
    console.log(`  Hub        : /`);
    for (const g of games) console.log(`  ${g.name} : /${g.name}/`);
  });
}
