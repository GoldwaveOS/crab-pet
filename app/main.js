'use strict';
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, net, shell, dialog, Notification, clipboard, ClipboardItem } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Config } = require('./core/config');
const { Brain } = require('./core/brain');
const { PetServer } = require('./core/server');
const { WinWatch, UiaWatch, WinListWatch } = require('./core/winwatch');
const { Roamer } = require('./core/roam');
const { Memes } = require('./core/memes');
const anchor = require('./core/anchor');
const glue = require('./core/glue');
const { Commentator } = require('./core/commentary');
const { Achievements, streakOf } = require('./core/achievements');
const i18n = require('./core/i18n');
const { LOCALES } = require('./core/locales');
const { TOTAL: NANO_MS } = require('./renderer/nano');
const { workLine } = require('./core/summary');
const { BeachBall } = require('./core/ball');
const { keepPresses } = require('./core/presses');
const { sendToChat } = require('./core/regularchat');
const { execFile } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HOME = process.env.CLAUDE_PET_HOME || path.join(os.homedir(), '.claude-pet');
const HEADROOM = 150;            // transparent strip above the crab for speech bubbles / permission card
const MIN_W = 320;
const VERSION = require('../package.json').version;
const GAMES = {
  chess: { file: 'chess.html', w: 470, h: 610 }, ttt: { file: 'ttt.html', w: 400, h: 540 },
  ships: { file: 'ships.html', w: 760, h: 590 }, snake: { file: 'snake.html', w: 450, h: 590 },
};
const SOUND_CLASS = { chime: 'important', alert: 'important', bell: 'important', error: 'all', pop: 'all', win: 'all', lose: 'all' };

if (process.env.CLAUDE_PET_TEST) app.commandLine.appendSwitch('disable-gpu');
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('com.claudepet.pet');

let config; let brain; let server; let petWin; let chatWin; let memeWin; let tray; let lang = 'en'; let strings;
const winwatch = new WinWatch(); let uia = null;
const desk = { present: false, min: false, rect: null, seen: false, floating: false, busy: false };   // Claude Desktop window
const games = {};                // name -> BrowserWindow
let history = []; let lastWhere = ''; let hidden = false; let drag = null; let saveTimer = 0; let histTimer = 0;
let quitTimer = null; let hadSession = false; let sendPet = () => {}; let fgProc = ''; let pendingCount = 0;
let assets = null; let cosmetics = null; let roamer = null; let memes = null; let permCount = 0; let lastLoco = '';
let memeBusy = false; let memeAbort = false; let memeDismissed = false; let memeTimer = 0; let memeReadyResolve = null;
let winListWatch = null; let winList = []; let glueState = null;
let stopSpoken = false; let crownTimer = 0;   // the task summary owns the bubble at Stop; the victory crown
let ball = null;                  // {sim, win, outing, loop}: the beach ball game
let nanoTimer = 0;                // set while the easter egg runs
let outing = null;                // {kind, home, glue}: the pet has left its spot for a while and will come back
const moveLog = [];
// Electron on Windows with fractional display scaling (125% / 150%) can GROW a frameless window a little on every move.
// After a while the pet window was 556x1088 instead of 320x430, hung off the screen and "slid". Lock the size and repair any drift.
function lockSize(w, h) { try { petWin.setMinimumSize(w, h); petWin.setMaximumSize(w, h); } catch (_) {} }
function enforceSize() {
  if (!petWin) return false; const { width, height } = petSize(); const b = petWin.getBounds();
  if (Math.abs(b.width - width) <= 1 && Math.abs(b.height - height) <= 1) return false;
  moveLog.push({ at: new Date().toISOString().slice(11, 19), src: 'size-drift-fixed', from: [b.width, b.height], to: [width, height] }); if (moveLog.length > 25) moveLog.shift();
  try { petWin.setMinimumSize(1, 1); petWin.setMaximumSize(10000, 10000); } catch (_) {}
  petWin.setBounds({ x: Math.round(b.x + (b.width - width) / 2), y: b.y + b.height - height, width, height }); lockSize(width, height);
  return true;
}
function movePet(x, y, src) {
  if (!petWin) return; const b = petWin.getBounds(); x = Math.round(x); y = Math.round(y);
  if (Math.abs(x - b.x) > 80 || Math.abs(y - b.y) > 80) { moveLog.push({ at: new Date().toISOString().slice(11, 19), src, from: [b.x, b.y], to: [x, y] }); if (moveLog.length > 25) moveLog.shift(); }
  // Send the size we WANT with every move (never the one Windows reports back): setPosition alone grew the window by 1-3 px on
  // scaled displays at every single move, and the repair right after it made the crab tremble.
  petWin.setBounds(Object.assign({ x, y }, petSize())); enforceSize();
}
let petHold = false; let petHoldAt = 0;
let comm = null; let ach = null; let achWin = null; let fgDip = null; let lastGlanceProc = ''; let dropGuardUntil = 0; let dragC = null; let lastTurnSec = 0;
let fsHidden = false; let guestWin = null; let guestBusy = false; let notes = []; let stats = { days: {}, summaryShown: '' }; let notesWin = null; let guestTimer = 0;
let lastAnswer = ''; let nextCare = 0; let lastPhrases = [];
let timer = null;                // {kind, endsAt, label, then}
let busyTimer = 0;

const tr = (k) => strings[k] || k;
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const fmt = (sec) => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60); const s = sec % 60; return m ? `${m}${tr('unitMin')} ${s}${tr('unitSec')}` : `${s}${tr('unitSec')}`; };

// ---------------------------------------------------------------- assets
function mergeCosmetics(base, extra) {
  const out = JSON.parse(JSON.stringify(base));
  for (const g of ['colors', 'hats', 'glasses', 'extras']) Object.assign(out[g] = out[g] || {}, (extra && extra[g]) || {});
  return out;
}
function loadAssets() {
  const sprite = readJson(path.join(__dirname, 'sprites', 'crab.json'));
  const anims = {};
  // Built-in animations, then user animations (~/.claude-pet/animations/*.json) which can add or override.
  for (const dir of [path.join(__dirname, 'animations'), path.join(HOME, 'animations')]) {
    let files = []; try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch (_) {}
    for (const f of files) { try { const a = readJson(path.join(dir, f)); if (a && a.name) anims[a.name] = a; } catch (e) { console.error('bad animation', f, e.message); } }
  }
  let userSprite = null; try { userSprite = readJson(path.join(HOME, 'sprite.json')); } catch (_) {}
  let userCos = null; try { userCos = readJson(path.join(HOME, 'cosmetics.json')); } catch (_) {}
  const builtIn = readJson(path.join(__dirname, 'sprites', 'cosmetics.json'));
  for (const [code, l] of Object.entries(LOCALES)) for (const [group, names] of Object.entries(l.cosmetics)) for (const [id, name] of Object.entries(names)) { const item = (builtIn[group] || {})[id]; if (item) (item.name = item.name || {})[code] = name; }
  cosmetics = mergeCosmetics(builtIn, userCos);
  return { sprite: userSprite || sprite, anims, cosmetics };
}
const animDur = (n) => (assets && assets.anims[n] && assets.anims[n].duration) || 0;

function petSize() {
  const s = config.get('scale'); const w = 64 * s; const h = 56 * s;
  return { width: Math.max(MIN_W, w), height: h + HEADROOM };
}
function clampToDisplay(b) {
  const d = screen.getDisplayMatching(b).workArea;
  return {
    x: Math.min(Math.max(b.x, d.x - Math.round(b.width * 0.3)), d.x + d.width - Math.round(b.width * 0.7)),
    y: Math.min(Math.max(b.y, d.y - HEADROOM), d.y + d.height - Math.round(b.height * 0.5)),
  };
}

