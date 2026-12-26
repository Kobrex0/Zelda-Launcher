// Item-Tracker: liest beim normalen Spiel mit, welche Items man schon hat. Es wird nur gelesen, nie geschrieben.
//   Ship of Harkinian, 2 Ship 2 Harkinian, mGBA (Minish Cap): Speicherdatei, also Stand vom letzten Speichern im Spiel (laufend: trackerlive.js)
//   Mesen 2 (Zelda 1, Zelda 2, ALttP, Link’s Awakening, Oracles): kleines Lua-Skript schreibt ein paar Speicherbereiche in eine Datei
//   Dolphin (Wind Waker, Twilight Princess, Skyward Sword): tools/race/memwatch.exe
// Jeder Leser liefert { eq: {kürzel: anzahl}, min: {kürzel: anzahl} }. eq gilt genau, min nur als Untergrenze
// (Dinge, die im Spiel wieder verschwinden oder deren nächste Stufe sich nicht ablesen lässt). Nicht genannte Items hakt man selbst ab.
// Die Kürzel stehen in tracker-defs.js.
// Quellen der Speicherstellen: HarbourMasters/Shipwright und 2ship2harkinian (z64save.h), snesrev/zelda3, zladx/LADX-Disassembly,
// Stewmath/oracles-disasm, Data Crystal (Zelda 2), Archipelago (Zelda 1), zeldaret/tmc, zeldaret/tww, zeldaret/tp, zeldaret/ss.
"use strict";
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");

const bits = n => { let c = 0; for (n = n >>> 0; n; n >>>= 1) c += n & 1; return c; };
const B = (v, i) => (v >>> i) & 1;
const YES = x => (x ? 1 : 0);

// ---------- Fundorte ----------
// Jeder Leser gibt auch hat(stelle) mit: Ist diese Stelle im Spielstand gesetzt? Die Stellen stehen je Fundort in karten/<spiel>.json („merker“, erzeugt von tools/karten/merker.js):
//   Ocarina of Time, Majora’s Mask: c<Szene>.<Bit> Truhe, k… aufgehoben, g<Gebiet>.<Bit> goldene Skulltula, e/i/n<Wort>.<Bit> eventChkInf/itemGetInf/infTable, h<Nr>.<Bit> highScores, p<Punkte> große Poes
//   nur Majora’s Mask: s<Szene>.<Bit> Schalter, w<Nr>.<Bit> weekEventReg, o<Bit> Eulenstatue, f<1–4> Belohnung der Großen Fee; „a|b“: eins davon reicht
//   sonst <Stelle hex>:<Maske hex>. Die Stelle zählt ab: Zelda 1 0x067F, ALttP 0x7EF000, Link’s Awakening 0xD800, Oracles 0xC600, sonst ab dem Beginn des Spielstands
const bytes = b => t => { const [a, m] = t.split(":").map(x => parseInt(x, 16)); return a < b.length && (b[a] & m) === m; };
// dasselbe für einzelne Speicherbereiche rd = [[Adresse, Länge], …]
const teile = (rd, p, basis) => t => { const [a, m] = t.split(":").map(x => parseInt(x, 16)), k = rd.findIndex(([o, l]) => basis + a >= o && basis + a < o + l); return k >= 0 && (p[k][basis + a - rd[k][0]] & m) === m; };
// L: [[Nummer, "Stelle Stelle …"], …] -> r.orte: Nummern der Fundorte, bei denen alle Stellen gesetzt sind. Mit Minus: sicher wieder offen (r.offen(stelle), nur Majora’s Mask)
function orte(r, L) { if (!r) return r; const { hat, offen, ...o } = r; o.orte = hat && L ? L.map(([n, s]) => (s.split(" ").every(hat) ? "" + n : offen && offen(s) ? "-" + n : "")).filter(Boolean).join(" ") : ""; return o; }

