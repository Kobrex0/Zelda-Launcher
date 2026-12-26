// Spielstände pro Spiel im Saves-Ordner (Standard: Dokumente\Boat2Frendian\Resourcen\Saves\<Spiel>).
// Jeder Emulator wird vor dem Start dorthin umgelenkt:
//   mGBA      -> Kommandozeile -C savegamePath / savestatePath
//   Dolphin   -> Kommandozeile -C (GCI-Ordner für GameCube, eigener Wii-NAND pro Spiel)
//   Mesen 2   -> settings.json (Preferences.SaveDataFolder), wird vor jedem Start gesetzt
//   melonDS   -> melonDS.toml (Instance0.SaveFilePath), wird vor jedem Start gesetzt
//   Azahar    -> Verknüpfung (Junction) des Spielstand-Ordners des Spiels auf den Saves-Ordner
//   Cemu      -> Verknüpfung (Junction) von mlc01\usr\save\00050000\<Spiel> auf den Saves-Ordner
//   SoH, 2S2H -> Verknüpfung (Junction) ihres Save-Ordners auf den Saves-Ordner
// Vorhandene Spielstände werden beim ersten Mal in den neuen Ordner kopiert (die Originale bleiben liegen).
const path = require("path"), fs = require("fs"), fsp = fs.promises;
const ROMID = require("./romid.js");
const DIRS = require("./dirs.js");

