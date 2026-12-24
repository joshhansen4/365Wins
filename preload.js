const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  load: () => ipcRenderer.sendSync('load'),
  save: text => ipcRenderer.invoke('save', text),
  backup: (text, name) => ipcRenderer.invoke('backup', text, name),
  photos: {
    list: () => ipcRenderer.invoke('photo-list'),
    read: id => ipcRenderer.invoke('photo-read', id),
    write: (id, bytes) => ipcRenderer.invoke('photo-write', id, bytes),
    keep: ids => ipcRenderer.invoke('photo-keep', ids),
  },
  google: {
    ready: () => ipcRenderer.invoke('google-ready'),
    setup: text => ipcRenderer.invoke('google-setup', text),
    pick: max => ipcRenderer.invoke('google-pick', max),
    cancel: () => ipcRenderer.send('google-cancel'),
  },
  started: () => ipcRenderer.send('started'),
  onUpdate: tell => ipcRenderer.on('update', () => tell()),
  update: () => ipcRenderer.send('update'),
  onClosing: flush => ipcRenderer.on('closing', async () => ipcRenderer.send('closed', await flush())),
});