// ---------------------------------------------------------------- windows
function createPetWindow() {
  const { width, height } = petSize();
  const wa = screen.getPrimaryDisplay().workArea;
  let x = config.get('x'); let y = config.get('y');
  if (x == null || y == null) { x = wa.x + wa.width - width - 24; y = wa.y + wa.height - height - 8; }
  const pos = clampToDisplay({ x, y, width, height });
  petWin = new BrowserWindow({
    x: pos.x, y: pos.y, width, height, frame: false, transparent: true, resizable: false, hasShadow: false,
    skipTaskbar: true, focusable: false, show: false, fullscreenable: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  lockSize(width, height); keepPresses(petWin, screen);
  petWin.setAlwaysOnTop(config.get('alwaysOnTop'), 'screen-saver');
  petWin.setIgnoreMouseEvents(true, { forward: true });
  petWin.loadFile(path.join(__dirname, 'renderer', 'pet.html'));
  petWin.once('ready-to-show', () => { if (!desktopWanted() && !hidden) petWin.showInactive(); });
  petWin.on('closed', () => { petWin = null; });
  sendPet = (ch, p) => { if (petWin && !petWin.isDestroyed()) petWin.webContents.send(ch, p); };
}

function createChatWindow() {
  chatWin = new BrowserWindow({
    width: 360, height: 320, frame: false, transparent: true, resizable: false, hasShadow: false, skipTaskbar: true,
    show: false, backgroundColor: '#00000000', alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  chatWin.setAlwaysOnTop(true, 'screen-saver');
  chatWin.loadFile(path.join(__dirname, 'renderer', 'chat.html'));
  chatWin.on('closed', () => { chatWin = null; sendPet('input', { progress: 0.5, active: false }); });
}

function openGame(name) {
  const g = GAMES[name]; if (!g) return;
  const w = games[name];
  if (w && !w.isDestroyed()) { w.show(); w.focus(); w.webContents.send('game:show'); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    width: g.w, height: g.h, frame: false, resizable: false, show: false, backgroundColor: '#1c1917', skipTaskbar: false, alwaysOnTop: true,
    x: wa.x + Math.round((wa.width - g.w) / 2), y: wa.y + Math.round((wa.height - g.h) / 2),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.loadFile(path.join(__dirname, 'renderer', g.file));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { delete games[name]; });
  games[name] = win;
}
const gameOpen = () => Object.values(games).some((w) => w && !w.isDestroyed() && w.isVisible());

function createMemeWindow() {
  memeWin = new BrowserWindow({
    width: 320, height: 300, frame: false, transparent: true, resizable: false, hasShadow: false, skipTaskbar: true, focusable: false, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  memeWin.setAlwaysOnTop(true, 'screen-saver'); keepPresses(memeWin, screen);
  memeWin.loadFile(path.join(__dirname, 'renderer', 'meme.html'));
  memeWin.on('closed', () => { memeWin = null; });
}

function placeChat() {
  if (!chatWin || !petWin) return;
  const pb = petWin.getBounds(); const [cw, ch] = chatWin.getSize();
  const wa = screen.getDisplayMatching(pb).workArea;
  const crabTop = pb.y + HEADROOM;
  let x = Math.round(pb.x + pb.width / 2 - cw / 2); let y = crabTop - ch + 6;
  if (y < wa.y) y = Math.min(pb.y + pb.height - 4, wa.y + wa.height - ch);   // not enough room above: go below
  x = Math.min(Math.max(x, wa.x), wa.x + wa.width - cw);
  chatWin.setPosition(x, Math.max(wa.y, y));
}

// ---------------------------------------------------------------- chat history (persisted)
const HIST_FILE = path.join(HOME, 'history.json');
function loadHistory() { try { const j = readJson(HIST_FILE); if (Array.isArray(j)) history = j.filter((m) => m && typeof m.text === 'string').slice(-200); } catch (_) {} }
function saveHistory() { clearTimeout(histTimer); histTimer = setTimeout(() => { try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(HIST_FILE, JSON.stringify(history.slice(-200))); } catch (_) {} }, 500); }
function pushMsg(m) { history.push(Object.assign({ t: Date.now() }, m)); if (history.length > 200) history = history.slice(-200); saveHistory(); }

const toRegularChat = () => config.get('chatTarget') === 'chat';
// Regular chat: the text is pasted into the chat that is open in Claude Desktop (a new one by link if there is no window).
// Pressing Enter stays with the human.
const pasteIntoClaude = () => new Promise((resolve) => {              // 'pasted' | 'nowindow' | 'blocked'
  execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'core', 'ps', 'paste.ps1')], { windowsHide: true, timeout: 15000 },
    (err, out) => { if (err) console.error('[paste]', err.message); resolve(String(out || '').trim().split(/\r?\n/).pop() || 'blocked'); });
});
async function openRegularChat(text) {
  const r = await sendToChat(text, { clipboard, ClipboardItem, paste: pasteIntoClaude, openLink: (url) => shell.openExternal(url) });
  if (r.ok) { bump('msgs'); if (chatWin) chatWin.hide(); bubble(tr(r.status), 9000, 'info'); }   // out of the way of Claude's input box
  return r;
}

function pushHistory() {
  if (!chatWin || chatWin.isDestroyed()) return;
  const cur = server && server.pickSession(); const where = toRegularChat() ? tr('targetChat') : cur && cur.cwd ? path.basename(cur.cwd) : lastWhere;
  chatWin.webContents.send('chat:history', { messages: history.slice(-80), where, pending: pendingCount > 0 });
}
function openChat(focus = true) {
  if (!chatWin) createChatWindow();
  placeChat();
  const show = () => { focus ? chatWin.show() : chatWin.showInactive(); pushHistory(); sendPet('bubble', null); };
  if (chatWin.webContents.isLoading()) chatWin.webContents.once('did-finish-load', () => { placeChat(); show(); }); else show();
  if (focus) brain.wake();
}
function toggleChat() { if (chatWin && chatWin.isVisible()) chatWin.hide(); else openChat(true); }

function bubble(text, ms = 4000, kind = 'info') { if (chatWin && chatWin.isVisible()) return; sendPet('bubble', { text, ms, kind }); }
function playSound(name) {
  const mode = config.get('sound'); if (mode === 'off') return;
  if (mode === 'important' && SOUND_CLASS[name] !== 'important') return;
  sendPet('sound', name);
}

// ---------------------------------------------------------------- Claude Desktop attachment
const desktopWanted = () => config.get('desktopMode') && (process.platform === 'win32' || process.env.CLAUDE_PET_FORCE_DESKTOP === '1');
const attached = () => desktopWanted() && !outing && !glueState && !config.get('pinned') && !config.get('roam') && !desk.floating && desk.present && !desk.min && !!desk.rect;

function toDipRect(r) {      // physical screen pixels (from user32) -> Electron DIPs
  try {
    const a = screen.screenToDipPoint({ x: r.l, y: r.t }); const b = screen.screenToDipPoint({ x: r.r, y: r.b });
    return { l: a.x, t: a.y, r: b.x, b: b.y };
  } catch (_) { const f = screen.getPrimaryDisplay().scaleFactor || 1; return { l: r.l / f, t: r.t / f, r: r.r / f, b: r.b / f }; }
}
// The pet follows the Claude Desktop window only while "attached". Whenever attachment RESUMES after a pause (roaming was on, the pet was glued to a
// window, the Claude window was minimised / found again, an option was toggled in the menu) the pet stays exactly where it is and the offset to the
// window is re-measured. It used to snap back to the corner using an old, stale offset: that was the "teleport after I opened the menu".
let wasAttached = false; let everAttached = false;
function rebaseAttach() {
  if (!petWin || !desk.rect) return;
  const b = petWin.getBounds(); const o = anchor.offsetFrom(toDipRect(desk.rect), { width: b.width, height: b.height }, { x: b.x, y: b.y });
  config.data.desktopOffsetX = o.dx; config.data.desktopOffsetY = o.dy; config.save();
}
function repositionToApp() {
  if (!petWin) return;
  if (!attached()) { wasAttached = false; return; }
  if (drag || Date.now() < dropGuardUntil) return;
  if (!wasAttached) { wasAttached = true; if (everAttached) { rebaseAttach(); return; } everAttached = true; }       // first time ever: go to the saved spot
  enforceSize(); const b = petWin.getBounds(); const app = toDipRect(desk.rect);
  const p = anchor.position(app, { width: b.width, height: b.height }, { dx: config.get('desktopOffsetX'), dy: config.get('desktopOffsetY') });
  if (p.x !== b.x || p.y !== b.y) { if (Math.abs(p.x - b.x) > 80 || Math.abs(p.y - b.y) > 80) { moveLog.push({ at: new Date().toISOString().slice(11, 19), src: 'attach-to-Claude-window', from: [b.x, b.y], to: [p.x, p.y] }); if (moveLog.length > 25) moveLog.shift(); } petWin.setBounds({ x: p.x, y: p.y, width: b.width, height: b.height }); placeChat(); }
}
// Windows can quietly drop a window out of the topmost band (another app took topmost, a fullscreen app / the taskbar / a lock screen
// came and went, a hide + showInactive cycle): the crab then sits BEHIND every window although it is "on top" in the settings.
// Electron skips the call when its cached level already says "on top", so switch it off and on again to force a fresh z-order.
let lastRaise = 0;
function raiseWin(w, level) { try { if (w && !w.isDestroyed() && w.isVisible()) { w.setAlwaysOnTop(false); w.setAlwaysOnTop(true, level || 'screen-saver'); w.moveTop(); } } catch (_) {} }
function raisePet(force) {
  const now = Date.now(); if (!force && now - lastRaise < 1200) return; lastRaise = now;
  if (config.get('alwaysOnTop')) raiseWin(petWin);
  raiseWin(guestWin); raiseWin(memeWin); if (ball && !ball.sim.held) raiseWin(ball.win);
}
function syncVisibility() {      // single place deciding whether the pet is on screen
  if (!petWin) return;
  let want = (permCount > 0 || outing) && !hidden ? true : anchor.visible({ present: desk.present, min: desk.min, floating: !desktopWanted() || desk.floating, userHidden: hidden });
  if (fsHidden && permCount === 0) want = false;                                        // a full-screen app is in front
  if (want) { repositionToApp(); if (!petWin.isVisible()) { petWin.showInactive(); raisePet(true); } }
  else { if (petWin.isVisible()) petWin.hide(); if (chatWin && chatWin.isVisible() && desktopWanted() && !desk.floating) chatWin.hide(); }
}
function setHidden(v) { hidden = v; syncVisibility(); buildTray(); }

const AT_CLAUDE = /^(claude|windowsterminal|openconsole|conhost|cmd|powershell|pwsh)$/i;     // where a permission question can be answered
function onWatchEvent(e) {
  if (e.k === 'song') { if (config.get('egg') && Math.random() < 0.5) nanoShow(); }      // half the time
  else if (e.k === 'app') {
    desk.present = !!e.present; desk.min = !!e.min;
    if (e.present) { desk.seen = true; desk.floating = false; desk.rect = { l: e.l, t: e.t, r: e.r, b: e.b }; }
    syncVisibility();
  } else if (e.k === 'wins') {
    winList = Array.isArray(e.list) ? e.list : []; followGlue();
  } else if (e.k === 'fg') {
    fgProc = e.process || ''; try { fgDip = toDipRect(e); } catch (_) {}
    brain.setAtClaude(AT_CLAUDE.test(fgProc));
    if (fgProc !== lastGlanceProc) { lastGlanceProc = fgProc; onFocusChange(e); const c = comm && config.get('commentary') && comm.foreground(fgProc, Date.now()); if (c && canSpeak()) bubble(c.text, 7500, 'info'); }
    let fs2 = false;
    if (config.get('hideFullscreen')) { try { const d = screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: (e.l + e.r) / 2, y: (e.t + e.b) / 2 })); const sf = d.scaleFactor || 1; fs2 = anchor.isFullscreen({ l: e.l, t: e.t, r: e.r, b: e.b }, { width: d.bounds.width * sf, height: d.bounds.height * sf }, e.process); } catch (_) {} }
    if (fs2 !== fsHidden) { fsHidden = fs2; syncVisibility(); }
  }
  else if (e.k === 'busy') {
    // "Claude is writing" in the regular chat: must persist for ~1.4 s (no flicker), and we remember which button triggered it
    clearTimeout(busyTimer); desk.busyName = e.name || '';
    if (!e.v) { desk.busy = false; brain.setChatBusy(false); }
    else busyTimer = setTimeout(() => { desk.busy = true; if (config.get('chatDetect')) { brain.setChatBusy(true); try { fs.appendFileSync(path.join(HOME, 'uia.log'), new Date().toISOString() + ' busy by button: ' + JSON.stringify(desk.busyName) + '\n'); } catch (_) {} } }, 1400);
  }
}
function startWatchers() {
  const fallback = () => setTimeout(() => { if (desktopWanted() && !desk.seen) { desk.floating = true; syncVisibility(); } }, config.get('desktopFallbackSec') * 1000);
  if (process.platform !== 'win32') { if (desktopWanted()) fallback(); return; }
  const full = config.get('desktopMode') || config.get('trackWindows');            // started for the egg alone: nothing else may change
  winwatch.on('event', (e) => { if (full || e.k === 'song') onWatchEvent(e); }); winwatch.on('log', (m) => console.error('[watch]', m)); startWinWatch();
  startUia();
  fallback();
}
function startWinWatch() {
  winwatch.stop(); winwatch.env = { PET_EGG: config.get('egg') ? '1' : '0' };
  if (config.get('desktopMode') || config.get('trackWindows') || config.get('egg')) winwatch.start();
}
function startUia() {
  if (process.platform !== 'win32' || !(config.get('desktopMode') && config.get('chatDetect'))) return;
  if (uia) { uia.stop(); uia = null; }
  uia = new UiaWatch(config.get('chatStopRegex')); uia.on('event', onWatchEvent); uia.on('log', (m) => console.error('[uia]', m)); uia.start();
}
function onFocusChange(f) {
  if (!config.get('trackWindows') || !petWin || !petWin.isVisible()) return;
  if (/^(electron|claude-pet)$/i.test(f.process || '')) return;
  const b = petWin.getBounds(); const fr = toDipRect(f);
  const wx = (fr.l + fr.r) / 2; const wy = (fr.t + fr.b) / 2;
  const px = b.x + b.width / 2; const py = b.y + b.height - 28 * config.get('scale');
  sendPet('glance', { vx: Math.max(-1, Math.min(1, (wx - px) / 400)), vy: Math.max(-1, Math.min(1, (wy - py) / 300)), ms: 1500 });
}
function persistPos() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (!petWin) return; const b = petWin.getBounds(); config.data.x = b.x; config.data.y = b.y; config.save(); }, 400);
}

