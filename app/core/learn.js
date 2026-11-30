'use strict';
// Learns which button of Claude Desktop means "Claude is writing an answer": the button that appears when a reply
// starts streaming and disappears when it ends. Input: samples = [{names:[...]}...] taken every ~0.7 s.
// Pure function, used by `petctl uia-learn` and unit-tested.
const VOICE = /(record|dictat|voice|microphone|speech|запис|диктов|голос|микрофон|речь)/i;

function learnStopNames(samples, opts = {}) {
  const base = opts.baseline || 3; const minRun = opts.minRun || 3;
  if (samples.length < base + minRun + 2) return [];
  let baseline = new Set(samples[0].names);
  for (let i = 1; i < base; i++) baseline = new Set([...baseline].filter((n) => samples[i].names.includes(n)));
  const all = new Set(); samples.forEach((s) => s.names.forEach((n) => all.add(n)));
  const out = [];
  for (const name of all) {
    if (baseline.has(name) || VOICE.test(name)) continue;
    let run = 0; let best = 0; let end = -1;
    samples.forEach((s, i) => { if (s.names.includes(name)) { run++; if (run > best) { best = run; end = i; } } else run = 0; });
    const goneAtEnd = !samples.slice(-2).some((s) => s.names.includes(name));
    if (best >= minRun && goneAtEnd && end < samples.length - 1) out.push({ name, seconds: best * 0.7 });
  }
  return out.sort((a, b) => b.seconds - a.seconds).map((x) => x.name);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const regexFor = (names) => '^[ \\t]*(' + names.map(escapeRe).join('|') + ')[ \\t]*$';
module.exports = { learnStopNames, regexFor, VOICE };
