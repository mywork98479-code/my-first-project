const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('sathiAuth', {
  token: process.env.SATHI_API_TOKEN || '',
});
