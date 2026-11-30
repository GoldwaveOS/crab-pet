'use strict';
// "3 files · 2 commands · 1 error" for the bubble after a finished task. Pure.
const WORDS = {
  ru: { files: ['файл', 'файла', 'файлов'], commands: ['команда', 'команды', 'команд'], errors: ['ошибка', 'ошибки', 'ошибок'] },
  en: { files: ['file', 'files'], commands: ['command', 'commands'], errors: ['error', 'errors'] },
};
function form(lang, n) {
  if (lang !== 'ru') return n === 1 ? 0 : 1;
  const d = n % 10; const h = n % 100;
  return d === 1 && h !== 11 ? 0 : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 1 : 2;
}
function workLine(lang, work) {
  const words = WORDS[lang] || WORDS.en;
  return Object.keys(words).filter((k) => work[k] > 0).map((k) => `${work[k]} ${words[k][form(lang, work[k])]}`).join(' · ');
}
module.exports = { workLine };