// ---------- Ship of Harkinian ----------
function oot(save) {
  const d = save && save.sections && save.sections.base && save.sections.base.data, i = d && d.inventory;
  if (!i || !Array.isArray(i.items) || !Number.isInteger(i.questItems)) return null;
  const it = i.items, has = s => it[s] !== undefined && it[s] !== 255, q = i.questItems, e = i.equipment | 0, u = i.upgrades | 0, up = (s, m) => (u >>> s) & m;
  const eq = {
    ksword: B(e, 0), msword: B(e, 1), dekushield: B(e, 4), hyliashield: B(e, 5), mshield: B(e, 6), gtunic: B(e, 9), ztunic: B(e, 10), ironboots: B(e, 13), hoverboots: B(e, 14),
    slingshot: YES(has(6)), bombs: up(3, 7), boomerang: YES(has(14)), ootime: YES(it[7] === 8), bow: up(0, 7), hookshot: it[9] === 0x0B ? 2 : YES(it[9] === 0x0A), hammer: YES(has(15)), lens: YES(has(13)),
    bombchu: YES(has(8)), beans: YES(has(16)), firearrow: YES(has(4)), icearrow: YES(has(10)), lightarrow: YES(has(18)), din: YES(has(5)), farore: YES(has(11)), nayru: YES(has(17)),
    magic: d.isDoubleMagicAcquired ? 2 : YES(d.isMagicAcquired), ddef: YES(d.isDoubleDefenseAcquired), strength: up(6, 7), scale: up(9, 7), wallet: up(12, 3),
    bulletbag: Math.max(0, up(14, 7) - 1), sticks: Math.max(0, up(17, 7) - 1), nuts: Math.max(0, up(20, 7) - 1), agony: B(q, 21), gcard: B(q, 22), bottle: [18, 19, 20, 21].filter(has).length,
    emerald: B(q, 18), ruby: B(q, 19), sapphire: B(q, 20), forestmed: B(q, 0), firemed: B(q, 1), watermed: B(q, 2), spiritmed: B(q, 3), shadowmed: B(q, 4), lightmed: B(q, 5),
    minuet: B(q, 6), bolero: B(q, 7), serenade: B(q, 8), requiem: B(q, 9), nocturne: B(q, 10), prelude: B(q, 11), lullaby: B(q, 12), epona: B(q, 13), saria: B(q, 14), sun: B(q, 15), sot: B(q, 16), storms: B(q, 17),
    skull: Math.max(0, i.gsTokens | 0)
  };
  const min = { ocarina: YES(has(7)), spiritaccess: B(q, 9), bsword: B(e, 2) && d.bgsFlag ? 1 : 0 };
  // Tauschkette der Erwachsenen (0x2D … 0x37) und Masken (0x24 …): wer weiter ist, hatte alles davor
  const adult = ["egg", "", "cojiro", "oddmush", "oddpotion", "saw", "brokensword", "rezept", "frog", "drops", "claim"], a = it[22];
  if (a >= 0x2D && a <= 0x37) adult.forEach((id, k) => { if (id && a >= 0x2D + k) min[id] = 1; });
  const c = it[23], kid = [["zletter", 0x23], ["keaton", 0x24], ["skullmask", 0x25], ["spooky", 0x26], ["bunny", 0x27], ["truthmask", 0x2B]];
  if (c >= 0x21 && c <= 0x2B) kid.forEach(([id, n]) => { if (c >= n) min[id] = 1; }); else if (c === 0x2C) min.zletter = 1; // 0x2C = Maske verkauft
  if (eq.lullaby) min.zletter = 1;
  if (eq.sapphire || eq.boomerang) min.letter = 1;
  Object.assign(eq, hearts(d.healthCapacity / 16 - 3, (q >>> 28) & 15, eq.emerald + eq.ruby + eq.sapphire + eq.forestmed + eq.firemed + eq.watermed + eq.spiritmed + eq.shadowmed, 4));
  const S = d.sceneFlags || [], wort = { e: d.eventChkInf, i: d.itemGetInf, n: d.infTable, h: d.highScores }, gs = d.gsFlags || [];
  const hat = t => { const [a, b] = t.slice(1).split(".").map(Number); switch (t[0]) {
    case "c": return !!(S[a] && B(S[a].chest, b)); case "k": return !!(S[a] && B(S[a].collect, b)); case "g": return !!B(gs[a >> 2] | 0, (a & 3) * 8 + b); case "p": return ((d.highScores || [])[1] | 0) >= a;
    default: return !!(wort[t[0]] && B(wort[t[0]][a] | 0, b)); } };
  return { eq, min, hat };
}
// Herzteile aus der Zahl der Herzen: Herzcontainer kommen von den besiegten Endgegnern
function hearts(extra, part, bosses, per) {
  const p = (extra - bosses) * per + part;
  return Number.isInteger(p) && p >= 0 ? { hc: bosses, hp: p } : {};
}

// ---------- 2 Ship 2 Harkinian ----------
const MASKS = ["postman", "allnight", "blast", "stone", "gfmask", "deku", "keaton", "bremen", "bunny", "dongero", "scents", "goron", "romani", "circus", "kafei", "couple", "truth", "zora", "kamaro", "gibdo", "garo", "captain", "giant", "fierce"];
function mm(file) {
  // Eulen- und Zyklus-Spielstand stehen in einer Datei, der spätere hat mehr. Darum von beidem das Größte.
  const one = [file && file.newCycleSave, file && file.owlSave, file].map(x => x && x.save && x.save.saveInfo && mmInfo(x.save.saveInfo)).filter(Boolean);
  if (!one.length) return null;
  const r = { eq: {}, min: {} };
  one.forEach(o => ["eq", "min"].forEach(k => Object.entries(o[k]).forEach(([id, n]) => { r[k][id] = Math.max(r[k][id] || 0, n); })));
  r.hat = t => one.some(o => o.hat(t)); r.zyklus = Math.max(...one.map(o => o.zyklus)); // wie oft die Zeit schon zurückgedreht wurde
  // Beim Zurückreisen kommen die Feen in den Tempeln wieder, solange man ihre Belohnung nicht hat. Sicher ist das nur beim Mitlesen (live)
  if (file.live) { r.offen = s => /\|f\d$/.test(s); for (const k of ["fairy1", "fairy2", "fairy3", "fairy4"]) { r.eq[k] = r.min[k]; delete r.min[k]; } }
  return r;
}
const MM_GLEICH = { 0x00: 0x45, 0x5A: 0x50, 0x48: 0x4D, 0x5E: 0x5D, 0x59: 0x58 }; // dieselbe Gegend in zwei Fassungen teilt sich die Merker (Play_GetOriginalSceneId)
function mmInfo(s) {
  const i = s.inventory, p = s.playerData || {}; if (!i || !Array.isArray(i.items) || !Number.isInteger(i.questItems)) return null;
  const it = i.items, has = n => it[n] !== undefined && it[n] !== 255, q = i.questItems, u = i.upgrades | 0, e = (s.equips || {}).equipment | 0, up = (k, m) => (u >>> k) & m, sf = i.strayFairies || [], sk = s.skullTokenCount >>> 0;
  const eq = {
    ocarina: YES(has(0)), magic: p.isDoubleMagicAcquired ? 2 : YES(p.isMagicAcquired), sonata: B(q, 6), lullaby: B(q, 7), bossanova: B(q, 8), elegy: B(q, 9), oath: B(q, 10), time: B(q, 12), healing: B(q, 13), epona: B(q, 14), soaring: B(q, 15), storms: B(q, 16),
    bow: up(0, 7), bombs: up(3, 7), pictobox: YES(has(13)), bombchu: YES(has(7)), lens: YES(has(14)), firearrow: YES(has(2)), icearrow: YES(has(3)), lightarrow: YES(has(4)), hookshot: YES(has(15)), gfsword: YES(has(16)),
    mshield: YES(((e >>> 4) & 15) === 2), bottle: [18, 19, 20, 21, 22, 23].filter(has).length, odolwa: B(q, 0), goht: B(q, 1), gyorg: B(q, 2), twinmold: B(q, 3), wallet: up(12, 3), ddef: YES(p.doubleDefense), notebook: B(q, 18)
  };
  MASKS.forEach((id, k) => { eq[id] = YES(has(24 + k)); });
  const min = { sword: Math.min(3, e & 15), beans: YES(has(10)), keg: YES(has(12)), letter: YES(it[17] === 0x2F), pendant: YES(it[17] === 0x30),
    fairy1: Math.max(0, sf[0] | 0), fairy2: Math.max(0, sf[1] | 0), fairy3: Math.max(0, sf[2] | 0), fairy4: Math.max(0, sf[3] | 0), swampskull: Math.min(30, sk >>> 16), oceanskull: Math.min(30, sk & 0xFFFF) };
  if (eq.firearrow || eq.goht) min.hot = 1;
  const S = s.permanentSceneFlags || [], W = s.weekEventReg || [], w = (n, b) => B(W[n] | 0, b), eule = p.owlActivationFlags & 0x3FF, fee = [0, w(23, 1), YES(p.isDoubleMagicAcquired), YES(p.doubleDefense), eq.gfsword];
  const stelle = t => { const [a, b] = t.slice(1).split(".").map(Number), k = t[0]; if (k === "w") return w(a, b); if (k === "o") return B(eule, a); if (k === "f") return fee[a];
    // beim umgedrehten Felsenturm-Tempel gilt das nur für Truhen und Schalter
    const f = S[a === 0x18 && k !== "k" ? 0x16 : MM_GLEICH[a] === undefined ? a : MM_GLEICH[a]]; return f ? (k === "c" ? B(f.chest, b) : k === "k" ? B(f.collectible, b) : B(b < 32 ? f.switch0 : f.switch1, b & 31)) : 0; };
  const hat = t => t.split("|").some(x => stelle(x));
  Object.assign(eq, { spin: fee[1], townfairy: YES(eq.magic || w(8, 7)), owls: bits(eule), maps: bits(W[35] & 63) }, hearts(p.healthCapacity / 16 - 3, (q >>> 28) & 15, ["k31.31", "k68.31", "k95.31", "k54.31"].filter(hat).length, 4));
  min.frogs = w(35, 7) ? 4 : w(32, 6) + w(32, 7) + w(33, 0) + w(33, 1);
  [1, 2, 3, 4].forEach(n => { if (fee[n]) min["fairy" + n] = 15; });
  return { eq, min, hat, zyklus: p.threeDayResetCount | 0 };
}

