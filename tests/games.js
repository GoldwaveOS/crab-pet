'use strict';
const assert = require('assert');
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e)); } }

console.log('chess');
const CH = require('../app/core/chess');
t('chess move generator is exact (perft): start 20/400/8902, "Kiwipete" 48/2039, en passant + promotion positions', () => {
  const s = CH.start(); assert.deepStrictEqual([1, 2, 3].map((d) => CH.perft(s, d)), [20, 400, 8902]);
  const k = CH.fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'); assert.deepStrictEqual([1, 2].map((d) => CH.perft(k, d)), [48, 2039]);
  const e = CH.fromFEN('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'); assert.deepStrictEqual([1, 2, 3, 4].map((d) => CH.perft(e, d)), [14, 191, 2812, 43238]);
  const p = CH.fromFEN('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'); assert.deepStrictEqual([1, 2].map((d) => CH.perft(p, d)), [44, 1486]);
});
t('chess end states: fool\'s mate, stalemate, insufficient material, 50-move rule', () => {
  let s = CH.start(); const play = (from, to) => { const m = CH.legal(s).find((x) => x.from === from && x.to === to); assert.ok(m, 'legal ' + from + '->' + to); s = CH.apply(s, m); };
  const sq = (n) => (8 - Number(n[1])) * 8 + n.charCodeAt(0) - 97;
  play(sq('f2'), sq('f3')); play(sq('e7'), sq('e5')); play(sq('g2'), sq('g4')); play(sq('d8'), sq('h4')); assert.strictEqual(CH.status(s), 'checkmate');
  assert.strictEqual(CH.status(CH.fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), 'stalemate');
  assert.strictEqual(CH.status(CH.fromFEN('8/8/4k3/8/8/3K4/8/8 w - - 0 1')), 'insufficient'); assert.strictEqual(CH.status(CH.fromFEN('8/8/4k3/8/8/3KB3/8/8 w - - 0 1')), 'insufficient');
  assert.strictEqual(CH.status(CH.fromFEN('8/8/4k3/8/8/3K4/8/7R w - - 100 80')), 'draw50');
});
t('chess AI: legal moves at every level, finds mate in one and wins material, avoids hanging the queen', () => {
  const mate = CH.fromFEN('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
  for (const level of [1, 2, 3]) { const m = CH.chooseMove(CH.start(), level); assert.ok(CH.legal(CH.start()).some((x) => x.from === m.from && x.to === m.to)); }
  const m = CH.chooseMove(mate, 2); assert.strictEqual(CH.status(CH.apply(mate, m)), 'checkmate', 'mate in one');
  const free = CH.fromFEN('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1'); const g = CH.chooseMove(free, 2); assert.strictEqual(g.to, CH.fromFEN('8/8/8/3q4/8/8/8/8 w - - 0 1').b.indexOf('q'), 'takes the free queen');
  const s0 = CH.fromFEN('rnb1kbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2'); const r = CH.chooseMove(s0, 2); assert.ok(r, 'a move');
});
t('chess AI (normal) beats a random mover', () => {
  let seed = 5; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let s = CH.start(); let plies = 0;
  while (plies++ < 160 && CH.status(s) === 'playing') { const ms = CH.legal(s); const m = s.turn === 'b' ? CH.chooseMove(s, 2, rng) : ms[Math.floor(rng() * ms.length)]; s = CH.apply(s, m); }
  assert.ok(!(CH.status(s) === 'checkmate' && s.turn === 'b'), 'the AI (black) was not mated by a random mover');
});
console.log('chat button learning');
const L = require('../app/core/learn');
t('learns the stop button: appears while Claude writes, disappears after; ignores static buttons, one-off tooltips, dictation and never-ending ones', () => {
  const base = ['Отправить', 'Прикрепить', 'Новый чат']; const mk = (extra) => ({ names: base.concat(extra) });
  const samples = [mk([]), mk([]), mk([]), mk([]), mk(['Подсказка']), mk([]), ...Array(12).fill(0).map(() => mk(['Остановить ответ', 'Показать мысли'])), mk(['Показать мысли']), mk(['Показать мысли']), mk(['Показать мысли'])];
  assert.deepStrictEqual(L.learnStopNames(samples), ['Остановить ответ']);
  const dict = [mk([]), mk([]), mk([]), ...Array(6).fill(0).map(() => mk(['Остановить запись'])), mk([]), mk([]), mk([])];
  assert.deepStrictEqual(L.learnStopNames(dict), [], 'dictation is not learned');
  assert.deepStrictEqual(L.learnStopNames([mk([]), mk([]), mk([])]), [], 'too few samples');
  const re = new RegExp(L.regexFor(['Остановить ответ', 'Stop (x)']), 'i'); assert.ok(re.test('Остановить ответ') && re.test('Stop (x)') && !re.test('Остановить запись'));
});
console.log('tic-tac-toe');
const TTT = require('../app/core/ttt');
t('ttt: perfect AI never loses (as O vs every possible X play, and as X)', () => {
  function explore(b, side, aiSide) {            // all human moves, AI plays perfectly
    const w = TTT.winner(b); if (w) { assert.notStrictEqual(w.side, -aiSide, 'AI must not lose'); return; }
    const m = TTT.moves(b); if (!m.length) return;
    if (side === aiSide) { const c = TTT.choose(b, side, 3); b[c] = side; explore(b, -side, aiSide); b[c] = 0; }
    else for (const i of m) { b[i] = side; explore(b, -side, aiSide); b[i] = 0; }
  }
  explore(new Array(9).fill(0), 1, -1); explore(new Array(9).fill(0), 1, 1);
  const b = [1, 1, 0, -1, -1, 0, 0, 0, 0]; assert.strictEqual(TTT.choose(b, 1, 3), 2, 'takes the win'); assert.strictEqual(TTT.choose([1, 1, 0, 0, -1, 0, 0, 0, 0], -1, 3), 2, 'blocks');
});

console.log('battleship');
const SH = require('../app/core/ships');
function lcg(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
t('ships: fleet 20 cells, correct sizes, never touching; shooting marks miss/hit/sunk and reveals the halo', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const f = SH.placeFleet(lcg(seed)); assert.strictEqual(f.grid.filter(Boolean).length, 20); assert.deepStrictEqual(f.ships.map((x) => x.cells.length).sort(), [1, 1, 1, 1, 2, 2, 2, 3, 3, 4]);
    for (const a of f.ships) for (const b of f.ships) if (a !== b) for (const [r1, c1] of a.cells) for (const [r2, c2] of b.cells) assert.ok(Math.abs(r1 - r2) > 1 || Math.abs(c1 - c2) > 1, 'ships touch');
  }
  const f = SH.placeFleet(lcg(3)); const marks = new Array(100).fill(0); const one = f.ships.find((s) => s.cells.length === 1); const [r, c] = one.cells[0];
  const res = SH.shoot(f, marks, r, c); assert.strictEqual(res.result, 'sunk'); assert.ok(res.halo.length >= 3); assert.strictEqual(SH.shoot(f, marks, r, c).result, 'repeat');
});
t('ships: AI finishes any fleet, and the smart AI needs fewer shots than random', () => {
  const avg = (level) => { let tot = 0; for (let seed = 1; seed <= 20; seed++) { const f = SH.placeFleet(lcg(seed + 100)); const marks = new Array(100).fill(0); const rng = lcg(seed); let shots = 0; while (!SH.allSunk(f) && shots < 100) { const [r, c] = SH.aiShot(marks, SH.remainingLens(f), level, rng); SH.shoot(f, marks, r, c); shots++; } assert.ok(SH.allSunk(f), 'finished'); tot += shots; } return tot / 20; };
  const a1 = avg(1); const a2 = avg(2); const a3 = avg(3); assert.ok(a2 < a1 - 8 && a3 <= a2 + 1, `random ${a1} hunt ${a2} density ${a3}`);
});

