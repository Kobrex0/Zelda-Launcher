// Achievements von RetroAchievements (Fan-Projekt, eigenes kostenloses Konto nötig).
// GameCube und Wii: Dolphin kann sie selbst, der Spielstand bleibt der normale.
// NES, SNES, Game Boy, GBA, DS und N64: Mesen, mGBA, melonDS und die PC-Ports können sie nicht. Diese Spiele laufen mit Achievements in RetroArch,
// mit eigenem Spielstand (Saves\<Spiel>\Achievements, siehe saves.js).
// Twilight Princess mit Mods (Dusklight) hat eigene eingebaute Achievements ohne Konto, hier wird nur die Einblendung geschaltet.
// Einstellungen: cfg.ach = { on, user, token (verschlüsselt), games: { Titel: true|false } }. Das Passwort wird nie gespeichert.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), fsp = fs.promises;
const API = "https://retroachievements.org/dorequest.php", CORES = "https://buildbot.libretro.com/nightly/windows/x86_64/latest/";
// ids: Nummern bei RetroAchievements. Andere (z. B. die japanische Fassung von A Link to the Past) führen nur zu Sonder-Sammlungen und zählen nicht
// core: Kern für RetroArch, sys: wie die Spieldatei geprüft wird. aus: erst nach eigenem Einschalten, weil statt des PC-Ports das Original läuft
const S = {
  "Skyward Sword": {}, "Twilight Princess": {}, "Four Swords Adventures": {}, "The Wind Waker": {}, "Doshin the Giant": {},
  "The Minish Cap": { ids: [559], core: "mgba", sys: "gb" }, "Four Swords": { ids: [580], core: "mgba", sys: "gb" },
  "A Link to the Past": { ids: [355], core: "snes9x", sys: "snes" }, "Link’s Awakening": { ids: [669, 5371], core: "gambatte", sys: "gb" }, "Oracle of Seasons & Oracle of Ages": { ids: [676, 710], core: "gambatte", sys: "gb" },
  "The Legend of Zelda": { ids: [1454], core: "mesen", sys: "nes" }, "Zelda II: The Adventure of Link": { ids: [1453], core: "mesen", sys: "nes" },
  "Phantom Hourglass": { ids: [14323], core: "melondsds", sys: "ds" }, "Spirit Tracks": { ids: [9898], core: "melondsds", sys: "ds" }, "Freshly-Picked Tingle’s Rosy Rupeeland": { ids: [6930], core: "melondsds", sys: "ds" }, "Tingle’s Balloon Trip of Love": { ids: [14790], core: "melondsds", sys: "ds" },
  "Ocarina of Time": { ids: [10113], core: "mupen64plus_next", sys: "n64", aus: true }, "Majora’s Mask": { ids: [10679], core: "mupen64plus_next", sys: "n64", aus: true }
};
// Nummern bei RetroAchievements für die Spiele, deren Datei der Launcher nicht selbst prüft (das macht Dolphin beim Start), nach Spielkennung
const DISC = { SOU: 202, GZ2: 3934, RZD: 204, G4S: 3534, GZL: 9190, GKD: 6837 };
let H; // Helfer aus main.js: cfg(), save(), version, dataDir, games(), safe (safeStorage), sevenZip(), discId(rom)

const conf = () => { const c = H.cfg(); return c.ach = c.ach && typeof c.ach === "object" ? c.ach : {}; };
const set = t => Object.prototype.hasOwnProperty.call(S, t) ? S[t] : null;
const loggedIn = () => !!(conf().user && conf().token);
const wanted = t => { const s = set(t), v = (conf().games || {})[t]; return !!s && (v === undefined ? !s.aus : !!v); };
// Gelten Achievements für dieses Spiel? null = nein, sonst { how: "dolphin" | "retro" }
function how(g, custom) { const s = set(g.t); return !s || custom || conf().on === false || !loggedIn() || !wanted(g.t) ? null : { how: s.core ? "retro" : "dolphin" }; }

