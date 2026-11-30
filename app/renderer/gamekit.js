'use strict';
// Shared plumbing for the mini-game windows: header, stats, events to the pet.
window.GameKit = async function (game, titleKey) {
  const A = await window.api.assets(); const T = A.strings; const $ = (id) => document.getElementById(id);
  $('title').textContent = T[titleKey]; $('x').addEventListener('click', () => window.api.gameClose());
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.api.gameClose(); });
  const stats = Object.assign({ w: 0, l: 0, d: 0 }, (A.games || {})[game] || {});
  const kit = {
    A, T, $, stats,
    showStats() { $('stats').textContent = game === 'snake' ? `${T.gameBest || 'Best'}: ${stats.best || 0}` : `${T.gameWins} ${stats.w} · ${T.gameLosses} ${stats.l} · ${T.gameDraws} ${stats.d}`; },
    say(t, alert) { const s = $('status'); s.textContent = t; s.className = alert ? 'alert' : ''; },
    event(n) { window.api.gameEvent(n); }, save(meta) { window.api.gameResultFor(game, stats, meta); },
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
  kit.showStats(); return kit;
};
