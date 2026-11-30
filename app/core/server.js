'use strict';
// Local control server of the pet (127.0.0.1 only, token protected).
// Receives hook events, brokers messages to live sessions (channel) with `claude -p --resume` fallback.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { spawn } = require('child_process');

// ---- local Claude Code chats on disk (~/.claude/projects/<project>/<session-id>.jsonl): the pet can attach to the latest one
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function transcriptCwd(file) {
  try {
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(65536); const len = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
    for (const line of buf.toString('utf8', 0, len).split('\n')) { try { const j = JSON.parse(line); if (j && typeof j.cwd === 'string' && j.cwd) return j.cwd; } catch (_) {} }
  } catch (_) {}
  return '';
}
async function latestTranscriptAsync(dir = claudeDir()) {   // same result, but yields to the event loop (pet stays responsive)
  const fsp = fs.promises; const root = path.join(dir, 'projects'); let best = null; let n = 0; let projects = [];
  try { projects = await fsp.readdir(root); } catch (_) { return null; }
  for (const p of projects) {
    let files; try { files = await fsp.readdir(path.join(root, p)); } catch (_) { continue; }
    const cand = files.filter((f) => f.endsWith('.jsonl') && UUID.test(f.slice(0, -6)));
    for (let i = 0; i < cand.length; i += 16) {
      if (n > 20000) break; n += 16;
      const stats = await Promise.all(cand.slice(i, i + 16).map((f) => fsp.stat(path.join(root, p, f)).then((st) => ({ f, st }), () => null)));
      for (const x of stats) if (x && x.st.isFile() && x.st.size > 0 && (!best || x.st.mtimeMs > best.mtime)) best = { id: x.f.slice(0, -6), file: path.join(root, p, x.f), mtime: x.st.mtimeMs };
    }
  }
  if (best) best.cwd = transcriptCwd(best.file);
  return best;
}
function latestTranscript(dir = claudeDir()) {
  const root = path.join(dir, 'projects'); let best = null; let n = 0; let projects = [];
  try { projects = fs.readdirSync(root); } catch (_) { return null; }
  for (const p of projects) {
    let files; try { files = fs.readdirSync(path.join(root, p)); } catch (_) { continue; }
    for (const f of files) {
      if (!f.endsWith('.jsonl') || !UUID.test(f.slice(0, -6)) || ++n > 20000) continue;
      const fp = path.join(root, p, f); let st; try { st = fs.statSync(fp); } catch (_) { continue; }
      if (st.isFile() && st.size > 0 && (!best || st.mtimeMs > best.mtime)) best = { id: f.slice(0, -6), file: fp, mtime: st.mtimeMs };
    }
  }
  if (best) best.cwd = transcriptCwd(best.file);
  return best;
}

const BIN_NAME = /(^|[\\/])claude[\w.-]*(\.exe|\.cmd)?$/i;

// Where Claude Code binaries usually live when `claude` is not on PATH (Desktop bundles its own copy).
function findKnownClaude() {
  const out = []; const h = os.homedir();
  const appdata = process.env.APPDATA || path.join(h, 'AppData', 'Roaming');
  const local = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local');
  const sub = (dir) => { try { return fs.readdirSync(dir).sort().reverse().map((v) => path.join(dir, v)); } catch (_) { return []; } };
  for (const root of [path.join(appdata, 'Claude', 'claude-code'), path.join(local, 'Claude', 'claude-code'), path.join(h, '.claude', 'local')]) {
    for (const d of sub(root)) for (const n of ['claude.exe', 'claude']) out.push(path.join(d, n));
  }
  out.push(path.join(h, '.local', 'bin', 'claude.exe'), path.join(h, '.local', 'bin', 'claude'), path.join(appdata, 'npm', 'claude.cmd'));
  return out.filter((p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } });
}