// ---------- Konto ----------
function seal(t) { try { if (H.safe.isEncryptionAvailable()) return "s:" + H.safe.encryptString(t).toString("base64"); } catch (e) {} return "p:" + Buffer.from(t, "utf8").toString("base64"); }
function token() { const t = String(conf().token || ""), b = Buffer.from(t.slice(2), "base64"); try { return t.startsWith("s:") ? H.safe.decryptString(b) : t.startsWith("p:") ? b.toString("utf8") : ""; } catch (e) { return ""; } }
async function ask(q) {
  let r, j; const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  try { r = await fetch(API, { method: "POST", signal: c.signal, headers: { "User-Agent": "Boat2Frendian/" + H.version, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(q).toString() }); j = await r.json().catch(() => null); }
  catch (e) { const x = new Error("Keine Verbindung zu RetroAchievements. Bist du online?"); x.net = true; throw x; } finally { clearTimeout(t); }
  if (j && j.Code === "invalid_credentials") { const x = new Error("Name oder Passwort stimmt nicht."); x.login = true; throw x; }
  if (!j || j.Success === false) { const x = new Error("RetroAchievements meldet: " + String(j && j.Error || "HTTP " + r.status).slice(0, 200)); x.net = !j; throw x; }
  return j;
}
async function login(user, pass) {
  user = String(user || "").trim(); pass = String(pass || ""); if (!user || !pass) throw new Error("Bitte Name und Passwort eingeben.");
  const j = await ask({ r: "login2", u: user, p: pass }); if (!j.Token) throw new Error("RetroAchievements hat keine Anmeldung geschickt.");
  const c = conf(); c.user = String(j.User || user); c.token = seal(String(j.Token)); if (c.on === undefined) c.on = true; cache.clear(); await H.save(); return state();
}
async function logout() { const c = conf(); delete c.user; delete c.token; cache.clear(); await H.save(); return state(); }
const state = () => ({ on: conf().on !== false, user: loggedIn() ? conf().user : "" });

// ---------- Kennt RetroAchievements diese Spielfassung? ----------
// Prüfsummen wie in rcheevos (rc_hash): je System ohne den Vorspann, den Sammelprogramme davorsetzen
function hashOf(sys, b) {
  const md5 = x => crypto.createHash("md5").update(x).digest("hex");
  if (sys === "nes") return md5(b.toString("latin1", 0, 4) === "NES\x1a" ? b.subarray(16) : b);
  if (sys === "snes") return md5(b.length % 0x2000 === 512 ? b.subarray(512) : b);
  if (sys === "n64") { if (b[0] === 0x37) b = Buffer.from(b.subarray(0, b.length & ~1)).swap16(); else if (b[0] === 0x40) b = Buffer.from(b.subarray(0, b.length & ~3)).swap32(); return md5(b); }
  if (sys === "ds") {
    const u = o => b.readUInt32LE(o), h = crypto.createHash("md5"), cut = (o, n) => b.subarray(o, o + n), icon = Buffer.alloc(0xA00); cut(u(0x68), 0xA00).copy(icon);
    return h.update(cut(0, 0x160)).update(cut(u(0x20), u(0x2C))).update(cut(u(0x30), u(0x3C))).update(icon).digest("hex");
  }
  return md5(b);
}
let HASH = null; const hfile = () => path.join(H.dataDir, "achievements.json");
// -> { id } (0 = kennt RetroAchievements nicht) oder { id: null, why } (nicht prüfbar, z. B. offline)
async function check(title, rom) {
  const s = set(title); if (!s) return { id: 0 }; if (!rom) return { id: null, why: "Keine Spieldatei zugeordnet." };
  if (!s.core) { const d = H.discId(rom), id = d && DISC[d.slice(0, 3)]; return { id: id || null, us: !!d && d[3] === "E" }; }
  if (!HASH) try { HASH = JSON.parse(fs.readFileSync(hfile(), "utf8")); } catch (e) { HASH = {}; }
  try {
    const st = await fsp.stat(rom), key = rom + "|" + st.size + "|" + Math.round(st.mtimeMs), c = HASH[key];
    // Unbekannte Fassungen nach einer Woche nochmal fragen, sie können dazukommen
    const ok = id => s.ids.includes(id) ? id : 0; if (c && (ok(c.id) || Date.now() - c.at < 7 * 864e5)) return { id: ok(c.id) };
    if (st.size > 600 * 1048576) return { id: 0 };
    const j = await ask({ r: "gameid", m: hashOf(s.sys, await fsp.readFile(rom)) }), id = Number(j.GameID) || 0;
    HASH[key] = { id, at: Date.now() }; await fsp.writeFile(hfile(), JSON.stringify(HASH)).catch(() => {}); return { id: ok(id) };
  } catch (e) { return { id: null, why: e.message }; }
}

// ---------- Liste und Stand ----------
const cache = new Map();
async function list(title, rom, fresh, cands) {
  if (!loggedIn()) return null; const { id, why, us } = await check(title, rom);
  if (!id) { // Liegt eine andere Fassung da, die RetroAchievements kennt?
    let other = ""; if (id === 0) for (const p of cands || []) if (p !== rom && (await check(title, p)).id) { other = path.basename(p); break; }
    return { id, why, other };
  }
  const old = cache.get(id + "|" + us); if (old && !fresh && Date.now() - old.at < 60000) return old.v;
  const a = { u: conf().user, t: token(), g: id }, [p, u] = await Promise.all([ask(Object.assign({ r: "patch" }, a)), ask(Object.assign({ r: "unlocks", h: 0 }, a))]);
  // Flags 3 = fertig, die anderen sind noch in Arbeit. Ab 101000001 stehen Hinweise des Servers statt echter Achievements
  const have = new Set((u.UserUnlocks || []).map(Number)), L = ((p.PatchData || {}).Achievements || []).filter(x => x.Flags === 3 && x.ID < 101000000).map(x => ({ title: String(x.Title), text: String(x.Description), points: Number(x.Points) || 0, done: have.has(Number(x.ID)) }));
  const v = { id, list: L, us }; cache.set(id + "|" + us, { at: Date.now(), v }); return v;
}
async function info(title, slot) {
  const g = H.games().find(x => x.t === title), s = set(title); if (!g) throw new Error("Unbekanntes Spiel.");
  return Object.assign(state(), { has: !!s, retro: !!(s && s.core), port: !!(s && s.aus), game: wanted(title), custom: !!H.cfg().custom[title] });
}

// ---------- Spielstart ----------
// Dolphin: gilt nur für diesen Start, in Dolphins eigenen Einstellungen steht nichts davon
function dolphinArgs(on) {
  const o = on ? { Enabled: "True", Username: conf().user, ApiToken: token(), HardcoreEnabled: "False", ProgressEnabled: "True" } : { Enabled: "False" };
  return Object.entries(o).flatMap(([k, v]) => ["-C", "Achievements.Achievements." + k + "=" + v]);
}
async function core(exe, name) {
  const dir = path.join(path.dirname(exe), "cores"), f = path.join(dir, name + "_libretro.dll"); if (fs.existsSync(f)) return f;
  await fsp.mkdir(dir, { recursive: true }); const z = f + ".zip"; let r;
  try { r = await fetch(CORES + name + "_libretro.dll.zip"); if (!r.ok) throw new Error("HTTP " + r.status); await fsp.writeFile(z, Buffer.from(await r.arrayBuffer())); }
  catch (e) { throw new Error("RetroArch fehlt noch ein Teil für dieses Spiel (" + name + "), und der Download hat nicht geklappt: " + e.message); }
  try { await new Promise((a, b) => require("child_process").execFile(H.sevenZip(), ["x", "-y", "-o" + dir, z], e => e ? b(e) : a())); } finally { await fsp.rm(z, { force: true }); }
  if (!fs.existsSync(f)) throw new Error("RetroArch: " + name + " ließ sich nicht entpacken."); return f;
}
const CONF = "boat2frendian.cfg", TEMP = "boat2frendian-start.cfg";
const val = v => String(v).replace(/["\r\n]/g, "");
// RetroArch schreibt beim Beenden auch die Anmeldung in seine Einstellungen: wieder herausnehmen
function clean(dir) {
  try { fs.rmSync(path.join(dir, TEMP), { force: true }); const f = path.join(dir, CONF); if (!fs.existsSync(f)) return;
    const a = fs.readFileSync(f, "utf8"), b = a.replace(/^cheevos_(token|password|username) *=.*(\r?\n|$)/gm, ""); if (a !== b) fs.writeFileSync(f, b); } catch (e) { console.error("RetroArch aufräumen:", e.message); }
}
// Eigene Einstellungsdatei (Änderungen im RetroArch-Menü bleiben) und eine zweite nur für diesen Start: Pfade und Anmeldung. after() räumt sie weg.
async function retroArgs(title, exe, saves) {
  const dir = path.dirname(exe), c = path.join(dir, CONF), t = path.join(dir, TEMP), k = await core(exe, S[title].core);
  if (!fs.existsSync(c)) await fsp.writeFile(c, ['video_driver = "gl"', 'pause_nonactive = "false"', 'quit_press_twice = "false"', 'config_save_on_exit = "true"', 'menu_show_start_screen = "false"', 'cheevos_unlock_sound_enable = "true"', ""].join("\n"));
  const o = { savefile_directory: saves, savestate_directory: path.join(saves, "Savestates"), sort_savefiles_enable: false, sort_savestates_enable: false, sort_savefiles_by_content_enable: false, sort_savestates_by_content_enable: false,
    savefiles_in_content_dir: false, savestates_in_content_dir: false, autosave_interval: 10, savestate_auto_load: false, savestate_auto_save: false,
    cheevos_enable: true, cheevos_username: conf().user, cheevos_password: "", cheevos_token: token(), cheevos_hardcore_mode_enable: false };
  await fsp.writeFile(t, Object.entries(o).map(([a, b]) => a + ' = "' + val(b) + '"').join("\n") + "\n", { mode: 0o600 });
  return { args: ["-L", k, "--config", c, "--appendconfig", t], after: () => clean(dir) };
}
// Dusklight blendet seine eigenen Achievements ein, das folgt dem Hauptschalter. duskConf: { f, j } aus mods.js
function dusk(c) { const k = "game.enableAchievementToasts", on = conf().on !== false; if (c.j[k] === on || on && c.j[k] === undefined) return; c.j[k] = on; fs.mkdirSync(path.dirname(c.f), { recursive: true }); fs.writeFileSync(c.f + ".tmp", JSON.stringify(c.j, null, 4)); fs.renameSync(c.f + ".tmp", c.f); }

function init(h, ipc) {
  H = h; const ra = (H.cfg().emuPaths || {}).retroarch; if (ra && ra.exe && H.first) clean(path.dirname(ra.exe)); // Launcher ging vor dem Spiel zu
  const rom = (t, s) => H.cfg().files[t + "#" + (Number(s) || 0)];
  ipc.handle("ach-state", async (_, on) => { if (typeof on === "boolean") { conf().on = on; await H.save(); } return state(); });
  ipc.handle("ach-login", (_, u, p) => login(u, p)); ipc.handle("ach-logout", logout);
  ipc.handle("ach-info", (_, t) => info(String(t)));
  ipc.handle("ach-game", async (_, t, on) => { t = String(t); if (!set(t)) return; const c = conf(); (c.games = c.games || {})[t] = !!on; await H.save(); return info(t); });
  ipc.handle("ach-list", (_, t, s, fresh) => list(String(t), rom(String(t), s), !!fresh, ((H.cfg().cands || {})[t + "#" + (Number(s) || 0)] || []).map(c => c && c.p).filter(Boolean)));
}
module.exports = { init, how, check, list, login, dolphinArgs, retroArgs, dusk, hashOf, set, SETS: S };
