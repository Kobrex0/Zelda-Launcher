// Ersteinrichtung: Ordnerwahl, Neustart, bestehende Installation bleibt unberührt; unter Windows auch die Desktop-Verknüpfung (WIN: Aufruf mit Repo-Ordner als Argument)
const { _electron } = require("playwright"), fs = require("fs"), path = require("path"), os = require("os"), cp = require("child_process"), assert = require("assert");
const WIN = process.platform === "win32", R = process.argv[2] || "/home/user/zelda-launcher", EXE = require(path.join(R, "node_modules/electron"));
const B = WIN ? path.join(os.tmpdir(), "b2f-erst") : "/tmp/t/home-erst"; fs.rmSync(B, { recursive: true, force: true }); fs.mkdirSync(B, { recursive: true });
const sl = ms => new Promise(r => setTimeout(r, ms)); let bad = 0; const T = async (n, f) => { try { await f(); console.log("ok   " + n); } catch (e) { bad++; console.log("FAIL " + n + "\n     " + String(e.stack || e).slice(0, 600)); } };
const until = async (f, ms = 30000) => { for (let t = Date.now(); Date.now() - t < ms;) { try { if (await f()) return; } catch (e) {} await sl(150); } throw new Error("Zeit um: " + f); };
let nr = 0;
function heim() {
  const H = path.join(B, "h" + ++nr), env = { ...process.env, HOME: H, XDG_CONFIG_HOME: path.join(H, ".config") }; delete env.ZL_KEINE_ERSTEINRICHTUNG;
  const data = WIN ? path.join(H, "data") : path.join(H, ".config/The Legend of Zelda Launcher"); fs.mkdirSync(H, { recursive: true });
  return { H, env, data, cfg: path.join(data, "config.json"), docs: WIN ? null : path.join(H, "Documents"), args: ["--no-sandbox"].concat(WIN ? ["--user-data-dir=" + data] : [], [R]) };
}
const lauf = async (h) => { if (h.docs) { fs.mkdirSync(h.docs, { recursive: true }); fs.mkdirSync(path.join(h.H, ".config"), { recursive: true }); fs.writeFileSync(path.join(h.H, ".config/user-dirs.dirs"), 'XDG_DOCUMENTS_DIR="$HOME/Documents"\nXDG_DESKTOP_DIR="$HOME/Desktop"\n'); }
  const app = await _electron.launch({ executablePath: EXE, args: h.args, env: h.env }), p = await app.firstWindow(); p.on("pageerror", e => { bad++; console.log("PAGEERR", e.message); }); await p.waitForLoadState(); return { app, p }; };
const wahl = (app, d) => app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => d ? { canceled: false, filePaths: [d] } : { canceled: true, filePaths: [] }; }, d);
const pfad = p => p.textContent("#path"), erst = p => p.evaluate(() => typeof erst !== "undefined");
// Den vom Launcher selbst neu gestarteten Prozess beenden
const weg = h => { if (WIN) { try { cp.execSync("taskkill /F /IM electron.exe", { stdio: "ignore" }); } catch (e) {} return; }
  for (const n of fs.readdirSync("/proc")) if (/^\d+$/.test(n)) try { if (fs.readFileSync("/proc/" + n + "/environ", "utf8").split("\0").includes("HOME=" + h.H) && /electron/.test(fs.readFileSync("/proc/" + n + "/cmdline", "utf8"))) process.kill(+n, "SIGKILL"); } catch (e) {} };
