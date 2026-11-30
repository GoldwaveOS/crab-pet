'use strict';
// Drives a running (CLAUDE_PET_TEST=1) pet through every animation and saves screenshots.
const C = require('../scripts/common');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const states = process.argv.slice(2).length ? process.argv.slice(2) : ['idle', 'thinking', 'typing', 'reading', 'happy', 'error', 'sleeping', 'alert', 'readingInput', 'carried'];
  for (const s of states) {
    await C.request('POST', '/emote', { state: s, seconds: 30 });
    await sleep(900);
    for (let i = 0; i < 2; i++) { const r = await C.request('POST', '/debug/shot', { name: `${s}-${i}` }); if (i === 0) console.log(s, JSON.stringify(r.json)); await sleep(i ? 0 : 230); }
  }
})();
