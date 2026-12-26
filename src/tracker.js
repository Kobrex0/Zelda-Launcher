// Item-Tracker für die normalen Spiele: PopTracker startet mit dem Spiel und zeigt, welche Items man jetzt holen kann.
// Der Launcher baut dafür je Spiel ein eigenes PopTracker-Paket (Liste: tracker-defs.js, Ablauf: tracker-pack.lua, Bilder: tracker-ui.js)
// und schickt über „UAT“ (kleine WebSocket-Verbindung auf diesem PC, PopTracker verbindet sich von selbst) mit, was trackerread.js im Spiel liest.
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), crypto = require("crypto"), fsp = fs.promises, { ipcMain } = require("electron");
const T = require("./tracker-defs.js"), QUESTS = require("./quests.js"), READ = require("./trackerread.js"), LIVE = require("./trackerlive.js"), LAGE = require("./trackerlage.js"), RACEW = require("./racewatch.js"), SAVES = require("./saves.js"), ROMID = require("./romid.js"), { POP, download } = require("./ap.js"), KARTEN = require("./karten.js"), BILDER = require("./tracker-bilder.js");

let H; // Helfer aus main.js: cfg(), save(), win(), hint(title, msg), log(text), memwatch(), mesenFile(exe), keepRestore(o, fn), dataDir
const wait = ms => new Promise(r => setTimeout(r, ms));
const isOn = t => !!(H.cfg().tracker || {})[t];

