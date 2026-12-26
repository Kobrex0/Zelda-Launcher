// Spiele mit Mods starten. Es gibt keinen gemeinsamen Mod-Loader für alle Spiele, darum benutzt jedes Spiel seinen eigenen Weg:
//   ship    Ship of Harkinian / 2 Ship 2 Harkinian: eingebauter Mod-Loader (Ordner „mods“, CVar gSettings.EnabledMods)
//   dusk    Twilight Princess: PC-Port Dusklight mit eingebautem Mod-Loader (.dusk)
//   dolphin GameCube/Wii: Riivolution-Mods, Textur-Pakete und xdelta-Patches über Dolphin
//   azahar  3DS: load\mods\<Title-ID> (LayeredFS, code.ips) und load\textures\<Title-ID>
//   cemu    Wii U: Graphic Packs
//   rom     NES, SNES, GB, GBC, GBA, DS: kein Mod-Loader vorhanden, Mods sind Patches (ROM-Hacks). NES zusätzlich HD-Pakete in Mesen
// Mods liegen in Resourcen\Mods\<Spiel>. Der Launcher legt sie nur für „Mit Mods spielen“ beim Programm ab und räumt sie vor
// jedem anderen Start wieder weg. Dateien, die nicht vom Launcher stammen, fasst er dabei nie an.
"use strict";
const path = require("path"), fs = require("fs"), fsp = fs.promises, crypto = require("crypto"), { execFile } = require("child_process");
const DIRS = require("./dirs.js"), SAVES = require("./saves.js"), ROMID = require("./romid.js"), ZIP = require("./zip.js"), SR = require("./shiprace.js"), RP = require("./rompatch.js"), SORTER = require("./sorter.js"), FST = require("./discfst.js");
const { ZELDA } = require("./games.js");

const ARCH = /\.(zip|7z|rar)$/i, SHIPX = /\.(o2r|otr|ootrs)$/i, TEX = /^tex1_.*\.(png|dds)$/i, DISC = /\.(iso|gcm|rvz|gcz|ciso|wia|wbfs)$/i, PATCHX = /\.(ips|ups|bps|xdelta|vcdiff)$/i;
const MARK = ".boat2frendian", CEMU_DIR = "Boat2Frendian Mods", MANIFEST = ".boat2frendian-mods.json";
// how: so werden die Mods bei diesem Spiel geladen (steht auf der Spielseite). loader: gibt es einen echten Mod-Loader?
const LOADER = {
  ship: { name: "eingebauter Mod-Loader", ext: ["o2r", "otr", "ootrs"], files: ".o2r und .otr, auch als .zip" },
  dusk: { name: "Dusklight (PC-Port mit eingebautem Mod-Loader)", ext: ["dusk"], files: ".dusk und Textur-Pakete für Dolphin, auch als .zip" },
  dolphin: { name: "Dolphin (Riivolution und Texturen)", ext: ["xdelta", "iso", "gcm", "rvz", "wbfs", "ciso"], files: "Riivolution-Mods, Mods mit Dateien der Disc (z. B. Link.arc), Textur-Pakete, .xdelta-Patches und fertig gepatchte Discs, auch als .zip" },
  azahar: { name: "Azahar (Mod-Ordner)", ext: [], files: "Mods mit romfs, exefs oder code.ips und Textur-Pakete, am einfachsten als .zip" },
  cemu: { name: "Cemu (Graphic Packs)", ext: [], files: "Graphic Packs und Mods mit content-Ordner, am einfachsten als .zip" },
  rom: { name: null, ext: ["ips", "ups", "bps", "xdelta"], files: "ROM-Hacks als .ips, .ups, .bps oder .xdelta und fertig gepatchte Spieldateien, auch als .zip" }
};
const KIND = { soh: "ship", "2s2h": "ship", dolphin: "dolphin", azahar: "azahar", cemu: "cemu", mgba: "rom", mesen: "rom", melonds: "rom" };
const EXTRA = {
  "Ocarina of Time": { links: [{ name: "GameBanana", url: "https://gamebanana.com/games/16121" }] },
  "Majora’s Mask": { links: [{ name: "GameBanana", url: "https://gamebanana.com/games/20371" }] },
  "Twilight Princess": { kind: "dusk", links: [{ name: "Dusklight-Mods", url: "https://gamebanana.com/games/24774" }] },
  "Breath of the Wild": { ukmm: true }
};
const HACKS = [{ name: "ROM-Hacks suchen", url: "https://www.romhacking.net/" }];

let X = null; // { cfg, save, sevenZip, tell, log }
const C = () => X.cfg();
const games = () => ZELDA.flatMap(s => s.g);
const kindOf = g => (EXTRA[g.t] && EXTRA[g.t].kind) || KIND[g.emu] || null;
const exists = p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch (e) { return false; } };
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const within = (p, d) => { const r = path.relative(d, p); return !!r && !r.startsWith("..") && !path.isAbsolute(r); };
const keyOf = (g, slot) => g.t + "#" + (slot || 0);
function parse(key) { const i = String(key).lastIndexOf("#"), g = games().find(x => x.t === String(key).slice(0, i)), slot = Number(String(key).slice(i + 1)); if (!g || !g.slots[slot]) throw new Error("Unbekanntes Spiel."); return { g, slot, key: keyOf(g, slot) }; }
function modDir(g, slot) { const d = path.join(DIRS.get("mods"), SAVES.folderName(g.t)); return g.slots.length > 1 ? path.join(d, SAVES.folderName(g.slots[slot || 0].l)) : d; }
function state(key) { const c = C(); c.mods = c.mods || {}; const s = c.mods[key] = c.mods[key] || {}; s.order = Array.isArray(s.order) ? s.order : []; s.off = Array.isArray(s.off) ? s.off : []; s.opt = s.opt && typeof s.opt === "object" ? s.opt : {}; return s; }
function free(p) { let t = p, i = 2; const e = path.extname(p), b = p.slice(0, p.length - e.length); while (exists(t)) t = b + " (" + i++ + ")" + e; return t; }

// ---------- Dateien ----------
// Ordner löschen, ohne je durch eine Verknüpfung in den Mods-Ordner hineinzulöschen
async function wipe(p) {
  let st; try { st = await fsp.lstat(p); } catch (e) { return; }
  if (st.isSymbolicLink() || !st.isDirectory()) return fsp.unlink(p).catch(async e => { if (st.isSymbolicLink()) return fsp.rmdir(p); throw e; });
  for (const n of await fsp.readdir(p)) await wipe(path.join(p, n));
  await fsp.rmdir(p);
}
async function walk(dir, rel, out, limit) {
  let L; try { L = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const f of L) { if (f.name.startsWith(".") || f.name === "__MACOSX") continue; const p = path.join(dir, f.name), r = rel ? rel + "/" + f.name : f.name;
    let d = f.isDirectory(), fi = f.isFile(); if (f.isSymbolicLink()) { try { const s = await fsp.stat(p); d = s.isDirectory(); fi = s.isFile(); } catch (e) { continue; } }
    if (d) { out.dirs.push(r); await walk(p, r, out, limit); } else if (fi) out.files.push(r);
    if (out.files.length > (limit || 200000)) throw new Error("Dieser Mod-Ordner hat zu viele Dateien."); }
  return out;
}
const tree = (dir) => walk(dir, "", { dirs: [], files: [] });
// Ohne doppelten Platzbedarf ablegen (harte Verknüpfung), auf einem anderen Laufwerk als Kopie. Vorhandenes wird erst entfernt,
// sonst würde das Überschreiben die Originaldatei im Mods-Ordner verändern.
async function place(src, dst) {
  await fsp.mkdir(path.dirname(dst), { recursive: true }); await fsp.rm(dst, { force: true });
  try { await fsp.link(await fsp.realpath(src), dst); } catch (e) { await fsp.copyFile(src, dst); }
}
async function move(src, dst) { await fsp.mkdir(path.dirname(dst), { recursive: true }); try { await fsp.rename(src, dst); } catch (e) { if (e.code !== "EXDEV") throw e; await fsp.cp(src, dst, { recursive: true }); await fsp.rm(src, { recursive: true, force: true }); } }