// ---------------------------------------------------------------- look (cosmetics)
function setSkin(patch) {
  config.data.skin = Object.assign({ color: 'coral', hat: 'none', glasses: 'none', extra: 'none' }, config.get('skin'), patch); config.save();
  sendPet('skin', config.data.skin); buildTray();
}
function lookMenu() {
  const sk = Object.assign({ color: 'coral', hat: 'none', glasses: 'none', extra: 'none' }, config.get('skin'));
  const nm = (it, id) => (it.name && (it.name[lang] || it.name.en)) || id;
  const group = (label, key, items, withNone) => ({
    label, submenu: [
      ...(withNone ? [{ label: tr('optNone'), type: 'radio', checked: !items[sk[key]], click: () => setSkin({ [key]: 'none' }) }] : []),
      ...Object.entries(items).map(([id, it]) => ({ label: nm(it, id), type: 'radio', checked: sk[key] === id, click: () => setSkin({ [key]: id }) })),
    ],
  });
  return [group(tr('menuColor'), 'color', cosmetics.colors, false), group(tr('menuHat'), 'hat', cosmetics.hats, true), group(tr('menuGlasses'), 'glasses', cosmetics.glasses, true), group(tr('menuExtra'), 'extra', cosmetics.extras, true)];
}

// ---------------------------------------------------------------- roaming + fidgets
function sendLoco(anim, dir, force) {               // force: show it even while Claude is busy
  const key = (anim || '') + ':' + (dir || 1) + ':' + !!force;
  if (key !== lastLoco) { lastLoco = key; sendPet('loco', { anim: anim || null, dir: dir || 1, force: !!force }); }
}
const NO_PERCH = /^(explorer|electron|searchhost|shellexperiencehost|startmenuexperiencehost|textinputhost|lockapp|dwm|taskmgr|applicationframehost)$/i;
function canSpeak() { return !!petWin && petWin.isVisible() && !(chatWin && chatWin.isVisible()) && permCount === 0 && !memeBusy && !gameOpen() && !ball && !nanoTimer; }
// Where does the pet stand? The floor of the monitor under it (or one big area when walking between monitors), or the top of the active window.
// Window list watcher: only runs while "sit on windows" is on.
function ensureWinList() {
  const want = (process.platform === 'win32') && !!config.get('sitOnWindows') && !config.get('pinned');
  if (want && !winListWatch) { winListWatch = new WinListWatch(process.pid); winListWatch.on('event', onWatchEvent); winListWatch.on('log', (m) => console.error('[winlist]', m)); winListWatch.start(); }
  else if (!want && winListWatch) { winListWatch.stop(); winListWatch = null; winList = []; glueState = null; }
}
function stopPerch() { glueState = null; }
function followGlue() {
  if (!glueState || !petWin) return;
  const w = winList.find((x) => String(x.h) === glueState.hwnd);
  if (!w) { glueState = null; return; }                                                   // the window closed / was minimised: the pet stays where it is
  let rect; try { rect = toDipRect(w); } catch (_) { return; }
  if (rect.t < screen.getDisplayMatching(petWin.getBounds()).workArea.y + 10 * config.get('scale')) { glueState = null; return; }   // maximised under the pet: let go, or it leaves the screen
  const p = glue.follow(glueState, rect); const b = petWin.getBounds(); if (p.x !== b.x || p.y !== b.y) movePet(p.x, p.y, 'glue');
}
// Asked on every frame of a fall (never while the pet is held): is there a window top on this stretch?
function catchWindow(pet, toY) {
  if (!config.get('sitOnWindows') || !winList.length) return null;
  const sc = config.get('scale'); const minTop = screen.getDisplayMatching(petWin.getBounds()).workArea.y + 20 * sc;
  let wins; try { wins = winList.map((w) => Object.assign({}, w, toDipRect(w), { skip: NO_PERCH.test(w.p || '') })); } catch (_) { return null; }
  return glue.catchFall(pet, toY, wins, sc, minTop);
}
// Called the moment the user lets go of the pet. Decided right now from the window list we already have: no waiting, no hanging in the air.
function startPerch() {
  glueState = null;
  if (!config.get('sitOnWindows') || config.get('pinned') || !petWin || !winList.length) return;
  const b = petWin.getBounds(); const sc = config.get('scale');
  const feetY = Math.round(b.y + b.height - 2 * sc); const feetX = Math.round(b.x + b.width / 2);
  for (const dy of [10, 70]) {
    let ph; try { ph = screen.dipToScreenPoint({ x: feetX, y: feetY + dy }); } catch (_) { ph = { x: feetX, y: feetY + dy }; }
    const w = winList.find((x) => ph.x >= x.l && ph.x < x.r && ph.y >= x.t && ph.y < x.b && !NO_PERCH.test(x.p || ''));      // z-ordered: first = top-most
    if (!w) continue;
    let rect; try { rect = toDipRect(w); } catch (_) { continue; }
    const g = glue.attach(b, rect, sc); if (!g) return;                                    // not at its top edge: do nothing at all
    glueState = Object.assign(g, { hwnd: String(w.h) }); if (g.y !== b.y) movePet(b.x, g.y, 'glue-snap'); return;
  }
}
function surfaceCtx(b) {
  const sc = config.get('scale'); const cur = screen.getDisplayMatching(b).workArea; let area = cur; let floorArea = cur;
  const ds = screen.getAllDisplays();
  if (config.get('multiMonitor') && ds.length > 1) {
    const wa = ds.map((d) => d.workArea); const minX = Math.min(...wa.map((a) => a.x)); const maxR = Math.max(...wa.map((a) => a.x + a.width));
    area = { x: minX, y: cur.y, width: maxR - minX, height: cur.height };
    const cx = b.x + b.width / 2; floorArea = wa.find((a) => cx >= a.x && cx < a.x + a.width) || cur;
  }
  let surfaceY = floorArea.y + floorArea.height - b.height + 2 * sc; let range = null;
  return { area, surfaceY, range };
}
const surfaceY0 = (winTop, b, sc) => winTop - b.height + 2 * sc;

function startRoam() {
  const durations = {}; for (const [k, a] of Object.entries(assets.anims)) durations[k] = a.duration;
  roamer = new Roamer({ durations, now: Date.now() });
  setInterval(() => {
    if (!petWin || !petWin.isVisible() || !roamer) return;
    const b = petWin.getBounds(); const sf = surfaceCtx(b); const area = sf.area;
    const held = petHold && Date.now() - petHoldAt < 6000;                        // cursor on the crab / button pressed: stand still
    const idle = brain.current === 'idle' && !(chatWin && chatWin.isVisible()) && !gameOpen() && permCount === 0 && !held;
    const r = roamer.step(Date.now(), { pos: { x: b.x, y: b.y }, size: { width: b.width, height: b.height }, area, surfaceY: sf.surfaceY, range: sf.range, scale: config.get('scale'), canWalk: !!config.get('roam') && !outing && !nanoTimer && !memeBusy && !config.get('pinned') && !glueState, idle, dragging: !!drag, perched: !!glueState, catch: (x, from, to) => catchWindow({ x, y: from, width: b.width, height: b.height }, to) });
    const nx = Math.round(r.x); const ny = Math.round(r.y);
    if (nx !== b.x || ny !== b.y) movePet(nx, ny, 'roam');                // movePet sends the wanted size itself
    if (r.perch) glueState = r.perch;                                     // landed on a window: from now on it moves with it
    if (!roamer.locked) sendLoco(r.anim, r.dir);
  }, 33);
}

