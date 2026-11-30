'use strict';
// The pet comments on what happens: Claude events (error streaks, many edited files ...) and - on Windows - on WHICH app you are using
// (browser, editor, game, messenger ...) and for how long. Only the process name is looked at, never window titles or screen content.
// Pure logic, rate limited so it never becomes annoying.
const CATS = {
  browser: /^(chrome|msedge|firefox|opera|opera_gx|brave|vivaldi|yandex|browser|arc|iexplore)$/i,
  editor: /^(code|code - insiders|cursor|windsurf|devenv|idea64|pycharm64|webstorm64|rider64|clion64|goland64|sublime_text|notepad\+\+|notepad|zed|atom|vim|gvim|nvim-qt)$/i,
  terminal: /^(windowsterminal|wt|powershell|pwsh|cmd|conhost|mintty|alacritty|wezterm-gui|kitty|tabby|hyper|bash|git-bash)$/i,
  messenger: /^(telegram|discord|whatsapp|slack|teams|ms-teams|viber|signal|skype|element|zoom|max)$/i,
  video: /^(vlc|mpc-hc|mpc-hc64|mpc-be|mpc-be64|potplayermini64|potplayer64|wmplayer|kinopoisk|mpv|netflix|smplayer)$/i,
  music: /^(spotify|yandexmusic|applemusic|foobar2000|aimp|winamp|itunes|deezer|vk music|musicbee)$/i,
  game: /^(steam|steamwebhelper|epicgameslauncher|dota2|cs2|csgo|valorant|valorant-win64-shipping|leagueclient|league of legends|genshinimpact|robloxplayerbeta|fortniteclient-win64-shipping|minecraft|minecraftlauncher|javaw|wow|battle\.net|gta5|rdr2|eldenring|witcher3)$/i,
  office: /^(winword|excel|powerpnt|onenote|acrord32|acrobat|soffice|libreoffice|outlook|notion|obsidian)$/i,
  design: /^(figma|photoshop|illustrator|blender|gimp|krita|inkscape|aseprite|afterfx|premiere|davinciresolve|canva)$/i,
};
const IGNORE = /^(explorer|electron|claude|searchhost|shellexperiencehost|startmenuexperiencehost|textinputhost|lockapp|applicationframehost|dwm|taskmgr|systemsettings)$/i;
const categoryOf = (proc) => { for (const [k, re] of Object.entries(CATS)) if (re.test(proc || '')) return k; return ''; };

class Commentator {
  constructor({ lines, lang = 'en', rng = Math.random, minGapMs = 180000, perDay = 25, catCooldownMs = 25 * 60000 } = {}) {
    this.lines = lines || {}; this.lang = lang; this.rng = rng; this.minGap = minGapMs; this.perDay = perDay; this.catCd = catCooldownMs;
    this.lastAt = -Infinity; this.catAt = {}; this.day = ''; this.today = 0; this.cur = null; this.curSince = 0; this.longSent = false;
    this.fails = []; this.edits = 0; this.doneToday = false; this.moodDay = '';
  }
  setLang(l) { this.lang = l; }
  text(cat, vars) { const l = (this.lines[this.lang] || this.lines.en || {})[cat] || []; if (!l.length) return null; let t = l[Math.floor(this.rng() * l.length)]; for (const [k, v] of Object.entries(vars || {})) t = t.replace('{' + k + '}', v); return t; }
  say(cat, now, vars, force) {                                        // rate limit: global gap, per category cooldown, daily cap
    const day = new Date(now).toDateString(); if (day !== this.day) { this.day = day; this.today = 0; }
    if (!force && (now - this.lastAt < this.minGap || this.today >= this.perDay || now - (this.catAt[cat] || -Infinity) < this.catCd)) return null;
    const t = this.text(cat, vars); if (!t) return null;
    this.lastAt = now; this.catAt[cat] = now; this.today++; return { cat, text: t };
  }
  // foreground app changed (process name only)
  foreground(proc, now) {
    if (!proc || IGNORE.test(proc) || proc === this.cur) return null;
    if (this.cur === null) { this.cur = proc; this.curSince = now; return null; }                   // first app we see: nothing to compare with
    const prevCat = categoryOf(this.cur); const stayed = now - this.curSince; this.cur = proc; this.curSince = now; this.longSent = false;
    const cat = categoryOf(proc); if (!cat || cat === prevCat || stayed < 20000 || this.rng() > 0.5) return null;
    return this.say(cat, now);
  }
  // time based: long in one window, night, morning
  tick(now, hour) {
    if (this.cur && !this.longSent && now - this.curSince >= 40 * 60000) { this.longSent = true; const r = this.say('longSame', now, { m: Math.round((now - this.curSince) / 60000) }); if (r) return r; }
    const day = new Date(now).toDateString();
    if (hour >= 0 && hour < 5 && this.cur) return this.say('night', now, null);
    if (hour >= 6 && hour < 11 && this.moodDay !== day && this.cur) { this.moodDay = day; return this.say('morning', now, null, true); }
    return null;
  }
  // Claude Code events
  claude(e, now, turnSec) {
    if (e.child) return null;
    if (e.event === 'UserPromptSubmit') { this.edits = 0; this.editSent = false; }
    else if (e.event === 'PostToolUseFailure') { this.fails = this.fails.filter((t) => now - t < 10 * 60000).concat(now); if (this.fails.length >= 3) { this.fails = []; return this.say('failStreak', now, null, true); } }
    else if (e.event === 'PostToolUse') this.fails = [];
    else if (e.event === 'PreToolUse' && /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(e.tool_name || '')) { if (++this.edits >= 15 && !this.editSent) { this.editSent = true; return this.say('manyFiles', now, null, true); } }
    else if (e.event === 'Stop') {
      const day = new Date(now).toDateString();
      if (this.doneDay !== day) { this.doneDay = day; return this.say('firstDone', now, null, true); }
      if (turnSec >= 300) return this.say('longTurn', now, null);
    }
    return null;
  }
}
module.exports = { Commentator, categoryOf, CATS };