function folderName(title) { return String(title).replace(/[<>:"/\\|?*\u0000-\u001F]/g, " -").replace(/\s+/g, " ").replace(/[ .]+$/, "").trim().slice(0, 80) || "Spiel"; }
// Jede Startart hat ihren eigenen Ordner (Kai: Spielstände dürfen sich nie mischen, und nie entscheidet nur der Spielername):
//   normal                    Saves\<Spiel>                  mit Majora-Masken   …\Majora-Masken          Mit Mods   …\Mods
//   Randomizer                …\Randomizer[\Seed …]          Rennen              …\Rennen\<Rennen>        Archipelago …\Archipelago\<Slot und Raum>
//   Koop                      …\Koop, mit Majora-Masken …\Koop\Majora-Masken, als Randomizer …\Koop\Randomizer <Seed>
//   Online-Räume              …\Online                       mit Achievements in RetroArch …\Achievements
// Ein zweites Launcher-Fenster am selben PC ist ein zweiter Spieler: Koop und Rennen bekommen dort noch „Fenster 2“ dazu.
let RACE_TAG = "", AP_TAG = "", COOP_TAG = "", RANDO_TAG = "", WIN_TAG = "";
const tagOf = t => t ? folderName(String(t)).slice(0, 60).trim() : "";
function setRaceTag(t) { RACE_TAG = tagOf(t || ""); }
function setApTag(t) { AP_TAG = tagOf(t || ""); }
function setCoopTag(t) { COOP_TAG = tagOf(t); }
function setRandoTag(t) { RANDO_TAG = tagOf(t); }
function setWindow(n) { WIN_TAG = n > 1 ? "Fenster " + n : ""; }
const MASKS = "Majora-Masken";
const isR = m => !!m && m !== "normal" && m !== "netplay"; // eigener Ordner: nichts aus den Programmordnern übernehmen
const SUBDIR = { rando: () => ["Randomizer", RANDO_TAG], race: () => ["Rennen", RACE_TAG || "Rennen", WIN_TAG], ap: () => ["Archipelago", AP_TAG || "Spieler"], coop: () => ["Koop", WIN_TAG, COOP_TAG], mods: () => ["Mods"], ach: () => ["Achievements"], masks: () => [MASKS], online: () => ["Online"] };
function gameDir(g, mode) { return path.join(DIRS.get("saves"), folderName(g.t), ...(SUBDIR[mode] ? SUBDIR[mode]().filter(Boolean) : [])); }
// Ordner anderer Startarten und Ablagen: gehören nie zum Spielstand des Ordners, in dem sie liegen
const FOREIGN = /^(Koop|Rennen|Archipelago|Mods|Achievements|Dusklight|Online|Randomizer( \d+)?|Majora-Masken|Alte Spielstände|Sicherung vor .*|Fenster \d+|Seed .*)$/i;
const own = d => { try { return fs.readdirSync(d).filter(n => !FOREIGN.test(n)); } catch (e) { return []; } };
function hasSaves(d) { const any = p => { try { return fs.statSync(p).isDirectory() ? fs.readdirSync(p).some(n => any(path.join(p, n))) : true; } catch (e) { return false; } }; return own(d).some(n => any(path.join(d, n))); }
// Ganzen Ordner oder Datei kopieren, mit Änderungszeiten. Verknüpfungen auf Ordner werden wieder Verknüpfungen (Windows erlaubt ohne Admin nur Junctions).
function copyTree(a, b) {
  const s = fs.lstatSync(a);
  if (s.isSymbolicLink()) { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.symlinkSync(linkTarget(a), b, "junction"); return; }
  if (s.isDirectory()) { fs.mkdirSync(b, { recursive: true }); for (const n of fs.readdirSync(a)) copyTree(path.join(a, n), path.join(b, n)); return; }
  fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); try { fs.utimesSync(b, s.atimeMs / 1000, s.mtimeMs / 1000); } catch (e) {}
}
// Verschieben ohne halbe Sachen: Das Ziel (darf es noch nicht geben) erscheint erst, wenn alles kopiert ist, und das Original verschwindet erst danach.
const TMP = ".boat2frendian-tmp";
function moveTree(a, b) {
  fs.mkdirSync(path.dirname(b), { recursive: true });
  try { fs.renameSync(a, b); return; } catch (e) { if (!exists(a)) throw e; } // anderes Laufwerk oder gesperrt: kopieren
  const t = b + TMP, weg = a + ".alt" + TMP;
  try { fs.rmSync(t, { recursive: true, force: true }); copyTree(a, t); fs.renameSync(t, b); } catch (e) { try { fs.rmSync(t, { recursive: true, force: true }); } catch (x) {} throw e; }
  // Lässt sich das Original nicht wegnehmen (Datei offen), bleibt alles, wie es war
  try { fs.renameSync(a, weg); } catch (e) { fs.rmSync(b, { recursive: true, force: true }); throw e; }
  try { fs.rmSync(weg, { recursive: true, force: true }); } catch (e) { console.error(e); }
}
// Mehrere [von, nach] kopieren, ganz oder gar nicht: Bricht es ab, verschwindet das schon Kopierte wieder, der nächste Start versucht es neu
function copyAll(pairs) {
  const made = [];
  try { for (const [a, b] of pairs) { made.push(b); copyTree(a, b); } } catch (e) { made.forEach(b => { try { fs.rmSync(b, { recursive: true, force: true }); } catch (x) {} }); throw e; }
  return made.length;
}
// Eine Startart, die bisher einen anderen Spielstand mitbenutzt hat, bekommt beim allerersten Mal eine Kopie davon, danach nie wieder:
// Sonst käme ein gelöschter Spielstand zurück. Das Original bleibt liegen. Hat sie schon einen eigenen, wird nichts kopiert.
function firstCopy(cfg, key, from, to, pick) {
  cfg.onlineOwn = cfg.onlineOwn || {}; if (cfg.onlineOwn[key]) return 0;
  const L = hasSaves(to) ? [] : own(from).filter(f => !pick || pick(path.join(from, f))).map(f => [path.join(from, f), path.join(to, f)]), n = copyAll(L);
  cfg.onlineOwn[key] = true; return n; // erst merken, wenn das Kopieren geklappt hat
}
// Online-Räume (Four Swords, Four Swords Adventures, Tri Force Heroes) haben einen eigenen Spielstand in Saves\<Spiel>\Online. Beim allerersten Mal
// wird der normale dorthin kopiert, danach nie wieder: Sonst käme er nach dem Löschen zurück. pick() liefert [von, nach]-Paare.
function onlineCopy(cfg, key, pick) {
  cfg.onlineOwn = cfg.onlineOwn || {}; if (cfg.onlineOwn[key]) return;
  try { copyAll(pick().filter(([a, b]) => exists(a) && !exists(b))); } catch (e) { throw new Error("Der Online-Spielstand ließ sich nicht anlegen: " + e.message); }
  cfg.onlineOwn[key] = true; // erst merken, wenn das Kopieren geklappt hat
}
const exists = p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
const isEmpty = d => { try { return fs.readdirSync(d).length === 0; } catch (e) { return true; } };
// Spielstand an seinen richtigen Platz verschieben. Liegt dort schon einer, kommt der gefundene nach "Alte Spielstände" (nichts wird gelöscht).
let MOVED = [];
function copyIfMissing(src, dst) {
  try {
    if (!exists(src)) return false;
    if (path.resolve(src).toLowerCase() === path.resolve(dst).toLowerCase()) return false;
    let target = dst;
    if (exists(dst)) { const alt = path.join(path.dirname(dst), "Alte Spielstände"); target = path.join(alt, path.basename(dst)); let i = 2; while (exists(target)) target = path.join(alt, path.basename(dst).replace(/(\.[^.]+)?$/, " (" + i++ + ")$1")); }
    fs.mkdirSync(path.dirname(target), { recursive: true }); moveTree(src, target); MOVED.push({ from: src, to: target }); return true;
  } catch (e) { console.error(e); } return false;
}

// ---- Verknüpfung (Junction) ----
function isLink(p) { try { return fs.lstatSync(p).isSymbolicLink(); } catch (e) { return false; } }
function linkTarget(p) { try { return path.resolve(path.dirname(p), fs.readlinkSync(p)); } catch (e) { return null; } }
function stamp() { const d = new Date(), z = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + " " + z(d.getHours()) + "-" + z(d.getMinutes()); }
// Ersetzt den Ordner `place` durch eine Verknüpfung auf `target`. Ein echter Ordner wird erst nach `target` kopiert
// (wenn dort noch nichts liegt) und dann als Sicherung umbenannt, nie gelöscht.
// busy(): läuft das Programm noch? Dann nicht umstellen, sonst speichert das laufende Spiel in den falschen Ordner.
const same = (a, b) => !!a && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
function linkDir(place, target, busy) {
  fs.mkdirSync(target, { recursive: true });
  if (isLink(place) && same(linkTarget(place), target)) return;
  if (busy && exists(place) && busy()) throw new Error("Das Programm läuft noch mit einem anderen Spielstand. Bitte zuerst schließen.");
  if (isLink(place)) {
    fs.unlinkSync(place);
  } else if (exists(place)) {
    // vorhandene Spielstände in den Saves-Ordner verschieben, dann den leeren Ordner durch die Verknüpfung ersetzen
    for (const n of fs.readdirSync(place)) copyIfMissing(path.join(place, n), path.join(target, n));
    try { fs.rmdirSync(place); } catch (e) { fs.renameSync(place, place + " (Rest vor Boat2Frendian " + stamp() + ")"); }
  }
  fs.mkdirSync(path.dirname(place), { recursive: true });
  fs.symlinkSync(target, place, "junction");
}

// Mesen lädt kein Spiel, wenn im Pfad des Saves-Ordners ein Zeichen wie ’ oder ü steht, und melonDS findet dann die Spieldatei nicht.
// Beide bekommen deshalb eine Verknüpfung ohne Sonderzeichen auf denselben Ordner. Geht das nicht, bleibt es beim echten Pfad.
const WEGE = process.platform === "win32" || !!process.env.ZL_WEGE; // ZL_WEGE nur für eigene Tests
const plain = p => /^[\x20-\x7e]*$/.test(p);
const plainBases = env => [env.appData && path.join(env.appData, "The Legend of Zelda Launcher"), process.env.ProgramData && path.join(process.env.ProgramData, "Boat2Frendian")].filter(b => b && plain(b)).map(b => path.join(b, "Wege"));
function plainDir(dir, env) {
  if (!WEGE || plain(dir)) return dir;
  const id = require("crypto").createHash("sha1").update(path.resolve(dir).toLowerCase()).digest("hex").slice(0, 10);
  for (const b of plainBases(env)) { const p = path.join(b, id); try { linkDir(p, dir); return p; } catch (e) { console.error("Weg ohne Sonderzeichen:", e); } }
  return dir;
}
// Steht das Zeichen im Dateinamen selbst, hilft nur ein zweiter Name für die Datei (oder eine Kopie). Es gibt immer nur den vom letzten Start.
// Der Spielstand heißt wie die Spieldatei: Was in saves noch unter dem alten Namen liegt, bekommt den neuen, sonst finge das Spiel von vorn an.
function plainFile(file, env, saves) {
  if (!WEGE || !file || plain(file)) return file;
  const name = path.basename(file); if (plain(name)) return path.join(plainDir(path.dirname(file), env), name);
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length), easy = base.replace(/[‘’]/g, "'").replace(/[–—]/g, "-").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  // Fällt mehr weg als Akzente, könnten zwei Spieldateien gleich heißen (z. B. japanische Namen): dann mit Kennung
  const nb = plain(easy) ? easy : easy.replace(/[^\x20-\x7e]/g, "").trim() + " " + require("crypto").createHash("sha1").update(base).digest("hex").slice(0, 8), to = nb.trim() + (plain(ext) ? ext : "");
  for (const b of plainBases(env)) { const d = path.join(b, "Spiel"), p = path.join(d, to);
    try { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); try { fs.linkSync(file, p); } catch (e) { fs.copyFileSync(file, p); } if (saves) sameName(saves, base, nb.trim()); return p; } catch (e) { console.error("Name ohne Sonderzeichen:", e); } }
  return file;
}

