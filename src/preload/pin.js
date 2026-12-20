'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('pinloomPin', {
  getState: () => ipcRenderer.invoke('pin:get-state'),
  dragStart: () => ipcRenderer.invoke('pin:drag-start'),
  dragEnd: () => ipcRenderer.send('pin:drag-end'),
  resizeStart: (direction) => ipcRenderer.invoke('pin:resize-start', direction),
  resizeEnd: () => ipcRenderer.send('pin:resize-end'),
  zoom: (deltaY) => ipcRenderer.send('pin:zoom', deltaY),
  setOpacity: (value) => ipcRenderer.send('pin:opacity', value),
  rotate: (direction) => ipcRenderer.invoke('pin:rotate', direction),
  flip: (axis) => ipcRenderer.invoke('pin:flip', axis),
  getGroupInfo: () => ipcRenderer.invoke('pin:group-info'),
  setGroup: (payload) => ipcRenderer.invoke('pin:group-set', payload),
  closeGroup: () => ipcRenderer.invoke('pin:group-close'),
  onTransform: (callback) => subscribe('pin:transform', callback),
  onGroupsChanged: (callback) => subscribe('pin:groups-changed', callback),
  close: () => ipcRenderer.send('pin:close')
});