// Executable path of a running process (the Claude Code engine that hosts a session).
function execPathFromPid(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve('');
    if (process.platform === 'linux') { try { return resolve(fs.readlinkSync('/proc/' + pid + '/exe')); } catch (_) { return resolve(''); } }
    const cmd = process.platform === 'win32' ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id $env:PET_PID).Path']] : ['ps', ['-p', String(pid), '-o', 'comm=']];
    let out = '';
    try {
      const c = spawn(cmd[0], cmd[1], { env: Object.assign({}, process.env, { PET_PID: String(pid) }), windowsHide: true });
      const t = setTimeout(() => { try { c.kill(); } catch (_) {} resolve(''); }, 8000);
      c.stdout.on('data', (d) => (out += d)); c.on('error', () => { clearTimeout(t); resolve(''); });
      c.on('close', () => { clearTimeout(t); resolve(out.trim().split(/\r?\n/)[0] || ''); });
    } catch (_) { resolve(''); }
  });
}

// Windows: paths of running claude processes (Claude Desktop's engine); each is verified with --version before use.
let runningCache = { at: 0, v: [] };
function findRunningClaude() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    if (Date.now() - runningCache.at < 60000) return resolve(runningCache.v);
    let out = '';
    try {
      const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-Process -Name claude -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -ExpandProperty Path | Sort-Object -Unique) -join [Environment]::NewLine"], { windowsHide: true });
      const t = setTimeout(() => { try { c.kill(); } catch (_) {} finish(); }, 8000);
      const finish = () => { clearTimeout(t); runningCache = { at: Date.now(), v: out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) }; resolve(runningCache.v); };
      c.stdout.on('data', (d) => (out += d)); c.on('error', finish); c.on('close', finish);
    } catch (_) { resolve([]); }
  });
}

// How to start a claude binary: .cmd files need a shell, and with a shell Node does not quote the path itself.
// A bare name stays unquoted: quoting it breaks %~dp0 inside the npm shim.
function launch(bin) {
  const shell = process.platform === 'win32' && !/\.exe$/i.test(bin);
  return { shell, cmd: shell && /[\s&()^]/.test(bin) && fs.existsSync(bin) ? `"${bin}"` : bin };
}

// A candidate is only used if it really is the Claude Code CLI (Claude Desktop's own claude.exe must never be run with -p).
const probeCache = new Map();
function probe(bin) {
  if (probeCache.has(bin)) return probeCache.get(bin);
  const pr = new Promise((resolve) => {
    let out = ''; let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const { cmd, shell } = launch(bin);
      const c = spawn(cmd, ['--version'], { shell, windowsHide: true });
      const t = setTimeout(() => { try { c.kill(); } catch (_) {} fin(false); }, 8000);
      c.stdout.on('data', (d) => (out += d)); c.on('error', () => { clearTimeout(t); fin(false); });
      c.on('close', () => { clearTimeout(t); fin(/Claude Code/i.test(out)); });
    } catch (_) { fin(false); }
  });
  probeCache.set(bin, pr); return pr;
}
const EventEmitter = require('events');

class PetServer extends EventEmitter {
  constructor({ home, brain, config, version = '1.0.0', cleanEnv }) {
    super();
    this.home = home; this.brain = brain; this.config = config; this.version = version;
    this.cleanEnv = cleanEnv || (() => Object.assign({}, process.env));
    this.token = crypto.randomBytes(24).toString('hex');
    this.channels = new Set();     // {res, session_id, pid, cwd, since}
    this.pending = new Map();      // message id -> {id, text, session_id, sentAt, via, shown, saidByTool}
    this.nextId = 1;
    this.recent = [];
    this.stateExtra = () => ({});
    this.execPathFromPid = execPathFromPid;   // injectable for tests
    this.findKnownClaude = findKnownClaude; this.findRunningClaude = findRunningClaude;
    this.lastBound = '';
    this.perms = new Map(); this.nextPerm = 1;
    this.diskCache = { at: 0, v: null }; this.lastBin = ''; this.binFile = path.join(home, 'state.json');
    try { this.lastBin = JSON.parse(fs.readFileSync(this.binFile, 'utf8')).claudeBin || ''; } catch (_) {}
    this.server = null; this.port = 0;
    this.debug = !!process.env.CLAUDE_PET_TEST;
    brain.on('stop', (e) => this.onStop(e));
    brain.on('stopFailure', (e) => this.onStopFailure(e));
  }

