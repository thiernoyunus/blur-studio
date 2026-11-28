const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  open: () => ipcRenderer.invoke('open-video'),
  preview: () => ipcRenderer.invoke('preview-video'),
  export: regions => ipcRenderer.invoke('export-video', regions),
  cancel: () => ipcRenderer.invoke('cancel-export'),
  reveal: () => ipcRenderer.invoke('reveal-export'),
  listProjects: () => ipcRenderer.invoke('list-projects'),
  openProject: id => ipcRenderer.invoke('open-project', id),
  saveProject: (id, state) => ipcRenderer.invoke('save-project', id, state),
  deleteProject: id => ipcRenderer.invoke('delete-project', id),
  onBeforeClose: callback => ipcRenderer.on('save-before-close', callback),
  finishClose: () => ipcRenderer.send('finish-close'),
  onProgress: callback => ipcRenderer.on('export-progress', (_, value) => callback(value)),
  onOpen: callback => ipcRenderer.on('open-video', callback)
});
