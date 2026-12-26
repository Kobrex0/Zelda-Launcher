const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path"), fs = require("fs"), fsp = fs.promises, { spawn, execFile } = require("child_process");
const EMU = require("./emulators");
const { ZELDA } = require("./games");

// Seit 0.9.13 heißt der Launcher "Boat2Frendian". Einstellungen, Spielzeiten usw. bleiben im alten Ordner
// (%APPDATA%\The Legend of Zelda Launcher), damit nach der Umbenennung alles weiter gefunden wird.
const APP_NAME = "Boat2Frendian", OLD_DATA_NAME = "The Legend of Zelda Launcher";
try { if (app.getPath("userData") === path.join(app.getPath("appData"), app.getName())) app.setPath("userData", path.join(app.getPath("appData"), OLD_DATA_NAME)); } catch (e) {}
const DATA = app.getPath("userData");
// ----- Mehrere Fenster gleichzeitig: das erste Fenster ist die Haupt-Instanz, jedes weitere bekommt einen eigenen
// Browser-Datenordner (sonst sperren sich die Fenster gegenseitig Cache/LocalStorage). Einstellungen teilen sich alle.
const INSTANCE = (() => {
  if (process.env.ZL_FORCE_INSTANCE !== "2" && app.requestSingleInstanceLock()) return 1;
  for (let n = 2; n < 20; n++) {
    const dir = path.join(DATA, "Instanzen", String(n)), lock = path.join(dir, "instanz.pid");
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    try { const pid = Number(fs.readFileSync(lock, "utf8")); if (pid && pid !== process.pid) { try { process.kill(pid, 0); continue; } catch (e) { if (e.code === "EPERM") continue; } } } catch (e) {}
    try { fs.writeFileSync(lock, String(process.pid)); } catch (e) { continue; }
    app.setPath("sessionData", dir);
    app.on("will-quit", () => { try { if (Number(fs.readFileSync(lock, "utf8")) === process.pid) fs.unlinkSync(lock); } catch (e) {} });
    return n;
  }
  app.setPath("sessionData", path.join(DATA, "Instanzen", "p" + process.pid)); return 99;
})();
app.on("second-instance", () => {}); // weitere Fenster sind erlaubt, die Haupt-Instanz lässt sie einfach laufen
const CFG = path.join(DATA, "config.json");
let win, cfg = { romDirs: [], files: {}, cands: {}, lang: {}, custom: {}, emuPaths: {}, play: {} };
// Ist die Datei kaputt (z. B. Stromausfall beim Schreiben), gilt die Kopie von vorher. Ohne sie wären der eigene Saves-Ordner und die Randomizer-Seeds vergessen.
const CFG_BAK = CFG + ".sicherung", readCfg = f => { const j = JSON.parse(fs.readFileSync(f, "utf8")); if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("keine Einstellungen"); return j; };
try { cfg = Object.assign(cfg, readCfg(CFG)); }
catch (e) { if (fs.existsSync(CFG)) try { fs.copyFileSync(CFG, CFG + ".defekt"); cfg = Object.assign(cfg, readCfg(CFG_BAK)); fs.copyFileSync(CFG_BAK, CFG); } catch (x) { console.error("Einstellungen:", x.message); } }
// 1.0: Der Datenordner heißt jetzt Dokumente\Boat2Frendian (vorher Dokumente\Zelda Launcher). Normalerweise benennt
// ZUSAMMENSETZEN.bat (über ORDNER-UMBENENNEN.bat) ihn um. Hat das nicht geklappt, versucht es der Launcher selbst (nur wenn er nicht selbst darin liegt).
// Danach werden alle gespeicherten Pfade, die in den alten Ordner zeigen, auf den neuen umgeschrieben.
let ROOT_MOVED = 0;
(function dataRootMove() {
  try {
    const docs = (() => { try { return app.getPath("documents"); } catch (e) { return app.getPath("home"); } })();
    const OLD = path.join(docs, "Zelda Launcher"), NEU = path.join(docs, "Boat2Frendian");
    const under = (p, d) => { const r = path.relative(d, p); return r === "" || (!!r && !r.startsWith("..") && !path.isAbsolute(r)); };
    if (INSTANCE === 1 && fs.existsSync(OLD) && !fs.existsSync(NEU) && !under(process.execPath, OLD)) { try { fs.renameSync(OLD, NEU); } catch (e) { console.error("Umbenennen ging nicht:", e.message); } }
    if (!fs.existsSync(NEU)) return;
    const lo = OLD.toLowerCase();
    const fix = v => {
      if (typeof v === "string") { const l = v.toLowerCase(); if (l === lo || l.startsWith(lo + "\\") || l.startsWith(lo + "/")) { ROOT_MOVED++; return NEU + v.slice(OLD.length); } return v; }
      if (Array.isArray(v)) return v.map(fix);
      if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[fix(k)] = fix(v[k]); return o; }
      return v;
    };
    const c2 = fix(cfg);
    if (ROOT_MOVED) { Object.keys(cfg).forEach(k => delete cfg[k]); Object.assign(cfg, c2); const t = CFG + ".umzug.tmp"; fs.writeFileSync(t, JSON.stringify(cfg, null, 1)); fs.renameSync(t, CFG); }
  } catch (e) { console.error(e); }
})();
// Standard-Ordner für die Spieldateien: Dokumente\Boat2Frendian\Resourcen\Spiele (immer dabei, steht ganz oben)
const DIRS = require("./dirs.js"); DIRS.init(() => cfg);
const SAVES = require("./saves.js"); SAVES.setWindow(INSTANCE);
const SICHER = require("./sicherung.js");
const SHIP = require("./ship.js");
// Nach dem Umbenennen des Datenordners zeigen Spielstand-Verknüpfungen (Azahar, Cemu, SoH, 2S2H) noch in den alten Ordner
try { const docs = (() => { try { return app.getPath("documents"); } catch (e) { return app.getPath("home"); } })(), OLD = path.join(docs, "Zelda Launcher"), NEU = path.join(docs, "Boat2Frendian");
  if (INSTANCE === 1 && !fs.existsSync(OLD) && fs.existsSync(NEU)) { const env = {}; try { env.appData = app.getPath("appData"); } catch (x) {} env.documents = docs; SAVES.relinkAll(cfg, env, cfg.emuPaths || {}, OLD, NEU); } } catch (e) { console.error(e); }
const VERSION = require("../package.json").version;
// Angezeigte Version (Kai): 1.0.0 -> "1.0", 1.0.1 -> "1.01", 1.0.2 -> "1.02" … Intern bleibt die normale Versionsnummer zum Vergleichen.
function showVer(v) { const m = String(v || "").match(/^(\d+)\.(\d+)\.(\d+)/); if (!m || +m[1] < 1) return String(v || ""); return +m[2] === 0 ? m[1] + "." + (+m[3] === 0 ? "0" : String(+m[3]).padStart(2, "0")) : m[1] + "." + m[2] + "." + m[3]; }
const SHOW_VERSION = showVer(VERSION);
let ROM_DEFAULT = DIRS.get("roms");
function fixRomDirs() {
  ROM_DEFAULT = DIRS.get("roms");
  try { fs.mkdirSync(ROM_DEFAULT, { recursive: true }); } catch (e) {}
  cfg.romDirs = [ROM_DEFAULT].concat((cfg.romDirs || []).filter(x => path.resolve(x).toLowerCase() !== ROM_DEFAULT.toLowerCase()));
  cfg.romDefault = ROM_DEFAULT;
}
fixRomDirs();
try { require("./steuerung.js").preset(cfg); } catch (e) { console.error("Steuerung:", e); }
["saves", "covers", "patches", "mods", "rando", "ap", "inbox"].forEach(k => { try { fs.mkdirSync(DIRS.get(k), { recursive: true }); } catch (e) {} });
const BIOS = require("./bios.js"); try { BIOS.folder(); } catch (e) { console.error(e); }
// Alle Fenster teilen sich config.json: vor dem Speichern nichts überschreiben, was ein anderes Fenster gerade geschrieben hat
let lastCfg = "";
try { lastCfg = fs.readFileSync(CFG, "utf8"); } catch (e) {}
function reloadCfg() {
  if (savesOpen > 0) return false;
  let txt; try { txt = fs.readFileSync(CFG, "utf8"); } catch (e) { return false; }
  if (!txt || txt === lastCfg) return false;
  try { const o = JSON.parse(txt); lastCfg = txt; Object.assign(cfg, o); fixRomDirs(); return true; } catch (e) { return false; }
}
// Solange ein Speichern läuft, nicht neu laden: Sonst käme der ältere Stand aus der Datei zurück und eine Änderung ginge verloren.
let saving = Promise.resolve(), savesOpen = 0;
// Erst ganz auf die Platte schreiben, dann umbenennen: Auch bei einem Stromausfall ist die Datei nie leer oder halb. Danach dasselbe mit der Kopie.
async function writeCfg(file, txt) {
  const tmp = file + "." + process.pid + ".tmp", h = await fsp.open(tmp, "w"); try { await h.writeFile(txt); await h.sync(); } finally { await h.close(); }
  try { await fsp.rename(tmp, file); } catch (e) { await fsp.writeFile(file, txt); fsp.unlink(tmp).catch(() => {}); }
}
const save = () => (savesOpen++, saving = saving.then(async () => { const txt = JSON.stringify(cfg, null, 1); lastCfg = txt; await writeCfg(CFG, txt); await writeCfg(CFG_BAK, txt); }).catch(() => {}).finally(() => { savesOpen--; }));
fs.watchFile(CFG, { interval: 1500 }, () => { if (reloadCfg() && win && !win.isDestroyed()) win.webContents.send("cfg-changed"); });
// Oberflächen-Einstellungen (Name, Farbschema …) für weitere Fenster mitgeben
const UI_STATE = path.join(DATA, "ui-state.json");
ipcMain.on("ui-get", e => { let o = {}; try { o = JSON.parse(fs.readFileSync(UI_STATE, "utf8")); } catch (x) {} e.returnValue = { version: VERSION, show: SHOW_VERSION, instance: INSTANCE, ui: o, relays: process.env.ZL_RELAYS ? process.env.ZL_RELAYS.split(",") : null }; });
ipcMain.on("ui-save", (_, o) => { if (o && typeof o === "object") fsp.writeFile(UI_STATE, JSON.stringify(o)).catch(() => {}); });

function sevenZip() {
  const p = require("7zip-bin").path7za;
  return p.replace("app.asar", "app.asar.unpacked");
}

// Verständliche Meldungen statt „fetch failed“ und „HTTP 403“
const netFetch = (url, o) => fetch(url, o).catch(x => { console.error(x); throw new Error("Keine Verbindung zu " + new URL(url).hostname + ". Bist du online?"); });
async function getJSON(url) {
  const r = await netFetch(url, { headers: { "User-Agent": "zelda-launcher", Accept: "application/vnd.github+json" } });
  if ((r.status === 403 || r.status === 429) && r.headers.get("x-ratelimit-remaining") === "0") throw new Error("GitHub lässt gerade keine weiteren Abfragen zu. Bitte in einer Stunde nochmal versuchen.");
  if (!r.ok) throw new Error("HTTP " + r.status + " bei " + url);
  return r.json();
}

async function findDownload(id) {
  const e = EMU[id];
  if (e.gh) {
    // Passende Windows-Datei wählen: keine Cores (libretro), keine anderen Systeme, keine Installer.
    // Bevorzugt "msvc"-Builds. Hat das neueste Release keine, die nächsten Releases probieren.
    const pick = rel => {
      const L = (rel.assets || []).filter(a => e.asset.test(a.name) && !/arm|aarch64|debug|pdb|installer|setup|libretro|android|linux|macos|ios|tvos|appimage|source|symbols|\.exe$/i.test(a.name));
      L.sort((x, y) => (/msvc/i.test(y.name) ? 1 : 0) - (/msvc/i.test(x.name) ? 1 : 0)); return L[0];
    };
    let rel = await getJSON(`https://api.github.com/repos/${e.gh}/releases/latest`), a = pick(rel);
    if (!a) { const all = await getJSON(`https://api.github.com/repos/${e.gh}/releases?per_page=8`); for (const r of all) { if (r.draft) continue; a = pick(r); if (a) { rel = r; break; } } }
    if (!a) throw new Error("Keine Windows-Datei in den letzten Releases gefunden.");
    return { url: a.browser_download_url, name: a.name, version: rel.tag_name };
  }
  // Dolphin: zuerst die Schnittstelle, die auch Dolphins eigene Update-Suche benutzt. Die Download-Seite prüft neuerdings,
  // ob ein Browser sie öffnet, und zeigt dem Launcher dann keinen Link.
  if (e.fixed) return { url: e.fixed.url, name: path.basename(e.fixed.url), version: e.fixed.version };
  if (e.latest) { try { const j = await getJSON(e.latest.url), a = (j.artifacts || []).find(x => x.system === e.latest.system && /^https:\/\/dl\.dolphin-emu\.org\/.+\.7z$/i.test(x.url)); if (a) return { url: a.url, name: path.basename(a.url), version: j.shortrev || path.basename(a.url) }; } catch (x) { console.warn(e.name + ":", x.message); } }
  const html = await (await netFetch(e.scrape.url)).text();
  const m = html.match(e.scrape.re);
  if (!m) throw new Error("Download-Link nicht gefunden. Du kannst " + e.name + " auch selbst von " + e.page + " laden und beim Spiel unter „Eigenes Programm wählen“ auswählen.");
  return { url: m[0], name: path.basename(m[0]), version: path.basename(m[0]) };
}

async function findExe(dir, re, depth = 0) {
  for (const f of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isFile() && re.test(f.name)) return p;
    if (f.isDirectory() && depth < 4) { const r = await findExe(p, re, depth + 1); if (r) return r; }
  }
  return null;
}

// Dateien und Ordner neben der Programmdatei, die dem Benutzer gehören (Einstellungen, Schlüssel, portable Daten)
const USER_ITEMS = ["portable", "User", "user", "portable.txt", "portable.ini", "config.ini", "qt-config.ini", "settings.xml", "settings.json", "keys.txt", "mlc01", "controllerProfiles", "gameProfiles", "melonDS.toml", "melonDS.ini", "boat2frendian.cfg", "cores", "shipofharkinian.json", "2ship2harkinian.json", "oot.otr", "oot-mq.otr", "mm.otr", "oot.o2r", "oot-mq.o2r", "mm.o2r", "mods", "Save", "saves", "sdmc", "nand", "Debugger"];
// Pro Emulator läuft immer nur eine Installation. Ein zweiter Klick wartet auf dieselbe, sonst überschreiben sich beide.
const installing = new Map();
function install(id) {
  if (!Object.prototype.hasOwnProperty.call(EMU, id)) return Promise.reject(new Error("Unbekannter Emulator."));
  if (!installing.has(id)) installing.set(id, installNow(id).finally(() => installing.delete(id)));
  return installing.get(id);
}
// Läuft das Programm noch? Windows sperrt die .exe dann gegen Schreiben.
function exeBusy(f) { try { fs.closeSync(fs.openSync(f, "r+")); return false; } catch (e) { return /EBUSY|EPERM|EACCES|ETXTBSY/.test(e.code || ""); } }
async function installNow(id) {
  const e = EMU[id], send = (msg, pct) => { if (win && !win.isDestroyed()) win.webContents.send("emu-progress", { id, msg, pct }); };
  const cur = cfg.emuPaths[id] && cfg.emuPaths[id].exe;
  if (cur && fs.existsSync(cur) && exeBusy(cur)) throw new Error(e.name + " läuft gerade. Bitte schließen und nochmal versuchen.");
  send("Suche neueste Version …", 0);
  const d = e.bundle ? { version: e.ver } : await findDownload(id);
  // Erst in einen leeren Ordner entpacken und dann über den alten kopieren: Einstellungen, Schlüssel,
  // portable Benutzerordner und Spielstand-Verknüpfungen im Emulator-Ordner bleiben beim Update erhalten
  const dest = path.join(DIRS.get("emus"), id), tmp = dest + ".neu";
  await fsp.rm(tmp, { recursive: true, force: true });
  await fsp.mkdir(tmp, { recursive: true });
  // Mitgeliefertes Programm: liegt schon als Archiv im Launcher
  const file = e.bundle ? path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "tools", e.bundle) : path.join(DIRS.get("emus"), d.name);
  if (e.bundle && !fs.existsSync(file)) { await fsp.rm(tmp, { recursive: true, force: true }); throw new Error(e.name + " fehlt im Launcher-Ordner (tools\\" + e.bundle + ")."); }
  if (!e.bundle) {
  const weg = () => fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}), r = await netFetch(d.url, { headers: { "User-Agent": "zelda-launcher" } }).catch(async x => { await weg(); throw x; });
  if (!r.ok) await weg();
  if (!r.ok) throw new Error("Download fehlgeschlagen (HTTP " + r.status + ")");
  const total = +r.headers.get("content-length") || 0; let got = 0;
  try {
    await require("stream/promises").pipeline(r.body, async function* (src) { for await (const b of src) { got += b.length; if (total) send("Lade " + d.name, Math.round(got / total * 90)); yield b; } }, fs.createWriteStream(file));
    if (total && !r.headers.get("content-encoding") && got !== total) throw new Error("unvollständig");
  } catch (x) {
    await fsp.rm(file, { force: true }).catch(() => {}); await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw new Error(x.code === "ENOSPC" ? "Auf dem Laufwerk ist kein Platz mehr." : "Der Download wurde unterbrochen. Bitte nochmal versuchen.");
  }
  }
  send("Entpacke …", 92);
  try { await new Promise((res, rej) => execFile(sevenZip(), ["x", "-y", "-o" + tmp, file], { maxBuffer: 64 * 1024 * 1024 }, err => err ? rej(err) : res())); }
  catch (x) { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); if (!e.bundle) await fsp.rm(file, { force: true }).catch(() => {}); console.error(x); throw new Error(e.name + " ließ sich nicht entpacken. Bitte nochmal versuchen."); }
  if (!e.bundle) await fsp.rm(file, { force: true });
  const exeTmp = await findExe(tmp, e.exe);
  if (!exeTmp) { await fsp.rm(tmp, { recursive: true, force: true }); throw new Error("Programmdatei nach dem Entpacken nicht gefunden."); }
  await fsp.mkdir(dest, { recursive: true });
  try { await fsp.cp(tmp, dest, { recursive: true, force: true }); }
  catch (x) { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); throw new Error(/EBUSY|EPERM|EACCES/.test(x.code || x.message) ? e.name + " läuft gerade oder eine Datei ist gesperrt. Bitte schließen und nochmal versuchen." : x.message); }
  await fsp.rm(tmp, { recursive: true, force: true });
  // Die neue Programmdatei nehmen, nicht eine alte aus einem anders benannten Unterordner
  const exe = path.join(dest, path.relative(tmp, exeTmp));
  // Liegt die neue Version in einem anderen Unterordner (z. B. Cemu_2.6 -> Cemu_2.7), die Benutzerdaten mitnehmen
  const old = cfg.emuPaths[id] && cfg.emuPaths[id].exe, od = old && path.dirname(old), nd = path.dirname(exe);
  if (od && path.resolve(od).toLowerCase() !== path.resolve(nd).toLowerCase() && (path.resolve(od).toLowerCase() + path.sep).startsWith(path.resolve(dest).toLowerCase() + path.sep)) {
    for (const n of USER_ITEMS) { const a = path.join(od, n), b = path.join(nd, n); try { if (fs.existsSync(a) && !fs.existsSync(b)) fs.renameSync(a, b); } catch (x) {} }
  }
  cfg.emuPaths[id] = { exe, version: d.version }; await save(); applyPads(id);
  send("Fertig: " + d.version, 100);
  return cfg.emuPaths[id];
}

