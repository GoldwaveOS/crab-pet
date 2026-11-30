'use strict';
// Tic-tac-toe. board: array of 9 (0 empty, 1 = X (human), -1 = O (pet)). Perfect minimax at level 3.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.TTT = factory(); })(typeof window !== 'undefined' ? window : globalThis, function () {
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const winner = (b) => { for (const [x, y, z] of LINES) if (b[x] && b[x] === b[y] && b[y] === b[z]) return { side: b[x], line: [x, y, z] }; return null; };
  const moves = (b) => b.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  function score(b, side, depth) {             // value for `side` to move
    const w = winner(b); if (w) return w.side === side ? 10 - depth : depth - 10;
    const m = moves(b); if (!m.length) return 0;
    let best = -Infinity;
    for (const i of m) { b[i] = side; best = Math.max(best, -score(b, -side, depth + 1)); b[i] = 0; }
    return best;
  }
  function bestMoves(b, side) {
    const out = []; let best = -Infinity;
    for (const i of moves(b)) { b[i] = side; const v = -score(b, -side, 1); b[i] = 0; if (v > best) { best = v; out.length = 0; out.push(i); } else if (v === best) out.push(i); }
    return out;
  }
  // level 1: mostly random, 2: usually right, 3: perfect
  function choose(b, side, level = 3, rng = Math.random) {
    const m = moves(b); if (!m.length) return -1;
    const mistake = { 1: 0.6, 2: 0.2, 3: 0 }[level] || 0;
    if (rng() < mistake) return m[Math.floor(rng() * m.length)];
    const best = bestMoves(b.slice(), side); return best[Math.floor(rng() * best.length)];
  }
  return { LINES, winner, moves, choose, bestMoves };
});
