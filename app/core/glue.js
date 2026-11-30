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
const follow = (g, rect) => ({ x: Math.round(rect.l + g.dx), y: Math.round(rect.t + g.dy) });
module.exports = { attach, follow, NEAR };
