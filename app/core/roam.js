'use strict';
// Idle behaviour planner for the pet: fidgets (yawn / look around / wave / dance) and - when roaming is allowed -
// walking sideways along the bottom of the screen, hopping, and falling to the floor when dropped. Pure logic.
//
// Design rule (learned the hard way): while the pet walks or falls it follows its OWN trajectory (position = start + speed * time)
// and never feeds the position that Windows reports back into the motion. Reading it back every frame (integer rounding, DPI lag,
// other code moving the window) used to make the pet freeze, drift or get pulled to one spot. We only compare the reported position
// with the commanded one to notice that somebody else moved the window / a wall is in the way, and then simply stop.
// When the pet is not moving by itself, step() returns the window position unchanged, so it never fights the attach-to-Claude
// anchoring, dragging or the chat window.
const FIDGETS = [['yawn', 3], ['lookAround', 3], ['wave', 2], ['dance', 1.2]];

class Roamer {
  constructor(opts = {}) {
    this.rng = opts.rng || Math.random; this.dur = opts.durations || {};
    this.log = []; this.reset(opts.now || 0);
  }
  reset(now) { this.state = 'rest'; this.until = now + 3000 + this.rng() * 6000; this.anim = null; this.dir = 1; this.target = 0; this.speed = 0; this.vy = 0; this.last = now; this.locked = false; this.cmd = null; this.mismatch = 0; this.blockedRun = 0; this.coolUntil = 0; }
  setDurations(d) { this.dur = d || {}; }
  lock() { this.locked = true; this.anim = null; this.state = 'rest'; this.cmd = null; }                 // meme scene etc. takes over
  unlock(now) { this.locked = false; this.state = 'rest'; this.until = now + 2500; this.anim = null; this.cmd = null; }

  // Window x range: the whole window stays on the work area (the OS may clamp windows that hang over the edge).
  limits(ctx) {
    let min = ctx.area.x + 2; let max = ctx.area.x + ctx.area.width - ctx.size.width - 2;
    if (ctx.range) { min = Math.max(min, ctx.range.min); max = Math.min(max, ctx.range.max); }          // e.g. the width of the window the pet sits on
    this.lastLim = { min, max: Math.max(min, max) };
    return this.lastLim;
  }
  floorY(ctx) { return ctx.surfaceY != null ? ctx.surfaceY : ctx.area.y + ctx.area.height - ctx.size.height + 2 * ctx.scale; }   // surfaceY: floor of another monitor / top of a window
  note(ev, x) { this.log.push({ t: Math.round(this.last), ev, x: Math.round(x), dir: this.dir, lim: this.lastLim }); if (this.log.length > 30) this.log.shift(); }
  diag() { return { state: this.state, target: this.target, dir: this.dir, speed: this.speed, lim: this.lastLim, blockedRun: this.blockedRun, coolUntil: this.coolUntil, log: this.log }; }

