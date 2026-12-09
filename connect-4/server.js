/*
 * server.js - Connect 4 game module for the shared arcade server.
 *
 * This no longer listens on its own port. The root server.js imports this
 * module and mounts:
 *   - static files from this folder  under /connect-4/
 *   - the multiplayer API             under /connect-4/api/
 * (both served through lib/rooms.js, the shared long-poll room engine).
 *
 * The rules live in js/rules.js, the same file the browser loads.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRooms } from "../lib/rooms.js";
import { createGame, applyMove } from "./js/rules.js";

export default {
  name: "connect-4",
  root: path.dirname(fileURLToPath(import.meta.url)),
  createController: () => createRooms({ createGame, applyMove }),
};
