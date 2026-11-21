const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (c) => ipcRenderer.invoke('config:save', c),
  getLibrary: () => ipcRenderer.invoke('library:get'),
  sync: (full) => ipcRenderer.invoke('sync', full),
  detail: (id) => ipcRenderer.invoke('detail', id),
  open: (url) => ipcRenderer.invoke('open', url),
  onProgress: (cb) => ipcRenderer.on('sync:progress', (_e, p) => cb(p)),
});