// ---------- The Minish Cap (mGBA, EEPROM: je 8 Byte rückwärts) ----------
function tmc(raw) {
  if (!raw || raw.length < 0x2000) return null;
  const b = Buffer.alloc(raw.length & ~7); for (let i = 0; i < b.length; i++) b[i] = raw[(i & ~7) + 7 - (i & 7)];
  if (b.toString("latin1", 0, 8) !== "AGBZELDA") return null;
  let best = null;
  for (const o of [0x80, 0x580, 0xA80]) { // drei Spielstände: der am weitesten fortgeschrittene zählt
    const s = b.subarray(o, o + 0x500), max = s[0xAB]; if (!s[0x80] || max < 0x18 || max > 0xA0) continue;
    const r = tmcSlot(s), n = Object.values(r.eq).reduce((x, y) => x + y, 0); if (!best || n > best.n) best = { r, n };
  }
  return best && best.r;
}
function tmcSlot(s) {
  const I = n => YES((s[0xF2 + (n >> 2)] >> ((n & 3) * 2)) & 3), top = a => a.reduce((r, n, k) => (I(n) ? k + 1 : r), 0), sum = a => a.reduce((r, n) => r + I(n), 0);
  const eq = {
    sword: top([1, 2, 3, 4, 6]), shield: top([13, 14]), jar: I(17), lantern: YES(I(15) || I(16)), cane: I(18), bombs: top([7, 8]), bow: top([9, 10]), boomerang: top([11, 12]), mitts: I(19), cape: I(20), boots: I(21), ocarina: I(23),
    grip: I(0x44), glove: I(0x45), flippers: I(0x46), earth: I(0x40), fire: I(0x41), water: I(0x42), wind: I(0x43), bottle: sum([28, 29, 30, 31]), wallet: Math.min(3, s[0xA8]), bombbag: Math.min(3, s[0xAE]), quiver: Math.min(3, s[0xAF]),
    skills: sum([0x48, 0x49, 0x4A, 0x4B, 0x4C, 0x4D, 0x4E, 0x4F]), butter1: I(0x70), butter2: I(0x71), butter3: I(0x72), kinstone: I(0x67), tingle: I(0x3D), medal: I(0x3E),
    fusions: Math.min(100, s[0x117]), figures: Math.min(136, s[0xB0])
  };
  return { eq, min: { wakeshroom: I(0x38), gravekey: I(0x3C), books: YES(I(0x46)) }, hat: bytes(s) };
}

