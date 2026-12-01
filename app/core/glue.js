'use strict';
// "Sit on a window", rewritten as the simplest thing that cannot misbehave: the pet is GLUED to the window.
// At the moment you drop it on a window's top edge we remember where it is relative to the window's top-left corner,
// and from then on the pet is simply put at (window corner + that offset) whenever the window moves. No walking, no falling,
// no climbing, no "range", no surfaces: nothing that could slide the pet around by itself.
const NEAR = 90;                                   // how close to the top edge the feet must be (DIP) to count as "put on the window"

// pet = {x,y,width,height} (DIP), rect = {l,t,r,b} (DIP). Returns {dx,dy,y} or null when the pet was not dropped on that window's top edge.
function attach(pet, rect, scale) {
  if (!pet || !rect) return null;
  const w = rect.r - rect.l; const h = rect.b - rect.t;
  if (w < 200 || h < 100 || rect.l < -20000) return null;                                  // too small / minimised
  const feetY = pet.y + pet.height - 2 * scale; const cx = pet.x + pet.width / 2;
  if (cx < rect.l || cx > rect.r) return null;                                              // not over the window
  if (Math.abs(rect.t - feetY) > NEAR) return null;                                         // not at its top edge
  const y = rect.t - pet.height + 2 * scale;                                                // snap the feet exactly onto the edge (the only adjustment)
  return { dx: pet.x - rect.l, dy: y - rect.t, y };
}
// A falling pet lands on the first window top its feet pass between pet.y and toY. Only edges that can be seen count: not
// covered by a window higher in the z-order, and low enough on the screen (minTop) for the crab to fit above.
// wins: top-most first, in DIP; skip = never sit on it (it still covers what is behind). Returns a glue like attach(), or null.
function catchFall(pet, toY, wins, scale, minTop) {
  const foot = pet.height - 2 * scale; const cx = pet.x + pet.width / 2; const over = (w, y) => cx >= w.l && cx < w.r && y >= w.t && y < w.b;
  const hits = wins.filter((w, i) => !w.skip && w.r - w.l >= 200 && w.b - w.t >= 100 && w.t >= minTop && cx >= w.l && cx < w.r &&
    w.t >= pet.y + foot - 2 && w.t <= toY + foot && !wins.slice(0, i).some((front) => over(front, w.t)));
  if (!hits.length) return null;
  const w = hits.reduce((a, b) => (b.t < a.t ? b : a)); const y = Math.round(w.t - foot);
  return { hwnd: String(w.h), dx: pet.x - w.l, dy: y - w.t, y };
}
const follow = (g, rect) => ({ x: Math.round(rect.l + g.dx), y: Math.round(rect.t + g.dy) });
module.exports = { attach, catchFall, follow, NEAR };
