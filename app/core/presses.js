'use strict';
// Windows eats the press on a window that cannot take focus while another app is active: the page got the mouse moves and the
// release but never the mousedown, so the crab could not be grabbed. WM_MOUSEACTIVATE still arrives: hand the press to the page.
const BUTTONS = { 0x201: 'left', 0x204: 'right' };            // WM_LBUTTONDOWN / WM_RBUTTONDOWN
function keepPresses(win, screen, platform = process.platform) {
  if (platform !== 'win32') return;
  win.hookWindowMessage(0x21, (_wParam, lParam) => {         // WM_MOUSEACTIVATE; the high word of lParam is the mouse message
    const button = BUTTONS[lParam.readUInt16LE(2)]; if (!button) return;
    const c = screen.getCursorScreenPoint(); const b = win.getBounds();
    win.webContents.sendInputEvent({ type: 'mouseDown', x: c.x - b.x, y: c.y - b.y, globalX: c.x, globalY: c.y, button, clickCount: 1, modifiers: [button + 'buttondown'] });
  });
}
module.exports = { keepPresses };
