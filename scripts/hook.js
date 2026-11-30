#!/usr/bin/env node
'use strict';
// Claude Code hook -> pet daemon bridge.  Usage: hook.js <EventName>   (event JSON arrives on stdin)
// Contract: never write to stdout (SessionStart stdout would become model context), never block
// Claude Code for long, never fail. Everything is best effort.
const C = require('./common');
const crypto = require('crypto');

const EVENT = process.argv[2] || '';
const MAX_MSG = 20000;

function readStdin(ms) {
  return new Promise((resolve) => {
    let s = '';
    const t = setTimeout(() => resolve(s), ms);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => (s += d));
    process.stdin.on('end', () => { clearTimeout(t); resolve(s); });
    process.stdin.on('error', () => { clearTimeout(t); resolve(s); });
  });
}

function short(v, n) { v = v == null ? '' : String(v); return v.length > n ? v.slice(0, n) + '…' : v; }

// Reduce the raw hook payload to what the pet needs (no file contents, no titles, no secrets).
function buildPayload(ev) {
  const ti = ev.tool_input || {};
  const p = {
    event: EVENT || ev.hook_event_name,
    session_id: ev.session_id || process.env.CLAUDE_CODE_SESSION_ID || '',
    cwd: ev.cwd || process.cwd(),
    claude_pid: Number(process.env.CLAUDE_PID) || 0,
    child: process.env.CLAUDE_PET_CHILD === '1',
    permission_mode: ev.permission_mode,
    claude_bin: process.env.CLAUDE_CODE_EXECPATH || '',   // exact binary of this session (Claude Desktop's bundled one is not on PATH)
  };
  if (ev.tool_name) {
    p.tool_name = ev.tool_name;
    p.tool_hint = short(ti.file_path || ti.path || ti.command || ti.pattern || ti.url || ti.query || ti.description || '', 80);
    const edited = /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(ev.tool_name) && (ti.file_path || ti.notebook_path);
    if (edited) p.file_key = crypto.createHash('sha1').update(String(edited)).digest('hex').slice(0, 12);   // counts files without sending long paths
  }
  if (ev.source) p.source = ev.source;
  if (ev.reason) p.reason = ev.reason;
  if (ev.notification_type) p.notification_type = ev.notification_type;
  if (ev.message) p.message = short(ev.message, 200);
  if (ev.error) p.error = short(typeof ev.error === 'string' ? ev.error : JSON.stringify(ev.error), 300);
  if (ev.error_type) p.error_type = ev.error_type;
  if (ev.agent_type) p.agent_type = ev.agent_type;
  if (typeof ev.prompt === 'string') { p.prompt_len = ev.prompt.length; p.prompt_head = short(ev.prompt, 60); }
  if (typeof ev.last_assistant_message === 'string') p.last_assistant_message = short(ev.last_assistant_message, MAX_MSG);
  return p;
}

function permDetails(ev) {
  const ti = ev.tool_input || {}; let d = '';
  if (typeof ti.command === 'string') d = ti.command + (ti.description ? '\n# ' + ti.description : '');
  else if (ti.file_path) d = ti.file_path + (typeof ti.content === 'string' ? '  (' + ti.content.length + ' chars)' : '');
  else if (ti.url) d = ti.url;
  else if (ti.pattern || ti.query) d = ti.pattern || ti.query;
  else { try { d = JSON.stringify(ti); } catch (_) { d = ''; } }
  return short(d, 500);
}

async function main() {
  const raw = await readStdin(1500);
  let ev = {};
  try { ev = raw ? JSON.parse(raw) : {}; } catch (_) {}
  const payload = buildPayload(ev);
  const cfg = C.loadConfigSync();

  if (EVENT === 'SessionStart') C.writeLauncher();
  let alive = await C.daemonAlive();
  if (!alive && EVENT === 'SessionStart' && cfg.autostart !== false) {
    C.launchPet();
    // Wait (bounded) for the pet to come up so the very first event is not lost.
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
      if (await C.daemonAlive()) { alive = true; break; }
    }
  }
  if (!alive) return;
  try { await C.request('POST', '/event', payload, { timeout: 1500 }); } catch (_) {}
  if (EVENT === 'PermissionRequest') {            // opt-in: let the user answer with buttons on the pet
    try {
      const wait = Math.min(40, Number(cfg.permissionWaitSec) || 25) * 1000 + 3000;
      const r = await C.request('POST', '/permission', { session_id: payload.session_id, tool: ev.tool_name, details: permDetails(ev), cwd: payload.cwd }, { timeout: wait });
      const a = r.json && r.json.action;
      if (a === 'allow') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }));
      else if (a === 'deny') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'Denied from Crab Pet' } } }));
    } catch (_) {}
  }
}

main().then(() => process.exit(0), () => process.exit(0));
