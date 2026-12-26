/* Achievements (RetroAchievements): Karte auf der Spielseite, Liste und Konto in den Einstellungen. Logik in achievements.js */
(function () {
  var LISTS = {}, msg = function (e) { return String(e.message || e).replace(/^.*Error: /, ""); }, SITE = "https://retroachievements.org";
  function settings() { $("settings").click(); var t = document.querySelector('.set-tab[data-cat="erfolge"]'); if (t) t.click(); }
  function redraw(g) { if (view === "game" && curGame === g) drawGame(g); }

  /* ---------- Spielseite ---------- */
  var orig = drawGame;
  drawGame = function (g) {
    orig(g); var grid = document.querySelector("#gvsec .lgrid"); if (!grid) return;
    var c = card("trophy", "Achievements"), m = st.rmode && st.rmode[g.t]; c.classList.add("rcard", "achcard"); grid.appendChild(c);
    api.achInfo(g.t).then(function (i) { if (c.isConnected) fill(c, g, i, m); }).catch(function (e) { c.appendChild(el("p", "note", msg(e))); });
  };
  function fill(c, g, i, m) {
    if (!i.has) { c.appendChild(el("p", "note", "Für dieses Spiel gibt es keine.")); return; }
    if (i.custom) { c.appendChild(el("p", "note", "Geht nur mit dem Standard-Programm, nicht mit einem eigenen.")); return; }
    if (m === "mods" && g.t === "Twilight Princess") { c.appendChild(el("p", "note", "Mit Mods läuft Dusklight. Das hat eigene Achievements und braucht dafür kein Konto. Ein- und ausschalten kannst du sie in den Einstellungen.")); return; }
    if (m === "rando" || m === "ap" || m === "mods") { c.appendChild(el("p", "note", "Gibt es nur im normalen Spiel.")); return; }
    if (!i.user) { c.appendChild(el("p", null, "Fans haben für dieses Spiel Achievements gemacht. Dafür brauchst du ein kostenloses Konto bei RetroAchievements.")); var r = el("div", "row"), a = btn("key", "Anmelden", "sm", settings); a.dataset.k = "ach-login"; r.appendChild(a); c.appendChild(r); return; }
    var l = el("label", "modown"), cb = el("input"); cb.type = "checkbox"; cb.dataset.k = "ach-on"; cb.checked = i.on && i.game; cb.disabled = !i.on || !!RUN[g.t];
    cb.onchange = async function () { try { await api.achGame(g.t, cb.checked); } catch (e) { toast(msg(e)); } redraw(g); };
    l.appendChild(cb); l.appendChild(el("span", null, "Mit Achievements spielen")); c.appendChild(l);
    if (!i.on) { c.appendChild(el("p", "note", "In den Einstellungen sind Achievements für alle Spiele aus.")); return; }
    if (i.retro) c.appendChild(el("p", "note", (i.port ? "Damit läuft das Original in RetroArch statt des PC-Ports, mit eigenem Spielstand, der neu anfängt." : "Damit läuft das Spiel in RetroArch, mit eigenem Spielstand. Beim ersten Mal wird dein bisheriger kopiert.") + " Den Item-Tracker hakst du dann selbst ab."));
    if (!i.game) return;
    g.slots.forEach(function (s, n) {
      var k = g.t + "#" + n; if (!D.cfg.files[k]) return; var p = el("p", null, (s.l ? s.l + ": " : "") + "Wird geladen …"), row = el("div", "row"); c.appendChild(p); c.appendChild(row);
      api.achList(g.t, n, !!LISTS[k + "!"]).then(function (r) { delete LISTS[k + "!"]; if (!c.isConnected) return; var L = r && r.list;
        if (!L) { p.textContent = (s.l ? s.l + ": " : "") + (r && r.id === 0 ? "RetroAchievements kennt diese Fassung der Spieldatei nicht. Das Spiel startet ohne Achievements." + (r.other ? " Mit „" + r.other + "“ geht es." : " Meistens passt die amerikanische.") : r && r.why || "Ob deine Fassung passt, zeigt Dolphin beim Start."); return; }
        p.textContent = (s.l ? s.l + ": " : "") + L.filter(function (x) { return x.done; }).length + " von " + L.length + " geschafft"; if (r.us === false) c.appendChild(el("p", "note", "Sicher passt nur die amerikanische Fassung. Ob deine auch geht, zeigt Dolphin beim Start.")); if (!L.length) return;
        var b = btn("trophy", "Alle ansehen", "sm", function () { show_(g, s, L, r.id, b); }); b.dataset.k = "ach-list-" + n; row.appendChild(b);
      }).catch(function (e) { if (c.isConnected) p.textContent = msg(e); });
    });
  }
  // Nach dem Spielen den Stand neu holen
  api.onRun(function (d) { var g = ALL.find(function (x) { return x.t === d.title; }); if (d.on || !g) return; g.slots.forEach(function (s, n) { LISTS[g.t + "#" + n + "!"] = 1; }); });
  function show_(g, s, L, id, from) {
    if (document.querySelector(".zlvdlg")) return;
    var bg = el("div", "zlvdlg"), box = el("div", "zlvbox achdlg"); bg.setAttribute("role", "dialog"); bg.setAttribute("aria-modal", "true"); bg.setAttribute("aria-label", "Achievements"); box.style.maxHeight = "88vh"; box.style.overflowY = "auto";
    box.appendChild(el("h2", null, "Achievements: " + (s.l || g.t))); var row = el("div", "row"), x = btn("x", "Schließen", "sm", close); row.appendChild(x); row.appendChild(btn("external", "Im Browser", "sm", function () { api.open(SITE + "/game/" + id); })); box.appendChild(row);
    L.slice().sort(function (a, b) { return a.done - b.done; }).forEach(function (a) { var r = el("div", "achrow" + (a.done ? " done" : "")); r.tabIndex = 0; r.innerHTML = ic(a.done ? "check" : "trophy", "s18"); var t = el("div"); t.appendChild(el("b", null, a.title)); t.appendChild(el("span", null, a.text)); r.appendChild(t); r.appendChild(el("span", "achp", a.points + " P")); box.appendChild(r); });
    var V = { close: close }; function key(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }
    function close() { document.removeEventListener("keydown", key, true); bg.remove(); if (window.__vdlg === V) window.__vdlg = null; if (from && from.isConnected) from.focus(); }
    document.addEventListener("keydown", key, true); window.__vdlg = V; bg.onclick = function (e) { if (e.target === bg) close(); }; bg.appendChild(box); document.body.appendChild(bg); x.focus();
  }

  /* ---------- Einstellungen ---------- */
  var on = $("achOn"), box = $("achBox");
  function acc(s) {
    on.checked = s.on; box.innerHTML = "";
    if (s.user) { box.appendChild(el("p", null, "Angemeldet als " + s.user)); var r = el("div", "row"); r.appendChild(btn("external", "Mein Profil", "sm", function () { api.open(SITE + "/user/" + encodeURIComponent(s.user)); })); r.appendChild(btn("x", "Abmelden", "sm", function () { run(api.achLogout()); })); box.appendChild(r); return; }
    var f = el("form", "achform"), u = el("input"), p = el("input"), b = btn("key", "Anmelden", "sm go"), e = el("p", "note"); u.type = "text"; u.placeholder = "Name bei RetroAchievements"; u.autocomplete = "off"; p.type = "password"; p.placeholder = "Passwort"; [u, p].forEach(function (x) { x.setAttribute("aria-label", x.placeholder); f.appendChild(x); });
    b.type = "submit"; f.appendChild(b); f.appendChild(btn("external", "Konto erstellen", "sm", function () { api.open(SITE + "/createaccount.php"); })); e.setAttribute("role", "alert");
    f.onsubmit = async function (ev) { ev.preventDefault(); b.disabled = true; e.textContent = ""; try { await run(api.achLogin(u.value, p.value), true); toast("Angemeldet bei RetroAchievements."); } catch (x) { e.textContent = msg(x); } b.disabled = false; };
    box.appendChild(f); box.appendChild(e); box.appendChild(el("p", "note", "Dein Passwort geht nur an RetroAchievements und wird nicht gespeichert."));
  }
  async function run(p, up) { try { acc(await p); LISTS = {}; if (view === "game" && curGame) drawGame(curGame); } catch (e) { if (up) throw e; toast(msg(e)); } }
  on.onchange = function () { run(api.achState(on.checked)); };
  run(api.achState());
})();
