const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  onDownload: (cb) => ipcRenderer.on('dl', (e, d) => cb(d)),
  onDownloadRemoved: (cb) => ipcRenderer.on('dl-removed', (e, id) => cb(id)),
  onBlocked: (cb) => ipcRenderer.on('blocked', (e, n) => cb(n)),
  onOpenTab: (cb) => ipcRenderer.on('open-tab', (e, u) => cb(u)),
  onShortcut: (cb) => ipcRenderer.on('shortcut', (e, k) => cb(k)),
  dlList: () => ipcRenderer.invoke('dl-list'),
  dlOpen: (id) => ipcRenderer.send('dl-open', id),
  dlShow: (id) => ipcRenderer.send('dl-show', id),
  dlCancel: (id) => ipcRenderer.send('dl-cancel', id),
  dlDelete: (id) => ipcRenderer.send('dl-delete', id),
  historyList: () => ipcRenderer.invoke('history-list'),
  historyAdd: (item) => ipcRenderer.send('history-add', item),
  historyDelete: (url) => ipcRenderer.send('history-delete', url),
  historyClear: () => ipcRenderer.send('history-clear'),
  historyImport: (items) => ipcRenderer.send('history-import', items),
  setBlock: (v) => ipcRenderer.send('set-block', v),
  clearData: () => ipcRenderer.invoke('clear-data'),
  extList: () => ipcRenderer.invoke('ext-list'),
  extAdd: () => ipcRenderer.invoke('ext-add'),
  extStore: (u) => ipcRenderer.invoke('ext-store', u),
  extRemove: (id) => ipcRenderer.invoke('ext-remove', id),
  extPopup: (id) => ipcRenderer.send('ext-popup', id)
});
