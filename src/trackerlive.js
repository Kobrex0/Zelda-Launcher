// Item-Tracker: liest laufend aus dem Speicher des Spiels mit, damit Items und Karte sofort beim Aufsammeln stimmen und nicht erst nach dem Speichern.
// Es wird nur gelesen, nie geschrieben.
//   Ship of Harkinian, 2 Ship 2 Harkinian, mGBA (Minish Cap), melonDS (Phantom Hourglass, Spirit Tracks: Europa) und
//   Dolphin (Skyward Sword, Four Swords Adventures: USA): tools/mitlesen/mitlesen.exe
//   Azahar (Ocarina of Time 3D, A Link Between Worlds): die eingebaute Schnittstelle (UDP)
// Findet sich der Spielstand im Speicher nicht (z. B. nach einem Update des Spiels), bleibt es beim Stand der Speicherdatei.
// Quellen der Speicherstellen: Shipwright, 2ship2harkinian, zeldaret/tmc, zeldaret/ss, SS_APWorld, Archipelago-zfsa, albw-archipelago, OoT3D_Randomizer, DayKat/spirit-tracks, carrotinator/Archipelago
"use strict";
const fs = require("fs"), path = require("path"), { spawn } = require("child_process"), READ = require("./trackerread.js"), { rpcClient } = require("./racewatch.js"), { MM_SZENE } = require("./trackerlage.js");
const sleep = ms => new Promise(r => setTimeout(r, ms)), B = (v, i) => (v >>> i) & 1, YES = x => (x ? 1 : 0), hx = n => n.toString(16);
const bits = n => { let c = 0; for (n = n >>> 0; n; n >>>= 1) c += n & 1; return c; };
const { orte } = READ._test;

// ---------- Helfer ----------
function helfer(exe, pid, log) { // ein Befehl nach dem anderen, je Befehl eine Zeile Antwort
  let buf = "", tot = false; const q = [], ende = () => { tot = true; q.splice(0).forEach(f => f(null)); };
  const ch = spawn(exe, [String(pid)], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  ch.on("error", e => { log("mitlesen: " + e.message); ende(); }); ch.on("exit", ende); ch.stdin.on("error", () => {});
  ch.stdout.on("data", x => { buf += x; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l.startsWith("ERR")) { log("mitlesen: " + l); continue; } const f = q.shift(); if (f) f(l); } });
  const cmd = s => new Promise(r => { if (tot) return r(null); q.push(r); ch.stdin.write(s + "\n"); }), liste = async s => ((await cmd(s)) || "").split(" ").slice(1).map(x => parseInt(x, 16)).filter(x => x > 0);
  return { liste, tot: () => tot, stop: () => { tot = true; try { ch.kill(); } catch (e) {} },
    // [[Adresse, Länge], …] -> Puffer oder null, wo nichts zu lesen war
    read: async L => { const l = await cmd("R " + L.map(([a, n]) => hx(a) + ":" + hx(n)).join(" ")), p = l ? l.slice(2).split("|") : []; return L.map(([, n], i) => { const b = p[i] && p[i] !== "-" ? Buffer.from(p[i], "hex") : null; return b && b.length === n ? b : null; }); } };
}
// fn() liefert { eq, min, hat, ort } oder null. Gemeldet wird nur, was zweimal hintereinander gleich gelesen wurde (nichts halb Geladenes).
// ort (wo die Figur steht, siehe trackerlage.js) ändert sich dauernd und wird immer sofort gemeldet, zusammen mit dem letzten sicheren Stand
function runde(ms, fn, on, L, zu) {
  let stop = false, seen = "", sent = "", ort = "", letzt = null;
  (async () => { while (!stop) { let r = null, o; try { r = orte(await fn(), L); } catch (e) {} if (stop) break; if (r) { o = r.ort; delete r.ort; } const k = r ? JSON.stringify(r) : "", ko = JSON.stringify(o) || "", neu = k && k === seen && k !== sent;
    if (neu) { sent = k; letzt = r; } if (neu || r && letzt && ko !== ort) { ort = ko; on({ ...letzt, ort: o || null }); } seen = k; await sleep(ms); } if (zu) zu(); })();
  return () => { stop = true; if (zu) zu(); };
}
// Suchen dauert: nach einem Fehlschlag erst nach und nach wieder versuchen
function geduld() { let t = 0, w = 1000; return { dran: () => Date.now() >= t, nichts: () => { t = Date.now() + w; w = Math.min(15000, w * 1.5); }, gut: () => { w = 1000; t = 0; } }; }

