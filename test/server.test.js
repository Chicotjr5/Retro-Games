import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { server } from "../server.js";

let base;

before(() => new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
  base = `http://127.0.0.1:${server.address().port}`;
  resolve();
})));

after(() => new Promise((resolve) => server.close(resolve)));

async function post(path, body) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json() };
}

async function get(path) {
  const res = await fetch(base + path);
  return { status: res.status, text: await res.text() };
}

test("solo se sirven los ficheros públicos", async () => {
  for (const path of ["/", "/css/style.css", "/favicon.svg", "/connect-4/", "/connect-4/js/rules.js", "/2048/js/app.js", "/snake/js/app.js"]) {
    assert.equal((await get(path)).status, 200, path);
  }
  for (const path of ["/server.js", "/lib/rooms.js", "/connect-4/server.js", "/connect-4/start.sh", "/README.md", "/package.json", "/2048/server.js", "/.git/config"]) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test("las rutas de API desconocidas responden 404 en español", async () => {
  const res = await post("/connect-4/api/nope", {});
  assert.equal(res.status, 404);
  assert.equal(res.body.error, "Ruta de API desconocida.");
});

test("un cuerpo demasiado grande recibe 413", async () => {
  const res = await post("/connect-4/api/create", "x".repeat(100 * 1024));
  assert.equal(res.status, 413);
});

test("una partida online completa con tokens", async () => {
  const created = await post("/connect-4/api/create", { private: false });
  assert.equal(created.status, 200);
  const { room, token: redToken } = created.body;
  assert.equal(created.body.player, 1);
  assert.match(redToken, /^[0-9a-f]{32}$/);

  const lobby = await get("/connect-4/api/rooms");
  assert.ok(JSON.parse(lobby.text).rooms.some((r) => r.room === room));

  const joined = await post("/connect-4/api/join", { room });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.player, 2);
  const yellowToken = joined.body.token;
  assert.notEqual(yellowToken, redToken);

  const full = await post("/connect-4/api/join", { room });
  assert.equal(full.status, 409);
  assert.equal(full.body.error, "La sala está llena.");

  // Yellow cannot play first, even when claiming to be red in the body.
  const spoof = await post("/connect-4/api/move", { room, token: yellowToken, col: 0, player: 1 });
  assert.equal(spoof.status, 400);
  assert.equal(spoof.body.error, "No es tu turno.");

  const bogus = await post("/connect-4/api/move", { room, token: "0".repeat(32), col: 0 });
  assert.equal(bogus.status, 403);

  const first = await post("/connect-4/api/move", { room, token: redToken, col: 3 });
  assert.deepEqual(first.body, { ok: true });

  const state = JSON.parse((await get(`/connect-4/api/state?room=${room}&since=0`)).text);
  assert.equal(state.board[5][3], 1);
  assert.equal(state.turn, 2);
  assert.equal(state.lastMove.col, 3);
  assert.deepEqual(state.players, [1, 2]);
  assert.equal(JSON.stringify(state).includes(redToken), false, "los tokens no deben salir en el estado");
});

test("una sala inexistente responde 404 en español", async () => {
  const res = await post("/connect-4/api/join", { room: "ZZZZZZ" });
  assert.equal(res.status, 404);
  assert.equal(res.body.error, "Sala no encontrada.");
});

test("salir de una sala la cierra para los dos jugadores", async () => {
  const created = await post("/connect-4/api/create", {});
  const joined = await post("/connect-4/api/join", { room: created.body.room });
  const room = created.body.room;

  const wrong = await post("/connect-4/api/leave", { room, token: "0".repeat(32) });
  assert.equal(wrong.status, 200);
  assert.equal((await get(`/connect-4/api/state?room=${room}&since=0`)).status, 200);

  const pending = get(`/connect-4/api/state?room=${room}&since=${Date.now() + 60000}`);
  assert.equal((await post("/connect-4/api/leave", { room, token: joined.body.token })).status, 200);
  const waiting = await pending;
  assert.equal(waiting.status, 404);
  assert.equal((await get(`/connect-4/api/state?room=${room}&since=0`)).status, 404);
  assert.equal((await post("/connect-4/api/join", { room })).status, 404);
});

test("las salas privadas no aparecen en el lobby", async () => {
  const created = await post("/connect-4/api/create", { private: true });
  const lobby = JSON.parse((await get("/connect-4/api/rooms")).text);
  assert.equal(lobby.rooms.some((r) => r.room === created.body.room), false);
});

test("HEAD en rutas estáticas responde 200 sin cuerpo", async () => {
  for (const path of ["/", "/connect-4/", "/2048/"]) {
    const res = await fetch(base + path, { method: "HEAD" });
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), "", path);
  }
});
