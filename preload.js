const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (callback) => ipcRenderer.on(channel, (_event, payload) => callback(payload));

contextBridge.exposeInMainWorld('api', {
  listRepos: () => ipcRenderer.invoke('repos:list'),
  addRepos: () => ipcRenderer.invoke('repos:add'),
  removeRepo: (repo) => ipcRenderer.invoke('repos:remove', repo),
  reorderRepos: (order) => ipcRenderer.invoke('repos:reorder', order),
  startShell: (options) => ipcRenderer.invoke('shell:start', options),
  stopShell: (id) => ipcRenderer.invoke('shell:stop', id),
  write: (id, data) => ipcRenderer.send('shell:write', { id, data }),
  resize: (id, cols, rows) => ipcRenderer.send('shell:resize', { id, cols, rows }),
  copy: (text) => ipcRenderer.send('clipboard:write', text),
  onData: on('shell:data'),
  onExit: on('shell:exit'),
});