// ---------- Ship of Harkinian, 2 Ship 2 Harkinian ----------
// Abstände im Spielstand (SaveContext) und im Spielzustand (PlayState) der 64-Bit-Fassungen. figur: Zeiger auf die Spielfigur
const w16 = (b, o, n) => Array.from({ length: n }, (_, i) => b.readUInt16LE(o + i * 2)), w32 = (b, o, n) => Array.from({ length: n }, (_, i) => b.readUInt32LE(o + i * 4));
const stelle = (x, y) => (Math.abs(x) < 1e6 && Math.abs(y) < 1e6 ? { x: Math.round(x), y: Math.round(y) } : {}); // NaN und Unsinn fallen weg
const herzen = n => n >= 48 && n <= 320 && n % 16 === 0, gueltig = a => a.every(x => x === 255 || x <= 0xA5);
const SHIP = {
  soh: { len: 4992, name: 36, figur: 8696, play: [[436, 16], [9040, 16]], lies: b => {
    const nr = b.readInt32LE(4976), it = [...b.subarray(140, 164)]; if (nr < 0 || nr > 2 || b.readInt32LE(4984) !== 0 || !herzen(b.readUInt16LE(46)) || !gueltig(it)) return null;
    return { healthCapacity: b.readUInt16LE(46), isMagicAcquired: b[58], isDoubleMagicAcquired: b[60], isDoubleDefenseAcquired: b[61], bgsFlag: b[62],
      inventory: { items: it, equipment: b.readUInt16LE(180), upgrades: b.readUInt32LE(184), questItems: b.readUInt32LE(188), gsTokens: b.readInt16LE(232) },
      sceneFlags: Array.from({ length: 124 }, (_, i) => ({ chest: b.readUInt32LE(236 + i * 28), collect: b.readUInt32LE(248 + i * 28) })),
      gsFlags: w32(b, 3764, 6), highScores: w32(b, 3792, 7), eventChkInf: w16(b, 3820, 14), itemGetInf: w16(b, 3848, 4), infTable: w16(b, 3856, 30) };
  }, szene: (d, s, f) => { const x = d.sceneFlags[s]; if (x) { x.chest |= f.readUInt32LE(0); x.collect |= f.readUInt32LE(12); } }, fertig: d => READ.oot({ sections: { base: { data: d } } }) },
  // Der hintere Teil liegt je nach Version woanders (5.0 bzw. 5.1): fileNum, gameMode, screenScale, cycleSceneFlags. An screenScale (im Spiel 1000) erkennt man die Version
  "2s2h": { len: 52096, name: 44, figur: 8552, play: [[436, 16], [9232, 16], [9216, 8]], lies: (b, merk = {}) => {
    const it = [...b.subarray(112, 160)]; if (b.toString("latin1", 36, 42) !== "ZELDA3" || !herzen(b.readUInt16LE(52)) || !gueltig(it)) return null;
    const V = [48496, 48984].filter(n => b.readInt32LE(n) >= 0 && b.readInt32LE(n) <= 3 && b.readInt32LE(n + 8) === 0); if (!V.length) return null;
    // permanentSceneFlags stimmt nur beim Laden und zu Tagesbeginn, dazwischen gilt cycleSceneFlags
    const n = V.find(n => b.readFloatLE(n + 708) === 1000) || V.find(n => n === merk.n), Z = n === undefined ? null : i => n + 712 + i * 20, u = (i, p, z) => b.readUInt32LE(Z ? Z(i) + z : 248 + i * 28 + p);
    merk.n = n; // bei Szenenwechseln ist screenScale kurz kleiner
    return { playerData: { healthCapacity: b.readUInt16LE(52), isMagicAcquired: b[64], isDoubleMagicAcquired: b[65], doubleDefense: b[66], owlActivationFlags: b.readUInt16LE(70), threeDayResetCount: b.readUInt16LE(42) }, equips: { equipment: b.readUInt16LE(108) },
      inventory: { items: it, upgrades: b.readUInt32LE(184), questItems: b.readUInt32LE(188), strayFairies: [...b.subarray(212, 217)] }, skullTokenCount: b.readUInt32LE(3776), weekEventReg: [...b.subarray(3832, 3932)], sicher: !!Z,
      permanentSceneFlags: Array.from({ length: 120 }, (_, i) => ({ chest: u(i, 0, 0), switch0: u(i, 4, 4), switch1: u(i, 8, 8), collectible: u(i, 16, 16) })) };
    // dieselbe Gegend in zwei Fassungen teilt sich die Merker (Play_GetOriginalSceneId); beim umgedrehten Felsenturm-Tempel nur die Truhen
  }, szene: (d, s, f, h) => { const o = { 0x00: 0x45, 0x5A: 0x50, 0x48: 0x4D, 0x5E: 0x5D, 0x59: 0x58 }[s], P = d.permanentSceneFlags, c = P[s === 0x18 ? 0x16 : o === undefined ? s : o], k = P[o === undefined ? s : o]; if (c) { c.chest |= f.readUInt32LE(0); if (h) { c.switch0 |= h.readUInt32LE(0); c.switch1 |= h.readUInt32LE(4); } } if (k) k.collectible |= f.readUInt32LE(12); },
    fertig: d => READ.mm({ live: d.sicher, save: { saveInfo: d } }) }
};
function namen(dir, kind) { // Spielernamen der Spielstände: daran erkennt man den richtigen Spielstand im Speicher
  const o = new Set(); let L = []; try { L = fs.readdirSync(dir); } catch (e) {}
  for (const n of L) { if (!(kind === "soh" ? /^file[1-3]\.sav$/i : /^file\d\.json$/i).test(n)) continue;
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")), S = kind === "soh" ? [j.sections.base.data] : [j.newCycleSave, j.owlSave, j].map(x => x && x.save && x.save.saveInfo && x.save.saveInfo.playerData);
      S.forEach(x => { if (x && Array.isArray(x.playerName) && x.playerName.length === 8 && x.playerName.some(Boolean)) o.add(Buffer.from(x.playerName).toString("hex")); }); } catch (e) {} }
  return [...o];
}
function watchShip(exe, pid, kind, dir, on, log, L) {
  const D = SHIP[kind], h = helfer(exe, pid, log), g1 = geduld(), g2 = geduld(); let base = 0, zeiger = [], live = false; const merk = {};
  const datei = READ.watchShip(dir, kind, r => { if (!live) on(r); }, L);
  const stand = async a => { const [b] = await h.read([[a, D.len]]); return b && namen(dir, kind).includes(b.toString("hex", D.name, D.name + 8)) ? D.lies(b, merk) : null; };
  const stop = runde(400, async () => {
    let d = base ? await stand(base) : null;
    if (!d) { // auf dem Titelbild steht hier noch nichts Brauchbares
      if (!g1.dran()) return null;
      for (const n of namen(dir, kind)) for (const a of await h.liste("S " + n + " img")) if (!d && (d = await stand(a - D.name))) base = a - D.name;
      if (!d) { g1.nichts(); return null; } g1.gut(); log("Item-Tracker: Spielstand im Speicher gefunden (" + kind + ")");
    }
    // Truhen und Aufgehobenes des Gebiets, in dem man gerade ist, stehen bis zum Verlassen nur im Spielzustand
    let da = false, ort = null;
    for (const z of zeiger) { const [p] = await h.read([[z, 8]]), a = p && Number(p.readBigUInt64LE(0)); if (!a) continue;
      const [f, k, m, sch] = await h.read([[a + D.figur, 8], ...D.play.map(([o, n]) => [a + o, n])]), sp = f && Number(f.readBigUInt64LE(0)), [x] = sp ? await h.read([[sp, 48]]) : [null];
      if (!x || !k || !m || x[0] || x[1] || x[2] !== 2) continue; da = true; if (k.readUInt32LE(0) >= 10) { const s = k.readUInt16LE(12); D.szene(d, s, m, sch); ort = { k: kind === "2s2h" && s in MM_SZENE ? MM_SZENE[s] : s, u: s, ...stelle(x.readFloatLE(0x24), x.readFloatLE(0x2C)), raum: x.readInt8(3) }; } break; }
    if (!da && g2.dran()) { zeiger = await h.liste("P " + hx(D.figur)); if (zeiger.length) g2.gut(); else g2.nichts(); }
    const r = D.fertig(d); if (r) r.ort = ort; return r;
  }, r => { live = true; on(r); }, L, h.stop);
  return () => { datei(); stop(); };
}

