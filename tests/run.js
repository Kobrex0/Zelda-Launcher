// Ein Befehl für alle Tests: npm test [bereich …] [namensteil …]
// Bereiche: grund mods archipelago randomizer online tracker. Die Testskripte und ihre Liste (tests-grund/alles-liste.txt)
// liegen im Projektordner (ZL_TESTS). Ausgabe: eine Zeile, wenn alles läuft, sonst nur die Fehler. Protokolle: /tmp/zltest/
const fs = require("fs"), path = require("path"), cp = require("child_process");
const REPO = path.resolve(__dirname, ".."), P = process.env.ZL_TESTS || "/mnt/project-files/zelda-launcher", FEST = "/home/user/zelda-launcher";
const AREAS = ["grund", "mods", "archipelago", "randomizer", "online", "tracker"], LOGS = "/tmp/zltest", MM = process.env.MM || "/tmp/mm.n64";
// Bekannte Fehler: diese Zeile zählt nicht (Name des Laufs -> Muster der Fehlerzeile)
const BEKANNT = {}, BEKANNT_MAX = {};
const die = m => { console.log(m); process.exit(2); };
const sh = (cmd, cwd) => { try { cp.execSync(cmd, { cwd, stdio: "pipe", maxBuffer: 1 << 26 }); } catch (e) { die("Aufbau fehlgeschlagen: " + cmd + "\n" + String(e.stderr || e.stdout).slice(-600)); } };

const area = (dir, f) => dir === "/tmp/t/a" || f === "orakel.js" ? "grund" : dir === "/tmp/t/m" ? "mods" : dir === "/tmp/ap" ? "archipelago" :
  dir.startsWith("/tmp/lab") ? "randomizer" : /^(tr|karte|orte|lua|live|lage|neuauflage|quest|questtexte)\.js$/.test(f) ? "tracker" : "online";

if (!fs.existsSync(P + "/tests-grund/alles-liste.txt")) die("Testskripte fehlen: " + P + " (ZL_TESTS setzen)");
const runs = fs.readFileSync(P + "/tests-grund/alles-liste.txt", "utf8").split("\n").map(l => /^(.*?)sh \S+ (\S+) (\S+)(.*)$/.exec(l.trim())).filter(Boolean).map(m => {
  const env = {}; m[1].trim().split(/\s+/).filter(Boolean).forEach(x => { const [k, v] = x.split("="); env[k] = v; });
  const args = m[4].trim().split(/\s+/).filter(Boolean), dir = m[2], file = m[3];
  return { env, dir, file, args, area: area(dir, file), name: [dir.replace("/tmp/", ""), file, ...args, env.PART].filter(Boolean).join(" ") };
});
const want = process.argv.slice(2), wa = want.filter(x => AREAS.includes(x)), wn = want.filter(x => !AREAS.includes(x));
let todo = runs.filter(r => (!wa.length || wa.includes(r.area)) && (!wn.length || wn.some(n => r.name.includes(n))));
if (!todo.length) die("Kein Test passt. Bereiche: " + AREAS.join(" "));

// Aufbau (nur was fehlt)
if (REPO !== FEST) { if (!fs.existsSync(FEST)) { fs.mkdirSync(path.dirname(FEST), { recursive: true }); fs.symlinkSync(REPO, FEST); } else if (fs.realpathSync(FEST) !== REPO) die("Die Tests erwarten das Repo in " + FEST); }
if (!fs.existsSync(REPO + "/node_modules/playwright") && !cp.execSync("npm root -g").toString().trim()) die("Playwright fehlt");
if (!fs.existsSync(REPO + "/node_modules/electron")) sh("npm ci", REPO);
if (!fs.existsSync(REPO + "/node_modules/electron/dist/electron")) sh("node node_modules/electron/install.js", REPO);
fs.chmodSync(REPO + "/node_modules/7zip-bin/linux/x64/7za", 0o755);
for (const d of ["/tmp/t/a", "/tmp/t/m", "/tmp/mt", "/tmp/ap", "/tmp/lab/t", "/tmp/ws", LOGS]) fs.mkdirSync(d, { recursive: true });
if (!["ws", "aedes", "websocket-stream", "fengari"].every(m => fs.existsSync("/tmp/ws/node_modules/" + m))) sh("npm i ws aedes websocket-stream fengari", "/tmp/ws");
if (!fs.existsSync("/tmp/t/node_modules")) fs.symlinkSync("/tmp/ws/node_modules", "/tmp/t/node_modules");
const copy = (from, to, re = /./) => { for (const f of fs.readdirSync(P + "/" + from)) if (re.test(f) && fs.statSync(P + "/" + from + "/" + f).isFile()) fs.copyFileSync(P + "/" + from + "/" + f, to + "/" + f); };
copy("tests-tracker", "/tmp/t"); for (const d of ["tests-online", "tests-online/raum-oberflaeche", "tests-online/koop-masken", "tests-online/koop-randomizer"]) copy(d, "/tmp/t", /\.js$/);
copy("tests-online/raum-zuruecksetzen", "/tmp/t", /^z.*\.js$/); copy("tests-grund", "/tmp/t", /^orakel\.js$/); copy("tests-grund", "/tmp/t/a", /^(t|konsole|konsole-helfer|controller|anleitung|bibliothek|update|erststart)\.js$/);
copy("tests-mods", "/tmp/t/m"); copy("tests-archipelago", "/tmp/ap"); copy("tests-randomizer", "/tmp/lab/t"); copy("tests-randomizer", "/tmp/lab", /^broker\.js$/);
if (todo.some(r => r.area === "randomizer") && !fs.existsSync("/tmp/lab/v/lib")) sh("python3 -m venv /tmp/lab/v && /tmp/lab/v/bin/pip install -q lupa");

