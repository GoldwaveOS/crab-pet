'use strict';
// Generates app/sprites/cosmetics.json: body colours, hats, glasses, accessories.
// Coordinates are relative to the crab origin (same as parts in crab.json): body = x 8..39, y 0..23; eyes at (12,4) and (32,4), 4x4.
// Palette letters: those of crab.json (o = body colour, k black, w white, y yellow, r red, p pink, v purple, n brown, d navy ...).
// Users can add their own items in ~/.claude-pet/cosmetics.json (same structure).
const fs = require('fs'); const path = require('path');
const center = (w) => Math.round(24 - w / 2);                        // x origin that centres a w-wide item on the body
const ring = (w, h, c) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (y === 0 || y === h - 1 || x === 0 || x === w - 1 ? c : '.')).join(''));

const hats = {
  cap: { name: { ru: 'Кепка', en: 'Cap' }, at: [center(20), -5], rows: ['....rrrrrrrrrrrr....', '..rrrrrrrrrrrrrrrr..', '..rrrrrrrrrrrrrrrr..', '..rrrrrrrrrrrrrrrr..', '..dddddddddddddddddd'.slice(0, 20), '..dddddddddddddddddd'.slice(0, 20)].slice(0, 5) },
  party: { name: { ru: 'Праздничный колпак', en: 'Party hat' }, at: [center(10), -9], rows: ['....yy....', '....pp....', '...pppp...', '...pyyp...', '..pppppp..', '..pyyyyp..', '.pppppppp.', '.pyyyyyyp.', 'pppppppppp', 'pppppppppp'] },
  tophat: { name: { ru: 'Цилиндр', en: 'Top hat' }, at: [center(12), -7], rows: ['..kkkkkkkk..', '..kkkkkkkk..', '..kkkkkkkk..', '..kkkkkkkk..', '..rrrrrrrr..', '..kkkkkkkk..', 'kkkkkkkkkkkk', 'kkkkkkkkkkkk'] },
  crown: { name: { ru: 'Корона', en: 'Crown' }, at: [center(10), -4], rows: ['y...yy...y', 'yy..yy..yy', 'yyyyyyyyyy', 'yyyryyyryy', 'yyyyyyyyyy'] },
  wizard: { name: { ru: 'Колпак волшебника', en: 'Wizard hat' }, at: [center(16), -10], rows: ['.......vv.......', '......vvvv......', '.....vvyvvv.....', '.....vvvvvv.....', '....vvvvvvvv....', '....vvvvyvvv....', '...vvvvvvvvvv...', '...vvvvvvvvvv...', '..vvvvvvvvvvvv..', 'vvvvvvvvvvvvvvvv', 'dddddddddddddddd'] },
  ears: { name: { ru: 'Кошачьи ушки', en: 'Cat ears' }, at: [center(28), -3], rows: ['oo' + '.'.repeat(24) + 'oo', 'ooo' + '.'.repeat(22) + 'ooo', 'oppo' + '.'.repeat(20) + 'oppo', 'opppo' + '.'.repeat(18) + 'opppo'].map((r) => r.slice(0, 28).padEnd(28, '.')) },
};
hats.cap.rows = ['....rrrrrrrrrrrr....', '..rrrrrrrrrrrrrrrr..', '..rrrrrrrrrrrrrrrr..', '..rrrrrrrrrrrrrrrr..', '..dddddddddddddddddd'.slice(0, 20), '..dddddddddddddddddd'.slice(0, 20)];
hats.cap.at = [center(20), -5];