function sameName(dir, from, to) {
  for (const d of [dir, path.join(dir, "Savestates")]) { let L = []; try { L = fs.readdirSync(d); } catch (e) { continue; }
    for (const n of L) if (n.startsWith(from + ".")) { const b = path.join(d, to + n.slice(from.length)); if (!exists(b)) moveTree(path.join(d, n), b); } }
}

// ---- Mesen 2 ----
function mesenSettings(exe, env) {
  const port = path.join(path.dirname(exe), "settings.json"); if (exists(port)) return port;
  const home = path.join(env.documents || "", "Mesen2", "settings.json"); return exists(home) ? home : null;
}
function mesenOld(f, rom, dir) {
  const base = path.basename(rom).replace(/\.[^.]+$/, ""), old = path.join(path.dirname(f), "Saves"), olds = path.join(path.dirname(f), "SaveStates");
  if (!same(old, dir)) { try { fs.readdirSync(old).filter(n => n.startsWith(base + ".")).forEach(n => copyIfMissing(path.join(old, n), path.join(dir, n))); } catch (e) {} }
  try { fs.readdirSync(olds).filter(n => n.startsWith(base + "_") || n.startsWith(base + ".")).forEach(n => copyIfMissing(path.join(olds, n), path.join(dir, "Savestates", n))); } catch (e) {}
}
function mesen(g, mode, exe, rom, env) {
  const dir = gameDir(g, mode), f = mesenSettings(exe, env); fs.mkdirSync(dir, { recursive: true });
  // Allererster Start: Mesen legt seine Einstellungen erst jetzt an und speichert noch im eigenen Ordner. Danach wird der Spielstand herübergeholt.
  if (!f) return { note: "Mesen startet zum ersten Mal. Schließ es nach der Einrichtung einmal und starte das Spiel neu, dann landen die Spielstände gleich im Saves-Ordner.", after: () => { const f2 = mesenSettings(exe, env); if (f2 && rom) mesenOld(f2, rom, dir); } };
  if (rom && !isR(mode)) mesenOld(f, rom, dir); // alte Spielstände aus Mesens eigenem Saves-Ordner übernehmen
  const j = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); j.Preferences = j.Preferences || {};
  const to = plainDir(dir, env);
  // Ein offenes Mesen nimmt das nächste Spiel selbst auf und speichert dann weiter in den alten Ordner
  if (env.busy && !same(j.Preferences.SaveDataFolder || "-", to) && env.busy()) throw new Error("Mesen läuft noch mit einem anderen Spielstand. Bitte zuerst schließen.");
  Object.assign(j.Preferences, { OverrideSaveDataFolder: true, SaveDataFolder: to, OverrideSaveStateFolder: true, SaveStateFolder: path.join(to, "Savestates") });
  fs.mkdirSync(path.join(dir, "Savestates"), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(j, null, 2)); return { args: [] };
}

// ---- mGBA ----
function mgba(g, mode, exe, rom) {
  const dir = gameDir(g, mode); fs.mkdirSync(path.join(dir, "Savestates"), { recursive: true });
  if (rom && !isR(mode)) nextToRom(rom, dir, /^\.ss\d$/i);
  return { args: ["-C", "savegamePath=" + dir, "-C", "savestatePath=" + path.join(dir, "Savestates")] };
}

