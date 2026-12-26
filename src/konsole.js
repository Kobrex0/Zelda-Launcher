// Konsolen-Modus: Das Spiel füllt das Launcher-Fenster, der Home-Knopf führt zurück zur Bibliothek (Spiel angehalten),
// „Weiterspielen“ und „Schließen“ gibt es im Launcher. Die Fensterarbeit macht tools/konsole/konsole.exe, hier liegt nur der Ablauf.
// Zustände eines Spiels: start → play ⇄ home → closing (→ ask / stuck) → weg
"use strict";
const { spawn } = require("child_process"), { globalShortcut, ipcMain } = require("electron");
const fs = require("fs"), path = require("path"), readline = require("readline");
const FAKE = process.env.ZL_KONSOLE || ""; // Tests: nachgebauter Helfer (Node-Skript)
const KEYS = ["Control+Home", "Control+Shift+H"];
// Vollbild-Schalter der Emulatoren: Nur so verschwinden ihre Menüleisten. Der Helfer verkleinert das Vollbild danach auf das Launcher-Fenster.
// Dolphin zeigt mit -b nur das Spiel, ohne sein Hauptfenster. Die PC-Ports haben keine Menüleiste.
const FULL = { mesen: ["--fullscreen"], mgba: ["-f"], melonds: ["-f"], azahar: ["-f"], cemu: ["-f"], dolphin: ["-b", "-C", "Dolphin.Display.Fullscreen=False"] };
let H = null, helper = null;
const S = new Map(); // pid -> Spiel
const wait = ms => new Promise(r => setTimeout(r, ms));
const on = () => (process.platform === "win32" || !!FAKE) && H.cfg().konsole !== false;
const exe = () => FAKE || path.join(H.tools, "konsole", "konsole.exe");

function send(l) { if (!helper) startHelper(); if (helper) try { helper.stdin.write(l + "\n"); return true; } catch (e) {} return false; }
function startHelper() {
  const w = H.win(); if (!w || w.isDestroyed() || (process.platform !== "win32" && !FAKE) || !fs.existsSync(exe())) return;
  const b = w.getNativeWindowHandle(), id = String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0));
  const c = FAKE ? spawn(process.execPath, [FAKE, id], { env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: "1" }), stdio: ["pipe", "pipe", "ignore"] }) : spawn(exe(), [id], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  helper = c; c.stdin.on("error", () => {}); readline.createInterface({ input: c.stdout }).on("line", hear);
  let gone = false; const lost = () => { if (gone) return; gone = true; if (helper === c) helper = null; if (H.quit() || !S.size) return;
    // abgestürzt: Kein Spiel darf angehalten und unsichtbar zurückbleiben
    if (Date.now() - (startHelper.t || 0) < 5000) { S.forEach(x => { x.embed = false; x.state = "play"; tell(x); }); return; }
    startHelper.t = Date.now(); S.forEach(x => { if (x.embed && x.state !== "start") send("recover " + x.pid + " " + (x.hwnd || 0)); }); S.forEach(x => send("add " + x.pid + " " + (x.embed ? 1 : 0))); };
  c.on("error", lost); c.on("exit", lost);
}
// cap: Fenster des Spiels für das Abbild im Launcher (zum Streamen, siehe konsole-ui.js)
const pub = x => ({ pid: x.pid, title: x.title, state: x.state, embed: x.embed, online: x.online, cap: x.embed && x.hwnd && H.cfg().konStream === true ? "window:" + x.hwnd + ":0" : "" });
function tell(x) { const w = H.win(); if (w && !w.isDestroyed()) w.webContents.send("konsole", pub(x)); }
function set(x, state) {
  if (state === "home" && !x.online && x.embed) x.since = x.since || Date.now(); else if (x.since) { x.paused += Date.now() - x.since; x.since = 0; }
  x.state = state; tell(x);
}
function hear(l) {
  const [m, p, h] = l.trim().split(" "), x = S.get(Number(p));
  if (m === "HOME") return toggle();
  if (m === "FULL") { const w = H.win(); if (w && !w.isDestroyed()) w.setFullScreen(!w.isFullScreen()); return; }
  if (m === "MIN") { S.forEach(y => { if (y.embed && y.state === "play") { y.byMin = true; home(y); } }); return; }
  if (m === "RESTORE") { S.forEach(y => { if (y.byMin) { y.byMin = false; if (y.state === "home") resume(y); } }); return; }
  if (!x) return;
  if (m === "SHOWN") { x.last = Date.now(); if (Number(h)) x.hwnd = h; if (x.state !== "closing") set(x, "play"); }
  else if (m === "DIALOG" || m === "NOWIN") set(x, "open"); // Das Programm fragt erst etwas, oder es hat kein passendes Fenster: Launcher freigeben
  else if (m === "GO") resume(x);
  else if (m === "PAUSED") { x.hwnd = h; set(x, "home"); front(x); }
  else if (m === "ASK") set(x, "ask");
  else if (m === "STUCK") set(x, "stuck");
}
// Launcher bereit machen: Fenster nach vorn und die Seite darin bekommt die Eingaben (sonst reagiert sie nicht auf den Controller)
function front(x) {
  const w = H.win(); if (!w || w.isDestroyed() || w.isMinimized() || x.byMin || [...S.values()].some(y => y !== x && y.embed && ["start", "back", "play"].includes(y.state))) return;
  w.focus(); w.webContents.focus();
}
const newest = f => [...S.values()].filter(f).sort((a, b) => b.last - a.last)[0];
function home(x) { if (x.state !== "play" || !x.embed) return; const w = H.win(); if (H.cfg().konStream === true && w && !w.isDestroyed()) w.webContents.send("konsole", Object.assign(pub(x), { halt: true })); // Abbild anhalten, bevor das Spielfenster verschwindet, sonst blitzt es schwarz auf
  send("home " + x.pid + " " + (x.online ? 0 : 1)); }