const norm = s => s.toLowerCase().replace(/[’'_.\-]/g, " ").replace(/\s+/g, " ");
// Hier liegen Kopien und erzeugte Spieldateien (z. B. Seeds), keine Spiele: beim Suchen auslassen, auch wenn jemand den ganzen Datenordner hinzufügt
const OWN_DIRS = ["inbox", "saves", "mods", "rando", "ap", "emus"];
async function walk(dir, out, depth = 0) {
  // Entpacktes Wii-U-Spiel (code, content, meta): nur die .rpx in "code" zählt, die tausenden Dateien in "content" nicht durchsuchen
  if (depth > 0 && fs.existsSync(path.join(dir, "code")) && fs.existsSync(path.join(dir, "meta", "meta.xml"))) {
    try { for (const n of await fsp.readdir(path.join(dir, "code"))) if (/\.rpx$/i.test(n)) out.push(path.join(dir, "code", n)); } catch (e) {}
    return;
  }
  let list; try { list = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const f of list) {
    const p = path.join(dir, f.name);
    if (f.isDirectory() && depth < 5) { if (!OWN_DIRS.some(k => samePath(DIRS.get(k), p))) await walk(p, out, depth + 1); } else if (f.isFile()) out.push(p);
  }
}
const ROMID = require("./romid.js");
const REGPREF = { D: 0, P: 1, X: 1, Y: 1, E: 2, U: 3, F: 4, S: 4, I: 4, H: 4, J: 5, K: 6 };
function candInfo(p) { const r = ROMID.identify(p); return { p, region: r.region || null, reg: r.reg || null, langs: r.langs || null, trans: r.trans || null }; }
// Gleiche Datei nicht doppelt aufnehmen: gleicher Pfad (auch über überlappende Ordner, Groß/Klein, Verknüpfungen)
// oder dieselbe Datei als Kopie an zwei Orten (gleicher Name und gleiche Größe)
const realKey = p => { try { return fs.realpathSync.native(p).toLowerCase(); } catch (e) { return path.resolve(p).toLowerCase(); } };
const sizeOf = p => { try { return fs.statSync(p).size; } catch (e) { return -1; } };
// Verschiedene Regionen sind nie dieselbe Datei: Bei entpackten Wii-U-Spielen heißt die .rpx in jeder Region gleich.
function sameFile(a, b) { return realKey(a) === realKey(b) || (path.basename(a).toLowerCase() === path.basename(b).toLowerCase() && sizeOf(a) === sizeOf(b)); }
function addCand(key, c) {
  cfg.cands[key] = cfg.cands[key] || []; const L = cfg.cands[key], i = L.findIndex(x => (x.reg || null) === (c.reg || null) && sameFile(x.p, c.p));
  if (i < 0) { L.push(c); return; }
  // Kopie: die Datei im Spiele-Ordner bevorzugen
  const inDef = p => realKey(p).startsWith(realKey(ROM_DEFAULT) + path.sep.toLowerCase());
  if (!inDef(L[i].p) && inDef(c.p)) L[i] = c;
}
async function scan() {
  const raw = []; for (const d of cfg.romDirs) await walk(d, raw);
  // In Cemu installierte Wii-U-Spiele (mlc01\usr\title\00050000) werden mitgefunden, aber nie verschoben
  if (cfg.emuPaths.cemu && cfg.emuPaths.cemu.exe) { try { const t = path.join(SAVES.cemuPaths(cfg.emuPaths.cemu.exe, padEnv()).mlc, "usr", "title", "00050000"); if (fs.existsSync(t)) await walk(t, raw, 0); } catch (e) {} }
  const seen = new Set(), all = raw.filter(p => { const k = realKey(p); if (seen.has(k)) return false; seen.add(k); return true; });
  const before = cfg.cands || {}; cfg.cands = {};
  const games = ZELDA.flatMap(s => s.g), exts = new Set(games.flatMap(g => g.ext || []));
  for (const p of all) {
    const ext = path.extname(p).toLowerCase(); if (!exts.has(ext)) continue;
    const id = ROMID.identify(p), info = { p, region: id.region || null, reg: id.reg || null, langs: id.langs || null, trans: id.trans || null };
    SORTER.matchKeys(p, games).forEach(k => addCand(k, info));
  }
  // Dateien, die du selbst gewählt hast, bleiben in der Auswahl
  Object.keys(cfg.files).forEach(key => { const f = cfg.files[key]; if (f && fs.existsSync(f)) { addCand(key, candInfo(f)); const c = cfg.cands[key].find(x => x.p === f) || cfg.cands[key].find(x => (x.reg || null) === candInfo(f).reg && sameFile(x.p, f)); if (c && c.p !== f) { if ((cfg.picked || {})[key] === f) cfg.picked[key] = c.p; cfg.files[key] = c.p; } } });
  let found = 0;
  Object.keys(cfg.cands).forEach(key => {
    const L = cfg.cands[key].sort((a, b) => (b.trans ? 1 : 0) - (a.trans ? 1 : 0) || (REGPREF[a.reg] ?? 9) - (REGPREF[b.reg] ?? 9) || a.p.localeCompare(b.p));
    if (!(cfg.files[key] && fs.existsSync(cfg.files[key]))) { cfg.files[key] = L[0].p; found++; }
    // Übersetzte Version neu dazugekommen: gleich diese nehmen. Eine spätere eigene Auswahl bleibt.
    else if (L[0].trans && !(before[key] || []).some(c => c.trans)) cfg.files[key] = L[0].p;
  });
  await save(); return found;
}
ipcMain.handle("set-file", async (_, key, p) => {
  const L = (cfg.cands || {})[key] || []; if (!L.some(c => c.p === p)) throw new Error("Datei nicht in der Liste.");
  cfg.files[key] = p; (cfg.picked = cfg.picked || {})[key] = p; await save(); return p; // picked: selbst gewählt, vor dem Start nicht mehr fragen
});
ipcMain.handle("set-lang", async (_, title, lang) => {
  cfg.lang = cfg.lang || {}; if (lang && /^[a-z]{2}$/.test(lang)) cfg.lang[title] = lang; else delete cfg.lang[title]; await save(); return true;
});
// Sprache an Dolphin übergeben (gilt nur für diesen Start, ändert nichts an Dolphins eigenen Einstellungen)
const GC_LANG = { en: 0, de: 1, fr: 2, es: 3, it: 4, nl: 5 }, WII_LANG = { ja: 0, en: 1, de: 2, fr: 3, es: 4, it: 5, nl: 6 };
function langArgs(g) {
  const l = (cfg.lang || {})[g.t]; if (!l || g.emu !== "dolphin" || cfg.custom[g.t]) return [];
  const a = []; if (GC_LANG[l] != null) a.push("-C", "Dolphin.Core.SelectedLanguage=" + GC_LANG[l]); if (WII_LANG[l] != null) a.push("-C", "SYSCONF.IPL.LNG=" + WII_LANG[l]); return a;
}

// Eigenes Programm: Ist es derselbe Emulator, braucht er auch dieselben Schalter (Cemu startet ein Spiel nur mit -g)
function customArgs(g) { const E = EMU[g.emu]; return E && !E.noRom && E.exe.test(path.basename(cfg.custom[g.t])) ? r => r ? E.args(r) : [] : r => r ? [r] : []; }
function emuFor(g) { return cfg.custom[g.t] ? { exe: cfg.custom[g.t], args: customArgs(g) } : (EMU[g.emu] && cfg.emuPaths[g.emu] ? { exe: cfg.emuPaths[g.emu].exe, args: EMU[g.emu].args } : null); }

const PADS = require("./padcfg.js");
const RANDO = require("./rando.js");
const ACH = require("./achievements.js");
RANDO.init({ cfg: () => cfg, save, reload: reloadCfg, EMU, sevenZip, games: () => ZELDA.flatMap(s => s.g), win: () => win });
function padEnv() { const e = {}; try { e.documents = app.getPath("documents"); } catch (x) {} try { e.appData = app.getPath("appData"); } catch (x) {} e.localAppData = process.env.LOCALAPPDATA || (e.appData ? path.join(path.dirname(e.appData), "Local") : ""); return e; }
function applyPads(id) { const e = cfg.emuPaths[id]; try { return e ? PADS.apply(id, e.exe, cfg, padEnv()) : false; } catch (x) { console.error(x); return false; } }
ipcMain.handle("pads-save", async (_, pads, info) => {
  cfg.pads = pads && typeof pads === "object" ? pads : {}; if (info && typeof info === "object") cfg.padInfo = { kind: String(info.kind || ""), id: String(info.id || "").slice(0, 200) };
  await save(); return ["dolphin", "mgba", "cemu"].filter(applyPads).map(id => EMU[id].name);
});
// Mit welchem Controller gerade gespielt wird. Emulatoren brauchen je nach Art einen anderen Gerätenamen, geschrieben wird er beim Spielstart.
ipcMain.handle("pad-info", async (_, info) => { cfg.padInfo = { kind: String(info && info.kind || ""), id: String(info && info.id || "").slice(0, 200) }; await save(); return cfg.padInfo; });
// Zugeordnete Spieldateien, die es nicht mehr gibt (gelöscht oder Laufwerk nicht angeschlossen)
function missingFiles() { return Object.keys(cfg.files || {}).filter(k => cfg.files[k] && !fs.existsSync(cfg.files[k])); }
ipcMain.handle("state", () => ({ version: VERSION, missing: missingFiles(), dirs: DIRS.info(), cats: PADS.CATS, cfg, emus: Object.fromEntries(Object.entries(EMU).map(([k, v]) => [k, { name: v.name, systems: v.systems, page: v.page, noRom: !!v.noRom, opt: !!v.opt, note: v.note || "" }])) }));
ipcMain.handle("install", (_, id) => install(id));
ipcMain.handle("add-dir", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openDirectory"], title: "Ordner mit deinen Spielen wählen", defaultPath: ROM_DEFAULT });
  if (r.canceled) return null; if (!cfg.romDirs.includes(r.filePaths[0])) cfg.romDirs.push(r.filePaths[0]); return scan();
});
ipcMain.handle("rm-dir", async (_, d) => { if (d === ROM_DEFAULT) return; cfg.romDirs = cfg.romDirs.filter(x => x !== d); await save(); });
ipcMain.handle("scan", async () => { await sortRoms(); const n = await scan(); migrateSaves(); autoPatch(); return n; });
// ----- Fan-Übersetzungen: Patch-Datei des Benutzers auf seine eigene Spieldatei anwenden -----
const PATCHER = require("./patcher.js");
const patching = new Set();
function patchState(title) {
  const L = ((cfg.cands || {})[title + "#0"] || []).filter(c => fs.existsSync(c.p)), f = PATCHER.find(title), P = PATCHER.PATCHES[title];
  return { patch: f.main ? path.basename(f.main) : null, original: (L.find(c => !c.trans) || {}).p || null, translated: (L.find(c => c.trans) || {}).p || null, busy: patching.has(title), lang: P.lang, page: P.page };
}
async function runPatch(title) {
  if (patching.has(title)) throw new Error("Die Übersetzung wird gerade erstellt.");
  patching.add(title); const send = (pct, done) => { if (win && !win.isDestroyed()) win.webContents.send("patch-progress", { title, pct, done: !!done }); };
  try {
    const out = await PATCHER.run(title, patchState(title).original, p => send(p));
    const key = title + "#0"; cfg.cands[key] = (cfg.cands[key] || []).filter(c => c.p !== out); cfg.cands[key].unshift(candInfo(out)); cfg.files[key] = out;
    cfg.patched = Object.assign({}, cfg.patched, { [title]: true }); await save(); return out;
  } finally { patching.delete(title); send(100, true); }
}
// Sind Original und Patch da, übersetzt der Launcher einmal von selbst. Danach (oder nach einem Fehler mit derselben Datei) nur noch auf Knopfdruck.
async function autoPatch() {
  if (INSTANCE !== 1) return;
  await PATCHER.collect(sevenZip);
  for (const title of Object.keys(PATCHER.PATCHES)) {
    try {
      let s = patchState(title); if (s.busy || s.translated || !s.original || (cfg.patched || {})[title]) continue;
      if (!s.patch) { let d = ""; try { d = app.getPath("downloads"); } catch (e) {} if (!d || !(await PATCHER.fromDownloads(title, d, sevenZip))) continue; s = patchState(title); }
      const mark = s.original + "|" + sizeOf(s.original) + "|" + s.patch + "|" + (PATCHER.find(title).fix ? 1 : 0); if ((cfg.patchFail || {})[title] === mark) continue;
      const tell = msg => { if (win && !win.isDestroyed()) win.webContents.send("game-error", { title, info: true, msg }); };
      try { await runPatch(title); tell("Die Übersetzung (" + s.lang + ") ist fertig."); }
      catch (e) { cfg.patchFail = Object.assign({}, cfg.patchFail, { [title]: mark }); await save(); tell(e.message); }
    } catch (e) { console.error(e); }
  }
}
const patchTitle = t => { if (!Object.prototype.hasOwnProperty.call(PATCHER.PATCHES, t)) throw new Error("Für dieses Spiel gibt es keine Übersetzung."); return t; };
ipcMain.handle("patch-info", async (_, t) => { patchTitle(t); await PATCHER.collect(sevenZip); return patchState(t); });
ipcMain.handle("patch-run", (_, t) => runPatch(patchTitle(t)));
ipcMain.handle("patch-add", async (_, t) => {
  patchTitle(t); let dir; try { dir = app.getPath("downloads"); } catch (e) {}
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], title: "Patch-Datei wählen", defaultPath: dir, filters: [{ name: "Patch-Dateien", extensions: ["xdelta", "zip", "7z", "rar"] }] });
  if (r.canceled) return false;
  if (!(await PATCHER.add(t, r.filePaths[0], sevenZip))) throw new Error("In dieser Datei ist kein passender Übersetzungs-Patch.");
  return true;
});
// ----- ROMs einsortieren (Einsortier-Ordner und Spiele-Ordner) -----
const SORTER = require("./sorter.js");
let sorting = null;
function sortRoms() {
  if (sorting) return sorting;
  sorting = (async () => {
    let r; try { r = await SORTER.sortAll({ games: ZELDA.flatMap(s => s.g), sevenZip: (() => { try { return sevenZip(); } catch (e) { return null; } })(),
      onMove: (from, to) => { const f = path.resolve(from).toLowerCase();
        (function walk(o) { if (!o || typeof o !== "object") return; for (const k of Object.keys(o)) { if (typeof o[k] === "string" && path.isAbsolute(o[k]) && path.resolve(o[k]).toLowerCase() === f) o[k] = to; else walk(o[k]); } })(cfg); } }); }
    catch (e) { console.error(e); r = null; }
    if (r && (r.moved.length || r.unknown || r.dup)) { await save(); if (win && !win.isDestroyed()) win.webContents.send("roms-sorted", { moved: r.moved.length, games: [...new Set(r.moved.map(x => x.title))], unknown: r.unknown, dup: r.dup }); }
    return r;
  })().finally(() => { sorting = null; });
  return sorting;
}
// Einsortier-Ordner beobachten: neue Dateien werden ein paar Sekunden nach dem Reinlegen einsortiert
let inboxWatch = null, inboxTimer = null, inboxPath = "";
function watchInbox() {
  const d = DIRS.get("inbox"); if (inboxWatch && inboxPath === d) return;
  try { if (inboxWatch) inboxWatch.close(); } catch (e) {} inboxWatch = null; inboxPath = d;
  try { fs.mkdirSync(d, { recursive: true }); inboxWatch = fs.watch(d, { recursive: true }, () => { clearTimeout(inboxTimer); inboxTimer = setTimeout(inboxRun, 6000); }); } catch (e) { console.error(e); }
}
async function inboxRun() {
  const r = await sortRoms();
  if (r && r.moved.length) { await scan(); migrateSaves(); if (win && !win.isDestroyed()) win.webContents.send("cfg-changed"); autoPatch(); }
  // Dateien, die noch kopiert wurden, später nochmal versuchen
  if (r && r.pending) { clearTimeout(inboxTimer); inboxTimer = setTimeout(inboxRun, 15000); }
}
// Gefundene Spielstände an ihren Platz im Saves-Ordner verschieben (nur wenn gerade kein Spiel läuft)
let running = 0;
function migrateSaves() {
  if (running > 0) return [];
  const env = padEnv(); const de = cfg.emuPaths.dolphin; if (de && de.exe && fs.existsSync(de.exe)) { try { env.dolphinUser = path.dirname(PADS.dolphinConf(de.exe, env)); } catch (x) {} }
  let moved = []; try { moved = SAVES.migrateAll(ZELDA.flatMap(s => s.g), cfg, env, cfg.emuPaths || {}); } catch (e) { console.error(e); }
  if (moved.length) { save(); if (win && !win.isDestroyed()) win.webContents.send("saves-moved", moved); }
  return moved;
}
ipcMain.handle("pick-file", async (_, key) => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], title: "Spieldatei wählen", defaultPath: ROM_DEFAULT });
  if (r.canceled) return null; cfg.files[key] = r.filePaths[0]; (cfg.picked = cfg.picked || {})[key] = r.filePaths[0]; cfg.cands = cfg.cands || {}; addCand(key, candInfo(r.filePaths[0])); await save(); return r.filePaths[0];
});
ipcMain.handle("pick-custom", async (_, title) => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], title: "Programm (.exe) für " + title + " wählen", filters: [{ name: "Programme", extensions: ["exe"] }] });
  if (r.canceled) return null; cfg.custom[title] = r.filePaths[0]; await save(); return r.filePaths[0];
});
ipcMain.handle("clear-custom", async (_, title) => { delete cfg.custom[title]; await save(); });
// Covers: Dokumente\Zelda Launcher\Resourcen\Cover\<Spiel>\
const COVER_IMG = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif"]);
function folderName(title) { return String(title).replace(/[<>:"/\\|?*\u0000-\u001F]/g, " -").replace(/\s+/g, " ").replace(/[ .]+$/, "").trim().slice(0, 80) || "Spiel"; }
function coverDir() { return DIRS.get("covers"); }
// Spiel-Ordner, die von Hand ohne Sonderzeichen umbenannt wurden (z. B. "Links Awakening"), bekommen wieder ihren richtigen Namen
// ("Link’s Awakening"). Die Dateien darin bleiben unverändert.
const normName = n => String(n).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
function fixGameFolders() {
  for (const k of (typeof running === "number" && running > 0) ? ["covers"] : ["covers", "saves", "roms"]) {
    let base; try { base = DIRS.get(k); } catch (e) { continue; }
    let ents; try { ents = fs.readdirSync(base, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch (e) { continue; }
    ZELDA.forEach(sec => sec.g.forEach(g => {
      const want = folderName(g.t); if (ents.includes(want)) return;
      const hit = ents.find(n => n !== want && normName(n) === normName(want)); if (!hit) return;
      try { fs.renameSync(path.join(base, hit), path.join(base, want)); ents[ents.indexOf(hit)] = want; console.log("Ordner umbenannt:", hit, "->", want); } catch (e) { console.warn("Umbenennen fehlgeschlagen:", hit, e.message); }
    }));
  }
}
ipcMain.handle("covers", () => {
  try { fixGameFolders(); } catch (e) {}
  const { pathToFileURL } = require("url"), base = coverDir(), out = { dir: base, games: {} };
  ZELDA.forEach(s => s.g.forEach(g => {
    // fehlt der Ordner eines Spiels (z. B. neu dazugekommene Spiele), wird er angelegt, damit man nur noch Bilder hineinlegen muss
    try { fs.mkdirSync(path.join(base, folderName(g.t)), { recursive: true }); } catch (e) {}
    // Änderungszeit an die Adresse hängen: ein ersetztes Bild mit gleichem Namen erscheint sofort statt erst nach einem Neustart
    const ver = n => { try { return "?v=" + Math.round(fs.statSync(path.join(base, folderName(g.t), n)).mtimeMs); } catch (e) { return ""; } };
    let files = []; try { files = fs.readdirSync(path.join(base, folderName(g.t)), { withFileTypes: true }).filter(x => x.isFile() && COVER_IMG.has(path.extname(x.name).toLowerCase())).map(x => x.name).sort((a, b) => a.localeCompare(b, "de", { numeric: true, sensitivity: "base" })); } catch (e) {}
    out.games[g.t] = files.map(n => pathToFileURL(path.join(base, folderName(g.t), n)).href + ver(n));
  }));
  return out;
});
ipcMain.handle("open-covers", (_, t) => { const d = t ? path.join(coverDir(), folderName(t)) : coverDir(); try { fs.mkdirSync(d, { recursive: true }); } catch (e) {} return shell.openPath(d); });
// ----- Ordner-Einstellungen -----
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (a, b) => { const r = path.relative(path.resolve(b), path.resolve(a)); return r && !r.startsWith("..") && !path.isAbsolute(r); };
function rewritePaths(o, from, to) {
  const f = path.resolve(from), fl = f.toLowerCase();
  // Was nicht mit umziehen konnte (gesperrte Datei), liegt noch am alten Platz: dann bleibt auch der Pfad
  const fix = v => { if (typeof v !== "string") return v; const l = v.toLowerCase(); if (!(l === fl || l.startsWith(fl + path.sep) || l.startsWith(fl + "/"))) return v; const n = to + v.slice(f.length); return l !== fl && !fs.existsSync(n) && fs.existsSync(v) ? v : n; };
  (function walk(x) { if (!x || typeof x !== "object") return; for (const k of Object.keys(x)) { if (typeof x[k] === "string") x[k] = fix(x[k]); else walk(x[k]); } })(o);
}
// keep: Pfade, die liegen bleiben (andere Ordner des Launchers, die im selben Ordner stecken)
function moveContents(from, to, keep = []) {
  fs.mkdirSync(to, { recursive: true }); const skipped = [], failed = [];
  for (const n of fs.readdirSync(from)) {
    const a = path.join(from, n), b = path.join(to, n); if (keep.some(x => samePath(x, a) || inside(x, a))) continue;
    if (fs.existsSync(b)) { skipped.push(n); continue; }
    // Klappt es nicht (Datei gesperrt, kein Platz), bleibt dieser Eintrag am alten Platz
    try { SAVES.moveTree(a, b); } catch (x) { console.error(x); failed.push(n); }
  }
  return { skipped, failed };
}
// Spielstände umziehen, zusammen mit ihren Sicherungen. Der Umzug steht vorher in den Einstellungen: Wird der Launcher mittendrin beendet, macht der nächste Start weiter.
const saveNames = () => ZELDA.flatMap(s => s.g).map(g => SAVES.folderName(g.t)).concat(SAVES.OLDS, "Gelöscht");
async function moveSaveDir(from, to) {
  const def = DIRS.LIST.find(x => x.k === "saves").def(), old = SICHER.root(), keep = DIRS.LIST.filter(x => x.k !== "saves").map(x => DIRS.get(x.k)).concat(old); cfg.umzug = { from, to }; await save();
  let r; try { r = SAVES.moveSaves(from, to, samePath(from, def) ? fs.readdirSync(from).filter(n => !keep.some(x => samePath(x, path.join(from, n)) || inside(x, path.join(from, n)))) : saveNames()); } catch (e) { cfg.umzug = null; await save(); throw e; }
  cfg.umzug = null; rewritePaths(cfg, from, to); cfg.dirs = cfg.dirs || {}; if (samePath(to, def)) delete cfg.dirs.saves; else cfg.dirs.saves = to; await save();
  try { SAVES.relinkAll(cfg, padEnv(), cfg.emuPaths || {}, from, to); } catch (x) { console.error(x); }
  try { if (fs.existsSync(old)) await SICHER.follow(old); } catch (x) { console.error(x); }
  return r;
}
async function resumeMove() { // nach einem Abbruch
  const u = cfg.umzug; if (!u || INSTANCE > 1) return;
  try { if (samePath(DIRS.get("saves"), u.to) || !fs.existsSync(u.from)) { cfg.umzug = null; await save(); return; } await SICHER.hold(() => moveSaveDir(u.from, u.to)); }
  catch (e) { console.error(e); cfg.umzug = u; await save(); if (win && !win.isDestroyed()) win.webContents.send("game-error", { title: "Spielstände", info: true, msg: e.message }); }
}
// Läuft irgendwo noch ein Spiel oder Emulator, auch aus einem anderen Fenster oder von vor dem Neustart des Launchers?
function anyGame() {
  const P = Object.values(cfg.emuPaths || {}).concat(Object.values((cfg.ap && cfg.ap.tools) || {})).map(x => x && x.exe).filter(Boolean), emus = DIRS.get("emus");
  try { for (const n of fs.readdirSync(emus)) { const m = n.match(/^(.+)-fenster\d+$/), e = m && cfg.emuPaths[m[1]]; if (e && e.exe) P.push(path.join(emus, n, path.basename(e.exe))); } } catch (e) {}
  return running > 0 || !!(gbaWin && !gbaWin.isDestroyed()) || P.some(x => fs.existsSync(x) && exeRuns(x));
}
async function setDir(k, to) {
  const e = DIRS.LIST.find(x => x.k === k); if (!e) throw new Error("Unbekannter Ordner.");
  const from = DIRS.get(k); if (samePath(from, to)) return { changed: false };
  if (inside(to, from) || inside(from, to)) throw new Error("Der neue Ordner darf nicht im alten liegen (und umgekehrt).");
  if (running > 0 && ["roms", "saves", "rando", "ap", "emus", "mods"].includes(k) || k === "saves" && anyGame()) throw new Error("Bitte schließ zuerst das laufende Spiel.");
  if (cfg.umzug) throw new Error("Die Spielstände ziehen noch um. Bitte starte den Launcher neu.");
  if (k === "saves" && (samePath(to, SICHER.root()) || inside(to, SICHER.root()))) throw new Error("Dort liegen die Sicherungen der Spielstände. Bitte nimm einen eigenen Ordner.");
  // Der Einsortier-Ordner wird komplett aufgeräumt, der Spiele-Ordner sortiert: Sie dürfen keinen anderen Ordner des Launchers enthalten und umgekehrt.
  // Zwei gleiche Ordner gehen nie, sonst vermischen sich z. B. Cover und Spielstände und ziehen später zusammen um.
  const solo = ["inbox", "roms"];
  const clash = DIRS.LIST.find(x => x.k !== k && (samePath(DIRS.get(x.k), to) || ((solo.includes(k) || solo.includes(x.k)) && (inside(DIRS.get(x.k), to) || inside(to, DIRS.get(x.k))))));
  if (clash) throw new Error("Dieser Ordner überschneidet sich mit „" + clash.name + "“ (" + DIRS.get(clash.k) + "). Bitte nimm einen eigenen Ordner.");
  if (k === "inbox") { const own = Object.values(SORTER.SUB); let n = 0; try { n = fs.readdirSync(to).filter(x => !own.includes(x)).length; } catch (x) {}
    if (n) { const r = await dialog.showMessageBox(win, { type: "warning", title: e.name, message: "In diesem Ordner liegt schon etwas (" + n + (n === 1 ? " Eintrag)." : " Einträge)."), detail: to + "\n\nDer Launcher sortiert alles aus diesem Ordner: Spiele kommen in ihre Spiel-Ordner, alles andere in den Unterordner „Nicht erkannt“. Nimm am besten einen leeren Ordner.", buttons: ["Trotzdem nehmen", "Abbrechen"], defaultId: 1, cancelId: 1, noLink: true }); if (r.response !== 0) return { changed: false }; } }
  let moved = false, skipped = [], failed = [], aside = [];
  if (fs.existsSync(from) && fs.readdirSync(from).length) {
    const r = await dialog.showMessageBox(win, { type: "question", title: e.name, message: "Sollen die Dateien aus dem bisherigen Ordner mit umziehen?", detail: "Bisher: " + from + "\nNeu: " + to, buttons: ["Verschieben", "Nur Ordner wechseln", "Abbrechen"], defaultId: 0, cancelId: 2, noLink: true });
    if (r.response === 2) return { changed: false };
    if (r.response === 0 && k === "saves") { const x = await SICHER.hold(() => moveSaveDir(from, to)); return { changed: true, moved: true, skipped, failed, aside: x.aside }; }
    if (r.response === 0) { ({ skipped, failed } = moveContents(from, to, DIRS.LIST.filter(x => x.k !== k).map(x => DIRS.get(x.k)))); moved = true; rewritePaths(cfg, from, to); }
  }
  fs.mkdirSync(to, { recursive: true });
  cfg.dirs = cfg.dirs || {}; if (samePath(to, e.def())) delete cfg.dirs[k]; else cfg.dirs[k] = to;
  if (k === "roms") fixRomDirs();
  if (k === "inbox") watchInbox();
  await save(); return { changed: true, moved, skipped, failed, aside };
}
const MANUALS = require("./anleitungen.js");
ipcMain.handle("manual-info", (_, t) => MANUALS.info(String(t)));
ipcMain.handle("manual-get", (_, t, f) => MANUALS.get(String(t), String(f)));
ipcMain.handle("manual-add", async (_, t) => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile", "multiSelections"], title: "Anleitung für " + t + " wählen", filters: [{ name: "PDF", extensions: ["pdf"] }] });
  return r.canceled || !r.filePaths[0] ? null : MANUALS.add(String(t), r.filePaths);
});
ipcMain.handle("dir-change", async (_, k) => {
  const e = DIRS.LIST.find(x => x.k === k); if (!e) return { changed: false };
  const r = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"], title: e.name + ": neuen Ordner wählen", defaultPath: DIRS.get(k) });
  if (r.canceled || !r.filePaths[0]) return { changed: false };
  return setDir(k, r.filePaths[0]);
});
ipcMain.handle("dir-reset", async (_, k) => { const e = DIRS.LIST.find(x => x.k === k); return e ? setDir(k, e.def()) : { changed: false }; });
ipcMain.handle("dir-open", async (_, k, sub) => { if (k === "backup") { await SICHER.run(); const r = SICHER.root(), s = sub && path.join(r, SAVES.folderName(sub)), o = s && fs.existsSync(s) ? s : r; fs.mkdirSync(o, { recursive: true }); return shell.openPath(o); }
  const d = sub ? path.join(DIRS.get(k), SAVES.folderName(sub)) : DIRS.get(k); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
ipcMain.handle("open-dir", (_, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); });
ipcMain.handle("quit", () => app.quit());
// Launcher-Update (Knopf oben rechts), nur im ersten Fenster
require("./update.js").init({ version: VERSION, data: DATA, first: INSTANCE === 1, on: app.isPackaged && process.platform === "win32", win: () => win, sevenZip, flush: () => saving,
  paths: () => DIRS.info().map(x => x.path).concat(cfg.romDirs || [], Object.values(cfg.files || {}), Object.values(cfg.custom || {}), Object.values(cfg.emuPaths || {}).map(x => x && x.exe)),
  blocked: () => anyGame() ? "Bitte schließ zuerst das laufende Spiel und klick dann oben auf „Neu starten“." : installing.size ? "Es wird gerade ein Emulator installiert. Klick danach oben auf „Neu starten“." : cfg.umzug ? "Die Spielstände ziehen noch um. Klick danach oben auf „Neu starten“." : "" });

// ----- Four Swords (GBA) online: offizielle mgba-splitscreen-Web-Version in eigenem Fenster -----
const GBA_ORIGIN = process.env.ZL_GBA_ORIGIN || "https://spuds0588.github.io"; // ZL_GBA_ORIGIN nur für eigene Tests (lokale Kopie)
// Das Four-Swords-Fenster darf nie gebremst werden, auch nicht, wenn es verdeckt oder im Hintergrund ist (sonst ruckelt es für alle)
app.commandLine.appendSwitch("disable-renderer-backgrounding"); app.commandLine.appendSwitch("disable-background-timer-throttling"); app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
const GBA_BASE = GBA_ORIGIN + "/mgba-splitscreen/";
let gbaWin = null;
function okGbaUrl(u) { try { const x = new URL(u); return x.origin === GBA_ORIGIN && x.pathname.startsWith("/mgba-splitscreen/"); } catch (e) { return false; } }
let gbaRomFile = null, gbaOpts = {};
function fsGbaRom() { // Four-Swords-Spieldatei (.gba) des Hosts
  const key = "Four Swords#0", f = cfg.files[key];
  const L = [f].concat(((cfg.cands || {})[key] || []).map(c => c.p)).filter(p => p && /\.gba$/i.test(p) && fs.existsSync(p));
  return L[0] || null;
}
// Nacheinander öffnen: Ist noch ein Four-Swords-Fenster offen, muss es erst ganz zu sein. Beim Schließen sichert es die Spielstände,
// und das geht nur, solange es noch als das aktuelle Fenster gilt.
let gbaOpenQ = Promise.resolve();
ipcMain.handle("gba-open", (_, o) => { const p = gbaOpenQ.then(() => gbaOpen(o)); gbaOpenQ = p.catch(() => {}); return p; });
// Räume zurücksetzen: Spiel schließen, auf Wunsch die Spielstände aus dem Raum löschen (roomsaves.js)
const ROOMS = require("./roomsaves.js");
ROOMS.init({ file: path.join(DATA, "raum-spiele" + (INSTANCE > 1 ? "-" + INSTANCE : "") + ".json"), trash: p => shell.trashItem(p), backup: d => SICHER.run(d), log: t => olog("Raum", t),
  closeGba: async () => { const on = !!(gbaWin && !gbaWin.isDestroyed()); await gbaCloseWait(); return on; },
  games: () => ZELDA.flatMap(s => s.g).map(g => ({ t: g.t, dir: SAVES.folderName(g.t), online: g.online || "" })) });
let backFail = false; // eine Meldung pro Sitzung reicht
SICHER.init({ games: () => samePath(DIRS.get("saves"), DIRS.LIST.find(x => x.k === "saves").def()) ? null : saveNames(), log: t => olog("Sicherung", t), fail: L => { if (backFail || !win || win.isDestroyed()) return; backFail = true; win.webContents.send("game-error", { title: "Sicherung", info: true, msg: "Ein Spielstand ließ sich nicht sichern: " + L[0] }); } });
ipcMain.handle("room-reset", (_, o) => { if (raceCur) raceStop(); return ROOMS.reset(o); });
// Mögliche Majora’s-Mask-Dateien des Spielers, daraus kommen die Masken für den Koop in Ocarina of Time
const mmRoms = () => { const k = "Majora’s Mask#0"; return [...new Set([cfg.files[k]].concat(((cfg.cands || {})[k] || []).map(c => c.p)).filter(Boolean))]; };
ipcMain.handle("mm-masks", () => MMM.check(mmRoms()));
// Schalter „Majora-Masken“ für das normale Ocarina of Time. Ohne Angabe nur nachsehen.
ipcMain.handle("ship-tempo", async (_, t) => { cfg.shipTempo = STEU.tempo(t); await save(); return cfg.shipTempo; }); // Tempo der Maus in Ocarina of Time und Majora’s Mask
ipcMain.handle("ship-pad", async (_, id, how) => { if ((id === "soh" || id === "2s2h") && STEU.ART.includes(how)) { cfg.shipPad = Object.assign({}, cfg.shipPad, { [id]: how }); await save(); } return cfg.shipPad || {}; });
ipcMain.handle("oot-masks", async (_, on) => { if (typeof on === "boolean") { cfg.ootMasks = on; await save(); } const r = cfg.ootMasks ? MMM.check(mmRoms()) : { ok: true }; return { on: !!cfg.ootMasks, ok: r.ok, why: r.why || "" }; });
ipcMain.handle("room-saves", () => ROOMS.list());
// Notfall-Spielstand: ältere Sicherung zurückholen. Nie, solange etwas läuft: Das Spiel würde seinen Stand sonst gleich wieder darüberschreiben.
ipcMain.handle("save-list", (_, t) => SICHER.list(SAVES.folderName(t)));
ipcMain.handle("save-restore", (_, t, rel, name, s) => {
  if (anyGame()) throw new Error("Bitte schließ zuerst das laufende Spiel.");
  return SICHER.restore(SAVES.folderName(t), String(rel), String(name), String(s));
});
ipcMain.handle("room-saves-del", (_, id) => { if (anyGame()) throw new Error("Bitte schließ zuerst das laufende Spiel."); return ROOMS.remove(String(id)); });
function gbaCloseWait() {
  const w = gbaWin; if (!w || w.isDestroyed()) return Promise.resolve();
  w.__reopen = true;
  return new Promise(res => { const t = setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 4000); w.once("closed", () => { clearTimeout(t); res(); }); w.close(); });
}
async function gbaOpen(o) {
  o = o || {};
  if (o.url && !okGbaUrl(o.url)) throw new Error("Ungültiger Einladungs-Link.");
  if (o.host && !fsGbaRom()) throw new Error("Keine Four-Swords-Datei (.gba) gefunden. Leg sie in den Einsortier-Ordner.");
  const rr = ROOMS.ref(o.rr); await gbaCloseWait(); ROOMS.check(rr);
  let url = o.url; gbaRomFile = null; gbaIceExtra = cleanTurn(o.turn);
  const nm4 = a => Array.isArray(a) ? a.slice(0, 4).map(n => String(n || "").slice(0, 24)) : [];
  gbaOpts = { names: nm4(o.names), saves: nm4(o.saves), ids: (Array.isArray(o.ids) ? o.ids : []).slice(0, 4).map(x => /^[0-9a-f]{16}$/.test(x) ? x : ""), theme: o.theme && typeof o.theme === "object" ? o.theme : null };
  if (!url) {
    const q = new URLSearchParams(); q.set("players", String(Math.min(4, Math.max(2, Number(o.players) || 4)))); if (o.assist) q.set("fsassist", "1");
    if (o.host) { gbaRomFile = fsGbaRom(); if (!gbaRomFile) throw new Error("Keine Four-Swords-Datei (.gba) gefunden. Leg sie in den Einsortier-Ordner."); q.set("rom", GBA_BASE + "__zelda_launcher_rom__/four-swords.gba"); q.set("zlhost", "1"); }
    url = GBA_BASE + "?" + q.toString();
  }
  if (!okGbaUrl(url)) throw new Error("Ungültiger Einladungs-Link.");
  if (gbaRomFile) { await SICHER.soon("Four Swords"); const own = gbaSaveFile(0), base = path.basename(own); SAVES.onlineCopy(cfg, "Four Swords#" + base, () => [[path.join(path.dirname(own), "..", "..", base), own]]);
    // Bis 1.18 hieß die Datei nur nach dem Namen. Der erste Mitspieler mit diesem Namen bekommt einmal eine Kopie, danach zählt nur noch seine Kennung.
    for (let s = 1; s < 4; s++) { const f = gbaSaveFile(s), n = gbaOpts.ids[s] && gbaSaveName(s); if (f && n && !fs.existsSync(f)) SAVES.onlineCopy(cfg, "Four Swords@" + n.toLowerCase(), () => [[path.join(path.dirname(f), n + ".sav"), f]]); }
    save();
    // Ein Spielstand, der sich gerade nicht lesen lässt, sähe im Spiel wie ein neuer aus und würde gleich überschrieben
    for (let s = 0; s < 4; s++) { const f = gbaSaveFile(s); if (f && fs.existsSync(f)) try { if (fs.readFileSync(f).length > GBA_MAX) throw new Error("Die Datei ist zu groß."); } catch (e) { gbaRomFile = null; throw new Error("Der Spielstand „" + path.basename(f) + "“ lässt sich nicht lesen, darum startet das Spiel nicht. " + e.message); } } }
  ROOMS.track(rr, { title: "Four Swords", gba: true, files: gbaRomFile ? [0, 1, 2, 3].map(gbaSaveFile).filter(Boolean).flatMap(f => [f, f + ".vor-online-sitzung"]) : [] });
  const w = gbaWin = new BrowserWindow({ width: 1100, height: 800, title: "Four Swords – Online", icon: path.join(__dirname, "icon.ico"), autoHideMenuBar: true, backgroundColor: "#000000",
    webPreferences: { preload: path.join(__dirname, "gbahook.js"), contextIsolation: false, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required" } });
  gbaWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  gbaWin.webContents.on("will-navigate", (e, u) => { if (!okGbaUrl(u)) e.preventDefault(); });
  w.on("closed", () => { if (gbaRomFile) SICHER.run("Four Swords"); if (gbaWin === w) { gbaWin = null; gbaRomFile = null; } if (!w.__reopen && win && !win.isDestroyed()) win.webContents.send("gba-closed"); });
  w.loadURL(url).catch(e => olog("Launcher", "Four-Swords-Seite nicht geladen: " + e.message));
  return true;
}
// Relais-Server (TURN) für Verbindungen, die nicht direkt klappen.
// 1. Open Relay (metered.ca) über dessen öffentlichen Zugang ohne Konto ("staticauth", Ports 80/443, auch TCP/TLS)
// 2. PeerJS-Relais (Reserve)  3. optional ein eigener Server aus den Einstellungen (beim Host: wird an die Gäste weitergegeben)
let gbaIceExtra = null;
function cleanTurn(t) {
  if (!t || typeof t !== "object") return null;
  // Auch "free.expressturn.com:3478" ohne "turn:" annehmen; dazu automatisch die TCP-Variante (kommt durch mehr Firewalls)
  let urls = [];
  (Array.isArray(t.urls) ? t.urls : String(t.urls || "").split(/[\s,;]+/)).forEach(x => {
    x = String(x).trim().replace(/^(https?|wss?):\/\//i, "").replace(/\/+$/, ""); if (!x) return;
    if (!/^(turns?|stun):/i.test(x)) x = "turn:" + x;
    if (!/^(turns?|stun):[\w.\-\[\]]+(:\d{1,5})?(\?transport=(udp|tcp))?$/i.test(x)) return;
    if (!urls.includes(x)) urls.push(x);
    if (/^turn:/i.test(x) && !/\?transport=/i.test(x) && !urls.includes(x + "?transport=tcp")) urls.push(x + "?transport=tcp");
  });
  urls = urls.slice(0, 8);
  if (!urls.length) return null;
  return { urls, username: String(t.username || "").slice(0, 200), credential: String(t.credential || "").slice(0, 200) };
}
function iceList(extra) {
  // Die öffentlichen Relais (Open Relay "staticauth", PeerJS) waren laut Kais Protokoll vom 21.12. tot (DNS-Fehler / Zeitüberschreitung).
  // Darum: nur STUN für die Direktverbindung + der eigene Relais-Server (z. B. ExpressTURN, kostenlos mit Konto).
  const L = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
  [cleanTurn(cfg.turn), cleanTurn(extra)].forEach(t => { if (t && !L.some(x => JSON.stringify(x.urls) === JSON.stringify(t.urls))) L.unshift(t); });
  return L;
}
ipcMain.handle("turn-get", () => cfg.turn || null);
ipcMain.handle("turn-set", async (_, t) => { cfg.turn = t ? cleanTurn(t) : null; await save(); return cfg.turn; });
// Für das Four-Swords-Fenster: eigener Verbindungsaufbau über unsere Raum-Server statt über den PeerJS-Server
ipcMain.on("gba-relay", e => { if (!gbaWin || e.sender !== gbaWin.webContents) { e.returnValue = null; return; } let src = ""; try { src = fs.readFileSync(path.join(__dirname, "relay.js"), "utf8"); } catch (x) {}
  const theme = {}; if (gbaOpts.theme) Object.keys(gbaOpts.theme).slice(0, 20).forEach(k => { const v = String(gbaOpts.theme[k]); if (/^[a-z0-9]{1,12}$/i.test(k) && /^[#\w(),.%\s-]{1,40}$/.test(v)) theme[k] = v; });
  e.returnValue = { src, relays: process.env.ZL_RELAYS ? process.env.ZL_RELAYS.split(",") : null, ice: iceList(gbaIceExtra), policy: process.env.ZL_FORCE_RELAY ? "relay" : null, pad: Object.assign(PADS.defaults("gba"), (cfg.pads && cfg.pads.gba) || {}), names: gbaOpts.names || [], theme, saves: gbaRomFile ? gbaSavesRead() : null, version: VERSION }; });
// ----- Spielstände für Four Swords online (nur beim Host, dort laufen alle Game Boys) -----
// Spieler 1 (Host) = Saves\Four Swords\Online\Host\<Spieldatei>.sav, beim ersten Mal eine Kopie vom normalen Spielstand (Kai: getrennt),
// Mitspieler = Saves\Four Swords\Online\<Name> (<Kennung>).sav, damit jeder beim nächsten Mal seinen Fortschritt wiederhat. Die Kennung kommt aus seinem
// Launcher und bleibt immer gleich: Zwei Spieler mit demselben Namen haben so nie dieselbe Datei, und wer sich umbenennt, behält seine.
const gbaSaveName = s => { const n = ((gbaOpts.saves || [])[s]) || (gbaOpts.names || [])[s]; return n ? SAVES.folderName(n) : ""; };
function gbaSaveFile(seat) {
  const g = ZELDA.flatMap(x => x.g).find(x => x.t === "Four Swords"); if (!g || !gbaRomFile) return null;
  const dir = SAVES.gameDir(g, "normal");
  if (seat === 0) return path.join(dir, "Online", "Host", path.basename(gbaRomFile).replace(/\.[^.]+$/, "") + ".sav");
  const fn = gbaSaveName, n = fn(seat), id = (gbaOpts.ids || [])[seat]; if (!n) return null;
  if (id) {
    const end = " (" + id.slice(0, 8) + (gbaOpts.ids.indexOf(id) < seat ? ", Spieler " + (seat + 1) : "") + ").sav"; let old; try { old = fs.readdirSync(path.join(dir, "Online")).find(x => x.endsWith(end)); } catch (e) {}
    return path.join(dir, "Online", old || n + end);
  }
  // Mitspieler mit einem Launcher bis 1.18 schicken keine Kennung, da bleibt nur der Name
  // Zwei Namen können denselben Dateinamen ergeben (z. B. „Link?“ und „Link“): nie zwei Spieler in eine Datei schreiben
  for (let s = 1; s < seat; s++) if (!(gbaOpts.ids || [])[s] && fn(s).toLowerCase() === n.toLowerCase()) return path.join(dir, "Online", n + " (Spieler " + (seat + 1) + ").sav");
  return path.join(dir, "Online", n + ".sav");
}
function gbaSavesRead() { const out = {}; for (let s = 0; s < 4; s++) { const f = gbaSaveFile(s); try { if (f && fs.existsSync(f) && fs.statSync(f).size <= 1024 * 1024) out[s] = new Uint8Array(fs.readFileSync(f)); } catch (x) {} } return out; }
const gbaSaveBak = new Set(), GBA_MAX = 1024 * 1024;
function gbaSaveWrite(seat, data) {
  seat = Number(seat); if (!(seat >= 0 && seat < 4) || !data || !data.length || data.length > 1024 * 1024) return false;
  const f = gbaSaveFile(seat); if (!f) return false;
  try { fs.mkdirSync(path.dirname(f), { recursive: true });
    if (!gbaSaveBak.has(f) && fs.existsSync(f)) { gbaSaveBak.add(f); fs.copyFileSync(f, f + ".vor-online-sitzung"); }
    fs.writeFileSync(f + ".tmp", Buffer.from(data)); fs.renameSync(f + ".tmp", f); return true; } catch (x) { olog("Launcher", "Spielstand Spieler " + (seat + 1) + " nicht gespeichert: " + x.message); return false; }
}
ipcMain.on("gba-save", (e, seat, data) => { if (!gbaWin || e.sender !== gbaWin.webContents) return; if (gbaSaveWrite(seat, data)) olog("Four-Swords-Fenster", "Spielstand Spieler " + (Number(seat) + 1) + " gesichert"); });
ipcMain.on("gba-save-sync", (e, list) => { e.returnValue = false; if (!gbaWin || e.sender !== gbaWin.webContents || !Array.isArray(list)) return; list.forEach(x => x && gbaSaveWrite(x.seat, x.data)); e.returnValue = true; });
ipcMain.handle("gba-rom", async e => {
  if (!gbaWin || e.sender !== gbaWin.webContents || !gbaRomFile) return null;
  const st = await fsp.stat(gbaRomFile); if (st.size > 64 * 1024 * 1024) return null;
  return new Uint8Array(await fsp.readFile(gbaRomFile));
});
// Kein Protokoll mehr auf der Festplatte (Kai, 2026-12-23). Die Meldungen gehen nur noch auf die Konsole, sichtbar beim Entwickeln.
function olog(src, text) { if (text) console.log("[" + src + "] " + String(text).slice(0, 500)); }
ipcMain.on("olog", (e, src, text) => olog(gbaWin && e.sender === gbaWin.webContents ? "Four-Swords-Fenster" : String(src || "Launcher").slice(0, 40), text));
ipcMain.on("gba-status", (e, d) => { if (!gbaWin || e.sender !== gbaWin.webContents || !d || typeof d !== "object") return; if (win && !win.isDestroyed()) win.webContents.send("gba-status", { step: typeof d.step === "string" ? d.step.slice(0, 20) : null, text: typeof d.text === "string" ? d.text.slice(0, 200) : null, via: d.via && typeof d.via === "object" ? { r: d.via.r === "relay" ? "relay" : "direct", srv: String(d.via.srv || "").slice(0, 80), far: !!d.via.far } : null }); });
ipcMain.handle("gba-close", () => { if (gbaWin && !gbaWin.isDestroyed()) gbaWin.close(); });
// ----- UDP-Tunnel für Dolphin-Netplay (Four Swords Adventures) und Azahar-Räume (Tri Force Heroes) -----
// Unsichtbares Fenster (tunnel.html/tunnel.js). Die Emulatoren verbinden sich nur noch mit 127.0.0.1, den Rest macht der Tunnel:
// direkt per WebRTC, sonst über den Relais-Server des Hosts. Keine Portfreigabe und kein Traversal-Server nötig.
const TUN_PORT = { dolphin: 2626, tfh: 24872 };
let tunWin = null, tunConf = null, tunReady = null;
let tunOld = null; // wird gerade beendet
// Der Tunnel meldet zuerst die Emulatoren ab ("tun-end"), sonst warten sie noch bis zu 30 Sekunden auf die Gegenseite
function tunStop(now) {
  const w = tunWin; tunWin = null; tunConf = null; if (tunOld && !tunOld.isDestroyed()) tunOld.destroy(); tunOld = null;
  if (!w || w.isDestroyed()) return; if (now === true) return w.destroy();
  tunOld = w; w.webContents.send("tun-end"); setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 400);
}
ipcMain.handle("tun-start", (_, o) => {
  o = o && typeof o === "object" ? o : {};
  const game = o.game === "tfh" ? "tfh" : "dolphin", role = o.role === "host" ? "host" : "guest", code = String(o.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  if (!code) throw new Error("Kein Raum-Code.");
  // läuft schon derselbe Tunnel? Dann nicht neu aufbauen (sonst reißt die Verbindung kurz ab)
  if (tunWin && !tunWin.isDestroyed() && tunConf && tunConf.code === code && tunConf.role === role && tunConf.game === game) return tunReady;
  tunStop(true);
  tunConf = { role, game, code, seat: Math.max(0, Math.min(3, Number(o.seat) || 0)), name: String(o.name || "Spieler").slice(0, 24), hostPort: TUN_PORT[game], localPort: role === "guest" ? TUN_PORT[game] + 10 : 0,
    relays: process.env.ZL_RELAYS ? process.env.ZL_RELAYS.split(",") : null, ice: iceList(o.turn), policy: process.env.ZL_FORCE_RELAY ? "relay" : null };
  const w = tunWin = new BrowserWindow({ show: false, width: 200, height: 100, webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false } });
  tunReady = new Promise((res, rej) => { w.__res = res; w.__rej = rej; setTimeout(() => rej(new Error("Der Verbindungs-Tunnel ist nicht gestartet.")), 20000); });
  tunReady.catch(() => {});
  w.on("closed", () => { if (tunWin === w) { tunWin = null; tunConf = null; } });
  w.webContents.on("render-process-gone", () => { if (tunWin !== w) return; tunStop(true); if (win && !win.isDestroyed()) win.webContents.send("tun-status", { ev: "gone" }); });
  w.loadFile(path.join(__dirname, "tunnel.html"));
  olog("Launcher", "Tunnel wird gestartet (" + (game === "tfh" ? "Tri Force Heroes / Azahar" : "Four Swords Adventures / Dolphin") + ", " + (role === "host" ? "Host" : "Spieler " + (tunConf.seat + 1)) + ")");
  return tunReady;
});
ipcMain.handle("tun-stop", () => { if (tunWin) olog("Launcher", "Tunnel beendet"); tunStop(); return true; });
ipcMain.on("tun-conf", e => { e.returnValue = tunWin && e.sender === tunWin.webContents ? tunConf : null; });
ipcMain.on("tun-status", (e, d) => {
  if (!tunWin || e.sender !== tunWin.webContents || !d || typeof d !== "object") return;
  if (d.ev === "ready" && tunWin.__res) tunWin.__res({ port: Number(d.port) || 0, hostPort: tunConf.hostPort });
  if (d.ev === "error" && tunWin.__rej) tunWin.__rej(new Error(String(d.text || "Tunnel-Fehler").slice(0, 200)));
  if (win && !win.isDestroyed()) win.webContents.send("tun-status", JSON.parse(JSON.stringify(d)));
});
ipcMain.on("tun-drop", (_, seat) => { if (tunWin && !tunWin.isDestroyed()) tunWin.webContents.send("tun-drop", Number(seat) | 0); }); // Mitspieler hat den Raum verlassen
app.on("before-quit", () => tunStop(true));
// Azahar: Der Name im Raum ist der Benutzername der emulierten 3DS-Konsole. Haben zwei denselben (Standard „AZAHAR“),
// lässt der Raum den Zweiten nicht rein. Darum setzt der Launcher ihn auf den Namen aus dem Online-Raum.
// Datei: <Azahar>\nand\data\000…0\sysdata\00010017\00000000\config, Block 0x000A0000 (10 UTF-16-Zeichen, 0x1C Bytes)
function azaharUsername(exe, name) {
  try {
    const f = path.join(SAVES.azaharUserDir(exe, padEnv()), "nand", "data", "0".repeat(32), "sysdata", "00010017", "00000000", "config");
    if (!fs.existsSync(f)) return { ok: false, why: "nocfg" };
    const b = fs.readFileSync(f); if (b.length < 0x8000) return { ok: false, why: "bad" };
    const n = b.readUInt16LE(0); let off = -1;
    for (let i = 0; i < Math.min(n, 1479); i++) { const e = 4 + i * 12; if (b.readUInt32LE(e) === 0x000A0000 && b.readUInt16LE(e + 8) === 0x1C) { off = b.readUInt32LE(e + 4); break; } }
    if (off < 0 || off + 0x1C > b.length) return { ok: false, why: "noblock" };
    const old = b.slice(off, off + 20).toString("utf16le").replace(/\0.*$/, "");
    if (old === name) return { ok: true, old, same: true };
    const nb = Buffer.alloc(0x1C); nb.write(name.slice(0, 10), 0, "utf16le"); nb.copy(b, off);
    const bak = f + ".vor-boat2frendian"; if (!fs.existsSync(bak)) fs.writeFileSync(bak, fs.readFileSync(f));
    fs.writeFileSync(f + ".tmp", b); fs.renameSync(f + ".tmp", f);
    return { ok: true, old };
  } catch (e) { return { ok: false, why: e.message }; }
}
// Azahar: Multiplayer-Felder (Direktverbindung / Raum erstellen) vorausfüllen. Azahar liest sie beim Start aus qt-config.ini.
function azaharMultiplayer(exe, mp) { return azaharIni(exe, "Multiplayer", mp); }
function azaharIni(exe, sec, mp) {
  try {
    const f = path.join(SAVES.azaharUserDir(exe, padEnv()), "config", "qt-config.ini"); fs.mkdirSync(path.dirname(f), { recursive: true });
    let t = ""; try { t = fs.readFileSync(f, "utf8"); } catch (e) {}
    const set = {}; Object.keys(mp).forEach(k => { set[k] = String(mp[k]); set[k + "\\default"] = "false"; });
    const lines = t ? t.split(/\r?\n/) : []; let h = lines.findIndex(l => l.trim() === "[" + sec + "]");
    if (h < 0) { if (lines.length && lines[lines.length - 1].trim() !== "") lines.push(""); lines.push("[" + sec + "]"); h = lines.length - 1; }
    let end = lines.length; for (let i = h + 1; i < lines.length; i++) if (/^\s*\[/.test(lines[i])) { end = i; break; }
    const out = []; for (let i = h + 1; i < end; i++) { const m = lines[i].match(/^\s*([^=]+?)\s*=/); if (m && Object.prototype.hasOwnProperty.call(set, m[1])) continue; out.push(lines[i]); }
    while (out.length && out[out.length - 1].trim() === "") out.pop();
    const add = Object.keys(set).map(k => k + "=" + set[k]);
    const res = lines.slice(0, h + 1).concat(add, out, end < lines.length ? [""] : [], lines.slice(end));
    fs.writeFileSync(f, res.join("\n").replace(/\n{3,}/g, "\n\n"));
    return true;
  } catch (e) { olog("Launcher", "Azahar-Einstellungen (" + sec + ") nicht geschrieben: " + e.message); return false; }
}
ipcMain.on("gba-invites", (e, list) => {
  if (!gbaWin || e.sender !== gbaWin.webContents || !Array.isArray(list)) return;
  const clean = list.filter(x => x && Number.isInteger(x.player) && x.player >= 1 && x.player <= 3 && x.url && okGbaUrl(x.url)).map(x => ({ player: x.player, url: x.url }));
  if (win && !win.isDestroyed()) win.webContents.send("gba-invites", clean);
});
ipcMain.handle("emu-open", (_, id) => {
  const e = cfg.emuPaths[id]; if (!EMU[id] || !e || !fs.existsSync(e.exe)) throw new Error("Noch nicht installiert.");
  spawn(e.exe, [], { cwd: path.dirname(e.exe), detached: true, stdio: "ignore" }).unref(); return true;
});
ipcMain.handle("clip-read", () => String(require("electron").clipboard.readText() || "").slice(0, 200));
ipcMain.handle("clip", (_, t) => { require("electron").clipboard.writeText(String(t || "")); });
ipcMain.handle("full", () => { win.setFullScreen(!win.isFullScreen()); return win.isFullScreen(); });
ipcMain.handle("open", (_, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
// Dolphin für Netplay vorbereiten: Spieleliste enthält den Ordner der Spieldatei, Name/Traversal/Host-Code vorausgefüllt
function dolphinIsoPath(exe, dir) {
  try {
    const conf = PADS.dolphinConf(exe, padEnv()), f = path.join(conf, "Dolphin.ini"); fs.mkdirSync(conf, { recursive: true });
    let t = ""; try { t = fs.readFileSync(f, "utf8"); } catch (e) {}
    const lines = t.split(/\r?\n/); let h = lines.findIndex(l => l.trim() === "[General]");
    if (h < 0) { lines.unshift("[General]"); h = 0; }
    let end = lines.length; for (let i = h + 1; i < lines.length; i++) if (/^\s*\[/.test(lines[i])) { end = i; break; }
    const kv = {}; for (let i = h + 1; i < end; i++) { const m = lines[i].match(/^\s*([^=]+?)\s*=\s*(.*)$/); if (m) kv[m[1]] = m[2]; }
    const n = +kv.ISOPaths || 0, have = []; for (let i = 0; i < n; i++) if (kv["ISOPath" + i]) have.push(kv["ISOPath" + i]);
    if (have.some(x => path.resolve(x).toLowerCase() === path.resolve(dir).toLowerCase())) return;
    const add = ["ISOPath" + have.length + " = " + dir]; const out = lines.slice(0, h + 1);
    for (let i = h + 1; i < end; i++) { if (/^\s*ISOPaths\s*=/.test(lines[i])) continue; out.push(lines[i]); }
    out.splice(h + 1, 0, "ISOPaths = " + (have.length + 1), ...add);
    fs.writeFileSync(f, out.concat(lines.slice(end)).join("\n"));
  } catch (e) { console.error(e); }
}
// ---- Randomizer-Rennen: Ziel-Erkennung beim Spielstart einrichten ----
const RACEW = require("./racewatch.js"), PROG = require("./raceprogress.js");
let raceCur = null;
let raceLast = null, raceChild = null;
// läuft der Prozess noch? (exitCode bleibt null, wenn er durch ein Signal beendet wurde, z. B. Absturz)
function alive(ch) { return ch.pid !== undefined && ch.exitCode === null && ch.signalCode === null; } // ohne pid: Start ist fehlgeschlagen
// raceLast: letzte Meldung für alle, die mitten im Rennen wieder in den Raum kommen. „done“ bleibt bis zum nächsten Rennen stehen,
// auch wenn danach der Emulator geschlossen wird. tag: zu welchem Rennen die Meldung gehört.
let raceTagNow = "";
function raceSend(o) { o.at = Date.now(); o.tag = raceTagNow; if (!raceLast || raceLast.state !== "done" || raceLast.title !== o.title || raceLast.tag !== o.tag) raceLast = o; if (win) win.webContents.send("race-goal", o); if (o.log) olog("Rennen", o.log); }
// Einstellungen erst zurückstellen, wenn der Emulator zu ist: Mesen und Azahar schreiben ihre Einstellungen beim Beenden selbst
// und würden ein früheres Zurückstellen wieder überschreiben.
// Fortschritt fürs Ranglisten-Fenster: { have, need, unit, last, note } oder { why } (nicht messbar)
let progLast = null;
function progSend(title, tag, o) { progLast = Object.assign({ title, tag }, o); if (win && !win.isDestroyed()) win.webContents.send("race-progress", progLast); }
function progStart(rw, g, e, race, rom) {
  const tag = String(race.tag || ""), p = rw.prog = PROG.plan(g.t, race.settings, { rom }), mem = {};
  if (cfg.custom[g.t]) { rw.prog = null; return progSend(g.t, tag, { why: "Eigenes Programm für dieses Spiel, der Fortschritt lässt sich nicht lesen." }); }
  if (!p.ok) { rw.prog = null; return progSend(g.t, tag, { why: p.why }); }
  // nach einem Neustart des Spiels im selben Rennen bleibt der letzte Stand stehen, bis neu gemessen wurde
  if (progLast && progLast.title === g.t && progLast.tag === tag) mem.top = progLast.need || 0; else progSend(g.t, tag, { unit: p.unit, last: p.last });
  p.on = raw => { if (raceCur !== rw) return; const v = PROG.value(p, raw, mem); if (!v) return;
    olog("Rennen", "Fortschritt " + g.t + ": " + v.have + " von " + v.need + " " + p.unit); progSend(g.t, tag, Object.assign(v, { unit: p.unit, last: p.last, note: p.note || "", nopct: p.nopct || "" })); };
}
ipcMain.handle("race-progress-last", () => progLast);
function raceStop() { if (raceCur) { const rw = raceCur; raceCur = null; try { rw.stop && rw.stop(); } catch (e) {} try { rw.stopProg && rw.stopProg(); } catch (e) {}
  const r = rw.restore; rw.restore = null; if (!r) return; const run = () => { try { r(); } catch (e) {} };
  if (rw.ch && alive(rw.ch)) rw.ch.once("exit", () => setTimeout(run, 1000)); else run(); } }
// Was für das Rennen umgestellt wurde, merkt sich der Launcher in config.json. Wird er beendet, bevor der Emulator zu ist,
// stellt er es beim nächsten Start bzw. beim nächsten normalen Spielstart zurück.
function undoRace(o) {
  try { if (o.how === "mesen" && o.file && fs.existsSync(o.file)) { RACEW.mesenRestore(o.file, o.old || { "Debug.ScriptWindow.AllowIoOsAccess": false }); }
    else if (o.how === "azahar" && o.exe && fs.existsSync(o.exe)) azaharIni(o.exe, "Debugging", { enable_rpc_server: "false" });
    else if (o.how === "ship" && o.file) SR.restore(o); } catch (x) { console.error(x); }
}
function keepRestore(o, fn) {
  cfg.raceRestore = (cfg.raceRestore || []).filter(x => JSON.stringify(x) !== JSON.stringify(o)).concat([o]); save();
  return () => { if (fn) fn(); else undoRace(o); cfg.raceRestore = (cfg.raceRestore || []).filter(x => JSON.stringify(x) !== JSON.stringify(o)); save(); };
}
function undoOpenRaces() { if (raceCur || !Array.isArray(cfg.raceRestore) || !cfg.raceRestore.length) return; cfg.raceRestore.forEach(undoRace); cfg.raceRestore = []; save(); }
// Ship of Harkinian / 2 Ship 2 Harkinian: Seed und Raum-Einstellungen in die Einstellungsdatei des Programms schreiben.
// SoH erstellt den Seed dann über seine Fernsteuerung („Sail“) selbst, 2S2H beim Anlegen einer neuen Datei.
// Nach dem Rennen kommen genau diese Teile der Datei wieder auf den alten Stand.
const SR = require("./shiprace.js"), COOP = require("./coop.js"), MMM = require("./mmmasken.js"), OOTM = require("./ootmasken.js"), STEU = require("./steuerung.js");
const shipCh = {}; // zuletzt gestartetes SoH / 2S2H
async function shipRacePrep(g, e, race) {
  const defs = (require("./rando-defs.json"))[g.emu] || [], seed = String(race.seed || "").replace(/\D/g, "").slice(0, 9);
  if (!/^\d{1,9}$/.test(seed)) throw new Error("Kein gültiger Seed vom Raum.");
  const settings = race.settings && typeof race.settings === "object" ? race.settings : {};
  const rw = { title: g.t, how: g.emu === "soh" ? "soh" : "manual", ship: g.emu, stop: null, restore: null, on: null }, since = Date.now(), stops = [];
  const log = t => olog("Rennen", t);
  const seedOut = r => { if (raceCur !== rw && raceCur) return; log("Seed im Spiel erstellt: Prüfsumme " + r.hash + (r.icons ? ", Symbole " + r.icons : "") + (r.version ? ", Version " + r.version : ""));
    if (win) win.webContents.send("race-seed", { title: g.t, hash: r.hash, icons: r.icons || "", version: r.version || "" }); };
  let port = 0;
  if (g.emu === "soh") {
    const s = SR.sail({ seed, exe: e.exe, log, onSeed: seedOut, on: (st, why) => { if (rw.on) rw.on(st === "run" ? "ready" : st, why); } });
    stops.push(s.stop); port = await s.ready;
  } else stops.push(SR.watchSpoiler("2s2h", e.exe, seed, since, seedOut));
  let sp; try { sp = SR.prepare(g.emu, e.exe, seed, settings, defs, port); } catch (x) { stops.forEach(f => f()); throw new Error("Einstellungen für " + g.emu + " konnten nicht geschrieben werden: " + x.message); }
  log("Rennen: " + Object.keys(settings).filter(k => k !== "seed").length + " Raum-Einstellungen und Seed " + seed + " in " + path.basename(sp.file) + " eingetragen");
  rw.restore = keepRestore({ how: "ship", file: sp.file, keys: sp.keys, old: sp.old }, null);
  rw.stop = () => stops.forEach(f => { try { f(); } catch (x) {} });
  return rw;
}
function racePrep(g, e, args, race, rom) {
  const G = RACEW.goal(g.t), rw = { title: g.t, how: G && G.how, stop: null, restore: null };
  if (!G || cfg.custom[g.t]) { raceSend({ title: g.t, state: "manual", why: cfg.custom[g.t] ? "Eigenes Programm für dieses Spiel: keine Ziel-Erkennung." : "Für dieses Spiel gibt es noch keine Ziel-Erkennung." }); return null; }
  if (G.how !== g.emu) { raceSend({ title: g.t, state: "manual", why: "Ziel-Erkennung geht nur mit " + G.how + "." }); return null; }
  progStart(rw, g, e, race, rom);
  const dir = path.join(DATA, "rennen"); fs.mkdirSync(dir, { recursive: true });
  if (G.how === "mesen") {
    // Eigene Dateien pro Start: ein noch offener Emulator aus dem letzten Rennen kann so kein falsches „Ziel“ melden
    try { for (const n of fs.readdirSync(dir)) if (/^(ziel|Boat2Frendian-Ziel)-\d+\.(txt|txt\.stand|lua)$/.test(n) && Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > 864e5) fs.rmSync(path.join(dir, n), { force: true }); } catch (x) {}
    const id = Date.now(); rw.done = path.join(dir, "ziel-" + id + ".txt");
    const lua = path.join(dir, "Boat2Frendian-Ziel-" + id + ".lua"); fs.writeFileSync(lua, RACEW.luaFor(g.t, rw.done, rw.prog && rw.prog.lua));
    const sf = SAVES.mesenSettings(e.exe, padEnv()); reloadCfg();
    const open = (cfg.raceRestore || []).find(x => x.how === "mesen" && x.file === sf), m = RACEW.mesenPrep(sf, g.t, open && open.old);
    if (!m.ok) { raceSend({ title: g.t, state: "manual", why: m.why }); return null; }
    rw.restore = keepRestore({ how: "mesen", file: sf, old: m.old }, null); args.push(lua);
    if (RACEW.RACE_EMU[g.t] === "mesen") { try { const b = BIOS.mesenGba(sf); olog("Rennen", "GBA-BIOS für Mesen: " + (b.kind === "frei" ? "freies Ersatz-BIOS" : "eigene Datei")); } catch (x) { olog("Rennen", "GBA-BIOS für Mesen nicht angelegt: " + x.message); } }
  } else if (G.how === "azahar") {
    azaharIni(e.exe, "Debugging", { enable_rpc_server: "true" });
    rw.restore = keepRestore({ how: "azahar", exe: e.exe }, null);
  } else if (G.how === "dolphin") {
    rw.mw = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "tools", "race", "memwatch.exe");
    if (!fs.existsSync(rw.mw) && !process.env.ZL_MEMWATCH) { raceSend({ title: g.t, state: "manual", why: "memwatch.exe fehlt im Launcher-Ordner." }); return null; }
  }
  return rw;
}
function raceStart(rw, g, e, ch) {
  raceCur = rw; rw.ch = ch; const on = (st, why) => { if (raceCur !== rw) return; raceSend({ title: g.t, state: st, why: why || "", log: "Ziel-Erkennung " + g.t + ": " + st + (why ? " (" + why + ")" : "") }); };
  const log = t => olog("Rennen", t);
  raceSend({ title: g.t, state: "wait", log: "Rennen: " + g.t + " gestartet mit " + g.emu + ", Ziel-Erkennung wartet auf das Spiel" });
  if (rw.ship && rw.prog) rw.stopProg = PROG.watchSave(path.join(path.dirname(e.exe), rw.ship === "soh" ? "Save" : "saves"), rw.prog, rw.prog.on);
  if (rw.ship) { rw.on = on; if (rw.how === "manual") raceSend({ title: g.t, state: "manual", why: "2 Ship 2 Harkinian meldet das Ziel nicht von selbst." }); }
  else if (rw.how === "mesen") { rw.stop = RACEW.watchFile(rw.done, on); if (rw.prog) rw.stopProg = RACEW.watchStand(rw.done, rw.prog.on); }
  else if (rw.how === "azahar") rw.stop = RACEW.watchAzahar(g.t, on, log, Number(process.env.ZL_RPC_PORT) || 45987);
  else if (rw.how === "dolphin") { const t0 = setTimeout(() => { rw.stop = RACEW.watchDolphin(process.env.ZL_MEMWATCH || rw.mw, ch.pid, g.t, on, log, rw.prog); }, 3000); rw.stop = () => clearTimeout(t0); }
  ch.on("exit", () => { if (raceCur !== rw) return; setTimeout(() => { if (raceCur === rw) { raceSend({ title: g.t, state: "closed", log: "Rennen: Emulator geschlossen" }); raceStop(); } }, 1500); });
}
ipcMain.handle("race-goals", () => { const o = {}; Object.keys(RACEW.GOALS).forEach(t => o[t] = RACEW.info(t)); o._emu = RACEW.RACE_EMU; return o; });
ipcMain.handle("race-stop", () => { raceStop(); return true; });
ipcMain.handle("race-last", () => raceLast);
// Vor dem Rennen: Mesen legt seine Einstellungen erst beim ersten Öffnen an. Ohne sie gäbe es keine Ziel-Erkennung, und Minish Cap startet nicht.
ipcMain.handle("race-emu-ready", (_, id) => { const e = cfg.emuPaths[id];
  if (!e || !fs.existsSync(e.exe)) return (EMU[id] ? EMU[id].name : "Der Emulator") + " fehlt. Bitte auf der Seite „Emulatoren“ installieren.";
  return id === "mesen" && !SAVES.mesenSettings(e.exe, padEnv()) ? "Mesen 2 wurde noch nie geöffnet. Öffne es einmal (Seite „Emulatoren“), bestätige die Einrichtung und schließ es wieder. Danach „Nochmal versuchen“." : ""; });
// Modus "ap" (Archipelago) startet nur ap.js, mit eigener Spieldatei und eigenem Spielstand-Ordner
ipcMain.handle("launch", (_, title, slot, mode, np) => launchGame(title, slot, mode === "ap" ? undefined : mode, np));
// Laufende Spiele. Wird der Launcher vorher geschlossen, zählt die Spielzeit bis dahin.
const live = new Map();
app.on("will-quit", () => { if (!live.size) return; reloadCfg(); live.forEach(x => { const p = cfg.play[x.title] = cfg.play[x.title] || { min: 0 }; p.min = (p.min || 0) + (Date.now() - x.t0 - KONSOLE.paused(x.ch)) / 60000; }); live.clear(); try { const t = CFG + ".ende.tmp"; fs.writeFileSync(t, JSON.stringify(cfg, null, 1)); try { fs.renameSync(t, CFG); } catch (e) { fs.copyFileSync(t, CFG); fs.unlinkSync(t); } } catch (e) { console.error(e); } });
// ----- Konsolen-Modus: Spiel im Launcher-Fenster, Home-Knopf, Schließen (konsole.js) -----
const KONSOLE = require("./konsole.js"); let quitting = false; app.on("before-quit", () => { quitting = true; });
KONSOLE.init({ cfg: () => cfg, save, win: () => win, quit: () => quitting || !win, tools: path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "tools") });
// ----- Mods: jedes Spiel über seinen eigenen Mod-Loader (mods.js) -----
const MODS = require("./mods.js");
const modCh = {}; // zuletzt mit Mods gestartete Programme
const progRuns = id => [modCh[id], shipCh[id]].some(c => c && alive(c));
MODS.init({ cfg: () => cfg, save, sevenZip, env: padEnv, azaharIni: (...a) => azaharIni(...a), running: g => progRuns(MODS.emu(g)), log: t => console.log(t),
  tell: (title, msg) => { if (win && !win.isDestroyed()) win.webContents.send("game-error", { title, info: true, msg }); } });
ipcMain.handle("mods-info", (_, t) => MODS.info(String(t)));
ipcMain.handle("mods-set", (_, key, o) => MODS.set(String(key), o && typeof o === "object" ? o : {}));
ipcMain.handle("mods-del", async (_, key, name) => { const p = await MODS.pathOf(String(key), String(name)); await shell.trashItem(p); return true; });
ipcMain.handle("mods-open", async (_, key) => { const { g, slot } = MODS.parse(String(key)), d = MODS.modDir(g, slot); await fsp.mkdir(d, { recursive: true }); return shell.openPath(d); });
ipcMain.handle("mods-add", async (_, key, folder) => {
  const { g } = MODS.parse(String(key)); let dir; try { dir = app.getPath("downloads"); } catch (e) {}
  const x = MODS.LOADER[MODS.kindOf(g)].ext, r = await dialog.showOpenDialog(win, folder ? { properties: ["openDirectory"], title: "Mod-Ordner wählen", defaultPath: dir }
    : { properties: ["openFile", "multiSelections"], title: "Mods wählen", defaultPath: dir, filters: [{ name: "Mods", extensions: [...new Set(x.concat(MODS.kindOf(g) === "rom" ? g.ext.map(e => e.slice(1)) : [], ["zip", "7z", "rar"]))] }] });
  if (r.canceled || !r.filePaths.length) return null; return MODS.add(String(key), r.filePaths);
});
// erst nach der Meldung „… startet“, die sie sonst gleich verdecken würde
const hintLater = (title, msg) => setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send("game-error", { title, info: true, msg }); }, 2500);
// Läuft dieses Programm noch, aus diesem oder einem anderen Launcher-Fenster? Windows sperrt die .exe solange gegen Schreiben.
const startedBy = new Set();
function exeRuns(exe) { if ([...startedBy].some(c => alive(c) && c.__exe === exe)) return true; try { fs.closeSync(fs.openSync(exe, "r+")); return false; } catch (e) { return /EBUSY|ETXTBSY/.test(e.code || ""); } }
// Eigener Spielstand pro Randomizer-Seed: Viele Randomizer benutzen für jeden Seed dieselbe Spielstand-Datei, ein neuer Seed würde sonst den alten Spielstand laden.
// Bis 1.18 lagen alle im Ordner „Randomizer“ selbst. Der Seed, der zuletzt gespielt wurde, bleibt dort (cfg.randoAlt).
function randoTag(g, slot) {
  const key = g.t + "#" + (slot || 0), r = (cfg.rando || {})[key] || {}, made = Date.parse(r.made); if ((RANDO.RANDO[g.t] || {}).type === "builtin" || !made) return "";
  cfg.randoAlt = cfg.randoAlt || {}; if (cfg.randoAlt[key] === undefined) { SAVES.setRandoTag(""); cfg.randoAlt[key] = SAVES.newestSave(SAVES.gameDir(g, "rando")) >= made ? r.made : ""; }
  return cfg.randoAlt[key] === r.made ? "" : "Seed " + (r.seed ? String(r.seed).slice(0, 24) + " " : "") + SICHER.stampOf(made);
}
// Kopie des Programms für ein weiteres Launcher-Fenster. Dateien werden nur verknüpft und brauchen keinen Platz, außer der .exe:
// Windows sperrt sie, solange sie läuft, und daran erkennt exeRuns, welches der beiden Spiele offen ist.
// Majora’s Mask mit der Maus: 2 Ship 2 Harkinian kann das nicht selbst. Unsere Fassung (gleicher Stand, nur mit tools/koop-2ship/maus.patch) liegt als
// zweite exe im selben Ordner, Einstellungen, Spielstände, Mods und Spieldaten sind also dieselben. Passt nur zu genau dieser Version.
const MAUS = { ver: "5.0.1", stand: "5.0.1 Maus 1", exe: "2ship-maus.exe" };
async function mausExe(exe, version) {
  if (String(version).replace(/^v/i, "") !== MAUS.ver) return null;
  const dir = path.dirname(exe), out = path.join(dir, MAUS.exe), mark = path.join(dir, "2ship-maus.txt"), z = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "tools", "2ship-maus.7z");
  let is = ""; try { is = fs.readFileSync(mark, "utf8"); } catch (e) {}
  if (is === MAUS.stand && fs.existsSync(out)) return out;
  await new Promise((res, rej) => execFile(sevenZip(), ["x", "-y", "-o" + dir, z, MAUS.exe], err => err ? rej(err) : res()));
  if (!fs.existsSync(out)) return null;
  await fsp.writeFile(mark, MAUS.stand); return out;
}
async function windowExe(id, exe) {
  const from = path.dirname(exe), to = path.join(DIRS.get("emus"), id + "-fenster" + INSTANCE), out = path.join(to, path.basename(exe)), own = /\.(json|ini|log)$/i;
  if (exeRuns(out)) throw new Error(EMU[id].name + " läuft noch. Bitte zuerst schließen.");
  const same = (a, b) => { try { const x = fs.statSync(a), y = fs.statSync(b); return x.size === y.size && Math.abs(x.mtimeMs - y.mtimeMs) < 2000; } catch (e) { return false; } };
  await (async function go(rel) {
    await fsp.mkdir(path.join(to, rel), { recursive: true });
    for (const f of await fsp.readdir(path.join(from, rel), { withFileTypes: true })) {
      const a = path.join(from, rel, f.name), b = path.join(to, rel, f.name);
      if (f.isDirectory()) { if (rel || !/^(Save|saves|mods|logs|Randomizer|debug)$/i.test(f.name)) await go(path.join(rel, f.name)); continue; }
      if (!f.isFile() || (own.test(f.name) ? fs.existsSync(b) : same(a, b))) continue;
      await fsp.rm(b, { force: true });
      if (!own.test(f.name) && !/\.exe$/i.test(f.name)) try { await fsp.link(a, b); continue; } catch (e) {} // geht nicht auf jedem Laufwerk
      await fsp.copyFile(a, b); const s = await fsp.stat(a); await fsp.utimes(b, s.atime, s.mtime);
    }
  })("");
  return out;
}
// Doppelklick auf „Spielen“: Zwei Programme mit demselben Spielstand würden sich gegenseitig überschreiben
const starting = new Set();
async function launchGame(title, ...a) {
  if (starting.has(title)) throw new Error(title + " startet gerade schon."); starting.add(title);
  try { return await launchNow(title, ...a); } finally { starting.delete(title); }
}
async function launchNow(title, slot, mode, np) {
  if (cfg.umzug) throw new Error("Die Spielstände ziehen noch um. Bitte starte den Launcher neu.");
  const g0 = ZELDA.flatMap(s => s.g).find(x => x.t === title); if (!g0) throw new Error("Unbekanntes Spiel.");
  const rr = ROOMS.ref(np && np.rr); ROOMS.check(rr); let rrun = rr && { title }; // aus einem Online-Raum gestartet: welcher Spielstand gehört dazu?
  const race = mode === "race" ? (np && typeof np === "object" ? np : {}) : null;
  if (!race) undoOpenRaces();
  const coop = mode === "coop", COOPEMU = { soh: "sohkoop", "2s2h": "2s2hkoop" }; if (coop && (!COOPEMU[g0.emu] || cfg.custom[g0.t])) throw new Error(cfg.custom[g0.t] ? "Koop geht nur mit " + (EMU[g0.emu] || {}).name + ". Für dieses Spiel ist ein eigenes Programm eingestellt." : "Für dieses Spiel gibt es keinen Koop.");
  // Im Rennen läuft Minish Cap in Mesen (mGBA kann kein Skript von außen laden)
  const mods = mode === "mods"; if (mods && (!MODS.kindOf(g0) || cfg.custom[g0.t])) throw new Error(cfg.custom[g0.t] ? "Für dieses Spiel ist ein eigenes Programm eingestellt. Mods gehen nur mit dem Standard-Programm." : "Für dieses Spiel gibt es keine Mods.");
  // Four Swords gibt es auch als DSi-Fassung (.nds). Die kann mGBA nicht, sie läuft in melonDS.
  const dsi = !race && !coop && !mods && g0.emu === "mgba" && !cfg.custom[g0.t] && mode !== "ap" && /\.nds$/i.test(cfg.files[title + "#" + slot] || "");
  // Achievements nur im normalen Spiel. Was Dolphin nicht spielt, läuft dafür in RetroArch, aber nur, wenn RetroAchievements diese Spielfassung kennt
  let ach = !race && !coop && !mods && !rr && !dsi && (!mode || mode === "normal") ? ACH.how(g0, !!cfg.custom[g0.t]) : null;
  if (ach && ach.how === "retro") { const c = await ACH.check(title, cfg.files[title + "#" + slot]); if (c.id === 0) { ach = null; hintLater(title, "Startet ohne Achievements: RetroAchievements kennt diese Fassung der Spieldatei nicht."); } }
  const retro = !!ach && ach.how === "retro";
  // Normales Ocarina of Time mit Majora-Masken: Die kann nur unser eigenes Programm, Spielstand und Einstellungen sind dieselben wie sonst
  let masks = !!cfg.ootMasks && !retro && !race && !coop && !mods && !rr && (!mode || mode === "normal") && g0.emu === "soh" && !cfg.custom[g0.t];
  let g = retro ? Object.assign({}, g0, { emu: "retroarch" }) : masks ? Object.assign({}, g0, { emu: "sohmasks" }) : mods ? Object.assign({}, g0, { emu: MODS.emu(g0) }) : race && RACEW.RACE_EMU[g0.t] && !cfg.custom[g0.t] ? Object.assign({}, g0, { emu: RACEW.RACE_EMU[g0.t] }) : coop ? Object.assign({}, g0, { emu: COOPEMU[g0.emu] }) : dsi ? Object.assign({}, g0, { emu: "melonds" }) : g0;
  if (dsi) { if (!cfg.emuPaths.melonds) await install("melonds"); if (win) win.webContents.send("game-error", { title, info: true, msg: "Die DSi-Fassung startet in melonDS. Dafür braucht melonDS den DSi-Modus mit den Systemdateien deiner eigenen Konsole." }); }
  if (installing.has(g.emu) && !cfg.custom[g.t]) throw new Error(EMU[g.emu].name + " wird gerade installiert. Bitte warte kurz.");
  if ((race || mods || retro) && g !== g0 && !cfg.emuPaths[g.emu]) await install(g.emu);
  // „soh“ und „sohmasks“ teilen sich die Einstellungen, also nie beide gleichzeitig
  if (g0.emu === "soh" && !cfg.custom[g0.t] && !coop) for (const id of masks ? ["soh", "sohmasks"] : ["sohmasks"]) if (shipCh[id] && alive(shipCh[id])) throw new Error(EMU[id].name + " läuft noch. Bitte zuerst schließen.");
  // Koop und Majora-Masken: eigenes Programm aus dem Launcher, wird bei Bedarf eingerichtet oder erneuert
  if ((coop || masks) && EMU[g.emu].bundle && !(cfg.emuPaths[g.emu] && cfg.emuPaths[g.emu].version === EMU[g.emu].ver && fs.existsSync(cfg.emuPaths[g.emu].exe))) {
    if (shipCh[g.emu] && alive(shipCh[g.emu])) throw new Error(EMU[g.emu].name + " läuft noch. Bitte zuerst schließen.");
    await install(g.emu);
    // Steuerung und Grafik beim ersten Mal vom normalen Programm übernehmen
    try { const n = cfg.emuPaths[g0.emu], a = n && SR.confFile(g0.emu, n.exe), b = SR.confFile(g.emu, cfg.emuPaths[g.emu].exe); if (a && fs.existsSync(a) && !fs.existsSync(b)) fs.copyFileSync(a, b);
      if (n && EMU[g.emu].data && String(n.version).replace(/^v/i, "") === EMU[g.emu].data) for (const f of SHIP.ARCHIVES[g.emu]) { const p = path.join(path.dirname(n.exe), f), q = path.join(path.dirname(cfg.emuPaths[g.emu].exe), f); if (fs.existsSync(p) && !fs.existsSync(q)) await fsp.copyFile(p, q); }
    } catch (x) { console.warn(x.message); }
  }
  if (masks) {
    const dir = path.dirname(cfg.emuPaths.sohmasks.exe); let r; try { r = MMM.prepare(dir, mmRoms()); } catch (x) { r = { ok: false, why: x.message }; }
    if (!r.ok && !fs.existsSync(path.join(dir, MMM.FILE))) { // ohne die eigene Majora’s-Mask-Datei ganz normal starten
      masks = false; g = g0; hintLater(title, "Startet ohne Majora-Masken. " + r.why);
    }
  }
  if (g0.emu === "soh" && !coop && !cfg.custom[g0.t] && cfg.emuPaths.soh && cfg.emuPaths.sohmasks && !(cfg.raceRestore || []).length)
    try { OOTM.syncConf(cfg.emuPaths.soh.exe, cfg.emuPaths.sohmasks.exe, masks); } catch (x) { console.warn("Einstellungen abgleichen:", x.message); }
  // Koop als Randomizer: Seed und Einstellungen aus dem Raum, eigener Spielstand-Ordner pro Seed
  const coopOpt = coop ? COOP.cleanOpt(g.emu === "sohkoop" && np ? np.opt : null) : null, coopRando = coopOpt && coopOpt.rando;
  const coopDir = !coop ? "" : coopRando ? "Randomizer " + coopRando.seed : coopOpt.masks ? SAVES.MASKS : "";
  let e = emuFor(g);
  if (!e) throw new Error("Für dieses Spiel ist noch kein Programm installiert.");
  if (!fs.existsSync(e.exe)) throw new Error(cfg.custom[g.t] ? "Das gewählte Programm gibt es nicht mehr: " + e.exe : (EMU[g.emu] ? EMU[g.emu].name : "Der Emulator") + " wurde nicht gefunden (" + e.exe + "). Bitte unter „Emulatoren“ neu installieren.");
  // Zweites Launcher-Fenster: eigenes Programm, sonst hätten beide Spiele denselben Spielstand-Ordner
  if (INSTANCE > 1 && (coop || race) && !cfg.custom[g.t] && SHIP.ARCHIVES[g.emu]) e = Object.assign({}, e, { exe: await windowExe(g.emu, e.exe) });
  if (g.emu === "2s2h" && !cfg.custom[g.t] && STEU.wahl(cfg, "2s2h") === "maus") {
    let x = null; try { x = await mausExe(e.exe, cfg.emuPaths["2s2h"].version); } catch (y) { console.error("Maus:", y); }
    if (x) e = Object.assign({}, e, { exe: x }); else hintLater(title, "Umsehen mit der Maus geht nur mit 2 Ship 2 Harkinian " + MAUS.ver + ". Tasten und Klicks gehen trotzdem.");
  }
  let rom = cfg.files[title + "#" + slot];
  let extra = [], apUndo = null;
  const raceDir = race && (race.tag || new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-"));
  if (race) {
    // Läuft das Spiel aus dem letzten Rennen noch, wird es geschlossen. Sonst könnte es (z. B. über Azahars Speicher-Server)
    // ein „Ziel erreicht“ aus dem alten Rennen melden. Spielstände von Rennen liegen ohnehin in eigenen Ordnern.
    const tag = String(race.tag || "");
    if (raceChild && alive(raceChild)) {
      if (raceChild.__tag === tag) throw new Error("Das Spiel läuft noch. Falls es hängt, schließ es zuerst und öffne es dann nochmal.");
      olog("Rennen", "Spiel aus dem letzten Rennen wird geschlossen"); try { raceChild.kill(); } catch (x) {} await new Promise(r => setTimeout(r, 1500));
    }
    raceChild = null; raceStop(); raceTagNow = tag; }
  // Koop und normales Spiel nutzen dasselbe Programm: nie beide gleichzeitig, sonst landen Spielstände im falschen Ordner
  const sc = !cfg.custom[g.t] && shipCh[g.emu]; if (sc && alive(sc) && (coop || sc.__coop)) throw new Error(EMU[g.emu].name + " läuft noch. Bitte zuerst schließen.");
  // Mods vom letzten Mal wegräumen: Normales Spiel, Randomizer, Rennen und Koop laufen immer ohne
  if (mods && progRuns(g.emu)) throw new Error(EMU[g.emu].name + " läuft noch. Bitte zuerst schließen.");
  if (!cfg.custom[g.t]) { try { await MODS.clean(g, e.exe); } catch (x) { if (mods || race) throw x; console.error(x); } }
  if (mode === "ap") rom = np.rom;
  if (mode === "rando" || race || RANDO.needsPrep(g)) { const rf = await RANDO.prepareLaunch(g, slot, race ? "race" : mode, rom); if (rf) rom = rf; }
  if (mode === "ap" && np.mod) await RANDO.albwMod(true, np.mod);
  let md = null;
  if (mods) {
    if (!rom && !EMU[g.emu].noRom) throw new Error("Keine Spieldatei zugeordnet.");
    try { md = await MODS.prepare(g0, slot || 0, e.exe, rom, ((cfg.cands || {})[title + "#" + (slot || 0)] || []).map(c => c.p)); } catch (x) { await MODS.clean(g, e.exe).catch(() => {}); throw x; }
    rom = md.rom;
    if (md.warn.length && win) win.webContents.send("game-error", { title, info: true, msg: md.warn.join(". ") + "." });
  }
  const needsRom = !(EMU[g.emu] && EMU[g.emu].noRom) || cfg.custom[g.t];
  // Tri Force Heroes online: ganz normal mit Spieldatei und Spielständen starten, Azahar-Raumfelder sind vorausgefüllt
  const tfhNet = mode === "netplay" && g.emu === "azahar";
  if (tfhNet) mode = "online"; // eigener Online-Spielstand
  if (needsRom && !rom && mode !== "netplay") throw new Error("Keine Spieldatei zugeordnet.");
  if (needsRom && mode !== "netplay" && !fs.existsSync(rom)) throw new Error("Die Spieldatei gibt es nicht mehr: " + rom + ". Ist das Laufwerk angeschlossen? Sonst wähle sie beim Spiel neu aus.");
  // .cia ist ein Installationspaket. Hat Azahar es schon installiert, das installierte Spiel starten, sonst fragt Azahar nach dem Installieren.
  let start = rom;
  if (g.emu === "azahar" && !cfg.custom[g.t] && /\.cia$/i.test(rom || "")) {
    const tid = ROMID.ctrTitleId(rom), app0 = tid && SAVES.ctrInstalled(SAVES.azaharUserDir(e.exe, padEnv()), tid);
    if (app0) start = app0; else if (win) win.webContents.send("game-error", { title, info: true, msg: "Das ist eine .cia-Datei. Azahar fragt jetzt, ob es sie installieren soll: mit „Yes“ bestätigen, danach Azahar schließen und nochmal auf „Spielen“ klicken." });
  }
  // Spielstände in den Saves-Ordner umlenken
  let sv = { args: [] }; const sm = masks ? "masks" : retro ? "ach" : mode;
  if (!cfg.custom[g.t]) await SICHER.soon(SAVES.folderName(g.t));
  // Erst hier, ohne Warten bis prepare: Ein gleichzeitiger Start eines anderen Spiels soll den Ordner nicht mehr ändern können
  if (coop) SAVES.setCoopTag(coopDir); if (race) SAVES.setRaceTag(raceDir); if (mode === "ap") SAVES.setApTag(np.tag); if (mode === "rando") SAVES.setRandoTag(randoTag(g, slot));
  const svDir = !cfg.custom[g.t] && mode !== "netplay" ? SAVES.gameDir(g, sm) : "";
  if (svDir) for (const x of live.values()) if (alive(x.ch) && x.dir === svDir && x.rom === rom) throw new Error(title + " läuft schon mit diesem Spielstand. Bitte zuerst schließen.");
  if (svDir) { const env = padEnv(); env.busy = () => exeRuns(e.exe); if (g.emu === "dolphin") { try { env.dolphinUser = path.dirname(PADS.dolphinConf(e.exe, env)); } catch (x) {} } sv = SAVES.prepare(g, sm, e.exe, rom, env, cfg); if (sv.note && win) win.webContents.send("game-error", { title, msg: sv.note, info: true }); }
  // Majora-Masken im Spielstand: einsetzen, wenn das Programm sie kennt, sonst vorher beiseitelegen
  if (g0.emu === "soh" && !retro && !cfg.custom[g.t] && !race && !coop) { const d = SAVES.gameDir(g, sm); if (masks) OOTM.open(d); else OOTM.close(d); }
  // Debug-Modus im Spiel an: Eine neue Datei 1 hätte sonst gleich alle Items („Vanilla Debug Save File“). Wer das will, kann es im Spiel weiter einstellen.
  if (/^soh/.test(g.emu) && !cfg.custom[g.t]) try { const f = SR.confFile(g.emu, e.exe), j = SR.readConf(f), k = "CVars.gDeveloperTools.DebugSaveFileMode"; if (SR.getP(j, k) === undefined) { SR.setP(j, k, 0); SR.writeConf(f, j); } } catch (x) { console.error("Debug-Spielstand:", x); }
  if (coop && !coopRando && g.emu === "sohkoop") { const n = OOTM.randoFiles(SAVES.gameDir(g, "coop")); if (n.length) hintLater(title, "Datei " + n.join(" und ") + " im Spielmenü " + (n.length > 1 ? "sind Randomizer-Spielstände" : "ist ein Randomizer-Spielstand") + ". Nimm für diesen Raum eine andere oder eine neue Datei."); }
  if (rrun) {
    if (cfg.custom[g.t]) rrun.own = true;
    else if (coop) rrun = coopRando ? { title, dirs: [SAVES.gameDir(g, "coop")] } : { title, slots: SAVES.gameDir(g, "coop") };
    else if (race) rrun.dirs = [SAVES.gameDir(g, "race")];
    else if (tfhNet) rrun.dirs = [SAVES.gameDir(g, "online")];
  }
  if ((mode === "rando" || race) && g.t === "Twilight Princess" && g.emu === "dolphin" && !cfg.custom[g.t]) extra = await RANDO.tpCard(g, slot, sv.gciDir, !!race);
  if (g.emu === "melonds" && !cfg.custom[g.t]) { if (md && md.run) md.run = SAVES.plainFile(md.run, padEnv(), svDir); else start = SAVES.plainFile(start, padEnv(), svDir); }
  if (retro) { // Zugangsdaten stehen nur während des Spiels in einer Datei neben RetroArch
    start = SAVES.plainFile(start, padEnv(), svDir); const r = await ACH.retroArgs(g.t, e.exe, sv.dir), a0 = sv.after; extra = r.args; sv.after = () => { r.after(); if (a0) a0(); };
  }
  let args = mode === "netplay" ? [] : langArgs(g).concat(extra, sv.args || [], md ? md.args : [], md && md.full ? md.full : e.args(md ? md.run : start));
  const shipRace = race && (g.emu === "soh" || g.emu === "2s2h") && !cfg.custom[g.t];
  const rw = shipRace ? await shipRacePrep(g, e, race) : race ? racePrep(g, e, args, race, rom) : null;
  if (shipRace) progStart(rw, g, e, race, rom);
  else if (race && !rw) progSend(g.t, String(race.tag || ""), { why: (PROG.plan(g.t, race.settings, { rom }).why) || "Ohne Ziel-Erkennung lässt sich der Fortschritt nicht mitlesen." });
  if (mode === "netplay" && g.emu === "dolphin" && !cfg.custom[g.t]) {
    np = np && typeof np === "object" ? np : {};
    if (rom && fs.existsSync(rom)) dolphinIsoPath(e.exe, path.dirname(rom));
    const nick = String(np.name || "Spieler").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 24) || "Spieler";
    // Host: Tunnel-Host oder (alte Methode) ohne Host-Code gestartet. Nur bei ihm liegt der Spielstand.
    const host = np.tun ? np.tun === "host" : !np.code, env = padEnv(); try { env.dolphinUser = path.dirname(PADS.dolphinConf(e.exe, env)); } catch (x) {}
    args = ["-C", "Dolphin.NetPlay.Nickname=" + nick].concat(SAVES.dolphinOnline(g, rom, env, cfg, host));
    if (rrun && host) rrun.dirs = [SAVES.gameDir(g, "online")];
    const tp = Number(np.tunPort) | 0;
    if (np.tun === "host") args.push("-C", "Dolphin.NetPlay.TraversalChoice=direct", "-C", "Dolphin.NetPlay.HostPort=" + TUN_PORT.dolphin, "-C", "Dolphin.NetPlay.ListenPort=" + TUN_PORT.dolphin, "-C", "Dolphin.NetPlay.UseUPNP=False");
    else if (np.tun === "guest" && tp > 0 && tp < 65536) args.push("-C", "Dolphin.NetPlay.TraversalChoice=direct", "-C", "Dolphin.NetPlay.Address=127.0.0.1", "-C", "Dolphin.NetPlay.ConnectPort=" + tp);
    else { args.push("-C", "Dolphin.NetPlay.TraversalChoice=traversal", "-C", "Dolphin.NetPlay.UseUPNP=True"); if (np.code && /^[0-9a-zA-Z]{4,16}$/.test(String(np.code))) args.push("-C", "Dolphin.NetPlay.HostCode=" + np.code); }
    olog("Launcher", "Dolphin startet für Netplay (" + (np.tun === "host" ? "Host über Tunnel, Port " + TUN_PORT.dolphin : np.tun === "guest" ? "Mitspieler über Tunnel" : "Traversal-Server") + ")");
  }
  // Dolphin: Warnung bei NKit-Abbildern und die Frage nach Nutzungsdaten überspringen, beides hält den Start an.
  // Gilt nur für diesen Start, Nutzungsdaten bleiben dabei aus.
  if (g.emu === "dolphin" && !cfg.custom[g.t]) args = ["-C", "Dolphin.Interface.SkipNKitWarning=True", "-C", "Dolphin.Analytics.PermissionAsked=True"].concat(ACH.dolphinArgs(!!ach), args);
  if (mode === "ap" && !cfg.custom[g.t]) {
    // Die Archipelago-Clients lesen den Speicher des Emulators: Übertaktung und geänderte Speichergröße stören dabei
    if (g.emu === "dolphin") args = ["-C", "Dolphin.Core.OverclockEnable=False", "-C", "Dolphin.Core.RAMOverrideEnable=False"].concat(args);
    if (g.emu === "azahar") { azaharIni(e.exe, "Debugging", { enable_rpc_server: "true" }); apUndo = keepRestore({ how: "azahar", exe: e.exe }, null); }
  }
  // Konsolen-Modus: ohne Menüleisten starten. Rückfragen beim Schließen abschalten, sonst bliebe „Schließen“ daran hängen.
  const kons = KONSOLE.wants(g.emu, mode, !!cfg.custom[g.t], tfhNet), voll = !cfg.custom[g.t] && { azahar: () => path.join(SAVES.azaharUserDir(e.exe, padEnv()), "config", "qt-config.ini"), mgba: () => PADS.mgbaFile(e.exe, padEnv()) }[g.emu];
  if (voll) try { if (kons) KONSOLE.fullKeep(g.emu, voll()); else KONSOLE.fullOff(g.emu); } catch (x) { console.warn("Vollbild:", x.message); }
  if (kons) args = KONSOLE.args(g.emu, !!cfg.custom[g.t]).concat(args);
  if (process.platform === "win32" || kons) { if (g.emu === "dolphin" && !cfg.custom[g.t]) args = ["-C", "Dolphin.Interface.ConfirmStop=False"].concat(args); if (g.emu === "azahar" && !cfg.custom[g.t]) azaharIni(e.exe, "UI", { confirmClose: "false" }); }
  if (tfhNet) {
    np = np && typeof np === "object" ? np : {}; const tp = Number(np.tunPort) | 0;
    const mp = np.tun === "host" ? { room_name: "Boat2Frendian " + String(np.room || "").replace(/[^A-Z0-9-]/gi, "").slice(0, 8), room_port: String(TUN_PORT.tfh), host_type: 1, max_player: 3, room_description: "Tri Force Heroes" }
      : { ip: "127.0.0.1", port: String(tp > 0 && tp < 65536 ? tp : TUN_PORT.tfh) };
    if (np.tun === "host") { const tid = rom && ROMID.ctrTitleId(rom); if (tid) mp.game_id = BigInt("0x" + tid).toString(); } // Spiel im „Raum erstellen“-Fenster schon ausgewählt
    azaharMultiplayer(e.exe, mp);
    const un = String(np.name3ds || ""); if (/^[A-Za-z0-9._ -]{4,10}$/.test(un)) { const r = azaharUsername(e.exe, un); olog("Launcher", r.ok ? (r.same ? "3DS-Benutzername ist schon „" + un + "“" : "3DS-Benutzername für den Raum auf „" + un + "“ gesetzt (vorher „" + r.old + "“)") : "3DS-Benutzername nicht gesetzt (" + r.why + ")");
      if (!r.ok && win) win.webContents.send("game-error", { title, info: true, msg: "Azahar: Bitte unter Emulation → Konfigurieren → System einen eigenen Benutzernamen eintragen (z. B. „" + un + "“). Mit demselben Namen wie ein Mitspieler lässt dich der Raum nicht rein." }); }
    olog("Launcher", "Azahar startet für Tri Force Heroes online (" + (np.tun === "host" ? "Host, Raum auf Port " + TUN_PORT.tfh : "Mitspieler, Direktverbindung zu 127.0.0.1:" + mp.port) + ")");
  }
  // Ship of Harkinian / 2 Ship 2 Harkinian: fehlt die .o2r-Datei, bekommt das Programm gleich eine passende ROM mit
  let shipOut = null;
  if (SHIP.ARCHIVES[g.emu] && !cfg.custom[g.t] && mode !== "netplay") {
    try {
      const k0 = g.t + "#0", cands = [cfg.files[k0]].concat(((cfg.cands || {})[k0] || []).map(c => c.p)).filter(Boolean);
      shipOut = await SHIP.prepare(g.emu, e.exe, cands, cfg, save); args = args.concat(shipOut.args);
      const note = shipOut.info || shipOut.warn; if (note && win) win.webContents.send("game-error", { title, info: true, msg: note });
      if (note) console.log("[" + g.emu + "] " + note);
    } catch (x) { console.warn("SoH/2S2H-Vorbereitung:", x.message); }
  }
  if (!cfg.custom[g.t]) applyPads(g.emu);
  // Alte oder neue Steuerung (rechter Stick = C-Tasten oder freie Kamera)
  if (SR.CONF[g.emu] && !cfg.custom[g.t]) try { STEU.apply(g.emu, e.exe, STEU.wahl(cfg, g0.emu), cfg.shipTempo); }
    catch (x) { console.error("Steuerung:", x); if (win) win.webContents.send("game-error", { title, info: true, msg: "Die Steuerung konnte nicht umgestellt werden: " + x.message }); }
  let coopEnd = null;
  if (COOP.KEYS[g.emu] && !cfg.custom[g.t] && mode !== "netplay") {
    if (coop) {
      let sail = null;
      try {
        const o = Object.assign({}, np && typeof np === "object" ? np : {}, { opt: coopOpt });
        if (coopRando) {
          const log = t => olog("Koop", t);
          sail = SR.sail({ seed: coopRando.seed, exe: e.exe, log, on: null, onSeed: r => { log("Seed im Spiel erstellt" + (r.icons ? ", Symbole " + r.icons : "")); if (win) win.webContents.send("race-seed", { title, coop: true, seed: coopRando.seed, hash: r.core, icons: r.icons || "" }); } });
          o.sailPort = await sail.ready; o.defs = require("./rando-defs.json").soh;
        }
        // Majora-Masken: Modelle und Bilder aus der eigenen Spieldatei holen. Ohne sie geht der Koop trotzdem, nur ohne die Masken.
        if (coopOpt.masks) { let r; try { r = MMM.prepare(path.dirname(e.exe), mmRoms()); } catch (x) { r = { ok: false, why: x.message }; } olog("Koop", r.ok ? "Majora-Masken bereit" : "Majora-Masken fehlen: " + r.why); }
        const undo = keepRestore(COOP.prepare(g.emu, e.exe, o), null); coopEnd = () => { if (sail) sail.stop(); undo(); };
      }
      catch (x) { if (sail) sail.stop(); if (sv.after) sv.after(); throw new Error("Koop konnte nicht eingerichtet werden: " + x.message); }
      olog("Launcher", EMU[g.emu].name + " startet im Koop (Anchor), Spielstände im Ordner Koop" + (coopRando ? "\\Randomizer " + coopRando.seed : "") + (g.emu === "sohkoop" ? ", Friendly Fire " + (coopOpt.ff ? "an" : "aus") + ", gemeinsamer Tod " + (coopOpt.deathLink ? "an" : "aus") + ", Majora-Masken " + (coopOpt.masks ? "an" : "aus") : ""));
    } else { try { COOP.clearStale(g.emu, e.exe); } catch (x) { console.warn("Koop-Rest:", x.message); } }
  }
  // Item-Tracker (PopTracker) für das normale Spiel, nicht aus Räumen und nicht beim Randomizer
  const trk = !rr && (!mode || mode === "normal" || mode === "mods") ? await TRACK.before({ g, slot: slot || 0, variant: mode === "mods" ? "mods" : "normal", exe: e.exe, rom, run: md ? md.run : rom, custom: !!cfg.custom[g.t], saves: SAVES.gameDir(g, sm) }).catch(x => { console.error(x); return null; }) : null;
  if (trk) args = args.concat(trk.args);
  if (rr) try { ROOMS.check(rr); } catch (x) { // zurückgesetzt, während das Spiel vorbereitet wurde
    if (coopEnd) coopEnd(); if (shipOut) SHIP.cleanup(shipOut); if (rw) [rw.stop, rw.restore].forEach(f => { try { if (f) f(); } catch (y) { console.error(y); } }); if (sv.after) sv.after(); throw x; }
  running++; let ended = false; const end = () => { if (!ended) { ended = true; running = Math.max(0, running - 1); } };
  const t0 = Date.now(); let ch;
  try { ch = spawn(e.exe, args, { cwd: path.dirname(e.exe), detached: true, stdio: "ignore" }); }
  catch (x) { // Start sofort gescheitert: alles zurückstellen, was für diesen Start umgestellt wurde
    end(); if (coopEnd) coopEnd(); if (apUndo) apUndo(); if (shipOut) SHIP.cleanup(shipOut);
    if (trk) trk.failed();
    if (rw) { [rw.stop, rw.restore].forEach(f => { try { if (f) f(); } catch (y) { console.error(y); } }); }
    if (sv.after) { try { sv.after(); } catch (y) { console.error(y); } }
    throw new Error("Das Programm ließ sich nicht starten: " + x.message);
  }
  if (/^soh/.test(g.emu) && !cfg.custom[g.t] && STEU.wahl(cfg, "soh") === "maus") require("./mausfang.js").fang(ch.pid);
  ROOMS.track(rr, rrun, ch, e.exe);
  KONSOLE.add(ch, { title, embed: kons, online: !!rr || coop || !!race });
  if (kons && voll) ch.on("exit", () => setTimeout(() => KONSOLE.fullOff(g.emu), 500));
  if (trk) trk.started(ch);
  if (SHIP.ARCHIVES[g.emu]) { shipCh[g.emu] = ch; ch.__coop = coop; }
  if (mods) modCh[g.emu] = ch;
  ch.__exe = e.exe; startedBy.add(ch); { const d = SAVES.folderName(g.t); ch.on("exit", () => { startedBy.delete(ch); setTimeout(() => SICHER.run(d), 1500); }); ch.on("error", () => startedBy.delete(ch)); }
  if (coopEnd) { let done = false; const fin = () => { if (!done) { done = true; coopEnd(); } }; ch.on("exit", fin); ch.on("error", () => { fin(); if (sv.after) sv.after(); }); }
  ch.on("error", err => { end(); if (apUndo) apUndo(); if (retro) sv.after(); if (shipOut) SHIP.cleanup(shipOut); if (rw && raceCur === rw) raceStop(); if (win) { win.webContents.send("game-error", { title, msg: err.message }); if (mode !== "netplay") win.webContents.send("game-run", { title, on: false, play: cfg.play[title] }); } });
  ch.on("exit", end); if (apUndo) ch.on("exit", () => setTimeout(apUndo, 1000));
  if (shipOut) ch.on("exit", () => { SHIP.cleanup(shipOut);
    // ältere Versionen beenden sich nach dem Erstellen der Spieldaten: dann einfach nochmal starten lassen
    if (shipOut.extracting && SHIP.haveArchive(g.emu, path.dirname(e.exe)) && Date.now() - t0 < 10 * 60000 && win) win.webContents.send("game-error", { title, info: true, msg: "Die Spieldaten sind fertig erstellt. Falls sich das Spiel danach geschlossen hat: einfach nochmal auf „Spielen“ klicken." }); });
  if (race) { raceChild = ch; ch.__tag = String(race.tag || ""); }
  if (rw) raceStart(rw, g, e, ch);
  // Den Eintrag beim Beenden frisch holen: Ein anderes Fenster kann die Einstellungen inzwischen neu geladen haben
  const played = () => cfg.play[title] = cfg.play[title] || { min: 0 }; played().last = new Date().toISOString(); save();
  if (mode !== "netplay") { if (win) win.webContents.send("game-run", { title, on: true }); live.set(ch, { title, t0, ch, dir: svDir, rom }); ch.on("error", () => live.delete(ch));
    ch.on("exit", () => { live.delete(ch); const p = played(); p.min = (p.min || 0) + (Date.now() - t0 - KONSOLE.paused(ch)) / 60000; if (sv.after) { try { sv.after(); } catch (x) { console.error(x); } } save(); if (win) win.webContents.send("game-run", { title, on: false, play: p }); }); }
  ch.unref();
  return true;
}
ACH.init({ first: INSTANCE === 1, cfg: () => cfg, save, version: VERSION, dataDir: DATA, games: () => ZELDA.flatMap(s => s.g), safe: require("electron").safeStorage, sevenZip, discId: f => { try { return ROMID.discId(f); } catch (e) { return null; } } }, ipcMain);
// ---- Archipelago (Multiworld) mit PopTracker ----
require("./ap.js").init({ cfg: () => cfg, save, reload: reloadCfg, EMU, sevenZip, win: () => win, install, launch: (t, s, o) => launchGame(t, s, "ap", o), runs: exe => exeRuns(exe), backup: d => SICHER.soon(d), log: t => olog("Archipelago", t),
  dotnet: (key, ver) => RANDO.ensureDotnet(key, sevenZip, ver),
  played: (title, ch) => { const t0 = Date.now(), p = cfg.play[title] = cfg.play[title] || { min: 0 }; p.last = new Date().toISOString(); save(); if (ch) KONSOLE.add(ch, { title, embed: false }); if (ch) ch.on("exit", () => { const q = cfg.play[title] = cfg.play[title] || { min: 0 }; q.min = (q.min || 0) + (Date.now() - t0) / 60000; save(); }); } });

// ---- Multiworld für einen Spieler: mehrere Spiele zu einem Randomizer verbunden ----
require("./multi.js").init({ cfg: () => cfg, save, reload: reloadCfg, win: () => win, log: t => olog("Multiworld", t) });

// ---- Item-Tracker für die normalen Spiele (PopTracker mit eigenen Paketen) ----
const TRACK = require("./tracker.js");
TRACK.init({ cfg: () => cfg, save, win: () => win, log: t => console.log(t), dataDir: DATA, keepRestore, mesenFile: exe => SAVES.mesenSettings(exe, padEnv()),
  hint: (title, msg) => { if (win && !win.isDestroyed()) win.webContents.send("game-error", { title, info: true, msg }); },
  memwatch: () => { const f = process.env.ZL_MEMWATCH || path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "tools", "race", "memwatch.exe"); return fs.existsSync(f) ? f : null; },
  mitlesen: () => { const f = process.env.ZL_MITLESEN || path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "tools", "mitlesen", "mitlesen.exe"); return fs.existsSync(f) ? f : null; },
  azaharRpc: exe => { azaharIni(exe, "Debugging", { enable_rpc_server: "true" }); return keepRestore({ how: "azahar", exe }, null); } });

// ---- Rangliste als eigenes großes Fenster (lässt sich z. B. auf einen zweiten Bildschirm ziehen) ----
let rankWin = null, rankData = null;
function rankOpen(d, focus) {
  rankData = d;
  if (rankWin && !rankWin.isDestroyed()) { rankWin.webContents.send("rank-data", d); if (focus) { if (rankWin.isMinimized()) rankWin.restore(); rankWin.show(); rankWin.focus(); } return; }
  // Größe und Platz vom letzten Mal, solange der Bildschirm noch da ist
  const b = cfg.rankBounds, scr = require("electron").screen, fits = b && scr.getAllDisplays().some(s => b.x + 60 < s.workArea.x + s.workArea.width && b.x + b.width - 60 > s.workArea.x && b.y >= s.workArea.y - 10 && b.y + 60 < s.workArea.y + s.workArea.height);
  const w = rankWin = new BrowserWindow(Object.assign({ width: 1200, height: 800 }, fits ? b : {}, { minWidth: 480, minHeight: 360, show: false, backgroundColor: "#0B1110", title: "Rangliste – " + APP_NAME, autoHideMenuBar: true, icon: path.join(__dirname, "icon.ico"),
    webPreferences: { preload: path.join(__dirname, "rankpreload.js"), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } }));
  w.on("page-title-updated", e => e.preventDefault());
  w.once("ready-to-show", () => { if (w.isDestroyed()) return; if (focus) w.show(); else w.showInactive(); }); // beim Rennstart nicht den Fokus vom Spiel nehmen
  w.on("close", () => { try { cfg.rankBounds = w.getNormalBounds(); save(); } catch (e) {} });
  w.on("closed", () => { if (rankWin === w) rankWin = null; });
  w.loadFile(path.join(__dirname, "ranking.html"));
}
function rankClose() { if (rankWin && !rankWin.isDestroyed()) rankWin.close(); }
const fromMain = e => win && !win.isDestroyed() && e.sender === win.webContents, fromRank = e => rankWin && !rankWin.isDestroyed() && e.sender === rankWin.webContents;
ipcMain.on("rank-open", (e, d, focus) => { if (fromMain(e) && d) rankOpen(d, focus); });
ipcMain.on("rank-update", (e, d) => { if (!fromMain(e) || !d) return; rankData = d; if (rankWin && !rankWin.isDestroyed()) rankWin.webContents.send("rank-data", d); });
ipcMain.on("rank-close", e => { if (fromMain(e)) rankClose(); });
ipcMain.on("rank-ready", e => { if (fromRank(e) && rankData) e.sender.send("rank-data", rankData); });
ipcMain.on("rank-full", e => { if (fromRank(e)) rankWin.setFullScreen(!rankWin.isFullScreen()); });

app.whenReady().then(() => {
  win = new BrowserWindow({ width: 1400, height: 900, minWidth: 900, minHeight: 600, backgroundColor: "#0B1110", title: APP_NAME + (INSTANCE > 1 ? " (Fenster " + INSTANCE + ")" : ""), autoHideMenuBar: true, icon: path.join(__dirname, "icon.ico"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false } });
  win.loadFile(path.join(__dirname, "index.html"));
  // ohne Launcher keine Rangliste und kein (unsichtbarer) Tunnel, sonst bliebe das Programm offen
  win.on("closed", () => { win = null; rankClose(); tunStop(); });
  if (INSTANCE === 1) undoOpenRaces();
  const resumed = resumeMove();
  win.webContents.once("did-finish-load", () => setTimeout(async () => { await resumed; watchInbox(); await inboxRun(); await SICHER.run(); if (migrateSaves().length) SICHER.run(); }, 2500));
});
app.on("window-all-closed", () => app.quit());
