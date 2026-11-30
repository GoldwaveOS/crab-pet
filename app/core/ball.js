'use strict';
// Beach ball: you throw it, the crab runs underneath and hits it back. Every hit flies further from him, until he cannot make it.
// Pure physics in screen pixels (y grows downwards). All sizes scale with the pet.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FLICK_MS = 150;          // the throw takes the speed of your hand over this last stretch
const REACTION = 0.12;         // seconds before the crab reacts to a new flight

class BeachBall {
  // area: the screen work area; ground: floor line; minX / maxX: how far the crab's centre can go; x: where the crab stands
  constructor({ area, ground, scale, minX, maxX, x, rng = Math.random }) {
    Object.assign(this, { area, ground, scale, minX, maxX, rng });
    this.r = 8 * scale; this.gravity = 280 * scale; this.speed = 85 * scale; this.reach = 26 * scale;
    this.headY = ground - 34 * scale;                          // the ball bounces off the crab's claws here
    this.crabX = clamp(x, minX, maxX); this.dir = 1; this.moving = false;
    this.x = this.inside(this.crabX + (this.crabX < area.x + area.width / 2 ? 40 : -40) * scale); this.y = ground - this.r;
    this.vx = 0; this.vy = 0; this.held = false; this.resting = true; this.live = false; this.hits = 0; this.wait = 0; this.samples = [];
  }

  inside(x) { return clamp(x, this.area.x + this.r, this.area.x + this.area.width - this.r); }
  grab() { this.held = true; this.resting = false; this.samples = []; this.vx = 0; this.vy = 0; }
  drag(x, y, ms) {
    if (!this.held) return;
    this.x = this.inside(x); this.y = clamp(y, this.area.y + this.r, this.ground - this.r);
    this.samples.push({ x: this.x, y: this.y, ms }); while (this.samples.length && ms - this.samples[0].ms > FLICK_MS) this.samples.shift();
  }
  release(ms) {
    if (!this.held) return;
    const s = this.samples.filter((p) => ms - p.ms <= FLICK_MS); const a = s[0]; const b = s[s.length - 1];
    const dt = a && b ? (b.ms - a.ms) / 1000 : 0;
    this.throw(this.x, this.y, dt > 0 ? (b.x - a.x) / dt : 0, dt > 0 ? (b.y - a.y) / dt : 0);
  }
  throw(x, y, vx, vy) {
    const max = 700 * this.scale;
    this.x = this.inside(x); this.y = clamp(y, this.area.y + this.r, this.ground - this.r);
    this.vx = clamp(vx, -max, max); this.vy = clamp(vy, -max, max);
    this.held = false; this.resting = false; this.live = true; this.wait = REACTION;
  }

  fly(p, dt) {                                                 // one step of flight, bouncing off the sides and the top
    p.vy += this.gravity * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    const left = this.area.x + this.r; const right = this.area.x + this.area.width - this.r; const top = this.area.y + this.r;
    if (p.x < left) { p.x = left; p.vx = Math.abs(p.vx) * 0.85; } else if (p.x > right) { p.x = right; p.vx = -Math.abs(p.vx) * 0.85; }
    if (p.y < top) { p.y = top; p.vy = Math.abs(p.vy) * 0.6; }
  }
  landingX() {                                                 // where the ball will be when it comes down to head height
    const p = { x: this.x, y: this.y, vx: this.vx, vy: this.vy };
    for (let i = 0; i < 360 && !(p.vy > 0 && p.y + this.r >= this.headY); i++) this.fly(p, 1 / 60);
    return p.x;
  }
  run(target, dt) {
    const d = clamp(target, this.minX, this.maxX) - this.crabX;
    // the predicted landing spot wobbles by a pixel: set off only when it is worth it, or he stutters on the spot
    this.moving = Math.abs(d) > (this.moving ? 0.5 : 3) * this.scale; if (!this.moving) return;
    this.dir = d > 0 ? 1 : -1; this.crabX += clamp(d, -this.speed * dt, this.speed * dt);
  }
  hit() {
    this.hits++;
    const rise = Math.min(this.area.height * (0.45 + this.rng() * 0.2), Math.max(this.r, this.headY - this.area.y - 2 * this.r));
    this.vy = -Math.sqrt(2 * this.gravity * rise); const airTime = (-2 * this.vy) / this.gravity;
    const far = Math.min(this.area.width * 0.9, (24 + this.hits * 14) * this.scale);
    const room = (side) => (side > 0 ? this.area.x + this.area.width - this.x : this.x - this.area.x);
    let side = this.rng() < 0.5 ? -1 : 1; if (room(side) < far && room(-side) > room(side)) side = -side;
    this.vx = (this.inside(this.x + side * far) - this.x) / airTime; this.wait = REACTION;
  }

  step(dt) {                                                   // -> events: {type: 'hit' | 'drop', hits}
    const events = [];
    if (this.held) { this.run(this.x, dt); return events; }
    if (this.resting) { this.moving = false; return events; }
    const before = this.y + this.r;
    this.fly(this, dt);
    if (this.wait > 0) { this.wait -= dt; this.moving = false; } else if (this.live) this.run(this.landingX(), dt); else this.moving = false;
    const bottom = this.y + this.r;
    if (this.live && this.vy > 0 && before <= this.headY + 8 * this.scale && bottom >= this.headY && Math.abs(this.x - this.crabX) <= this.reach) {
      this.y = this.headY - this.r; this.hit(); events.push({ type: 'hit', hits: this.hits });
    } else if (bottom >= this.ground) {
      this.y = this.ground - this.r;
      if (this.live) { events.push({ type: 'drop', hits: this.hits }); this.live = false; this.hits = 0; }
      this.vy = -Math.abs(this.vy) * 0.45; this.vx *= 0.7;
      if (-this.vy < 25 * this.scale) { this.vy = 0; this.vx = 0; this.resting = true; }
    }
    return events;
  }
}
module.exports = { BeachBall };
