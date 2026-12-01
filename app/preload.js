'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const on = (ch) => (cb) => ipcRenderer.on(ch, (_e, p) => cb(p));
contextBridge.exposeInMainWorld('api', {
  assets: () => ipcRenderer.invoke('assets'),
  onState: on('state'), onCursor: on('cursor'), onGlance: on('glance'), onBubble: on('bubble'),
  onConfig: on('config'), onInput: on('input'), onDrag: on('drag'),
  setClickThrough: (v) => ipcRenderer.send('ptr:clickthrough', !!v),
  dragStart: () => ipcRenderer.send('drag:start'),
  dragMove: (dx, dy) => ipcRenderer.send('drag:move', dx, dy),
  dragEnd: () => ipcRenderer.send('drag:end'),
  click: () => ipcRenderer.send('pet:click'),
  menu: () => ipcRenderer.send('pet:menu'),
  // chat window
  send: (text) => ipcRenderer.invoke('chat:send', text),
  onReply: on('chat:reply'), onWhere: on('chat:where'), onStatus: on('chat:status'), onHistory: on('chat:history'),
  typing: (info) => ipcRenderer.send('chat:input', info),
  closeChat: () => ipcRenderer.send('chat:close'),
  chatReady: () => ipcRenderer.send('chat:ready'),
  // checkers
  gameEvent: (name) => ipcRenderer.send('game:event', name),
  gameResult: (stats) => ipcRenderer.send('game:result', stats),
  gameClose: () => ipcRenderer.send('game:close'),
  onGameShow: on('game:show'),
  // look / behaviour / sound / permissions / memes
  onSkin: on('skin'), onLoco: on('loco'), onSound: on('sound'), onPermAdd: on('perm:add'), onPermDone: on('perm:done'),
  permDecide: (id, action) => ipcRenderer.send('perm:decide', id, action),
  onCopyBtn: on('copybtn'), copyLast: () => ipcRenderer.send('copy:last'),
  notesList: () => ipcRenderer.invoke('notes:list'), notesAdd: (t, m) => ipcRenderer.invoke('notes:add', t, m), notesDone: (id) => ipcRenderer.invoke('notes:done', id), notesDel: (id) => ipcRenderer.invoke('notes:del', id),
  notesClose: () => ipcRenderer.send('notes:close'), onGuestLoco: on('guest:loco'),
  achList: () => ipcRenderer.invoke('ach:list'), achClose: () => ipcRenderer.send('ach:close'),
  onInputReset: on('input-reset'),
  onNano: on('nano'),
  ballGrab: () => ipcRenderer.send('ball:grab'), ballRelease: () => ipcRenderer.send('ball:release'), ballStop: () => ipcRenderer.send('ball:stop'),
  hold: (v) => ipcRenderer.send('pet:hold', !!v),
  onMemeShow: on('meme:show'), onMemeOut: on('meme:out'), memeReady: (size) => ipcRenderer.send('meme:ready', size), memeDismiss: () => ipcRenderer.send('meme:dismiss'),
  gameResultFor: (game, stats, meta) => ipcRenderer.send('game:result', { game, stats, meta }),
});
