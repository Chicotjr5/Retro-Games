/*
 * multiplayer.js - Online (multiplayer) client using long-polling.
 *
 * Transport (no external libraries), served by the shared arcade server:
 *   - GET  /connect-4/api/state?room=CODE&since=TS  -> long-poll; the server HOLDS the
 *     response until the board changes (or a timeout) then returns the state.
 *   - POST /connect-4/api/create                     -> create a room, join as Red.
 *   - POST /connect-4/api/join   {room}              -> join an existing room as Yellow.
 *   - POST /connect-4/api/move   {room, token, col}  -> submit a move. The token is the
 *     secret the server gave this seat on create/join; it decides which player we are.
 *   - GET  /connect-4/api/rooms                      -> public rooms for the lobby.
 *
 * The client just loops the long-poll to stay in sync with the opponent.
 */

import * as Board from "./rules.js";
import { UI } from "./ui.js";
import { showView, onlineView } from "./views.js";

// All games are served by one root server; each game's API is namespaced.
const API = "api";

const lobby = document.getElementById("online-lobby");
const onlineGame = document.getElementById("online-game");
const roomIdEl = document.getElementById("online-room-id");
const statusEl = document.getElementById("online-status");
const roomInput = document.getElementById("room-code");
const leaveBtn = document.querySelector('#online-view [data-action="online-leave"]');

let room = null; // room code
let me = null; // Board.RED (1) or Board.YELLOW (2), for display only
let token = null; // our seat's secret; sent with every move
let since = 0; // last update timestamp we have seen
let pollGen = 0; // id of the active poll loop; bumping it stops every older loop
let ui = null;
let lastSeenMove = null; // last move we have already shown (avoids re-animating)
let boardState = null; // latest board we know about (for computing drop row)
let roomIsPrivate = false; // is the current room private?
let selectedType = "public"; // lobby selection: "public" | "private"
let lobbyTimer = null; // interval that refreshes the public-room list

export function openOnline() {
  reset();
  lobby.classList.remove("hidden");
  onlineGame.classList.add("hidden");
  showView(onlineView);
  startLobbyRefresh();
}

function reset() {
  stopPolling();
  room = null;
  me = null;
  token = null;
  since = 0;
  lastSeenMove = null;
  boardState = null;
  roomIsPrivate = false;
  stopLobbyRefresh();
}

function stopPolling() {
  pollGen++;
}

function playerName(player) {
  return player === Board.RED ? "Rojo" : "Amarillo";
}

// Never throws: network and HTTP failures come back as { error }.
async function postJson(url, body) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || `Error del servidor (${res.status}).` };
    return data;
  } catch (e) {
    return { error: "No se pudo conectar con el servidor." };
  }
}

async function createRoom() {
  const data = await postJson(API + "/create", { private: selectedType === "private" });
  if (data.error) {
    alert(data.error);
    return;
  }
  enterGame(data, data.isPrivate);
}

async function joinRoom(code) {
  const roomCode = (code || roomInput.value || "").trim().toUpperCase();
  if (!roomCode) {
    alert("Introduce un código de sala.");
    return;
  }
  const data = await postJson(API + "/join", { room: roomCode });
  if (data.error) {
    alert(data.error);
    return;
  }
  enterGame(data, false);
}

// `seat` is the server answer to create/join: { room, player, token }.
function enterGame(seat, isPrivate) {
  room = seat.room;
  me = seat.player;
  token = seat.token;
  roomIsPrivate = !!isPrivate;
  roomIdEl.textContent = room + (roomIsPrivate ? " (privada)" : "");
  lobby.classList.add("hidden");
  onlineGame.classList.remove("hidden");
  leaveBtn.classList.remove("hidden"); // only show once actually in a room
  stopLobbyRefresh();

  if (!ui) {
    ui = UI.create({
      boardEl: document.getElementById("online-board"),
      onDrop: handleDrop,
    });
  }

  startPolling();
}

function handleDrop(col) {
  if (!room) return;
  if (!Board.isValidColumn(boardState || [], col)) return;

  // Animate OUR own drop falling, then send the move (same as local mode).
  const roomCode = room;
  const row = Board.getDropRow(boardState, col);
  ui.setInteractive(false);
  ui.animateDrop(col, me, () => {
    if (room !== roomCode) return;
    // Mark this move as already shown so the incoming poll won't re-animate.
    const previousMove = lastSeenMove;
    lastSeenMove = { row, col };
    postJson(API + "/move", { room: roomCode, token, col }).then((data) => {
      if (!data.error) return;
      // Rejected move: restore the marker, tell the player, and resync from the server.
      lastSeenMove = previousMove;
      alert(data.error);
      startPolling();
    });
  });
}

// (Re)starts the long-poll loop from scratch. Any loop still running is stopped
// by the generation check, so leave/rejoin or a resync never runs two loops.
function startPolling() {
  since = 0;
  pollLoop(++pollGen, room);
}