  async start() {
    fs.mkdirSync(this.home, { recursive: true });
    this.server = http.createServer((req, res) => this.route(req, res));
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(Number(process.env.CLAUDE_PET_PORT) || 0, '127.0.0.1', resolve);
    });
    this.port = this.server.address().port;
    const info = { app: 'claude-pet', port: this.port, token: this.token, pid: process.pid, version: this.version, started: Date.now() };
    this.infoFile = path.join(this.home, 'daemon.json');
    fs.writeFileSync(this.infoFile, JSON.stringify(info), { mode: 0o600 });
    return info;
  }

  stop() {
    try { this.server && this.server.close(); } catch (_) {}
    for (const c of this.channels) { try { c.res.end(); } catch (_) {} }
    try {
      const cur = JSON.parse(fs.readFileSync(this.infoFile, 'utf8'));
      if (cur.pid === process.pid) fs.unlinkSync(this.infoFile);
    } catch (_) {}
  }

  // ---------- routing ----------
  authorized(req) {
    // Browsers always send Origin on cross-site requests; our own clients never do.
    if (req.headers.origin) return false;
    const t = req.headers['x-pet-token'] || '';
    const a = Buffer.from(String(t)); const b = Buffer.from(this.token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  json(res, code, obj) { const s = JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) }); res.end(s); }

  readBody(req) {
    return new Promise((resolve) => {
      let b = ''; req.setEncoding('utf8');
      req.on('data', (c) => { b += c; if (b.length > 2e6) req.destroy(); });
      req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (_) { resolve({}); } });
      req.on('error', () => resolve({}));
    });
  }

  async route(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/ping') {
      if (req.headers.origin) return this.json(res, 403, { error: 'forbidden' });
      return this.json(res, 200, { app: 'claude-pet', version: this.version });
    }
    if (!this.authorized(req)) return this.json(res, 403, { error: 'forbidden' });
    try {
      if (req.method === 'GET' && url.pathname === '/channel') return this.openChannel(req, res, url);
      if (req.method === 'GET' && url.pathname === '/state') return this.json(res, 200, Object.assign(this.brain.snapshot(), this.stateExtra(), { bound: (() => { const c = this.pickSession(); return c && { id: c.id, cwd: c.cwd, fromDisk: !!c.fromDisk }; })(), recent: this.recent.slice(-30), pending: this.pending.size, channels: [...this.channels].map((c) => ({ session_id: c.session_id, pid: c.pid, cwd: c.cwd })) }));
      const body = req.method === 'POST' ? await this.readBody(req) : {};
      switch (url.pathname) {
        case '/event': this.onEvent(body); return this.json(res, 200, { ok: true });
        case '/say': this.emit('say', { text: String(body.text || ''), ms: body.ms || 5000 }); if (body.session_id) this.markSaid(body.session_id); return this.json(res, 200, { ok: true });
        case '/emote': this.brain.emote(String(body.state || 'idle'), (body.seconds || 4) * 1000); return this.json(res, 200, { ok: true });
        case '/ack': { const p = this.pending.get(Number(body.id)); if (p) p.acked = true; return this.json(res, 200, { ok: true }); }
        case '/permission': return this.onPermission(body, req, res);
        case '/ctl': this.emit('ctl', String(body.cmd || '')); return this.json(res, 200, { ok: true });
        default:
          if (this.debug && url.pathname === '/debug/shot') return this.emit('debugShot', body, (r) => this.json(res, 200, r));
          if (this.debug && url.pathname === '/debug/eval') return this.emit('debugEval', body, (r) => this.json(res, 200, r));
          if (this.debug && url.pathname === '/debug/emit') { this.emit('debugEmit', body); return this.json(res, 200, { ok: true }); }
          return this.json(res, 404, { error: 'not found' });
      }
    } catch (e) { this.json(res, 500, { error: String(e && e.message || e) }); }
  }

  // ---------- permission requests answered from the pet (opt-in) ----------
  // The PermissionRequest hook calls this and waits. We answer {action:'allow'|'deny'|'none'}; 'none' = leave it to Claude's normal dialog.
  onPermission(b, req, res) {
    const skip = new Set(['ExitPlanMode', 'AskUserQuestion']);           // these need updatedInput; never auto-answered
    if (!this.config.get('permissionFromPet') || skip.has(b.tool)) return this.json(res, 200, { action: 'none' });
    const id = this.nextPerm++; const waitSec = Math.max(5, Math.min(40, Number(this.config.get('permissionWaitSec')) || 25));
    const p = { id, session_id: b.session_id || '', tool: String(b.tool || ''), details: String(b.details || '').slice(0, 600), cwd: b.cwd || '', res, done: false };
    p.timer = setTimeout(() => this.resolvePermission(id, 'none'), waitSec * 1000);
    this.perms.set(id, p);
    req.on('close', () => { if (!p.done) this.resolvePermission(id, 'none', true); });
    this.emit('permission', { id, tool: p.tool, details: p.details, cwd: p.cwd, waitSec });
  }
  resolvePermission(id, action, silent) {
    const p = this.perms.get(id); if (!p || p.done) return false;
    p.done = true; clearTimeout(p.timer); this.perms.delete(id);
    if (!silent) { try { this.json(p.res, 200, { action: ['allow', 'deny'].includes(action) ? action : 'none' }); } catch (_) {} }
    this.emit('permissionDone', { id, action, session_id: p.session_id });
    return true;
  }

  // ---------- events ----------
  onEvent(e) {
    this.recent.push({ t: Date.now(), event: e.event, tool: e.tool_name, session: e.session_id, child: !!e.child });
    if (this.recent.length > 60) this.recent.shift();
    if (['PostToolUse', 'PostToolUseFailure', 'Stop', 'UserPromptSubmit', 'SessionEnd'].includes(e.event) && !e.child) {
      for (const p of [...this.perms.values()]) if (p.session_id === e.session_id) this.resolvePermission(p.id, 'none');   // answered elsewhere
    }
    if (e.claude_bin && !e.child && e.claude_bin !== this.lastBin) { this.lastBin = e.claude_bin; try { fs.writeFileSync(this.binFile, JSON.stringify({ claudeBin: this.lastBin })); } catch (_) {} }
    this.brain.handle(e);
    this.emit('hook', e);
    if (!e.child) this.checkBound();
    for (const p of this.pending.values()) if (p.session_id === e.session_id && !e.child) p.activity = true;
  }

  openChannel(req, res, url) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write(': connected\n\n');
    const ch = { res, session_id: url.searchParams.get('session_id') || '', pid: Number(url.searchParams.get('pid')) || 0, cwd: url.searchParams.get('cwd') || '', since: Date.now() };
    this.channels.add(ch);
    const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch (_) {} }, 15000);
    req.on('close', () => { clearInterval(hb); this.channels.delete(ch); this.emit('channelClosed', ch); });
    this.emit('channelOpened', ch);
  }

  // ---------- user -> Claude ----------
  // The session a message should go to = the most recently active local chat:
  //  - sessions we saw hook events from (live, with pid / binary), or
  //  - the newest transcript on disk (chat opened before the pet started, or no events yet). Newest activity wins:
  //    start a new chat -> its SessionStart event is the newest; keep using an old one -> its transcript / events are.
  diskSession() {
    if (this.diskCache.at === 0) this.diskCache = { at: Date.now(), v: latestTranscript() };          // first time / invalidated: one quick sync scan
    else if (Date.now() - this.diskCache.at > 5000 && !this.diskBusy) {                                  // afterwards: refresh in the background
      this.diskBusy = true;
      latestTranscriptAsync().then((v) => { this.diskCache = { at: Date.now(), v }; }, () => {}).then(() => { this.diskBusy = false; });
    }
    return this.diskCache.v;
  }
  pickSession() {
    let best = null;
    for (const s of this.brain.sessions.values()) if (s.mainSeen && (!best || s.lastEvent > best.lastEvent)) best = s;
    const d = this.diskSession();
    if (d && (!best || (d.id !== best.id && d.mtime > best.lastEvent + 1500))) {
      const known = this.brain.sessions.get(d.id);
      return known && known.mainSeen ? known : { id: d.id, cwd: d.cwd, pid: 0, claudeBin: this.lastBin, lastEvent: d.mtime, fromDisk: true };
    }
    return best;
  }
  async claudeAvailable() {                      // false = the user has no Claude Code (e.g. free plan): the pet works as a plain companion
    if (this.lastBin || this.pickSession()) return true;
    if (this.findKnownClaude().length) return true;
    if ((await this.findRunningClaude()).length) return true;
    return !!(await probe(this.config.get('claudeBin') || 'claude'));
  }
  checkBound() {                                  // announce when the pet attaches to a different chat
    const cur = this.pickSession();
    if (cur && cur.id !== this.lastBound) { this.lastBound = cur.id; this.emit('bound', { id: cur.id, cwd: cur.cwd, fromDisk: !!cur.fromDisk }); }
    return cur;
  }

  channelFor(s) {
    if (!s) return null;
    let found = null;
    for (const c of this.channels) {
      if ((c.session_id && c.session_id === s.id) || (c.pid && s.pid && c.pid === s.pid)) return c;
      if (!found && c.cwd && s.cwd && c.cwd === s.cwd) found = c;
    }
    return found;
  }

  markSaid(session_id) { for (const p of this.pending.values()) if (p.session_id === session_id) p.saidByTool = true; }

  // Returns a promise that resolves with {ok, via, error}. Replies arrive through the 'reply' event.
  async sendUserMessage(text) {
    text = String(text || '').trim();
    if (!text) return { ok: false, error: 'empty' };
    const s = this.pickSession();
    if (!s) {                                     // no local chat has ever existed: the pet starts one for itself
      const id0 = this.nextId++; const p0 = { id: id0, text, session_id: '', sentAt: Date.now(), via: 'new', activity: false, acked: false, saidByTool: false };
      this.pending.set(id0, p0); this.runNew(p0);
      return { ok: true, via: 'new', id: id0 };
    }
    const id = this.nextId++;
    const p = { id, text, session_id: s.id, sentAt: Date.now(), via: null, activity: false, acked: false, saidByTool: false };
    this.pending.set(id, p);
    const mode = this.config.get('delivery');
    const ch = this.channelFor(s);
    if (mode !== 'resume' && ch) {
      p.via = 'channel';
      ch.res.write(`event: message\ndata: ${JSON.stringify({ id, text })}\n\n`);
      if (mode === 'auto') {
        setTimeout(() => {
          const still = this.pending.get(id);
          if (still && !still.activity && !still.done) { still.via = 'resume'; this.emit('delivery', { id, via: 'resume', fellBack: true }); this.runResume(still, s); }
        }, this.config.get('channelAckMs'));
      }
      return { ok: true, via: 'channel', id };
    }
    p.via = 'resume';
    this.runResume(p, s);
    return { ok: true, via: 'resume', id };
  }

  // Best binary for `claude -p --resume`: the session's own (hook), the engine process behind the session, known install dirs, config, PATH.
  async resolveBin(s) {
    const usable = async (b) => b && BIN_NAME.test(b) && fs.existsSync(b) && (await probe(b));
    if (await usable(s.claudeBin)) return s.claudeBin;
    if (await usable(this.lastBin)) return this.lastBin;           // the binary of the last session we heard from (Claude Desktop's own copy)
    if (!s.binTried || Date.now() - s.binTried > 30000) {
      s.binTried = Date.now();
      const p = await this.execPathFromPid(s.pid);
      if (await usable(p)) { s.claudeBin = p; return p; }
    }
    for (const k of this.findKnownClaude()) if (await usable(k)) { s.claudeBin = k; return k; }
    for (const k of await this.findRunningClaude()) if (await usable(k)) { s.claudeBin = k; return k; }
    return this.config.get('claudeBin') || 'claude';
  }

  async runResume(p, s) {
    // with a claude.cmd the id goes into a shell command line: only a plain id gets that far
    if (!/^[\w-]+$/.test(s.id)) return this.finishPending(p, { error: 'noSession' });
    return this.runClaude(p, ['-p', '--resume', s.id, '--output-format', 'json'], s, s.cwd);
  }

  // Start a brand new chat (the user never had one): `claude -p` in a private folder, remember its session id.
  async runNew(p) {
    const dir = path.join(this.home, 'pet-chat'); try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    return this.runClaude(p, ['-p', '--output-format', 'json'], { claudeBin: this.lastBin }, dir, (j) => {
      if (j && j.session_id) { this.diskCache = { at: 0, v: null }; this.emit('newChat', { id: j.session_id, cwd: dir }); }
    });
  }

  async runClaude(p, args, s, cwd, onJson) {
    const bin = await this.resolveBin(s);
    const { cmd, shell } = launch(bin);
    let out = ''; let err = '';
    let child;
    try {
      child = spawn(cmd, args, { cwd: cwd && fs.existsSync(cwd) ? cwd : undefined,   // a deleted project folder must not make spawn fail
        env: Object.assign(this.cleanEnv(), { CLAUDE_PET_CHILD: '1' }), shell, windowsHide: true });
    } catch (e) { return this.finishPending(p, { error: String(e.message) }); }
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => this.finishPending(p, { error: e.code === 'ENOENT' ? 'noClaude' : String(e.message) }));
    child.on('close', (code) => {
      let text = ''; let j = null;
      if (/No conversation found/i.test(out + err)) return this.finishPending(p, { error: 'emptySession' });
      try { j = JSON.parse(out); text = typeof j.result === 'string' ? j.result : ''; if (j.is_error && !text) text = 'error'; } catch (_) { text = out.trim(); }
      if (!text && code !== 0) return this.finishPending(p, { error: /not recognized|not found|ENOENT/i.test(err) ? 'noClaude' : (err || 'claude exited with ' + code).slice(0, 400) });
      if (onJson) onJson(j);
      this.finishPending(p, { text });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(p.text);   // prompt via stdin: no shell quoting issues
  }

  finishPending(p, r) {
    if (p.done) return; p.done = true;
    this.pending.delete(p.id);
    this.emit('reply', Object.assign({ id: p.id, via: p.via }, r));
  }

  // Channel-delivered message finished: show Claude's final answer in the dialog.
  onStop(e) {
    if (e.child) return;
    for (const p of this.pending.values()) {
      if (p.session_id === e.session_id && p.via === 'channel' && !p.done) {
        p.done = true; this.pending.delete(p.id);
        this.emit('reply', { id: p.id, via: 'channel', text: e.last_assistant_message || '' });
        return;
      }
    }
    this.emit('turnDone', e);
  }
  onStopFailure(e) {
    for (const p of this.pending.values()) if (p.session_id === e.session_id && !p.done) { p.done = true; this.pending.delete(p.id); this.emit('reply', { id: p.id, via: p.via, error: e.error_type || e.error || 'error' }); }
  }
}
module.exports = { PetServer, findKnownClaude, execPathFromPid, latestTranscript, launch };
