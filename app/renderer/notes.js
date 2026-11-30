'use strict';
(async function () {
  const A = await window.api.assets(); const T = A.strings; const $ = (id) => document.getElementById(id);
  document.body.dir = A.lang === 'ar' ? 'rtl' : 'ltr';
  $('title').textContent = T.notesTitle; $('t').placeholder = T.notesPlaceholder; $('add').textContent = T.notesAdd;
  $('x').addEventListener('click', () => window.api.notesClose()); window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.api.notesClose(); });
  for (const [v, k] of [[0, 'remNone'], [5, 'rem5'], [15, 'rem15'], [30, 'rem30'], [60, 'rem60'], [120, 'rem120'], [-1, 'remTomorrow']]) { const o = document.createElement('option'); o.value = v; o.textContent = T[k]; $('r').appendChild(o); }
  const fmt = (ms) => new Date(ms).toLocaleString(A.lang === 'en' ? 'en-GB' : A.lang, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  function render(list) {
    const el = $('list'); el.textContent = '';
    if (!list.length) { const d = document.createElement('div'); d.id = 'empty'; d.textContent = T.notesEmpty; el.appendChild(d); return; }
    for (const n of list) {
      const d = document.createElement('div'); d.className = 'n' + (n.done ? ' done' : '') + (n.fired ? ' fired' : '');
      const c = document.createElement('input'); c.type = 'checkbox'; c.checked = n.done; c.addEventListener('change', async () => render(await window.api.notesDone(n.id)));
      const t = document.createElement('span'); t.className = 'tx'; t.textContent = n.text;
      const due = document.createElement('span'); due.className = 'due'; due.textContent = n.due ? '⏰ ' + fmt(n.due) : '';
      const x = document.createElement('button'); x.textContent = '×'; x.addEventListener('click', async () => render(await window.api.notesDel(n.id)));
      d.append(c, t, due, x); el.appendChild(d);
    }
  }
  $('f').addEventListener('submit', async (e) => { e.preventDefault(); const t = $('t').value.trim(); if (!t) return; $('t').value = ''; render(await window.api.notesAdd(t, Number($('r').value))); $('r').value = '0'; });
  render(await window.api.notesList()); $('t').focus();
})();