// ---------- Mesen 2: Speicherbereiche [Adresse, Länge] und ihre Auswertung ----------
// live: Lua-Bedingung „Spielstand ist geladen“
// pr, ort: Speicherbereiche und Auswertung für die Position der Figur (trackerlage.js). Räume wie bei den Merkern gezählt
// Oracles: Gruppe 0 (Ages auch 1) ist die Oberwelt, 160 x 128 je Raum; Gruppe 2/3 (innen) benutzt die Merker von 0/1, 6/7 die von 4/5
const orakel = welten => ([[g], [r], [y], [x]]) => (g > 7 ? null : g < welten ? { k: "g" + g, x: (r & 15) * 160 + x, y: (r >> 4) * 128 + y } : { k: "r" + ((g < 4 ? 0x100 : 0x300) + (g & 1) * 0x100 + r).toString(16), x, y });
const DBG = {
  "The Legend of Zelda": { mt: "nesDebug", live: "r(0x0012) == 5", orte: 0x67F, rd: [[0x0657, 0x26], [0x067F, 0x180]], dec: ([m]) => {
    const r = a => m[a - 0x657], eq = { sword: r(0x657), ring: r(0x662), shield: r(0x676), bracelet: r(0x665), letter: YES(r(0x666)), boomerang: r(0x675) ? 2 : YES(r(0x674)), bow: r(0x65A), arrow: r(0x659), candle: r(0x65B), raft: r(0x660), ladder: r(0x663), flute: r(0x65C),
      wand: r(0x65F), book: r(0x661), key: r(0x664), bombup: r(0x67C) >= 16 ? 2 : YES(r(0x67C) >= 12), hc: (r(0x66F) >> 4) - 2 };
    for (let i = 0; i < 8; i++) eq["t" + (i + 1)] = B(r(0x671), i);
    return { eq, min: { bombs: YES(r(0x658)), bait: YES(r(0x65D)), l9: YES(r(0x671) === 255) } }; },
    pr: [[0x10, 1], [0xEB, 1], [0x70, 1], [0x84, 1]], ort: ([[l], [r], [x], [y]]) => (l > 9 ? null : { k: l ? "L" + l : "o", x: (r & 15) * 256 + x + 8, y: (r >> 4 & 7) * 176 + y - 56 }) },
  "Zelda II: The Adventure of Link": { mt: "nesDebug", live: "r(0x0784) >= 1 and r(0x0784) <= 8 and r(0x0783) >= 1 and r(0x0783) <= 8 and r(0x0777) >= 1 and r(0x0777) <= 8", rd: [[0x0777, 0x26]], dec: ([m]) => {
    const r = a => m[a - 0x777], eq = { atk: r(0x777), mag: r(0x778), lif: r(0x779), mc: r(0x783) - 4, hc: r(0x784) - 4 };
    ["shield", "jump", "life", "fairy", "fire", "reflect", "spell", "thunder"].forEach((id, k) => { eq[id] = YES(r(0x77B + k)); });
    ["candle", "glove", "raft", "boots", "flute", "cross", "hammer", "key"].forEach((id, k) => { eq[id] = YES(r(0x785 + k)); });
    return { eq, min: { downstab: B(r(0x796), 4), upstab: B(r(0x796), 2), mirror: YES(r(0x799)), water: YES(r(0x79B)), child: YES(r(0x79C)) } }; } },
  "A Link to the Past": { mt: "snesDebug", live: "(function() local m = r(0x7E0010) return m == 7 or m == 9 or m == 0x0B end)()", orte: 0x7EF000, rd: [[0x7EF340, 0x40], [0x7EF3C5, 1], [0x7EF000, 0x302], [0x7EF3C6, 4], [0x7EF410, 2], [0x7E0010, 2], [0x7E00A0, 2], [0x7E0402, 2]], dec: ([m, p, S, , , mo, ra, tr]) => {
    // Truhen und Herzen des Raums, in dem man gerade ist, schreibt das Spiel erst beim Verlassen in den Spielstand (0x7EF000 + Raum * 2)
    if (tr && mo[0] === 7 && mo[1] === 0 && ra.readUInt16LE(0) < 0x128) { const o = ra.readUInt16LE(0) * 2; S.writeUInt16LE(S.readUInt16LE(o) | tr.readUInt16LE(0) >> 4, o); }
    const r = a => m[a - 0x340], y = a => YES(r(a)), sw = r(0x359) > 4 ? 0 : r(0x359), pe = r(0x374), cr = bits(r(0x37A) & 0x7F), ag = YES(p[0] >= 3);
    const eq = { sword: sw, shield: Math.min(3, r(0x35A)), armor: Math.min(2, r(0x35B)), glove: Math.min(2, r(0x354)), boots: y(0x355), flippers: y(0x356), moonpearl: y(0x357), bow: r(0x340) >= 3 ? 2 : y(0x340), boomerang: Math.min(2, r(0x341)), hookshot: y(0x342), powder: YES(r(0x344) === 2),
      firerod: y(0x345), icerod: y(0x346), bombos: y(0x347), ether: y(0x348), quake: y(0x349), lamp: y(0x34A), hammer: y(0x34B), shovel: Math.min(2, r(0x34C)), net: y(0x34D), book: y(0x34E), somaria: y(0x350), byrna: y(0x351), cape: y(0x352), mirror: YES(r(0x353) >= 2),
      flute2: YES(r(0x34C) === 3), bottle: [0x35C, 0x35D, 0x35E, 0x35F].filter(a => r(a)).length, halfmagic: y(0x37B), pendant1: B(pe, 2), pendant2: B(pe, 1), pendant3: B(pe, 0), agahnim: ag, crystal: cr, bombcap: Math.min(7, r(0x370)), arrowcap: Math.min(7, r(0x371)) };
    Object.assign(eq, hearts(r(0x36C) / 8 - 3, r(0x36B) & 3, bits(pe & 7) + cr + YES(p[0] >= 2), 4));
    return { eq, min: { bombs: y(0x343), mushroom: YES(r(0x344) > 0) } }; },
    pr: [[0x7E0020, 4], [0x7E001B, 1], [0x7E008A, 1], [0x7E00A0, 2]], ort: ([p, [innen], [ow], ra]) => { const s = { x: p.readUInt16LE(2) + 8, y: p.readUInt16LE(0) + 12 }; return innen ? { k: "r" + ra.readUInt16LE(0), ...s } : ow < 0x80 ? { k: ow & 0x40 ? "dunkel" : "hell", ...s } : null; } },
  "Link’s Awakening": { mt: "gameboyDebug", live: "r(0xDB95) == 0x0B", orte: 0xD800, rd: [[0xDB00, 0x79], [0xDC0C, 4], [0xD800, 0x300], [0xDDE0, 0x16]], dec: ([m, f]) => {
    const r = a => m[a - 0xDB00], inv = [...m.subarray(0, 12)], has = n => YES(inv.includes(n)), song = r(0xDB49), leaf = r(0xDB15), eq = { sword: has(1) ? Math.min(2, Math.max(1, r(0xDB4E))) : 0, shield: has(4) ? Math.min(2, Math.max(1, r(0xDB44))) : 0, bracelet: has(3) ? Math.min(2, Math.max(1, r(0xDB43))) : 0,
      feather: has(10), boots: has(8), flippers: YES(r(0xDB0C)), hookshot: has(6), rod: has(7), ocarina: has(9), bow: has(5), ballad: B(song, 2), mambo: B(song, 1), frogsong: B(song, 0), tailkey: YES(r(0xDB11)), anglerkey: YES(r(0xDB12)), facekey: YES(r(0xDB13)), birdkey: YES(r(0xDB14)),
      leaves: Math.min(5, leaf), slimekey: YES(leaf >= 6), trade: Math.min(14, r(0xDB0E)), toadstool: YES(r(0xDB0E) >= 14), bagup: YES(r(0xDB76) > 0x20) + YES(r(0xDB77) > 0x30) + YES(r(0xDB78) > 0x30), photos: bits(f[0]) + bits(f[1] & 15) };
    let n = 0; for (let k = 0; k < 8; k++) n += eq["i" + (k + 1)] = B(r(0xDB65 + k), 1);
    Object.assign(eq, hearts(r(0xDB5B) - 3, r(0xDB5C) & 3, n, 4));
    // Bumerang und Schaufel tauscht man gegeneinander, das Pulver geht aus: nie wieder zurücknehmen
    return { eq, min: { powder: has(12), bombs: has(2), shovel: has(11), boomerang: has(13), mushroom: YES(r(0xDB4B)), bowwow: YES(r(0xDB56)), tunic: YES(f[3]), shell: Number(r(0xDB0F).toString(16)) || 0 } }; },
    pr: [[0xFFF6, 2], [0xFF98, 2], [0xDBA5, 1]], ort: ([[raum, karte], [x, y], [innen]]) => (!innen ? { k: "o", x: (raum & 15) * 160 + x, y: (raum >> 4) * 128 + y - 8 } : { k: "r" + ((karte === 0xFF ? 0x2E0 : karte >= 6 && karte < 0x1A ? 0x200 : 0x100) + raum).toString(16), x, y: y - 8 }) },
  "Oracle of Seasons": { mt: "gameboyDebug", live: "r(0xC2EE) == 2", orte: 0xC600, rd: [[0xC616, 8], [0xC692, 0x35], [0xC63F, 4], [0xC700, 0x400]], dec: ([ri, m]) => {
    const r = a => m[a - 0xC692], T = t => B(r(0xC692 + (t >> 3)), t & 7), lv = (t, a, x) => (T(t) ? Math.min(x, Math.max(1, r(a))) : 0), es = r(0xC6BB), se = r(0xC6B0);
    const eq = { sword: lv(5, 0xC6AC, 2), shield: lv(1, 0xC6A9, 3), bracelet: T(0x16), flippers: T(0x2E), feather: lv(0x17, 0xC6B4, 2), satchel: T(0x19), rod: T(7), shovel: T(0x15), boomerang: lv(6, 0xC6B1, 2), slingshot: lv(0x13, 0xC6B3, 2), magnet: T(8), flute: T(0x0E),
      spring: B(se, 0), summer: B(se, 1), autumn: B(se, 2), winter: B(se, 3), ringbox: T(0x2C) ? Math.min(3, Math.max(1, r(0xC6C6))) : 0, rings: [...ri].reduce((x, y) => x + bits(y), 0) };
    let n = 0; for (let k = 0; k < 8; k++) n += eq["e" + (k + 1)] = B(es, k);
    Object.assign(eq, hearts(r(0xC6A3) / 4 - 3, r(0xC6A4) & 3, n, 4));
    const min = { bombs: T(3), ember: T(0x20), scent: T(0x21), pegasus: T(0x22), gale: T(0x23), mystery: T(0x24), gnarledkey: T(0x42), floodkey: T(0x43), dragonkey: T(0x44), starore: T(0x45), ribbon: T(0x46), banana: T(0x47), gloves: T(0x48), jmap: T(0x4B), jewel1: T(0x4C), jewel2: T(0x4D), jewel3: T(0x4E), jewel4: T(0x4F),
      redore: T(0x50), blueore: T(0x51), hardore: T(0x52), card: T(0x53), plaque: T(0x54), rustybell: T(0x4A), makuseed: T(0x36) };
    if (eq.flippers) min.plaque = 1; if (eq.boomerang === 2) ["jewel1", "jewel2", "jewel3", "jewel4", "jewels"].forEach(k => { min[k] = 1; }); if (eq.feather === 2) min.rustybell = min.piratebell = 1;
    return { eq, min }; },
    pr: [[0xCC49, 1], [0xCC4C, 1], [0xD00B, 1], [0xD00D, 1]], ort: orakel(1) },
  "Oracle of Ages": { mt: "gameboyDebug", live: "r(0xC2EE) == 2", orte: 0xC600, rd: [[0xC616, 8], [0xC69A, 0x33], [0xC615, 1], [0xC63F, 5], [0xC6D0, 0x10], [0xC700, 0x400]], dec: ([ri, m]) => {
    const r = a => m[a - 0xC69A], T = t => B(r(0xC69A + (t >> 3)), t & 7), lv = (t, a, x) => (T(t) ? Math.min(x, Math.max(1, r(a))) : 0), es = r(0xC6BF);
    const eq = { sword: lv(5, 0xC6B2, 2), shield: lv(1, 0xC6AF, 3), bracelet: lv(0x16, 0xC6B8, 2), feather: T(0x17), flippers: T(0x4A) ? 2 : T(0x2E), shovel: T(0x15), satchel: T(0x19), harp: T(0x27) ? 3 : T(0x26) ? 2 : T(0x25), shooter: T(0x0F), hook: lv(0x0A, 0xC6B6, 2), somaria: T(4), boomerang: T(6), flute: T(0x0E),
      ringbox: T(0x2C) ? Math.min(3, Math.max(1, r(0xC6CC))) : 0, rings: [...ri].reduce((x, y) => x + bits(y), 0) };
    let n = 0; for (let k = 0; k < 8; k++) n += eq["e" + (k + 1)] = B(es, k);
    Object.assign(eq, hearts(r(0xC6AB) / 4 - 3, r(0xC6AC) & 3, n, 4));
    const nut = T(0x4C), min = { bombs: T(3), ember: T(0x20), scent: T(0x21), pegasus: T(0x22), gale: T(0x23), mystery: T(0x24), gravekey: T(0x42), crownkey: T(0x43), mermaidkey: T(0x44), oldmermaid: T(0x45), libkey: T(0x46), rickyglove: T(0x48), bombflower: T(0x49), crackednut: nut, tuninut: YES(nut && r(0xC6C2) === 2),
      seedling: T(0x4D), zorascale: T(0x4E), eyeball: T(0x4F), fairypowder: T(0x51), rope: T(0x52), islandchart: T(0x54), bookseals: T(0x55), lavajuice: T(0x5A), emblem: T(0x5B), goronade: T(0x5D), potion: T(0x2F), slate: Math.min(4, r(0xC6C3)), makuseed: T(0x36) };
    if (eq.shooter) min.raft = min.rope = min.islandchart = 1; if (eq.hook) min.tuninut = min.crackednut = 1; if (eq.hook === 2) min.zoraking = 1; if (eq.bracelet === 2) min.eyeball = min.zorascale = 1;
    return { eq, min }; },
    pr: [[0xCC2D, 1], [0xCC30, 1], [0xD00B, 1], [0xD00D, 1]], ort: orakel(2) }
};
function luaFor(key, out) {
  const d = DBG[key], q = s => "[==[" + String(s).replace(/\]==\]/g, "") + "]==]";
  return ["-- Boat2Frendian: Item-Tracker (" + key.replace(/[\r\n]/g, " ") + "). Liest nur den Spielspeicher.",
    "local out = " + q(out), "local mt = emu.memType." + d.mt, "local function r(a) return emu.read(a, mt, false) end", "local n, seen, sent, fest = 0, nil, nil, nil",
    "if not io then emu.displayMessage('Boat2Frendian', 'Item-Tracker: kein Dateizugriff') end",
    "local rd = {" + d.rd.map(([a, l]) => "{" + a + "," + l + "}").join(",") + "}",
    "local pr = {" + (d.pr || []).map(([a, l]) => "{" + a + "," + l + "}").join(",") + "}",
    "local function snap(rd)", "  if not (" + d.live + ") then return nil end", "  local t = {}",
    "  for k, x in ipairs(rd) do local h = {} for i = 0, x[2] - 1 do h[#h + 1] = string.format('%02X', r(x[1] + i)) end t[k] = table.concat(h) end",
    "  return table.concat(t, '|')", "end",
    // erst melden, wenn zweimal hintereinander dasselbe gelesen wurde (kein halb geladener Spielstand)
    "emu.addEventCallback(function()", "  n = n + 1", "  if n < 120 or n % 30 ~= 0 then return end", "  local ok, v = pcall(snap, rd)", "  if not ok or not v then seen = nil return end",
    // hinter # steht die Position; sie kommt immer frisch dazu
    "  if v == seen then fest = v end", "  seen = v", "  local ok2, p = pcall(snap, pr)", "  if not fest or not io then return end", "  local w = fest .. '#' .. (ok2 and p or '')",
    "  if w ~= sent then local f = io.open(out, 'w') if f then f:write(w .. '\\n') f:close() sent = w end end", "end, emu.eventType.endFrame)", ""].join("\n");
}
function decodeDump(key, text) {
  const d = DBG[key]; if (!/\n$/.test(text)) return null; // noch nicht fertig geschrieben
  const [haupt, lage] = text.trim().split("#"), p = haupt.split("|").map(h => Buffer.from(h, "hex")); if (p.length !== d.rd.length || p.some((b, i) => b.length !== d.rd[i][1])) return null;
  const r = d.dec(p); if (r && d.orte) r.hat = teile(d.rd, p, d.orte);
  const q = (lage || "").split("|").map(h => Buffer.from(h, "hex")); if (r && d.ort && q.length === d.pr.length && q.every((b, i) => b.length === d.pr[i][1])) r.ort = d.ort(q); return r;
}

