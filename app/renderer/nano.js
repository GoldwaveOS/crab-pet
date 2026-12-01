'use strict';
// Easter egg: the crab falls apart into little crabs, they form a muscular man (both biceps flexed), hold the pose,
// and come back together. Only the maths lives here; pet.js draws it, main.js decides when.
(function (root) {
  const MAN = [
    '........###........',
    '.......#####.......',
    '.......#####.......',
    '.##.....###.....##.',
    '.###...#####...###.',
    '.##..#########..##.',
    '####.#########.####',
    '###################',
    '.#################.',
    '...#############...',
    '....###########....',
    '.....#########.....',
    '......#######......',
    '......#######......',
    '.....#########.....',
    '.....####.####.....',
    '.....###...###.....',
    '.....###...###.....',
    '.....##.....##.....',
    '....###.....###....',
  ];
  const WORDS = 'NANOMACHINES SON!';
  const GATHER = 900; const HOLD = 5000; const BACK = 800; const TOTAL = GATHER + HOLD + BACK;      // ms
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

  // width / height: the page; from: the crab on it; top: room kept for the words
  function plan({ width, height, from, top = 46, rng = Math.random }) {
    const cols = MAN[0].length; const rows = MAN.length;
    const cell = Math.floor(Math.min(width / cols, (height - top) / rows));
    const left = Math.round((width - cols * cell) / 2); const up = height - rows * cell;
    const parts = [];
    MAN.forEach((line, r) => [...line].forEach((ch, c) => {
      if (ch === '#') parts.push({ x0: from.x + rng() * from.w, y0: from.y + rng() * from.h, x1: left + c * cell, y1: up + r * cell, delay: rng() * 0.35 });
    }));
    return { cell, parts };
  }
  const phase = (t) => (t < GATHER ? 'break' : t < GATHER + HOLD ? 'pose' : t < TOTAL ? 'back' : 'done');
  function at(p, t) {                       // where one little crab is at time t; each one sets off a bit differently
    const step = (x) => clamp((x - p.delay) / (1 - p.delay));
    const k = t <= GATHER ? step(t / GATHER) : t < GATHER + HOLD ? 1 : 1 - step((t - GATHER - HOLD) / BACK);
    const e = ease(k);
    if (e >= 1) return { x: p.x1, y: p.y1 };
    return { x: p.x0 + (p.x1 - p.x0) * e, y: p.y0 + (p.y1 - p.y0) * e };
  }
  const api = { MAN, WORDS, GATHER, HOLD, BACK, TOTAL, plan, phase, at };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NanoShow = api;
})(typeof window !== 'undefined' ? window : globalThis);
