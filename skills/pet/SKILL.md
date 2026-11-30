---
name: pet
description: Control the Crab Pet desktop companion (show, hide, sleep, wake, say something, play an animation, check status or start it). Use when the user asks about their desktop pet / crab / Crab Pet, or wants to configure it.
---

# Crab Pet control

Crab Pet is the animated crab that lives on the user's desktop. It is driven automatically by hooks, so
you normally do **not** need to do anything. Use this skill only when the user explicitly asks.

Run the control script with Bash (`${CLAUDE_PLUGIN_ROOT}` is the plugin directory):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/petctl.js" <command>
```

| Command | Effect |
|---|---|
| `status` | Current animation state, known sessions, connected channels |
| `start` | Launch the pet if it is not running (first run installs Electron) |
| `show` / `hide` | Show or hide the pet window |
| `chat` | Open the pet's chat box |
| `sleep` / `wake` | Put the pet to sleep / wake it up |
| `say <text>` | Show a speech bubble (keep it under ~120 characters) |
| `emote <state> [seconds]` | Play `idle` `thinking` `typing` `reading` `happy` `error` `sleeping` `alert` |
| `autostart on` / `off` | (Windows) start the pet with Windows so it is ready when Claude Desktop opens |
| `uia-dump` | (Windows) diagnostics: buttons the regular-chat detector sees in Claude Desktop |
| `meme` | Pull a random meme out of the pet's pocket now |
| `timer <minutes>` / `timer cancel` | Reminder with a bell |
| `doctor` | One-screen health check (node, electron, hooks, claude binary, Desktop detection) |
| `hooks on` / `off` | Register hooks directly in `~/.claude/settings.json` (always runs this folder) |
| `quit` | Close the pet (it starts again with the next Claude Code session) |

The MCP tools `pet_say` and `pet_emote` do the same without a shell. Use them sparingly: a bubble for something
genuinely noteworthy, never for every step.

Messages typed into the pet's input box arrive in this session as `<channel source="pet" ...>` events when Claude
Code was started with `--channels plugin:crab-pet@crab-pet-marketplace` (or the development flag). Treat them as
normal user prompts; your final answer is shown in the pet's dialog automatically, so keep it short.

Settings live in `~/.claude-pet/config.json` (size, language, delivery mode, sleep delay, tracking options).
Custom animations go in `~/.claude-pet/animations/*.json` - see `docs/ANIMATIONS.md`.