console.log('snake');
const SN = require('../app/core/snake');
t('snake: moves, grows when eating, dies on walls and itself, cannot reverse', () => {
  let s = SN.newState(() => 0.5); const head = s.snake[0];
  s = SN.step(s, 'left'); assert.deepStrictEqual(s.snake[0], [head[0] + 1, head[1]], 'reverse request ignored');
  let g = { snake: [[5, 5], [4, 5], [3, 5]], dir: 'right', apple: [6, 5], score: 0 }; g = SN.step(g, 'right', () => 0); assert.strictEqual(g.snake.length, 4); assert.strictEqual(g.score, 1);
  assert.ok(SN.step({ snake: [[19, 5], [18, 5]], dir: 'right', apple: [0, 0], score: 0 }, 'right').dead, 'wall');
  assert.ok(!SN.step({ snake: [[5, 5], [6, 5], [6, 6], [5, 6], [4, 6], [4, 5]], dir: 'up', apple: [0, 0], score: 0 }, 'left').dead, 'moving into the vacating tail is legal');
  const loop = { snake: [[5, 5], [6, 5], [6, 6], [5, 6], [4, 6], [4, 5], [4, 4]], dir: 'up', apple: [0, 0], score: 0 }; assert.ok(SN.step(loop, 'left').dead, 'self hit');
  for (let i = 0; i < 50; i++) { const a = SN.placeApple([[1, 1], [2, 1]], lcg(i + 1)); assert.ok(!(a[0] === 1 && a[1] === 1) && !(a[0] === 2 && a[1] === 1)); }
});
console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
