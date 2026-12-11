const { contextBridge, ipcRenderer } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

contextBridge.exposeInMainWorld('api', {
  webviewPreloadPath: pathToFileURL(path.join(__dirname, 'webview-preload.js')).href,
  passwordList: () => ipcRenderer.invoke('password-list'),
  passwordSave: (data) => ipcRenderer.invoke('password-save', data),
  passwordDelete: (id) => ipcRenderer.invoke('password-delete', id),
  passwordCopy: (id) => ipcRenderer.invoke('password-copy', id),
  passwordFill: (webContentsId, origin, username) => ipcRenderer.invoke('password-fill', webContentsId, origin, username),
  passwordImport: () => ipcRenderer.invoke('password-import'),
  onDownload: (cb) => ipcRenderer.on('dl', (e, d) => cb(d)),
  onDownloadRemoved: (cb) => ipcRenderer.on('dl-removed', (e, id) => cb(id)),
  onBlocked: (cb) => ipcRenderer.on('blocked', (e, n) => cb(n)),
  onOpenTab: (cb) => ipcRenderer.on('open-tab', (e, u) => cb(u)),
  onShortcut: (cb) => ipcRenderer.on('shortcut', (e, k) => cb(k)),
  windowControl: (action) => ipcRenderer.send('window-control', action),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  dlList: () => ipcRenderer.invoke('dl-list'),
  dlOpen: (id) => ipcRenderer.send('dl-open', id),
  dlShow: (id) => ipcRenderer.send('dl-show', id),
  dlCancel: (id) => ipcRenderer.send('dl-cancel', id),
  dlPause: (id) => ipcRenderer.send('dl-pause', id),
  dlResume: (id) => ipcRenderer.send('dl-resume', id),
  dlDelete: (id) => ipcRenderer.send('dl-delete', id),
  setBlock: (v) => ipcRenderer.send('set-block', v),
  clearData: () => ipcRenderer.invoke('clear-data'),
  extList: () => ipcRenderer.invoke('ext-list'),
  extAdd: () => ipcRenderer.invoke('ext-add'),
  extStore: (u) => ipcRenderer.invoke('ext-store', u),
  extRemove: (id) => ipcRenderer.invoke('ext-remove', id),
  extPopup: (id) => ipcRenderer.send('ext-popup', id)
});