async function resume(x) {
  if (x.busy || !["home", "play", "open", "ask", "stuck"].includes(x.state)) return; x.busy = true; x.byMin = false;
  try { S.forEach(y => { if (y !== x) home(y); }); if (x.embed) { set(x, "back"); await wait(300); } if (S.has(x.pid)) send("resume " + x.pid); } finally { x.busy = false; }
}
// Ob der Launcher gerade zu sehen ist, weiß der Helfer: Er meldet GO (weiterspielen) oder holt erst den Launcher nach vorn
function toggle() {
  const cur = newest(x => x.embed && x.state === "play"); if (cur) return home(cur);
  const last = newest(x => x.embed && ["home", "open", "ask", "stuck"].includes(x.state)); if (last) send("toggle " + last.pid);
}
function close(x, force) {
  if (force) { set(x, "closing"); if (!send("kill " + x.pid)) x.ch.kill("SIGKILL"); return; }
  if (x.state === "closing") return; set(x, "closing"); if (!send("close " + x.pid)) x.ch.kill();
}
function keys() {
  const want = [...S.values()].some(x => x.embed);
  KEYS.forEach(k => { try { if (want && !globalShortcut.isRegistered(k)) globalShortcut.register(k, toggle); else if (!want && globalShortcut.isRegistered(k)) globalShortcut.unregister(k); } catch (e) {} });
}
// Azahar und mGBA merken sich das Vollbild vom Konsolen-Modus als eigene Einstellung. Nach dem Spiel wird es wieder ausgeschaltet,
// spätestens beim nächsten Start (falls der Launcher vor dem Spiel zuging). War es vorher schon an, bleibt es an.
const FS = /^(fullscreen=)(?:1|true)\s*$/m;
const readIni = f => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return ""; } };
function fullOff(emu) {
  const c = H.cfg(), f = (c.konVoll || {})[emu]; if (!f) return; delete c.konVoll[emu];
  try { const t = readIni(f); if (FS.test(t)) fs.writeFileSync(f, t.replace(FS, (m, k) => k + (emu === "azahar" ? "false" : "0"))); } catch (e) { console.warn("Vollbild zurückstellen:", e.message); }
}
function fullKeep(emu, f) { fullOff(emu); if (f && !FS.test(readIni(f))) { const c = H.cfg(); (c.konVoll = c.konVoll || {})[emu] = f; } }
// Gestartetes Programm anmelden. embed: ins Launcher-Fenster legen. online: beim Zurückkehren nicht anhalten.
function add(ch, o) {
  if (!ch || !ch.pid || ch.exitCode !== null || ch.signalCode !== null) return;
  const x = ch.__kon = { pid: ch.pid, ch, title: o.title, embed: !!o.embed, online: !!o.online, state: "start", last: Date.now(), paused: 0, since: 0 };
  const end = () => { if (S.get(x.pid) !== x) return; S.delete(x.pid); if (x.since) { x.paused += Date.now() - x.since; x.since = 0; } const was = x.state; x.state = "gone"; keys(); tell(x); if (x.embed && (was === "play" || was === "ask")) front(x); };
  S.forEach(home); S.set(x.pid, x); ch.on("exit", end); ch.on("error", end); keys(); tell(x);
  if (!send("add " + x.pid + " " + (x.embed ? 1 : 0))) { x.embed = false; set(x, "play"); }
}
module.exports = {
  init(o) {
    H = o; const by = f => (_, pid, a) => { const x = S.get(Number(pid)); if (x) f(x, a); return !!x; };
    ipcMain.handle("konsole-list", () => [...S.values()].map(pub));
    ipcMain.handle("konsole-home", by(home)); ipcMain.handle("konsole-resume", by(x => { resume(x); })); ipcMain.handle("konsole-close", by((x, f) => close(x, f === true)));
    ipcMain.handle("konsole-set", async (_, v) => { if (typeof v === "boolean") { H.cfg().konsole = v; await H.save(); } return H.cfg().konsole !== false; });
    ipcMain.handle("konsole-stream", async (_, v) => { if (typeof v === "boolean") { H.cfg().konStream = v; await H.save(); S.forEach(tell); } return H.cfg().konStream === true; });
  },
  // Kommt dieser Start ins Launcher-Fenster? Nicht, wenn man die Menüs des Programms oder weitere Fenster daneben braucht.
  wants: (emu, mode, custom, menus) => on() && !menus && mode !== "netplay" && mode !== "ap" && !["ukmm", "bizhawk"].includes(emu),
  args: (emu, custom) => custom ? [] : FULL[emu] || [],
  add, fullOff, fullKeep, paused: ch => { const x = ch.__kon; return x ? x.paused + (x.since ? Date.now() - x.since : 0) : 0; }
};
