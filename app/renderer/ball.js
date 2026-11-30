'use strict';
(function () {
  const canvas = document.getElementById('b'); const g = canvas.getContext('2d');
  const COLORS = ['#E5484D', '#FFFFFF', '#F4C542', '#FFFFFF', '#6CB7E8', '#FFFFFF'];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {          // a pixel beach ball: six wedges, dark rim, white cap
    const dx = x - 7.5; const dy = y - 7.5; const d = Math.hypot(dx, dy); if (d > 8) continue;
    g.fillStyle = d > 6.9 ? '#111111' : d < 1.6 ? '#FFFFFF' : COLORS[Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * 6) % 6];
    g.fillRect(x, y, 1, 1);
  }
  // main follows the real cursor while the ball is held; the page only says when you take it and when you let go
  let held = false; let zeroButtons = 0;
  const release = () => { if (held) { held = false; window.api.ballRelease(); } };
  canvas.addEventListener('mousedown', (e) => { if (e.button === 0) { held = true; zeroButtons = 0; window.api.ballGrab(); } });
  window.addEventListener('mouseup', release);
  // released outside the window: 4 button-less moves in a row, never just one (a moving window produces odd events, see pet.js)
  window.addEventListener('mousemove', (e) => { if (!held) return; if (e.buttons) zeroButtons = 0; else if (++zeroButtons >= 4) release(); });
  window.addEventListener('contextmenu', (e) => { e.preventDefault(); window.api.ballStop(); });
})();