// ---------- Was steckt in einem Mod? ----------
const attr = (s, k) => { const m = s.match(new RegExp("\\b" + k + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)')")); return m ? unxml(m[2] !== undefined ? m[2] : m[3]) : ""; };
const unxml = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
// Riivolution-XML: Auswahlmöglichkeiten des Mods. 0 = aus, 1 = erste Auswahl …
function riivOptions(file) {
  let x; try { x = fs.readFileSync(file, "utf8"); } catch (e) { return null; } x = x.replace(/<!--[\s\S]*?-->/g, "");
  const root = x.match(/<wiidisc\b[^>]*>/); if (!root) return null;
  const idt = (x.match(/<id\b[^>]*>/) || [""])[0], out = { game: attr(idt, "game"), regions: [...x.matchAll(/<region\b[^>]*>/g)].map(m => attr(m[0], "type")).filter(Boolean), options: [] };
  for (const s of x.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)) for (const o of s[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)) {
    const ch = [...o[2].matchAll(/<choice\b([^>]*)>/g)].map(c => attr(c[1], "name")); if (!ch.length) continue;
    // Steht der Mod von sich aus auf „aus“, würde nichts passieren. Eingeschaltet im Launcher heißt darum: erste Auswahl.
    const d = parseInt(attr(o[1], "default"), 10) || 0; out.options.push({ section: attr(s[1], "name"), id: attr(o[1], "id"), name: attr(o[1], "name"), choices: ch, def: d > 0 && d <= ch.length ? d : 1 }); }
  return out;
}
const optKey = (xml, o) => xml + "|" + o.section + "|" + (o.id || o.name);
const top = (list) => { const L = [...new Set(list)], m = Math.min(...L.map(r => r ? r.split("/").length : 0)); return L.filter(r => (r ? r.split("/").length : 0) === m); };
const up = r => r.includes("/") ? r.slice(0, r.lastIndexOf("/")) : "";
const NCCH = /^(romfs|romfs_ext|exefs|code\.ips|code\.bps|exheader\.bin)$/i;

// Dolphin: Mods, die nur einzelne Dateien der Disc mitbringen (ohne Riivolution-XML). → [{ f, to, tree }], to: Platz auf der Disc
// tree: im Mod steht der ganze Pfad (Ordner „files“ wie beim Entpacken mit Dolphin), sonst zählt nur der Dateiname
const LOOSE = /\.(arc|szs|lz|aw|aaf|baa|bas|ast|dsp|adp|thp|tpl|bnr|brstm|brsar|brres|rel)$/i, DISCTOP = /(?:^|\/)((?:res|audiores|tetora|gc4sword)\/.+)$/i;
function discFiles(files) {
  const out = []; for (const f of files) { const a = f.match(/(?:^|\/)files\/(.+)$/i); if (a) { out.push({ f, to: a[1], tree: true }); continue; }
    if (/(^|\/)sys\/main\.dol$/i.test(f)) { out.push({ f, to: "main.dol", dol: true }); continue; } if (!LOOSE.test(f)) continue;
    const b = f.match(DISCTOP); out.push(b ? { f, to: b[1], tree: true } : { f, to: f.slice(f.lastIndexOf("/") + 1) }); }
  return out;
}
// Welche Dateien des Spiels ersetzt der Mod? → [{ f, k }]. Zwei gleiche k im selben Mod heißt: Er bringt mehrere Varianten mit.
function targets(kind, t) {
  if (kind === "dolphin") return discFiles(t.files).map(x => ({ f: x.f, k: x.to.toLowerCase() }));
  if (kind === "azahar") return t.files.map(f => { const m = f.match(/^(.*?)(?:^|\/)((?:romfs|romfs_ext|exefs)\/.+|code\.(?:ips|bps)|exheader\.bin)$/i); if (!m) return null; const id = m[1].match(/(?:^|\/)([0-9a-f]{16})(?=\/|$)/i); return { f, k: (id ? id[1] : "") + "|" + m[2].toLowerCase() }; }).filter(Boolean);
  if (kind === "cemu") return t.files.map(f => { const m = f.match(/(?:^|\/)((?:content|aoc)\/.+)$/i); return m && { f, k: m[1].toLowerCase() }; }).filter(Boolean);
  return [];
}
// → { dir, names }: names sind die Unterordner von dir, von denen nur einer gelten kann
function variants(kind, t) {
  const by = new Map(); for (const x of targets(kind, t)) by.set(x.k, (by.get(x.k) || []).concat(x.f)); let best = null;
  for (const L of by.values()) { if (L.length < 2) continue; const p = L.map(f => f.split("/")); let i = 0; while (p.every(q => i < q.length - 1 && q[i] === p[0][i])) i++;
    if (p.some(q => i >= q.length - 1)) continue; const dir = p[0].slice(0, i).join("/"); if (!best || i < best.i) best = { i, dir, names: new Set() }; if (best.dir === dir) p.forEach(q => best.names.add(q[i])); }
  return best && { dir: best.dir, names: [...best.names].sort((a, b) => a.localeCompare(b, "de", { numeric: true })) };
}

// → { type, label, bad?, … } ; name: Eintrag direkt im Mods-Ordner des Spiels
async function inspect(kind, dir, name) {
  const p = path.join(dir, name), isDir = fs.statSync(p).isDirectory(), t = isDir ? await tree(p) : { dirs: [], files: [name] };
  const base = r => r.slice(r.lastIndexOf("/") + 1), tex = t.files.filter(f => TEX.test(base(f)));
  if (kind === "ship") {
    const f = t.files.filter(x => SHIPX.test(x)); if (!f.length) return { bad: "Darin ist keine .o2r- oder .otr-Datei." };
    return { type: "ship", label: f.every(x => /\.otr$/i.test(x)) ? "Mod (älteres .otr-Format)" : f.every(x => /\.ootrs$/i.test(x)) ? "Musik" : "Mod", files: f.map(x => isDir ? path.join(p, x) : p) };
  }
  if (kind === "dusk") {
    let j = null; try { j = isDir ? JSON.parse(fs.readFileSync(path.join(p, "mod.json"), "utf8")) : JSON.parse(ZIP.read(fs.readFileSync(p), "mod.json").toString("utf8")); } catch (e) {}
    if (!j || !j.id) return { bad: "Das ist kein lesbarer Dusklight-Mod (mod.json fehlt)." };
    const code = isDir ? t.files.some(x => /\.(dll|luau?)$/i.test(x)) : (() => { try { return ZIP.list(fs.readFileSync(p)).some(x => /\.(dll|luau?)$/i.test(x.name)); } catch (e) { return false; } })();
    return { type: "dusk", id: String(j.id), title: j.name ? String(j.name).slice(0, 120) : null, label: "Mod" + (j.version ? " " + String(j.version).slice(0, 20) : "") + (code ? " · enthält Programmcode" : "") };
  }
  if (kind === "dolphin") {
    if (!isDir) return DISC.test(name) ? { type: "game", label: "Fertig gepatchte Disc", file: p } : PATCHX.test(name) ? { type: "patch", label: "Patch", file: p } : { bad: "Dieses Format kann Dolphin nicht laden." };
    const xml = t.files.filter(f => /\.xml$/i.test(f) && /(^|\/)riivolution\/[^/]+$/i.test(f)).map(f => ({ f, o: riivOptions(path.join(p, f)) })).filter(x => x.o);
    if (xml.length) return { type: "riiv", label: "Riivolution-Mod", xml: xml.map(x => ({ rel: x.f, file: path.join(p, x.f), root: path.join(p, up(up(x.f))), o: x.o })) };
    const df = discFiles(t.files); if (df.length) return { type: "disc", label: "Dateien der Disc", root: p, files: df };
    if (tex.length) return { type: "tex", label: "Textur-Paket", root: p, files: tex };
    return { bad: "Darin ist kein Riivolution-Mod, kein Textur-Paket und keine Datei der Disc." };
  }
  if (kind === "azahar") {
    const parts = t.dirs.concat(t.files).filter(r => NCCH.test(base(r))); const roots = parts.map(up).map(r => /^exefs$/i.test(base(r)) ? up(r) : r);
    if (roots.length) { const by = {}; roots.forEach(r => { const m = r.match(/(?:^|\/)([0-9a-f]{16})(?=\/|$)/i), k = m ? m[1].toUpperCase() : ""; (by[k] = by[k] || []).push(r); });
      return { type: "ncch", label: "Mod", by: Object.fromEntries(Object.keys(by).map(k => [k, top(by[k]).map(r => path.join(p, r))])) }; }
    if (tex.length) return { type: "tex", label: "Textur-Paket", root: p, files: t.files.filter(f => TEX.test(base(f)) || /(^|\/)pack\.json$/i.test(f)) };
    return { bad: t.files.some(f => /(^|\/)[0-9a-f]{16}\.txt$/i.test(f)) ? "Das sind Cheats, kein Mod. In Azahar: Rechtsklick auf das Spiel → Eigenschaften → Cheats." : "Darin sind weder romfs, exefs, code.ips noch Texturen." };
  }
  if (kind === "cemu") {
    const rules = t.files.filter(f => /(^|\/)rules\.txt$/i.test(f)).map(up); let roots = rules.filter(r => !rules.some(q => q !== r && (q === "" || r.startsWith(q + "/"))));
    if (!roots.length) { const c = t.dirs.filter(r => /^(content|aoc)$/i.test(base(r))).map(up); roots = c.length ? top(c) : []; }
    if (roots.length) return { type: "cemu", label: rules.length ? "Graphic Pack" : "Mod", roots: roots.map(r => path.join(p, r)) };
    return { bad: t.files.some(f => /\.bnp$/i.test(f)) ? "Mods im Format .bnp brauchen UKMM." : "Darin ist kein Graphic Pack und kein content-Ordner." };
  }
  if (isDir) { const hd = t.files.filter(f => /(^|\/)hires\.txt$/i.test(f)).map(up); return hd.length ? { type: "hd", label: "HD-Paket", root: path.join(p, top(hd)[0]) } : { bad: "Darin ist kein ROM-Hack und kein HD-Paket." }; }
  return PATCHX.test(name) ? { type: "patch", label: "ROM-Hack (Patch)", file: p } : { type: "game", label: "Fertig gepatchte Spieldatei", file: p };
}
// Bleibt im Speicher, solange sich am Eintrag nichts ändert (große Textur-Pakete nicht bei jedem Öffnen der Seite durchsuchen)
const SEEN = new Map();
async function look(kind, dir, name) {
  const p = path.join(dir, name); let st; try { st = await fsp.stat(p); } catch (e) { return { bad: "Datei fehlt." }; }
  const sig = st.size + "|" + st.mtimeMs, k = kind + "|" + p, h = SEEN.get(k); if (h && h.sig === sig) return h.v;
  let v; try { v = await inspect(kind, dir, name); } catch (e) { v = { bad: e.message }; } SEEN.set(k, { sig, v }); return v;
}
const okFile = (g, kind, n) => kind === "ship" ? SHIPX.test(n) : kind === "dusk" ? /\.dusk$/i.test(n) : kind === "dolphin" ? DISC.test(n) || /\.(xdelta|vcdiff)$/i.test(n) : kind === "rom" ? PATCHX.test(n) || g.ext.includes(path.extname(n).toLowerCase()) : false;

// ---------- Dusklight: An/Aus steht in seiner eigenen config.json, damit Launcher und Spiel immer dasselbe zeigen ----------
const duskUser = g => path.join(DIRS.get("saves"), SAVES.folderName(g.t), "Dusklight");
const duskVar = id => "mod." + [...id].map(c => c === "." ? "_" : c === "_" ? "__" : c).join("") + ".enabled";
function duskConf(g) { const f = path.join(duskUser(g), "config.json"); if (!exists(f)) return { f, j: {} }; const j = JSON.parse(fs.readFileSync(f, "utf8")); return { f, j: j && typeof j === "object" ? j : {} }; }

// ---------- Liste ----------
async function entries(g, slot) {
  const dir = modDir(g, slot), kind = kindOf(g), S = state(keyOf(g, slot)); let L = [];
  try { L = (await fsp.readdir(dir, { withFileTypes: true })).filter(f => !f.name.startsWith(".") && (f.isDirectory() || f.isSymbolicLink() || okFile(g, kind, f.name))).map(f => f.name); } catch (e) {}
  // Neue Mods kommen nach oben (höchster Vorrang), der Rest behält seine Reihenfolge
  const known = S.order.filter(n => L.includes(n)), neu = L.filter(n => !known.includes(n)).sort((a, b) => a.localeCompare(b, "de", { numeric: true }));
  let dc = null; if (kind === "dusk") { try { dc = duskConf(g).j; } catch (e) { dc = {}; } }
  const out = []; for (const n of neu.concat(known)) { const v = await look(kind, dir, n); out.push({ name: n, v, on: !v.bad && (kind === "dusk" ? dc[duskVar(v.id)] !== false : !S.off.includes(n)) }); }
  return out;
}
// ROM-Hacks bekommen immer eigene Spielstände (das Spiel ist ein anderes), bei den übrigen Spielen ist es wählbar
async function info(title) {
  const g = games().find(x => x.t === title), kind = g && kindOf(g); if (!kind) return null; if (C().custom && C().custom[g.t]) return { custom: true };
  const ex = EXTRA[g.t] || {}, out = { kind, loader: LOADER[kind].name, files: LOADER[kind].files, links: ex.links || (kind === "rom" ? HACKS : [{ name: "Mods suchen", url: "https://gamebanana.com/search?_sSearchString=" + encodeURIComponent("Zelda " + g.t.replace(/’/g, "'")) }]), ukmm: !!ex.ukmm, hd: g.ext.includes(".nes"), slots: [] };
  for (let i = 0; i < g.slots.length; i++) {
    const key = keyOf(g, i), dir = modDir(g, i); await fsp.mkdir(dir, { recursive: true });
    if (kind === "ship") { const n = await adopt(g).catch(e => { console.error(e); return 0; }); if (n) out.adopted = n; }
    await unpackDropped(g, i).catch(e => console.error(e));
    const S = state(key), L = await entries(g, i); await remember(g, i, L);
    out.slots.push({ key, label: g.slots[i].l || "", dir, ownShow: kind !== "dusk" && kind !== "rom", mods: L.map(x => ({ name: x.name, title: x.v.title || x.name.replace(/\.(o2r|otr|ootrs|dusk|ips|ups|bps|xdelta|vcdiff)$/i, ""), label: x.v.label || "", bad: x.v.bad || null, on: x.on,
      opts: x.v.type === "riiv" ? x.v.xml.flatMap(m => m.o.options.map(o => { const k = optKey(m.rel, o), v = (S.opt[x.name] || {})[k]; return { k, name: o.name, choices: o.choices, v: Number.isInteger(v) ? v : o.def }; })) : [] })) });
  }
  return out;
}

// ---------- Hinzufügen ----------
async function unpack(file, to) { await fsp.mkdir(to, { recursive: true }); try { await SORTER.unpack(X.sevenZip(), file, to); } catch (e) { throw new Error("„" + path.basename(file) + "“ ließ sich nicht entpacken." + (/\.rar$/i.test(file) ? " Entpack es mit 7-Zip oder WinRAR und nimm dann „Ordner hinzufügen“." : "")); } }
// Inhalt eines (entpackten) Ordners übernehmen → Anzahl der Mods. take: verschieben statt kopieren
async function takeTree(g, slot, src, name, take, notes) {
  const kind = kindOf(g), dir = modDir(g, slot), t = await tree(src), base = r => r.slice(r.lastIndexOf("/") + 1); let n = 0;
  const put = async (a, b) => { const to = free(path.join(dir, b)); if (take) await move(a, to); else await fsp.cp(a, to, { recursive: true, dereference: true }); n++; };
  // Einzelne Mod-Dateien: jede ein eigener Eintrag, damit man sie einzeln ein- und ausschalten kann
  const one = t.files.filter(f => okFile(g, kind, base(f)));
  if (one.length && !(kind === "dolphin" && t.files.some(f => /(^|\/)riivolution\/[^/]+\.xml$/i.test(f)))) {
    for (const f of one) await put(path.join(src, f), base(f)); // liegen Texturen dabei, kommen sie als eigener Eintrag dazu
    if (take && kind === "dolphin" && t.files.some(f => TEX.test(base(f)))) await put(src, name + " (Texturen)");
    return n; }
  if (kind === "ship") throw new Error("In „" + name + "“ ist keine .o2r- oder .otr-Datei. " + (t.files.some(f => /\.(z64|n64|v64)$/i.test(f)) ? "Das ist eine ganze N64-Spieldatei, die der PC-Port nicht als Mod laden kann." : "Nur solche Mods laufen mit dem PC-Port."));
  if (kind === "dusk") {
    const roots = t.files.filter(f => /(^|\/)mod\.json$/i.test(f)).map(up);
    if (roots.length) { for (const r of top(roots)) await put(path.join(src, r), r ? base(r) : name); return n; }
    const tex = t.files.filter(f => TEX.test(base(f))); if (!tex.length) throw new Error("In „" + name + "“ ist kein Dusklight-Mod (.dusk) und kein Textur-Paket.");
    // Textur-Paket für Dolphin: als Dusklight-Mod verpacken, dann lässt es sich wie jeder andere Mod schalten
    const to = free(path.join(dir, name)), tmp = path.join(dir, ".neu-" + process.pid + "-" + Date.now());
    for (const f of tex) { const d = path.join(tmp, "textures", f); await fsp.mkdir(path.dirname(d), { recursive: true }); await fsp.copyFile(path.join(src, f), d); }
    await fsp.writeFile(path.join(tmp, "mod.json"), JSON.stringify({ id: "boat2frendian.textures.t" + crypto.createHash("sha1").update(path.basename(to)).digest("hex").slice(0, 10), name: path.basename(to), version: "1.0.0", author: "", description: "Textur-Paket, vom Launcher als Mod verpackt" }, null, 2));
    await fsp.rename(tmp, to); return 1;
  }
  // Ordner-Mods: als Ganzes übernehmen, wenn etwas Brauchbares darin ist
  const v = await inspect(kind, path.dirname(src), path.basename(src)); if (v.bad) throw new Error("„" + name + "“: " + v.bad);
  const va = v.type === "riiv" ? null : variants(kind, t);
  if (va) { // mehrere Varianten in einem Archiv: jede wird ein eigener Eintrag, eingeschaltet ist nur die erste
    if (!take) { const tmp = path.join(dir, ".neu-" + process.pid + "-" + Date.now()), s2 = path.join(tmp, name.replace(/^\.+/, "") || "Mod"); try { await fsp.cp(src, s2, { recursive: true, dereference: true }); return await takeTree(g, slot, s2, name, true, notes); } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); } }
    const S = state(keyOf(g, slot)); let first = null;
    for (const x of va.names) { const to = free(path.join(dir, name + " – " + x)); await move(path.join(src, va.dir, x), path.join(to, x)); n++; if (first === null) first = x; else S.off.push(path.basename(to)); }
    if (notes) notes.push("„" + name + "“ hat " + va.names.length + " Varianten, eingeschaltet ist „" + first + "“.");
    if (!(await inspect(kind, path.dirname(src), path.basename(src))).bad) await put(src, name); // was für alle Varianten gilt
    return n;
  }
  await put(src, name); return n;
}
// Archive, in denen nur weitere Archive stecken (z. B. eins je Mod-Manager): die nehmen, die passen
async function takeInner(g, slot, src, name, notes) {
  try { return await takeTree(g, slot, src, name, true, notes); } catch (e) {
    let n = 0; for (const f of (await tree(src)).files.filter(x => ARCH.test(x))) { const nm = path.basename(f).replace(ARCH, ""), to = src + ".innen" + n + "-" + Date.now(), t2 = path.join(to, nm.replace(/^\.+/, "") || "Mod"); try { await unpack(path.join(src, f), t2); n += await takeTree(g, slot, t2, nm, true, notes); } catch (x) {} finally { await fsp.rm(to, { recursive: true, force: true }).catch(() => {}); } }
    if (!n) throw e; return n; }
}
async function add(key, list) {
  const { g, slot } = parse(key), kind = kindOf(g), dir = modDir(g, slot); await fsp.mkdir(dir, { recursive: true }); let n = 0; const err = [];
  for (const p of list) {
    const name = path.basename(p); try {
      if (within(p, dir) || same(p, dir)) throw new Error("„" + name + "“ liegt schon im Mods-Ordner.");
      if ((await fsp.stat(p)).isDirectory()) { if (within(dir, p)) throw new Error("Dieser Ordner enthält den Mods-Ordner selbst."); n += await takeTree(g, slot, p, name, false, err); }
      else if (ARCH.test(name)) { const tmp = path.join(dir, ".neu-" + process.pid + "-" + Date.now()), nm = name.replace(ARCH, ""), t2 = path.join(tmp, nm.replace(/^\.+/, "") || "Mod"); try { await unpack(p, t2); n += await takeInner(g, slot, t2, nm, err); } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); } }
      else if (okFile(g, kind, name)) { await fsp.copyFile(p, free(path.join(dir, name))); n++; }
      else if (/\.bnp$/i.test(name)) throw new Error("„" + name + "“ ist ein .bnp-Mod. Solche Mods fügst du in UKMM hinzu.");
      else throw new Error("„" + name + "“ passt nicht. Dieses Spiel nimmt: " + LOADER[kind].files + ".");
    } catch (e) { err.push(e.message); }
  }
  if (n) await remember(g, slot, await entries(g, slot));
  return { n, err };
}
// Reihenfolge merken, damit später hinzugefügte Mods oben landen
async function remember(g, slot, L) { const S = state(keyOf(g, slot)), o = L.map(x => x.name); if (o.join("|") !== S.order.join("|")) { S.order = o; await X.save(); } }
// Archive, die von Hand in den Mods-Ordner gelegt wurden, auspacken. Das Archiv bleibt im Unterordner „.Archive“ liegen.
async function unpackDropped(g, slot) {
  const dir = modDir(g, slot), S = state(keyOf(g, slot)); S.skip = S.skip || {};
  for (const n of (await fsp.readdir(dir)).filter(x => ARCH.test(x) && !x.startsWith("."))) {
    const p = path.join(dir, n), st = await fsp.stat(p); if (!st.isFile() || Date.now() - st.mtimeMs < 4000 && Date.now() - st.ctimeMs < 4000 || S.skip[n] === st.size) continue;
    const tmp = path.join(dir, ".neu-" + process.pid + "-" + Date.now()), nm = n.replace(ARCH, "");
    try { await unpack(p, path.join(tmp, nm)); await takeInner(g, slot, path.join(tmp, nm), nm); await move(p, free(path.join(dir, ".Archive", n))); }
    catch (e) { S.skip[n] = st.size; X.tell(g.t, e.message); } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
  }
}

