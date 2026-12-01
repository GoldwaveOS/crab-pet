'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  scale: 5,               // pixel size of one sprite pixel on screen
  x: null, y: null,       // window position (null = bottom-right of primary display)
  alwaysOnTop: true,
  lang: 'auto',           // auto | en | ru | zh | hi | es | ar | fr
  chatTarget: 'code',     // where the pet's input box writes: 'code' = Claude Code session, 'chat' = new regular chat in Claude Desktop
  delivery: 'auto',       // auto = live channel, fall back to `claude -p --resume`; channel | resume
  channelAckMs: 7000,     // how long to wait for the live session to react before falling back
  sleepAfterSec: 90,
  care: true, careEveryMin: 70, longWorkSec: 300,   // break reminders (also when Claude works for 5+ minutes)
  freqRev: 1,              // bumped when the default frequencies change, see OLD_FREQ
  phrases: true,           // jokes / facts / tips in the pocket (offline)
  copyButton: true,        // the little 📋 button that appears for a few seconds after Claude answers
  pinned: false,           // the crab stays exactly where you put it: no wandering, falling, perching or following Claude's window
  commentary: true,        // the pet comments on what you do (apps, Claude events); rate limited
  multiMonitor: false,     // walk between monitors
  sitOnWindows: false,     // climb onto the title bar of the window you are working in (Windows)
  typingForAnyWork: true,  // laptop animation for any work in any chat
  hideFullscreen: false,   // hide the pet while a full-screen app (movie, game, presentation) is in front
  friends: true,           // a friend crab sometimes drops by
  friendEveryMin: [25, 50],
  summaryAt: 18,           // evening summary of the day at this hour (0 = off)
  onboarded: false,
  neverSleep: false,       // the pet never falls asleep on its own (the menu "Go to sleep" still works)
  trackCursor: true,
  trackWindows: true,
  showDoneBubble: true,
  autostart: true,
  quitWhenNoSessions: true,
  quitGraceSec: 12,
  claudeBin: 'claude',
  checkers: { w: 0, l: 0, d: 0 },   // score against the crab
  ballBest: 0,             // longest beach ball rally
  egg: true,               // easter egg: checks the title of the browser in front for one song on YouTube (Windows)
  roam: false,             // let the pet wander along the bottom of the screen on its own
  memes: true, memeMinMin: 7, memeMaxMin: 18,     // pulls a random meme out of its "pocket" every 7-18 minutes
  sound: 'important',      // off | important | all
  toast: true,             // Windows notification when a long task finishes and you are not looking at Claude
  longTaskSec: 20,         // "long task" threshold for the notification
  permAlertSec: 25,        // how long the "!" alert lasts when Claude waits for a permission and nothing else happens
  permissionFromPet: false, permissionWaitSec: 25,   // answer permission prompts with buttons on the pet (opt-in!)
  nagPermission: true, nagAfterSec: 45,   // run to the mouse and call when a permission has been waiting this long (3 times at most)
  skin: { color: 'coral', hat: 'none', glasses: 'none', extra: 'none' },
  desktopMode: true,       // Windows: live attached to the Claude Desktop window (appears/hides/follows it)
  desktopOffsetX: 0, desktopOffsetY: 0,   // where you dragged it, relative to the app window's bottom-right corner
  chatDetect: true,        // best-effort "Claude is writing" detection in the regular chat (UI Automation)
  chatStopRegex: '',       // custom regex for the Stop button's name (empty = built-in en/ru)
  desktopFallbackSec: 8,   // if Claude Desktop is not found within this time, behave like a normal floating pet
};

// The saved file holds every key, so an old default in it is not the user's choice: drop it once and let the new default apply.
const OLD_FREQ = { careEveryMin: 45, longWorkSec: 120, friendEveryMin: [45, 90], memeMinMin: 12, memeMaxMin: 30 };

class Config {
  constructor(home) { this.file = path.join(home, 'config.json'); this.data = Object.assign({}, DEFAULTS); this.load(); }
  load() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!saved.freqRev) for (const [k, old] of Object.entries(OLD_FREQ)) if (JSON.stringify(saved[k]) === JSON.stringify(old)) delete saved[k];
      Object.assign(this.data, saved);
    } catch (_) {}
    return this;
  }
  get(k) { return this.data[k]; }
  set(k, v) { this.data[k] = v; this.save(); }
  save() {
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); } catch (_) {}
  }
}
module.exports = { Config, DEFAULTS };
