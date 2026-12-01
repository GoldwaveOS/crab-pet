# 🦀 Crab Pet

**English** · [Русский](README.ru.md)

> **Unofficial fan project.** Not affiliated with, endorsed or sponsored by Anthropic. "Claude" and "Claude Code" are
> Anthropic's names. The crab's look is inspired by the Claude Code mascot; the rights to that character belong to its
> owner, and this repository's MIT license grants no rights to it.

An animated pixel crab with square eyes for **Windows**: it lives on top of your windows next to Claude, reacts to what
Claude Code is doing, lets you write to Claude from a small input box, and otherwise just keeps you company. It is a
Claude Code plugin (hooks, an MCP channel and a skill) plus a desktop app, not a separate chat client.

<p align="center"><img src="docs/screenshot.png" alt="Crab Pet: idle, happy, typing on a laptop, asking for permission" width="720"></p>

## What works on which plan

| | With Claude Code | Free plan / regular chat |
|---|:---:|:---:|
| Games, looks, memes, timers, notes, achievements | yes | yes |
| Follows the Claude Desktop window | yes | yes |
| Types while Claude is writing | yes | experimental |
| Reactions to edits, commands and errors; task summary; "victory after a struggle" | yes | no |
| Calls you when a permission request waits; *Allow* and *Deny* buttons | yes | no |
| A message typed in the crab's box | is sent to the session | is pasted into the open chat |

## Install (Windows 10 / 11)

1. Download the repository archive (**Code → Download ZIP**) or a build from **Releases**, and extract it.
2. Double-click `Install.cmd`. The files are not signed, so Windows may warn you: click *Run* in *Open File – Security
   Warning*, or *More info → Run anyway* in the SmartScreen window. You can read `install.ps1` first.
3. The installer adds Node.js if it is missing (through winget), copies the pet to `%USERPROFILE%\crab-pet`, registers
   Claude Code hooks in `~/.claude/settings.json` (a `.bak` copy is made) and starts the crab. The first start downloads
   Electron (about 160 MB), so give it a minute.
4. Without Claude Code, answer `y` to "Start the pet automatically when Windows starts?", otherwise nothing starts the
   crab after a reboot.
5. With Claude Code, fully restart Claude Desktop (including its tray icon) and start a local session.

### Install as a Claude Code plugin

