const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sathiAuth', {
  token: process.env.SATHI_API_TOKEN || '',
});

contextBridge.exposeInMainWorld('sathiWindow', {
  minimize: () => ipcRenderer.send('sathi:window-minimize'),
  maximize: () => ipcRenderer.send('sathi:window-maximize'),
  close: () => ipcRenderer.send('sathi:window-close'),
});