// ---------------------------------------------------------------- memes from the pocket
function memeAllowed() {
  return !!petWin && petWin.isVisible() && brain.current === 'idle' && !memeBusy && !outing && !nanoTimer && !(chatWin && chatWin.isVisible()) && !gameOpen() && permCount === 0 && !drag;
}
function scheduleMeme(delayMs) {
  clearTimeout(memeTimer);
  const d = delayMs != null ? delayMs : Number(process.env.CLAUDE_PET_MEME_MS) || rand(config.get('memeMinMin'), Math.max(config.get('memeMinMin'), config.get('memeMaxMin'))) * 60000;
  memeTimer = setTimeout(async () => {
    if (!config.get('memes') && !config.get('phrases')) return scheduleMeme(60000);
    if (!memeAllowed()) return scheduleMeme(45000);
    await memeScene(false); scheduleMeme();
  }, d);
}
function placeMeme(w, h) {
  const pb = petWin.getBounds(); const wa = screen.getDisplayMatching(pb).workArea; const sc = config.get('scale');
  let x = Math.round(pb.x + pb.width / 2 - w / 2); let y = Math.round(pb.y + HEADROOM + 4 * sc - h - 6);
  x = Math.min(Math.max(x, wa.x + 4), wa.x + wa.width - w - 4); y = Math.max(y, wa.y + 4);
  memeWin.setBounds({ x, y, width: w, height: h });
}
async function memeScene(manual, force) {
  if (memeBusy || !petWin || outing) return false;
  memeBusy = true; memeAbort = false; memeDismissed = false; roamer.lock();
  const abort = setInterval(() => { if (brain.current !== 'idle' || (chatWin && chatWin.isVisible()) || permCount > 0 || outing) memeAbort = true; }, 200);
  let shown = false;
  try {
    const wantPhrase = force === 'phrase' || (force !== 'meme' && config.get('phrases') && (!config.get('memes') || Math.random() < 0.35));
    let pick = force === 'summary' ? { text: summaryText(), name: '' } : (wantPhrase ? pickPhrase() : null);
    if (!pick && force !== 'phrase' && force !== 'summary' && (config.get('memes') || manual)) pick = await memes.pick({ online: true });
    if (!pick && config.get('phrases')) pick = pickPhrase();                                     // offline and no cached memes: a joke instead
    if (!pick) { if (manual) bubble(tr('noMemes'), 3500); return false; }
    sendLoco('pocketOut'); await sleep(animDur('pocketOut') || 1500); if (memeAbort) return false;
    if (!memeWin) createMemeWindow();
    const ready = new Promise((res) => { memeReadyResolve = res; setTimeout(() => res(null), 6000); });
    const send = () => memeWin.webContents.send('meme:show', { dataUrl: pick.dataUrl, name: pick.name, text: pick.text });
    if (memeWin.webContents.isLoading()) memeWin.webContents.once('did-finish-load', send); else send();
    const size = await ready; if (!size || memeAbort) return false;
    placeMeme(size.w, size.h); memeWin.showInactive(); shown = true;
    sendLoco('holdMeme'); playSound('pop'); if (ach) { ach.bump('memes'); checkAch(); }
    const until = Date.now() + (force === 'summary' ? 14000 : 9000);
    while (Date.now() < until && !memeDismissed && !memeAbort) await sleep(150);
    memeWin.webContents.send('meme:out'); await sleep(260); memeWin.hide(); shown = false;
    sendLoco('pocketIn'); await sleep(animDur('pocketIn') || 1200);
    return true;
  } catch (e) { console.error('[meme]', e.message); return false; }
  finally {
    clearInterval(abort); if (shown && memeWin) memeWin.hide();
    memeBusy = false; roamer.unlock(Date.now()); sendLoco(null);
  }
}

// ---------------------------------------------------------------- timers (pomodoro / reminders)
function startTimer(kind, minutes, label, then) {
  timer = { kind, endsAt: Date.now() + minutes * 60000, label, then }; buildTray();
}
function cancelTimer() { timer = null; buildTray(); }
function tickTimer() {
  if (!timer || Date.now() < timer.endsAt) return;
  const t = timer; timer = null;
  playSound('bell'); brain.emote('alert', 3000); if (t.kind === 'work') bump('pomos');
  bubble(t.kind === 'work' ? tr('timerWorkDone') : t.kind === 'break' ? tr('timerBreakDone') : tr('timerRemindDone'), 8000, 'alert');
  if (Notification.isSupported() && config.get('toast')) new Notification({ title: 'Crab Pet', body: t.kind === 'work' ? tr('timerWorkDone') : t.kind === 'break' ? tr('timerBreakDone') : tr('timerRemindDone'), silent: true }).show();
  if (t.then) startTimer(t.then.kind, t.then.minutes, t.then.label, null); else buildTray();
}
function timerMenu() {
  const items = [];
  if (timer) items.push({ label: tr('timerLeft').replace('{x}', fmt((timer.endsAt - Date.now()) / 1000)), enabled: false }, { label: tr('timerCancel'), click: cancelTimer }, { type: 'separator' });
  items.push({ label: tr('timerPomodoro'), click: () => startTimer('work', 25, 'work', { kind: 'break', minutes: 5, label: 'break' }) });
  items.push({ label: tr('timerFocus'), click: () => startTimer('work', 50, 'work', { kind: 'break', minutes: 10, label: 'break' }) });
  for (const m of [5, 15, 30, 60]) items.push({ label: tr('timerIn').replace('{x}', m), click: () => startTimer('remind', m, 'remind', null) });
  return items;
}

// ---------------------------------------------------------------- menu / tray
function menuTemplate() {
  const win = process.platform === 'win32';
  return [
    { label: tr('menuChat'), click: () => openChat(true) },
    { label: tr('menuTarget'), submenu: [['code', 'targetCode'], ['chat', 'targetChat']].map(([v, k]) => ({ label: tr(k), type: 'radio', checked: toRegularChat() === (v === 'chat'), click: () => { config.set('chatTarget', v); pushHistory(); buildTray(); } })) },
    { label: tr('menuPin'), type: 'checkbox', checked: !!config.get('pinned'), click: (i) => { config.set('pinned', i.checked); ensureWinList(); if (i.checked) { stopPerch(); persistPos(); } else syncVisibility(); } },
    { label: tr('menuCopyLast'), click: () => copyLast() },
    { label: tr('menuNotes'), click: () => openNotes() },
    { label: tr('menuSummary'), click: () => memeScene(true, 'summary') },
    { label: tr('menuAch'), click: () => openAch() },
    { label: tr('menuGames'), submenu: [
      { label: tr('gChess'), click: () => openGame('chess') }, { label: tr('gTTT'), click: () => openGame('ttt') },
      { label: tr('gShips'), click: () => openGame('ships') }, { label: tr('gSnake'), click: () => openGame('snake') },
      { type: 'separator' },
      { label: tr(ball ? 'gBallStop' : 'gBall'), click: () => (ball ? stopBall() : startBall()) },
    ] },
    { label: tr('menuLook'), submenu: lookMenu() },
    { label: tr('menuBehavior'), submenu: [
      { label: tr('menuRoam'), type: 'checkbox', checked: !!config.get('roam'), click: (i) => { config.set('roam', i.checked); if (!i.checked) { roamer && roamer.reset(Date.now()); syncVisibility(); } } },
      { label: tr('menuNeverSleep'), type: 'checkbox', checked: !!config.get('neverSleep'), click: (i) => { config.set('neverSleep', i.checked); brain.setNeverSleep(i.checked); if (i.checked) brain.wake(); } },
      { label: tr('menuMemes'), type: 'checkbox', checked: !!config.get('memes'), click: (i) => config.set('memes', i.checked) },
      { label: tr('menuMemeNow'), click: () => memeScene(true, 'meme') },
      { label: tr('menuPhrases'), type: 'checkbox', checked: !!config.get('phrases'), click: (i) => config.set('phrases', i.checked) },
      { label: tr('menuPhraseNow'), click: () => memeScene(true, 'phrase') },
      { label: tr('menuCopyBtn'), type: 'checkbox', checked: !!config.get('copyButton'), click: (i) => { config.set('copyButton', i.checked); if (!i.checked) sendPet('copybtn', { hide: true }); } },
      { label: tr('menuCare'), type: 'checkbox', checked: !!config.get('care'), click: (i) => { config.set('care', i.checked); scheduleCare(); } },
      { label: tr('menuFriends'), type: 'checkbox', checked: !!config.get('friends'), click: (i) => { config.set('friends', i.checked); scheduleGuest(); } },
      { label: tr('menuFriendNow'), click: () => guestVisit(true) },
      { label: tr('menuCall'), click: () => callPet() },
      { label: tr('menuComment'), type: 'checkbox', checked: !!config.get('commentary'), click: (i) => config.set('commentary', i.checked) },
      { label: tr('menuMulti'), type: 'checkbox', checked: !!config.get('multiMonitor'), click: (i) => config.set('multiMonitor', i.checked) },
      ...(process.platform === 'win32' ? [{ label: tr('menuPerch'), type: 'checkbox', checked: !!config.get('sitOnWindows'), click: (i) => { config.set('sitOnWindows', i.checked); ensureWinList(); } }] : []),
      ...(process.platform === 'win32' ? [{ label: tr('menuHideFs'), type: 'checkbox', checked: !!config.get('hideFullscreen'), click: (i) => { config.set('hideFullscreen', i.checked); if (!i.checked && fsHidden) { fsHidden = false; syncVisibility(); } } }] : []),
      { label: tr('menuMemeFolder'), click: () => { try { fs.mkdirSync(path.join(HOME, 'my-memes'), { recursive: true }); } catch (_) {} shell.openPath(path.join(HOME, 'my-memes')); } },
      { type: 'separator' },
      { label: tr('menuSound'), submenu: ['off', 'important', 'all'].map((m) => ({ label: tr({ off: 'soundOff', important: 'soundImportant', all: 'soundAll' }[m]), type: 'radio', checked: config.get('sound') === m, click: () => { config.set('sound', m); if (m !== 'off') sendPet('sound', 'chime'); } })) },
      { label: tr('menuToast'), type: 'checkbox', checked: !!config.get('toast'), click: (i) => config.set('toast', i.checked) },
      ...(process.platform === 'win32' ? [{ label: tr('menuEgg'), type: 'checkbox', checked: !!config.get('egg'), click: (i) => { config.set('egg', i.checked); startWinWatch(); } }] : []),
      { label: tr('menuNag'), type: 'checkbox', checked: !!config.get('nagPermission'), click: (i) => config.set('nagPermission', i.checked) },
      { label: tr('menuPermission'), type: 'checkbox', checked: !!config.get('permissionFromPet'), click: (i) => togglePermission(i) },
      { type: 'separator' },
      { label: tr('menuCursor'), type: 'checkbox', checked: !!config.get('trackCursor'), click: (i) => config.set('trackCursor', i.checked) },
      { label: tr('menuWindows'), type: 'checkbox', checked: !!config.get('trackWindows'), click: (i) => config.set('trackWindows', i.checked) },
      ...(win ? [
        { label: tr('menuDesktop'), type: 'checkbox', checked: !!config.get('desktopMode'), click: (i) => { config.set('desktopMode', i.checked); if (!i.checked) desk.floating = true; syncVisibility(); } },
        { label: tr('menuChatDetect'), type: 'checkbox', checked: !!config.get('chatDetect'), click: (i) => { config.set('chatDetect', i.checked); if (!i.checked) brain.setChatBusy(false); else startUia(); } },
      ] : []),
    ] },
    { label: tr('menuTimer'), submenu: timerMenu() },
    { type: 'separator' },
    { label: hidden ? tr('menuShow') : tr('menuHide'), click: () => setHidden(!hidden) },
    { label: tr('menuSleep'), click: () => brain.sleep() },
    { label: tr('menuTop'), type: 'checkbox', checked: !!config.get('alwaysOnTop'), click: (i) => { config.set('alwaysOnTop', i.checked); petWin.setAlwaysOnTop(i.checked, 'screen-saver'); } },
    { label: tr('menuSize'), submenu: [3, 4, 5, 6].map((s) => ({ label: `x${s}`, type: 'radio', checked: config.get('scale') === s, click: () => setScale(s) })) },
    { label: tr('menuLang'), submenu: [['auto', tr('langAuto')], ['en', tr('langEn')], ['ru', tr('langRu')], ...Object.entries(LOCALES).map(([code, l]) => [code, l.name])].map(([v, label]) => ({ label, type: 'radio', checked: config.get('lang') === v, click: () => { if (config.get('lang') !== v) { config.set('lang', v); app.relaunch(); app.exit(0); } } })) },
    { label: tr('menuClearHistory'), click: () => { history = []; saveHistory(); pushHistory(); } },
    { type: 'separator' },
    { label: tr('menuQuit'), click: () => app.quit() },
  ];
}
async function togglePermission(item) {
  if (!item.checked) { config.set('permissionFromPet', false); return; }
  const r = await dialog.showMessageBox({ type: 'warning', buttons: [tr('confirmYes'), tr('confirmNo')], defaultId: 1, cancelId: 1, title: 'Crab Pet', message: tr('confirmPermTitle'), detail: tr('confirmPermBody') });
  config.set('permissionFromPet', r.response === 0);
}
function setScale(s) {
  stopBall();                                      // the ball and the floor line are sized for the old scale
  config.set('scale', s);
  const { width, height } = petSize(); const b = petWin.getBounds();
  try { petWin.setMinimumSize(1, 1); petWin.setMaximumSize(10000, 10000); } catch (_) {}
  petWin.setBounds({ x: Math.round(b.x + (b.width - width) / 2), y: b.y + b.height - height, width, height }); lockSize(width, height);
  sendPet('config', { scale: s }); placeChat();
}
function buildTray() {
  try {
    if (!tray) {
      const icon = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png'));
      tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16 }));
      tray.setToolTip('Crab Pet'); tray.on('click', () => toggleChat());
    }
    tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
  } catch (e) { console.error('tray unavailable:', e.message); }
}