if (todo.some(r => r.area === "mods") && !["/usr/bin/bsdtar", "/usr/bin/xdelta3"].every(f => fs.existsSync(f))) sh("apt-get install -y -q libarchive-tools xdelta3 || (apt-get update -q && apt-get install -y -q libarchive-tools xdelta3)");

// Was ohne Zusatzdateien nicht geht, wird übersprungen
const skip = {}, weg = (why, f) => { const n = todo.filter(f); if (n.length) { skip[why] = n.length; todo = todo.filter(r => !f(r)); } };
if (!fs.existsSync(MM)) weg("Majora-ROM fehlt", r => /^(om|om2|mm)\.js$/.test(r.file));
if (!fs.existsSync("/home/user/packs")) weg("Kartenpakete fehlen, siehe tests-tracker/netz.sh", r => /^(tr|karte|orte|lage|neuauflage)\.js$/.test(r.file));
else if (todo.some(r => r.file === "tr.js") && !fs.existsSync("/tmp/t/netz")) sh("sh /tmp/t/netz.sh");

const NODE_PATH = [REPO + "/node_modules", cp.execSync("npm root -g").toString().trim(), "/tmp/ws/node_modules"].join(":");
let broker; if (todo.some(r => r.area === "randomizer")) broker = cp.spawn("node", ["broker.js"], { cwd: "/tmp/lab", env: { ...process.env, NODE_PATH }, stdio: "ignore" });

const run = r => new Promise(done => {
  const log = LOGS + "/" + r.name.replace(/[ /]/g, "_") + ".log", out = fs.openSync(log, "w");
  const c = cp.spawn("xvfb-run", ["-a", "node", r.file, ...r.args], { cwd: r.dir, env: { ...process.env, NODE_PATH, MM, ZL_KEINE_ERSTEINRICHTUNG: "1", ...r.env }, stdio: ["ignore", out, out], detached: true });
  let spaet = false; const t = setTimeout(() => { spaet = true; try { process.kill(-c.pid, "SIGKILL"); } catch (e) {} }, 300000);
  c.on("close", code => {
    clearTimeout(t); fs.closeSync(out);
    const zeilen = fs.readFileSync(log, "utf8").split("\n"); let f = zeilen.filter(z => /FAIL|FEHLER|PAGEERR/.test(z));
    const bekannt = BEKANNT[r.name] && f.length && f.length <= BEKANNT_MAX[r.name] && f.every(z => BEKANNT[r.name].test(z)) && !spaet;
    if (bekannt) return done({ r, ok: true });
    if (!code && !f.length && !spaet) return done({ r, ok: true });
    if (!f.length) f = zeilen.filter(Boolean).slice(-5);
    done({ r, ok: false, text: "FEHLER " + r.name + (spaet ? " (Zeitlimit)" : " (exit " + code + ")") + "  " + log + "\n" + f.slice(0, 8).map(z => "  " + z.trim().slice(0, 200)).join("\n") });
  });
});

(async () => {
  const start = Date.now(), q = [...todo], res = [];
  await Promise.all(Array.from({ length: +process.env.ZL_JOBS || 4 }, async () => { while (q.length) res.push(await run(q.shift())); }));
  if (broker) broker.kill();
  const bad = res.filter(x => !x.ok), rest = Object.entries(skip).map(([w, n]) => n + " übersprungen: " + w).join("; "), s = Math.round((Date.now() - start) / 1000);
  bad.forEach(x => console.log(x.text));
  console.log((bad.length ? bad.length + " von " + res.length + " Läufen fehlgeschlagen" : "alle Tests ok (" + res.length + " Läufe)") + ", " + s + " s" + (rest ? " | " + rest : ""));
  process.exit(bad.length ? 1 : 0);
})();
