'use strict';
// Battleship (морской бой), Russian rules: 10x10, fleet 1x4 + 2x3 + 3x2 + 4x1, ships never touch (not even diagonally),
// a hit gives another shot, a sunk ship's surrounding cells are revealed as misses.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Ships = factory(); })(typeof window !== 'undefined' ? window : globalThis, function () {
  const N = 10; const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
  const idx = (r, c) => r * N + c; const inb = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

  // grid cells: 0 empty, else ship id (1..10). Returns {grid, ships:[{id,cells:[[r,c]],hits}]}
  function placeFleet(rng = Math.random) {
    for (let attempt = 0; attempt < 500; attempt++) {
      const grid = new Array(N * N).fill(0); const ships = []; let ok = true;
      for (let i = 0; i < FLEET.length && ok; i++) {
        let placed = false;
        for (let t = 0; t < 200 && !placed; t++) {
          const horiz = rng() < 0.5; const len = FLEET[i];
          const r = Math.floor(rng() * (horiz ? N : N - len + 1)); const c = Math.floor(rng() * (horiz ? N - len + 1 : N));
          const cells = Array.from({ length: len }, (_, k) => (horiz ? [r, c + k] : [r + k, c]));
          let free = true;
          for (const [cr, cc] of cells) for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = cr + dr; const cc2 = cc + dc; if (inb(rr, cc2) && grid[idx(rr, cc2)]) free = false; }
          if (free) { cells.forEach(([cr, cc]) => (grid[idx(cr, cc)] = i + 1)); ships.push({ id: i + 1, cells, hits: 0 }); placed = true; }
        }
        if (!placed) ok = false;
      }
      if (ok) return { grid, ships };
    }
    throw new Error('cannot place fleet');
  }

  // marks: 0 unknown, 1 miss, 2 hit, 3 sunk. Returns {result:'miss'|'hit'|'sunk'|'repeat', ship, halo:[[r,c]]}
  function shoot(fleet, marks, r, c) {
    if (marks[idx(r, c)]) return { result: 'repeat', halo: [] };
    const id = fleet.grid[idx(r, c)];
    if (!id) { marks[idx(r, c)] = 1; return { result: 'miss', halo: [] }; }
    const ship = fleet.ships.find((s) => s.id === id); ship.hits++; marks[idx(r, c)] = 2;
    if (ship.hits < ship.cells.length) return { result: 'hit', ship, halo: [] };
    const halo = [];
    for (const [cr, cc] of ship.cells) { marks[idx(cr, cc)] = 3; }
    for (const [cr, cc] of ship.cells) for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = cr + dr; const c2 = cc + dc; if (inb(rr, c2) && !marks[idx(rr, c2)]) { marks[idx(rr, c2)] = 1; halo.push([rr, c2]); } }
    return { result: 'sunk', ship, halo };
  }
  const allSunk = (fleet) => fleet.ships.every((s) => s.hits >= s.cells.length);

  // AI. level 1: random; 2: hunt/target; 3: probability density (counts how many remaining ships could cover each cell)
  function aiShot(marks, remaining, level, rng = Math.random) {
    const unknown = []; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!marks[idx(r, c)]) unknown.push([r, c]);
    if (level === 1) return unknown[Math.floor(rng() * unknown.length)];
    const hits = []; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (marks[idx(r, c)] === 2) hits.push([r, c]);
    if (hits.length) {                                      // finish a wounded ship: extend along its line, else neighbours
      const cand = [];
      const horiz = hits.length > 1 && hits[0][0] === hits[1][0]; const vert = hits.length > 1 && hits[0][1] === hits[1][1];
      for (const [r, c] of hits) for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        if (horiz && dr) continue; if (vert && dc) continue;
        const rr = r + dr; const cc = c + dc; if (inb(rr, cc) && !marks[idx(rr, cc)]) cand.push([rr, cc]);
      }
      if (cand.length) return cand[Math.floor(rng() * cand.length)];
    }
    if (level === 2) return unknown[Math.floor(rng() * unknown.length)];
    const dens = new Array(N * N).fill(0);                  // level 3
    for (const len of remaining) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const horiz of [true, false]) {
      let ok = true; const cells = [];
      for (let k = 0; k < len && ok; k++) { const rr = horiz ? r : r + k; const cc = horiz ? c + k : c; if (!inb(rr, cc) || (marks[idx(rr, cc)] && marks[idx(rr, cc)] !== 2)) ok = false; else cells.push([rr, cc]); }
      if (ok) for (const [rr, cc] of cells) if (!marks[idx(rr, cc)]) dens[idx(rr, cc)]++;
    }
    let best = -1; let pool = [];
    for (const [r, c] of unknown) { const d = dens[idx(r, c)] + (((r + c) % 2) ? 0.01 : 0); if (d > best) { best = d; pool = [[r, c]]; } else if (d === best) pool.push([r, c]); }
    return pool[Math.floor(rng() * pool.length)];
  }
  const remainingLens = (fleet) => fleet.ships.filter((s) => s.hits < s.cells.length).map((s) => s.cells.length);
  return { N, FLEET, idx, placeFleet, shoot, allSunk, aiShot, remainingLens };
});
