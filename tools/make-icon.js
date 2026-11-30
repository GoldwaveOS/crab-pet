'use strict';
// Renders assets/icon.png (tray icon) and assets/preview.png from the sprite JSON. Pure node (zlib PNG writer).
const fs = require('fs'); const path = require('path'); const zlib = require('zlib');
const sprite = require('../app/sprites/crab.json');

function png(w, h, rgba) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hex = (c) => { const m = /^#(..)(..)(..)$/.exec(c); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 255] : null; };

// compose static crab on a W x H pixel buffer
function crab() {
  const W = 48; const H = 32; const buf = Buffer.alloc(W * H * 4);
  const put = (rows, ox, oy) => rows.forEach((r, y) => [...r].forEach((ch, x) => { const c = hex(sprite.palette[ch] || ''); if (c && ch !== '.') { const i = ((oy + y) * W + ox + x) * 4; buf.set(c, i); } }));
  const P = sprite.parts;
  P.leg.at.forEach(([x, y]) => put(P.leg.rows, x, y));
  put(P.body.rows, ...P.body.at); put(P.armL.rows, ...P.armL.at); put(P.armR.rows, ...P.armR.at);
  sprite.eyes.at.forEach(([x, y]) => put(P.eyeOpen.rows, x, y));
  return { W, H, buf };
}
const { W, H, buf } = crab();
function scaleUp(buf, W, H, s, pad = 0, size = null) {
  const OW = size || W * s + pad * 2; const OH = size || H * s + pad * 2; const out = Buffer.alloc(OW * OH * 4);
  const ox = Math.floor((OW - W * s) / 2); const oy = Math.floor((OH - H * s) / 2);
  for (let y = 0; y < H * s; y++) for (let x = 0; x < W * s; x++) buf.copy(out, ((oy + y) * OW + ox + x) * 4, ((Math.floor(y / s)) * W + Math.floor(x / s)) * 4, ((Math.floor(y / s)) * W + Math.floor(x / s)) * 4 + 4);
  return { OW, OH, out };
}
fs.mkdirSync(path.join(__dirname, '..', 'assets'), { recursive: true });
let r = scaleUp(buf, W, H, 4, 0, 192); // square 192 icon: 48*4 = 192 wide
fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), png(r.OW, r.OH, r.out));
r = scaleUp(buf, W, H, 8, 16);
fs.writeFileSync(path.join(__dirname, '..', 'assets', 'preview.png'), png(r.OW, r.OH, r.out));
console.log('icons written');