// Spielstände, die neben der Spieldatei liegen (.sav und Savestates), in den Saves-Ordner verschieben
function nextToRom(rom, dir, stRe) {
  const base = path.basename(rom).replace(/\.[^.]+$/, ""), d = path.dirname(rom);
  let L = []; try { L = fs.readdirSync(d); } catch (e) { return; }
  L.forEach(n => { if (!n.startsWith(base + ".")) return; const ext = n.slice(base.length);
    if (/^\.(sav|srm)$/i.test(ext)) copyIfMissing(path.join(d, n), path.join(dir, n));
    else if (stRe.test(ext)) copyIfMissing(path.join(d, n), path.join(dir, "Savestates", n)); });
}

// ---- RetroArch (nur für Achievements) ----
// Eigener Spielstand. Beim allerersten Mal eine Kopie vom normalen: Mesen, mGBA und melonDS schreiben denselben Speicherinhalt, RetroArch erwartet nur
// die Endung .srm. Die PC-Ports speichern ganz anders, Ocarina of Time und Majora’s Mask fangen deshalb neu an.
function retroarch(g, mode, exe, rom, env, cfg) {
  const dir = gameDir(g, "ach"), from = gameDir(g), key = g.t + "#ach"; fs.mkdirSync(path.join(dir, "Savestates"), { recursive: true }); cfg.onlineOwn = cfg.onlineOwn || {};
  if (!cfg.onlineOwn[key]) {
    const at = n => fs.statSync(path.join(from, n)).mtimeMs, L = hasSaves(dir) ? [] : own(from).filter(n => /\.(sav|srm)$/i.test(n)).sort((a, b) => at(b) - at(a)), M = new Map();
    for (const n of L) { const to = n.replace(/\.[^.]+$/, ".srm"); if (!M.has(to.toLowerCase())) M.set(to.toLowerCase(), [path.join(from, n), path.join(dir, to)]); } // gibt es beide, zählt der neuere
    copyAll([...M.values()]); cfg.onlineOwn[key] = true;
  }
  return { args: [], dir: plainDir(dir, env) };
}

