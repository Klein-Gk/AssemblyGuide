const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('nativeApp', { postMessage: m => ipcRenderer.invoke('app', m) })
