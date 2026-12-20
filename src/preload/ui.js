'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('pinloomUI', {
  getInfo: () => ipcRenderer.invoke('ui:get-info'),
  onInfo: (callback) => subscribe('ui:info', callback),
  onHistoryChanged: (callback) => subscribe('history:changed', callback),
  capture: () => ipcRenderer.send('ui:capture'),
  openSettings: () => ipcRenderer.send('ui:open-settings'),

  listHistory: () => ipcRenderer.invoke('history:list'),
  copyHistory: (id) => ipcRenderer.invoke('history:copy', id),
  pinHistory: (id) => ipcRenderer.invoke('history:pin', id),
  saveHistoryAs: (id) => ipcRenderer.invoke('history:save-as', id),
  deleteHistory: (id) => ipcRenderer.invoke('history:delete', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),

  setHotkey: (action, hotkey) => ipcRenderer.invoke('settings:set-hotkey', hotkey === undefined ? action : { action, hotkey }),
  setRestorePins: (enabled) => ipcRenderer.invoke('settings:set-restore-pins', enabled),
  setStartOnLogin: (enabled) => ipcRenderer.invoke('settings:set-start-on-login', enabled),
  chooseSaveFolder: () => ipcRenderer.invoke('settings:choose-save-folder'),
  resetSaveFolder: () => ipcRenderer.invoke('settings:reset-save-folder'),
  setPortableMode: (enabled) => ipcRenderer.invoke('settings:set-portable-mode', enabled),

  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  cancelUpdateDownload: () => ipcRenderer.invoke('updates:cancel'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  openReleasePage: () => ipcRenderer.invoke('updates:open-release'),
  onUpdateProgress: (callback) => subscribe('updates:progress', callback)
});