// ---- melonDS ----
function melonToml(exe, env) {
  const ed = path.dirname(exe), cands = [path.join(ed, "portable", "melonDS.toml"), path.join(ed, "melonDS.toml")];
  if (env.localAppData) cands.push(path.join(env.localAppData, "melonDS", "melonDS.toml"), path.join(env.localAppData, "melonDS", "melonDS", "melonDS.toml"));
  if (env.appData) cands.push(path.join(env.appData, "melonDS", "melonDS.toml"));
  const found = cands.filter(exists); if (found.length) return found;
  // noch nie gestartet: eigenen "portable"-Ordner anlegen, dann nimmt melonDS seine Einstellungen von dort
  fs.mkdirSync(path.join(ed, "portable"), { recursive: true }); return [path.join(ed, "portable", "melonDS.toml")];
}
// Einfache Anführungszeichen brauchen in TOML keine Umschreibung, gehen aber nicht, wenn im Pfad selbst ein ' steht
const tomlStr = s => /'/.test(s) ? '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"' : "'" + s + "'";
function setToml(txt, table, kv) {
  const lines = txt.split(/\r?\n/); let h = lines.findIndex(l => l.trim() === "[" + table + "]");
  if (h < 0) { if (lines.length && lines[lines.length - 1] !== "") lines.push(""); lines.push("[" + table + "]"); h = lines.length - 1; lines.push(""); }
  let end = lines.length; for (let i = h + 1; i < lines.length; i++) if (/^\s*\[/.test(lines[i])) { end = i; break; }
  Object.entries(kv).forEach(([k, v]) => {
    const re = new RegExp("^\\s*" + k + "\\s*="); let done = false;
    for (let i = h + 1; i < end; i++) if (re.test(lines[i])) { lines[i] = k + " = " + v; done = true; break; }
    if (!done) { lines.splice(h + 1, 0, k + " = " + v); end++; }
  });
  return lines.join("\n");
}
function melonds(g, mode, exe, rom, env) {
  const dir = gameDir(g, mode); fs.mkdirSync(path.join(dir, "Savestates"), { recursive: true });
  if (rom && !isR(mode)) nextToRom(rom, dir, /^\.ml\d+$/i);
  const to = plainDir(dir, env);
  melonToml(exe, env).forEach(f => { let t = ""; try { t = fs.readFileSync(f, "utf8"); } catch (e) {}
    fs.writeFileSync(f, setToml(t, "Instance0", { SaveFilePath: tomlStr(to), SavestatePath: tomlStr(path.join(to, "Savestates")) })); });
  return { args: [] };
}

// ---- Dolphin ----
function dolphin(g, mode, exe, rom, env) {
  const dir = gameDir(g, mode), gc = path.join(dir, "GameCube"), nand = path.join(dir, "Wii");
  fs.mkdirSync(gc, { recursive: true }); fs.mkdirSync(nand, { recursive: true });
  const user = env.dolphinUser, id = rom ? ROMID.discId(rom) : null;
  if (user && id && !isR(mode)) {
    // GameCube: .gci-Dateien dieses Spiels aus Dolphins GCI-Ordnern übernehmen
    ["USA", "EUR", "JAP"].forEach(r => { const d = path.join(user, "GC", r, "Card A");
      try { fs.readdirSync(d).filter(n => /\.gci$/i.test(n) && n.includes(id.slice(0, 4))).forEach(n => copyIfMissing(path.join(d, n), path.join(gc, n))); } catch (e) {} });
    // Wii: Spielstand aus Dolphins Wii-NAND übernehmen
    const hex = Buffer.from(id.slice(0, 4), "latin1").toString("hex"), sub = path.join("title", "00010000", hex);
    copyIfMissing(path.join(user, "Wii", sub), path.join(nand, sub));
  }
  return { args: ["-C", "Dolphin.Core.SlotA=8", "-C", "Dolphin.Core.GCIFolderAPathOverride=" + gc, "-C", "Dolphin.General.NANDRootPath=" + nand], gciDir: gc };
}

// Four Swords Adventures online: Beim Netplay zählt der Spielstand des Hosts. Dolphin bekommt dafür den Ordner Online, den Unterordner
// für die Region (EUR, USA, JAP) hängt es selbst an. Der Weg über „…PathOverride“ geht hier nicht, er würde bei Gästen den Abgleich vom Host stören.
function dolphinOnline(g, rom, env, cfg, host) {
  const dir = gameDir(g, "online"), id = rom ? ROMID.discId(rom) : null; fs.mkdirSync(dir, { recursive: true });
  if (host && id) {
    const reg = { E: "USA", J: "JAP" }[id[3]] || "EUR", old = env.dolphinUser ? path.join(env.dolphinUser, "GC", reg, "Card A") : "", norm = path.join(gameDir(g), "GameCube");
    const ls = d => { try { return fs.readdirSync(d).filter(n => /\.gci$/i.test(n) && n.includes(id.slice(0, 4))).map(n => path.join(d, n)); } catch (e) { return []; } };
    onlineCopy(cfg, g.t + "#" + reg, () => { const L = old && ls(old).length ? ls(old) : ls(norm); if (L.length) fs.mkdirSync(path.join(dir, reg), { recursive: true }); return L.map(f => [f, path.join(dir, reg, path.basename(f))]); });
  }
  return ["-C", "Dolphin.Core.SlotA=8", "-C", "Dolphin.Core.GCIFolderAPath=" + dir];
}

// Verknüpfung für einen Start setzen. after() stellt sie nach dem Spiel wieder auf den normalen Spielstand, aber nur, wenn seitdem kein anderer Start
// sie benutzt hat und das Programm (auch im zweiten Fenster) nicht mehr läuft. Windows gibt die .exe manchmal erst kurz nach dem Ende frei.
const USED = new Map();
function use(place, target, env) { linkDir(place, target, env.busy); const n = (USED.get(place) || 0) + 1; USED.set(place, n); return n; }
function useBack(place, target, normal, env) {
  const n = use(place, target, env), go = again => { if (USED.get(place) !== n) return; try { linkDir(place, normal, env.busy); } catch (e) { if (again) setTimeout(go, 2000, false).unref(); else console.error(e.message); } };
  return { args: [], after: () => go(true) };
}

// Erster Start eines Spiels mit unbekannter Title-ID: Dieser Start hat noch im Ordner des Programms gespeichert. Alles kommt zum normalen Spielstand,
// eine andere Startart bekommt eine Kopie. Der normale Spielstand kann mit darin liegen und darf nicht im Ordner der anderen Startart verschwinden.
function firstHome(place, normal, other) { linkDir(place, normal); if (other && !hasSaves(other)) copyAll([[normal, other]]); }

// ---- Azahar (3DS) ----
const CTR0 = "00000000000000000000000000000000";
function azaharUser(exe, env) {
  const port = path.join(path.dirname(exe), "user"); if (exists(port)) return port;
  for (const n of ["Azahar", "Lime3DS", "Citra"]) { const p = path.join(env.appData || "", n); if (exists(p)) return p; }
  return path.join(env.appData || "", "Azahar");
}
function ctrDataDir(user, tid) { return path.join(user, "sdmc", "Nintendo 3DS", CTR0, CTR0, "title", tid.slice(0, 8), tid.slice(8), "data"); }
// Von Azahar installiertes Spiel (aus einer .cia): die Programmdatei im Ordner "content", sonst null
function ctrInstalled(user, tid) {
  const d = path.join(path.dirname(ctrDataDir(user, tid)), "content"); let L = []; try { L = fs.readdirSync(d); } catch (e) { return null; }
  const n = L.filter(x => /^[0-9a-f]{8}\.app$/i.test(x)).sort()[0]; return n ? path.join(d, n) : null;
}
function azahar(g, mode, exe, rom, env, cfg) {
  const dir = gameDir(g, mode), user = azaharUser(exe, env);
  cfg.saveIds = cfg.saveIds || {};
  const tid = (rom && ROMID.ctrTitleId(rom)) || cfg.saveIds[g.t];
  if (tid) {
    const place = ctrDataDir(user, tid), normal = path.join(gameDir(g), tid); cfg.saveIds[g.t] = tid;
    if (!isR(mode)) { use(place, normal, env); return { args: [] }; }
    // erst den normalen Spielstand an seinen Platz bringen, dann auf den eigenen umstellen, nach dem Spiel zurück
    if (!isLink(place)) linkDir(place, normal, env.busy);
    if (mode === "online") onlineCopy(cfg, g.t + "#" + tid, () => [[normal, path.join(dir, tid)]]);
    if (mode === "mods") firstCopy(cfg, g.t + "#mods", gameDir(g), dir);
    return useBack(place, path.join(dir, tid), normal, env);
  }
  // Title-ID unbekannt (z. B. verschlüsselte Datei): nach dem Spielen nachsehen, welcher Spielstand sich geändert hat
  const base = path.join(user, "sdmc", "Nintendo 3DS", CTR0, CTR0, "title", "00040000"), t0 = Date.now();
  return { args: [], after: () => {
    let hit = null; try { fs.readdirSync(base).forEach(n => { const d = path.join(base, n, "data"); try { if (fs.statSync(d).mtimeMs >= t0 - 5000 || newest(d) >= t0 - 5000) hit = "00040000" + n; } catch (e) {} }); } catch (e) {}
    if (hit) { cfg.saveIds[g.t] = hit; try { firstHome(ctrDataDir(user, hit), path.join(gameDir(g), hit), mode === "online" || !isR(mode) ? "" : path.join(dir, hit)); } catch (e) { console.error(e); } return true; }
    return false;
  } };
}
function newest(d) { let m = 0; try { fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); m = Math.max(m, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs); }); } catch (e) {} return m; }

