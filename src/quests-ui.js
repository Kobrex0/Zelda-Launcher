/* Quest-Helfer: Karte auf der Spielseite und das Fenster mit den Quests. Alles ist verdeckt, bis man es selbst aufdeckt. */
(function () {
  var INFO = {}, forD = null, forT = null, seq = 0, OFFEN = null; // OFFEN: { name, setz(stand, live) } das gerade offene Fenster
  function err(e) { toast(String(e && e.message || e).replace(/^.*Error: /, "")); }
  async function load(g) { var n = ++seq, i = null; try { i = await api.questInfo(g.t, g.emu); } catch (e) { console.error(e); } INFO[g.t] = i; if (n === seq && view === "game" && curGame === g) drawGame(g); }
  var orig = drawGame;
  drawGame = function (g) {
    orig(g); if (forD !== D || forT !== g.t) { forD = D; forT = g.t; load(g); }
    var I = INFO[g.t], grid = document.querySelector("#gvsec .lgrid"), m = st.rmode && st.rmode[g.t]; if (!I || !grid || m === "rando" || m === "ap") return; // dort liegt alles woanders
    var t = grid.querySelector(".trackcard"); grid.insertBefore(questCard(g, I), t ? t.nextSibling : grid.firstChild);
  };
  var LEISE = { mesen: 1, azahar: 1 }; // dort öffnet sich zum Mitlesen ein Fenster bzw. wird eine Einstellung geändert, darum nur auf Wunsch
  function questCard(g, I) {
    var c = card("bulb", "Quest-Helfer"), r = el("div", "row"); c.classList.add("questcard");
    c.appendChild(el("p", null, "Hilft dir bei der Main-Quest und bei einzelnen Nebenquests, ohne die anderen zu verraten. Tipps gibt es in Stufen."));
    if (I.how) {
      var l = el("label", "modown"), cb = el("input"); cb.type = "checkbox"; cb.checked = I.on; cb.onchange = function () { I.on = cb.checked; I.gefragt = true; api.questOn(g.t, cb.checked).catch(err); };
      l.appendChild(cb); l.appendChild(el("span", null, "Erkennt beim Spielen, was du geschafft hast")); c.appendChild(l);
      c.appendChild(el("p", "note", I.how === "mesen" ? "Gilt ab dem nächsten Start. In Mesen öffnet sich dafür ein Skript-Fenster, das offen bleiben muss." : (g.emu === "soh" || g.emu === "2s2h" ? "Liest beim Öffnen deinen Spielstand und beim Spielen laufend mit (ab dem nächsten Start)." : "Gilt ab dem nächsten Start.") + " Einzelne Zwischenschritte hakst du selbst ab."));
    } else c.appendChild(el("p", "note", "Bei diesem Spiel hakst du selbst ab."));
    I.namen.forEach(function (n) { var b = btn("search", I.namen.length > 1 ? n : "Öffnen", "sm", async function () {
      if (window.__vdlg) return; if (I.how && !LEISE[I.how] && !I.gefragt) { I.gefragt = I.on = true; await api.questOn(g.t, true).catch(err); if (cb) cb.checked = true; }
      try { fenster(n, await api.questOpen(n, g.t, g.emu)); } catch (e) { err(e); } }); b.dataset.k = "quest-" + n; r.appendChild(b); });
    c.appendChild(r); return c;
  }
  api.onQuest(function (d) { if (OFFEN && OFFEN.name === d.name) OFFEN.setz(d.stand, d.live); });

  function klein(s) { return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’'`]/g, ""); }
  function fenster(name, X) {
    var L = X.liste, S = X.stand, live = X.live, HAUPT = L.filter(function (q) { return q.haupt; }), NEBEN = L.filter(function (q) { return !q.haupt; }), wo = { v: "liste" }, such = "", pos = 0, fertigAuf = false;
    var bg = el("div", "zlvdlg"), box = el("div", "zlvbox questbox"); bg.setAttribute("role", "dialog"); bg.setAttribute("aria-modal", "true"); bg.setAttribute("aria-label", "Quest-Helfer " + name);
    function U(q) { return S.q[q.id] || {}; } function A(q) { return S.auto[q.id] || {}; }
    function fertig(q) { var u = U(q); return u.d !== undefined ? !!u.d : !!A(q).d; }
    function schritt(q) { return Math.min(q.schritte.length - 1, Math.max(U(q).s || 0, A(q).s || 0)); }
    function offen(q) { return (U(q).a || 0) > 1 || !!A(q).s || fertig(q); } // Name darf man sehen
    async function setz(q, p) { try { var s = await api.questSet(name, q.id, p); if (s) S = s; } catch (e) { err(e); } male(); }
    async function zurueck(was) { try { var s = await api.questReset(name, was); if (s) S = s; } catch (e) { err(e); } male(); }
    function geh(v) { if (wo.v === "liste") pos = box.scrollTop; wo = v; male(true); }
    function text(cls, titel, t) { var d = el("div", cls); if (titel) d.appendChild(el("b", null, titel + " ")); d.appendChild(document.createTextNode(t)); return d; }
    function opt(titel, sub, fn, k) { var b = el("button", "zlvopt"); b.type = "button"; b.dataset.k = k; b.appendChild(el("b", null, titel)); if (sub) b.appendChild(el("small", null, sub)); b.onclick = fn; return b; }
    function knopf(r, icn, t, fn) { var b = btn(icn, t, "sm", fn); b.dataset.k = t; r.appendChild(b); return b; }
    function kopf(t, sub) { var h = el("h2", null, t); if (sub) h.appendChild(el("small", null, sub)); box.appendChild(h); }
    function reihe(unten) { var r = el("div", "row" + (unten ? " unten" : "")); box.appendChild(r); return r; }
    function questOpt(q) { return opt(q.n, fertig(q) ? "Fertig" : q.schritte.length > 1 ? "Schritt " + (schritt(q) + 1) + " von " + q.schritte.length : "", function () { geh({ v: "quest", q: q, von: wo }); }, "q-" + q.id); }
    function kapitel() { return HAUPT.find(function (q) { return !fertig(q); }); }

    // ---------- Übersicht ----------
    function maleListe() {
      kopf("Quest-Helfer", name + (live ? " · liest gerade mit" : ""));
      if (HAUPT.length) { var k = kapitel(), n = k ? HAUPT.indexOf(k) + 1 : 0; box.appendChild(el("h3", null, "Main-Quest"));
        box.appendChild(k ? opt("Kapitel " + n + " von " + HAUPT.length, "Hier geht es weiter", function () { geh({ v: "haupt", von: wo }); }, "haupt") : el("p", "note", "Geschafft!")); }
      if (NEBEN.length) {
        var zu = NEBEN.filter(function (q) { return !offen(q); }), auf = NEBEN.filter(function (q) { return offen(q) && !fertig(q); }), fe = NEBEN.filter(fertig);
        box.appendChild(el("h3", null, "Nebenquests"));
        var r = reihe(); knopf(r, "search", "Spur zu einer neuen Quest", spur).disabled = !zu.length;
        var i = el("input"), T = el("div"); i.type = "search"; i.placeholder = "Du hängst fest? Person, Ort oder Gegenstand eingeben"; i.setAttribute("aria-label", "Quest suchen"); i.value = such; i.dataset.k = "such"; box.appendChild(i); box.appendChild(T);
        var suche = function () { such = i.value; T.innerHTML = ""; var w = klein(such).trim(); if (w.length < 3) return;
          var M = NEBEN.filter(function (q) { return klein(q.n + " " + q.k).indexOf(w) >= 0; }); M.forEach(function (q) { T.appendChild(questOpt(q)); }); if (!M.length) T.appendChild(el("p", "note", "Nichts gefunden. Versuch es mit einem anderen Namen oder Ort.")); };
        i.oninput = suche; suche();
        if (auf.length) { box.appendChild(el("h3", null, "Deine Quests")); auf.forEach(function (q) { box.appendChild(questOpt(q)); }); }
        if (zu.length) { box.appendChild(el("h3", null, "Noch verdeckt")); var G = [], Z = {}; zu.forEach(function (q) { if (!Z[q.o]) { Z[q.o] = 0; G.push(q.o); } Z[q.o]++; });
          G.forEach(function (o) { box.appendChild(opt(o, Z[o] === 1 ? "1 Quest" : Z[o] + " Quests", function () { geh({ v: "gegend", o: o, von: wo }); }, "o-" + o)); }); }
        if (fe.length) { box.appendChild(el("h3", null, "Fertig: " + fe.length + " von " + NEBEN.length)); if (fertigAuf) fe.forEach(function (q) { box.appendChild(questOpt(q)); }); knopf(reihe(), "checks", fertigAuf ? "Fertige ausblenden" : "Fertige zeigen", function () { fertigAuf = !fertigAuf; male(); }); }
      } else if (HAUPT.length) box.appendChild(el("p", "note", "Dieses Spiel hat keine Nebenquests."));
      var u = reihe(true); knopf(u, "x", "Schließen", close);
      if (/^Majora/.test(name)) knopf(u, "refresh", "Zeit zurückgedreht", function () { geh({ v: "frage", t: "Angefangene Quests wieder auf Schritt 1?", s: "Fertige Quests und die Main-Quest bleiben, wie sie sind.", was: "schritte", von: wo }); });
      knopf(u, "refresh", "Neues Spiel", function () { geh({ v: "frage", t: "Alles wieder verdecken?", s: "Der Quest-Helfer fängt für dieses Spiel von vorn an. Dein Spielstand bleibt unberührt.", was: "alles", von: wo }); });
    }
    // Eine Spur, die man noch nicht kennt. Quests, für die noch etwas fehlt, kommen erst, wenn es sonst nichts gibt
    function spur() {
      var zu = NEBEN.filter(function (q) { return !offen(q) && q.spur; }), rang = function (q) { return (A(q).zu ? 4 : 0) + (U(q).a ? 2 : 0) + (q.nach && !S.gelesen ? 1 : 0) + (wo.q === q ? 8 : 0); };
      if (!zu.length) return; var best = Math.min.apply(null, zu.map(rang)), M = zu.filter(function (q) { return rang(q) === best; }), q = M[Math.floor(Math.random() * M.length)], von = wo.v === "spur" ? wo.von : wo;
      if (wo.v === "liste") pos = box.scrollTop; wo = { v: "spur", q: q, von: von }; male(true); if (!U(q).a) setz(q, { a: 1 });
    }
    function maleGegend() {
      kopf(wo.o, "noch verdeckt"); var Z = NEBEN.filter(function (q) { return q.o === wo.o && !offen(q); }); if (!Z.length) box.appendChild(el("p", "note", "Hier ist nichts mehr verdeckt."));
      Z.forEach(function (q, i) { box.appendChild(opt("Verdeckte Quest", U(q).a ? q.spur : "Nur eine Spur zeigen", function () { geh({ v: "spur", q: q, von: wo }); if (!U(q).a) setz(q, { a: 1 }); }, "v-" + i)); });
      knopf(reihe(true), "left", "Zurück", back);
    }
    function maleSpur() {
      var q = wo.q; if (offen(q)) { wo = { v: "quest", q: q, von: wo.von }; return maleQuest(); }
      kopf("Eine Spur"); box.appendChild(text("qspur", "", q.spur)); if (A(q).zu) box.appendChild(el("p", "note", "Dafür fehlt dir noch etwas. Spiel erst ein Stück weiter."));
      var r = reihe(); knopf(r, "search", "Quest aufdecken", function () { setz(q, { a: 2 }); }); knopf(r, "refresh", "Andere Spur", spur); knopf(reihe(true), "left", "Zurück", back);
    }
    // ---------- Eine Quest ----------
    function schritte(q) {
      var u = U(q), n = schritt(q), N = q.schritte.length, x = q.schritte[n], t = u.s === n || (!u.s && !n) || (u.s || 0) < n && u.t && u.ts === n ? u.t || 0 : 0;
      if (fertig(q) || u.l) { q.schritte.forEach(function (y, i) { box.appendChild(text(i < n || fertig(q) ? "qweg" : "qgenau", (i + 1) + ".", y.l)); }); return; }
      q.schritte.slice(0, n).forEach(function (y, i) { box.appendChild(text("qweg", (i + 1) + ".", y.l)); });
      if (N > 1) box.appendChild(el("h3", null, "Schritt " + (n + 1) + " von " + N));
      if (t > 0) box.appendChild(text("qtipp", "Tipp:", x.t)); if (t > 1) box.appendChild(text("qgenau", "Genau:", x.l));
      var r = reihe(); if (t < 2) knopf(r, "info", t ? "Genauer" : "Kleiner Tipp", function () { setz(q, { t: t + 1, s: n }); });
      if (n < N - 1) knopf(r, "check", "Schritt geschafft", function () { setz(q, { s: n + 1, t: 0 }); });
      if (n > (A(q).s || 0)) knopf(r, "left", "Schritt zurück", function () { setz(q, { s: n - 1, t: 0 }); });
    }
    function maleQuest() {
      var q = wo.q; kopf(q.n, q.o); if (A(q).zu && !fertig(q)) box.appendChild(el("p", "note", "Dafür fehlt dir noch etwas. Spiel erst ein Stück weiter."));
      schritte(q); lohn(q); var u = reihe(true), f = fertig(q); knopf(u, "left", "Zurück", back);
      if (!f && !U(q).l) knopf(u, "book", "Ganze Lösung", function () { setz(q, { l: 1 }); });
      knopf(u, "check", f ? "Doch nicht fertig" : "Quest fertig", function () { setz(q, { d: f ? 0 : 1, l: 0 }); });
      if (!f && (schritt(q) || U(q).l || U(q).t)) knopf(u, "refresh", "Quest von vorn", function () { zurueck(q.id); });
    }
    function lohn(q) { if (!q.lohn) return; if (wo.lohn === q.id || fertig(q)) box.appendChild(text("qweg", "Belohnung:", q.lohn)); else knopf(reihe(), "star", "Belohnung zeigen", function () { wo.lohn = q.id; male(); }); }
    function maleHaupt() {
      var q = kapitel(), n = q ? HAUPT.indexOf(q) : HAUPT.length; kopf("Main-Quest", q ? "Kapitel " + (n + 1) + " von " + HAUPT.length : "");
      if (!q) box.appendChild(el("p", "note", "Geschafft!")); else { if ((U(q).a || 0) > 1 || A(q).s) box.appendChild(el("h3", null, q.n)); else if (q.spur) box.appendChild(text("qspur", "", q.spur)); schritte(q); }
      var u = reihe(true); knopf(u, "left", "Zurück", back);
      if (q) { if (!((U(q).a || 0) > 1 || A(q).s)) knopf(u, "search", "Titel zeigen", function () { setz(q, { a: 2 }); }); if (!U(q).l) knopf(u, "book", "Ganze Lösung", function () { setz(q, { l: 1 }); }); knopf(u, "check", "Kapitel geschafft", function () { setz(q, { d: 1, l: 0 }); }); }
      if (n) knopf(u, "refresh", "Ein Kapitel zurück", function () { setz(HAUPT[n - 1], { d: 0 }); });
    }
    function maleFrage() { kopf(wo.t); box.appendChild(el("p", "note", wo.s)); var r = reihe(); knopf(r, "left", "Abbrechen", back); knopf(r, "check", "Ja", async function () { await zurueck(wo.was); back(); }); }
    function back() { var v = wo.von || { v: "liste" }; wo = v; male(true, v.v === "liste" ? pos : 0); }
    // neu: andere Ansicht (oben anfangen), sonst bleiben Stelle und Markierung
    function male(neu, wohin) {
      var a = document.activeElement, pc = window.padCur || (typeof padCur !== "undefined" ? padCur : null), h = [a, pc].find(function (e) { return e && box.contains(e) && e.dataset.k; }), k = !neu && h ? h.dataset.k : null, sel = k === "such" && a.selectionStart, s = box.scrollTop;
      box.innerHTML = ""; ({ liste: maleListe, gegend: maleGegend, spur: maleSpur, quest: maleQuest, haupt: maleHaupt, frage: maleFrage })[wo.v](); box.scrollTop = neu ? wohin || 0 : s;
      var f = k && [].find.call(box.querySelectorAll("[data-k]"), function (e) { return e.dataset.k === k && !e.disabled; }) || (wo.v === "gegend" || wo.v === "liste" ? box.querySelector(".zlvopt") : null) || box.querySelector("button:not(:disabled)");
      if (f) { if (document.documentElement.classList.contains("padnav") && window.padMark) padMark(f); else f.focus({ preventScroll: true }); if (k === "such" && f.setSelectionRange) f.setSelectionRange(sel, sel); }
    }
    function close() { document.removeEventListener("keydown", onKey, true); bg.remove(); window.__vdlg = null; OFFEN = null; }
    function eins() { if (wo.v === "liste") close(); else back(); }
    function onKey(e) { if (e.key === "Escape" || e.key === "Backspace" && e.target.tagName !== "INPUT") { e.preventDefault(); e.stopPropagation(); eins(); } }
    bg.addEventListener("click", function (e) { if (e.target === bg) close(); }); document.addEventListener("keydown", onKey, true);
    bg.appendChild(box); document.body.appendChild(bg); window.__vdlg = { close: eins, scroller: box }; OFFEN = { name: name, setz: function (s, l) { S = s; live = l; male(); } }; male(true);
  }
  if (view === "game" && curGame) drawGame(curGame);
})();
