const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  load: () => ipcRenderer.sendSync('load'),
  save: text => ipcRenderer.invoke('save', text),
  backup: (text, name) => ipcRenderer.invoke('backup', text, name),
  started: () => ipcRenderer.send('started'),
  onUpdate: tell => ipcRenderer.on('update', () => tell()),
  update: () => ipcRenderer.send('update'),
  onClosing: flush => ipcRenderer.on('closing', async () => ipcRenderer.send('closed', await flush())),
});
