const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  setDraggable: (isDragging) => ipcRenderer.send('set-draggable', isDragging),
  moveWindow: (deltaX, deltaY) => ipcRenderer.send('move-window', { deltaX, deltaY }),
  setWindowPosition: (x, y) => ipcRenderer.send('set-window-position', { x, y }),
  getWindowPosition: () => ipcRenderer.sendSync('get-window-position'),
  closeWindow: () => ipcRenderer.send('close-window'),
  showContextMenu: (x, y, scale, rotate) => ipcRenderer.send('show-context-menu', { x, y, scale, rotate }),
  onMenuAction: (callback) => ipcRenderer.on('menu-action', (event, action) => callback(action)),
});
