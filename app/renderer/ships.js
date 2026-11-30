'use strict';
(async function () {
  const K = await window.GameKit('ships', 'gShips'); const { T, $ } = K; const S = window.Ships; const N = S.N;
  const RU = /[а-я]/i.test(T.gameNew); const L = RU ? { mine: 'Ваш флот', enemy: 'Флот краба', shuffle: 'Перемешать', yours: 'Ваш выстрел — клик по полю краба', again: 'Попал! Стреляйте ещё', sunk: 'Потопил!', miss: 'Мимо. Ход краба', petHit: 'Краб попал…', petSunk: 'Краб потопил ваш корабль', petMiss: 'Краб промахнулся. Ваш ход' }
    : { mine: 'Your fleet', enemy: "Crab's fleet", shuffle: 'Shuffle', yours: 'Your shot: click the crab\'s field', again: 'Hit! Shoot again', sunk: 'Sunk!', miss: "Miss. Crab's turn", petHit: 'The crab hits…', petSunk: 'The crab sank your ship', petMiss: 'The crab missed. Your turn' };
  $('hMine').textContent = L.mine; $('hEnemy').textContent = L.enemy; $('shuffle').textContent = L.shuffle; $('new').textContent = T.gameNew; $('lvlLabel').textContent = T.gameLevel;
  let level = 2; [[1, T.lvlEasy], [2, T.lvlNormal], [3, T.lvlHard]].forEach(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; $('level').appendChild(o); });
  try { level = Number(localStorage.getItem('pet.ships.level')) || 2; } catch (_) {} $('level').value = String(level);
  $('level').addEventListener('change', () => { level = Number($('level').value); try { localStorage.setItem('pet.ships.level', String(level)); } catch (_) {} });
  let mine; let theirs; let myMarks; let theirMarks; let turn; let over; let started;
  const mk = (el, aim) => { el.textContent = ''; const out = []; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const d = document.createElement('div'); d.className = 'sc'; if (aim) d.addEventListener('click', () => shoot(r, c)); el.appendChild(d); out.push(d); } return out; };
  const mineEl = mk($('mine'), false); const enemyEl = mk($('enemy'), true);
  function render() {
    const paint = (els, marks, fleet, showShips) => els.forEach((d, i) => {
      const m = marks[i]; let cls = 'sc'; if (showShips && fleet.grid[i] && !m) cls += ' ship';
      if (m === 1) cls += ' miss'; else if (m === 2) cls += ' hit'; else if (m === 3) cls += ' sunk';
      if (!showShips && !m && turn === 'me' && !over) cls += ' aim'; d.className = cls;
    });
    paint(mineEl, theirMarks, mine, true); paint(enemyEl, myMarks, theirs, false);
  }
  function newGame() {
    mine = S.placeFleet(); theirs = S.placeFleet(); myMarks = new Array(N * N).fill(0); theirMarks = new Array(N * N).fill(0); turn = 'me'; over = false; started = false;
    render(); K.say(L.yours); K.event('start');
  }
  function finish(win) {
    over = true; render();
    if (win) { K.stats.w++; K.say(T.gameYouWin); K.event('userWins'); } else { K.stats.l++; K.say(T.gamePetWins); K.event('petWins'); }
    K.save({ result: win ? 'w' : 'l', level }); K.showStats();
  }
  function shoot(r, c) {
    if (over || turn !== 'me' || myMarks[S.idx(r, c)]) return; started = true; $('shuffle').disabled = true;
    const res = S.shoot(theirs, myMarks, r, c);
    if (res.result === 'miss') { turn = 'pet'; render(); K.say(L.miss); setTimeout(petTurn, 700); return; }
    K.event('userCapture');                                                       // you hit the crab's ship: it flinches
    if (S.allSunk(theirs)) return finish(true);
    K.say(res.result === 'sunk' ? L.sunk : L.again); render();
  }
  function petTurn() {
    if (over) return;
    K.event('think');
    const [r, c] = S.aiShot(theirMarks, S.remainingLens(mine), level);
    const res = S.shoot(mine, theirMarks, r, c); render();
    if (res.result === 'miss') { turn = 'me'; render(); K.say(L.petMiss); return; }
    K.event('petCapture');
    if (S.allSunk(mine)) return finish(false);
    K.say(res.result === 'sunk' ? L.petSunk : L.petHit); setTimeout(petTurn, 800);
  }
  $('shuffle').addEventListener('click', () => { if (started) return; mine = S.placeFleet(); render(); });
  $('new').addEventListener('click', () => { $('shuffle').disabled = false; newGame(); });
  newGame();
})();