// ---- Cemu (Wii U) ----
// Cemus eigene Vorgaben: Was in der Datei fehlt, setzt Cemu auf 0, dann gäbe es OpenGL statt Vulkan und keinen Ton
const CEMU_START = "    <GameList>\n        <version_width>60</version_width>\n        <dlc_width>50</dlc_width>\n        <game_time_width>140</game_time_width>\n        <game_started_width>160</game_started_width>\n        <region_width>80</region_width>\n        <title_id>0</title_id>\n    </GameList>\n    <Graphic>\n        <api>1</api>\n        <UpscaleFilter>1</UpscaleFilter>\n        <Notification>\n            <ControllerBattery>false</ControllerBattery>\n        </Notification>\n    </Graphic>\n    <Audio>\n        <TVVolume>50</TVVolume>\n        <InputVolume>50</InputVolume>\n        <TVDevice>default</TVDevice>\n    </Audio>\n";
// Benutzerordner wie Cemu selbst: "portable"-Ordner neben der exe → settings.xml neben der exe (alte Installationen) → AppData\Cemu
function cemuPaths(exe, env) {
  const ed = path.dirname(exe); let user = path.join(env.appData || "", "Cemu");
  if (exists(path.join(ed, "portable"))) user = path.join(ed, "portable"); else if (exists(path.join(ed, "settings.xml"))) user = ed;
  let mlc = path.join(user, "mlc01");
  try { const x = fs.readFileSync(path.join(user, "settings.xml"), "utf8"), m = x.match(/<mlc_path>([^<]*)<\/mlc_path>/); if (m && m[1].trim()) mlc = m[1].trim().replace(/&amp;/g, "&"); } catch (e) {}
  return { user, mlc };
}
function cemuSaveDir(mlc, tid) { return path.join(mlc, "usr", "save", tid.slice(0, 8).toLowerCase(), tid.slice(8).toLowerCase()); }
function cemu(g, mode, exe, rom, env, cfg) {
  const dir = gameDir(g, mode), { mlc, user } = cemuPaths(exe, env);
  // Ohne settings.xml öffnet Cemu beim ersten Mal seine Einrichtung statt des Spiels, und im Konsolenmodus lässt es sich dann nicht schließen
  const xml = path.join(user, "settings.xml"); if (!exists(xml)) try { fs.mkdirSync(user, { recursive: true }); fs.writeFileSync(xml, '<?xml version="1.0" encoding="UTF-8"?>\n<content>\n    <mlc_path></mlc_path>\n    <check_update>true</check_update>\n' + CEMU_START + '</content>\n'); } catch (e) { console.error(e); }
  cfg.saveIds = cfg.saveIds || {}; const idKey = g.t + (mode === "rando" ? "#rando" : mode === "race" ? "#race" : "");
  const tid = (rom && ROMID.wiiuTitleId(rom)) || cfg.saveIds[idKey];
  if (tid && /^0005000010/i.test(tid)) { const place = cemuSaveDir(mlc, tid), low = tid.slice(8).toLowerCase(), normal = path.join(gameDir(g), low); cfg.saveIds[idKey] = tid;
    if (!isR(mode)) { use(place, normal, env); return { args: [] }; }
    if (!isLink(place)) linkDir(place, normal, env.busy);
    if (mode === "mods") firstCopy(cfg, g.t + "#mods", gameDir(g), dir);
    return useBack(place, path.join(dir, low), normal, env); }
  // Title-ID unbekannt (.wud/.wux): nach dem Spielen nachsehen, welcher Spielstand sich geändert hat
  const base = path.join(mlc, "usr", "save", "00050000"), t0 = Date.now();
  return { args: [], after: () => {
    let hit = null; try { fs.readdirSync(base).forEach(n => { const d = path.join(base, n); if (isLink(d)) return; try { if (newest(d) >= t0 - 5000) hit = "00050000" + n.toUpperCase(); } catch (e) {} }); } catch (e) {}
    if (hit) { const low = hit.slice(8).toLowerCase(); cfg.saveIds[idKey] = hit; try { firstHome(cemuSaveDir(mlc, hit), path.join(gameDir(g), low), isR(mode) ? path.join(dir, low) : ""); } catch (e) { console.error(e); } return true; }
    return false;
  } };
}

// ---- SoH / 2S2H ----
// Randomizer-Dateien im Spielstand-Ordner erkennen (SoH: fileType, 2S2H: saveType)
const isRandoFile = f => { try { return /^file\d.*\.(sav|json)$/i.test(path.basename(f)) && /"(fileType|saveType)"\s*:\s*1\b/.test(fs.readFileSync(f, "utf8")); } catch (e) { return false; } };
function ship(folder) { return (g, mode, exe, rom, env, cfg) => {
  const place = path.join(path.dirname(exe), folder), normal = gameDir(g), dir = gameDir(g, mode);
  if (!isR(mode)) { use(place, normal, env); return { args: [] }; }
  if (exists(place) && !isLink(place)) linkDir(place, normal, env.busy);
  if (mode === "mods") firstCopy(cfg, g.t + "#mods", normal, dir);
  // Bis 1.18 lagen Randomizer-Dateien beim normalen Spielstand
  if (mode === "rando") firstCopy(cfg, g.t + "#rando", normal, dir, isRandoFile);
  return useBack(place, dir, normal, env); }; }