// ---------------------------------------------------------------- IPC
function wireIpc() {
  ipcMain.handle('assets', () => ({
    sprite: assets.sprite, anims: assets.anims, cosmetics: assets.cosmetics, config: config.data, strings, headroom: HEADROOM, state: brain.current, lang,
    games: config.get('games') || {},
  }));
  ipcMain.on('ptr:clickthrough', (e, v) => { if (petWin && e.sender === petWin.webContents) petWin.setIgnoreMouseEvents(v, { forward: true }); });
  ipcMain.on('pet:hold', (e, v) => { if (petWin && e.sender === petWin.webContents) { petHold = !!v; petHoldAt = Date.now(); } });
  ipcMain.on('drag:start', () => { if (petWin) { endNano(); endOuting(false); drag = Object.assign(petWin.getBounds(), { t: Date.now() }); stopPerch(); } });
  ipcMain.on('drag:move', (_e, dx, dy) => {              // dx/dy = mouse movement since the press (as measured in the page)
    if (!petWin || !drag || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (Date.now() - (drag.t || 0) > 3000 && drag.last && Date.now() - drag.last > 3000) { drag = null; return; }
    drag.last = Date.now(); const nx = drag.x + dx; const ny = drag.y + dy;
    if (Math.abs(dx) > 6000 || Math.abs(dy) > 6000) return;                                    // garbage coordinates
    const cx = nx + drag.width / 2; const cy = ny + drag.height - 60;                          // the crab's body must stay on some screen
    if (!screen.getAllDisplays().some((d) => cx >= d.bounds.x - 100 && cx <= d.bounds.x + d.bounds.width + 100 && cy >= d.bounds.y - 100 && cy <= d.bounds.y + d.bounds.height + 100)) return;
    movePet(nx, ny, 'drag'); placeChat();
  });
  ipcMain.on('drag:end', () => {
    drag = null; dragC = null; dropGuardUntil = Date.now() + 1500;                       // nothing may re-anchor the pet right after the user dropped it
    if (petWin && roamer) { const b = petWin.getBounds(); roamer.note('dragend', b.x); }
    startPerch();                                                                        // dropped on a window? sit on it
    if (attached()) {
      const b = petWin.getBounds(); const o = anchor.offsetFrom(toDipRect(desk.rect), { width: b.width, height: b.height }, { x: b.x, y: b.y });
      config.data.desktopOffsetX = o.dx; config.data.desktopOffsetY = o.dy; config.save();
    } else if (!config.get('roam') || config.get('pinned')) persistPos();
  });
  ipcMain.handle('ach:list', () => ach.list());
  ipcMain.on('ach:close', () => { if (achWin) achWin.hide(); });
  ipcMain.handle('notes:list', () => notes.filter((n) => !n.deleted));
  ipcMain.handle('notes:add', (_e, text, minutes) => addNote(text, minutes));
  ipcMain.handle('notes:done', (_e, id) => { const n = notes.find((x) => x.id === id); if (n) { n.done = !n.done; saveNotes(); } return notes.filter((x) => !x.deleted); });
  ipcMain.handle('notes:del', (_e, id) => { const n = notes.find((x) => x.id === id); if (n) { n.deleted = true; saveNotes(); } return notes.filter((x) => !x.deleted); });
  ipcMain.on('notes:close', () => { if (notesWin) notesWin.hide(); });
  ipcMain.on('copy:last', (e) => { if (petWin && e.sender === petWin.webContents) copyLast(); });
  const fromBall = (e) => ball && !ball.win.isDestroyed() && e.sender === ball.win.webContents;
  ipcMain.on('ball:grab', (e) => { if (fromBall(e)) { ball.sim.grab(); ball.heldAt = Date.now(); } });
  ipcMain.on('ball:release', (e) => { if (fromBall(e)) ball.sim.release(Date.now()); });
  ipcMain.on('ball:stop', (e) => { if (fromBall(e)) stopBall(); });
  ipcMain.on('pet:click', () => { brain.wake(); toggleChat(); });
  ipcMain.on('pet:menu', () => {
    drag = null; dragC = null; petHold = false; stopPerch();                                     // a menu opening ends any drag in progress
    Menu.buildFromTemplate(menuTemplate()).popup({ window: petWin, callback: () => { drag = null; dragC = null; petHold = false; dropGuardUntil = Date.now() + 1500; sendPet('input-reset', true); } });
  });

  const gameBubble = { start: 'petStart', userWins: 'petLoses', petWins: 'petWins', draw: 'petDraw' };
  ipcMain.on('game:event', (_e, name) => {
    if (name === 'think') brain.emote('thinking', 1500);
    else if (name === 'petCapture') brain.emote('happy', 900);
    else if (name === 'userCapture') brain.emote('alert', 900);
    else if (name === 'score') brain.emote('happy', 600);
    else if (name === 'gameOver') brain.emote('error', 1800);
    else if (name === 'userWins') { brain.emote('error', 3500); playSound('lose'); }
    else if (name === 'petWins') { brain.emote('happy', 4500); playSound('win'); }
    else if (name === 'draw') brain.emote('idle', 1500);
    if (gameBubble[name]) sendPet('bubble', { text: tr(gameBubble[name]), ms: 3500, kind: 'info' });
  });
  ipcMain.on('game:result', (_e, m) => {
    if (!m || !m.game || !GAMES[m.game] || !m.stats || typeof m.stats !== 'object') return;
    const clean = {}; for (const k of ['w', 'l', 'd', 'best']) if (Number.isFinite(m.stats[k])) clean[k] = m.stats[k] | 0;
    config.data.games = Object.assign({}, config.get('games'), { [m.game]: clean }); config.save();
    if (ach && m.meta && typeof m.meta === 'object') { ach.game({ game: m.game, result: m.meta.result, level: m.meta.level | 0, score: m.meta.score | 0 }); checkAch(); }
  });
  ipcMain.on('game:close', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.hide(); });

  ipcMain.on('chat:close', () => { if (chatWin) chatWin.hide(); sendPet('input', { progress: 0.5, active: false }); });
  ipcMain.on('chat:ready', () => pushHistory());
  ipcMain.on('chat:input', (_e, info) => { brain.wake(); sendPet('input', info); });
  ipcMain.handle('chat:send', async (_e, text) => {
    pushMsg({ kind: 'me', text: String(text) });
    if (toRegularChat()) return openRegularChat(String(text));
    if (!(await server.claudeAvailable())) return { ok: false, error: 'companion' };                // no Claude Code here: plain companion mode
    const r = await server.sendUserMessage(text);
    if (r.ok) { bump('msgs'); pendingCount++; brain.emote('reading', 1200); }
    return r;
  });

  ipcMain.on('perm:decide', (e, id, action) => { if (petWin && e.sender === petWin.webContents) server.resolvePermission(Number(id), String(action)); });
  ipcMain.on('meme:ready', (_e, size) => { if (memeReadyResolve && size && size.w > 0) { memeReadyResolve({ w: Math.min(420, size.w | 0), h: Math.min(420, size.h | 0) }); memeReadyResolve = null; } });
  ipcMain.on('meme:dismiss', () => { memeDismissed = true; });
}