// ---------- The Minish Cap (mGBA) ----------
// Der Emulator legt beide Arbeitsspeicher des GBA in einem Block an: 0x40000 Byte, danach 0x8000. Im zweiten steht bei 0x1002, ob gerade gespielt wird (2)
function watchTmc(exe, pid, file, on, log, L) {
  const h = helfer(exe, pid, log), g = geduld(); let base = 0, live = false; const datei = READ.watchTmc(file, r => { if (!live) on(r); }, L);
  const stand = async a => { const [s, t] = await h.read([[a + 0x2A40, 0x500], [a + 0x41002, 1]]); return s && t && t[0] === 2 && s[0x80] && s[0xAB] >= 0x18 && s[0xAB] <= 0xA0 && s[0xAB] % 8 === 0 ? s : null; };
  const stop = runde(400, async () => {
    let s = base ? await stand(base) : null;
    if (!s) { if (!g.dran()) return null; for (const a of await h.liste("G 48000")) if (!s && (s = await stand(a))) base = a; if (!s) { g.nichts(); return null; } g.gut(); }
    // Gebiet und Raum bei 0x0BF4, Figur bei 0x1160 im zweiten Arbeitsspeicher; ihre Koordinaten gelten im ganzen Gebiet
    const r = READ._test.tmcSlot(s), [a, f] = await h.read([[base + 0x40BF4, 2], [base + 0x41160, 0x34]]); r.ort = a && f ? { k: a[0], ...stelle(f.readInt16LE(0x2E), f.readInt16LE(0x32)), raum: a[1] } : null; return r;
  }, r => { live = true; on(r); }, L, h.stop);
  return () => { datei(); stop(); };
}

