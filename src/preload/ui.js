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
  openHistory: () => ipcRenderer.send('ui:open-history'),
  onShowView: (callback) => subscribe('ui:show-view', callback),
  viewChanged: (view) => ipcRenderer.send('ui:view-changed', view),

  listHistory: () => ipcRenderer.invoke('history:list'),
  copyHistory: (id) => ipcRenderer.invoke('history:copy', id),
  pinHistory: (id) => ipcRenderer.invoke('history:pin', id),
  saveHistoryAs: (id) => ipcRenderer.invoke('history:save-as', id),
  deleteHistory: (id) => ipcRenderer.invoke('history:delete', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  toggleFavorite: (id) => ipcRenderer.invoke('history:toggle-favorite', id),
  revealHistory: (id) => ipcRenderer.invoke('history:reveal', id),
  openHistory: (id) => ipcRenderer.invoke('history:open', id),
  pinFromFile: () => ipcRenderer.invoke('history:pin-from-file'),

  setHotkey: (action, hotkey) => ipcRenderer.invoke('settings:set-hotkey', hotkey === undefined ? action : { action, hotkey }),
  setRestorePins: (enabled) => ipcRenderer.invoke('settings:set-restore-pins', enabled),
  setStartOnLogin: (enabled) => ipcRenderer.invoke('settings:set-start-on-login', enabled),
  chooseSaveFolder: () => ipcRenderer.invoke('settings:choose-save-folder'),
  resetSaveFolder: () => ipcRenderer.invoke('settings:reset-save-folder'),
  setPortableMode: (enabled) => ipcRenderer.invoke('settings:set-portable-mode', enabled),
  setTheme: (theme) => ipcRenderer.invoke('settings:set-theme', theme),
  setCaptureDelay: (seconds) => ipcRenderer.invoke('settings:set-capture-delay', seconds),
  setTrayIcon: (enabled) => ipcRenderer.invoke('settings:set-tray-icon', enabled),
  setHistoryView: (view) => ipcRenderer.invoke('settings:set-history-view', view),
  setCornerShape: (shape) => ipcRenderer.invoke('settings:set-corner-shape', shape),
  setCaptureFlash: (enabled) => ipcRenderer.invoke('settings:set-capture-flash', enabled),
  setThemeStyle: (style) => ipcRenderer.invoke('settings:set-theme-style', style),
  setScreenshotName: (template) => ipcRenderer.invoke('settings:set-screenshot-name', template),
  setInterfaceSize: (size) => ipcRenderer.invoke('settings:set-interface-size', size),
  openExternal: (key) => ipcRenderer.invoke('ui:open-external', key),
  openSaveFolder: () => ipcRenderer.invoke('settings:open-save-folder'),
  cancelCountdown: () => ipcRenderer.send('capture:cancel-countdown'),
  onCountdown: (callback) => subscribe('capture:countdown', callback),

  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  cancelUpdateDownload: () => ipcRenderer.invoke('updates:cancel'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  openReleasePage: () => ipcRenderer.invoke('updates:open-release'),
  onUpdateProgress: (callback) => subscribe('updates:progress', callback)
});
