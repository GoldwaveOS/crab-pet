'use strict';
(async function () {
  const $ = (id) => document.getElementById(id);
  const log = $('log'); const input = $('in'); const status = $('status');
  const A = await window.api.assets();
  input.placeholder = A.strings.placeholder;
  $('where').textContent = '';
  let waitEl = null;

  function addMsg(kind, text) {
    const el = document.createElement('div'); el.className = 'm ' + kind; el.dir = 'auto';
    const parts = String(text).split('```');
    parts.forEach((p, i) => {
      if (i % 2 === 1) { const pre = document.createElement('pre'); pre.textContent = p.replace(/^[^\n]*\n/, '').replace(/\n$/, ''); el.appendChild(pre); }
      else if (p) el.appendChild(document.createTextNode(p.replace(/^\n+|\n+$/g, '')));
    });
    log.appendChild(el); log.scrollTop = log.scrollHeight; return el;
  }
  const clearWait = () => { if (waitEl) { waitEl.remove(); waitEl = null; } };

  window.api.onHistory((h) => {
    log.textContent = '';
    for (const m of h.messages) addMsg(m.kind, m.text);
    setWhere(h.where);
    if (h.pending) { waitEl = addMsg('ai wait', ''); }
    input.focus();
  });
  const setWhere = (w) => { $('where').textContent = w ? '→ ' + w : ''; $('dot').style.background = w ? '#111' : '#7a5a50'; };
  window.api.onWhere(setWhere);
  window.api.onReply((r) => {
    clearWait();
    if (r.error) addMsg('ai err', (A.strings[r.error] || r.error));
    else addMsg('ai', r.text || '…');
    status.textContent = '';
  });
  window.api.onStatus((s) => { status.textContent = s.text || ''; });

  async function submit() {
    const text = input.value.trim(); if (!text) return;
    input.value = ''; addMsg('me', text); clearWait(); waitEl = addMsg('ai wait', '');
    status.textContent = A.strings.sending;
    window.api.typing({ progress: 0.5, active: false });
    const r = await window.api.send(text);
    if (!r.ok) { clearWait(); addMsg('ai err', A.strings[r.error] || r.error || A.strings.failed); status.textContent = ''; }
    else if (r.via === 'chat') { clearWait(); status.textContent = A.strings[r.status]; }
    else status.textContent = r.via === 'channel' ? A.strings.sentChannel : r.via === 'new' ? A.strings.sentNew : A.strings.sentResume;
  }
  $('form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') window.api.closeChat();
  });
  // The pet's eyes read what you type: report caret progress through the text.
  let idle = 0;
  const report = () => {
    const len = input.value.length; const caret = input.selectionStart || 0;
    window.api.typing({ progress: len ? caret / Math.max(len, 24) : 0.5, active: true });
    clearTimeout(idle); idle = setTimeout(() => window.api.typing({ progress: 0.5, active: false }), 1500);
  };
  input.addEventListener('input', report);
  input.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) report(); });
  $('x').addEventListener('click', () => window.api.closeChat());
  window.addEventListener('focus', () => input.focus());
  window.api.chatReady();
})();
