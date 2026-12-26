// Ersteinrichtung: nur beim allerersten Start auf einem Gerät (es gibt noch keine Einstellungen).
// Fragt nach dem Ordner für alle Daten und nach der Desktop-Verknüpfung, speichert die Einstellungen und startet den Launcher neu.
// Bis dahin legt der Launcher keine Ordner an. Bestehende Installationen kommen hier nie vorbei.
const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path"), fs = require("fs");
const DIRS = require("./dirs.js");
const NAME = "Boat2Frendian", LNK = NAME + ".lnk";
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const within = (a, b) => { const r = path.relative(path.resolve(b).toLowerCase(), path.resolve(a).toLowerCase()); return !r || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r)); };
const progDir = () => path.dirname(process.execPath);

// Neu auf diesem Gerät? Auch eine kaputte Einstellungsdatei oder ihre Kopie heißt: hier lief der Launcher schon.
function needed(data) { return !process.env.ZL_KEINE_ERSTEINRICHTUNG && !["config.json", "config.json.sicherung", "config.json.defekt", "ui-state.json"].some(n => fs.existsSync(path.join(data, n))); }

const hasData = d => fs.existsSync(path.join(d, "Resourcen"));
// Gewählter Ordner -> Datenordner. Leere Ordner und vorhandene Datenordner direkt, sonst kommt ein Unterordner hinein.
function place(d) {
  d = path.resolve(d); let L = []; try { L = fs.readdirSync(d); } catch (e) {}
  if (!within(d, progDir()) && (hasData(d) || path.basename(d).toLowerCase() === NAME.toLowerCase() || (!L.length && path.dirname(d) !== d))) return d;
  const n = path.join(d, NAME); return within(n, progDir()) ? path.join(d, NAME + " Daten") : n;
}
// Nicht in den Programmordner: Wer eine alte Version löscht, würde sonst seine Spielstände mitlöschen.
function standard() { const r = DIRS.root(); return within(r, progDir()) ? place(path.dirname(progDir())) : r; }
// Anlegen und ausprobieren, ob man dort schreiben darf
function check(d) {
  if (within(d, progDir())) throw new Error("Das ist der Ordner des Programms. Bitte nimm einen anderen, sonst gehen deine Daten beim Löschen einer alten Version verloren.");
  const first = fs.existsSync(d) ? null : fs.mkdirSync(d, { recursive: true }), f = path.join(d, ".test-" + process.pid);
  try { fs.writeFileSync(f, "x"); fs.unlinkSync(f); } catch (e) { if (first) try { fs.rmdirSync(d); } catch (x) {} throw e; }
}

// Gibt es auf dem Desktop (eigener oder der für alle Benutzer) schon eine Verknüpfung zu diesem Programm, egal wie sie heißt?
function hasShortcut() {
  const D = [app.getPath("desktop"), process.env.PUBLIC && path.join(process.env.PUBLIC, "Desktop")].filter(Boolean);
  for (const d of D) {
    let L = []; try { L = fs.readdirSync(d); } catch (e) {}
    for (const n of L) if (/\.lnk$/i.test(n)) try { if (same(shell.readShortcutLink(path.join(d, n)).target, process.execPath)) return true; } catch (e) {}
  }
  return false;
}
function makeShortcut() {
  const f = path.join(app.getPath("desktop"), LNK);
  if (!shell.writeShortcutLink(f, fs.existsSync(f) ? "replace" : "create", { target: process.execPath, cwd: progDir(), icon: process.execPath, iconIndex: 0, description: NAME })) throw new Error("Die Verknüpfung konnte nicht angelegt werden.");
}

// true: Die Ersteinrichtung läuft, main.js macht nicht weiter.
function start({ data, cfgFile, cfg, first }) {
  if (!needed(data)) return false;
  if (!first) { app.quit(); return true; } // zweiter Doppelklick: das erste Fenster kommt nach vorn
  let win = null, root = standard();
  const info = () => ({ root, da: hasData(root), standard: same(root, standard()) }), mine = e => win && !win.isDestroyed() && e.sender === win.webContents;
  const handle = (n, fn) => ipcMain.handle("erst-" + n, async (e, ...a) => { if (!mine(e)) return null; try { return await fn(...a); } catch (x) { console.error(x); return { fehler: x.code ? "In diesen Ordner kann der Launcher nicht schreiben. Bitte nimm einen anderen." : x.message }; } });
  handle("info", info);
  handle("ordner", async () => {
    let from = root; while (!fs.existsSync(from) && path.dirname(from) !== from) from = path.dirname(from);
    const r = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"], title: "Ordner für alle Daten wählen", defaultPath: from });
    if (!r.canceled && r.filePaths[0]) root = place(r.filePaths[0]);
    return info();
  });
  handle("standard", () => { root = standard(); return info(); });
  handle("weiter", () => { check(root); return { verknuepfung: process.platform === "win32" && !hasShortcut() }; });
  handle("verknuepfung", () => { makeShortcut(); return {}; });
  handle("fertig", () => {
    check(root);
    // Nur ein anderer Ordner als Dokumente\Boat2Frendian wird gemerkt
    const c = Object.assign({}, cfg); if (!same(root, DIRS.root())) c.root = root;
    fs.mkdirSync(data, { recursive: true }); const t = cfgFile + ".erst.tmp"; fs.writeFileSync(t, JSON.stringify(c, null, 1)); fs.renameSync(t, cfgFile);
    app.relaunch(); setImmediate(() => app.exit(0)); return {};
  });
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    win = new BrowserWindow({ width: 720, height: 560, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false, backgroundColor: "#0B1110", title: NAME, autoHideMenuBar: true, icon: path.join(__dirname, "icon.ico"),
      webPreferences: { preload: path.join(__dirname, "erstpreload.js"), contextIsolation: true, nodeIntegration: false } });
    win.on("closed", () => { win = null; });
    win.loadFile(path.join(__dirname, "erststart.html"));
  });
  return true;
}
module.exports = { start, needed, place };