// Die getrennten Programme für Koop und Majora-Masken kennen nur ihren eigenen Ordner, nie die normalen Spielstände
function coopOnly(folder) { return (g, mode, exe, rom, env, cfg) => {
  const dir = gameDir(g, "coop"); if (dir !== path.join(gameDir(g), "Koop") && !/^Randomizer /.test(COOP_TAG)) firstCopy(cfg, g.t + "#" + path.relative(gameDir(g), dir).split(path.sep).join("/"), path.join(gameDir(g), "Koop"), dir, f => !isRandoFile(f));
  linkDir(path.join(path.dirname(exe), folder), dir, env.busy); return { args: [] }; }; }
function masksOnly(g, mode, exe, rom, env, cfg) {
  // Bis 1.18 teilten sich beide Programme einen Spielstand. Die Verknüpfung zeigt dort noch auf den normalen Ordner.
  const place = path.join(path.dirname(exe), "Save"); if (exists(place) && !isLink(place)) linkDir(place, gameDir(g), env.busy);
  firstCopy(cfg, g.t + "#masks", gameDir(g), gameDir(g, "masks")); linkDir(place, gameDir(g, "masks"), env.busy); return { args: [] };
}

const BY_EMU = { retroarch, mesen, mgba, melonds, dolphin, azahar, cemu, soh: ship("Save"), "2s2h": ship("saves"), sohmasks: masksOnly, sohkoop: coopOnly("Save"), "2s2hkoop": coopOnly("saves") };

