'use strict';
(async function () {
  const canvas = document.getElementById('pet');
  const bubble = document.getElementById('bubble');
  const A = await window.api.assets();
  const engine = new PetEngine(canvas, A.sprite, A.anims, { scale: A.config.scale, initial: A.state || 'idle' });
  engine.setCosmetics(A.cosmetics); engine.setSkin(A.config.skin || {});
  // the page keeps its nominal width: on scaled displays the window flips between e.g. 320 and 321 px while moving, and anything centred would twitch
  const setLayout = () => { const st = document.documentElement.style; st.setProperty('--pet-h', engine.H * engine.scale + 'px'); st.setProperty('--win-w', Math.max(320, engine.W * engine.scale) + 'px'); };
  setLayout();

  let ignoring = true; window.api.setClickThrough(true);
  const setIgnore = (v) => { if (v !== ignoring) { ignoring = v; window.api.setClickThrough(v); } };
  let down = null;
  let baseState = A.state || 'idle'; let dragging = false; let typingUntil = 0; let loco = { anim: null, dir: 1 };
  const apply = () => {
    let name = baseState;
    if (dragging) name = 'carried';
    else if (performance.now() < typingUntil && baseState !== 'alert' && baseState !== 'error') name = 'readingInput';
    else if ((baseState === 'idle' || loco.force) && loco.anim && engine.has(loco.anim)) name = loco.anim;      // wandering / fidgets / meme scene; forced: outings
    engine.setAnimation(name);
  };
  window.api.onState((s) => { baseState = s; apply(); });
  window.api.onLoco((l) => { loco = l; engine.setDir(l.dir); apply(); });
  window.api.onSkin((sk) => engine.setSkin(sk));
  // Cursor position comes from the main process (polled): the only reliable "mouse left the window" signal.
  // While the cursor is on the crab (aiming to grab it) or a button is pressed, the crab must stand still; main resumes wandering when it leaves.
  let holdNow = false; const setHold = (v) => { v = !!v; if (v !== holdNow) { holdNow = v; window.api.hold(v); } };
  setInterval(() => { if (holdNow) window.api.hold(true); }, 2000);
  const permEl = document.getElementById('perm'); const copyBtn = document.getElementById('copyBtn'); let copyTimer = 0;
  copyBtn.title = A.strings.menuCopyLast || ''; copyBtn.addEventListener('click', () => { window.api.copyLast(); copyBtn.hidden = true; });
  window.api.onCopyBtn((o) => {
    clearTimeout(copyTimer);
    if (o && o.hide) { copyBtn.hidden = true; return; }
    copyBtn.hidden = false; copyTimer = setTimeout(() => { copyBtn.hidden = true; }, (o && o.ms) || 12000);
  });
  // Card / copy button: the page itself sees the pointer even while the window is click-through (forwarded moves), so switch to
  // interactive at once instead of waiting for the 33 ms main-process poll, and never flip back in the middle of a press.
  let uiKeepUntil = 0;
  const overUi = (x, y) => {
    for (const el of [permEl, copyBtn]) { if (el.hidden) continue; const r = el.getBoundingClientRect(); if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) return true; }
    return false;
  };
  window.addEventListener('mousemove', (e) => { if (overUi(e.clientX, e.clientY)) { uiKeepUntil = performance.now() + 400; setIgnore(false); setHold(true); } }, true);
  window.addEventListener('mousedown', (e) => { if (overUi(e.clientX, e.clientY)) { uiKeepUntil = performance.now() + 600; setIgnore(false); } }, true);
  window.addEventListener('mouseup', () => { if (uiKeepUntil) uiKeepUntil = performance.now() + 300; }, true);
  window.api.onCursor((c) => {
    engine.setCursor(c.vx, c.vy);
    if (dragging && !down) release();
    if (down || dragging) return;
    const r = canvas.getBoundingClientRect();
    const overPet = c.rx >= 0 && engine.hit(c.rx - r.left, c.ry - r.top);
    let overCard = false;
    if (!copyBtn.hidden && c.rx >= 0) { const cr = copyBtn.getBoundingClientRect(); if (c.rx >= cr.left && c.rx <= cr.right && c.ry >= cr.top && c.ry <= cr.bottom) overCard = true; }
    if (!permEl.hidden && c.rx >= 0) { const pr = permEl.getBoundingClientRect(); overCard = c.rx >= pr.left - 8 && c.rx <= pr.right + 8 && c.ry >= pr.top - 8 && c.ry <= pr.bottom + 8; }
    if (performance.now() < uiKeepUntil) overCard = true;
    engine.hover = overPet; setIgnore(!(overPet || overCard)); setHold(overPet || overCard);
  });
  window.api.onGlance((g) => engine.doGlance(g.vx, g.vy, g.ms || 1400));
  window.api.onInput((i) => { engine.setInput(i.progress, i.active); typingUntil = i.active ? performance.now() + 1600 : 0; apply(); });
  window.api.onConfig((c) => { engine.setScale(c.scale); setLayout(); });
  let bubbleTimer = 0;
  let egg = null;                               // the easter egg while it runs
  window.api.onBubble((b) => {
    if (egg) return;
    clearTimeout(bubbleTimer);
    if (!b || !b.text) { bubble.hidden = true; return; }
    bubble.textContent = b.text; bubble.className = b.kind || ''; bubble.hidden = permEl.hidden ? false : true;
    bubbleTimer = setTimeout(() => { bubble.hidden = true; }, b.ms || 4000);
  });

  setInterval(() => { apply(); engine.draw(); }, 33);

  // ---- permission card (opt-in feature): buttons answer Claude Code's permission prompt ----
  const S = A.strings; const queue = []; let barTimer = 0;
  const $ = (id) => document.getElementById(id);
  $('permTitle').textContent = '🔐 ' + S.permTitle; $('permAllow').textContent = S.permAllow; $('permDeny').textContent = S.permDeny; $('permLater').textContent = S.permLater;
  function showPerm() {
    clearInterval(barTimer);
    if (!queue.length) { permEl.hidden = true; return; }
    const p = queue[0]; permEl.hidden = false; bubble.hidden = true;
    $('permTool').textContent = p.tool + (p.cwd ? '  ·  ' + p.cwd.split(/[\\/]/).pop() : '');
    $('permDetails').textContent = p.details || '(no details)';
    $('permMore').textContent = queue.length > 1 ? S.permMore.replace('{x}', queue.length - 1) : '';
    const t0 = Date.now(); const bar = $('permBar').firstElementChild;
    barTimer = setInterval(() => { bar.style.width = Math.max(0, 100 - ((Date.now() - t0) / (p.waitSec * 10))) + '%'; }, 100);
  }
  window.api.onPermAdd((p) => { queue.push(p); showPerm(); });
  window.api.onPermDone((id) => { const i = queue.findIndex((q) => q.id === id); if (i >= 0) queue.splice(i, 1); showPerm(); });
  // Buttons answer on the PRESS (a press that starts and ends in different click-through states would never become a click);
  // 'click' stays as a fallback for keyboards / odd devices. One answer per prompt.
  let actedId = ''; const act = (action) => { const p = queue[0]; if (!p || actedId === p.id) return; actedId = p.id; window.api.permDecide(p.id, action); setTimeout(() => { if (actedId === p.id) actedId = ''; }, 1500); };
  for (const [id, action] of [['permAllow', 'allow'], ['permDeny', 'deny'], ['permLater', 'none']]) { $(id).addEventListener('mousedown', (e) => { if (e.button === 0) act(action); }); $(id).addEventListener('click', () => act(action)); }

  // ---- sounds: tiny synthesised chiptune beeps, no audio files ----
  let ac = null;
  const SND = {
    chime: [[880, 0, 0.12], [1320, 0.12, 0.22]], alert: [[660, 0, 0.1], [660, 0.16, 0.1], [990, 0.32, 0.2]], error: [[220, 0, 0.22], [165, 0.22, 0.3]],
    pop: [[500, 0, 0.05], [900, 0.05, 0.09]], win: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.3]], lose: [[392, 0, 0.18], [330, 0.18, 0.18], [262, 0.36, 0.35]],
    bell: [[1046, 0, 0.3], [1318, 0.3, 0.3], [1568, 0.6, 0.55]],
  };
  window.api.onSound((name) => {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); const t0 = ac.currentTime + 0.02;
      for (const [f, at, d] of (SND[name] || [])) {
        const o = ac.createOscillator(); const g = ac.createGain(); o.type = 'square'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(0.06, t0 + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + d);
        o.connect(g); g.connect(ac.destination); o.start(t0 + at); o.stop(t0 + at + d + 0.02);
      }
    } catch (_) {}
  });

  // ---- mouse: drag to move, click to chat ----
  const overPetEv = (e) => { const r = canvas.getBoundingClientRect(); return engine.hit(e.clientX - r.left, e.clientY - r.top); };
  const release = () => { if (!engine.hover) setHold(false); if (dragging) { window.api.dragEnd(); document.body.classList.remove('dragging'); } down = null; dragging = false; engine.pressed = false; apply(); };
  setInterval(() => { if (down && performance.now() - down.t > 8000 && !dragging) release(); }, 1000);          // watchdog: press that never ended
  let zeroButtons = 0;
  window.addEventListener('blur', () => { if (!dragging) release(); });                                         // a focus change in the middle of a drag must not drop the pet
  window.addEventListener('mousemove', (e) => {
    if (!down && !dragging && overPetEv(e)) { engine.hover = true; setIgnore(false); setHold(true); }          // react at once, do not wait for the main-process poll
    if (down) { if (e.buttons === 0) { if (++zeroButtons >= 4) return release(); } else zeroButtons = 0; }      // released outside our window (4 odd events in a row, never just one)
    if (down) {
      const dx = e.screenX - down.sx; const dy = e.screenY - down.sy;
      if (!dragging && Math.hypot(dx, dy) > 4) { dragging = true; document.body.classList.add('dragging'); engine.pressed = false; window.api.dragStart(); apply(); }
      if (dragging) window.api.dragMove(dx, dy);
    }
  });
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !overPetEv(e)) return;
    setIgnore(false); down = { sx: e.screenX, sy: e.screenY, t: performance.now() }; engine.pressed = true; setHold(true);
  });
  window.addEventListener('mouseup', (e) => {
    if (!down) return;
    const wasDrag = dragging; down = null; engine.pressed = false; if (!engine.hover) setHold(false);
    if (wasDrag) { dragging = false; document.body.classList.remove('dragging'); window.api.dragEnd(); apply(); }
    else if (e.button === 0) window.api.click();
  });
  window.addEventListener('contextmenu', (e) => { e.preventDefault(); if (overPetEv(e)) { release(); window.api.menu(); } });
  window.api.onInputReset(() => { release(); engine.hover = false; setHold(false); });                  // the menu closed: no press / drag may survive it
  // ---- easter egg: many little copies of the crab as it looks right now (skin, hat) form a muscular man ----
  function stopEgg() { if (!egg) return; clearInterval(egg.timer); egg.canvas.remove(); canvas.style.visibility = ''; egg = null; }
  function startEgg() {
    stopEgg(); engine.draw();
    const little = document.createElement('canvas'); little.width = 48; little.height = 40; little.getContext('2d').drawImage(engine.off, 8, 12, 48, 40, 0, 0, 48, 40);
    const s = engine.scale; const r = canvas.getBoundingClientRect(); const width = document.body.clientWidth; const height = document.body.clientHeight; const dpr = window.devicePixelRatio || 1;
    const over = document.createElement('canvas'); over.id = 'nano'; over.width = Math.round(width * dpr); over.height = Math.round(height * dpr); over.style.width = width + 'px'; over.style.height = height + 'px';
    const { cell, parts } = NanoShow.plan({ width, height, from: { x: r.left + 8 * s, y: r.top + 18 * s, w: 40 * s, h: 28 * s } });
    const g = over.getContext('2d'); const t0 = performance.now(); const w = cell * 1.4; const h = w * 40 / 48;
    document.body.appendChild(over); canvas.style.visibility = 'hidden'; bubble.hidden = true;
    const frame = () => {
      const t = performance.now() - t0; if (NanoShow.phase(t) === 'done') return stopEgg();
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, width, height); g.imageSmoothingEnabled = false;
      for (const p of parts) { const q = NanoShow.at(p, t); g.drawImage(little, q.x - (w - cell) / 2, q.y - (h - cell) / 2, w, h); }
      if (NanoShow.phase(t) === 'pose') {
        const jolt = t - NanoShow.GATHER < 600 ? Math.sin(t / 18) * 3 : 0;
        g.font = 'bold 22px Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        g.lineWidth = 6; g.strokeStyle = '#1a1412'; g.strokeText(NanoShow.WORDS, width / 2 + jolt, 22); g.fillStyle = '#ffd166'; g.fillText(NanoShow.WORDS, width / 2 + jolt, 22);
      }
    };
    egg = { canvas: over, timer: setInterval(frame, 33) }; frame();
  }
  window.api.onNano((on) => (on ? startEgg() : stopEgg()));
  window.__engine = engine;
})();