let copyShownFor = '';
function showCopyBtn(text) {
  if (!config.get('copyButton') || !text || text === copyShownFor) return;      // the same answer must not bring it back
  copyShownFor = text; sendPet('copybtn', { ms: 12000 });
}
function copyLast() {
  if (!lastAnswer) return bubble(tr('noAnswer'), 2500, 'info');
  clipboard.writeText(lastAnswer); bubble(tr('copied'), 1800, 'info'); playSound('pop');
}
// ---- jokes / tips (offline) and break reminders
let phraseData = null;
function phrases() {
  if (!phraseData) {
    try { phraseData = readJson(path.join(__dirname, 'data', 'phrases.json')); } catch (_) { phraseData = { ru: [], en: [], care: { ru: [], en: [] } }; }
    for (const [code, l] of Object.entries(LOCALES)) { phraseData[code] = l.phrases; (phraseData.care = phraseData.care || {})[code] = l.care; }
  }
  return phraseData;
}
function pickPhrase() {
  const list = phrases()[lang] || phrases().en || []; if (!list.length) return null;
  let t; for (let i = 0; i < 8; i++) { t = list[Math.floor(Math.random() * list.length)]; if (!lastPhrases.includes(t)) break; }
  lastPhrases.push(t); if (lastPhrases.length > 10) lastPhrases.shift(); return { text: t, name: '' };
}
const careText = () => { const l = (phrases().care || {})[lang] || []; return l[Math.floor(Math.random() * l.length)] || ''; };
function scheduleCare() { nextCare = config.get('care') ? Date.now() + Math.max(5, config.get('careEveryMin')) * 60000 * (0.85 + Math.random() * 0.3) : 0; }
function tickCare() {
  if (!nextCare || Date.now() < nextCare) return;
  scheduleCare();
  if (!petWin || !petWin.isVisible() || memeBusy || permCount > 0 || outing) return;
  bubble(careText(), 9000, 'info'); playSound('bell');
}

function onReply(r) {
  pendingCount = Math.max(0, pendingCount - 1);
  const msg = r.error ? { kind: 'ai err', text: tr(r.error) === r.error ? String(r.error) : tr(r.error) } : { kind: 'ai', text: r.text || '…' };
  pushMsg(msg); if (!r.error && r.text) { lastAnswer = r.text; showCopyBtn(r.text); }
  if (!chatWin || !chatWin.isVisible()) openChat(false);
  if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send('chat:reply', r.error ? { error: msg.text } : { text: r.text });
}

function startTimers() {
  setInterval(() => brain.tick(), 250);
  setInterval(() => { const c = comm && config.get('commentary') && comm.tick(Date.now(), new Date().getHours()); if (c && canSpeak()) bubble(c.text, 7500, 'info'); }, 60000);
  setInterval(tickNotes, 15000); setInterval(tickSummary, 60000); scheduleGuest(); setTimeout(onboarding, 4000);
  setInterval(enforceSize, 1000); setInterval(() => raisePet(false), 2500);                  // keep the pet above other windows
  screen.on('display-metrics-changed', () => raisePet(true)); screen.on('display-added', () => raisePet(true));
  try { const { powerMonitor } = require('electron'); for (const ev of ['unlock-screen', 'resume']) powerMonitor.on(ev, () => setTimeout(() => raisePet(true), 800)); } catch (_) {}
  setInterval(() => { if (!attached()) wasAttached = false; }, 200);             // notice every pause of the attachment, even without events
  setInterval(tickTimer, 1000); setInterval(tickCare, 20000); scheduleCare();
  // cursor -> pet: eye direction, and (authoritatively) whether the cursor is over the pet window and where.
  let lastSent = '';
  setInterval(() => {
    if (!petWin || hidden) return;
    const c = screen.getCursorScreenPoint(); const b = petWin.getBounds();
    const rx = Math.round(c.x - b.x); const ry = Math.round(c.y - b.y);
    const inside = rx >= 0 && ry >= 0 && rx < b.width && ry < b.height;
    const track = config.get('trackCursor');
    const cx = b.x + b.width / 2; const cy = b.y + b.height - 28 * config.get('scale');
    const vx = track ? Math.max(-1, Math.min(1, (c.x - cx) / 320)) : 0; const vy = track ? Math.max(-1, Math.min(1, (c.y - cy) / 260)) : 0;
    const key = vx.toFixed(2) + vy.toFixed(2) + (inside ? rx + ',' + ry : 'out');
    if (key !== lastSent) { lastSent = key; sendPet('cursor', { vx, vy, rx: inside ? rx : -1, ry: inside ? ry : -1 }); }
  }, 33);
  setInterval(() => {   // lifecycle: forget dead sessions, quit when the last one is gone
    brain.sweep((pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } });
    if (brain.sessions.size > 0) hadSession = true;
    const empty = brain.sessions.size === 0 && server.channels.size === 0;
    if (config.get('quitWhenNoSessions') && hadSession && empty && !(desktopWanted() && !desk.floating)) {
      if (!quitTimer) quitTimer = setTimeout(() => { if (brain.sessions.size === 0 && server.channels.size === 0) app.quit(); quitTimer = null; }, config.get('quitGraceSec') * 1000);
    } else if (quitTimer && !empty) { clearTimeout(quitTimer); quitTimer = null; }
  }, 2000);
}

function wireDebug() {
  const pick = (n) => (n === 'chat' ? chatWin : n === 'meme' ? memeWin : n === 'ball' ? ball && ball.win : games[n] || petWin);
  server.on('debugShot', async (body, done) => {
    try {
      const img = await pick(body.win).webContents.capturePage();
      const dir = path.join(HOME, 'shots'); fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, (body.name || 'shot') + '.png'); fs.writeFileSync(file, img.toPNG());
      done({ file, size: img.getSize() });
    } catch (e) { done({ error: String(e) }); }
  });
  server.on('debugEval', async (body, done) => { try { done({ result: await pick(body.win).webContents.executeJavaScript(body.code) }); } catch (e) { done({ error: String(e) }); } });
  server.on('debugEmit', (b) => {
    if (b.channel === 'chat') return openChat(false);
    if (b.channel === 'game') return openGame(b.payload || 'chess');
    if (b.channel === 'watch') return onWatchEvent(b.payload);
    if (b.channel === 'meme') return void memeScene(true);
    if (b.channel === 'throw') { const t = b.payload || {}; return void (ball && ball.sim.throw(t.x, t.y, t.vx, t.vy)); }
    if (b.channel === 'menudump') { const strip = (items) => items.map((i) => ({ label: i.label, type: i.type, checked: i.checked, submenu: i.submenu ? strip(i.submenu) : undefined })); fs.writeFileSync(path.join(HOME, 'menu.json'), JSON.stringify(strip(menuTemplate()), null, 1)); return; }
    if (b.channel === 'cfg') { Object.assign(config.data, b.payload); return; }
    if (b.channel === 'pos') return void (petWin && petWin.setBounds(Object.assign(petWin.getBounds(), b.payload)));
    sendPet(b.channel, b.payload);
  });
}

// ---------------------------------------------------------------- task summary + victory
function taskSummary({ sec, cwd, victory, ...work }) {
  const line = workLine(lang, work);
  const done = tr('longDone').replace('{x}', cwd ? ' «' + path.basename(cwd) + '»' : '').replace('{t}', fmt(sec));
  if (victory) {                                             // it worked after a string of failures: crown, confetti, fanfare
    clearTimeout(crownTimer); sendPet('skin', Object.assign({}, config.get('skin'), { hat: 'crown' }));
    crownTimer = setTimeout(() => sendPet('skin', config.get('skin')), 6000);
    stopSpoken = true; playSound('win'); return bubble([tr('victory').replace('{x}', victory), done, line].filter(Boolean).join('\n'), 9000, 'info');
  }
  if (line && config.get('showDoneBubble')) { stopSpoken = true; bubble(done + '\n' + line, 7000, 'info'); }
}

