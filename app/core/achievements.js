'use strict';
// Collectible badges (no levels / growth): unlocked by milestones. Pure logic; main.js stores the data and shows the toast.
const DEFS = [
  { id: 'first_task', icon: '🥇', name: { ru: 'Первая задача', en: 'First task' }, desc: { ru: 'Claude закончил первую задачу при мне', en: 'Claude finished a first task with me watching' }, test: (c) => c.tasks >= 1 },
  { id: 'ten_a_day', icon: '🔟', name: { ru: 'Десятка за день', en: 'Ten in a day' }, desc: { ru: '10 задач Claude за один день', en: '10 Claude tasks in one day' }, test: (c, x) => x.todayTasks >= 10 },
  { id: 'streak_7', icon: '🔥', name: { ru: 'Неделя подряд', en: 'Seven-day streak' }, desc: { ru: 'Задачи Claude 7 дней подряд', en: 'Claude tasks 7 days in a row' }, test: (c, x) => x.streak >= 7 },
  { id: 'tasks_100', icon: '💯', name: { ru: 'Сотня', en: 'A hundred' }, desc: { ru: '100 задач Claude всего', en: '100 Claude tasks in total' }, test: (c) => c.tasks >= 100 },
  { id: 'pomodoro_5', icon: '🍅', name: { ru: 'Помидорный день', en: 'Tomato day' }, desc: { ru: '5 помодоро-блоков', en: '5 pomodoro blocks' }, test: (c) => c.pomos >= 5 },
  { id: 'chess_win', icon: '♟', name: { ru: 'Шах и мат', en: 'Checkmate' }, desc: { ru: 'Победа над крабом в шахматах', en: 'Beat the crab at chess' }, test: (c) => c.chessWin >= 1 },
  { id: 'chess_hard', icon: '👑', name: { ru: 'Гроссмейстер', en: 'Grandmaster' }, desc: { ru: 'Победа в шахматах на сложном уровне', en: 'Win at chess on hard' }, test: (c) => c.chessHard >= 1 },
  { id: 'ttt_hard_draw', icon: '🤝', name: { ru: 'Ничья с неуязвимым', en: 'Draw with the invincible' }, desc: { ru: 'Ничья в крестики-нолики на сложном', en: 'Draw at tic-tac-toe on hard' }, test: (c) => c.tttHardDraw >= 1 },
  { id: 'ships_win', icon: '⚓', name: { ru: 'Морской волк', en: 'Sea wolf' }, desc: { ru: 'Победа в морском бое', en: 'Win at battleship' }, test: (c) => c.shipsWin >= 1 },
  { id: 'snake_20', icon: '🐍', name: { ru: 'Змеелов', en: 'Snake charmer' }, desc: { ru: '20 очков в змейке', en: '20 points in snake' }, test: (c) => c.snakeBest >= 20 },
  { id: 'memes_10', icon: '😂', name: { ru: 'Мемный карман', en: 'Meme pocket' }, desc: { ru: '10 мемов и шуток из кармана', en: '10 memes and jokes from the pocket' }, test: (c) => c.memes >= 10 },
  { id: 'notes_5', icon: '📝', name: { ru: 'Организованный', en: 'Organised' }, desc: { ru: '5 заметок', en: '5 notes' }, test: (c) => c.notes >= 5 },
  { id: 'friend', icon: '🦀', name: { ru: 'Друг в гостях', en: 'Friend visit' }, desc: { ru: 'К питомцу пришёл друг-краб', en: 'A friend crab dropped by' }, test: (c) => c.friends >= 1 },
  { id: 'night_owl', icon: '🦉', name: { ru: 'Сова', en: 'Night owl' }, desc: { ru: 'Задача Claude закончилась ночью', en: 'A Claude task finished at night' }, test: (c) => c.night >= 1 },
];
for (const [code, l] of Object.entries(require('./locales').LOCALES)) for (const d of DEFS) { const text = l.achievements[d.id]; if (text) { d.name[code] = text[0]; d.desc[code] = text[1]; } }
const COUNTERS = ['tasks', 'pomos', 'chessWin', 'chessHard', 'tttHardDraw', 'shipsWin', 'snakeBest', 'memes', 'notes', 'friends', 'night'];

class Achievements {
  constructor(data) { this.data = Object.assign({ unlocked: {}, counters: {} }, data || {}); for (const k of COUNTERS) this.data.counters[k] = this.data.counters[k] || 0; }
  bump(k, n = 1) { this.data.counters[k] = (this.data.counters[k] || 0) + n; }
  max(k, v) { if (v > (this.data.counters[k] || 0)) this.data.counters[k] = v; }
  // game result: {game, result: 'w'|'l'|'d', level, score}
  game(g) {
    if (!g) return;
    if (g.game === 'chess' && g.result === 'w') { this.bump('chessWin'); if (g.level === 3) this.bump('chessHard'); }
    if (g.game === 'ttt' && g.result === 'd' && g.level === 3) this.bump('tttHardDraw');
    if (g.game === 'ships' && g.result === 'w') this.bump('shipsWin');
    if (g.game === 'snake') this.max('snakeBest', g.score | 0);
  }
  // x: {todayTasks, streak}. Returns the newly unlocked definitions.
  evaluate(x, now = Date.now()) {
    const out = [];
    for (const d of DEFS) if (!this.data.unlocked[d.id] && d.test(this.data.counters, x || {})) { this.data.unlocked[d.id] = now; out.push(d); }
    return out;
  }
  list() { return DEFS.map((d) => ({ id: d.id, icon: d.icon, name: d.name, desc: d.desc, unlocked: this.data.unlocked[d.id] || 0 })); }
}
// consecutive days (ending today or yesterday) with at least one task. days: {'YYYY-MM-DD': {tasks}}
function streakOf(days, todayKey) {
  let n = 0; const d = new Date(todayKey + 'T12:00:00'); const key = (dt) => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  if (!(days[key(d)] && days[key(d)].tasks > 0)) d.setDate(d.getDate() - 1);
  while (days[key(d)] && days[key(d)].tasks > 0) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
module.exports = { Achievements, DEFS, streakOf };