// ---------- Dolphin ----------
// Lesen über die Adressen des Spiels; Zeiger, die nicht in den Hauptspeicher zeigen, ergeben null
const DOL = {
  // Merker: Story ab 0x805A9AD8, danach alle Gebiete aus dem Spielstand (FileManager) und das Gebiet, in dem man gerade ist (SceneflagManager)
  "Skyward Sword": { id: "SOUE", lies: async (R, R32) => {
    const fm = await R32(0x80574FFC), sm = await R32(0x805753E0), [it, tab, st, sc, jetzt, wo] = await R([[0x805A9BD8, 0x80], [0x805116F4, 0x3FC], [0x805A9AD8, 0x100], [fm + 0x1A6C, 0x1A0], [0x805A78D0, 16], [sm + 0x26, 2]]);
    if (!it || !tab || !st) return null; const r = READ._test.ss(it, tab); if (!r) return null;
    const b = Buffer.concat([st, sc || Buffer.alloc(0x1A0)]), a = wo ? wo.readUInt16BE(0) : 0xFFFF; if (sc && jetzt && a < 26) for (let i = 0; i < 16; i++) b[0x100 + a * 16 + i] |= jetzt[i];
    r.hat = t => { const [o, m] = t.split(":").map(x => parseInt(x, 16)); return o < b.length && (b[o] & m) === m; };
    if (a < 26) { const [p] = await R([[(await R32(0x8057578C)) + 0xC0, 12]]); r.ort = { k: a, ...(p ? stelle(p.readFloatBE(0), p.readFloatBE(8)) : {}) }; } return r; } },
  "Four Swords Adventures": { id: "G4SE", lies: async (R, R32) => {
    const nr = await R32(0x8050EC90); if (nr > 2) return null; const zustand = await R32(0x80958784); if (![6, 7, 9].includes(zustand)) return null; // nur in der Auswahl und im Spiel
    const s = await R32(0x8050ECA0 + nr * 0xC8 + 8), eq = {}; for (let l = 0; l < 8; l++) eq["w" + (l + 1)] = Math.min(3, bits((s >>> (l * 4)) & 15));
    let stage = 0, F = null;
    if (zustand === 7) { const p = await R32(0x8053AAF8), q = p && await R32(p + 4), a = q && await R32(q + 12);
      if (a) { const [k, f] = await R([[a + 4, 8], [a + 0x1048, 9600]]); if (k && f) { const l = k.readUInt32BE(0), n = k.readUInt32BE(4); if (l < 9 && n < 4) { stage = l * 10 + 10 + n; F = f; } } } }
    return { eq, min: { win: B(s, 31) }, ort: stage ? { k: stage } : null, hat: t => { if (t[0] === "s") return !!B(s, +t.slice(1)); const [n, o, b] = t.slice(1).split("."), a = parseInt(o, 16); if (+n !== stage || !F || a + 4 > F.length) return false;
      const w = F.readUInt32BE(a) >>> +b; return t[0] === "c" ? !!(w & 1) : (w & 15) === 1; } }; } }
};
// The Wind Waker und Twilight Princess: Items liest memwatch (trackerread.js), von hier kommt nur die Position. Alles hängt am selben Bereich (dComIfG_gameInfo)
const ORT = {
  "The Wind Waker": { basis: READ.WW, name: 0x5134, zeiger: [0x5B4C], pos: 0x1F8, nr: 0x79C },
  "Twilight Princess": { basis: READ.TP, name: 0x4E00, zeiger: [0x5DB4, 0x5DBC], pos: 0x4D0, nr: 0x978 } // zweiter Zeiger: Wii
};
const ortLeser = (d, id) => async (R, R32) => {
  let b = d.basis[id.slice(0, 4)]; if (id.startsWith("RZDE")) { const [v] = await R([[0x80000007, 1]]); b = d.basis["RZDE" + (v ? v[0] : "")]; } if (!b) return null;
  const [n, nr] = await R([[b + d.name, 8], [b + d.nr, 1]]), name = n && n.toString("latin1").replace(/\0[^]*$/, ""); if (!/^[A-Za-z][\w-]{2,7}$/.test(name || "")) return null;
  for (const z of d.zeiger) { const a = await R32(b + z), [p, k] = await R([[a + d.pos, 12], [a + d.pos - 0x28, 12]]); if (!p || !k) continue; const s = stelle(p.readFloatBE(0), p.readFloatBE(8)); if (s.x === undefined || Math.abs(p.readFloatBE(0)) < 1e-6 && p.readFloatBE(0) !== 0) continue;
    return { eq: {}, min: {}, ort: { k: name === "sea" ? name : nr[0], u: name, ...s } }; }
  return null;
};
function watchOrt(exe, pid, title, id, on, log) { return ORT[title] ? watchDolphin(exe, pid, title, id, r => on(r.ort), log, null, { id: id.slice(0, 4), lies: ortLeser(ORT[title], id) }) : null; }
function watchDolphin(exe, pid, title, id, on, log, L, statt) {
  const d = statt || DOL[title]; if (!d || id.slice(0, 4) !== d.id) return null; const h = helfer(exe, pid, log), g = geduld(); let base = 0;
  const drin = (a, n) => a >= 0x80000000 && a + n <= 0x81800000, R = async W => { const da = W.filter(([a, n]) => drin(a, n)), p = da.length ? await h.read(da.map(([a, n]) => [base + a - 0x80000000, n])) : []; return W.map(([a, n]) => (drin(a, n) ? p.shift() : null)); };
  const R32 = async a => { const [b] = await R([[a, 4]]); return b ? b.readUInt32BE(0) : 0; }, da = async a => { const [b] = await h.read([[a, 4]]); return !!b && b.toString("latin1") === d.id; };
  return runde(500, async () => {
    if (!base || !await da(base)) { base = 0; if (!g.dran()) return null; for (const a of await h.liste("D")) if (!base && await da(a)) base = a; if (!base) { g.nichts(); return null; } g.gut(); }
    return d.lies(R, R32);
  }, on, L, h.stop);
}

