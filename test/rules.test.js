import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../connect-4/js/rules.js";

// Plays a list of columns, each by whoever holds the turn, and asserts every move is legal.
function playCols(state, cols) {
  for (const col of cols) {
    const result = R.applyMove(state, col, state.turn);
    assert.deepEqual(result, { ok: true }, `col ${col} should be legal`);
  }
  return state;
}

// Deterministic PRNG so the draw search below is reproducible.
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("una ficha cae a la fila libre más baja y cambia el turno", () => {
  const s = R.createGame();
  assert.deepEqual(R.applyMove(s, 3, R.RED), { ok: true });
  assert.equal(s.board[R.ROWS - 1][3], R.RED);
  assert.deepEqual(s.lastMove, { row: R.ROWS - 1, col: 3 });
  assert.equal(s.turn, R.YELLOW);

  R.applyMove(s, 3, R.YELLOW);
  assert.equal(s.board[R.ROWS - 2][3], R.YELLOW);
});

test("rechaza jugar fuera de turno", () => {
  const s = R.createGame();
  assert.deepEqual(R.applyMove(s, 0, R.YELLOW), { error: "No es tu turno." });
  assert.equal(s.board[R.ROWS - 1][0], R.EMPTY);
});

test("rechaza columnas llenas o no válidas", () => {
  const s = R.createGame();
  playCols(s, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(R.applyMove(s, 0, s.turn), { error: "Esa columna está llena." });
  assert.deepEqual(R.applyMove(s, 7, s.turn), { error: "Columna no válida." });
  assert.deepEqual(R.applyMove(s, -1, s.turn), { error: "Columna no válida." });
  assert.deepEqual(R.applyMove(s, 1.5, s.turn), { error: "Columna no válida." });
});

test("detecta victoria horizontal", () => {
  const s = playCols(R.createGame(), [0, 0, 1, 1, 2, 2, 3]);
  assert.equal(s.winner, R.RED);
  assert.equal(R.getWinner(s.board), R.RED);
  assert.equal(R.getWinningLine(s.board, R.RED).length, 4);
});

test("detecta victoria vertical", () => {
  const s = playCols(R.createGame(), [0, 1, 0, 1, 0, 1, 0]);
  assert.equal(s.winner, R.RED);
  assert.ok(R.getWinningLine(s.board, R.RED).every((p) => p.col === 0));
});

test("detecta victoria diagonal", () => {
  // Red builds (5,0) (4,1) (3,2) (2,3).
  const s = playCols(R.createGame(), [0, 1, 1, 2, 3, 2, 2, 3, 3, 6, 3]);
  assert.equal(s.winner, R.RED);
  const line = R.getWinningLine(s.board, R.RED);
  assert.deepEqual(
    line.map((p) => [p.row, p.col]),
    [
      [5, 0],
      [4, 1],
      [3, 2],
      [2, 3],
    ]
  );
});

test("no permite seguir jugando cuando hay ganador", () => {
  const s = playCols(R.createGame(), [0, 0, 1, 1, 2, 2, 3]);
  assert.deepEqual(R.applyMove(s, 4, s.turn), { error: "La partida ya ha terminado." });
});

test("un tablero lleno sin línea es empate", () => {
  const rand = mulberry32(7);
  for (let game = 0; game < 50000; game++) {
    const s = R.createGame();
    while (!R.isGameOver(s.board)) {
      const cols = R.getValidColumns(s.board);
      R.applyMove(s, cols[Math.floor(rand() * cols.length)], s.turn);
    }
    if (s.winner === R.EMPTY) {
      assert.equal(R.isFull(s.board), true);
      assert.equal(R.getWinner(s.board), R.EMPTY);
      return;
    }
  }
  assert.fail("no se encontró ningún empate en la búsqueda");
});
