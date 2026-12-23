// All a page can do: ask for something by name, and follow what it should show.
// The main process decides what each name does, window by window.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('mitoshi', {
    act: (name, value) => ipcRenderer.send('act', name, value),
    follow(show) {
        ipcRenderer.on('show', (_event, what) => show(what));
        ipcRenderer.send('ready');
    },
});
