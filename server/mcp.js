#!/usr/bin/env node
'use strict';
// Crab Pet MCP server (stdio, zero dependencies). Started by Claude Code once per session.
//  * declares the experimental `claude/channel` capability -> the pet can push messages into the LIVE session
//  * exposes tools pet_say / pet_emote so Claude can talk to / animate the pet
//  * keeps a long-lived SSE connection to the pet daemon; when Claude exits the connection drops
//    and the daemon knows this session is gone.
const http = require('http');
const C = require('../scripts/common');

const SESSION_ID = process.env.CLAUDE_CODE_SESSION_ID || '';
const PID = process.ppid;           // Claude Code spawns us directly
const CWD = process.cwd();
const VERSION = '1.0.0';

const INSTRUCTIONS = [
  'The user has a desktop pet ("Crab Pet"). Messages from the pet arrive as <channel source="pet" ...> events;',
  'they are ordinary prompts typed by the user into the pet\'s small input box. Handle them exactly like a normal user prompt.',
  'Your final answer is automatically shown in the pet\'s small dialog, so keep replies to pet messages short and plain (no wide tables).',
  'Optional tools: pet_say(text) shows a speech bubble, pet_emote(state) plays an animation. Use them sparingly.',
].join(' ');

const TOOLS = [
  {
    name: 'pet_say',
    description: 'Make the desktop pet show a short speech bubble (max ~120 chars). Use sparingly, e.g. to flag something noteworthy.',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'Bubble text' }, seconds: { type: 'number', description: 'How long to show it (default 5)' } }, required: ['text'] },
  },
  {
    name: 'pet_emote',
    description: 'Play an animation on the desktop pet for a few seconds.',
    inputSchema: { type: 'object', properties: { state: { type: 'string', enum: ['idle', 'thinking', 'typing', 'reading', 'happy', 'error', 'sleeping', 'alert'] }, seconds: { type: 'number' } }, required: ['state'] },
  },
];

const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function callTool(name, args) {
  args = args || {};
  try {
    if (name === 'pet_say') {
      const r = await C.request('POST', '/say', { text: String(args.text || '').slice(0, 400), ms: Math.min(30, args.seconds || 5) * 1000, session_id: SESSION_ID });
      return { content: [{ type: 'text', text: r.status === 200 ? 'shown' : 'pet is not running' }] };
    }
    if (name === 'pet_emote') {
      const r = await C.request('POST', '/emote', { state: args.state, seconds: args.seconds || 4 });
      return { content: [{ type: 'text', text: r.status === 200 ? 'playing ' + args.state : 'pet is not running' }] };
    }
  } catch (_) {
    return { content: [{ type: 'text', text: 'pet is not running (nothing happened)' }] };
  }
  return { isError: true, content: [{ type: 'text', text: 'unknown tool ' + name }] };
}

function onMessage(m) {
  const { id, method, params } = m;
  switch (method) {
    case 'initialize':
      return reply(id, {
        protocolVersion: (params && params.protocolVersion) || '2025-06-18',
        capabilities: { experimental: { 'claude/channel': {} }, tools: {} },
        serverInfo: { name: 'pet', version: VERSION },
        instructions: INSTRUCTIONS,
      });
    case 'ping': return reply(id, {});
    case 'tools/list': return reply(id, { tools: TOOLS });
    case 'tools/call': return callTool(params && params.name, params && params.arguments).then((r) => reply(id, r));
    default:
      if (id !== undefined && id !== null) return fail(id, -32601, 'Method not found: ' + method);
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    try { onMessage(JSON.parse(line)); } catch (_) {}
  }
});
process.stdin.on('end', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));

// ---- connection to the pet daemon (reconnects; the pet may start later or restart) ----
let closed = false;
function pushToClaude(msg) {
  send({ jsonrpc: '2.0', method: 'notifications/claude/channel', params: { content: msg.text, meta: { source_user: 'desktop_pet', message_id: String(msg.id) } } });
}

function connect() {
  if (closed) return;
  const info = C.readDaemon();
  if (!info) return setTimeout(connect, 2000);
  const q = new URLSearchParams({ session_id: SESSION_ID, pid: String(PID), cwd: CWD }).toString();
  const req = http.request({ host: '127.0.0.1', port: info.port, path: '/channel?' + q, method: 'GET', headers: { 'x-pet-token': info.token || '', accept: 'text/event-stream' } }, (res) => {
    if (res.statusCode !== 200) { res.resume(); return setTimeout(connect, 3000); }
    let b = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      b += chunk;
      let idx;
      while ((idx = b.indexOf('\n\n')) >= 0) {
        const block = b.slice(0, idx); b = b.slice(idx + 2);
        let ev = 'message'; let data = '';
        for (const l of block.split('\n')) {
          if (l.startsWith('event:')) ev = l.slice(6).trim();
          else if (l.startsWith('data:')) data += l.slice(5).trim();
        }
        if (ev === 'message' && data) {
          try {
            const msg = JSON.parse(data);
            pushToClaude(msg);
            C.request('POST', '/ack', { id: msg.id }).catch(() => {});
          } catch (_) {}
        }
      }
    });
    res.on('end', () => setTimeout(connect, 2000));
    res.on('error', () => setTimeout(connect, 2000));
  });
  req.on('error', () => setTimeout(connect, 2000));
  req.end();
}
connect();
