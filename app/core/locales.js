'use strict';
// Languages beyond Russian and English: one file each in app/locales (all texts of that language in one place).
const CODES = ['zh', 'hi', 'es', 'ar', 'fr'];
const LOCALES = Object.fromEntries(CODES.map((c) => [c, require('../locales/' + c + '.json')]));
module.exports = { LOCALES };