// ---------- melonDS ----------
// Hauptspeicher (4 MB) finden: Bei 0x3FFE00 liegt eine Kopie vom Kopf der Karte, bei 0x3FF800 und 0x3FFC00 zweimal ihre Chip-Nummer
const NDS = {
  "Phantom Hourglass": { kopf: "ZELDA_DS:PH\0AZEP", rd: [[0x1BA644, 6], [0x1BA5B4, 6], [0x1BA5D0, 5], [0x1BA388, 2], [0x1BA540, 3], [0x1BA528, 4], [0x1B5582, 17], [0x1B5774, 1]], dec: ([i, fi, up, he, gem, hg, f]) => {
    const h = he.readUInt16LE(0); if (h < 12 || h > 64 || h % 4) return null; const [a, ham, geist, , k, l] = i, m = f[9];
    return { eq: { hourglass: YES(hg.readUInt32LE(0)), boomerang: B(a, 2), shovel: B(a, 3), bombs: B(a, 4), bow: B(a, 5), grapple: B(a, 6), bombchu: B(a, 7), hammer: B(ham, 0), spirit1: B(geist, 5), spirit2: B(geist, 6), spirit3: B(geist, 4),
      chart1: B(k, 1), chart2: B(k, 2), chart3: B(k, 3), chart4: B(k, 4), rod: B(l, 0), arm: B(l, 4), cyclone: B(l, 6), cannon: B(f[0], 1), quiver: Math.min(2, up[0]), bombbag: Math.min(2, up[2]), bchubag: Math.min(2, up[4]),
      hc: h / 4 - 3, gemc: Math.min(20, gem[0]), gemp: Math.min(20, gem[1]), gemw: Math.min(20, gem[2]) },
      min: { sword: B(k, 5) ? 2 : B(a, 0), shield: B(a, 1), sunkey: B(k, 6), kingkey: B(l, 2), ghostkey: B(l, 3), necklace: B(f[0], 3), metal1: B(m, 6), metal2: B(m, 5), metal3: B(m, 7), blade: B(f[16], 5), fish: [...fi].filter(Boolean).length } }; } },
  "Spirit Tracks": { kopf: "SPIRITTRACKS\0", code: "BKIP", rd: [[0x265320, 18], [0x2651BD, 1], [0x268FB0, 1], [0x262030, 7], [0x268F8C, 20], [0x269000, 32], [0x265714, 27], [0x2653B0, 1]], dec: ([i, he, li, ha, st, sc, f, ko]) => {
    const h = he[0]; if (h < 12 || h > 64 || h % 4) return null; const a = i[0], b = i[2], s = [...st].filter(x => x < 20), bow = B(a, 3), bo = B(a, 4);
    return { eq: { whirl: B(a, 0), boomerang: B(a, 1), whip: B(a, 2), bow: bow && 1 + Math.min(2, i[16]), bombs: bo && 1 + Math.min(2, i[17]), sandwand: B(a, 5), scroll: B(b, 4) + B(b, 5), flute: B(b, 7), songs: bits(li[0] & 31), hc: h / 4 - 3,
      rabbits: Math.min(50, [...ha].reduce((n, x) => n + bits(x), 0)), stamps: new Set(s).size === s.length ? s.length : 0, // jeder Stempel einmal, sonst ist noch nichts geladen
      rail1: B(f[1], 7), rail2: B(f[2], 0), rail3: B(f[2], 1), rail4: B(f[2], 2), r1: B(f[0], 4), r2: B(f[0], 5), r3: B(f[0], 6), r4: B(f[0], 7), r5: B(f[0x1A], 0) },
      min: { sword: B(b, 2) ? 2 : B(b, 1), shield: B(b, 6) ? 2 : B(b, 0), lightbow: B(f[0x16], 0), compass: B(ko[0], 6), cannon: B(f[3], 7), freight: B(f[4], 1), net: B(f[0x1A], 6), treasures: w16(sc, 0, 16).filter(Boolean).length } }; } }
};
function watchMelon(exe, pid, title, on, log, L) {
  const d = NDS[title], h = helfer(exe, pid, log), g = geduld(); let base = 0; const code = d.code || d.kopf.slice(-4);
  const da = async a => { const [k, x, y] = await h.read([[a + 0x3FFE0C, 4], [a + 0x3FF800, 4], [a + 0x3FFC00, 4]]); return !!k && k.toString("latin1") === code && !!x && !!y && x.readUInt32LE(0) !== 0 && x.equals(y); };
  return runde(500, async () => {
    if (!base || !await da(base)) { base = 0; if (!g.dran()) return null; for (const a of await h.liste("S " + Buffer.from(d.kopf.slice(0, 12), "latin1").toString("hex") + " alle")) if (!base && a > 0x3FFE00 && await da(a - 0x3FFE00)) base = a - 0x3FFE00;
      if (!base) { g.nichts(); return null; } g.gut(); }
    const p = await h.read(d.rd.map(([a, n]) => [base + a, n])); return p.every(Boolean) ? d.dec(p) : null;
  }, on, L, h.stop);
}

