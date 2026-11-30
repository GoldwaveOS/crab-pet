# Architecture

```
Claude Code ──hooks──▶ scripts/hook.js ──HTTP 127.0.0.1 + token──▶ ┌────────────────────────────┐
     ▲   (stdin JSON)                                              │ Pet daemon = Electron app  │
     │                                                             │  core/brain.js   state     │
     │  notifications/claude/channel                               │  core/server.js  HTTP      │
     └────────── server/mcp.js (stdio MCP, 1 per session) ◀─SSE────│  renderer/*      pixels    │
                                                                   └────────────────────────────┘
```

| Part | File | Role |
|---|---|---|
| Manifest | `.claude-plugin/plugin.json` | declares the MCP server `pet` and binds it as a **channel** |
| Marketplace | `.claude-plugin/marketplace.json` | lets `/plugin marketplace add` install this repo |
| Hooks | `hooks/hooks.json` → `scripts/hook.js` | SessionStart/End, UserPromptSubmit, Pre/PostToolUse(+Failure), PermissionRequest, Notification, Subagent*, PreCompact, Stop(+Failure) |
| Launcher | `scripts/common.js`, `scripts/bootstrap.js` | first run: `npm i electron` into `${CLAUDE_PLUGIN_DATA}`, then start the pet detached |
| MCP / channel | `server/mcp.js` | zero-dependency stdio MCP: pushes pet messages **into the live session**; tools `pet_say`, `pet_emote` |
| Skill | `skills/pet/SKILL.md` | `/crab-pet:pet` control commands (`scripts/petctl.js`) |
| Brain | `app/core/brain.js` | pure state machine, unit-tested |
| Daemon | `app/core/server.js` | local HTTP API, session registry, delivery of user messages |
| UI | `app/main.js`, `app/renderer/*` | transparent always-on-top window, drag, click-through, chat box |
| Windows watchers | `app/core/winwatch.js`, `app/core/ps/*.ps1` | PowerShell + user32: Claude Desktop window presence/position (pet attaches to it), foreground-window glance (process name + rectangle only), optional UI Automation "Stop button visible" = Claude is writing in the regular chat |
| Behaviour | `app/core/roam.js` | pure planner: fidgets, walking, hopping, falling to the floor |
| Memes | `app/core/memes.js`, `renderer/meme.*` | imgflip list + own pictures, cached, host allow-list, pocket scene in `main.js` |
| Games | `app/core/{checkers,ttt,ships,snake}.js`, `renderer/*.html` | pure rules + AI, separate windows, results go to the pet |
| Permissions | `scripts/hook.js` -> `/permission` -> pet card | opt-in: PermissionRequest hook waits for Allow/Deny from the pet, otherwise normal dialog |
| Anchor | `app/core/anchor.js` | pure geometry: where the pet sits on the app window, drag offset, visibility rules |

## Lifecycle
* **Start**: first `SessionStart` hook finds no daemon → launches Electron (or installs it first). `daemon.json` (port, token) is written to `~/.claude-pet/`.
* **Stop**: pet quits `quitGraceSec` after the last session ends (SessionEnd, MCP connection dropped, or its Claude process died).

## Talking to Claude: delivery order
1. **Live channel** (`claude/channel`): message is pushed into the running interactive session (needs `--channels` / `--dangerously-load-development-channels`, research preview).
2. If no hook activity from that session within `channelAckMs` (channel not enabled) → **fallback** `claude -p --resume <session_id>` in the session's cwd (prompt via stdin). The reply appears in the pet dialog; the open terminal shows it after `/resume`.
3. Answer text comes from the `Stop` hook's `last_assistant_message` (channel) or the JSON result (fallback).

## Security
* Server binds to `127.0.0.1`, every route except `/ping` needs the random per-launch token (stored in `~/.claude-pet/daemon.json`), requests carrying an `Origin` header (any browser page) are rejected.
* Hook payloads are reduced before leaving the hook: no file contents, no window titles; assistant text is only forwarded on `Stop` to the local pet.
* The foreground-window watcher reads process name and rectangle only.
