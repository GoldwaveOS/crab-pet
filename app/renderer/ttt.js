'use strict';
(async function () {
  const K = await window.GameKit('ttt', 'gTTT'); const { T, $ } = K; const G = window.TTT;
  let board; let over; let busy; let level = 2; let humanFirst = true; let first = true;
  [[1, T.lvlEasy], [2, T.lvlNormal], [3, T.lvlHard]].forEach(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; $('level').appendChild(o); });
  try { level = Number(localStorage.getItem('pet.ttt.level')) || 2; } catch (_) {} $('level').value = String(level);
  $('level').addEventListener('change', () => { level = Number($('level').value); try { localStorage.setItem('pet.ttt.level', String(level)); } catch (_) {} });
  $('new').textContent = T.gameNew; $('lvlLabel').textContent = T.gameLevel; $('new').addEventListener('click', () => newGame());
  const cells = []; for (let i = 0; i < 9; i++) { const c = document.createElement('div'); c.className = 'tc'; c.addEventListener('click', () => human(i)); $('tb').appendChild(c); cells.push(c); }
  const render = (line) => cells.forEach((c, i) => { c.className = 'tc' + (board[i] ? ' taken' : '') + (line && line.includes(i) ? ' win' : ''); c.innerHTML = board[i] === 1 ? '<div class="tx"></div>' : board[i] === -1 ? '<div class="to"></div>' : ''; });
  function end() {
    const w = G.winner(board); if (!w && G.moves(board).length) return false;
    over = true; render(w && w.line);
    if (!w) { K.stats.d++; K.say(T.gameDraw); K.event('draw'); } else if (w.side === 1) { K.stats.w++; K.say(T.gameYouWin); K.event('userWins'); } else { K.stats.l++; K.say(T.gamePetWins); K.event('petWins'); }
    K.save({ result: !w ? 'd' : w.side === 1 ? 'w' : 'l', level }); K.showStats(); return true;
  }
  function human(i) { if (over || busy || board[i]) return; board[i] = 1; render(); if (!end()) petMove(); }
  function petMove() {
    busy = true; K.say(T.gamePetThinking); K.event('think');
    setTimeout(() => { const m = G.choose(board, -1, level); if (m >= 0) board[m] = -1; busy = false; render(); if (!end()) K.say(T.gameYourTurn.replace(' (white)', '').replace(' (белые)', '')); }, 500);
  }
  function newGame() {
    board = new Array(9).fill(0); over = false; busy = false; render();
    if (!first) humanFirst = !humanFirst; first = false; K.event('start');
    if (humanFirst) K.say(T.gameYourTurn.replace(' (white)', '').replace(' (белые)', '')); else petMove();
  }
  newGame();
})();
