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

// Everything on the clipboard (text, pictures, files...) so it can be put back; null = could not read it.
async function snapshot(cb) {
  try {
    const saved = [];
    for (const item of await cb.read()) {
      const data = {};
      for (const type of item.types) { try { data[type] = await item.getType(type); } catch (_) {} }
      if (Object.keys(data).length) saved.push(data);
    }
    return saved;
  } catch (_) { return null; }
}
const lines = (t) => t.replace(/\r\n/g, '\n');

async function sendToChat(text, { platform = process.platform, clipboard, ClipboardItem, paste, openLink, later = (fn) => setTimeout(fn, 1500) }) {
  const done = (status) => ({ ok: true, via: 'chat', status });
  if (platform === 'win32') {
    const before = await snapshot(clipboard); await clipboard.writeText(text);
    const restore = async () => {
      if (!before || lines(await clipboard.readText()) !== lines(text)) return;     // nothing saved, or you copied something else meanwhile
      if (before.length) await clipboard.write(before.map((data) => new ClipboardItem(data))); else clipboard.clear();
    };
    const safely = () => restore().catch((e) => console.error('[clipboard]', e.message));
    const result = await paste();
    if (result === 'pasted') { later(safely); return done('chatPasted'); }          // later: Claude reads the clipboard after the keys arrive
    if (result !== 'nowindow') return done('chatPaste');                            // the text stays in the clipboard for Ctrl+V
    await safely();
  }
  const link = chatLink(text); if (link.paste) await clipboard.writeText(text);
  try { await openLink(link.url); } catch (_) { return { ok: false, error: 'noDesktop' }; }
  return done(link.paste ? 'chatPaste' : 'chatOpened');
}
module.exports = { chatLink, sendToChat };
