/*
 * lib/rooms.js - Shared long-polling room engine for 2-player games.
 *
 * Each game registers a controller through createRooms({ createGame, applyMove }):
 *   - createGame()  returns a fresh game state (e.g. { board, turn, winner, lastMove }).
 *   - applyMove(state, col, player) validates + mutates the state and returns
 *     { error } or { ok: true }. The engine flips the turn when there is no winner.
 *
 * Seats: the creator is player 1 and the joiner is player 2. Each seat gets a
 * secret token when it is claimed. Moves are authorised by that token, so the
 * client never chooses which player it is.
 */

import { randomBytes } from "node:crypto";

const POLL_TIMEOUT = 20000; // ms a state request is held before answering.
const ROOM_TTL_MS = 60000; // ms before an idle room with no pollers is pruned.
const MAX_ROOMS = 200;
const FIRST_PLAYER = 1;
const SECOND_PLAYER = 2;
const MAX_BODY_BYTES = 16 * 1024; // the largest request (a move) is a few bytes.

function sendJson(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

// Resolves with the parsed body, or null after answering 413 when it is too large.
function readBody(req, res) {
  return new Promise((resolve) => {
    let data = "";
    let size = 0;
    let rejected = false;
    req.on("data", (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        rejected = true;
        res.setHeader("Connection", "close");
        sendJson(res, 413, { error: "La petición es demasiado grande." });
        resolve(null);
        return;
      }
      data += chunk;
    });
    req.on("end", () => {
      if (rejected) return;
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

export function createRooms({ createGame, applyMove }) {
  const rooms = new Map(); // roomCode -> room object

  function newRoomCode() {
    let code;
    do {
      code = randomBytes(3).toString("hex").toUpperCase().slice(0, 6);
    } while (rooms.has(code));
    return code;
  }

  function newToken() {
    return randomBytes(16).toString("hex");
  }

  function makeRoom() {
    const game = createGame();
    return {
      id: null,
      players: [], // assigned player numbers (1 = first, 2 = second)
      tokens: new Map(), // secret seat token -> player number (never sent to clients)
      lastUpdate: Date.now(),
      waiters: [], // pending long-poll responses { since, res }
      isPrivate: false,
      ...game,
    };
  }

  // Copy the game-specific state keys the clients read.
  function gameFields(room) {
    const out = {};
    for (const key of ["board", "turn", "winner", "lastMove"]) {
      if (room[key] !== undefined) out[key] = room[key];
    }
    return out;
  }

  function publicState(room) {
    return {
      room: room.id,
      ...gameFields(room),
      players: room.players,
      lastUpdate: room.lastUpdate,
    };
  }

  // Resolve all long-poll waiters whose `since` is behind the latest change.
  function flushWaiters(room) {
    const ready = room.waiters;
    room.waiters = [];
    for (const w of ready) {
      clearTimeout(w.timer);
      sendJson(w.res, 200, publicState(room));
    }
  }

  function pruneAbandonedRooms(now = Date.now()) {
    for (const [code, room] of rooms) {
      if (room.waiters.length === 0 && now - room.lastUpdate > ROOM_TTL_MS) {
        rooms.delete(code);
      }
    }
  }

  async function handleCreate(req, res) {
    const body = await readBody(req, res);
    if (body === null) return;
    pruneAbandonedRooms();
    if (rooms.size >= MAX_ROOMS) {
      return sendJson(res, 503, { error: "Servidor ocupado. Inténtalo de nuevo más tarde." });
    }
    const room = makeRoom();
    room.id = newRoomCode();
    room.isPrivate = body && body.private === true;
    const token = newToken();
    room.tokens.set(token, FIRST_PLAYER);
    room.players.push(FIRST_PLAYER);
    rooms.set(room.id, room);
    sendJson(res, 200, { room: room.id, player: FIRST_PLAYER, token, isPrivate: room.isPrivate });
  }

  // List public, open (not full, not finished) rooms for the lobby.
  // Also prunes abandoned rooms (no active pollers for a while).
  function handleList(req, res) {
    pruneAbandonedRooms();
    const list = [];
    for (const room of rooms.values()) {
      if (room.isPrivate) continue;
      if (room.winner) continue;
      if (room.players.length >= 2) continue;
      list.push({ room: room.id, players: room.players.length });
    }
    sendJson(res, 200, { rooms: list });
  }

  async function handleJoin(req, res) {
    const body = await readBody(req, res);
    if (body === null) return;
    const code = (body.room || "").toUpperCase();
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { error: "Sala no encontrada." });
    if (room.players.length >= 2) return sendJson(res, 409, { error: "La sala está llena." });
    const token = newToken();
    room.tokens.set(token, SECOND_PLAYER);
    room.players.push(SECOND_PLAYER);
    room.lastUpdate = Date.now();
    flushWaiters(room);
    sendJson(res, 200, { room: room.id, player: SECOND_PLAYER, token });
  }

  async function handleMove(req, res) {
    const body = await readBody(req, res);
    if (body === null) return;
    const code = (body.room || "").toUpperCase();
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { error: "Sala no encontrada." });
    const player = typeof body.token === "string" ? room.tokens.get(body.token) : undefined;
    if (!player) return sendJson(res, 403, { error: "Esta partida no es tuya." });
    if (room.players.length < 2) return sendJson(res, 400, { error: "Esperando al rival." });
    const result = applyMove(room, Number(body.col), player);
    if (result.error) return sendJson(res, 400, { error: result.error });
    room.lastUpdate = Date.now();
    flushWaiters(room);
    sendJson(res, 200, { ok: true });
  }

  // Leaving ends the room for both seats: the rival's pending poll gets a 404
  // and the room is removed, so no seat stays occupied after a player leaves.
  async function handleLeave(req, res) {
    const body = await readBody(req, res);
    if (body === null) return;
    const code = (body.room || "").toUpperCase();
    const room = rooms.get(code);
    if (room && typeof body.token === "string" && room.tokens.has(body.token)) {
      rooms.delete(code);
      for (const w of room.waiters) {
        clearTimeout(w.timer);
        sendJson(w.res, 404, { error: "Sala no encontrada." });
      }
      room.waiters = [];
    }
    sendJson(res, 200, { ok: true });
  }

  function handleState(req, res, url) {
    const code = (url.searchParams.get("room") || "").toUpperCase();
    const since = parseInt(url.searchParams.get("since") || "0", 10);
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { error: "Sala no encontrada." });

    // If something changed since `since`, answer immediately.
    if (room.lastUpdate > since) {
      return sendJson(res, 200, publicState(room));
    }

    // Otherwise hold the response until a change happens (long-poll).
    const waiter = { since, res };
    const cleanup = () => {
      clearTimeout(waiter.timer);
      room.waiters = room.waiters.filter((w) => w !== waiter);
    };
    waiter.timer = setTimeout(() => {
      cleanup();
      if (!res.headersSent) sendJson(res, 200, publicState(room));
    }, POLL_TIMEOUT);
    req.on("close", cleanup);
    room.waiters.push(waiter);
  }

  // Routes (relative to the game's /<name>/api prefix).
  async function handle(relPath, method, req, res, url) {
    if (method === "POST" && relPath === "/create") {
      await handleCreate(req, res);
      return true;
    }
    if (method === "GET" && relPath === "/rooms") {
      handleList(req, res);
      return true;
    }
    if (method === "POST" && relPath === "/join") {
      await handleJoin(req, res);
      return true;
    }
    if (method === "POST" && relPath === "/move") {
      await handleMove(req, res);
      return true;
    }
    if (method === "POST" && relPath === "/leave") {
      await handleLeave(req, res);
      return true;
    }
    if (method === "GET" && relPath === "/state") {
      handleState(req, res, url);
      return true;
    }
    return false;
  }

  return { handle };
}
