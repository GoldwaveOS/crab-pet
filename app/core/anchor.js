'use strict';
// Pure geometry for "pet attached to the Claude Desktop window" (unit-tested, no Electron).
const MARGIN_X = 16; const MARGIN_Y = 6;

// Default spot: bottom-right corner of the app window, feet near the bottom edge. offset = user's drag correction.
function position(appRect, size, offset = {}) {
  return {
    x: Math.round(appRect.r - size.width - MARGIN_X + (offset.dx || 0)),
    y: Math.round(appRect.b - size.height - MARGIN_Y + (offset.dy || 0)),
  };
}
function offsetFrom(appRect, size, pos) {
  const base = position(appRect, size, {});
  return { dx: Math.round(pos.x - base.x), dy: Math.round(pos.y - base.y) };
}
// Should the pet be on screen?  state: {present, min, seen, floating, userHidden}
function visible(s) {
  if (s.userHidden) return false;
  if (s.floating) return true;          // desktop watcher unavailable / app never seen -> classic floating pet
  return !!(s.present && !s.min);
}
// Is the foreground window a full-screen app? rect = physical px, disp = {width,height} of its display in physical px.
function isFullscreen(rect, disp, proc) {
  if (!rect || !disp) return false;
  if (/^(explorer|electron|claude|searchhost|shellexperiencehost|startmenuexperiencehost|textinputhost|lockapp|applicationframehost)$/i.test(proc || '')) return false;
  return (rect.r - rect.l) >= disp.width - 2 && (rect.b - rect.t) >= disp.height - 2;
}
module.exports = { isFullscreen, position, offsetFrom, visible, MARGIN_X, MARGIN_Y };