// ---------- Einstellungen ----------
async function set(key, o) {
  const { g, slot } = parse(key), S = state(key), L = await entries(g, slot), names = L.map(x => x.name);
  if (Array.isArray(o.order)) S.order = o.order.filter(n => names.includes(n)).concat(names.filter(n => !o.order.includes(n))); else S.order = names;
  if (typeof o.name === "string" && names.includes(o.name)) {
    const x = L.find(e => e.name === o.name);
    if (typeof o.on === "boolean") {
      if (kindOf(g) === "dusk") { if (X.running(g)) throw new Error("Dusklight läuft noch. Schalte den Mod dort um oder schließ es zuerst."); const c = duskConf(g); c.j[duskVar(x.v.id)] = o.on; await fsp.mkdir(path.dirname(c.f), { recursive: true }); await fsp.writeFile(c.f + ".tmp", JSON.stringify(c.j, null, 4)); await fsp.rename(c.f + ".tmp", c.f); }
      else S.off = S.off.filter(n => n !== o.name && names.includes(n)).concat(o.on ? [] : [o.name]);
    }
    if (typeof o.opt === "string" && Number.isInteger(o.choice)) (S.opt[o.name] = S.opt[o.name] || {})[o.opt] = o.choice;
  }
  await X.save(); return true;
}
// → Pfad für den Papierkorb (gelöscht wird in main.js über Windows)
async function pathOf(key, name) { const { g, slot } = parse(key), L = await entries(g, slot); if (!L.some(x => x.name === name)) throw new Error("Diesen Mod gibt es nicht mehr."); return path.join(modDir(g, slot), name); }

