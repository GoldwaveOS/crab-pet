'use strict';
// PetEngine: data-driven pixel animation engine. Sprites (ASCII + palette) and animations (keyframe JSON)
// are plain data -> add a new look/animation by dropping a JSON file, no code changes needed.
(function (root) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

  function sampleTrack(keys, t) {
    if (!keys || !keys.length) return 0;
    if (t <= keys[0][0] || keys.length === 1) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        const [t0, v0] = keys[i - 1]; const [t1, v1] = keys[i];
        if (t1 === t0) return v1;
        return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0));
      }
    }
    return keys[keys.length - 1][1];
  }

  const NUM_PARAMS = ['x', 'y', 'squash', 'armL', 'armR', 'armLx', 'armRx', 'lookX', 'lookY', 'legL', 'legR'];

  class PetEngine {
    constructor(canvas, sprite, anims, opts = {}) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d');
      this.sprite = sprite; this.anims = anims;
      this.W = sprite.size[0]; this.H = sprite.size[1];
      this.off = document.createElement('canvas'); this.off.width = this.W; this.off.height = this.H;
      this.octx = this.off.getContext('2d', { willReadFrequently: true });
      this.scale = opts.scale || 4;
      this.parts = {}; this.props = {};
      for (const [k, p] of Object.entries(sprite.parts)) this.parts[k] = this.bake(p.rows);
      for (const [k, p] of Object.entries(sprite.props)) this.props[k] = this.bake(p.rows);
      this.setScale(this.scale);
      this.t0 = performance.now();
      this.animName = null; this.anim = null; this.animStart = 0;
      this.prev = null; this.blendStart = 0; this.BLEND = 170;
      this.cursor = { x: 0, y: 0 };
      this.input = { progress: 0.5, active: false };
      this.glance = null;
      this.hover = false; this.pressed = false; this.dir = 1;
      this.skin = { color: 'coral', hat: 'none', glasses: 'none', extra: 'none' }; this.cosmetics = null; this.cos = {};
      this.nextBlink = performance.now() + 2500; this.blinkAt = -1;
      this.lastParams = this.zero();
      this.setAnimation(opts.initial || 'idle');
    }

    bake(rows) {
      const w = Math.max(...rows.map((r) => r.length)); const h = rows.length;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      for (let y = 0; y < h; y++) for (let x = 0; x < rows[y].length; x++) {
        const ch = rows[y][x]; const col = (this.palette || this.sprite.palette)[ch];
        if (ch === '.' || ch === ' ' || !col) continue;
        g.fillStyle = col; g.fillRect(x, y, 1, 1);
      }
      return c;
    }

    setScale(s) {
      this.scale = s; const dpr = window.devicePixelRatio || 1;
      this.canvas.style.width = this.W * s + 'px'; this.canvas.style.height = this.H * s + 'px';
      this.canvas.width = Math.round(this.W * s * dpr); this.canvas.height = Math.round(this.H * s * dpr);
    }

    zero() { const p = {}; for (const k of NUM_PARAMS) p[k] = 0; return p; }

    setAnimation(name) {
      if (!this.anims[name] || name === this.animName) return;
      this.prev = Object.assign({}, this.lastParams);
      this.animName = name; this.anim = this.anims[name];
      this.animStart = performance.now(); this.blendStart = this.animStart;
    }

    // ---- cosmetics: body colour (palette remap of 'o') + hats / glasses / accessories drawn with the body
    setCosmetics(c) { this.cosmetics = c; this.applySkin(this.skin); }
    setSkin(skin) { this.applySkin(Object.assign({}, this.skin, skin)); }
    applySkin(skin) {
      this.skin = skin; const c = this.cosmetics || { colors: {}, hats: {}, glasses: {}, extras: {} };
      const base = this.sprite.palette.o; const col = c.colors && c.colors[skin.color];
      this.palette = Object.assign({}, this.sprite.palette, col ? { o: col.hex } : { o: base });
      for (const [k, p] of Object.entries(this.sprite.parts)) this.parts[k] = this.bake(p.rows);
      this.cos = {};
      for (const [group, key] of [['hats', 'hat'], ['glasses', 'glasses'], ['extras', 'extra']]) {
        const item = c[group] && c[group][skin[key]];
        if (item) this.cos[group] = { canvas: this.bake(item.rows), at: item.at };
      }
    }
    has(name) { return !!this.anims[name]; }
    setDir(d) { this.dir = d < 0 ? -1 : 1; }

    setCursor(vx, vy) { this.cursor = { x: vx, y: vy }; }
    setInput(progress, active) { this.input = { progress: clamp(progress, 0, 1), active }; }
    doGlance(vx, vy, ms) { this.glance = { x: vx, y: vy, until: performance.now() + ms }; this.blinkAt = performance.now(); }

    localTime(now) {
      const a = this.anim; const el = now - this.animStart;
      return a.loop === false ? Math.min(el, a.duration) : el % a.duration;
    }

    computeParams(now) {
      const a = this.anim; const t = this.localTime(now); const p = this.zero();
      for (const k of NUM_PARAMS) if (a.tracks && a.tracks[k]) p[k] = sampleTrack(a.tracks[k], t);
      const mode = a.look || 'none'; let lx = 0; let ly = 0;
      if (mode === 'cursor') { lx = this.cursor.x * 2.4; ly = this.cursor.y * 2.4; }
      else if (mode === 'dir') { lx = this.dir * 2; ly = 0; }
      else if (mode === 'input') { lx = -2 + 4 * this.input.progress; ly = 1.5; }
      p.lookX += lx; p.lookY += ly;
      if (this.glance) { if (now < this.glance.until) { p.lookX = this.glance.x * 2.4; p.lookY = this.glance.y * 2.4; } else this.glance = null; }
      if (this.hover && this.animName !== 'carried') p.armR = -7 + Math.sin(now / 90) * 2;
      if (this.pressed) p.squash += 2;
      const w = clamp((now - this.blendStart) / this.BLEND, 0, 1);
      if (this.prev && w < 1) { const e = ease(w); for (const k of NUM_PARAMS) p[k] = this.prev[k] + (p[k] - this.prev[k]) * e; }
      this.lastParams = p;
      return p;
    }

    eyeShape(now) {
      const a = this.anim; let shape = a.eyes || 'open';
      if (a.eyesTrack) { const t = this.localTime(now); for (const [ts, sh] of a.eyesTrack) if (t >= ts) shape = sh; return shape; }
      if (shape === 'open' && a.blink !== false) {
        if (now >= this.nextBlink) { this.blinkAt = now; this.nextBlink = now + 2200 + Math.random() * 3600; }
        const b = now - this.blinkAt;
        if (b >= 0 && b < 220) shape = (b < 70 || b >= 150) ? 'half' : 'line';
      }
      return shape;
    }

    draw(now) {
      now = now || performance.now();
      const P = this.computeParams(now); const a = this.anim; const g = this.octx;
      const S = this.sprite; const [cx, cy] = S.crabAt; const t = this.localTime(now);
      g.clearRect(0, 0, this.W, this.H);
      const dx = cx + Math.round(P.x); const dy = cy + Math.round(P.y); const sq = Math.round(P.squash);
      const showProp = (p) => !p.show || p.show.some(([s, e]) => t >= s && t < e);
      const drawProp = (p) => { const c = this.props[p.sprite]; if (c && showProp(p)) g.drawImage(c, p.at[0], p.at[1]); };
      const props = a.props || [];
      props.filter((p) => p.layer !== 'front').forEach(drawProp);
      // ground shadow (shrinks while jumping)
      const sh = this.parts.shadow; const sp = S.parts.shadow.at;
      const lifted = Math.round(P.y) < -3;
      g.drawImage(sh, 0, 0, sh.width, lifted ? 1 : sh.height, cx + sp[0], cy + sp[1], sh.width, lifted ? 1 : sh.height);
      // legs (hidden while sitting behind the laptop); they stay on the ground while the body squashes
      if (!a.sit) {
        const leg = this.parts.leg; const lp = S.parts.leg.at;
        lp.forEach(([lx, ly], i) => {
          const lift = Math.round(i < 2 ? P.legL : P.legR);
          const top = dy + ly + sq; const bottom = dy + ly + leg.height + Math.min(0, lift);
          const h = clamp(bottom - top, 0, leg.height + 4);
          if (h > 0) g.drawImage(leg, 0, 0, leg.width, Math.min(h, leg.height), dx + lx, top, leg.width, Math.min(h, leg.height));
        });
      }
      const bp = S.parts.body.at;
      g.drawImage(this.parts.body, dx + bp[0], dy + bp[1] + sq);
      const al = S.parts.armL.at; const ar = S.parts.armR.at;
      g.drawImage(this.parts.armL, dx + al[0] + Math.round(P.armLx), dy + al[1] + sq + Math.round(P.armL));
      g.drawImage(this.parts.armR, dx + ar[0] + Math.round(P.armRx), dy + ar[1] + sq + Math.round(P.armR));
      // eyes
      const shape = this.eyeShape(now);
      const lookX = clamp(Math.round(P.lookX), -2, 2); const lookY = clamp(Math.round(P.lookY), -2, 2);
      const n = S.eyes.size; const off = { open: 0, wide: -1, happy: 0, x: 0, line: Math.floor(n / 2), half: 1 }[shape] || 0;
      const key = { open: 'eyeOpen', wide: 'eyeWide', happy: 'eyeHappy', x: 'eyeX', line: 'eyeLine', half: 'eyeHalf' }[shape] || 'eyeOpen';
      const noLook = shape === 'happy' || shape === 'x' || shape === 'line';
      S.eyes.at.forEach(([ex, ey]) => {
        g.drawImage(this.parts[key], dx + ex + (noLook ? 0 : lookX), dy + ey + sq + off + (noLook ? 0 : lookY));
      });
      const cosDraw = (k) => { const it = this.cos[k]; if (it) g.drawImage(it.canvas, dx + it.at[0], dy + sq + it.at[1]); };
      cosDraw('extras'); cosDraw('glasses'); cosDraw('hats');
      props.filter((p) => p.layer === 'front').forEach(drawProp);
      this.present();
    }

    present() {
      const c = this.ctx; c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, this.canvas.width, this.canvas.height);
      c.drawImage(this.off, 0, 0, this.W, this.H, 0, 0, this.canvas.width, this.canvas.height);
    }

    // Is there an opaque sprite pixel under CSS point (px, py) relative to the canvas?
    hit(px, py) {
      const x = Math.floor(px / this.scale); const y = Math.floor(py / this.scale);
      if (x < 0 || y < 0 || x >= this.W || y >= this.H) return false;
      const x0 = Math.max(0, x - 2); const y0 = Math.max(0, y - 2);          // 5x5 sprite pixels around the pointer: thin legs / claws are easy to grab
      const d = this.octx.getImageData(x0, y0, Math.min(5, this.W - x0), Math.min(5, this.H - y0)).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 20) return true;
      return false;
    }
  }
  root.PetEngine = PetEngine;
  root.PetEngine.sampleTrack = sampleTrack;
})(typeof window !== 'undefined' ? window : globalThis);
