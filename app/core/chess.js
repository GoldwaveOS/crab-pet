'use strict';
// Chess: full rules (castling, en passant, promotion, check / mate / stalemate, 50-move, insufficient material) + alpha-beta AI.
// Board: array of 64, index = row*8 + col, row 0 = rank 8 (black side). Uppercase = white, lowercase = black, '' = empty.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Chess = factory(); })(typeof window !== 'undefined' ? window : globalThis, function () {
  const N8 = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const K8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]]; const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  const inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8; const idx = (r, c) => r * 8 + c;
  const isW = (p) => p !== '' && p === p.toUpperCase();

  function fromFEN(fen) {
    const [pos, turn, cas, ep, half, full] = fen.split(' '); const b = new Array(64).fill(''); let r = 0; let c = 0;
    for (const ch of pos) { if (ch === '/') { r++; c = 0; } else if (/\d/.test(ch)) c += Number(ch); else b[idx(r, c++)] = ch; }
    return { b, turn, castle: { K: cas.includes('K'), Q: cas.includes('Q'), k: cas.includes('k'), q: cas.includes('q') }, ep: ep && ep !== '-' ? idx(8 - Number(ep[1]), ep.charCodeAt(0) - 97) : -1, half: Number(half) || 0, full: Number(full) || 1 };
  }
  const start = () => fromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');

  function attacked(b, sq, by) {
    const r = sq >> 3; const c = sq & 7; const W = by === 'w';
    const P = W ? 'P' : 'p'; const Nn = W ? 'N' : 'n'; const Bb = W ? 'B' : 'b'; const Rr = W ? 'R' : 'r'; const Qq = W ? 'Q' : 'q'; const Kk = W ? 'K' : 'k';
    const pr = W ? r + 1 : r - 1; for (const dc of [-1, 1]) if (inb(pr, c + dc) && b[idx(pr, c + dc)] === P) return true;
    for (const [dr, dc] of N8) if (inb(r + dr, c + dc) && b[idx(r + dr, c + dc)] === Nn) return true;
    for (const [dr, dc] of K8) if (inb(r + dr, c + dc) && b[idx(r + dr, c + dc)] === Kk) return true;
    for (const [dirs, a] of [[DIAG, Bb], [ORTH, Rr]]) for (const [dr, dc] of dirs) { let rr = r + dr; let cc = c + dc; while (inb(rr, cc)) { const p = b[idx(rr, cc)]; if (p) { if (p === a || p === Qq) return true; break; } rr += dr; cc += dc; } }
    return false;
  }
  const kingSq = (b, side) => b.indexOf(side === 'w' ? 'K' : 'k');
  const inCheck = (s, side = s.turn) => attacked(s.b, kingSq(s.b, side), side === 'w' ? 'b' : 'w');

  function pseudo(s) {
    const out = []; const { b } = s; const side = s.turn; const W = side === 'w'; const enemyAt = (i) => b[i] !== '' && isW(b[i]) !== W;
    const add = (from, to, extra) => out.push(Object.assign({ from, to }, extra));
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq]; if (!p || isW(p) !== W) continue; const t = p.toLowerCase(); const r = sq >> 3; const c = sq & 7;
      if (t === 'p') {
        const dir = W ? -1 : 1; const startRow = W ? 6 : 1; const promoRow = W ? 0 : 7;
        const push = (to, extra) => { if ((to >> 3) === promoRow) for (const pr of ['Q', 'R', 'B', 'N']) add(sq, to, Object.assign({ promo: pr }, extra)); else add(sq, to, extra); };
        if (inb(r + dir, c) && b[idx(r + dir, c)] === '') { push(idx(r + dir, c)); if (r === startRow && b[idx(r + 2 * dir, c)] === '') add(sq, idx(r + 2 * dir, c), { dbl: true }); }
        for (const dc of [-1, 1]) if (inb(r + dir, c + dc)) { const to = idx(r + dir, c + dc); if (enemyAt(to)) push(to); else if (to === s.ep) add(sq, to, { ep: true }); }
      } else if (t === 'n' || t === 'k') {
        for (const [dr, dc] of (t === 'n' ? N8 : K8)) if (inb(r + dr, c + dc)) { const to = idx(r + dr, c + dc); if (b[to] === '' || enemyAt(to)) add(sq, to); }
        if (t === 'k') {
          const row = W ? 7 : 0; const e = idx(row, 4); const foe = W ? 'b' : 'w';
          if (sq === e && !attacked(b, e, foe)) {
            if (s.castle[W ? 'K' : 'k'] && b[idx(row, 7)] === (W ? 'R' : 'r') && !b[idx(row, 5)] && !b[idx(row, 6)] && !attacked(b, idx(row, 5), foe) && !attacked(b, idx(row, 6), foe)) add(sq, idx(row, 6), { castle: 'K' });
            if (s.castle[W ? 'Q' : 'q'] && b[idx(row, 0)] === (W ? 'R' : 'r') && !b[idx(row, 1)] && !b[idx(row, 2)] && !b[idx(row, 3)] && !attacked(b, idx(row, 3), foe) && !attacked(b, idx(row, 2), foe)) add(sq, idx(row, 2), { castle: 'Q' });
          }
        }
      } else {
        const dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : DIAG.concat(ORTH);
        for (const [dr, dc] of dirs) { let rr = r + dr; let cc = c + dc; while (inb(rr, cc)) { const to = idx(rr, cc); if (b[to] === '') add(sq, to); else { if (enemyAt(to)) add(sq, to); break; } rr += dr; cc += dc; } }
      }
    }
    return out;
  }

  function apply(s, m) {
    const b = s.b.slice(); const p = b[m.from]; const W = isW(p); const cap = b[m.to]; b[m.from] = '';
    if (m.ep) b[m.to + (W ? 8 : -8)] = '';
    b[m.to] = m.promo ? (W ? m.promo : m.promo.toLowerCase()) : p;
    if (m.castle) { const row = W ? 7 : 0; const R = W ? 'R' : 'r'; if (m.castle === 'K') { b[idx(row, 7)] = ''; b[idx(row, 5)] = R; } else { b[idx(row, 0)] = ''; b[idx(row, 3)] = R; } }
    const castle = Object.assign({}, s.castle);
    if (p === 'K') { castle.K = castle.Q = false; } else if (p === 'k') { castle.k = castle.q = false; }
    for (const [sq, k] of [[idx(7, 0), 'Q'], [idx(7, 7), 'K'], [idx(0, 0), 'q'], [idx(0, 7), 'k']]) if (m.from === sq || m.to === sq) castle[k] = false;
    return { b, turn: W ? 'b' : 'w', castle, ep: m.dbl ? (m.from + m.to) / 2 : -1, half: (p.toLowerCase() === 'p' || cap) ? 0 : s.half + 1, full: s.full + (W ? 0 : 1) };
  }

  function legal(s) {
    const side = s.turn; const foe = side === 'w' ? 'b' : 'w';
    return pseudo(s).filter((m) => { const n = apply(s, m); return !attacked(n.b, kingSq(n.b, side), foe); });
  }
  function insufficient(b) {
    const pieces = b.filter((x) => x && x.toLowerCase() !== 'k'); if (!pieces.length) return true;
    return pieces.length === 1 && 'bn'.includes(pieces[0].toLowerCase());
  }
  // 'playing' | 'checkmate' (side to move is mated) | 'stalemate' | 'draw50' | 'insufficient'
  function status(s) {
    if (!legal(s).length) return inCheck(s) ? 'checkmate' : 'stalemate';
    if (s.half >= 100) return 'draw50'; if (insufficient(s.b)) return 'insufficient';
    return 'playing';
  }
  function perft(s, d) { if (d === 0) return 1; let n = 0; for (const m of legal(s)) n += d === 1 ? 1 : perft(apply(s, m), d - 1); return n; }

  // ---------- AI ----------
  function evaluate(s) {                              // from the side to move's point of view
    let v = 0;
    for (let sq = 0; sq < 64; sq++) {
      const p = s.b[sq]; if (!p) continue; const W = isW(p); const t = p.toLowerCase(); const r = sq >> 3; const c = sq & 7;
      let x = VAL[t]; const centre = 6 - (Math.abs(r - 3.5) + Math.abs(c - 3.5)) * 1.5;
      if (t === 'p') x += (W ? 6 - r : r - 1) * 7 + centre * 0.6; else if (t === 'n' || t === 'b') x += centre * 2; else if (t === 'q') x += centre * 0.5; else if (t === 'k') x -= centre * 0.8;
      v += W ? x : -x;
    }
    return s.turn === 'w' ? v : -v;
  }
  const order = (s, ms) => ms.sort((a, b) => score(s, b) - score(s, a));
  const score = (s, m) => (s.b[m.to] ? 10 * VAL[s.b[m.to].toLowerCase()] - VAL[s.b[m.from].toLowerCase()] / 10 : (m.ep ? 100 : 0)) + (m.promo ? 800 : 0);
  function quiesce(s, alpha, beta, d, ctx) {
    const stand = evaluate(s); if (stand >= beta) return beta; if (stand > alpha) alpha = stand; if (d >= 4) return alpha;
    for (const m of order(s, legal(s).filter((x) => s.b[x.to] || x.ep || x.promo))) {
      if (Date.now() > ctx.deadline) { ctx.out = true; return alpha; }
      const v = -quiesce(apply(s, m), -beta, -alpha, d + 1, ctx); if (v >= beta) return beta; if (v > alpha) alpha = v;
    }
    return alpha;
  }
  function search(s, depth, alpha, beta, ply, ctx) {
    if (Date.now() > ctx.deadline) { ctx.out = true; return 0; }
    const ms = legal(s); if (!ms.length) return inCheck(s) ? -100000 + ply : 0;
    if (s.half >= 100) return 0; if (depth === 0) return quiesce(s, alpha, beta, 0, ctx);
    for (const m of order(s, ms)) { const v = -search(apply(s, m), depth - 1, -beta, -alpha, ply + 1, ctx); if (ctx.out) return 0; if (v >= beta) return beta; if (v > alpha) alpha = v; }
    return alpha;
  }
  // level 1 easy (shallow + noise), 2 normal (depth 3), 3 hard (deepening within ~1.8 s)
  function chooseMove(s, level = 2, rng = Math.random) {
    const ms = legal(s); if (!ms.length) return null; if (ms.length === 1) return ms[0];
    const maxD = { 1: 1, 2: 3, 3: 6 }[level] || 3; const deadline = Date.now() + ({ 1: 400, 2: 1200, 3: 1800 }[level] || 1200);
    let best = null;
    for (let d = 1; d <= maxD; d++) {
      const ctx = { deadline: d === 1 ? Infinity : deadline, out: false }; let alpha = -Infinity; let cur = null; let curV = -Infinity; const scored = [];
      for (const m of order(s, ms.slice())) {
        const v = -search(apply(s, m), d - 1, -Infinity, -alpha, 1, ctx); if (ctx.out) break;
        const vv = level === 1 ? v + (rng() - 0.5) * 160 : v; scored.push([m, vv]); if (vv > curV) { curV = vv; cur = m; alpha = Math.max(alpha, v); }
      }
      if (ctx.out || !cur) break; best = cur; if (curV > 90000) break;
    }
    return best || ms[Math.floor(rng() * ms.length)];
  }
  return { start, fromFEN, legal, apply, status, inCheck, perft, chooseMove, evaluate, attacked, kingSq, isW };
});
