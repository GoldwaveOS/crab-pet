'use strict';
// Snake: pure step function. Walls kill (classic).
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Snake = factory(); })(typeof window !== 'undefined' ? window : globalThis, function () {
  const N = 20;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const opposite = (a, b) => a && b && DIRS[a][0] + DIRS[b][0] === 0 && DIRS[a][1] + DIRS[b][1] === 0;
  function placeApple(snake, rng) {
    const free = []; const occ = new Set(snake.map(([x, y]) => x + ',' + y));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!occ.has(x + ',' + y)) free.push([x, y]);
    return free.length ? free[Math.floor(rng() * free.length)] : null;
  }
  function newState(rng = Math.random) {
    const snake = [[10, 10], [9, 10], [8, 10]];
    return { snake, dir: 'right', apple: placeApple(snake, rng), score: 0, dead: false, won: false };
  }
  // returns a new state; `want` = requested direction (ignored if it reverses the snake)
  function step(s, want, rng = Math.random) {
    if (s.dead || s.won) return s;
    const dir = want && DIRS[want] && !opposite(want, s.dir) ? want : s.dir;
    const [dx, dy] = DIRS[dir]; const [hx, hy] = s.snake[0]; const nx = hx + dx; const ny = hy + dy;
    const eat = s.apple && nx === s.apple[0] && ny === s.apple[1];
    const body = eat ? s.snake : s.snake.slice(0, -1);              // the tail moves away unless we grow
    if (nx < 0 || ny < 0 || nx >= N || ny >= N || body.some(([x, y]) => x === nx && y === ny)) return Object.assign({}, s, { dir, dead: true });
    const snake = [[nx, ny], ...body];
    const apple = eat ? placeApple(snake, rng) : s.apple;
    return { snake, dir, apple, score: s.score + (eat ? 1 : 0), dead: false, won: eat && !apple, ate: eat };
  }
  return { N, DIRS, newState, step, placeApple };
});
