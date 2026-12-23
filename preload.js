const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  load: () => ipcRenderer.sendSync('load'),
  save: text => ipcRenderer.invoke('save', text),
  saveNow: text => { const err = ipcRenderer.sendSync('save-now', text); if (err) throw new Error(err); },
});