const klick = (p, s) => p.click(s).catch(() => {});
(async () => {
  await T("Eigener Ordner: Vorschläge, Abbrechen, Standard, Neustart, alles liegt dort", async () => {
    const h = heim(), { app, p } = await lauf(h); assert(await erst(p)); const std = await pfad(p); if (h.docs) assert.equal(std, path.join(h.docs, "Boat2Frendian"));
    if (process.env.BILD) await p.screenshot({ path: process.env.BILD });
    assert(!fs.existsSync(h.cfg), "schon gespeichert"); if (h.docs) assert.deepEqual(fs.readdirSync(h.docs), [], "Ordner zu früh angelegt");
    await wahl(app, null); await p.click("#pick"); await sl(200); assert.equal(await pfad(p), std);
    const voll = path.join(h.H, "Voll"), leer = path.join(h.H, "Leer"), alt = path.join(h.H, "Alt"); [voll, leer, path.join(alt, "Resourcen/Saves/X")].forEach(d => fs.mkdirSync(d, { recursive: true })); fs.writeFileSync(path.join(voll, "x"), "1"); fs.writeFileSync(path.join(alt, "Resourcen/Saves/X/s.sav"), "stand");
    for (const [d, soll] of [[voll, path.join(voll, "Boat2Frendian")], [leer, leer], [alt, alt]]) { await wahl(app, d); await p.click("#pick"); await until(async () => await pfad(p) === soll); }
    assert(/schon Daten/.test(await p.textContent("#note"))); await p.click("#std"); await until(async () => await pfad(p) === std);
    await wahl(app, path.dirname(EXE)); await p.click("#pick"); await sl(300); await p.click("#next"); await until(async () => /Ordner des Programms/.test(await p.textContent("#e1")));
    await wahl(app, alt); await p.click("#pick"); await until(async () => await pfad(p) === alt); await p.click("#next");
    if (WIN) { await p.waitForSelector("#s2:not([hidden])"); if (process.env.BILD) await p.screenshot({ path: process.env.BILD.replace(".png", "2.png") }); await klick(p, "#no"); }
    await until(() => JSON.parse(fs.readFileSync(h.cfg, "utf8")).root === alt); await until(() => fs.existsSync(path.join(alt, "Resourcen/Cover"))); // legt erst der neu gestartete Launcher an
    if (WIN) assert(!fs.existsSync(path.join(os.homedir(), "Desktop/Boat2Frendian.lnk")), "Nein, trotzdem angelegt");
    await sl(1500); weg(h); await sl(800); assert.equal(fs.readFileSync(path.join(alt, "Resourcen/Saves/X/s.sav"), "utf8"), "stand");
    const b = await lauf(h); assert(!(await erst(b.p)), "zweiter Start fragt nochmal"); await b.p.waitForFunction(() => typeof D !== "undefined" && D && D.dirs); const L = await b.p.evaluate(() => D.dirs.map(d => [d.k, d.path, d.custom]));
    L.forEach(([k, d, c]) => assert(d.startsWith(alt + path.sep) && !c, k + " " + d)); await b.app.close(); if (h.docs) assert.deepEqual(fs.readdirSync(h.docs), []); });
  await T("Standard-Ordner: nichts Besonderes gespeichert, Emulatoren wie bisher", async () => {
    if (WIN) return; const h = heim(), { p } = await lauf(h); await klick(p, "#next"); await until(() => fs.existsSync(h.cfg)); await until(() => fs.existsSync(path.join(h.docs, "Boat2Frendian/Resourcen/Cover"))); assert.equal(JSON.parse(fs.readFileSync(h.cfg, "utf8")).root, undefined);
    await sl(1500); weg(h); await sl(800); const b = await lauf(h); await b.p.waitForFunction(() => typeof D !== "undefined" && D && D.dirs); assert.equal(await b.p.evaluate(() => D.dirs.find(d => d.k === "emus").path), path.join(h.data, "emulators")); await b.app.close(); });
  await T("Fenster geschlossen: nichts gespeichert, kommt beim nächsten Mal wieder", async () => { const h = heim(); let x = await lauf(h); await x.app.close(); assert(!fs.existsSync(h.cfg)); x = await lauf(h); assert(await erst(x.p)); await x.app.close(); });
  await T("Bestehende Installation (auch mit kaputter Einstellungsdatei): keine Einrichtung", async () => {
    for (const [f, t] of [["config.json", "{}"], ["config.json", "kaputt"], ["ui-state.json", "{}"]]) { const h = heim(); fs.mkdirSync(h.data, { recursive: true }); fs.writeFileSync(path.join(h.data, f), t); const { app, p } = await lauf(h); assert(!(await erst(p)), f + " " + t); await app.close(); } });
  if (WIN) await T("Windows: Verknüpfung anlegen, danach wird sie erkannt (auch umbenannt), veraltete wird ersetzt", async () => {
    const lnk = path.join(os.homedir(), "Desktop", "Boat2Frendian.lnk"), ziel = () => cp.execFileSync("powershell", ["-NoProfile", "-Command", "(New-Object -ComObject WScript.Shell).CreateShortcut('" + lnk + "').TargetPath"]).toString().trim().toLowerCase();
    const gang = async frage => { const h = heim(), { app, p } = await lauf(h); const d = path.join(h.H, "D"); fs.mkdirSync(d); await wahl(app, d); await p.click("#pick"); await until(async () => await pfad(p) === d); await klick(p, "#next"); if (frage) { await p.waitForSelector("#s2:not([hidden])"); await klick(p, "#yes"); } await until(() => fs.existsSync(h.cfg)); await until(() => fs.existsSync(path.join(d, "Resourcen/Cover"))); weg(h); await sl(800); };
    cp.execFileSync("powershell", ["-NoProfile", "-Command", "$l=(New-Object -ComObject WScript.Shell).CreateShortcut('" + lnk + "'); $l.TargetPath='C:\\Windows\\notepad.exe'; $l.Save()"]);
    await gang(true); assert.equal(ziel(), EXE.toLowerCase()); await gang(false); fs.renameSync(lnk, lnk.replace("Boat2Frendian", "Zelda")); await gang(false); fs.unlinkSync(lnk.replace("Boat2Frendian", "Zelda")); });
  console.log(bad ? bad + " FAIL" : "alles ok"); process.exit(bad ? 1 : 0);
})();