Requires [Claude Code](https://code.claude.com) and Node.js 22.12+.

```
/plugin marketplace add GoldwaveOS/crab-pet
/plugin install crab-pet@crab-pet-marketplace
```

Restart Claude Code. On the first session start the plugin downloads Electron into
`%USERPROFILE%\.claude\plugins\data\…` and launches the pet. After that it starts with your session and quits when the
last session ends. To try it without installing: `claude --plugin-dir C:\path\to\crab-pet`.

### Uninstall

```powershell
node "$HOME\crab-pet\scripts\petctl.js" autostart off
```

```powershell
node "$HOME\crab-pet\scripts\petctl.js" hooks off
```

```powershell
node "$HOME\crab-pet\scripts\petctl.js" quit
```

Then delete `%USERPROFILE%\crab-pet`. Settings and history stay in `%USERPROFILE%\.claude-pet`.

## What it does

| What happens in Claude Code | What the crab does |
|---|---|
| Nothing | **Idles**: small movements, blinking, eyes follow the cursor |
| You send a prompt | **Reads**: its eyes run along the text |
| The model is thinking | **Thinks**, with "…" above its head |
| File edits and commands (`Edit`, `Write`, `Bash`…) | **Types**: takes out a laptop and sits down to it |
| Reading and searching (`Read`, `Grep`, `WebFetch`…) | **Reads**: leafs through a page |
| A task is finished | Is **happy**: a jump, sparks and a heart |
| A tool error or failure | Is **upset**: crossed eyes, "!" and a drop of sweat |
| A permission is needed or Claude waits for you | **Calls** you: "!" and a speech bubble |
| 90 seconds of silence | **Sleeps** |

Drag it with the mouse; click it to open the input box; right-click for the menu. It glances at a window when you switch
to it and reads along while you type in its box. Clicks on the transparent parts of its window go through.

## Where messages go

Right-click → **Send messages to**.

### Claude Code

The crab picks the most recent local Claude Code chat by itself:

* you start a new local chat: it connects to it and says "Connected to …";
* you do not: it connects to the latest chat on disk (`~/.claude/projects`); write in an older chat and it switches there;
* you have no Claude Code chats yet: the first message creates one in `~/.claude-pet/pet-chat`.

It sends with the same `claude.exe` that started your session. A chat with no messages at all cannot be continued from
outside.

**Live channel.** To deliver messages straight into the running interactive session (Claude Code channels, a research
preview), start it like this:

```
claude --dangerously-load-development-channels plugin:crab-pet@crab-pet-marketplace
```

Confirm the warning once. On Team and Enterprise plans channels must be allowed by the `channelsEnabled` policy. Without
the channel, after 7 seconds (`channelAckMs`) the message goes through `claude -p --resume` into the same chat: the
reply shows in the crab's window, and in an open terminal after `/resume`. Tool permissions are not asked in this mode.

### Regular chat

What you type in the crab's box is **pasted into the chat open in Claude Desktop**: the crab brings the Claude window to
the front and presses Ctrl+V only. **You press Enter**; the program never sends a message itself. It does not read your
conversations or chat list. The clipboard is restored after pasting (text and pictures, not copied files). If another
Claude tab is open (Code, for example), the text lands in its input box, so look before you press Enter.

With no Claude window (closed or in the tray) a new chat opens through the `claude://claude.ai/new?q=…` link. If Claude
cannot be brought to the front, the text stays in the clipboard for you to paste. Claude Code is not needed for this.

## Claude Desktop

The crab appears when Claude Desktop is open, hides when the app is closed or minimised, and follows its window. Drag it
where you like and it remembers the spot. Turn this off in the menu (*Behaviour → Attach to Claude Desktop*) or with
`"desktopMode": false`.

* In the **Code** tab with a local session the crab gets everything through hooks: thinking, edits, errors, permission
  requests.
* In the **regular chat** there are no hooks. As an experiment the crab notices that Claude is writing (by the stop
  button, through Windows UI Automation): it types while the answer streams and celebrates afterwards.

If it does not react to regular chat replies, run `node scripts/petctl.js uia-learn` and follow the prompts; `uia-dump`
shows which buttons it can see. Start with Windows: `node scripts/petctl.js autostart on` (`off` to disable).

## Games

Right-click → **Games**: **chess** (full rules), **tic-tac-toe** (unbeatable on hard), **battleship** and **snake**.
Three difficulty levels; scores are kept.

**Beach ball** (same menu, or `petctl ball`): a ball appears on the floor next to the crab. Grab it with the mouse and
throw it; the crab runs underneath and hits it back with its claw. Hits in a row are counted, your record is kept, and
every hit sends the ball further. Right-click the ball to put it away; it also leaves after 90 idle seconds or when
Claude asks for permission.

## Looks

Right-click → **Look**: 9 colours, hats (cap, party hat, top hat, crown, wizard hat, cat ears), glasses and accessories
(bow tie, scarf, blush, moustache). Everything moves with the animations. Add your own items in
`~/.claude-pet/cosmetics.json`.

## Behaviour

Right-click → **Behaviour**:

* **Wander around the desktop**: walks sideways along the bottom of the screen, hops, and falls to the floor if dropped.
* **Walk between monitors** and **Sit on windows**: drop the crab onto the top edge of a window, or above it: with
  wandering on, it lands on the first window it meets while falling.
* Alive even when it stays put: it yawns, looks around, waves and dances.
* **Memes from the pocket** every 7–18 minutes: pictures from imgflip's public list and your own from
  `~/.claude-pet/my-memes/`.
* **Jokes and tips from the pocket** (about 30 per language, offline).
* **Break reminders** every 70 minutes, and when Claude has been working for more than 5 minutes.
* **A friend crab drops by**.
* **Comment on what I am doing**: it notices which program you are in (by program name only).
* **Sounds** and a **Windows notification** when a long task (20 seconds or more) ends while you are elsewhere.
* **Call me when Claude waits for a permission** (on): after 45 seconds without an answer, while you are not in Claude,
  the crab runs to your cursor, calls you and goes back, three times at most. If you visited Claude or a terminal after
  the request, it stays quiet: Claude Code does not report the click on *Allow*, so the command may already be running.
* **Answer permission prompts with buttons** (off): a card above the crab shows the command with *Allow*, *Deny* and
  *In Claude*. No answer in 25 seconds and the normal Claude dialog appears. **Read the command before you click.**
  Claude's plans and questions are never answered this way.
* **Hide in full-screen apps**.
* **Never fall asleep**.

### Also

* **Task summary**: after Claude answers, a bubble with the duration, files, commands and errors.
* **Victory after a struggle**: the same command or edit failed at least three times and then worked: a crown, confetti
  and the number of the attempt that did it.
* **Timer**: Pomodoro 25/5, focus 50/10, remind me in a few minutes.
* **Sticky notes** with reminders (menu, or `petctl note 15 call mum`).
* **Summary of today** at 18:00 or from the menu.
* **Achievements**, a badge collection.
* **Call the pet** (menu or `petctl call`): it runs to your cursor.
* **Pin in place**: the crab stays where you put it.
* A copy-last-answer button appears for 12 seconds after an answer.
* Interface languages: English, Russian, Chinese, Hindi, Spanish, Arabic and French (*Language* in the menu; auto
  follows Windows). The newer five were translated by Claude and not checked by native speakers: fixes are welcome in
  `app/locales/`. In the regular chat, reply detection knows the English and Russian buttons; for another Claude Desktop
  language run `node scripts/petctl.js uia-learn`.
* The input box history survives restarts.

## Control and settings

* The `/crab-pet:pet` skill, or `node scripts/petctl.js status|show|hide|sleep|say <text>|emote <state>|quit`.
* MCP tools `pet_say` and `pet_emote`: Claude can show a bubble or play an animation.
* Settings in `~/.claude-pet/config.json`: `scale` (3–6), `lang` (`auto|en|ru|zh|hi|es|ar|fr`), `chatTarget` (`code|chat`), `delivery`
  (`auto|channel|resume`), `sleepAfterSec`, `trackCursor`, `trackWindows`, `alwaysOnTop`, `autostart`,
  `quitWhenNoSessions`, `showDoneBubble`, `desktopMode`, `chatDetect`, `chatStopRegex`, `nagPermission`, `nagAfterSec`.
* New animations are plain JSON files, no code: [docs/ANIMATIONS.md](docs/ANIMATIONS.md) (in Russian). Your own crab:
  `~/.claude-pet/sprite.json`, same structure as `app/sprites/crab.json`.
* How the plugin works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Privacy and security

* The pet's local server listens on `127.0.0.1` only, needs a random per-launch token and rejects browser requests.
* From hooks the crab receives a short summary (tool name, up to 80 characters of a path or command, no file contents)
  and Claude's final answer; this stays on your computer. With the permission buttons on, it also receives the text of the
  requested command.
* Of other programs it reads only the process name and window position, with one exception: it checks the title of the
  **browser** window in front for one phrase. The title is compared on your computer and not stored or passed on. The
  check is on by default; *Behaviour → Browser title check* turns it off. To notice a reply in the regular chat it looks
  for the stop button in Claude Desktop through Windows UI Automation.
* Network use: the one-time Electron download and, if memes are on, pictures from imgflip. No telemetry. Messages you
  write to Claude reach Claude the usual way.
* Answering permission requests from the crab is off by default.

## Troubleshooting

`node scripts/petctl.js doctor` shows on one screen what works and what does not. Include its output when you report a
problem.

* The crab did not appear: check `~/.claude-pet/pet.log` and make sure `node` and `npm` are on PATH. Start it by hand:
  `node scripts/petctl.js start`.
* If Claude Desktop runs hooks from a stale copy of the plugin, point them at the live folder:
  `node scripts/petctl.js hooks on` (`hooks off` to undo).
* A message did not use the channel: Claude Code was started without the channel flag.

## Development

```
node tests/run.js
node tests/games.js
claude plugin validate .
```

## Limitations

* Built and tried on Windows only.
* Claude Code channels are a research preview and may change.
* Claude Desktop updates may break reply detection and pasting in the regular chat.

## License

[MIT](LICENSE) for the code. See the note about the character at the top.

## Support

Found a bug? Write to [goldyyos.wave@gmail.com](mailto:goldyyos.wave@gmail.com).
