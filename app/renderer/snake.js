'use strict';
(async function () {
  const K = await window.GameKit('snake', 'gSnake'); const { T, $ } = K; const G = window.Snake; const CELL = 20;
  const RU = /[а-я]/i.test(T.gameNew); const L = RU ? { help: 'Стрелки / WASD · пробел — пауза', score: 'Счёт', over: 'Конец игры. Enter — заново', pause: 'Пауза' } : { help: 'Arrows / WASD · space = pause', score: 'Score', over: 'Game over. Enter = again', pause: 'Paused' };
  $('new').textContent = T.gameNew;
  const ctx = $('sc').getContext('2d'); let s; let want = null; let timer = 0; let paused = false; let started = false;
  const speed = () => Math.max(65, 140 - s.score * 4);
  function draw() {
    ctx.fillStyle = '#1a1513'; ctx.fillRect(0, 0, 400, 400);
    for (let y = 0; y < G.N; y++) for (let x = 0; x < G.N; x++) if ((x + y) % 2) { ctx.fillStyle = '#211b18'; ctx.fillRect(x * CELL, y * CELL, CELL, CELL); }
    if (s.apple) { ctx.fillStyle = '#f4c542'; ctx.fillRect(s.apple[0] * CELL + 3, s.apple[1] * CELL + 3, CELL - 6, CELL - 6); ctx.fillStyle = '#7a5a00'; ctx.fillRect(s.apple[0] * CELL + 8, s.apple[1] * CELL, 4, 4); }
    s.snake.forEach(([x, y], i) => { ctx.fillStyle = i ? '#F45D48' : '#ff7a64'; ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2); if (!i) { ctx.fillStyle = '#111'; const e = { up: [[4, 4], [12, 4]], down: [[4, 12], [12, 12]], left: [[4, 4], [4, 12]], right: [[12, 4], [12, 12]] }[s.dir]; e.forEach(([ex, ey]) => ctx.fillRect(x * CELL + ex, y * CELL + ey, 4, 4)); } });
    if (s.dead) { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(0, 0, 400, 400); }
  }
  function loop() {
    clearTimeout(timer);
    if (paused || s.dead) return;
    const before = s.score; s = G.step(s, want); draw();
    if (s.score > before) { K.event('score'); K.say(`${L.score}: ${s.score}`); }
    if (s.dead || s.won) { K.say(L.over, true); K.event('gameOver'); if (s.score > (K.stats.best || 0)) { K.stats.best = s.score; K.showStats(); } K.save({ score: s.score }); return; }
    timer = setTimeout(loop, speed());
  }
  function start() { clearTimeout(timer); s = G.newState(); want = null; paused = false; started = true; K.say(`${L.score}: 0  ·  ${L.help}`); K.event('start'); draw(); timer = setTimeout(loop, 400); }
  window.addEventListener('keydown', (e) => {
    const k = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right' }[e.key];
    if (k) { want = k; e.preventDefault(); }
    else if (e.key === ' ') { paused = !paused; K.say(paused ? L.pause : `${L.score}: ${s.score}`); if (!paused) loop(); e.preventDefault(); }
    else if (e.key === 'Enter' && s.dead) start();
  });
  $('new').addEventListener('click', start); start();
})();
