'use strict';
// "3 files · 2 commands · 1 error" for the bubble after a finished task. Pure.
// Word forms are named by the plural categories of Intl.PluralRules (one / few / many / other ...).
const WORDS = Object.assign({
  ru: { files: { one: 'файл', few: 'файла', many: 'файлов' }, commands: { one: 'команда', few: 'команды', many: 'команд' }, errors: { one: 'ошибка', few: 'ошибки', many: 'ошибок' } },
  en: { files: { one: 'file', other: 'files' }, commands: { one: 'command', other: 'commands' }, errors: { one: 'error', other: 'errors' } },
}, Object.fromEntries(Object.entries(require('./locales').LOCALES).map(([code, l]) => [code, l.words])));
function workLine(lang, work) {
  const code = WORDS[lang] ? lang : 'en'; const rules = new Intl.PluralRules(code);
  return ['files', 'commands', 'errors'].filter((k) => work[k] > 0).map((k) => { const f = WORDS[code][k]; return `${work[k]} ${f[rules.select(work[k])] || f.other}`; }).join(' · ');
}
module.exports = { workLine };
