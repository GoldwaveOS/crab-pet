'use strict';
// "Memes from the pocket". Sources: (1) imgflip's public meme list (api.imgflip.com, images from i.imgflip.com),
// (2) your own pictures dropped into ~/.claude-pet/my-memes/. Everything downloaded is cached locally so it also works offline.
// Only the two imgflip hosts are ever contacted; no personal data is sent (plain GET requests).
const fs = require('fs');
const path = require('path');

const LIST_URL = 'https://api.imgflip.com/get_memes';
const ALLOWED_IMG_HOST = 'i.imgflip.com';
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp' };
const MAX_BYTES = 4 * 1024 * 1024;

class Memes {
  constructor({ home, fetchFn, rng = Math.random, now = Date.now }) {
    this.home = home; this.fetch = fetchFn; this.rng = rng; this.now = now;
    this.cacheDir = path.join(home, 'memes'); this.userDir = path.join(home, 'my-memes');
    this.recent = [];
  }
  ensure() { fs.mkdirSync(this.cacheDir, { recursive: true }); fs.mkdirSync(this.userDir, { recursive: true }); }

  localFiles() {
    const out = [];
    for (const dir of [this.cacheDir, this.userDir]) {
      let names = []; try { names = fs.readdirSync(dir); } catch (_) {}
      for (const n of names) if (/\.(jpe?g|png|gif|webp)$/i.test(n)) out.push({ file: path.join(dir, n), name: path.parse(n).name, user: dir === this.userDir });
    }
    return out;
  }

  async getList() {
    const f = path.join(this.cacheDir, 'list.json');
    try { const c = JSON.parse(fs.readFileSync(f, 'utf8')); if (this.now() - c.t < 24 * 3600 * 1000 && Array.isArray(c.memes) && c.memes.length) return c.memes; } catch (_) {}
    const res = await this.fetch(LIST_URL, { timeoutMs: 8000 });
    if (!res.ok) throw new Error('list http ' + res.status);
    const j = await res.json();
    const memes = ((j && j.data && j.data.memes) || []).filter((m) => m && m.url && m.id && this.okUrl(m.url)).map((m) => ({ id: String(m.id), name: String(m.name || m.id), url: m.url }));
    if (!memes.length) throw new Error('empty list');
    fs.writeFileSync(f, JSON.stringify({ t: this.now(), memes }));
    return memes;
  }
  okUrl(u) { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === ALLOWED_IMG_HOST; } catch (_) { return false; } }

  async download(m) {
    if (!this.okUrl(m.url)) throw new Error('host not allowed');
    const res = await this.fetch(m.url, { timeoutMs: 10000 });
    if (!res.ok) throw new Error('image http ' + res.status);
    const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!EXT[type]) throw new Error('not an image: ' + type);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) throw new Error('bad size ' + buf.length);
    const file = path.join(this.cacheDir, m.id.replace(/[^\w-]/g, '_') + EXT[type]);
    fs.writeFileSync(file, buf);
    return { file, name: m.name };
  }

  // Pick something to show: a fresh meme when online (about 2 of 3 times), otherwise something we already have.
  async pick({ online = true } = {}) {
    this.ensure();
    const local = this.localFiles().filter((x) => !this.recent.includes(x.file));
    const user = this.localFiles().filter((x) => x.user);
    let chosen = null;
    if (user.length && this.rng() < 0.25) chosen = user[Math.floor(this.rng() * user.length)];     // your own pictures sometimes
    if (!chosen && online && (this.rng() < 0.67 || !local.length)) {
      try {
        const list = await this.getList();
        const seen = new Set(this.localFiles().map((x) => path.parse(x.file).name));
        const fresh = list.filter((m) => !seen.has(m.id.replace(/[^\w-]/g, '_')));
        const m = (fresh.length ? fresh : list)[Math.floor(this.rng() * (fresh.length ? fresh.length : list.length))];
        chosen = await this.download(m);
      } catch (e) { this.lastError = String(e.message || e); }
    }
    if (!chosen) { const pool = local.length ? local : this.localFiles(); if (pool.length) chosen = pool[Math.floor(this.rng() * pool.length)]; }
    if (!chosen) return null;
    this.recent.push(chosen.file); if (this.recent.length > 12) this.recent.shift();
    const ext = path.extname(chosen.file).toLowerCase();
    const mime = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' }[ext];
    return { file: chosen.file, name: chosen.name, dataUrl: 'data:' + mime + ';base64,' + fs.readFileSync(chosen.file).toString('base64') };
  }
}
module.exports = { Memes, LIST_URL, ALLOWED_IMG_HOST };
