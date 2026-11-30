'use strict';
// Generates app/sprites/crab.json (ASCII pixel art + palette) from the reference geometry.
// The JSON is the source of truth: edit by hand or re-run this script.
// Reference grid (1 cell = 4 sprite px): 12 x 8 cells
//   ..oooooooo..   row0  body 8 cells wide
//   ..okoooook..   row1  square eyes at body cells 1 and 6
//   oooooooooooo   row2  arms 2 cells wide on both sides, rows 2-3
//   oooooooooooo   row3
//   ..oooooooo..   row4-5
//   ..o.o..o.o..   row6-7 four legs at body cells 0,2,5,7
const fs = require('fs');
const path = require('path');

const U = 4;
const rect = (w, h, c = 'o') => Array.from({ length: h }, () => c.repeat(w));
const parse = (s) => s.trim().split('\n').map((l) => l.trim());

const sprite = {
  _doc: 'Crab Pet crab. size = virtual canvas (sprite px). crabAt = crab origin on the canvas. Part positions are relative to crabAt. Rows use palette letters, "." = transparent.',
  size: [64, 56],
  crabAt: [8, 18],
  palette: {
    o: '#F45D48', k: '#111111', w: '#FFFFFF', s: 'rgba(0,0,0,0.20)',
    g: '#8A93A0', G: '#4E5560', l: '#C5CCD6', y: '#F4C542', r: '#E5484D', b: '#8ECAE6', c: '#6CB7E8', p: '#FF8FB1', t: '#3A3F47',
    v: '#9B5DE5', n: '#7A4B24', m: '#2EC27E', d: '#1B2A49', h: '#FFFFFF',
  },
  parts: {
    body:  { at: [8, 0],  rows: rect(8 * U, 6 * U) },
    armL:  { at: [0, 2 * U], rows: rect(2 * U, 2 * U) },
    armR:  { at: [10 * U, 2 * U], rows: rect(2 * U, 2 * U) },
    leg:   { rows: rect(U, 2 * U), at: [[2 * U, 6 * U], [4 * U, 6 * U], [7 * U, 6 * U], [9 * U, 6 * U]] },
    shadow:{ at: [2, 33], rows: [' '.repeat(0) + '.'.repeat(4) + 's'.repeat(40) + '.'.repeat(4), 's'.repeat(48)] },
    eyeOpen:  { rows: rect(U, U, 'k') },
    eyeWide:  { rows: rect(U, U + 2, 'k') },
    eyeHappy: { rows: parse(`
      .kk.
      kkkk
      k..k
    `) },
    eyeX:     { rows: parse(`
      k..k
      .kk.
      .kk.
      k..k
    `) },
    eyeLine:  { rows: rect(U, 1, 'k') },
    eyeHalf:  { rows: rect(U, 2, 'k') },
  },
  eyes: { at: [[3 * U, U], [8 * U, U]], size: U },
  props: {
    laptopLid: { rows: [
      '.' + 'g'.repeat(30) + '.',
      ...Array.from({ length: 12 }, (_, i) => 'g' + (i === 5 || i === 6 ? 'l'.repeat(13) + 'oo' + 'l'.repeat(13) : 'l'.repeat(28)) + 'g').map((r) => r.padEnd(32, 'g').slice(0, 32)),
      'G'.repeat(32),
    ] },
    laptopBase: { rows: ['G'.repeat(40), 'g'.repeat(40), '.' + 't'.repeat(38) + '.'] },
    page: { rows: parse(`
      wwwwwwwwwwww
      wkkkkkkkkkkw
      wwwwwwwwwwww
      wkkkkkkkwwww
      wwwwwwwwwwww
      wkkkkkkkkkkw
      wwwwwwwwwwww
      wkkkkkwwwwww
      wwwwwwwwwwww
      wkkkkkkkkwww
      wwwwwwwwwwww
    `) },
    z1: { rows: parse(`
      bbbb
      ..b.
      .b..
      bbbb
    `) },
    z2: { rows: parse(`
      bbbbbb
      ....b.
      ...b..
      ..b...
      .b....
      bbbbbb
    `) },
    dot: { rows: ['www', 'www', 'www'] },
    dotBig: { rows: ['.wwww.', 'wwwwww', 'wwwwww', 'wwwwww', 'wwwwww', '.wwww.'] },
    excl: { rows: parse(`
      rrr
      rrr
      rrr
      rrr
      rrr
      rrr
      ...
      rrr
      rrr
    `) },
    quest: { rows: parse(`
      .yyyy.
      yy..yy
      ....yy
      ...yy.
      ..yy..
      ......
      ..yy..
      ..yy..
    `) },
    heart: { rows: parse(`
      .pp.pp.
      ppppppp
      ppppppp
      .ppppp.
      ..ppp..
      ...p...
    `) },
    spark: { rows: parse(`
      ..y..
      ..y..
      yyyyy
      ..y..
      ..y..
    `) },
    note: { rows: ['..yyyy.', '..y..y.', '..y..y.', '..y..y.', 'yyy.yyy', 'yyy.yyy'] },
    phoneS: { rows: ['tttt', 'tccc', 'tccc', 'tccc', 'tttt'] },
    phoneM: { rows: ['tttttttt', 'tccccccc', 'tcchhccc', 'tccccccc', 'tccccccc', 'tccccccc', 'tccccccc', 'tttttttt'] },
    phoneL: { rows: ['tttttttttttttt', 'tbbbbbbbbbbbbt', 'tbhhhbbbbbbbbt', 'tbhbbbbbbbbbbt', 'tbbbbbbbbbbbbt', 'tbbbbbbbbbbbbt', 'tbbbbbbbbbbbbt', 'tbbbbbbbbbbbbt', 'tbbbbbbbbbbbbt', 'tbbbbbbbbbbbbt', 'tbbbbbbbbbbbbt', 'tttttttttttttt'] },
    confettiA: { rows: ['y.....r.....', '...b.....p..', '.....m......', '.p......v...', '........y..b', '..v..r......'] },
    confettiB: { rows: ['....v.....y.', 'r.....m.....', '..y.......r.', '.....p..b...', 'm.........p.', '....b..v....'] },
    sweat: { rows: parse(`
      ..c..
      .ccc.
      ccccc
      ccccc
      .ccc.
    `) },
  },
};

for (const [k, v] of Object.entries(sprite.props)) {
  const w = new Set(v.rows.map((r) => r.length));
  if (w.size !== 1) throw new Error('ragged prop ' + k);
}
const out = path.join(__dirname, '..', 'app', 'sprites', 'crab.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
let js = JSON.stringify(sprite, null, 2).replace(/\[\s+((?:"[^"\n]*",?\s*)+)\]/g, (m, inner) => '[' + inner.replace(/\s+/g, ' ').trim() + ']');
fs.writeFileSync(out, js + '\n');
console.log('wrote', out);