// ---------- Dolphin ----------
// Basisadressen je Disc-Kennung. Bei der Wii-Fassung von Twilight Princess (USA) hängt sie von der Disc-Version ab (Byte 0x80000007).
const TP = { GZ2E: 0x804061C0, GZ2P: 0x80408160, GZ2J: 0x80400300, RZDE0: 0x80492928, RZDE2: 0x80479F30, RZDP: 0x8047A828, RZDJ: 0x80477DB0 };
const WW = { GZLE: 0x803C4C08, GZLP: 0x803CC530 };
const parts = (a, len) => { const o = []; for (let i = 0; i < len; i += 64) o.push([a + i, Math.min(64, len - i)]); return o; };
const einzeln = L => [].concat(...L.map(([a, len]) => parts(a, len)));
// Gelesene Stücke ([Abstand vom Beginn, Länge]) wieder zu einem Spielstand zusammensetzen. Die Szene, in der man gerade ist, steht in einem eigenen Bereich und kommt erst beim Verlassen in den Spielstand
function stand(L, v, lauf) {
  const b = Buffer.alloc(Math.max(...L.map(([a, n]) => a + n))); let i = 0; L.forEach(([a, n]) => parts(a, n).forEach(([o]) => v[i++].copy(b, o)));
  const n = b[lauf.nr]; if (n < lauf.zahl) for (let k = 0; k < lauf.len; k++) b[lauf.ziel + n * lauf.len + k] |= b[lauf.von + k]; return b;
}
const TPL = [[0, 0x120], [0x1F0, 0x380], [0x7F0, 0x100], [0x958, 0x21]], TPS = { von: 0x958, nr: 0x978, ziel: 0x1F0, len: 0x20, zahl: 0x1C };
const WWL = [[0, 0x100], [0x380, 0x3A8], [0x778, 0x25]], WWS = { von: 0x778, nr: 0x79C, ziel: 0x380, len: 0x24, zahl: 0x10 };
const ab = (basis, L) => einzeln(L.map(([a, n]) => [basis + a, n]));
const mitOrten = (r, b) => { if (r) r.hat = bytes(b); return r; };
const DOL = {
  "Twilight Princess": id => {
    const t = id.slice(0, 4), rz = t === "RZDE", reads = rz ? [[0x80000007, 1], ...ab(TP.RZDE0, TPL), ...ab(TP.RZDE2, TPL)] : TP[t] ? ab(TP[t], TPL) : null, n = ab(0, TPL).length;
    return reads && { reads, dec: v => {
      if (rz) { const rev = v[0][0]; if (rev !== 0 && rev !== 2) return null; v = v.slice(rev ? 1 + n : 1, rev ? 1 + 2 * n : 1 + n); }
      const b = stand(TPL, v, TPS); return mitOrten(tp(b), b); } };
  },
  "The Wind Waker": id => { const a = WW[id.slice(0, 4)]; return a && { reads: ab(a, WWL), dec: v => { const b = stand(WWL, v, WWS); return mitOrten(ww(b), b); } }; },
  "Skyward Sword": id => (id.slice(0, 4) === "SOUE" ? { reads: [...parts(0x805A9BD8, 0x80), ...parts(0x805116F4, 0x3FC)], dec: v => ss(Buffer.concat(v.slice(0, 2)), Buffer.concat(v.slice(2))) } : null)
};
function tp(m) {
  const max = m.readUInt16BE(0); if (max < 15 || max > 100) return null; // kein Spielstand geladen
  const G = n => B(m.readUInt32BE(0xCC + (n >> 5) * 4), n & 31), it = m.subarray(0x9C, 0x9C + 24), full = (a, b) => [...it.subarray(a, b)].filter(x => x !== 255 && x !== 0).length, cr = m[0x109], mi = bits(m[0x10A] & 15);
  let bugs = 0; for (let n = 0xC0; n < 0xD8; n++) bugs += G(n);
  const eq = { shield: G(0x2C) ? 2 : YES(G(0x2A) || G(0x2B)), zarmor: G(0x31), marmor: G(0x30), boots: G(0x45), slingshot: G(0x4B), lantern: G(0x48), rod: G(0x4A), earring: G(0x3D), galeboom: G(0x40), bow: G(0x43) ? 1 + G(0x55) + G(0x56) : 0, hawkeye: G(0x3E), bombs: Math.min(3, full(15, 18)),
    clawshot: G(0x47) ? 2 : G(0x44), spinner: G(0x41), ballchain: G(0x42), flute: G(0x84), bottle: Math.min(4, full(11, 15)), forest1: B(cr, 0), fire2: B(cr, 1), water3: B(cr, 2), mirror: mi, bugs, souls: Math.min(60, m[0x10C]) };
  const sword = G(0x49) ? 4 : G(0x29) ? 3 : G(0x28) ? 2 : G(0x3F), min = { sword, dominion: G(0x4C) ? 2 : G(0x46), wallet: Math.min(2, m[0x19]), crystal: YES(sword >= 3), gorons: G(0x43), memo: G(0x90), letter: G(0x80), bombbig: YES(G(0x4F) || G(0x50)) };
  const hc = eq.forest1 + eq.fire2 + eq.water3 + mi + YES(sword >= 4); Object.assign(eq, max - 15 - hc * 5 >= 0 && max - 15 - hc * 5 <= 45 ? { hc, hp: max - 15 - hc * 5 } : {});
  return { eq, min };
}
function ww(m) {
  const max = m.readUInt16BE(0); if (max < 12 || max > 80) return null;
  const it = [...m.subarray(0x3C, 0x3C + 21)], has = n => YES(it.includes(n)), c = m.subarray(0xB4), tact = c[9], sy = c[11], sword = 32 - Math.clz32(c[0] & 15);
  const eq = { shield: 32 - Math.clz32(c[1] & 3), bracelet: B(c[2], 0), charm: B(c[4], 0), telescope: has(0x20), tuner: has(0x21), wand: has(0x22), sail: has(0x78), picto: has(0x26) ? 2 : has(0x23), bag1: has(0x24), bag2: has(0x2C), bag3: has(0x30), grapple: has(0x25), leaf: has(0x34), ironboots: has(0x29), marmor: has(0x2A), boomerang: has(0x2D),
    bombs: has(0x31), bow: has(0x36) ? 3 : has(0x35) ? 2 : has(0x27), hammer: has(0x33), hookshot: has(0x2F), bottle: it.filter(x => x >= 0x50 && x <= 0x59).length, songwind: B(tact, 0), songstorm: B(tact, 1), songcmd: B(tact, 2), songearth: B(tact, 3), songaria: B(tact, 4), songpass: B(tact, 5),
    pearl3: B(sy, 0), pearl1: B(sy, 1), pearl2: B(sy, 2), triforce: bits(c[10]), wallet: Math.min(2, m[0x12]), magic: m[0x13] >= 32 ? 2 : YES(m[0x13]), quiver: m[0x6F] >= 99 ? 2 : YES(m[0x6F] >= 60), bombbag: m[0x70] >= 99 ? 2 : YES(m[0x70] >= 60) };
  const min = { sword, tower: YES(sword >= 2 || eq.songcmd), medli: YES(sword >= 3 || eq.shield >= 2), makar: YES(sword >= 4 || eq.hookshot), joy: Math.min(40, m[0x9C + 7]), crests: Math.min(10, m[0x9C + 3]) };
  Object.assign(eq, hearts(Math.floor(max / 4) - 3, max & 3, eq.pearl1 + eq.pearl2 + YES(sword >= 2) + eq.hammer + YES(sword >= 3) + YES(sword >= 4), 4));
  return { eq, min };
}
function ss(f, t) {
  const V = id => { const i = t[id * 2], sm = t[id * 2 + 1]; return i >= 0x40 ? 0 : ((2 << (sm & 15)) - 1) & (f.readUInt16BE(i * 2) >> (sm >> 4)); }, y = id => YES(V(id)), top = a => a.reduce((r, id, k) => (V(id) ? k + 1 : r), 0);
  // Prüfung, ob die Tabelle wirklich da ist: Einträge der 12 Insekten zeigen in den gültigen Bereich
  for (let id = 141; id <= 152; id++) if (t[id * 2] >= 0x40) return null;
  let bugs = 0; for (let id = 141; id <= 152; id++) bugs += y(id); let tr = 0; for (let id = 163; id <= 176 && tr < 16; id++) tr += y(id);
  const sw = V(14) ? 6 : V(13) ? 5 : V(9) ? 4 : V(12) ? 3 : V(11) ? 2 : V(10) ? 1 : 0;
  const eq = { slingshot: top([52, 105]), beetle: top([53, 75, 76, 77]), bombs: y(92), bellows: y(49), whip: y(137), bow: top([19, 90, 91]), clawshot: y(20), net: top([71, 140]), harp: y(16), mitts: YES(V(56) || V(99)), goldmitts: y(99), cloth: y(15), earrings: y(138), scale: y(68),
    song1: y(186), song2: y(187), song3: y(188), song4: y(189), songhero: y(190) + y(191) + y(192) + y(193), tablets: y(177) + y(178) + y(179), stonetrial: y(180), triforce: y(95) + y(96) + y(97), wallet: top([108, 109, 110, 111]), bugs };
  return { eq, min: { sword: sw, shield: y(125) ? 4 : 0, pouch: y(112), rattle: y(160), treasures: tr, t1: YES(sw >= 3 || eq.mitts), t2: YES(eq.bellows || eq.harp), t3: eq.harp, flame1: YES(sw >= 3), flame2: YES(sw >= 4), flame3: YES(sw >= 5) } };
}

