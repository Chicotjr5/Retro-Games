/*
 * rules.js - Connect 4 rules, shared by the browser and the arcade server.
 *
 * Pure functions, no DOM access. The browser imports this file as an ES module
 * and the Node server imports the same file, so both always agree on the rules.
 *
 * Board representation:
 *   - 2D array board[row][col], row 0 is the TOP of the board.
 *   - Cell value: 0 = empty, 1 = red player, 2 = yellow player.
 *   - COLS columns, ROWS rows.
 */

export const ROWS = 6;
export const COLS = 7;
export const EMPTY = 0;
export const RED = 1;
export const YELLOW = 2;

// Line directions as [rowStep, colStep]: horizontal, vertical, diagonal down-right, diagonal up-right.
const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1],
];

export function createBoard() {
  const board = [];
  for (let r = 0; r < ROWS; r++) {
    board.push(new Array(COLS).fill(EMPTY));
  }
  return board;
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function other(player) {
  return player === RED ? YELLOW : RED;
}

// Return the lowest empty row for a column, or -1 if the column is full.
export function getDropRow(board, col) {
  if (col < 0 || col >= COLS) return -1;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r][col] === EMPTY) return r;
  }
  return -1;
}

export function isValidColumn(board, col) {
  return getDropRow(board, col) !== -1;
}

export function getValidColumns(board) {
  const valid = [];
  for (let c = 0; c < COLS; c++) {
    if (isValidColumn(board, c)) valid.push(c);
  }
  return valid;
}

// Drop a piece for `player` in `col`. Returns the row where it landed, or -1 if illegal.
export function dropPiece(board, col, player) {
  const row = getDropRow(board, col);
  if (row === -1) return -1;
  board[row][col] = player;
  return row;
}

// Return the four {row, col} cells of a winning line for `player`, or null.
export function getWinningLine(board, player) {
  for (const [dr, dc] of DIRECTIONS) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const endRow = r + 3 * dr;
        const endCol = c + 3 * dc;
        if (endRow < 0 || endRow >= ROWS || endCol < 0 || endCol >= COLS) continue;
        const line = [0, 1, 2, 3].map((i) => ({ row: r + i * dr, col: c + i * dc }));
        if (line.every((p) => board[p.row][p.col] === player)) return line;
      }
    }
  }
  return null;
}

export function checkWin(board, player) {
  return getWinningLine(board, player) !== null;
}

export function isFull(board) {
  return getValidColumns(board).length === 0;
}

export function isGameOver(board) {
  return checkWin(board, RED) || checkWin(board, YELLOW) || isFull(board);
}

export function getWinner(board) {
  if (checkWin(board, RED)) return RED;
  if (checkWin(board, YELLOW)) return YELLOW;
  return EMPTY;
}

// Fresh online/local match state. The engine flips `turn` after each legal move.
export function createGame() {
  return { board: createBoard(), turn: RED, winner: EMPTY, lastMove: null };
}

// Validate + apply one move. Mutates `state` and returns { ok: true } or { error }.
export function applyMove(state, col, player) {
  if (state.winner) return { error: "La partida ya ha terminado." };
  if (player !== state.turn) return { error: "No es tu turno." };
  if (!Number.isInteger(col) || col < 0 || col >= COLS) {
    return { error: "Columna no válida." };
  }
  const row = getDropRow(state.board, col);
  if (row === -1) return { error: "Esa columna está llena." };

  state.board[row][col] = player;
  state.lastMove = { row, col };
  if (checkWin(state.board, player)) {
    state.winner = player;
  } else {
    state.turn = other(player);
  }
  return { ok: true };
}