// ---------- Ship of Harkinian / 2 Ship 2 Harkinian ----------
const shipMods = exe => path.join(path.dirname(exe), "mods");
function manifest(d) { try { const j = JSON.parse(fs.readFileSync(path.join(d, MANIFEST), "utf8")); return j && typeof j === "object" ? j : {}; } catch (e) { return {}; } }
const mine = (d, M, r) => { const m = M[r]; if (!m) return false; try { const s = fs.statSync(path.join(d, r)); if (s.size === m[0] && Math.abs(s.mtimeMs - m[1]) < 2) return true;
  // Mod im Mods-Ordner seitdem überschrieben: Es ist dieselbe Datei (harte Verknüpfung), nur mit neuem Inhalt
  const o = m[2] && fs.statSync(m[2]); return !!o && o.ino === s.ino && o.dev === s.dev; } catch (e) { return false; } };
// Mods, die schon im mods-Ordner des Programms lagen (von Hand hineingelegt), in den Mods-Ordner des Launchers verschieben
async function adopt(g) {
  const e = (C().emuPaths || {})[g.emu]; if (!e || !e.exe || X.running(g)) return 0; const d = shipMods(e.exe); if (!exists(d) || isLink(d)) return 0;
  const M = manifest(d), t = await tree(d); let n = 0;
  for (const r of t.files) { if (!SHIPX.test(r) || mine(d, M, r)) continue; await move(path.join(d, r), free(path.join(modDir(g, 0), path.basename(r)))); n++; }
  return n;
}
async function shipClear(exe) {
  const d = shipMods(exe), M = manifest(d); let left = {};
  for (const r of Object.keys(M)) { if (!mine(d, M, r)) continue; try { await fsp.unlink(path.join(d, r)); } catch (e) { if (e.code !== "ENOENT") left[r] = M[r]; } }
  if (Object.keys(left).length) await fsp.writeFile(path.join(d, MANIFEST), JSON.stringify(left)); else await fsp.rm(path.join(d, MANIFEST), { force: true });
  return Object.keys(left).length;
}
async function shipStage(g, exe, on) {
  if (await shipClear(exe)) throw new Error("Die Mods vom letzten Start sind noch gesperrt. Schließ zuerst das Spiel.");
  const d = shipMods(exe); await fsp.mkdir(d, { recursive: true });
  const M = {}, names = [], music = new Set(); // names: höchster Vorrang zuerst
  for (const x of on) for (const f of x.v.files) {
    const ext = path.extname(f), b = path.basename(f, ext).replace(/\|/g, " "); let nm = b, i = 2; while (names.some(n => n.toLowerCase() === nm.toLowerCase())) nm = b + " (" + i++ + ")";
    const to = path.join(d, nm + ext); if (exists(to)) throw new Error("Im mods-Ordner liegt schon eine andere Datei „" + nm + ext + "“ (" + d + ").");
    await place(f, to); const s = await fsp.stat(to); M[nm + ext] = [s.size, s.mtimeMs, f]; await fsp.writeFile(path.join(d, MANIFEST), JSON.stringify(M)); names.push(nm); if (/\.ootrs$/i.test(ext)) music.add(nm); // Musik-Dateien gehören nicht in die Mod-Liste
  }
  // Der Loader lädt die Liste von vorn nach hinten, spätere Mods überschreiben frühere. Darum umgekehrt eintragen.
  const f = SR.confFile(g.emu, exe), j = SR.readConf(f);
  SR.setP(j, "CVars.gSettings.EnabledMods", names.filter(n => !music.has(n)).reverse().join("|"));
  SR.setP(j, g.emu === "soh" ? "CVars.gSettings.AltAssets" : "CVars.gEnhancements.Mods.AlternateAssets", 1);
  SR.writeConf(f, j);
}