async function pollLoop(gen, roomCode) {
  while (gen === pollGen) {
    try {
      const url = `${API}/state?room=${encodeURIComponent(roomCode)}&since=${since}`;
      const res = await fetch(url);
      if (gen !== pollGen) break;
      if (res.status === 404) {
        alert("La sala ya no existe.");
        leaveRoom();
        break;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      const state = await res.json();
      if (gen !== pollGen) break;
      applyState(state);
      since = state.lastUpdate;
    } catch (e) {
      if (gen !== pollGen) break;
      // Network hiccup or server restart: wait a moment, then retry.
      statusEl.textContent = "Conexión perdida. Reintentando…";
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

function applyState(state) {
  const board = state.board;
  const turn = state.turn;
  const winner = state.winner;
  boardState = board;
  const lastMove = state.lastMove;

  // A brand-new move (different from what we already showed)? Animate the
  // chip falling for the player who just moved (the previous turn holder).
  const isNewMove =
    lastMove && (!lastSeenMove || lastMove.row !== lastSeenMove.row || lastMove.col !== lastSeenMove.col);

  if (isNewMove) {
    lastSeenMove = { row: lastMove.row, col: lastMove.col };
    const mover = Board.other(turn); // turn has already flipped to the next player
    // Render the board WITHOUT the new piece, drop the chip, then show it.
    const preBoard = board.map((r) => r.slice());
    preBoard[lastMove.row][lastMove.col] = Board.EMPTY;
    ui.render(preBoard, turn);
    ui.animateDrop(lastMove.col, mover, () => {
      ui.render(board, turn);
      ui.setLastMove(lastMove.row, lastMove.col);
      finishState(state, winner, turn);
    });
    return;
  }

  // No new move: just reflect the current state.
  ui.render(board, turn);
  ui.setLastMove(lastMove ? lastMove.row : null, lastMove ? lastMove.col : null);
  finishState(state, winner, turn);
}

// Shared status/interactive handling for the online game.
function finishState(state, winner, turn) {
  if (winner) {
    ui.setInteractive(false);
    ui.showWin(Board.getWinningLine(state.board, winner));
    const won = winner === me;
    statusEl.textContent = won ? `¡${playerName(winner)} gana! 🎉 (tú)` : `¡${playerName(winner)} gana!`;
    return;
  }

  if (state.players.length < 2) {
    ui.setInteractive(false);
    statusEl.textContent = "Esperando a que se una un rival…";
    return;
  }

  const myTurn = turn === me;
  ui.setInteractive(myTurn);
  if (myTurn) {
    statusEl.textContent = `Tu turno (${playerName(me)})`;
  } else {
    statusEl.textContent = `Turno del rival (${playerName(turn)})`;
  }
}

// Tells the server this seat is gone, so the rival is not left waiting on a dead room.
function notifyLeave(keepalive = false) {
  if (!room || !token) return;
  fetch(API + "/leave", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ room, token }),
    keepalive,
  }).catch(() => {});
}

window.addEventListener("pagehide", () => notifyLeave(true));

export function leaveIfPresent() {
  notifyLeave();
  reset();
  leaveBtn.classList.add("hidden");
}

export function leaveRoom() {
  notifyLeave();
  reset();
  lobby.classList.remove("hidden");
  onlineGame.classList.add("hidden");
  leaveBtn.classList.add("hidden");
  showView(onlineView);
  startLobbyRefresh();
}

// ----- Public-room lobby list -----
function startLobbyRefresh() {
  stopLobbyRefresh();
  lobbyTimer = setInterval(refreshRooms, 4000);
  refreshRooms();
}

function stopLobbyRefresh() {
  if (lobbyTimer) {
    clearInterval(lobbyTimer);
    lobbyTimer = null;
  }
}

async function refreshRooms() {
  if (!onlineGame.classList.contains("hidden")) return; // only while in lobby
  try {
    const res = await fetch(API + "/rooms");
    const data = await res.json();
    renderRoomList(data.rooms || []);
  } catch (e) {
    /* lobby list just stays as-is on a hiccup */
  }
}

function renderRoomList(rooms) {
  const listEl = document.getElementById("public-rooms");
  const emptyEl = document.getElementById("public-rooms-empty");
  if (!listEl || !emptyEl) return;
  listEl.innerHTML = "";
  if (!rooms.length) {
    emptyEl.style.display = "";
    return;
  }
  emptyEl.style.display = "none";
  rooms.forEach((r) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.className = "btn btn-ghost room-item";
    btn.textContent = `Sala ${r.room} · ${r.players}/2`;
    btn.addEventListener("click", () => joinRoom(r.room));
    li.appendChild(btn);
    listEl.appendChild(li);
  });
}

// Wire up online-specific buttons.
document.querySelectorAll('[data-action^="online-"]').forEach((el) => {
  el.addEventListener("click", () => {
    const action = el.dataset.action;
    if (action === "online-create") createRoom();
    else if (action === "online-join") joinRoom();
    else if (action === "online-leave") leaveRoom();
  });
});

// Public / Private segmented toggle on the create card.
document.querySelectorAll("[data-room-type]").forEach((el) => {
  el.addEventListener("click", () => {
    selectedType = el.dataset.roomType;
    document.querySelectorAll("[data-room-type]").forEach((b) => {
      b.setAttribute("aria-pressed", b === el ? "true" : "false");
    });
  });
});
