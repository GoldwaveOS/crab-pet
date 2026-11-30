'use strict';
(async function () {
  const K = await window.GameKit('chess', 'gChess'); const { T, $ } = K; const C = window.Chess; const CELL = 52;
  const RU = /[а-я]/i.test(T.gameNew);
  const L = RU ? { turn: 'Ваш ход (белые)', check: 'Шах! Ваш ход', pet: 'Краб думает…', mate: 'Мат! Вы победили 🎉', matedYou: 'Вам мат. Краб победил!', stale: 'Пат: ничья', d50: 'Ничья по правилу 50 ходов', ins: 'Ничья: мало фигур', petCheck: 'Краб объявил шах' }
    : { turn: 'Your move (white)', check: 'Check! Your move', pet: 'The crab is thinking…', mate: 'Checkmate! You win 🎉', matedYou: 'Checkmate. The crab wins!', stale: 'Stalemate: draw', d50: 'Draw by the 50-move rule', ins: 'Draw: not enough pieces', petCheck: 'The crab gives check' };
  const G = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };           // filled glyphs for both colours, tinted by CSS
  let s; let sel = -1; let last = []; let busy = false; let over = false; let level = 2; let moves = [];
  [[1, T.lvlEasy], [2, T.lvlNormal], [3, T.lvlHard]].forEach(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; $('level').appendChild(o); });
  try { level = Number(localStorage.getItem('pet.chess.level')) || 2; } catch (_) {} $('level').value = String(level);
  $('level').addEventListener('change', () => { level = Number($('level').value); try { localStorage.setItem('pet.chess.level', String(level)); } catch (_) {} });
  $('new').textContent = T.gameNew; $('lvlLabel').textContent = T.gameLevel; $('new').addEventListener('click', () => newGame());
  const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));

  function render() {
    const b = $('board'); b.textContent = '';
    const dest = new Map(); if (sel >= 0) for (const m of moves) if (m.from === sel) dest.set(m.to, m);
    const kingChk = C.inCheck(s) ? C.kingSq(s.b, s.turn) : -1;
    for (let i = 0; i < 64; i++) {
      const r = i >> 3; const c = i & 7; const d = document.createElement('div'); d.className = 'sq ' + ((r + c) % 2 ? 'd' : 'l'); d.style.left = c * CELL + 'px'; d.style.top = r * CELL + 'px'; d.dataset.i = i;
      if (last.includes(i)) d.classList.add('last'); if (i === sel) d.classList.add('sel'); if (i === kingChk) d.classList.add('chk');
      if (dest.has(i)) { d.classList.add(s.b[i] || dest.get(i).ep ? 'cap' : 'dest'); }
      if (s.b[i]) { const g = document.createElement('span'); g.className = 'cg ' + (C.isW(s.b[i]) ? 'w' : 'b'); g.textContent = G[s.b[i].toUpperCase()]; d.appendChild(g); }
      b.appendChild(d);
    }
  }
  function finish() {
    const st = C.status(s); moves = C.legal(s); render();
    if (st === 'playing') { K.say(s.turn === 'w' ? (C.inCheck(s) ? L.check : L.turn) : L.pet, C.inCheck(s)); return false; }
    over = true;
    if (st === 'checkmate') { if (s.turn === 'b') { K.stats.w++; K.say(L.mate); K.event('userWins'); } else { K.stats.l++; K.say(L.matedYou); K.event('petWins'); } }
    else { K.stats.d++; K.say(st === 'stalemate' ? L.stale : st === 'draw50' ? L.d50 : L.ins); K.event('draw'); }
    K.save({ result: st === 'checkmate' ? (s.turn === 'b' ? 'w' : 'l') : 'd', level }); K.showStats(); return true;
  }
  function play(m) {
    const capture = !!(s.b[m.to] || m.ep); const mine = s.turn === 'w'; s = C.apply(s, m); last = [m.from, m.to]; sel = -1;
    if (capture) K.event(mine ? 'userCapture' : 'petCapture');
    if (!finish() && s.turn === 'b') petMove();
  }
  function petMove() {
    busy = true; K.event('think');
    setTimeout(() => { const m = C.chooseMove(s, level); busy = false; if (m) play(m); }, 450);
  }
  $('board').addEventListener('click', (e) => {
    if (busy || over || s.turn !== 'w') return; const t = e.target.closest('.sq'); if (!t) return; const i = Number(t.dataset.i);
    if (sel >= 0) {
      const cands = moves.filter((m) => m.from === sel && m.to === i);
      if (cands.length > 1) return askPromotion(cands);                       // pawn reaches the last rank
      if (cands.length === 1) return play(cands[0]);
    }
    sel = moves.some((m) => m.from === i) ? i : -1; render();
  });
  function askPromotion(cands) {
    const p = $('promo'); p.textContent = ''; p.hidden = false;
    for (const m of cands) { const b = document.createElement('button'); b.textContent = G[m.promo]; b.addEventListener('click', () => { p.hidden = true; play(m); }); p.appendChild(b); }
  }
  function newGame() { s = C.start(); sel = -1; last = []; over = false; busy = false; $('promo').hidden = true; moves = C.legal(s); render(); K.say(L.turn); K.event('start'); }
  newGame();
})();