  // ctx: {pos:{x,y}, size:{width,height}, area:{x,y,width,height}, scale, canWalk, idle, dragging, perched, catch(x, fromY, toY)}
  // returns {x, y, anim, dir}; x/y equal ctx.pos unless the pet is walking / falling right now. perch: what catch() returned.
  step(now, ctx) {
    const dt = Math.min(100, Math.max(0, now - this.last)) / 1000; this.last = now;
    const ax = ctx.pos.x; const ay = ctx.pos.y;
    const res = (x = ax, y = ay) => ({ x, y, anim: this.anim, dir: this.dir });
    const lim = this.limits(ctx); const floor = this.floorY(ctx);

    if (ctx.dragging) { this.state = 'dragged'; this.anim = null; this.cmd = null; this.vy = 0; return res(); }       // held in the hand
    if (this.state === 'dragged') { this.state = 'rest'; this.until = now + 12000 + this.rng() * 6000; }       // you put it there: it does not wander off at once

    // Walking / falling / climbing is only allowed while roaming is on and nothing holds the pet (glued to a window, pinned, looking for a window):
    // when that changes in the middle of a motion, the motion is cancelled on the spot.
    if (!ctx.canWalk && (this.state === 'fall' || this.state === 'climb' || this.state === 'walk' || (this.state === 'land' && !ctx.perched))) { this.state = 'rest'; this.anim = null; this.cmd = null; this.vy = 0; this.until = now + 1500; }
    // Somebody else moved the window while we were walking / falling (or a wall is in the way): stop, never fight it.
    if (this.cmd && (this.state === 'walk' || this.state === 'fall')) {
      const off = Math.abs(ax - this.cmd.x) + (this.state === 'fall' ? 0 : Math.abs(ay - this.cmd.y));
      this.mismatch = off > 20 ? this.mismatch + 1 : 0;
      if (this.mismatch >= 5) {
        this.mismatch = 0; this.cmd = null; this.note('moved-by-others', ax);
        if (this.state === 'walk') { this.blockedRun++; if (this.blockedRun >= 3) { this.coolUntil = now + 20000; this.blockedRun = 0; this.note('cooldown', ax); } }
        this.toRest(now, ctx, 500 + this.rng() * 700); return res();
      }
    }

    // The surface is higher than the pet (a window to sit on, a taller monitor): hop / climb up to it.
    if (ctx.canWalk && this.state !== 'fall' && this.state !== 'climb' && ay > floor + 2) { this.state = 'climb'; this.cmd = null; }
    if (this.state === 'climb') {
      if (!this.cmd) this.cmd = { x: ax, y: ay };
      this.cmd.y -= 1100 * dt;
      if (this.cmd.y <= floor) { const y = floor; this.state = 'land'; this.until = now + (this.dur.land || 420); this.anim = 'land'; this.cmd = null; return res(ax, y); }
      this.anim = 'hop'; return res(ax, this.cmd.y);
    }
    // Gravity: with roaming on, a pet in the air falls to the floor whatever else is going on (animation, Claude working, chat open).
    if (ctx.canWalk && this.state !== 'fall' && ay < floor - 2) { this.state = 'fall'; this.vy = 0; this.cmd = null; }
    if (this.state === 'fall') {
      if (!this.cmd) this.cmd = { x: ax, y: ay };
      const from = this.cmd.y; this.vy = Math.min(1700, this.vy + 1700 * dt); this.cmd.y += this.vy * dt;
      let x = ax;                                                                   // pulled back onto the screen while falling
      if (x < lim.min) x = lim.min; else if (x > lim.max) x = lim.max;
      this.cmd.x = x;
      const perch = ctx.catch && ctx.catch(x, from, Math.min(this.cmd.y, floor));      // something to land on before the floor
      if (perch || this.cmd.y >= floor) { this.vy = 0; this.state = 'land'; this.until = now + (this.dur.land || 420); this.anim = 'land'; this.cmd = null; return perch ? Object.assign(res(x, perch.y), { perch }) : res(x, floor); }
      this.anim = 'carried'; return res(this.cmd.x, this.cmd.y);
    }
    // Slide back in only if the CRAB itself is off the screen (the window has 40+ px of empty margin, and the user may park the crab at an edge)
    // or far outside the surface it sits on; never because the transparent window overhangs.
    const margin = (ctx.size.width - 64 * ctx.scale) / 2; const cl = margin + 8 * ctx.scale; const cr = margin + 56 * ctx.scale;
    const slide = ctx.range ? { min: lim.min - 60, max: lim.max + 60 } : { min: ctx.area.x - cl - 24, max: ctx.area.x + ctx.area.width - cr + 24 };
    if (ctx.canWalk && this.state !== 'fall' && (ax < slide.min || ax > slide.max)) {
      const tx = ax < slide.min ? slide.min + 20 : slide.max - 20; this.anim = null;
      return res(ax + Math.sign(tx - ax) * Math.min(Math.abs(tx - ax), 600 * dt), ay);
    }
    if (this.locked) return res();
    if (!ctx.idle) { this.state = 'rest'; this.anim = null; this.cmd = null; this.vy = 0; this.until = Math.max(this.until, now + 2000); return res(); }

    if (this.state === 'land' && now >= this.until) this.toRest(now, ctx, 800 + this.rng() * 1700);
    else if (this.state === 'walk') {
      if (!this.cmd) this.cmd = { x: ax, y: ay };
      const left = this.target - this.cmd.x;
      if (Math.abs(left) <= 2 || (this.dir > 0 && left < 0) || (this.dir < 0 && left > 0)) { const x = this.cmd.x; this.blockedRun = 0; this.cmd = null; this.toRest(now, ctx); return res(x, ay); }
      this.cmd.x += this.dir * this.speed * dt; this.anim = 'walk';
      this.cmd.x = Math.max(lim.min, Math.min(lim.max, this.cmd.x));
      return res(this.cmd.x, ay);
    } else if ((this.state === 'fidget' || this.state === 'hop') && now >= this.until) this.toRest(now, ctx);
    else if (this.state === 'rest' && now >= this.until) this.choose(now, ctx, lim, ax);
    return res();
  }

  toRest(now, ctx, wait) {
    this.state = 'rest'; this.anim = null; this.cmd = null;
    this.until = now + (wait != null ? wait : ctx.canWalk ? 1200 + this.rng() * 3800 : 9000 + this.rng() * 13000);
  }

  choose(now, ctx, lim, x) {
    const opts = [];
    if (ctx.canWalk && now >= this.coolUntil) opts.push(['walk', 5], ['hop', 1.2]);
    opts.push(['fidget', ctx.canWalk ? 3 : 1]);
    const pick = (list) => { const sum = list.reduce((a, [, w]) => a + w, 0); let r = this.rng() * sum; for (const [k, w] of list) { r -= w; if (r <= 0) return k; } return list[0][0]; };
    const kind = pick(opts);
    if (kind === 'walk') {
      // random side first, so the pet visits both halves of the screen: pick a target at least 150 px away on a random side
      const room = (side) => (side > 0 ? lim.max - x : x - lim.min);
      let side = this.rng() < 0.5 ? -1 : 1; if (room(side) < 150) side = -side;
      if (room(side) < 150) { this.state = 'fidget'; this.anim = 'lookAround'; this.until = now + (this.dur.lookAround || 2000); return; }
      const dist = 150 + this.rng() * (room(side) - 150);
      this.target = x + side * dist; this.dir = side; this.speed = (14 + this.rng() * 14) * ctx.scale;
      this.state = 'walk'; this.anim = 'walk'; this.cmd = { x, y: ctx.pos.y }; this.mismatch = 0;
    } else if (kind === 'hop') {
      this.state = 'hop'; this.anim = 'hop'; this.until = now + (this.dur.hop || 760);
    } else {
      const name = pick(FIDGETS); this.state = 'fidget'; this.anim = name; this.until = now + (this.dur[name] || 2000);
    }
  }
}
module.exports = { Roamer, FIDGETS };