// ---------------------------------------------------------------- achievements
const ACH_FILE = path.join(HOME, 'achievements.json');
function loadAch() { let d = null; try { d = readJson(ACH_FILE); } catch (_) {} ach = new Achievements(d); }
function saveAch() { try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(ACH_FILE, JSON.stringify(ach.data)); } catch (_) {} }
function checkAch() {
  if (!ach) return;
  const today = stats.days[dayKey()] || {}; const fresh = ach.evaluate({ todayTasks: today.tasks || 0, streak: streakOf(stats.days, dayKey()) });
  if (!fresh.length) return saveAch();
  saveAch();
  const text = fresh.map((d) => d.icon + ' ' + (d.name[lang] || d.name.en)).join(', ');
  setTimeout(() => bubble(tr('achUnlocked').replace('{x}', text), 8000, 'info'), 900);                // after any comment that fired at the same moment
  playSound('win'); brain.emote('happy', 3500);
}
function openAch() {
  if (achWin && !achWin.isDestroyed()) { achWin.show(); achWin.focus(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  achWin = new BrowserWindow({ width: 420, height: 540, frame: false, resizable: false, show: false, backgroundColor: '#1c1917', alwaysOnTop: true, x: wa.x + Math.round((wa.width - 420) / 2), y: wa.y + Math.round((wa.height - 540) / 2),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  achWin.setAlwaysOnTop(true, 'floating'); achWin.loadFile(path.join(__dirname, 'renderer', 'achievements.html')); achWin.once('ready-to-show', () => achWin.show()); achWin.on('closed', () => { achWin = null; });
}

// ---------------------------------------------------------------- call the pet
function callPet() {
  if (!petWin) return;
  endOuting(false);
  if (hidden) setHidden(false);
  const { x, y } = cursorSpot();
  movePet(x, y, 'call'); brain.wake(); roamer.lock(); sendLoco('wave');
  setTimeout(() => { roamer.unlock(Date.now()); sendLoco(null); }, (animDur('wave') || 1400) + 200);
}

function cursorSpot() {                            // on the floor under the mouse
  const c = screen.getCursorScreenPoint(); const b = petWin.getBounds(); const wa = screen.getDisplayNearestPoint(c).workArea;
  return { x: Math.min(Math.max(Math.round(c.x - b.width / 2), wa.x + 2), wa.x + wa.width - b.width - 2), y: wa.y + wa.height - b.height + 2 * config.get('scale') };
}

// ---------------------------------------------------------------- outings: leave the spot (insistent call, beach ball), then come back
function startOuting(kind) {
  endOuting(true);
  const b = petWin.getBounds(); outing = { kind, home: { x: b.x, y: b.y }, glue: glueState }; glueState = null; roamer.lock();
  syncVisibility(); return outing;
}
function endOuting(goHome) {
  const o = outing; if (!o) return;
  outing = null;
  if (petWin && goHome) { glueState = o.glue; movePet(o.home.x, o.home.y, 'outing-home'); }
  roamer.unlock(Date.now()); sendLoco(null);
  if (goHome && attached()) wasAttached = true;   // back home: keep the saved offset to Claude's window instead of re-measuring it
  syncVisibility();
}
async function runPet(o, to, ms) {                 // false = the outing was cancelled on the way (e.g. you grabbed the pet)
  if (outing !== o || !petWin) return false;
  const from = petWin.getBounds(); const t0 = Date.now();
  for (;;) {
    if (outing !== o || !petWin) return false;
    const k = Math.min(1, (Date.now() - t0) / ms);
    sendLoco('walk', to.x >= from.x ? 1 : -1, true); movePet(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, 'run');
    if (k >= 1) return true;
    await sleep(33);
  }
}

// ---------------------------------------------------------------- insistent call: Claude has been waiting for a permission for a while
async function insist({ session_id, cwd }) {
  if (!config.get('nagPermission') || !petWin || (outing && outing.kind === 'nag')) return;
  const text = tr('nag').replace('{x}', cwd ? ' «' + path.basename(cwd) + '»' : '');
  playSound('alert');
  if (hidden || fsHidden || config.get('pinned') || drag) { brain.emote('alert', 4000); return bubble(text, 9000, 'alert'); }    // never unhide or move it against your wishes
  const o = startOuting('nag');
  if (!await runPet(o, cursorSpot(), 1300)) return;
  sendLoco(null); brain.emote('alert', 9000); bubble(text, 9000, 'alert'); playSound('alert');
  for (const until = Date.now() + 9000; Date.now() < until && brain.waiting(session_id); await sleep(200)) if (outing !== o) return;
  if (!brain.waiting(session_id)) brain.emote('happy', 1500);
  if (await runPet(o, o.home, 1300)) endOuting(true);
}

// ---------------------------------------------------------------- beach ball: you throw it, the crab runs and hits it back
function startBall() {
  if (ball || !petWin) return;
  if (hidden) setHidden(false);
  if (chatWin) chatWin.hide();
  const o = startOuting('ball'); const sc = config.get('scale');
  const b = petWin.getBounds(); const wa = screen.getDisplayMatching(b).workArea; const ground = wa.y + wa.height; const y = ground - b.height + 2 * sc;
  const sim = new BeachBall({ area: wa, ground, scale: sc, minX: wa.x + b.width / 2, maxX: wa.x + wa.width - b.width / 2, x: b.x + b.width / 2 });
  const size = 2 * sim.r;
  const win = new BrowserWindow({ width: size, height: size, frame: false, transparent: true, resizable: false, hasShadow: false, skipTaskbar: true, focusable: false, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  try { win.setMinimumSize(size, size); win.setMaximumSize(size, size); } catch (_) {}                    // same Windows size-drift guard as the pet window
  win.setAlwaysOnTop(true, 'screen-saver'); keepPresses(win, screen); win.loadFile(path.join(__dirname, 'renderer', 'ball.html'));
  const place = () => win.setBounds({ x: Math.round(sim.x - sim.r), y: Math.round(sim.y - sim.r), width: size, height: size });
  const g = (ball = { sim, win, outing: o, loop: 0, last: Date.now(), touched: Date.now(), heldAt: 0, hitUntil: 0 });
  win.once('ready-to-show', () => { place(); win.showInactive(); });
  win.on('closed', () => { if (ball === g) stopBall(); });
  g.loop = setInterval(() => {
    const now = Date.now(); const dt = Math.min(0.05, (now - g.last) / 1000); g.last = now;
    // you grabbed the pet, hid it, went full screen, or Claude needs you: the game is over
    if (outing !== o || hidden || fsHidden || permCount > 0 || brain.current === 'alert') return stopBall();
    if (sim.held) { const c = screen.getCursorScreenPoint(); sim.drag(c.x, c.y, now); g.touched = now; if (now - g.heldAt > 15000) sim.release(now); }   // a lost mouse-up must not glue the ball
    for (const e of sim.step(dt)) ballEvent(g, e);
    if (!sim.resting) g.touched = now; else if (now - g.touched > 90000) return stopBall();
    // compare with what we last asked for: on a scaled display Windows reports y a pixel off, which would move the window on every frame
    const nx = Math.round(sim.crabX - petSize().width / 2);
    if (nx !== g.x) { g.x = nx; movePet(nx, y, 'ball'); }
    sendLoco(now < g.hitUntil ? 'ballHit' : sim.moving ? 'walk' : 'idle', sim.dir, true);
    if (!win.isDestroyed()) place();
  }, 16);
  movePet(sim.crabX - b.width / 2, y, 'ball'); buildTray();
  bubble(tr('ballStart'), 5000, 'info');
}
function ballEvent(g, e) {
  if (e.type === 'hit') { g.hitUntil = Date.now() + 300; playSound('pop'); return bubble('🏐 ' + e.hits, 1500, 'info'); }
  if (!e.hits) return;
  const record = e.hits > (config.get('ballBest') || 0); if (record) config.set('ballBest', e.hits);
  playSound(record ? 'win' : 'lose');
  bubble(tr(record ? 'ballRecord' : 'ballDrop').replace('{x}', e.hits).replace('{best}', config.get('ballBest')), 5000, 'info');
}
function stopBall() {
  const g = ball; if (!g) return;
  ball = null; clearInterval(g.loop); if (!g.win.isDestroyed()) g.win.destroy();
  if (outing === g.outing) endOuting(true);
  buildTray();
}

// ---------------------------------------------------------------- easter egg: "NANOMACHINES SON!"
function nanoShow() {
  if (nanoTimer || !petWin || !petWin.isVisible() || outing || memeBusy || guestBusy || ball || permCount > 0 || drag || (chatWin && chatWin.isVisible())) return;
  roamer.lock(); sendPet('nano', true); playSound('win'); nanoTimer = setTimeout(endNano, NANO_MS + 100);
}
function endNano() {
  if (!nanoTimer) return;
  clearTimeout(nanoTimer); nanoTimer = 0; sendPet('nano', false); roamer.unlock(Date.now());
}

// ---------------------------------------------------------------- sticky notes (reminders)
const NOTES_FILE = path.join(HOME, 'notes.json');
function loadNotes() { try { const j = readJson(NOTES_FILE); if (Array.isArray(j)) notes = j; } catch (_) {} }
function saveNotes() { try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(NOTES_FILE, JSON.stringify(notes)); } catch (_) {} if (notesWin && !notesWin.isDestroyed()) notesWin.webContents.send('notes:changed'); }
function addNote(text, minutes) {
  text = String(text || '').trim().slice(0, 200); if (!text) return notes.filter((n) => !n.deleted);
  let due = 0; minutes = Number(minutes) || 0;
  if (minutes === -1) { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); due = d.getTime(); } else if (minutes > 0) due = Date.now() + minutes * 60000;
  if (ach) { ach.bump('notes'); checkAch(); }
  notes.push({ id: Date.now() + Math.floor(Math.random() * 1000), text, due, fired: false, done: false, deleted: false }); saveNotes();
  return notes.filter((n) => !n.deleted);
}
function tickNotes() {
  let changed = false;
  for (const n of notes) if (n.due && !n.fired && !n.done && !n.deleted && Date.now() >= n.due) {
    n.fired = true; changed = true; bubble('📝 ' + tr('noteDue').replace('{x}', n.text), 12000, 'alert'); playSound('bell'); brain.emote('alert', 2500);
    if (config.get('toast') && Notification.isSupported()) new Notification({ title: 'Crab Pet', body: n.text, silent: true }).show();
  }
  if (changed) saveNotes();
}
function openNotes() {
  if (notesWin && !notesWin.isDestroyed()) { notesWin.show(); notesWin.focus(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  notesWin = new BrowserWindow({ width: 400, height: 500, frame: false, resizable: false, show: false, backgroundColor: '#1c1917', alwaysOnTop: true, x: wa.x + Math.round((wa.width - 400) / 2), y: wa.y + Math.round((wa.height - 500) / 2),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  notesWin.setAlwaysOnTop(true, 'floating'); notesWin.loadFile(path.join(__dirname, 'renderer', 'notes.html')); notesWin.once('ready-to-show', () => notesWin.show()); notesWin.on('closed', () => { notesWin = null; });
}

// ---------------------------------------------------------------- statistics + evening summary
const STATS_FILE = path.join(HOME, 'stats.json');
const dayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function loadStats() { try { const j = readJson(STATS_FILE); if (j && j.days) stats = j; } catch (_) {} }
let statsTimer = 0;
function bump(key, n = 1, sec = 0) {
  const d = (stats.days[dayKey()] = stats.days[dayKey()] || { tasks: 0, workSec: 0, pomos: 0, msgs: 0 });
  if (key === 'tasks') { d.tasks += n; d.workSec += Math.round(sec); } else d[key] = (d[key] || 0) + n;
  const keys = Object.keys(stats.days).sort(); while (keys.length > 60) delete stats.days[keys.shift()];
  if (ach) { if (key === 'tasks') { ach.bump('tasks'); if (new Date().getHours() < 5) ach.bump('night'); } else if (key === 'pomos') ach.bump('pomos'); checkAch(); }
  clearTimeout(statsTimer); statsTimer = setTimeout(() => { try { fs.writeFileSync(STATS_FILE, JSON.stringify(stats)); } catch (_) {} }, 1500);
}
function summaryText() {
  const d = stats.days[dayKey()]; if (!d || (!d.tasks && !d.pomos && !d.msgs)) return tr('summaryQuiet');
  return tr('summaryText').replace('{t}', d.tasks).replace('{w}', fmt(d.workSec)).replace('{p}', d.pomos).replace('{m}', d.msgs);
}
function tickSummary() {
  const at = Number(config.get('summaryAt')) || 0; if (!at || new Date().getHours() < at || stats.summaryShown === dayKey()) return;
  if (!memeAllowed()) return; stats.summaryShown = dayKey(); try { fs.writeFileSync(STATS_FILE, JSON.stringify(stats)); } catch (_) {}
  memeScene(false, 'summary');
}

// ---------------------------------------------------------------- friend crab visits
function createGuestWindow(w, h) {
  const g = new BrowserWindow({ width: w, height: h, frame: false, transparent: true, resizable: false, hasShadow: false, skipTaskbar: true, focusable: false, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  try { g.setMinimumSize(w, h); g.setMaximumSize(w, h); } catch (_) {}           // same Windows size-drift guard as the pet window
  g.setAlwaysOnTop(true, 'screen-saver'); g.setIgnoreMouseEvents(true); g.loadFile(path.join(__dirname, 'renderer', 'guest.html')); return g;
}
async function guestVisit(manual) {
  if (guestBusy || !petWin || outing || (!manual && !memeAllowed())) return;
  guestBusy = true; roamer.lock();
  const sc = config.get('scale'); const w = 64 * sc; const h = 56 * sc; const gsend = (anim, dir) => { if (guestWin && !guestWin.isDestroyed()) guestWin.webContents.send('guest:loco', { anim, dir }); };
  try {
    guestWin = createGuestWindow(w, h); await new Promise((r) => guestWin.webContents.once('did-finish-load', r)); await sleep(700);
    const pb = petWin.getBounds(); const wa = screen.getDisplayMatching(pb).workArea; const y = Math.round(Math.min(Math.max(pb.y + pb.height - h, wa.y), wa.y + wa.height - h + 2 * sc));   // always on screen
    const side = pb.x + pb.width / 2 > wa.x + wa.width / 2 ? -1 : 1;                       // arrives from the side with more room
    const startX = side > 0 ? wa.x + wa.width : wa.x - w; const stopX = Math.min(Math.max(pb.x + pb.width / 2 + side * (50 * sc) - w / 2, wa.x), wa.x + wa.width - w);
    const walk = async (from, to, ms) => { gsend('walk', to > from ? 1 : -1); const t0 = Date.now(); for (;;) { const k = Math.min(1, (Date.now() - t0) / ms); guestWin.setBounds({ x: Math.round(from + (to - from) * k), y, width: w, height: h }); if (k >= 1 || memeAbort) break; await sleep(33); } };
    guestWin.setBounds({ x: Math.round(startX), y, width: w, height: h }); guestWin.showInactive(); playSound('pop'); if (ach) { ach.bump('friends'); checkAch(); }
    await walk(startX, stopX, 3000);
    gsend('wave', -side); sendLoco('wave'); await sleep(animDur('wave') || 1400);
    gsend('dance', 1); sendLoco('dance'); await sleep(animDur('dance') || 3200);
    sendLoco(null); gsend('wave', -side); await sleep(1200);
    await walk(stopX, startX, 3000);
  } catch (e) { console.error('[guest]', e.message); }
  finally { if (guestWin && !guestWin.isDestroyed()) guestWin.destroy(); guestWin = null; guestBusy = false; roamer.unlock(Date.now()); sendLoco(null); }
}
function scheduleGuest(delayMs) {
  clearTimeout(guestTimer); if (!config.get('friends')) return;
  const [a, b] = config.get('friendEveryMin') || [25, 50];
  guestTimer = setTimeout(async () => {
    if (config.get('friends') && !memeAllowed()) return scheduleGuest(60000);      // busy right now: knock again in a minute, not in half an hour
    if (config.get('friends')) await guestVisit(false); scheduleGuest();
  }, delayMs || Number(process.env.CLAUDE_PET_GUEST_MS) || rand(a, b) * 60000);
}

// ---------------------------------------------------------------- first launch tips
async function onboarding() {
  if (config.get('onboarded') || !petWin) return;
  config.set('onboarded', true);
  for (const k of ['tip1', 'tip2', 'tip3', 'tip4']) { if (!petWin) return; sendPet('bubble', { text: tr(k), ms: 6500, kind: 'info' }); await sleep(7000); }
}

app.on('second-instance', () => { if (petWin) setHidden(false); });
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(async () => {
  config = new Config(HOME);
  lang = i18n.pick(config.get('lang'), app.getLocale()); strings = i18n.T[lang];
  brain = new Brain({ typingForAnyWork: config.get('typingForAnyWork') !== false, longWorkSec: config.get('longWorkSec'), sleepAfterSec: config.get('sleepAfterSec'), neverSleep: !!config.get('neverSleep'), nagAfterSec: config.get('nagAfterSec'), longTaskSec: config.get('longTaskSec'), permAlertSec: config.get('permAlertSec') });
  server = new PetServer({ home: HOME, brain, config, version: VERSION, cleanEnv: () => { const e = Object.assign({}, process.env); delete e.ELECTRON_RUN_AS_NODE; return e; } });
  try { await server.start(); } catch (e) { console.error('cannot start server', e); app.quit(); return; }
  assets = loadAssets(); loadHistory(); loadNotes(); loadStats(); loadAch();
  try { comm = new Commentator({ lines: Object.assign(readJson(path.join(__dirname, 'data', 'comments.json')), Object.fromEntries(Object.entries(LOCALES).map(([code, l]) => [code, l.comments]))), lang }); } catch (e) { console.error('commentary off:', e.message); }
  memes = new Memes({ home: HOME, fetchFn: async (url, o = {}) => net.fetch(url, { signal: AbortSignal.timeout(o.timeoutMs || 8000) }) });
  wireIpc();
  createPetWindow(); buildTray();

  brain.on('state', (s) => { sendPet('state', s); if (s === 'typing' || s === 'thinking' || s === 'alert' || s === 'reading') sendPet('copybtn', { hide: true }); });   // Claude is busy again: the old answer is history
  brain.on('bubble', (b) => { bubble(tr(b.key), b.ms, b.kind); if (b.kind === 'alert') playSound('alert'); else if (b.kind === 'error') playSound('error'); });
  brain.on('nag', insist);
  brain.on('hello', (e) => { hadSession = true; if (e.cwd) lastWhere = path.basename(e.cwd); });
  brain.on('turn', ({ sec }) => { lastTurnSec = sec; bump('tasks', 1, sec); });
  server.on('hook', (e) => {
    const c = comm && config.get('commentary') && comm.claude(e, Date.now(), lastTurnSec); const taken = e.event === 'Stop' && stopSpoken;
    if (e.event === 'Stop') stopSpoken = false;
    if (c && !taken && canSpeak()) bubble(c.text, 8000, 'info');
  });
  brain.on('summary', taskSummary);
  brain.on('stop', (e) => { if (e.cwd) lastWhere = path.basename(e.cwd); if (e.last_assistant_message) { lastAnswer = e.last_assistant_message; showCopyBtn(lastAnswer); } });
  brain.on('longWorking', ({ sec }) => { if (!config.get('care') || !petWin || !petWin.isVisible()) return; bubble(tr('careLong').replace('{t}', fmt(sec)) + ' ' + careText(), 10000, 'info'); playSound('bell'); });
  brain.on('longDone', ({ sec, cwd }) => {                          // long task finished: bubble + sound + Windows toast when you are elsewhere
    const folder = cwd ? ' «' + path.basename(cwd) + '»' : '';
    const msg = tr('longDone').replace('{x}', folder).replace('{t}', fmt(sec));
    bubble(msg, 6000, 'info'); playSound('chime');
    if (config.get('toast') && Notification.isSupported() && !/^claude$/i.test(fgProc)) new Notification({ title: 'Crab Pet', body: msg, silent: true }).show();
  });
  server.on('bound', ({ cwd }) => {
    lastWhere = cwd ? path.basename(cwd) : '';
    if (toRegularChat()) return;
    if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send('chat:where', lastWhere);
    if (lastWhere) bubble(tr('boundTo').replace('{x}', lastWhere), 3000, 'info');
  });
  server.on('newChat', ({ cwd }) => { lastWhere = path.basename(cwd); bubble(tr('newChatMade'), 3500, 'info'); });
  server.on('say', ({ text, ms }) => bubble(text.slice(0, 160), ms, 'info'));
  server.on('reply', onReply);
  server.on('turnDone', () => { if (config.get('showDoneBubble')) bubble(tr('done'), 2200, 'info'); });
  server.on('permission', (p) => { endNano(); permCount++; syncVisibility(); sendPet('perm:add', p); playSound('alert'); });
  server.on('permissionDone', ({ id, action, session_id }) => {
    permCount = Math.max(0, permCount - 1); sendPet('perm:done', id); setTimeout(syncVisibility, 300);
    if (action === 'allow' || action === 'deny') brain.clearPerm(session_id);        // answered with the pet's buttons -> no more "!"
  });
  server.on('ctl', (c) => {
    if (c === 'quit') app.quit(); else if (c === 'show') setHidden(false); else if (c === 'hide') setHidden(true);
    else if (c === 'chat') openChat(true); else if (c === 'sleep') brain.sleep(); else if (c === 'wake') brain.wake();
    else if (c === 'meme') memeScene(true);
    else if (c === 'ball') (ball ? stopBall() : startBall());
    else if (c === 'nano') nanoShow();
    else if (c === 'reload') { config.load(); startUia(); startWinWatch(); }
    else if (c === 'call') callPet(); else if (c === 'friend') guestVisit(true); else if (c === 'summary') memeScene(true, 'summary');
    else if (/^note:\d+(\.\d+)?:/.test(c)) { const m = /^note:([\d.]+):(.*)$/.exec(c); addNote(m[2], Number(m[1])); }
    else if (c === 'timer:cancel') cancelTimer();
    else if (/^timer:\d+(\.\d+)?$/.test(c)) startTimer('remind', Number(c.slice(6)), 'remind', null);
  });
  server.stateExtra = () => ({
    desktop: { mode: config.get('desktopMode'), present: desk.present, min: desk.min, seen: desk.seen, floating: desk.floating, rect: desk.rect, busy: desk.busy, busyName: desk.busyName || '', attached: attached(), visible: !!(petWin && petWin.isVisible()), bounds: petWin && petWin.getBounds() },
    pet: { outing: outing && outing.kind, ball: ball && { x: Math.round(ball.sim.x), y: Math.round(ball.sim.y), crabX: Math.round(ball.sim.crabX), ground: ball.sim.ground, hits: ball.sim.hits, held: ball.sim.held, resting: ball.sim.resting, best: config.get('ballBest') }, winList: { count: winList.length, top: winList.slice(0, 6).map((w) => ({ p: w.p, l: w.l, t: w.t, r: w.r, b: w.b })), glued: !!glueState }, moveLog, roamDiag: roamer && roamer.diag(), version: VERSION, roam: config.get('roam'), memes: config.get('memes'), memeBusy, skin: config.get('skin'), permissionFromPet: config.get('permissionFromPet'), sound: config.get('sound'), timer: timer && { kind: timer.kind, leftSec: Math.round((timer.endsAt - Date.now()) / 1000) } },
  });
  server.checkBound(); setInterval(() => server.checkBound(), 4000);   // attach to the newest local chat, now and whenever it changes
  startWatchers(); ensureWinList();
  if (!desktopWanted()) syncVisibility();
  if (process.env.CLAUDE_PET_TEST) wireDebug();
  startTimers(); startRoam(); scheduleMeme();
  setTimeout(() => bubble(tr('hello'), 3500), 1200);
});

app.on('before-quit', () => { stopBall(); endOuting(false); if (winListWatch) winListWatch.stop(); winwatch.stop(); if (uia) uia.stop(); if (server) server.stop(); });
