// Alle Ordner, in denen der Launcher etwas ablegt. Jeder lässt sich in den Einstellungen ändern (cfg.dirs).
const { app } = require("electron");
const path = require("path"), fs = require("fs");
function docs() { try { return app.getPath("documents"); } catch (e) { return app.getPath("home"); } }
// Datenordner: Dokumente\Boat2Frendian (seit 1.0). Gibt es nur den alten Dokumente\Zelda Launcher (Umbenennen ging nicht), den.
// Beim ersten Start anders gewählt (erststart.js): cfg.root, dann liegt wirklich alles dort, auch die Emulatoren.
const OWN = () => { const r = getCfg().root; return typeof r === "string" && path.isAbsolute(r) ? r : null; };
const ROOT = () => { const w = OWN(); if (w) return w; const n = path.join(docs(), "Boat2Frendian"), o = path.join(docs(), "Zelda Launcher"); return fs.existsSync(n) || !fs.existsSync(o) ? n : o; };
const RES = () => path.join(ROOT(), "Resourcen");
const INBOX_NAME = "» ROMs hier reinlegen «";
// Reihenfolge = Reihenfolge in den Einstellungen. Neue Speicherorte hier eintragen, dann erscheinen sie automatisch dort.
const LIST = [
  { k: "inbox", name: "ROMs zum Einsortieren", desc: "Leg hier beliebige Spieldateien rein (auch .zip/.7z/.rar). Der Launcher erkennt sie und verschiebt sie in den passenden Spiel-Ordner. Was er nicht erkennt, landet im Unterordner „Nicht erkannt“.", def: () => path.join(ROOT(), INBOX_NAME) },
  { k: "roms", name: "Spiele", desc: "Ein Unterordner pro Spiel, alle Versionen (EU, US, JP …) zusammen. Wird immer durchsucht.", def: () => path.join(RES(), "Spiele") },
  { k: "saves", name: "Spielstände (Saves)", desc: "Ein Unterordner pro Spiel, z. B. Saves\\Ocarina of Time. Jede Startart hat darin ihren eigenen Ordner: „Randomizer“ (einer pro Seed), „Majora-Masken“, „Mods“, „Archipelago“, „Rennen“, „Koop“ und „Online“. Von jedem Spielstand legt der Launcher automatisch 4 Kopien im Wechsel in „Saves-Sicherungen“ daneben ab.", def: () => path.join(RES(), "Saves") },
  { k: "covers", name: "Cover", desc: "Bilder für die Bibliothek, ein Unterordner pro Spiel.", def: () => path.join(RES(), "Cover") },
  { k: "manuals", name: "Anleitungen", desc: "Original-Spielanleitungen als PDF, ein Unterordner pro Spiel. Eigene PDFs kannst du einfach dazulegen.", def: () => path.join(RES(), "Anleitungen") },
  { k: "patches", name: "Patches", desc: "Patch-Dateien für Fan-Übersetzungen (.xdelta, auch als .zip/.7z), ein Unterordner pro Spiel. Der Launcher holt sich von hier den Patch und wendet ihn auf eine Kopie deiner Spieldatei an.", def: () => path.join(RES(), "Patches") },
  { k: "mods", name: "Mods", desc: "Mods für „Mit Mods spielen“, ein Unterordner pro Spiel. Du kannst Mods auch von Hand hineinlegen, Archive packt der Launcher aus.", def: () => path.join(RES(), "Mods") },
  { k: "rando", name: "Randomizer", desc: "Randomizer-Programme, Kopien der Spiele und erzeugte Seeds.", def: () => path.join(RES(), "Randomizer") },
  { k: "ap", name: "Archipelago", desc: "Archipelago, PopTracker mit den Tracker-Paketen, Zusatzprogramme und deine Patch-Dateien. Hast du Archipelago schon installiert, benutzt der Launcher deine Installation.", def: () => path.join(RES(), "Archipelago") },
  { k: "bios", name: "BIOS-Dateien", desc: "Für Emulatoren, die eine BIOS-Datei verlangen (gba_bios.bin für Mesen). Du musst nichts hineinlegen, der Launcher bringt ein freies Ersatz-BIOS mit. Eine eigene Datei hier wird automatisch benutzt.", def: () => path.join(RES(), "BIOS") },
  { k: "emus", name: "Emulatoren", desc: "Hier installiert der Launcher Dolphin, mGBA, Mesen und Co.", def: () => OWN() ? path.join(RES(), "Emulatoren") : path.join(app.getPath("userData"), "emulators") }
];
let getCfg = () => ({});
function init(fn) { getCfg = fn; }
function get(k) { const d = (getCfg().dirs || {})[k]; const e = LIST.find(x => x.k === k); return d && path.isAbsolute(d) ? d : e.def(); }
function info() { return LIST.map(x => ({ k: x.k, name: x.name, desc: x.desc, path: get(x.k), def: x.def(), custom: get(x.k) !== x.def() })); }
module.exports = { init, get, info, LIST, root: ROOT };
