// Einstellungen → „Quellen / Inspiration“: alle Webseiten und Projekte, auf die sich der Launcher bezieht.
// Kommt eine neue Quelle dazu (Download, Vorlage, Bibliothek), hier eine Zeile ergänzen: [Name, wofür, Adresse].
// Lizenzen stehen in THIRD-PARTY.md. Keine privaten Adressen und keine direkten Bild- oder Datei-Links.
"use strict";
(function () {
  var GH = "https://github.com/";
  var LIST = [
   ["Emulatoren und PC-Ports", [
    ["Mesen 2", "NES, SNES, Game Boy", GH + "SourMesen/Mesen2"],
    ["mGBA", "Game Boy Advance", GH + "mgba-emu/mgba"],
    ["Dolphin", "GameCube und Wii", "https://dolphin-emu.org"],
    ["Dolphin: Netplay-Anleitung", "Anleitung für Four Swords Adventures online", "https://dolphin-emu.org/docs/guides/netplay-guide/"],
    ["melonDS", "Nintendo DS", GH + "melonDS-emu/melonDS"],
    ["Azahar", "Nintendo 3DS", GH + "azahar-emu/azahar"],
    ["Cemu", "Wii U", GH + "cemu-project/Cemu"],
    ["RetroAchievements", "Achievements der Fans für fast alle Spiele hier, mit eigenem Konto", "https://retroachievements.org"],
    ["RetroArch", "Startet Spiele mit Achievements, dazu die Kerne Mesen, Snes9x, Gambatte, mGBA, melonDS DS und Mupen64Plus-Next", "https://www.retroarch.com"],
    ["BizHawk", "Emulator für Archipelago", GH + "TASEmulators/BizHawk"],
    ["Ship of Harkinian", "PC-Port von Ocarina of Time, Grundlage für den Koop", GH + "HarbourMasters/Shipwright"],
    ["2 Ship 2 Harkinian", "PC-Port von Majora’s Mask, für „Maus & Tastatur“ mit eigener Ergänzung", GH + "HarbourMasters/2ship2harkinian"],
    ["Zelda64Recomp", "Majora’s Mask mit Archipelago", GH + "Zelda64Recomp/Zelda64Recomp"],
    ["Dusklight", "PC-Port von Twilight Princess mit Mod-Loader", GH + "TwilitRealm/dusklight"],
    ["Cult-of-GBA BIOS", "Freies Ersatz-BIOS für den Game Boy Advance", GH + "Cult-of-GBA/BIOS"]
   ]],
   ["Randomizer", [
    ["ZORA", "The Legend of Zelda", GH + "tetraly/zora"],
    ["zora.gg", "Webseite zu ZORA", "https://zora.gg/"],
    ["Z2Randomizer", "Zelda II, auch für die Ziel-Erkennung im Rennen", GH + "Ellendar/Z2Randomizer"],
    ["ALttP Door Randomizer", "A Link to the Past", GH + "aerinon/ALttPDoorRandomizer"],
    ["alttpr.com", "A Link to the Past, Randomizer im Browser", "https://alttpr.com/de/randomizer"],
    ["LADXR", "Link’s Awakening", GH + "daid/LADXR"],
    ["Oracles Randomizer", "Oracle of Seasons und Oracle of Ages", "https://jangle.dev/oracles-randomizer/"],
    ["Oracles Randomizer im Browser", "Oracle of Seasons und Oracle of Ages", "https://oosarando.zeldahacking.net/"],
    ["Minish Cap Randomizer", "The Minish Cap", GH + "minishmaker/randomizer"],
    ["Wind Waker Randomizer", "The Wind Waker", GH + "LagoLunatic/wwrando"],
    ["Four Swords Adventures Randomizer", "Four Swords Adventures", GH + "EverydaySimpleDev/Four-Swords-Adventures-Randomizer"],
    ["Twilight Princess Randomizer", "Generator, der im Launcher steckt", GH + "zsrtp/Randomizer-Web-Generator"],
    ["tprandomizer.com", "Webseite zum Twilight Princess Randomizer", "https://tprandomizer.com/"],
    ["Skyward Sword Randomizer", "Skyward Sword", GH + "ssrando/ssrando"],
    ["disc-riider-py", "Entpackt und baut die ISO für Skyward Sword", "https://pypi.org/project/disc-riider-py/"],
    ["z17-randomizer", "A Link Between Worlds", GH + "rickfay/z17-randomizer"],
    ["OoT3D Randomizer", "Ocarina of Time 3D, auch für die Ziel-Erkennung im Rennen", GH + "gamestabled/OoT3D_Randomizer"],
    ["MM3D Randomizer", "Majora’s Mask 3D", GH + "Z3DR/MM3D_Randomizer"],
    ["TWWHD Randomizer", "The Wind Waker HD", GH + "SuperDude88/TWWHD-Randomizer"],
    ["Phantom Hourglass Randomizer", "Geprüft, aber noch nicht eingebaut", GH + "phst-randomizer/ph-randomizer"],
    ["BotW Randomizer", "Geprüft, aber noch nicht eingebaut", GH + "MelonSpeedruns/BotwRandomizer"]
   ]],
   ["Online und Koop", [
    ["mgba-splitscreen", "Web-App für Four Swords (GBA) online", GH + "spuds0588/mgba-splitscreen"],
    ["2 Ship 2 Harkinian mit Anchor", "Grundlage für den Koop in Majora’s Mask (von uns um das Umsehen mit der Maus ergänzt)", GH + "garrettjoecox/2ship2harkinian/tree/anchor"],
    ["zeldaret/mm", "Vorlage für die Verwandlungen mit den Majora-Masken", GH + "zeldaret/mm"],
    ["ExpressTURN", "Relais-Server für schwierige Verbindungen", "https://www.expressturn.com"]
   ]],
   ["Archipelago", [
    ["Archipelago", "Webseite des Projekts", "https://archipelago.gg"],
    ["Archipelago, Quellcode", "Auch für die Ziel-Erkennung im Rennen und die Fundorte im Item-Tracker", GH + "ArchipelagoMW/Archipelago"],
    ["Archipelago-SoH", "Ocarina of Time (Ship of Harkinian)", GH + "HarbourMasters/Archipelago-SoH"],
    ["MMRecompRando", "Majora’s Mask", GH + "RecompRando/MMRecompRando"],
    ["TMC-APWorld", "The Minish Cap", GH + "eternalcode0/TMC-APWorld"],
    ["Oracle of Seasons apworld", "Oracle of Seasons", GH + "Ishigh1/Oracle-of-Seasons-apworld"],
    ["oracles-randomizer-ng", "Fundorte in beiden Oracle-Spielen", GH + "Stewmath/oracles-randomizer-ng"],
    ["OoT-Randomizer", "Fundorte in Ocarina of Time", GH + "OoTRandomizer/OoT-Randomizer"],
    ["ArchipelagoOoA", "Oracle of Ages", GH + "josephanimate2021/ArchipelagoOoA"],
    ["Wind Waker AP Randomizer", "The Wind Waker", GH + "tanjo3/wwrando"],
    ["Archipelago-zfsa", "Four Swords Adventures", GH + "Drogebot/Archipelago-zfsa"],
    ["FSA AP Patcher", "Four Swords Adventures", GH + "Drogebot/ZeldaFSA-APPatcher"],
    ["Twilight Princess apworld", "Twilight Princess", GH + "WritingHusky/Twilight_Princess_apworld"],
    ["ap.tprandomizer.com", "Erstellt die ISO für Twilight Princess", "https://ap.tprandomizer.com"],
    ["SS_APWorld", "Skyward Sword", GH + "Battlecats59/SS_APWorld"],
    ["Phantom Hourglass Archipelago", "Phantom Hourglass", GH + "carrotinator/Archipelago"],
    ["spirit-tracks", "Spirit Tracks", GH + "DayKat/spirit-tracks"],
    ["albw-archipelago", "A Link Between Worlds", GH + "randomsalience/albw-archipelago"]
   ]],
   ["PopTracker und Tracker-Pakete (auch für Karten und Symbole im Item-Tracker)", [
    ["Zelda Wiki", "Original-Symbole der Items, mehrere Karten und Fundorte im Item-Tracker", "https://zeldawiki.wiki"],
    ["PopTracker", "Webseite des Trackers", "https://poptracker.github.io"],
    ["PopTracker, Quellcode", "Tracker für alle Archipelago-Spiele", GH + "black-sliver/PopTracker"],
    ["tloz_brooty", "The Legend of Zelda", GH + "Br00ty/tloz_brooty"],
    ["alttp-ap-poptracker-pack", "A Link to the Past", GH + "StripesOO7/alttp-ap-poptracker-pack"],
    ["LADX_AP_Poptracker", "Link’s Awakening", GH + "Ishigh1/LADX_AP_Poptracker"],
    ["ship-of-harkinian-ap-tracker", "Ocarina of Time (Ship of Harkinian)", GH + "Brian0255/ship-of-harkinian-ap-tracker"],
    ["ootr-poptracker", "Ocarina of Time (N64)", GH + "shirosoluna/ootr-poptracker"],
    ["Majoras-Mask-AP-PopTracker-Pack", "Majora’s Mask", GH + "G4M3RL1F3/Majoras-Mask-AP-PopTracker-Pack"],
    ["Oracle-of-Seasons-AP-Poptracker-Pack", "Oracle of Seasons", GH + "OmegaZeron/Oracle-of-Seasons-AP-Poptracker-Pack"],
    ["ooa_brooty", "Oracle of Ages", GH + "Dranzior/ooa_brooty"],
    ["tmcrando_maptracker_deoxis", "The Minish Cap", GH + "deoxis9001/tmcrando_maptracker_deoxis"],
    ["ww-poptracker", "The Wind Waker", GH + "Mysteryem/ww-poptracker"],
    ["zfsa-poptracker", "Four Swords Adventures", GH + "Drogebot/zfsa-poptracker"],
    ["TPRAP_poptracker", "Twilight Princess", GH + "Kizugaya/TPRAP_poptracker"],
    ["SkywardSword_Germ", "Skyward Sword", GH + "taarna23/SkywardSword_Germ"],
    ["PH-AP-Item-Tracker", "Phantom Hourglass", GH + "ZobeePlays/PH-AP-Item-Tracker"],
    ["spirit-tracks-poptracker-ap", "Spirit Tracks", GH + "carrotinator/spirit-tracks-poptracker-ap"],
    ["albw-ap-poptracker", "A Link Between Worlds", GH + "guigui0246/albw-ap-poptracker"]
   ]],
   ["Item-Tracker für die normalen Spiele", [
    ["zeldadungeon/maps", "Karte, Schreine und Krog-Samen für Breath of the Wild", GH + "zeldadungeon/maps"],
    ["UAT", "Verbindung zwischen Launcher und PopTracker", GH + "black-sliver/UAT"],
    ["zelda3", "Speicherstellen von A Link to the Past", GH + "snesrev/zelda3"],
    ["LADX-Disassembly", "Speicherstellen von Link’s Awakening", GH + "zladx/LADX-Disassembly"],
    ["oracles-disasm", "Speicherstellen der Oracle-Spiele", GH + "Stewmath/oracles-disasm"],
    ["ArchipelagoOoA", "Voraussetzungen in Oracle of Ages", GH + "SenPierre/ArchipelagoOoA"],
    ["zeldaret/tmc", "Spielstand von The Minish Cap", GH + "zeldaret/tmc"],
    ["zeldaret/tww", "Speicherstellen von The Wind Waker", GH + "zeldaret/tww"],
    ["zeldaret/tp", "Speicherstellen von Twilight Princess", GH + "zeldaret/tp"],
    ["zeldaret/ss", "Speicherstellen von Skyward Sword", GH + "zeldaret/ss"],
    ["SS_APWorld", "Fundorte im Speicher von Skyward Sword", GH + "Battlecats59/SS_APWorld"],
    ["Archipelago (carrotinator)", "Speicherstellen von Phantom Hourglass", GH + "carrotinator/Archipelago"],
    ["spirit-tracks (DayKat)", "Speicherstellen von Spirit Tracks", GH + "DayKat/spirit-tracks"],
    ["Data Crystal", "Speicherstellen von Zelda II", "https://datacrystal.tcrf.net/"],
    ["Zelda Dungeon", "Items und Fundorte", "https://www.zeldadungeon.net/"],
    ["Zelda Central", "Items und Fundorte", "https://www.zeldacentral.com/"],
    ["StrategyWiki", "Items und Fundorte", "https://strategywiki.org/"],
    ["Wikibooks", "Items in Oracle of Seasons", "https://en.wikibooks.org/"],
    ["Prima Games", "Materialien in Tri Force Heroes", "https://primagames.com/"]
   ]],
   ["Mods, ROM-Hacks und Übersetzung", [
    ["GameBanana: Ocarina of Time", "Mods für Ship of Harkinian", "https://gamebanana.com/games/16121"],
    ["GameBanana: Majora’s Mask", "Mods für 2 Ship 2 Harkinian", "https://gamebanana.com/games/20371"],
    ["GameBanana: Dusklight", "Mods für Twilight Princess", "https://gamebanana.com/games/24774"],
    ["xdelta3", "Vorlage für das Lesen von gepackten .xdelta-Patches", GH + "jmacd/xdelta"],
    ["ROMhacking.net", "ROM-Hacks für die älteren Spiele", "https://www.romhacking.net/"],
    ["UKMM", "Mod-Manager für Breath of the Wild", GH + "NiceneNerd/UKMM"],
    ["Team Tingle", "Englische Übersetzung von Tingle’s Balloon Trip of Love", "https://tingletranslation.blogspot.com/"]
   ]],
   ["Technik im Launcher", [
    ["pdf.js", "Zeigt die Spielanleitungen an", GH + "mozilla/pdf.js"],
    ["Electron", "Grundlage der App", GH + "electron/electron"],
    ["7zip-bin", "Entpackt Archive", GH + "develar/7zip-bin"],
    ["Python", "Für einige Randomizer, wird beim Einrichten geladen", "https://www.nuget.org/packages/python/3.12.8"],
    [".NET 8", "Für einige Randomizer, wird beim Einrichten geladen", "https://dotnet.microsoft.com/download/dotnet/8.0"],
    ["SDL", "Zum Bauen des Majora’s-Mask-Koops", GH + "libsdl-org/SDL"],
    ["TinyXML-2", "Zum Bauen des Majora’s-Mask-Koops", GH + "leethomason/tinyxml2"]
   ]],
   ["Spielanleitungen (von Nintendo)", [
    ["Nintendo Europa", "Ocarina of Time, Majora’s Mask, Phantom Hourglass, Spirit Tracks, 3DS- und Wii-U-Spiele", "https://www.nintendo.com/de-de/"],
    ["Nintendo of America Support", "The Wind Waker, The Minish Cap, Twilight Princess", "https://en-americas-support.nintendo.com/app/answers/detail/a_id/16881"],
    ["Nintendo Japan Support", "Skyward Sword, Verzeichnis der Hefte für die Wii U", "https://support.nintendo.com/jp/manual/wiiu/index.html"],
    ["Nintendo Classic Mini: NES", "The Legend of Zelda und Zelda II", "https://www.nintendo.co.jp/clv/manuals/de/index.html"],
    ["Nintendo Classic Mini: SNES", "A Link to the Past", "https://www.nintendo.co.jp/clvs/manuals/de/index.html"]
   ]],
   ["Cover (LaunchBox Games Database)", [
    ["A Link Between Worlds", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/17596"],
    ["A Link to the Past", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/1281"],
    ["Breath of the Wild", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/79189"],
    ["Four Swords Adventures", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/6702"],
    ["Four Swords", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/56342"],
    ["Link’s Awakening", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/8299"],
    ["Majora’s Mask", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/167"],
    ["Ocarina of Time", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/153"],
    ["Oracle of Seasons & Oracle of Ages", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/5846"],
    ["Phantom Hourglass", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/2133"],
    ["Skyward Sword", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/405367"],
    ["Spirit Tracks", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/6526"],
    ["The Legend of Zelda", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/110"],
    ["The Minish Cap", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/5681"],
    ["The Wind Waker", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/166"],
    ["Tri Force Heroes", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/32142"],
    ["Twilight Princess", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/402435"],
    ["Zelda II - The Adventure of Link", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/2605"],
    ["Ocarina of Time 3D", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/12252"],
    ["Majora’s Mask 3D", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/23209"],
    ["The Wind Waker HD", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/17265"],
    ["Twilight Princess HD", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/33462"],
    ["Freshly-Picked Tingle’s Rosy Rupeeland", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/17496-freshly-picked-tingles-rosy-rupeeland"],
    ["Tingle’s Balloon Trip of Love", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/367888-ripened-tingles-balloon-trip-of-love"],
    ["Doshin the Giant", "Cover-Vorlage", "https://gamesdb.launchbox-app.com/games/details/23569-doshin-the-giant"]
   ]]
  ];
  var b = $("srcList"); if (!b) return;
  LIST.forEach(function (g) {
    b.appendChild(el("h4", "src-h", g[0]));
    var box = el("div", "src-grp");
    g[1].forEach(function (s) {
      var r = el("button", "src-row"); r.type = "button"; r.title = "Im Browser öffnen";
      var t = el("span", "src-t"); t.appendChild(el("b", null, s[0])); t.appendChild(el("small", null, s[1])); t.appendChild(el("span", "src-u", s[2].replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")));
      r.appendChild(t); r.insertAdjacentHTML("beforeend", ic("external", "s14"));
      r.onclick = function () { api.open(s[2]); };
      box.appendChild(r);
    });
    b.appendChild(box);
  });
})();