// ---------- 3DS ----------
const tidsOf = t => Object.keys(ROMID.CTR || {}).filter(k => ROMID.CTR[k][0] === t);
async function azClear(g, exe) { const u = SAVES.azaharUserDir(exe, X.env()); for (const id of tidsOf(g.t)) for (const s of ["mods", "textures"]) { const d = path.join(u, "load", s, id); if (exists(path.join(d, MARK))) await wipe(d); } }
async function azStage(g, exe, rom, on) {
  const tid = (ROMID.ctrTitleId(rom) || (C().saveIds || {})[g.t] || "").toUpperCase(); if (!tid) throw new Error("Aus dieser Spieldatei lässt sich die Title-ID nicht lesen. Mit Mods geht .3ds, .cci oder .cxi (entschlüsselt).");
  const u = SAVES.azaharUserDir(exe, X.env()), note = "Von Boat2Frendian für „Mit Mods spielen“ angelegt. Wird bei jedem anderen Start wieder entfernt.\r\n", warn = [];
  const open = async s => { const d = path.join(u, "load", s, tid); if (exists(d)) { if (!exists(path.join(d, MARK)) && (await fsp.readdir(d)).length) throw new Error("In Azahar liegt schon ein anderer Mod für " + g.t + " (" + d + "). Füge ihn hier über „Ordner hinzufügen“ hinzu und lösche ihn dort."); await wipe(d); } await fsp.mkdir(d, { recursive: true }); await fsp.writeFile(path.join(d, MARK), note); return d; };
  const nc = on.filter(x => x.v.type === "ncch"), tx = on.filter(x => x.v.type === "tex");
  if (nc.length) { const d = await open("mods"), who = {};
    for (const x of nc.slice().reverse()) { // unterster zuerst, weiter oben stehende überschreiben
      const roots = x.v.by[tid] || x.v.by[""]; if (!roots) throw new Error("„" + x.name + "“ ist für eine andere Version des Spiels gemacht (" + Object.keys(x.v.by).map(i => ({ J: "Japan", E: "USA", P: "Europa" })[(ROMID.CTR[i] || [])[1]] || i).join(", ") + "). Wähle die passende Spieldatei oder schalte den Mod aus.");
      for (const r of roots) { const t = await tree(r); for (const f of t.files) { if (!NCCH.test(f.split("/")[0]) && !/^[^/]+\.(bin|ips|bps)$/i.test(f)) continue; const to = f.replace(/^(romfs_ext|romfs|exefs)(?=\/)/i, m => m.toLowerCase());
        const k = to.toLowerCase().replace(/^exefs\//, ""); if (/^code\.(ips|bps)$/.test(k) && who.code && who.code !== x.name) warn.push("„" + x.name + "“ und „" + who.code + "“ ändern beide den Programmcode, es gilt nur der obere"); if (/^code\.(ips|bps)$/.test(k)) { who.code = x.name; for (const o of ["code.ips", "code.bps", "exefs/code.ips", "exefs/code.bps"]) await fsp.rm(path.join(d, o), { force: true }); }
        await place(path.join(r, f), path.join(d, to)); } } } }
  if (tx.length) { const d = await open("textures"), seen = new Set(); let i = 1; for (const x of tx) { const sub = String(i++).padStart(2, "0"); for (const f of x.v.files) { const b = path.basename(f).toLowerCase(); if (seen.has(b)) continue; seen.add(b); await place(path.join(x.v.root, f), b === "pack.json" ? path.join(d, "pack.json") : path.join(d, sub, f)); } } X.azaharIni(exe, "Utility", { custom_textures: "true" }); }
  return warn;
}

// ---------- Wii U ----------
const cemuBase = exe => path.join(SAVES.cemuPaths(exe, X.env()).user, "graphicPacks", CEMU_DIR);
// Einschalten geht ohne Cemus Einstellungen anzufassen: „default = true“ in der Kopie der rules.txt
function rulesOn(txt, prio) {
  const L = txt.replace(/^\uFEFF/, "").split(/\r?\n/), a = L.findIndex(l => /^\s*\[definition\]/i.test(l)); if (a < 0) return null;
  let b = L.findIndex((l, i) => i > a && /^\s*\[/.test(l)); if (b < 0) b = L.length;
  const body = L.slice(a + 1, b), ver = body.map(l => l.match(/^\s*version\s*=\s*(\d+)/i)).find(Boolean); if (!ver || +ver[1] < 3) return null;
  return L.slice(0, a + 1).concat(["default = true", "fsPriority = " + prio], body.filter(l => !/^\s*(default|fsPriority)\s*=/i.test(l)), L.slice(b)).join("\n");
}
async function cemuStage(g, exe, on) {
  const base = cemuBase(exe); await wipe(base); const ids = Object.keys(ROMID.WUP).filter(k => ROMID.WUP[k][0] === g.t), warn = []; let n = 0, all = on.reduce((s, x) => s + x.v.roots.length, 0);
  for (const x of on) for (const r of x.v.roots) {
    const prio = 100 + all - n; n++; const nm = SAVES.folderName(x.name).slice(0, 60), d = path.join(base, String(n).padStart(2, "0") + " " + nm), rf = path.join(r, "rules.txt"); let txt;
    if (exists(rf)) { txt = rulesOn(await fsp.readFile(rf, "utf8"), prio); if (!txt) { warn.push("„" + x.name + "“ ist ein veraltetes Graphic Pack, das Cemu nicht mehr lädt"); continue; } }
    else txt = "[Definition]\ntitleIds = " + ids.join(",") + "\nname = " + nm + "\npath = " + g.t + "/Mods/" + nm + "\ndescription = Mod aus Boat2Frendian\nversion = 4\ndefault = true\nfsPriority = " + prio + "\n";
    await fsp.mkdir(d, { recursive: true }); await fsp.writeFile(path.join(d, "rules.txt"), txt);
    for (const f of await fsp.readdir(r, { withFileTypes: true })) { if (/^rules\.txt$/i.test(f.name) || f.name.startsWith(".")) continue; const s = path.join(r, f.name), t = path.join(d, f.name); if ((await fsp.stat(s)).isDirectory()) await fsp.symlink(await fsp.realpath(s), t, "junction"); else await place(s, t); }
  }
  return warn;
}

// ---------- NES: HD-Pakete in Mesen ----------
const hdDir = exe => { const s = SAVES.mesenSettings(exe, X.env()); return s ? path.join(path.dirname(s), "HdPacks") : null; };
async function hdClear(exe) { const old = C().modHd; if (old) { if (isLink(old)) await wipe(old); delete C().modHd; await X.save(); } // auch wenn der Mods-Ordner inzwischen umgezogen ist
  const d = hdDir(exe); if (!d || !exists(d)) return; for (const n of await fsp.readdir(d)) { const p = path.join(d, n); if (isLink(p) && within(path.resolve(d, await fsp.readlink(p)), DIRS.get("mods"))) await wipe(p); } }

// ---------- Start ----------
// Vor jedem Start: alles wegräumen, was der Launcher für einen früheren Mod-Start abgelegt hat
async function clean(g, exe) {
  const kind = KIND[g.emu]; if (!kind || !exe) return;
  if (kind === "ship") { await adoptTell(g); const n = await shipClear(exe); if (n && !X.running(g)) throw new Error("Die Mods vom letzten Start ließen sich nicht entfernen. Schließ zuerst das Spiel."); }
  else if (kind === "azahar") await azClear(g, exe);
  else if (kind === "cemu") await wipe(cemuBase(exe));
  else if (g.emu === "mesen") await hdClear(exe);
}
async function adoptTell(g) { const n = await adopt(g); if (n) X.tell(g.t, (n === 1 ? "Ein Mod" : n + " Mods") + " aus dem Programmordner " + (n === 1 ? "liegt" : "liegen") + " jetzt in Resourcen\\Mods. Zum Spielen mit Mods auf der Spielseite „Mit Mods“ wählen."); }

// → { rom, run, args, warn }: rom für die Spielstände, run ist die Datei, die gestartet wird
async function prepare(g, slot, exe, rom, cands) {
  const kind = kindOf(g), key = keyOf(g, slot), S = state(key); if (!kind) throw new Error("Für dieses Spiel gibt es keine Mods.");
  const dir = modDir(g, slot); await fsp.mkdir(dir, { recursive: true }); await unpackDropped(g, slot).catch(e => console.error(e));
  const on = (await entries(g, slot)).filter(x => x.on), out = { rom, run: rom, args: [], warn: [] };
  if (kind === "dusk") { // Mods lassen sich auch in Dusklight selbst suchen und installieren, darum geht der Start auch ohne
    const u = duskUser(g); await fsp.mkdir(u, { recursive: true }); try { require("./achievements.js").dusk(duskConf(g)); } catch (e) { console.error("Achievements in Dusklight:", e); } return Object.assign(out, { full: ["--user-dir", u, "--mods", dir, "--dvd", rom] }); }
  if (!on.length) throw new Error("Es ist kein Mod eingeschaltet. Füge auf der Spielseite unter „Mods“ einen hinzu oder schalte einen ein.");
  if (kind === "ship") await shipStage(g, exe, on);
  else if (kind === "azahar") out.warn = await azStage(g, exe, rom, on);
  else if (kind === "cemu") out.warn = await cemuStage(g, exe, on);
  else {
    // Patches und fertige Spieldateien
    const full = on.filter(x => x.v.type === "game"), pat = on.filter(x => x.v.type === "patch");
    if (full.length > 1 || full.length && pat.length) throw new Error("„" + full[0].name + "“ ist eine fertig gepatchte Spieldatei und lässt sich nicht mit anderen ROM-Hacks kombinieren. Schalte nur einen davon ein.");
    if (full.length) out.rom = out.run = full[0].v.file;
    else if (pat.length) { const r = await patched(g, dir, pat.slice().reverse(), rom, cands); out.rom = out.run = r; }
    if (kind === "rom") { const hd = on.filter(x => x.v.type === "hd"); if (hd.length) await hdStage(exe, hd[0], out.rom); if (hd.length > 1) out.warn.push("Es geht nur ein HD-Paket gleichzeitig, benutzt wird „" + hd[0].name + "“"); }
    else await dolphinStage(g, dir, on, out, S);
  }
  return out;
}
async function patched(g, dir, pat, rom, cands) {
  const L = [rom].concat(cands || []).filter((p, i, a) => p && a.indexOf(p) === i && exists(p)); if (!L.length) throw new Error("Es fehlt noch deine Spieldatei.");
  const sig = JSON.stringify([rom].concat(pat.map(x => x.v.file)).map(f => { const s = fs.statSync(f); return [f, s.size, s.mtimeMs]; })), h = crypto.createHash("sha1").update(sig).digest("hex").slice(0, 10), base = path.join(dir, ".fertig"), d = path.join(base, h);
  // Patches mit Prüfsumme brauchen die unveränderte Spieldatei, darum kommen IPS-Patches (ohne Prüfsumme) immer danach
  const isIps = x => /\.ips$/i.test(x.name); pat = pat.filter(x => !isIps(x)).concat(pat.filter(isIps));
  const nm = SAVES.folderName(pat.slice().reverse().map(x => x.name.replace(PATCHX, "")).join(" + ")).slice(0, 80).trim();
  if (exists(d)) { const f = (await fsp.readdir(d)).find(n => !/\.tmp$/.test(n)); if (f) return path.join(d, f); }
  const ext = path.extname(rom).toLowerCase(), M = L.filter(p => path.extname(p).toLowerCase() === ext || kindOf(g) === "rom");
  // Spieldateien für Discs müssen unkomprimiert sein, sonst passt kein Patch
  if (kindOf(g) === "dolphin" && !M.some(p => /\.(iso|gcm)$/i.test(p))) throw new Error("Für diesen Patch brauchst du die Disc als .iso. In Dolphin geht das mit Rechtsklick auf das Spiel → „Datei konvertieren“ → Format ISO.");
  const src = kindOf(g) === "dolphin" ? M.filter(p => /\.(iso|gcm)$/i.test(p)) : M;
  await fsp.mkdir(d, { recursive: true }); const tmp = path.join(d, "neu.tmp"); let last = 0;
  try { X.tell(g.t, "Der Launcher erstellt eine Kopie deiner Spieldatei mit den Mods …");
    const used = await RP.chain(pat.map(x => x.v.file), src, tmp, p => { if (p >= last + 25) { last = p; X.log("Mods: " + g.t + " wird gepatcht, " + p + " %"); } });
    const out = path.join(d, (nm || "Mod") + path.extname(used).toLowerCase()); await fsp.rename(tmp, out);
    for (const n of await fsp.readdir(base)) if (n !== h) await fsp.rm(path.join(base, n), { recursive: true, force: true }).catch(() => {}); // alte Kopien (bei Discs mehrere GB)
    return out;
  } catch (e) { await fsp.rm(d, { recursive: true, force: true }).catch(() => {}); throw e.code === "ENOSPC" ? new Error("Auf dem Laufwerk ist nicht genug Platz für die Kopie mit Mods.") : e; }
}
async function hdStage(exe, x, rom) {
  const d = hdDir(exe); if (!d) throw new Error("Starte Mesen zuerst einmal normal, danach lassen sich HD-Pakete laden."); await fsp.mkdir(d, { recursive: true });
  const to = path.join(d, path.basename(rom).replace(/\.[^.]+$/, "")); if (exists(to) || isLink(to)) throw new Error("In Mesen liegt schon ein anderes HD-Paket für diese Spieldatei (" + to + ").");
  C().modHd = to; await X.save(); await fsp.symlink(x.v.root, to, "junction");
}
// Platz auf der Disc: Mit Dateiliste zählt die Datei mit dem längsten gleichen Pfad-Ende. Ohne Liste sucht Dolphin selbst (Pfad oder Name).
function discPlan(files, fst) {
  const by = new Map(); for (const d of fst || []) { const b = d.slice(d.lastIndexOf("/") + 1).toLowerCase(); by.set(b, (by.get(b) || []).concat(d)); }
  const out = []; for (const x of files.slice().sort((a, b) => !!b.tree - !!a.tree)) { if (x.dol) { out.push({ f: x.f, to: "main.dol" }); continue; } if (!fst) { out.push({ f: x.f, to: (x.tree ? "/" : "") + x.to }); continue; }
    const own = x.f.toLowerCase().split("/").reverse(), L = by.get(own[0]) || [], exact = x.tree && L.find(d => d.toLowerCase() === x.to.toLowerCase());
    if (exact) { out.push({ f: x.f, to: "/" + exact }); continue; }
    let best = 0, hit = []; for (const d of L) { const q = d.toLowerCase().split("/").reverse(); let i = 0; while (i < q.length && q[i] === own[i]) i++; if (i > best) { best = i; hit = [d]; } else if (i === best) hit.push(d); }
    if (hit.length === 1) out.push({ f: x.f, to: "/" + hit[0] }); }
  // Dieselbe Datei doppelt im Mod (oft einmal für die Disc und einmal für den Randomizer): Die erste zählt
  const seen = new Set(), name = k => k.slice(k.lastIndexOf("/") + 1);
  return out.filter(x => { const k = x.to.toLowerCase(); if (seen.has(k)) return false; seen.add(k); seen.add(name(k)); return true; });
}
const xesc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const discXml = L => '<wiidisc version="1">\n<options><section name="Boat2Frendian"><option name="Mod" default="1"><choice name="An"><patch id="mod"/></choice></option></section></options>\n<patch id="mod">\n' + L.map(x => '<file disc="' + xesc(x.to) + '" external="/' + xesc(x.f) + '" resize="true"/>\n').join("") + "</patch>\n</wiidisc>\n";
async function dolphinStage(g, dir, on, out, S) {
  const act = path.join(dir, ".aktiv"), tex = on.filter(x => x.v.type === "tex"), rv = on.filter(x => x.v.type === "riiv" || x.v.type === "disc"), id = ROMID.discId(out.rom); await fsp.mkdir(act, { recursive: true });
  if (tex.length) {
    if (!id) throw new Error("Aus dieser Spieldatei lässt sich die Spiel-ID nicht lesen. Textur-Pakete gehen mit .iso, .rvz, .wbfs und .ciso.");
    const load = path.join(act, "Load"), list = [], seen = new Set(), h = crypto.createHash("sha1").update(id);
    tex.forEach((x, i) => x.v.files.forEach(f => { const b = path.basename(f).toLowerCase(); if (seen.has(b)) return; seen.add(b); list.push([path.join(x.v.root, f), path.join(String(i + 1).padStart(2, "0"), f)]); }));
    for (const [s] of list) { const t = await fsp.stat(s); h.update(s + "|" + t.size + "|" + t.mtimeMs + "\n"); }
    const sig = h.digest("hex"), sf = path.join(act, "stand.txt"); let old = ""; try { old = await fsp.readFile(sf, "utf8"); } catch (e) {}
    if (old !== sig) { await fsp.rm(sf, { force: true }); await wipe(load); if (list.length > 2000) X.tell(g.t, "Die Texturen werden einmalig vorbereitet …"); for (const [s, t] of list) await place(s, path.join(load, "Textures", id, t)); await fsp.writeFile(sf, sig); }
    out.args.push("-C", "Dolphin.General.LoadPath=" + load.replace(/\\/g, "/") + "/", "-C", "Graphics.Settings.HiresTextures=True");
  }
  if (rv.length) {
    const patches = [], fst = rv.some(x => x.v.type === "disc") ? FST.list(out.rom) : null; let nr = 0;
    for (const x of rv.slice().reverse()) if (x.v.type === "disc") {
      const L = discPlan(x.v.files, fst); if (!L.length) { out.warn.push("„" + x.name + "“ enthält keine Datei, die es auf deiner Disc gibt (vielleicht ist er für eine andere Version), und wird übersprungen"); continue; }
      const f = path.join(act, "disc-" + ++nr + ".xml"); await fsp.writeFile(f, discXml(L)); patches.push({ xml: f, root: x.v.root, options: [{ "section-name": "Boat2Frendian", choice: 1, "option-name": "Mod" }] });
    } else for (const m of x.v.xml) {
      if (id && (m.o.game && !id.startsWith(m.o.game) || m.o.regions.length && !m.o.regions.includes(id[3]))) { out.warn.push("„" + x.name + "“ ist für eine andere Version des Spiels gemacht und wird übersprungen"); continue; }
      patches.push({ xml: m.file, root: m.root, options: m.o.options.map(o => { const v = (S.opt[x.name] || {})[optKey(m.rel, o)]; return Object.assign({ "section-name": o.section, choice: Number.isInteger(v) && v >= 0 && v <= o.choices.length ? v : o.def }, o.id ? { "option-id": o.id } : { "option-name": o.name }); }) }); }
    if (!patches.length && on.length === rv.length) throw new Error(out.warn.join(". ") + ".");
    const fw = p => p.replace(/\\/g, "/"), j = path.join(act, "start.json");
    await fsp.writeFile(j, JSON.stringify({ type: "dolphin-game-mod-descriptor", version: 1, "base-file": fw(out.rom), "display-name": g.t + " (Mods)", riivolution: { patches: patches.map(p => Object.assign(p, { xml: fw(p.xml), root: fw(p.root) })) } }, null, 2)); out.run = j;
  }
}
function init(o) { X = o; }
// Immer nur ein Vorgang: Sonst könnte die Spielseite Mods einlesen, während der Start sie gerade ablegt
let queue = Promise.resolve(); const locked = fn => (...a) => { const r = queue.then(() => fn(...a)); queue = r.catch(() => {}); return r; };
module.exports = { init, info: locked(info), add: locked(add), set: locked(set), pathOf: locked(pathOf), clean: locked(clean), prepare: locked(prepare), kindOf, modDir, LOADER, parse, emu: g => kindOf(g) === "dusk" ? "dusklight" : g.emu, _: { riivOptions, rulesOn, inspect, variants, discPlan } };
