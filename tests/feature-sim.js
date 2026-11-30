'use strict';
// Needs a running pet started with CLAUDE_PET_TEST=1 (Linux/Xvfb simulation of the new features)
const C = require('../scripts/common');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (channel, payload) => C.request('POST', '/debug/emit', { channel, payload });
const shot = async (name, win) => (await C.request('POST', '/debug/shot', { name, win })).json;
const st = async () => (await C.request('GET', '/state')).json;
(async () => {
  console.log('pet', (await st()).pet);
  const skins = [
    ['skin-a', { color: 'coral', hat: 'party', glasses: 'round', extra: 'bowtie' }], ['skin-b', { color: 'blue', hat: 'wizard', glasses: 'sun', extra: 'scarf' }],
    ['skin-c', { color: 'pink', hat: 'crown', glasses: 'nerd', extra: 'mustache' }], ['skin-d', { color: 'green', hat: 'cap', glasses: 'none', extra: 'blush' }],
    ['skin-e', { color: 'gray', hat: 'tophat', glasses: 'sun', extra: 'none' }], ['skin-f', { color: 'orange', hat: 'ears', glasses: 'round', extra: 'blush' }],
  ];
  for (const [n, sk] of skins) { await emit('skin', sk); await sleep(250); await shot(n); }
  await emit('skin', { color: 'coral', hat: 'none', glasses: 'none', extra: 'none' });
  for (const a of ['walk', 'yawn', 'lookAround', 'wave', 'dance', 'hop', 'land', 'carried']) { await emit('loco', { anim: a, dir: 1 }); await sleep(a === 'yawn' ? 900 : 350); await shot('anim-' + a); }
  await emit('loco', { anim: null, dir: 1 });
  console.log('anims ok');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
