'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pinloom', {
  getData: () => ipcRenderer.invoke('overlay:get-data'),
  ready: () => ipcRenderer.send('overlay:ready'),
  commit: (payload) => ipcRenderer.invoke('capture:commit', payload),
  done: (captureId) => ipcRenderer.send('capture:done', captureId),
  cancel: () => ipcRenderer.send('capture:cancel'),
  getHistoryFrame: (index) => ipcRenderer.invoke('overlay:get-history-frame', index),
  copyText: (text) => ipcRenderer.invoke('overlay:copy-text', text)
});