// ---------- Azahar ----------
const N3DS = {
  // Der Spielstand ist fast wie auf dem N64 aufgebaut. Die Truhen eines Gebiets kommen erst beim Verlassen hinein, alles andere sofort
  "Ocarina of Time 3D": { tids: ["0004000000033500", "0004000000033600"], lies: async R => {
    const kopf = await R(0x587958 + 0x14DC, 12), nr = kopf.readInt32LE(0); if (nr < 0 || nr > 2 || kopf.readInt32LE(8) !== 0) return null;
    const b = await R(0x587958, 0xF50), it = [...b.subarray(0x8C, 0x8C + 24)]; if (!herzen(b.readUInt16LE(0x42)) || !gueltig(it)) return null;
    const gs = Buffer.alloc(24); b.copy(gs, 0, 0xEB4, 0xEB4 + 22);
    return READ.oot({ sections: { base: { data: { healthCapacity: b.readUInt16LE(0x42), isMagicAcquired: b[0x4E], isDoubleMagicAcquired: b[0x50], isDoubleDefenseAcquired: b[0x51], bgsFlag: b[0x52],
      inventory: { items: it, equipment: b.readUInt16LE(0xB6), upgrades: b.readUInt32LE(0xB8), questItems: b.readUInt32LE(0xBC), gsTokens: b.readInt16LE(0xE8) },
      sceneFlags: Array.from({ length: 124 }, (_, i) => ({ chest: b.readUInt32LE(0xEC + i * 28), collect: b.readUInt32LE(0xF8 + i * 28) })),
      gsFlags: w32(gs, 0, 6), highScores: w32(b, 0xED0, 7), eventChkInf: w16(b, 0xEEC, 14), itemGetInf: w16(b, 0xF08, 4), infTable: w16(b, 0xF10, 30) } } } });
  } },
  "A Link Between Worlds": { tids: ["00040000000EC300"], lies: async R => {
    const R32 = async a => (await R(a, 4)).readUInt32LE(0), z = async (a, o) => { const p = await R32(a); return p ? p + o : 0; };
    const sp = await z(0x711DE8, 0x14), save = sp && await R32(sp), ev = await z(0x70B728, 0x48), co = await R32(0x70C8E0), fp = await z(0x70FB60, 0x10), fig = fp && await R32(fp);
    if (!save || !ev || !co || !fig || await R32(save + 0x1600) !== 0) return null;
    const v1 = await R(ev, 0x80), v2 = await R(save + 0x40, 0x80), inv = w32(await R(fig + 0x434, 200), 0, 50), mai = (await R(fig + 0x508, 1))[0], G = [], S = await R(save + 0x560, 24 * 0x40); if (inv.some(x => x > 0xFFFF)) return null;
    for (let c = 0; c < 24; c++) G.push(Buffer.concat([await R(co + c * 0x16C + 0x160, 0x20), await R(co + c * 0x16C + 0x1A0, 0x10)]));
    const ist = (b, n) => !!(b && (n >> 3) < b.length && B(b[n >> 3], n & 7)), geb = (c, n) => ist(G[c], n) || ist(S.subarray(c * 0x40, c * 0x40 + 0x40), n), eq = { maiamai: Math.min(100, mai) };
    Object.entries({ bombs: 2, boomerang: 3, bow: 4, hammer: 6, sandrod: 7, firerod: 8, icerod: 9, tornado: 10, hookshot: 11 }).forEach(([k, n]) => { eq[k] = inv[n] === 3 ? 2 : YES(inv[n]); });
    const win = YES(ist(v1, 685) || ist(v2, 685));
    return { eq, min: { win }, hat: t => { if (t[0] === "v") return ist(v1, +t.slice(1)) || ist(v2, +t.slice(1)); const [c, n] = t.slice(1).split(".").map(Number);
      return geb(c, n) || (n >= 0x100 && ((c === 0 && (geb(2, n) || geb(4, n))) || (c === 1 && (geb(3, n) || geb(5, n))))); } };
  } }
};
function watchAzahar(title, on, log, L, port) {
  const d = N3DS[title], c = rpcClient(port || 45987); let pid = 0, stueck = 1024;
  const R = async (a, n) => { // ältere Fassungen geben höchstens 32 Byte auf einmal
    const T = []; for (let o = 0; o < n;) { const k = Math.min(stueck, n - o); try { T.push(await c.read(a + o, k)); o += k; } catch (e) { if (stueck === 32 || e.message !== "kurz") throw e; stueck = 32; } } return Buffer.concat(T);
  };
  return runde(700, async () => {
    try {
      if (!pid) { const l = await c.list(), n = l.readUInt32LE(0); for (let i = 0; i < n; i++) { const o = 4 + i * 0x14; if (d.tids.includes(l.readBigUInt64LE(o + 4).toString(16).padStart(16, "0").toUpperCase())) pid = l.readUInt32LE(o); }
        if (!pid) return null; await c.setPid(pid); log("Item-Tracker: " + title + " in Azahar gefunden"); }
      return await d.lies(R);
    } catch (e) { pid = 0; throw e; }
  }, on, L, c.close);
}

module.exports = { watchOrt, watchShip, watchTmc, watchDolphin, watchMelon, watchAzahar, DOL, NDS, N3DS, SHIP };
