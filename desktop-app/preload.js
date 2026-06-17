const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  scanProcesses: () => ipcRenderer.invoke('scan-processes'),
  getDisplays: () => ipcRenderer.invoke('get-displays'),
  onFocusChanged: (callback) => {
    ipcRenderer.on('window-focus-changed', (event, state) => callback(state));
  }
});