// ---------- Beobachter: on({eq, min, orte}) bei jeder Änderung; L: Fundorte mit ihren Stellen, siehe orte() ----------
const key = o => JSON.stringify(o);
function poll(ms, fn, on) {
  let last = "", busy = false; const go = async () => { if (busy) return; busy = true; try { const r = await fn(); if (r && key(r) !== last) { last = key(r); on(r); } } catch (e) { /* Datei wird gerade geschrieben: beim nächsten Mal */ } busy = false; };
  const t = setInterval(go, ms); go(); return () => clearInterval(t);
}
function newest(dir, re) {
  let best = null; let names = []; try { names = fs.readdirSync(dir); } catch (e) { return null; }
  for (const n of names) { if (!re.test(n)) continue; const f = path.join(dir, n), t = fs.statSync(f).mtimeMs; if (!best || t > best.t) best = { f, t }; }
  return best && best.f;
}
// Neuester Spielstand; ab: nur, wenn er nach diesem Zeitpunkt geschrieben wurde
const liesShip = (dir, kind, L, ab) => { const f = newest(dir, kind === "soh" ? /^file[1-3]\.sav$/i : /^file\d\.json$/i); return f && !(ab && fs.statSync(f).mtimeMs < ab) ? orte((kind === "soh" ? oot : mm)(JSON.parse(fs.readFileSync(f, "utf8"))), L) : null; };
const watchShip = (dir, kind, on, L) => poll(1500, () => liesShip(dir, kind, L), on);
const watchTmc = (file, on, L) => poll(1500, () => { const f = typeof file === "function" ? file() : file; return f && fs.existsSync(f) ? orte(tmc(fs.readFileSync(f)), L) : null; }, on);
const watchDump = (file, k, on, L) => poll(500, () => (fs.existsSync(file) ? orte(decodeDump(k, fs.readFileSync(file, "utf8")), L) : null), on);
function watchDolphin(exe, pid, title, id, on, log, L) {
  const d = DOL[title] && DOL[title](id); if (!d) return null;
  let ch, buf = "", seen = "", sent = "", stop = false;
  try { ch = spawn(exe, ["dolphin", String(pid), id.slice(0, 4), d.reads.map(r => r[0].toString(16) + ":" + r[1]).join(","), "500"], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { log("memwatch startet nicht: " + e.message); return null; }
  ch.on("error", e => log("memwatch: " + e.message)); ch.stderr.on("data", () => {});
  ch.stdout.on("data", x => { buf += x; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (stop) return;
    if (!l.startsWith("V ")) { if (/^(ERR|ID)/.test(l)) log("memwatch: " + l); continue; }
    let r = null; try { r = orte(d.dec(l.slice(2).split("|").map(h => Buffer.from(h, "hex"))), L); } catch (e) {}
    const k = r ? key(r) : ""; if (k && k === seen && k !== sent) { sent = k; on(r); } seen = k; } });
  return () => { stop = true; try { ch.kill(); } catch (e) {} };
}

module.exports = { TP, WW, oot, mm, tmc, DBG, DOL, luaFor, decodeDump, liesShip, watchShip, watchTmc, watchDump, watchDolphin, _test: { tp, ww, ss, orte, tmcSlot } };
