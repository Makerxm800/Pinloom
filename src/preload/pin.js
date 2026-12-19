'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pinloomPin', {
  getState: () => ipcRenderer.invoke('pin:get-state'),
  dragStart: () => ipcRenderer.invoke('pin:drag-start'),
  dragEnd: () => ipcRenderer.send('pin:drag-end'),
  resizeStart: (direction) => ipcRenderer.invoke('pin:resize-start', direction),
  resizeEnd: () => ipcRenderer.send('pin:resize-end'),
  zoom: (deltaY) => ipcRenderer.send('pin:zoom', deltaY),
  setOpacity: (value) => ipcRenderer.send('pin:opacity', value),
  close: () => ipcRenderer.send('pin:close')
});
