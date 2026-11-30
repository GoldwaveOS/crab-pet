'use strict';
// Pure state machine: Claude Code hook events in -> pet state (+ bubbles) out. No Electron, no I/O.
const EventEmitter = require('events');

// Tool -> animation. Edit this table (or override it in ~/.claude-pet/config.json "toolStates") to taste.
const TOOL_STATES = [
  [/^(Edit|Write|MultiEdit|NotebookEdit|Bash|BashOutput|PowerShell)$/, 'typing'],
  [/^(Read|Grep|Glob|LS|WebFetch|WebSearch|ToolSearch|LSP)$/, 'reading'],
  [/^(Task|Agent|TodoWrite|Skill|ExitPlanMode)$/, 'thinking'],
];

const EDITS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;
const SHELLS = /^(Bash|PowerShell)$/;
const VICTORY_AFTER = 3;           // this many failures of the same thing, then a success

// What the current turn has done so far.
function tally(w, e, failed) {
  const tool = e.tool_name || '';
  const shell = SHELLS.test(tool);
  const what = shell ? tool + ' ' + String(e.tool_hint || '').trim().split(/\s+/)[0] : tool;     // "npm test" and "ls" are different things
  if (shell) w.commands++;
  if (failed) { w.errors++; w.fails.set(what, (w.fails.get(what) || 0) + 1); return; }
  if (EDITS.test(tool)) w.files.add(e.file_key || e.tool_hint || tool);
  const n = w.fails.get(what) || 0;
  if (n >= VICTORY_AFTER) w.victory = Math.max(w.victory, n + 1);           // which attempt finally worked
  w.fails.delete(what);
}