// glasses: two 8x8 lenses centred on the eyes (x 10..17 and 30..37, y 2..9) joined by a bridge
function glasses(kind) {
  const rows = Array.from({ length: 8 }, () => Array(28).fill('.'));
  const lens = (x0) => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const edge = y === 0 || y === 7 || x === 0 || x === 7; const corner = (y === 0 || y === 7) && (x === 0 || x === 7);
      if (kind === 'sun') { if (!corner) rows[y][x0 + x] = 'k'; } else if (edge && !corner) rows[y][x0 + x] = kind === 'nerd' ? 'n' : 'G';
    }
    if (kind === 'sun') rows[2][x0 + 2] = 'w';
  };
  lens(0); lens(20);
  for (let x = 8; x < 20; x++) rows[3][x] = kind === 'nerd' ? 'n' : 'G';
  return rows.map((r) => r.join(''));
}
const gl = {
  round: { name: { ru: 'Круглые очки', en: 'Round glasses' }, at: [10, 2], rows: glasses('round') },
  sun: { name: { ru: 'Тёмные очки', en: 'Sunglasses' }, at: [10, 2], rows: glasses('sun') },
  nerd: { name: { ru: 'Очки умника', en: 'Nerd glasses' }, at: [10, 2], rows: glasses('nerd') },
};
const stripe = 'rrwwrrww'.repeat(4);
const extras = {
  bowtie: { name: { ru: 'Бабочка', en: 'Bow tie' }, at: [center(10), 17], rows: ['rr......rr', 'rrr....rrr', 'rrrrddrrrr', 'rrr....rrr', 'rr......rr'] },
  scarf: { name: { ru: 'Шарф', en: 'Scarf' }, at: [8, 18], rows: [stripe, stripe, stripe, '.'.repeat(24) + 'rrww' + '....', '.'.repeat(24) + 'rrww' + '....', '.'.repeat(24) + 'rrww' + '....'] },
  blush: { name: { ru: 'Румянец', en: 'Blush' }, at: [10, 9], rows: ['pppp' + '.'.repeat(18) + 'pppp', 'pppp' + '.'.repeat(18) + 'pppp'] },
  mustache: { name: { ru: 'Усы', en: 'Moustache' }, at: [center(10), 11], rows: ['kkkk..kkkk', 'kkkkkkkkkk', '.kk....kk.'] },
};
const colors = {
  coral: { name: { ru: 'Коралловый (оригинал)', en: 'Coral (original)' }, hex: '#F45D48' },
  orange: { name: { ru: 'Оранжевый', en: 'Orange' }, hex: '#FF8A2B' },
  yellow: { name: { ru: 'Жёлтый', en: 'Yellow' }, hex: '#F2C230' },
  green: { name: { ru: 'Зелёный', en: 'Green' }, hex: '#3FBF7F' },
  teal: { name: { ru: 'Бирюзовый', en: 'Teal' }, hex: '#2BB8C9' },
  blue: { name: { ru: 'Синий', en: 'Blue' }, hex: '#4C8DFF' },
  purple: { name: { ru: 'Фиолетовый', en: 'Purple' }, hex: '#9B6BFF' },
  pink: { name: { ru: 'Розовый', en: 'Pink' }, hex: '#FF7FB6' },
  gray: { name: { ru: 'Серый', en: 'Gray' }, hex: '#9AA3AD' },
};
const out = { _doc: 'Cosmetics. rows use the palette of crab.json; at = [x,y] relative to the crab origin (hats use negative y). Add your own in ~/.claude-pet/cosmetics.json.', colors, hats, glasses: gl, extras };
for (const [g, items] of Object.entries({ hats, glasses: gl, extras })) for (const [k, v] of Object.entries(items)) {
  const w = new Set(v.rows.map((r) => r.length)); if (w.size !== 1) throw new Error(`ragged ${g}.${k}: ${[...w]}`);
}
const js = JSON.stringify(out, null, 1).replace(/\[\s+((?:"[^"\n]*",?\s*)+)\]/g, (m, i) => '[' + i.replace(/\s+/g, ' ').trim() + ']');
fs.writeFileSync(path.join(__dirname, '..', 'app', 'sprites', 'cosmetics.json'), js + '\n');
console.log('cosmetics written');
