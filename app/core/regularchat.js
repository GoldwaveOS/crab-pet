'use strict';
// The pet's input box -> a regular chat in Claude Desktop. It only places the text; pressing Enter stays with the human.
//  * a Claude window exists: paste into the chat open there (paste() -> 'pasted' | 'nowindow' | anything else = could not)
//  * no window: link that opens a new chat with the text filled in: claude://claude.ai/new?q=…
const NEW_CHAT = 'claude://claude.ai/new';
const WINDOWS_MAX = 2081;            // longest URL Electron's shell.openExternal passes on Windows
function chatLink(text) {
  const url = NEW_CHAT + '?q=' + encodeURIComponent(String(text).toWellFormed());
  return url.length <= WINDOWS_MAX ? { url, paste: false } : { url: NEW_CHAT, paste: true };      // too long: the caller copies the text instead
}

// shortcut: text, HTML, RTF and pictures are put back, copied files are not; Electron's clipboard cannot re-create them.
function snapshot(cb) {
  const data = { text: cb.readText(), html: cb.readHTML(), rtf: cb.readRTF(), image: cb.readImage() };
  for (const k of Object.keys(data)) if (k === 'image' ? data.image.isEmpty() : !data[k]) delete data[k];
  return data;
}
const lines = (t) => t.replace(/\r\n/g, '\n');

async function sendToChat(text, { platform = process.platform, clipboard, paste, openLink, later = (fn) => setTimeout(fn, 1500) }) {
  const done = (status) => ({ ok: true, via: 'chat', status });
  if (platform === 'win32') {
    const before = snapshot(clipboard); clipboard.writeText(text);
    const restore = () => {
      if (lines(clipboard.readText()) !== lines(text)) return;                      // you copied something else meanwhile
      if (Object.keys(before).length) clipboard.write(before); else clipboard.clear();
    };
    const result = await paste();
    if (result === 'pasted') { later(restore); return done('chatPasted'); }         // later: Claude reads the clipboard after the keys arrive
    if (result !== 'nowindow') return done('chatPaste');                            // the text stays in the clipboard for Ctrl+V
    restore();
  }
  const link = chatLink(text); if (link.paste) clipboard.writeText(text);
  try { await openLink(link.url); } catch (_) { return { ok: false, error: 'noDesktop' }; }
  return done(link.paste ? 'chatPaste' : 'chatOpened');
}
module.exports = { chatLink, sendToChat };