// -> { args: [...], after?: fn, note?: string, gciDir? }. Klappt es nicht, startet das Spiel nicht: Lieber kein Start als ein falscher Spielstand.
function prepare(g, mode, exe, rom, env, cfg) {
  const fn = BY_EMU[g.emu]; if (!fn || mode === "netplay") return { args: [] };
  try { fs.mkdirSync(gameDir(g, mode), { recursive: true });
    if (mode === "mods" && /^(mesen|mgba|melonds|dolphin)$/.test(g.emu)) firstCopy(cfg, g.t + "#mods", gameDir(g), gameDir(g, "mods"));
    return fn(g, mode, exe, rom, env, cfg) || { args: [] }; }
  catch (e) { console.error(e); throw new Error("Das Spiel wurde nicht gestartet, damit kein falscher Spielstand geladen wird. " + e.message); }
}
// Beim Start und nach jeder Suche: Spielstände aller zugeordneten Spiele, die noch woanders liegen, an ihren Platz verschieben.
// Mesen/melonDS-Einstellungen werden dabei nicht verändert (das passiert erst beim Spielstart).
function migrateAll(games, cfg, env, emuPaths) {
  MOVED = [];
  games.forEach(g => {
    if (cfg.custom && cfg.custom[g.t]) return;
    const roms = []; Object.keys(cfg.cands || {}).forEach(k => { if (k.split("#")[0] === g.t) (cfg.cands[k] || []).forEach(c => c && c.p && roms.push(c.p)); });
    Object.keys(cfg.files || {}).forEach(k => { if (k.split("#")[0] === g.t && cfg.files[k] && !roms.includes(cfg.files[k])) roms.push(cfg.files[k]); });
    const exe = (emuPaths[g.emu] || {}).exe, dir = gameDir(g);
    try {
      if (g.emu === "mgba") roms.forEach(r => nextToRom(r, dir, /^\.ss\d$/i));
      else if (g.emu === "melonds") roms.forEach(r => nextToRom(r, dir, /^\.ml\d+$/i));
      else if (g.emu === "mesen" && exe) { const f = mesenSettings(exe, env); if (f) { const old = path.join(path.dirname(f), "Saves"); if (path.resolve(old).toLowerCase() !== path.resolve(dir).toLowerCase()) roms.forEach(r => { const base = path.basename(r).replace(/\.[^.]+$/, ""); try { fs.readdirSync(old).filter(n => n.startsWith(base + ".")).forEach(n => copyIfMissing(path.join(old, n), path.join(dir, n))); } catch (e) {} }); } }
      else if (g.emu === "dolphin" && exe && env.dolphinUser) roms.forEach(r => { const id = ROMID.discId(r); if (!id) return;
        ["USA", "EUR", "JAP"].forEach(rg => { const d = path.join(env.dolphinUser, "GC", rg, "Card A"); try { fs.readdirSync(d).filter(n => /\.gci$/i.test(n) && n.includes(id.slice(0, 4))).forEach(n => copyIfMissing(path.join(d, n), path.join(dir, "GameCube", n))); } catch (e) {} });
        const sub = path.join("title", "00010000", Buffer.from(id.slice(0, 4), "latin1").toString("hex")); copyIfMissing(path.join(env.dolphinUser, "Wii", sub), path.join(dir, "Wii", sub)); });
      else if (g.emu === "azahar" && exe) { cfg.saveIds = cfg.saveIds || {}; const tid = roms.map(r => ROMID.ctrTitleId(r)).find(Boolean) || cfg.saveIds[g.t]; if (tid) { const pl = ctrDataDir(azaharUser(exe, env), tid); if (exists(pl) && !isLink(pl)) { cfg.saveIds[g.t] = tid; linkDir(pl, path.join(dir, tid)); } } }
      else if (g.emu === "cemu" && exe) { cfg.saveIds = cfg.saveIds || {}; const tid = roms.map(r => ROMID.wiiuTitleId(r)).find(t => t && /^0005000010/i.test(t)) || cfg.saveIds[g.t]; if (tid) { const pl = cemuSaveDir(cemuPaths(exe, env).mlc, tid); if (exists(pl) && !isLink(pl)) { cfg.saveIds[g.t] = tid; linkDir(pl, path.join(dir, tid.slice(8).toLowerCase())); } } }
      else if ((g.emu === "soh" || g.emu === "2s2h") && exe) { const pl = path.join(path.dirname(exe), g.emu === "soh" ? "Save" : "saves"); if (exists(pl) && !isLink(pl)) linkDir(pl, dir); }
    } catch (e) { console.error(e); }
  });
  return MOVED.slice();
}
// Spielstand-Ordner umgezogen (Ordner geändert oder Dokumente\Zelda Launcher -> Boat2Frendian): Verknüpfungen, die noch in den
// alten Ordner zeigen, sofort auf den neuen umbiegen, damit die Emulatoren auch ohne den Launcher die Spielstände finden.
function relinkAll(cfg, env, emuPaths, from, to) {
  const fl = path.resolve(from).toLowerCase(), places = [];
  ["soh", "sohkoop", "sohmasks", "2s2h", "2s2hkoop"].forEach(id => { const e = emuPaths[id]; if (e && e.exe) places.push(path.join(path.dirname(e.exe), /^soh/.test(id) ? "Save" : "saves")); });
  const ids = Object.values(cfg.saveIds || {}).filter(Boolean);
  if (emuPaths.azahar && emuPaths.azahar.exe) { const u = azaharUser(emuPaths.azahar.exe, env); ids.filter(t => /^00040000/i.test(t)).forEach(t => places.push(ctrDataDir(u, t))); }
  if (emuPaths.cemu && emuPaths.cemu.exe) { const m = cemuPaths(emuPaths.cemu.exe, env).mlc; ids.filter(t => /^0005000010/i.test(t)).forEach(t => places.push(cemuSaveDir(m, t))); }
  for (const b of plainBases(env)) try { for (const n of fs.readdirSync(b)) places.push(path.join(b, n)); } catch (e) {}
  let n = 0;
  [...new Set(places)].forEach(pl => { try {
    if (!isLink(pl)) return; const t = linkTarget(pl); if (!t) return; const tl = path.resolve(t).toLowerCase();
    if (tl !== fl && !tl.startsWith(fl + path.sep)) return;
    const nt = path.join(to, path.resolve(t).slice(path.resolve(from).length)); fs.mkdirSync(nt, { recursive: true });
    fs.unlinkSync(pl); fs.symlinkSync(nt, pl, "junction"); n++;
  } catch (e) { console.error(e); } });
  return n;
}
// ---- Spielstand-Ordner umziehen (Einstellungen, Speicherorte) ----
// Ganz oder gar nicht: Lässt sich ein Spiel nicht verschieben, kommt alles wieder an den alten Platz. Liegt im neuen Ordner schon ein Spielstand
// desselben Spiels, zählt der bisher benutzte, der andere wandert dort nach „Alte Spielstände“. names: nur diese Ordner, ohne Angabe alles.
const OLDS = "Alte Spielstände", anyFile = p => { try { const s = fs.lstatSync(p); return s.isDirectory() ? fs.readdirSync(p).some(n => anyFile(path.join(p, n))) : true; } catch (e) { return false; } };
function moveSaves(from, to, names) {
  fs.mkdirSync(to, { recursive: true }); const done = [], out = { moved: 0, aside: [] }, day = stamp();
  let L = fs.readdirSync(from).filter(n => !n.endsWith(TMP)); if (names) { const S = new Set(names.map(n => n.toLowerCase())); L = L.filter(n => S.has(n.toLowerCase())); }
  try {
    for (const n of L) {
      const a = path.join(from, n), free = d => { let c = path.join(to, OLDS, day, d), i = 2; while (exists(c)) c = path.join(to, OLDS, day + " (" + i++ + ")", d); return c; }; let b = path.join(to, n);
      if (exists(b) && n === OLDS) { if (!anyFile(a)) continue; b = free("Mitgenommen"); }
      else if (exists(b)) {
        if (!anyFile(a)) continue; // nur leere Ordner: der im neuen Ordner bleibt
        if (!anyFile(b)) fs.rmSync(b, { recursive: true, force: true });
        else { const c = free(n); moveTree(b, c); done.push([b, c]); out.aside.push(n); }
      }
      moveTree(a, b); done.push([a, b]); out.moved++;
    }
  } catch (e) {
    let back = true; for (const [a, b] of done.reverse()) try { moveTree(b, a); } catch (x) { back = false; console.error(x); }
    throw new Error("Die Spielstände ließen sich nicht verschieben" + (back ? ", darum bleibt alles, wie es war" : ". Ein Teil liegt schon in " + to) + ". " + e.message);
  }
  return out;
}
// Neueste Änderung an den eigenen Dateien eines Ordners, 0 = noch kein Spielstand
function newestSave(d) { let m = 0; own(d).forEach(n => { const p = path.join(d, n); try { m = Math.max(m, fs.statSync(p).isDirectory() ? newest(p) : fs.statSync(p).mtimeMs); } catch (e) {} }); return m; }
module.exports = { copyTree, moveTree, moveSaves, OLDS, newestSave, onlineCopy, firstCopy, hasSaves, setRandoTag, setWindow, MASKS, dolphinOnline, relinkAll, prepare, gameDir, folderName, setRaceTag, setApTag, setCoopTag, mesenSettings, plainFile, setToml, linkDir, migrateAll, azaharUserDir: azaharUser, cemuPaths, ctrDataDir, ctrInstalled };