class Brain extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.now = opts.now || Date.now;
    this.baseSleepMs = (opts.sleepAfterSec || 90) * 1000; this.sleepAfterMs = opts.neverSleep ? Infinity : this.baseSleepMs;
    this.permAlertMs = (opts.permAlertSec == null ? 25 : opts.permAlertSec) * 1000;   // how long the "!" alert may last without an answer
    this.typingAny = opts.typingForAnyWork !== false;     // laptop animation for any work (tools, thinking, helpers) in any chat
    this.longWorkMs = (opts.longWorkSec == null ? 300 : opts.longWorkSec) * 1000;   // suggest a break while Claude has been busy this long
    this.longTaskMs = (opts.longTaskSec == null ? 20 : opts.longTaskSec) * 1000;
    this.nagMs = (opts.nagAfterSec == null ? 45 : opts.nagAfterSec) * 1000;   // call the user over when a permission stays unanswered
    this.atClaude = null;        // is Claude's window (or a terminal) in front? null = unknown
    this.toolStates = opts.toolStates || TOOL_STATES;
    this.sessions = new Map();
    this.transient = null;       // {name, until}
    this.forced = null;          // {name, until}  (pet_emote / petctl)
    this.sleepForced = false;
    this.lastActivity = this.now();
    this.current = 'idle';
    this.sticky = null;          // {name, until} keeps "typing" for a moment between two tool calls
    this.chatBusy = false;       // regular Claude Desktop chat is streaming an answer (no hooks there; detected via UI Automation)
    this.chatBusySince = 0;
  }

  stateForTool(name) {
    for (const [re, st] of this.toolStates) if (re.test(name || '')) return st;
    return 'thinking';
  }

  session(id) {
    if (!this.sessions.has(id)) this.sessions.set(id, { id, cwd: '', pid: 0, phase: 'idle', tool: '', toolState: 'thinking', perm: false, lastEvent: this.now(), started: this.now(), agents: 0 });
    return this.sessions.get(id);
  }

  setTransient(name, ms) { this.transient = { name, until: this.now() + ms }; }

  emote(name, ms) { this.forced = { name, until: this.now() + (ms || 4000) }; this.sleepForced = false; this.lastActivity = this.now(); this.update(); }

  // Regular chat (no hooks): called by the desktop watcher.
  setChatBusy(v) {
    v = !!v; if (v === this.chatBusy) return;
    const t = this.now(); this.chatBusy = v;
    this.lastActivity = t; this.sleepForced = false;
    if (v) this.chatBusySince = t;
    else if (t - this.chatBusySince > 1200) this.setTransient('happy', 2600);   // answer finished
    this.update();
  }

  // The user answered with the pet's own Allow / Deny buttons: Claude is going on, stop the alert right away.
  clearPerm(sessionId) { for (const s of this.sessions.values()) if (!sessionId || s.id === sessionId) { s.perm = false; if (s.phase === 'waiting') s.phase = 'thinking'; } this.update(); }

  setNeverSleep(v) { this.sleepAfterMs = v ? Infinity : (this.baseSleepMs || 90000); this.update(); }

  // No hook says "the permission was approved" until the command ends. So once you have had Claude in front of you, we stay quiet.
  setAtClaude(v) { this.atClaude = !!v; if (v) for (const s of this.sessions.values()) if (s.perm) s.permSeen = true; }
  waiting(id) { const s = this.sessions.get(id); return !!(s && s.perm); }
  askPerm(s, t) { s.perm = true; s.permAt = t; s.nags = 0; s.permSeen = this.atClaude === true; }

  sleep() { this.sleepForced = true; this.update(); }
  wake() { this.sleepForced = false; this.lastActivity = this.now(); this.update(); }

  bubble(key, ms = 4000, kind = 'info') { this.emit('bubble', { key, ms, kind }); }

  handle(e) {
    const t = this.now();
    const id = e.session_id || 'unknown';
    this.lastActivity = t;
    this.sleepForced = false;
    const s = this.session(id);
    s.lastEvent = t;
    if (e.cwd) s.cwd = e.cwd;
    if (e.claude_pid && !e.child) s.pid = e.claude_pid; // a `claude -p --resume` child must not overwrite the real pid
    if (!e.child) { s.mainSeen = true; if (e.claude_bin) s.claudeBin = e.claude_bin; }

    // Any other activity from the session means Claude moved on, i.e. the permission question was answered (allowed, denied or interrupted).
    if (s.perm && !['PermissionRequest', 'Notification', 'SubagentStart', 'SubagentStop', 'SessionStart', 'PreCompact'].includes(e.event)) { s.perm = false; if (s.phase === 'waiting') s.phase = 'thinking'; }

    switch (e.event) {
      case 'SessionStart':
        if (!e.child) { s.phase = 'idle'; this.setTransient('happy', 1800); this.emit('hello', e); }
        break;
      case 'SessionEnd':
        if (!e.child) { this.sessions.delete(id); this.emit('sessionEnd', e); }
        break;
      case 'UserPromptSubmit':
        if (!e.child) { s.turnStart = t; s.longWorkSent = false; s.work = { files: new Set(), commands: 0, errors: 0, fails: new Map(), victory: 0 }; }
        s.perm = false; s.phase = 'thinking';
        this.setTransient('reading', Math.min(2600, 900 + (e.prompt_len || 0) * 25));
        break;
      case 'PreToolUse':
        s.phase = 'tool'; s.tool = e.tool_name || ''; s.toolState = this.stateForTool(e.tool_name);
        break;
      case 'PostToolUse':
        if (s.work && !e.child) tally(s.work, e, false);
        s.perm = false; s.phase = 'thinking';
        this.sticky = { name: s.toolState, until: t + 700 };
        break;
      case 'PostToolUseFailure':
        if (s.work && !e.child) tally(s.work, e, true);
        s.perm = false; s.phase = 'thinking';
        this.setTransient('error', 1800);
        break;
      case 'PermissionRequest':
        this.askPerm(s, t); s.phase = 'waiting'; this.bubble('permission', 6000, 'alert');
        break;
      case 'PermissionDenied':
        s.perm = false; s.phase = 'thinking';
        break;
      case 'Notification':
        if (e.notification_type === 'permission_prompt') { if (!s.perm) this.askPerm(s, t); s.phase = 'waiting'; this.bubble('permission', 6000, 'alert'); }
        else if (e.notification_type === 'idle_prompt' || e.notification_type === 'agent_needs_input' || e.notification_type === 'elicitation_dialog') {
          this.setTransient('alert', 5000); this.bubble('waiting', 5000, 'alert');
        }
        break;
      case 'SubagentStart': s.agents++; break;
      case 'SubagentStop': s.agents = Math.max(0, s.agents - 1); break;
      case 'PreCompact': s.phase = 'thinking'; this.bubble('compacting', 2500); break;
      case 'Stop':
        s.perm = false; s.phase = 'idle'; this.sticky = null;
        if (!e.child) {
          const w = s.work; s.work = null;
          if (w && w.victory) this.setTransient('victory', 6000); else this.setTransient('happy', 3200);
          this.emit('stop', e);
          if (s.turnStart) this.emit('turn', { sec: (t - s.turnStart) / 1000, cwd: s.cwd });
          const sec = s.turnStart ? (t - s.turnStart) / 1000 : 0; s.turnStart = 0;
          if (this.longTaskMs > 0 && sec * 1000 >= this.longTaskMs) this.emit('longDone', { sec, cwd: s.cwd, session_id: id });
          if (w) this.emit('summary', { session_id: id, cwd: s.cwd, sec, files: w.files.size, commands: w.commands, errors: w.errors, victory: w.victory });
        }
        break;
      case 'StopFailure':
        s.perm = false; s.phase = 'idle'; this.sticky = null; if (!e.child) s.work = null;
        this.setTransient('error', 5000); this.bubble('error', 5000, 'error'); this.emit('stopFailure', e);
        break;
      default: break;
    }
    this.update();
  }

  compute() {
    const t = this.now();
    if (this.forced && t < this.forced.until) return this.forced.name;
    if (this.sleepForced) return 'sleeping';
    let perm = false; let tool = null; let thinking = false; let helpers = false;
    for (const s of this.sessions.values()) {
      if (s.perm && t - (s.permAt || 0) < this.permAlertMs) perm = true;       // stops nagging after a while even if no event ever arrives (e.g. Esc)
      const stale = t - s.lastEvent;                                          // a chat that went silent (Esc, crash) must not keep us busy for ever
      if (s.phase === 'tool' && stale < 15 * 60000) tool = s.toolState;
      else if (s.phase === 'thinking' && stale < 4 * 60000) thinking = true;
      if (s.agents > 0 && stale < 15 * 60000) helpers = true;
    }
    if (perm) return 'alert';
    if (this.transient && t < this.transient.until) return this.transient.name;
    if (this.typingAny && (tool || thinking || helpers || (this.sticky && t < this.sticky.until))) return 'typing';
    if (tool) return tool;
    if (this.sticky && t < this.sticky.until) return this.sticky.name;
    if (this.chatBusy) return 'typing';
    if (thinking) return 'thinking';
    if (t - this.lastActivity > this.sleepAfterMs) return 'sleeping';
    return 'idle';
  }

  update() {
    const n = this.compute();
    if (n !== this.current) { const prev = this.current; this.current = n; this.emit('state', n, prev); }
    return n;
  }

  tick() {
    if (this.longWorkMs > 0) {
      const t = this.now();
      for (const s of this.sessions.values()) if (s.turnStart && !s.longWorkSent && s.phase !== 'idle' && t - s.turnStart >= this.longWorkMs) { s.longWorkSent = true; this.emit('longWorking', { sec: (t - s.turnStart) / 1000, cwd: s.cwd }); }
    }
    if (this.nagMs > 0 && this.atClaude === false) {
      const t = this.now();
      for (const s of this.sessions.values()) if (s.perm && !s.permSeen && s.nags < 3 && t - s.permAt >= (s.nags + 1) * this.nagMs) { s.nags++; this.emit('nag', { session_id: s.id, cwd: s.cwd }); }
    }
    return this.update();
  }

  // Drop sessions whose Claude process is gone. `alive(pid)` is injectable for tests.
  sweep(alive, maxIdleMs = 12 * 3600 * 1000) {
    const t = this.now(); const removed = [];
    for (const [id, s] of this.sessions) {
      const dead = s.pid && !alive(s.pid);
      if (dead || t - s.lastEvent > maxIdleMs) { this.sessions.delete(id); removed.push(id); }
    }
    if (removed.length) { this.emit('sessionEnd', { removed }); this.update(); }
    return removed;
  }

  snapshot() {
    return { state: this.current, sessions: [...this.sessions.values()].map((s) => ({ id: s.id, claudeBin: s.claudeBin, cwd: s.cwd, pid: s.pid, phase: s.phase, tool: s.tool, perm: s.perm, lastEvent: s.lastEvent })) };
  }
}
module.exports = { Brain, TOOL_STATES };