// ---------- PopTracker-Paket bauen ----------
const FORMAT = 5; // hochzählen, wenn sich Bilder oder Aufteilung ändern
const SLOTS = 20, COLS = 2, CARD = [330, 62], ICON = 40, PER_ROW = 7, KLEIN = 31;
const lua = s => '"' + String(s).replace(/[\\"]/g, "\\$&").replace(/[\r\n]+/g, " ") + '"';
const luaList = (a, f) => "{" + a.map(f).join(",") + "}";
const regelLua = text => luaList(T.expr(text), alt => luaList(alt, x => "{" + lua(x.id) + "," + x.n + "}"));
function daten(name, G, K) {
  const karte = ["KARTE = " + !!K, "FILTER = " + luaList(K && K.filter || [], f => "{ bild = " + lua(f.bild) + ", name = " + lua(f.name) + " }"), "REGELN = {"].concat(K ? K.regeln.map(r => "  " + regelLua(r) + ",") : [], "}", "REITER = " + (K && LAGEN[name] ? "{" + LAGEN[name].karten.map(k => "[" + k.nr + "] = " + luaList(k.reiter, lua)).join(", ") + "}" : "nil"), "ORTE, NUMMER = {}, {}",
    K ? Object.entries(K.orte).map(([p, o], i) => "ORTE[" + lua(p) + "] = { r = " + o.r + (o.id ? ", id = " + lua(o.id) + ", n = " + o.n + (o.m ? ", m = true" : "") + (o.w > 1 ? ", w = " + o.w : "") + (o.f ? ", f = " + o.f : "") : "") + " } NUMMER[" + i + "] = " + lua(p)) : []);
  return ["-- Vom Launcher erzeugt (src/tracker.js)", "GAME = " + lua(name), "SLOTS = " + SLOTS, "ITEMS = {"]
    .concat(G.items.map(i => "  { id = " + lua(i.id) + ", names = " + luaList(i.names, lua) + ", max = " + i.max + ", cards = " + T.cards(G, i) + ", count = " + i.count + ", big = " + (i.count && i.max > 9) +
      ", where = " + luaList(i.where, lua) + ", need = " + luaList(i.need, alts => luaList(alts, alt => luaList(alt, x => "{" + lua(x.id) + "," + x.n + "}"))) + " },"), "}", karte, "").join("\n");
}
// Knöpfe über der Karte: je Art kleiner Sammelsachen einer. Alles, was es mindestens viermal gibt und auf der Karte liegt; ähnliche zusammen
const NICHT = /^(w\d|den|bombs|bombbag|bombup|quiver|bulletbag|bagup|bchubag|wallet|pouchup|songhero|triforce|sage|skychars|mirror|songs|duets|tears|maidens|crystal|medal|trade|hc|mc)$/;
const ZUSAMMEN = [[/^(townfairy|fairy\d)$/, "Verirrte Feen", "fairy1"], [/^(swamp|ocean)skull$/, "Skulltulas in den Spinnenhäusern", "swampskull"], [/^gem[pwc]$/, "Geistersteine", "gemp"], [/^(tcharts|trichart|charts)$/, "Schätze auf dem Meeresgrund", "tcharts"], [/^(shrines|dlcshrines)$/, "Schreine", "shrines"]];
const GRUPPEN = new WeakMap();
function filter(G, K) { // trägt bei den Fundorten ein, zu welchem Knopf sie gehören (o.f), und liefert die Knöpfe
  if (GRUPPEN.has(K)) return GRUPPEN.get(K); const zahl = {}, F = []; GRUPPEN.set(K, F); K.filter = F;
  Object.values(K.orte).forEach(o => { if (o.id) zahl[o.id] = (zahl[o.id] || 0) + (o.m ? 4 : 1); });
  const nr = {}; G.items.forEach(i => {
    const z = ZUSAMMEN.find(([m]) => m.test(i.id)); if (!zahl[i.id] || !z && (!i.count || i.max < 4 || zahl[i.id] < 3 || NICHT.test(i.id))) return;
    const key = z ? z[2] : i.id; let k = F.findIndex(f => f.key === key); if (k < 0) k = F.push({ key, bild: i.id, name: z ? z[1] : i.names[0] }) - 1; nr[i.id] = k + 1; if (i.id === key) F[k].bild = i.id;
  });
  Object.values(K.orte).forEach(o => { if (nr[o.id]) o.f = nr[o.id]; });
  // Pins, an denen nur Sammelsachen liegen, werden Rauten; in der Liste eines Pins steht das Bild des Items
  K.locations.forEach(l => l.children.forEach(c => {
    const weg = s => s.ref || l.name + "/" + c.name + "/" + s.name;
    c.sections.forEach(s => { if (s.ref) return; const o = K.orte[weg(s)]; if (!o) return; s.visibility_rules = ["$b2fz|" + (o.f || 0)]; if (o.f) { s.chest_unopened_img = "images/" + o.id + "_j.png"; s.chest_opened_img = "images/" + o.id + "_x.png"; } });
    if (c.sections.length && c.sections.every(s => (K.orte[weg(s)] || {}).f)) c.map_locations.forEach(m => { m.shape = "diamond"; });
  }));
  return F;
}
function layout(G, K) {
  const grid = (codes, size, per, margin) => { const rows = []; for (let i = 0; i < codes.length; i += per) rows.push(codes.slice(i, i + per)); return { type: "itemgrid", item_size: size, item_margin: margin, h_alignment: "left", rows }; };
  const slots = Array.from({ length: SLOTS }, (_, i) => "s" + (i + 1));
  const now = { type: "array", orientation: "vertical", margin: "4,4", content: [
    { type: "array", orientation: "horizontal", content: [grid(["st"], "330,34", 1, "2,2"), grid(["undo", "more"], "163,34", 2, "2,2")] }, grid(slots, CARD.join(","), COLS, "2,2")] };
  // „Alle Items“: Gruppen auf zwei etwa gleich hohe Spalten verteilen, Reihenfolge bleibt
  const groups = []; G.items.forEach(i => { let g = groups.find(x => x.n === i.group); if (!g) groups.push(g = { n: i.group, c: [] }); g.c.push("a_" + i.id); });
  const high = g => 30 + Math.ceil(g.c.length / PER_ROW) * (ICON + 4), sum = groups.reduce((n, g) => n + high(g), 0), cols = [[], []]; let h = 0;
  groups.forEach(g => { cols[h + high(g) / 2 < sum / 2 ? 0 : 1].push(g); h += high(g); });
  const col = L => ({ type: "array", orientation: "vertical", content: L.map(g => ({ type: "group", header: g.n, header_background: "#26443c", content: grid(g.c, ICON + "," + ICON, PER_ROW, "3,2") })) });
  const all = { type: "array", orientation: "horizontal", margin: "4,4", content: cols.filter(c => c.length).map(col) };
  const tabs = [{ title: "Jetzt holbar", content: now }, { title: "Alle Items", content: all }];
  if (K) { // links die Items klein, rechts die Karten; bei mehreren Karten eigene Reiter
    const bild = m => ({ type: "map", maps: [m] }), reiter = L => L.length === 1 && !L[0].kinder ? bild(L[0].m) : { type: "tabbed", tabs: L.map(x => ({ title: x.t, content: x.kinder ? reiter(x.kinder) : bild(x.m) })) };
    const seite = { type: "array", orientation: "vertical", dock: "left", margin: "2,2", content: [grid(["orte"], "163,34", 1, "2,1"), grid(["undo"], "163,34", 1, "2,1"), grid(G.items.map(i => "a_" + i.id), KLEIN + "," + KLEIN, 5, "1,1")] };
    tabs.splice(1, 0, { title: "Karte", content: { type: "dock", dropshadow: false, content: K.filter && K.filter.length ? [seite, { ...grid(K.filter.map((f, i) => "f_" + (i + 1)), "34,34", 14, "3,2"), dock: "top", margin: "4,2" }, reiter(K.reiter)] : [seite, reiter(K.reiter)] } });
  }
  return { tracker_default: { type: "tabbed", tabs } };
}
const LUA = () => fs.readFileSync(path.join(__dirname, "tracker-pack.lua"), "utf8");
const packDir = name => path.join(POP.dir(), "packs", T.slug(name));
// Karten sind ein Zusatz: Fehlen sie oder passt etwas nicht, gibt es den Tracker ohne diesen Reiter
function karte(name) { try { return KARTEN.fuer(name); } catch (e) { if (H) H.log("Item-Tracker: Karte nicht lesbar: " + e.message); return null; } }
function files(name, K) {
  const G = T.all[name]; if (K) filter(G, K); const mehr = K ? { "maps/maps.json": JSON.stringify(K.maps), "locations/locations.json": JSON.stringify(K.locations) } : {};
  return { ...mehr, "scripts/init.lua": LUA(), "scripts/daten.lua": daten(name, G, K), "layouts/tracker.json": JSON.stringify(layout(G, K), null, 1), "settings.json": JSON.stringify({ smooth_scaling: true, allow_deferred_logic_update: true }),
    "manifest.json": JSON.stringify({ name: name + " (Boat2Frendian)", game_name: name, package_uid: T.slug(name), package_version: "1", platform: "pc", author: "Boat2Frendian", min_poptracker_version: "0.26.2",
      variants: { normal: { display_name: "Normales Spiel", flags: ["uat"] }, mods: { display_name: "Mit Mods", flags: ["uat"] } } }, null, 1) };
}
const draws = new Map(); let drawId = 0;
function askImages(name, bild, symbole) { // zeichnen kann nur die Oberfläche
  const w = H.win(); if (!w || w.isDestroyed()) throw new Error("Das Launcher-Fenster ist zu.");
  return new Promise((res, rej) => { const id = ++drawId, t = setTimeout(() => { draws.delete(id); rej(new Error("Die Bilder für den Tracker konnten nicht gezeichnet werden.")); }, 30000);
    draws.set(id, r => { clearTimeout(t); draws.delete(id); r && r.files ? res(r.files) : rej(new Error(r && r.err || "Die Bilder für den Tracker konnten nicht gezeichnet werden.")); }); w.webContents.send("tracker-draw", { id, name, card: CARD, icon: ICON, bild, symbole }); });
}
const LAGEN = {}; // je Spiel: Karten und Bezugspunkte für die Position der Figur
const STELLEN = {}; // je Spiel: woran der Launcher erledigte Fundorte erkennt, [[Nummer im Paket, Stellen], …]
async function build(name) {
  const K = karte(name); STELLEN[name] = K ? Object.values(K.orte).map((o, i) => [i, o.s]).filter(x => x[1]) : [];
  LAGEN[name] = null; try { LAGEN[name] = LAGE.fuer(name, K); } catch (e) { H.log("Item-Tracker: keine Position auf der Karte: " + e.message); } if (LAGEN[name]) K.locations.push(...LAGEN[name].locations);
  const SY = await BILDER.fuer(name), F = files(name, K), dir = packDir(name), stamp = path.join(dir, "stand.txt");
  const hash = crypto.createHash("sha256").update(FORMAT + JSON.stringify(F) + JSON.stringify(K && K.zeichnen || "") + JSON.stringify([SY.liste, Object.entries(SY.bilder).map(([n, b]) => [n, b.length]).sort()]) + fs.readFileSync(path.join(__dirname, "tracker-icons.js")) + fs.readFileSync(path.join(__dirname, "tracker-ui.js"))).digest("hex");
  try { if (fs.readFileSync(stamp, "utf8") === hash) return dir; } catch (e) {}
  let bild = null; if (K && K.zeichnen) { bild = { ...K.zeichnen }; if (bild.kacheln) bild.kacheln = await Promise.all(bild.kacheln.map(f => fsp.readFile(f))); }
  const img = await askImages(name, bild, SY), tmp = dir + ".neu"; await fsp.rm(tmp, { recursive: true, force: true });
  for (const d of ["scripts", "layouts", "images", "maps", "locations"]) await fsp.mkdir(path.join(tmp, d), { recursive: true });
  for (const [f, t] of Object.entries(F)) await fsp.writeFile(path.join(tmp, f), t);
  for (const [n, b] of Object.entries(img)) if (/^\w+$/.test(n)) await fsp.writeFile(path.join(tmp, "images", n + ".png"), Buffer.from(b));
  if (K && K.dateien) for (const [von, nach] of K.dateien) { const z = path.join(tmp, nach); await fsp.mkdir(path.dirname(z), { recursive: true }); await fsp.link(von, z).catch(() => fsp.copyFile(von, z)); }
  await fsp.writeFile(path.join(tmp, "stand.txt"), hash);
  await fsp.rm(dir, { recursive: true, force: true }); await fsp.rename(tmp, dir); return dir;
}

// ---------- UAT-Server: PopTracker holt sich hier den Stand ab ----------
const VARS = { game: "", items: "", live: "aus", orte: "", pos: "" }; let srv = null; const socks = new Set();
const PORTS = process.env.ZL_UAT_PORT ? [Number(process.env.ZL_UAT_PORT)] : [65399, 44444]; // von PopTracker vorgegeben
function frame(text) {
  const b = Buffer.from(text), n = b.length, h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : null;
  if (!h) throw new Error("zu lang"); return Buffer.concat([h, b]);
}
const varPkt = keys => frame(JSON.stringify(keys.map(k => ({ cmd: "Var", name: k, value: VARS[k] }))));
function setVars(o) { const ch = Object.keys(o).filter(k => VARS[k] !== o[k]); if (!ch.length) return; Object.assign(VARS, o); const p = varPkt(ch); socks.forEach(s => { if (s.synced) s.write(p); }); }
function upgrade(req, s) {
  const k = req.headers["sec-websocket-key"]; s.on("error", () => {});
  if (!k || /^https?:/i.test(req.headers.origin || "")) return s.destroy(); // Webseiten haben hier nichts zu suchen
  s.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + crypto.createHash("sha1").update(k + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64") + "\r\n\r\n");
  s.setNoDelay(true); s.write(frame(JSON.stringify([{ cmd: "Info", protocol: 0, name: "Boat2Frendian", version: "1", features: [], slots: [] }])));
  let buf = Buffer.alloc(0); socks.add(s); s.on("close", () => socks.delete(s));
  s.on("data", d => {
    buf = Buffer.concat([buf, d]); if (buf.length > 1e6) return s.destroy();
    for (;;) {
      if (buf.length < 2) return; const op = buf[0] & 15, masked = buf[1] & 128; let n = buf[1] & 127, o = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) return s.destroy();
      const m = o; if (masked) o += 4; if (buf.length < o + n) return;
      const p = Buffer.from(buf.subarray(o, o + n)); if (masked) for (let i = 0; i < n; i++) p[i] ^= buf[m + (i & 3)]; buf = buf.subarray(o + n);
      if (op === 8) { s.end(Buffer.from([0x88, 0])); return; }
      if (op === 9) { s.write(Buffer.concat([Buffer.from([0x8A, p.length]), p])); continue; }
      if (op === 1) { let j = null; try { j = JSON.parse(p.toString()); } catch (e) {} if (Array.isArray(j) && j.some(x => x && x.cmd === "Sync")) { s.synced = true; s.write(varPkt(Object.keys(VARS))); } }
    }
  });
}
async function serve() {
  if (srv) return true;
  const listen = (port, host) => { const s = http.createServer((q, r) => { r.statusCode = 404; r.end(); }); s.on("upgrade", upgrade);
    return new Promise(res => { s.once("error", () => res(null)); s.listen(port, host, () => { s.on("error", () => {}); res(s); }); }); };
  for (const port of PORTS) {
    srv = await listen(port, "127.0.0.1");
    if (srv) { await listen(port, "::1"); return true; } // Windows probiert „localhost“ zuerst über IPv6 und wartet sonst gut 2 Sekunden
  }
  H.log("Item-Tracker: kein freier Anschluss für PopTracker (" + PORTS.join(", ") + ")"); return false;
}

// ---------- Starten ----------
let CUR = null; // { pack, variant, ch } der offene Tracker
let READER = null; // { stop } liest gerade ein Spiel mit
const uid = () => CUR && POP.alive(CUR.ch) ? CUR.pack + ":" + CUR.variant : "";
async function open(name, variant) {
  if (!POP.ok()) throw new Error("PopTracker ist noch nicht installiert. Schalte den Item-Tracker auf der Spielseite einmal aus und wieder an.");
  if (uid() === T.slug(name) + ":" + variant) return false;
  stopReading(); // ein noch laufendes anderes Spiel darf nicht in diesen Tracker schreiben
  const t0 = Date.now(); await build(name); const t1 = Date.now(); await serve(); setVars({ game: name, items: "", live: "aus", orte: "", pos: "" });
  socks.forEach(s => s.destroy()); socks.clear(); // vom Tracker davor
  const ch = await POP.start(["--load-pack", T.slug(name), "--pack-variant", variant]); CUR = { pack: T.slug(name), variant, ch };
  H.log("Item-Tracker: PopTracker gestartet (" + name + ", " + variant + "), Paket " + (t1 - t0) + " ms, Start " + (Date.now() - t1) + " ms"); return true;
}
const items = r => Object.entries(r.eq).map(([k, n]) => k + "=" + Math.max(0, n)).concat(Object.entries(r.min).filter(([, n]) => n > 0).map(([k, n]) => k + "+" + n)).join(" ");

// Wie wird mitgelesen? { how, … } oder null = von Hand
function reading(title, name, emu) {
  if (title === "Ocarina of Time" && (emu === "soh" || emu === "sohmasks")) return { how: "soh" };
  if (title === "Majora’s Mask" && emu === "2s2h") return { how: "2s2h" };
  if (title === "The Minish Cap" && emu === "mgba") return { how: "tmc" };
  if (emu === "mesen" && READ.DBG[name]) return { how: "mesen" };
  if (emu === "dolphin" && (READ.DOL[title] || LIVE.DOL[title])) return { how: "dolphin" };
  if (emu === "melonds" && LIVE.NDS[title]) return { how: "melonds" };
  if (emu === "azahar" && LIVE.N3DS[title]) return { how: "azahar" };
  return null;
}
// Vor dem Spielstart. Liefert { args, started(ch), failed() } oder null. Darf den Spielstart nie verhindern.
// Symbole und Karten laden, falls sie noch fehlen. Der Tracker geht auch ohne, deshalb hier nur ein Hinweis statt eines Fehlers. Liefert den Hinweis oder ""
const LADEN_MAX = 20000; // ms
const fehlt = name => KARTEN.braucht(name) || BILDER.braucht(name);
async function karten(name, key) {
  let hinweis = "";
  if (BILDER.braucht(name)) try { await BILDER.holen(name, key); H.log("Item-Tracker: Symbole geladen (" + name + ")"); }
  catch (e) { H.log("Item-Tracker: Symbole nicht geladen (" + name + "): " + e.message); hinweis = "Die Original-Symbole konnten nicht alle geladen werden (" + e.message + "). Beim nächsten Mal wird es wieder versucht."; }
  if (!KARTEN.braucht(name)) return hinweis;
  try { await KARTEN.holen(name, key); H.log("Item-Tracker: Karten geladen (" + name + ")"); return hinweis; }
  catch (e) { H.log("Item-Tracker: Karten nicht geladen (" + name + "): " + e.message); return "Die Karten konnten nicht geladen werden (" + e.message + "). Der Tracker startet ohne den Reiter „Karte“, beim nächsten Mal wird es wieder versucht."; }
}
async function before(o) { // o: { g, slot, variant, exe, rom, run (Kopie mit Mods), custom, saves }
  const title = o.g.t, name = T.name(title, o.slot), mit = isOn(title), quest = QUESTS.an(title) && !!QUESTS.DATEI[name]; if (!mit && !quest || !T.all[name]) return null; // quest: der Quest-Helfer will auch ohne Tracker mitlesen
  stopReading();
  if (mit && fehlt(name)) { // z. B. nach einem Update: kurz auf Symbole und Karte warten, sonst zeigt der erste Start noch die gezeichneten. Dauert es länger, lädt es im Hintergrund weiter
    const key = "tracker#" + title, laden = karten(name, key).then(m => { const w = H.win(); if (w && !w.isDestroyed()) w.webContents.send("ap-progress", { key, msg: m, pct: null }); }); // zum Schluss die Fortschrittszeile leeren
    await Promise.race([laden, wait(LADEN_MAX)]);
  }
  let fresh = false; if (mit) try { fresh = await open(name, o.variant); } catch (e) { H.hint(title, "Item-Tracker: " + e.message); return null; }
  const zeig = v => { if (mit) setVars(v); };
  const R = o.custom ? null : reading(title, name, o.g.emu), run = { args: [] }, end = []; let watch = null;
  const lage = mit && LAGEN[name] && LAGE.lauf(LAGEN[name], path.join(H.dataDir, "tracker", "lage-" + T.slug(name) + ".json")), wo = (orte, ort) => { try { return lage ? lage(orte, ort) : ""; } catch (e) { return ""; } };
  const on = r => { if (quest) try { QUESTS.gelesen(name, r); } catch (e) { H.log("Quest-Helfer: " + e.message); } const orte = (r.orte || "").split(" ").filter(x => !/^-?q/.test(x)).join(" "); zeig({ live: "an", items: items(r), orte, pos: wo(orte, r.ort) }); };
  let QL = []; if (quest) try { QL = QUESTS.stellen(name); } catch (e) { H.log("Quest-Helfer: " + e.message); }
  const dir = path.dirname(o.exe), L = QL.length ? (STELLEN[name] || []).concat(QL) : STELLEN[name], ml = H.mitlesen();
  try {
    if (R && R.how === "mesen") {
      const d = path.join(H.dataDir, "tracker"), sf = H.mesenFile(o.exe); fs.mkdirSync(d, { recursive: true });
      try { for (const n of fs.readdirSync(d)) if (/^(stand|Boat2Frendian-Item-Tracker)-\d+\.(txt|lua)$/.test(n) && Date.now() - fs.statSync(path.join(d, n)).mtimeMs > 864e5) fs.rmSync(path.join(d, n), { force: true }); } catch (e) {}
      const id = Date.now(), out = path.join(d, "stand-" + id + ".txt"), script = path.join(d, "Boat2Frendian-Item-Tracker-" + id + ".lua"), m = RACEW.mesenPrep(sf, "");
      if (!m.ok) H.hint(title, "Mesen wurde noch nie geöffnet. Items hakst du diesmal selbst ab, ab dem nächsten Start liest der Tracker mit.");
      else { fs.writeFileSync(script, READ.luaFor(name, out)); const undo = H.keepRestore({ how: "mesen", file: sf, old: m.old }, null); end.push(() => setTimeout(undo, 1000)); run.args.push(script); watch = () => READ.watchDump(out, name, on, L); }
    } else if (R && (R.how === "soh" || R.how === "2s2h")) { const d = path.join(dir, R.how === "soh" ? "Save" : "saves"); watch = ch => (ml ? LIVE.watchShip(ml, ch.pid, R.how, d, on, H.log, L) : READ.watchShip(d, R.how, on, L)); }
    else if (R && R.how === "tmc") { const f = path.join(o.saves, path.basename(o.run).replace(/\.[^.]+$/, "") + ".sav"); watch = ch => (ml ? LIVE.watchTmc(ml, ch.pid, f, on, H.log, L) : READ.watchTmc(f, on, L)); }
    else if (R && R.how === "melonds") { if (ml) watch = ch => LIVE.watchMelon(ml, ch.pid, title, on, H.log, L); }
    else if (R && R.how === "azahar") { end.push(H.azaharRpc(o.exe)); watch = () => LIVE.watchAzahar(title, on, H.log, L); }
    else if (R && R.how === "dolphin") {
      const id = ROMID.discId(o.rom), mw = H.memwatch(), live = ml && id && LIVE.DOL[title] && LIVE.DOL[title].id === id.slice(0, 4);
      if (live) watch = ch => LIVE.watchDolphin(ml, ch.pid, title, id, on, H.log, L);
      else if (id && READ.DOL[title] && READ.DOL[title](id) && mw) watch = ch => { let stop = null; const t = setTimeout(() => { stop = READ.watchDolphin(mw, ch.pid, title, id, on, H.log, L); }, 3000), stop2 = ml && lage && LIVE.watchOrt(ml, ch.pid, title, id, ort => zeig({ pos: wo(undefined, ort) }), H.log); return () => { clearTimeout(t); if (stop) stop(); if (stop2) stop2(); }; };
      else H.log("Item-Tracker: diese Fassung kann nicht mitgelesen werden (" + (id || "keine Kennung") + ")");
    }
  } catch (e) { H.log("Item-Tracker: Mitlesen nicht möglich: " + e.message); watch = null; }
  zeig({ live: watch ? "warten" : "aus", items: "", orte: "", pos: "" });
  if (fresh) { // erst PopTracker, dann das Spiel: So liegt am Ende das Spiel vorn und bekommt den Controller
    const t0 = Date.now(); while (!socks.size && Date.now() - t0 < 5000 && POP.alive(CUR && CUR.ch)) await wait(100);
    H.log("Item-Tracker: " + (socks.size ? "PopTracker verbunden nach " : "PopTracker nicht verbunden, gewartet ") + (Date.now() - t0) + " ms");
    const w = H.win(); if (w && !w.isDestroyed()) w.focus();
  }
  const mine = CUR; let done = false;
  const finish = () => { if (done) return; done = true; if (quest) QUESTS.ende(name); end.forEach(f => f()); if (READER && READER.run === run) stopReading(); if (fresh && CUR === mine) POP.close(mine.ch).catch(() => {}); };
  run.failed = finish;
  run.started = ch => { READER = { run, stop: watch ? watch(ch) : null }; ch.once("exit", () => setTimeout(finish, 1200)); ch.once("error", finish); }; // kurz warten: der letzte Spielstand soll noch ankommen
  return run;
}
function stopReading() { const r = READER; READER = null; if (r) { try { if (r.stop) r.stop(); } catch (e) {} setVars({ live: "aus", pos: "" }); } }

// ---------- Oberfläche ----------
const HOW = { soh: "live", "2s2h": "live", tmc: "live", mesen: "live", dolphin: "live", melonds: "live", azahar: "live" };
const alle = title => [...new Set([0, 1, 2, 3].filter(i => T.get(title, i)).map(i => T.name(title, i)))]; // z. B. beide Oracle-Spiele
function init(h) {
  H = h; KARTEN.init({ dir: () => path.join(POP.dir(), "b2f-karten"), download }); BILDER.init({ dir: () => path.join(POP.dir(), "b2f-symbole"), download, quelle: KARTEN.quelle });
  const on = (n, f) => ipcMain.handle(n, (_, ...a) => f(...a));
  QUESTS.init({ cfg: H.cfg, save: H.save, win: H.win, file: path.join(H.dataDir, "quests.json"), how: (title, name, emu) => { const R = !(H.cfg().custom || {})[title] && reading(title, name, emu); return R ? R.how : null; },
    // Die PC-Ports speichern lesbar: So stimmt der Quest-Helfer schon beim Öffnen, nicht erst nach dem nächsten Spielstart
    jetzt: (title, name, emu, ab) => { const R = !(H.cfg().custom || {})[title] && reading(title, name, emu); return R && (emu === "soh" || emu === "2s2h") ? READ.liesShip(SAVES.gameDir({ t: title }), R.how, QUESTS.stellen(name), ab) : null; } });
  on("tracker-info", (title, emu) => {
    const G = T.get(String(title), 0); if (!G) return null; const R = reading(title, T.name(title, 0), emu);
    return { on: isOn(title), pop: POP.ok(), karte: KARTEN.hat(T.name(title, 0)), fehlt: G ? alle(title).some(fehlt) : false, quelle: KARTEN.quelle(T.name(title, 0)), version: POP.version(), how: (H.cfg().custom || {})[title] ? null : R && HOW[R.how] };
  });
  on("tracker-set", async (title, v) => { title = String(title); if (!T.get(title, 0)) return; const c = H.cfg(); c.tracker = c.tracker || {}; if (v) c.tracker[title] = true; else delete c.tracker[title]; await H.save(); });
  on("tracker-install", async title => { // PopTracker und die Karten; liefert einen Hinweis, wenn die Karten nicht zu laden waren
    title = String(title); if (!T.get(title, 0)) return ""; const key = "tracker#" + title; if (!POP.ok()) await POP.install(key);
    for (const n of alle(title)) { const m = await karten(n, key); if (m) return m; } return "";
  });
  on("tracker-open", async (title, slot) => { const n = T.name(String(title), slot | 0); if (!T.all[n]) throw new Error("Für dieses Spiel gibt es keinen Item-Tracker."); if (!await open(n, "normal")) throw new Error("Der Item-Tracker ist schon offen."); return true; });
  on("tracker-drawn", (id, r) => { const f = draws.get(id); if (f) f(r); });
}
module.exports = { init, before, _test: { files, layout, build, VARS, setVars, serve, reading } };
