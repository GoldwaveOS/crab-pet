'use strict';
(async function () {
  const A = await window.api.assets(); const T = A.strings; const $ = (id) => document.getElementById(id); const lang = A.lang;
  document.body.dir = lang === 'ar' ? 'rtl' : 'ltr';
  $('title').textContent = T.achTitle; $('x').addEventListener('click', () => window.api.achClose()); window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.api.achClose(); });
  const list = await window.api.achList(); const got = list.filter((a) => a.unlocked).length; $('stats').textContent = got + ' / ' + list.length;
  const el = $('list');
  for (const a of list.sort((x, y) => (y.unlocked ? 1 : 0) - (x.unlocked ? 1 : 0))) {
    const d = document.createElement('div'); d.className = 'n'; d.style.opacity = a.unlocked ? '1' : '.45';
    const ic = document.createElement('span'); ic.style.fontSize = '26px'; ic.textContent = a.unlocked ? a.icon : '🔒';
    const box = document.createElement('div'); box.style.flex = '1';
    const n = document.createElement('div'); n.style.fontWeight = '700'; n.textContent = a.name[lang] || a.name.en; const s = document.createElement('div'); s.style.fontSize = '12px'; s.style.color = '#9a8f87'; s.textContent = a.desc[lang] || a.desc.en;
    box.append(n, s); d.append(ic, box); el.appendChild(d);
  }
})();
