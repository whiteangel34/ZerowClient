'use strict';
// Preload for the hidden friends-network window: one channel in, one channel out.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('socialNet', {
  post: (m) => ipcRenderer.send('social-net', m),
  on: (fn) => ipcRenderer.on('social-net', (_e, m) => fn(m)),
});
