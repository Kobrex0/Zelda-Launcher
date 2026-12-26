// Fenster der Ersteinrichtung: nur diese paar Aufrufe, sonst kein Zugriff
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("erst", Object.fromEntries(["info", "ordner", "standard", "weiter", "verknuepfung", "fertig"].map(k => [k, () => ipcRenderer.invoke("erst-" + k)])));
