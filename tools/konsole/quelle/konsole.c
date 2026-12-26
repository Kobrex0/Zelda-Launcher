// Boat2Frendian konsole: legt Spielfenster passgenau über das Launcher-Fenster (wie bei einer Heimkonsole), hält sie an,
// setzt sie fort, schließt sie und meldet den Home-Knopf des Controllers.
// Die Fenster werden absichtlich NICHT per SetParent eingehängt: Dann hinge der Launcher mit, sobald das Spiel angehalten ist.
// Aufruf: konsole <fensterhandle des Launchers>. Befehle kommen zeilenweise über die Standardeingabe:
//   add <pid> <einbetten 0/1>   home <pid> <anhalten 0/1>   resume <pid>   toggle <pid>   close <pid>   kill <pid>   recover <pid> <fenster>
// Meldungen: READY, SHOWN <pid> <fenster>, GO <pid> (toggle: das Spiel darf zurück nach vorn), DIALOG <pid>, NOWIN <pid>, PAUSED <pid>, STUCK <pid>, ASK <pid>, GONE <pid>, HOME, MIN, RESTORE, FULL (F11 oder Alt+Enter im Spiel)
// Endet die Eingabe (Launcher zu oder abgestürzt), laufen alle Spiele als normale Fenster weiter.
// Bauen: x86_64-w64-mingw32-gcc -O2 -s -municode -mwindows -o ../konsole.exe konsole.c -luser32 -lgdi32 -lhid
#define WINVER 0x0A00
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <tlhelp32.h>
#include <hidusage.h>
#include <hidsdi.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdarg.h>

enum { WAIT_WIN, SHOWN, HIDDEN, CLOSING };
#define MAXG 16
#define MAXW 24
typedef struct {
  DWORD pid, wpid; HANDLE h; int used, embed, state, suspended, told, closing, asked;
  HWND w, cand; ULONGLONG t0, tCand, tClose, tFix; int fixes;
  LONG_PTR st, ex; RECT old; int styled;
  HWND hid[MAXW]; int nhid;
} Game;
static Game G[MAXG];
static HWND HOST, MSGW;
static Game *CUR;            // das Spiel, das gerade zu sehen ist
static int hostIconic, wantFront; static ULONGLONG tLeft, tFront, tHost; // tFront: bis dahin gehört der Vordergrund dem Launcher oder dem Spiel, tHost: da war der Launcher zuletzt vorn
static volatile LONG64 tHome;
typedef LONG (NTAPI *NtPR)(HANDLE);
static NtPR NtSuspend, NtResume;
#define WM_LINE (WM_APP + 1)
#define WM_EOF (WM_APP + 2)

static void say(const char *f, ...) { char b[256]; va_list a; DWORD n; va_start(a, f); int l = vsnprintf(b, sizeof b - 2, f, a); va_end(a); b[l++] = '\n'; WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), b, l, &n, NULL); }

// ---------- Fenster ----------
static RECT hostRect(void) { RECT r = {0}; POINT p = {0, 0}; GetClientRect(HOST, &r); ClientToScreen(HOST, &p); OffsetRect(&r, p.x, p.y); return r; }
static int alive(Game *g) { return WaitForSingleObject(g->h, 0) == WAIT_TIMEOUT; }

// Gehört der Prozess zum gestarteten Programm (es selbst oder von ihm gestartet)?
static int family(DWORD root, DWORD *out, int max) {
  int n = 0; out[n++] = root; HANDLE s = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0); if (s == INVALID_HANDLE_VALUE) return n;
  for (int grew = 1; grew && n < max;) { grew = 0; PROCESSENTRY32W e; e.dwSize = sizeof e;
    if (Process32FirstW(s, &e)) do { int in = 0, par = 0; for (int i = 0; i < n; i++) { if (out[i] == e.th32ProcessID) in = 1; if (out[i] == e.th32ParentProcessID) par = 1; }
      if (par && !in && e.th32ProcessID && n < max) { out[n++] = e.th32ProcessID; grew = 1; } } while (Process32NextW(s, &e)); }
  CloseHandle(s); return n;
}
typedef struct { DWORD p[32]; int n; HWND best, dlg; long long area; } Find;
static int isDlg(HWND w) { WCHAR c[64]; GetClassNameW(w, c, 64); return !lstrcmpW(c, L"#32770"); }
static BOOL CALLBACK findCb(HWND w, LPARAM l) {
  Find *f = (Find *)l; DWORD pid = 0; GetWindowThreadProcessId(w, &pid); int in = 0; for (int i = 0; i < f->n; i++) if (f->p[i] == pid) in = 1;
  if (!in || !IsWindowVisible(w)) return TRUE;
  if (isDlg(w)) { if (!f->dlg) f->dlg = w; return TRUE; }
  WCHAR c[64]; GetClassNameW(w, c, 64); if (!lstrcmpW(c, L"ConsoleWindowClass")) return TRUE;
  if (GetWindow(w, GW_OWNER)) { if (!f->dlg && (GetWindowLongPtrW(w, GWL_STYLE) & WS_CAPTION) == WS_CAPTION) f->dlg = w; return TRUE; }
  if (GetWindowLongPtrW(w, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) return TRUE;
  RECT r; GetWindowRect(w, &r); long long a = (long long)(r.right - r.left) * (r.bottom - r.top);
  if (IsIconic(w)) a = 300 * 200; else if (r.right - r.left < 300 || r.bottom - r.top < 200) return TRUE;
  if (a > f->area) { f->area = a; f->best = w; }
  return TRUE;
}
static Find find(Game *g) { Find f; ZeroMemory(&f, sizeof f); f.n = family(g->pid, f.p, 32); EnumWindows(findCb, (LPARAM)&f); return f; }

// Windows lässt nur das Programm nach vorn, das zuletzt eine Eingabe bekommen hat. Eine leere Mausbewegung reicht dafür.
static void front(HWND w) {
  if (GetForegroundWindow() == w) return;
  INPUT in; ZeroMemory(&in, sizeof in); in.type = INPUT_MOUSE; SendInput(1, &in, sizeof in);
  if (SetForegroundWindow(w) && GetForegroundWindow() == w) return;
  HWND f = GetForegroundWindow(); DWORD t = f ? GetWindowThreadProcessId(f, NULL) : 0, me = GetCurrentThreadId();
  if (t && t != me && !IsHungAppWindow(f) && AttachThreadInput(me, t, TRUE)) { BringWindowToTop(w); SetForegroundWindow(w); AttachThreadInput(me, t, FALSE); }
}
// Nach dem Home-Knopf den Launcher (oder beim Weiterspielen das Spiel) so lange nach vorn holen, bis er dort bleibt: Die Game Bar von Windows geht beim selben Knopf auf und nimmt ihm den Fokus.
static void holdFront(void) { tFront = GetTickCount64() + 2500; }
static void keepFront(ULONGLONG now) {
  if (!tFront) return;
  if (now > tFront || IsIconic(HOST) || ((GetAsyncKeyState(VK_LBUTTON) | GetAsyncKeyState(VK_MENU) | GetAsyncKeyState(VK_LWIN)) & 0x8000)) { tFront = 0; return; } // wer selbst woanders hinwechselt, darf das
  HWND f = GetForegroundWindow(); DWORD a = 0, b; if (f) GetWindowThreadProcessId(f, &a); GetWindowThreadProcessId(HOST, &b); if (CUR ? a != CUR->wpid && a != b : a != b) front(CUR ? CUR->w : HOST); // liegt bei laufendem Spiel der Launcher vorn, kümmert sich tick() darum
}
static void seeHost(HWND f) { DWORD a = 0, b; if (f) GetWindowThreadProcessId(f, &a); GetWindowThreadProcessId(HOST, &b); if (a == b) tHost = GetTickCount64(); }
// Home-Knopf bei angehaltenem Spiel: Hat man den Launcher vor sich, geht es zurück ins Spiel, sonst kommt erst der Launcher nach vorn.
// Den Fokus muss er dafür nicht haben: Die Game Bar nimmt ihn beim selben Knopfdruck weg, oder man hat nebenan etwas angeklickt.
static int hostSeen(void) {
  if (IsIconic(HOST)) return 0;
  seeHost(GetForegroundWindow()); if (GetTickCount64() - tHost < 1500) return 1;
  RECT r = hostRect(); POINT p = { (r.left + r.right) / 2, (r.top + r.bottom) / 2 }; HWND w = WindowFromPoint(p); return w && GetAncestor(w, GA_ROOT) == HOST;
}
#define BASE (SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS)
static void strip(Game *g) {
  if (IsZoomed(g->w)) ShowWindowAsync(g->w, SW_RESTORE);
  if (!g->styled) { g->st = GetWindowLongPtrW(g->w, GWL_STYLE); g->ex = GetWindowLongPtrW(g->w, GWL_EXSTYLE); GetWindowRect(g->w, &g->old); g->styled = 1; }
  LONG_PTR s = GetWindowLongPtrW(g->w, GWL_STYLE), x = GetWindowLongPtrW(g->w, GWL_EXSTYLE);
  LONG_PTR s2 = s & ~(LONG_PTR)(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX), x2 = x & ~(LONG_PTR)(WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE);
  if (s2 != s) SetWindowLongPtrW(g->w, GWL_STYLE, s2);
  if (x2 != x) SetWindowLongPtrW(g->w, GWL_EXSTYLE, x2);
}
static void place(Game *g, HWND after, UINT more) { RECT r = hostRect(); SetWindowPos(g->w, after, r.left, r.top, r.right - r.left, r.bottom - r.top, BASE | SWP_FRAMECHANGED | more); }
// Beim Start liegt der Launcher ganz oben, damit man das Fenster des Emulators erst sieht, wenn es fertig an seinem Platz ist
static void cover(int on) { static int now; if (on == now) return; now = on; SetWindowPos(HOST, on ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE); }
static int hostAbove(HWND w) { for (int i = 0; w && i < 500; i++) { w = GetWindow(w, GW_HWNDPREV); if (w == HOST) return 1; } return 0; }
static void raise(Game *g) {
  cover(0);
  if (IsIconic(g->w)) ShowWindowAsync(g->w, SW_RESTORE);
  strip(g); if (GetWindowLongPtrW(g->w, GWL_EXSTYLE) & WS_EX_TOPMOST) place(g, HWND_NOTOPMOST, SWP_SHOWWINDOW);
  place(g, HWND_TOP, SWP_SHOWWINDOW); front(g->w);
  SetWindowPos(HOST, g->w, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE); // Launcher direkt dahinter, damit seine Titelleiste zu sehen ist
}
static BOOL CALLBACK hideCb(HWND w, LPARAM l) { Game *g = (Game *)l; DWORD p; GetWindowThreadProcessId(w, &p); if (p == g->wpid && IsWindowVisible(w) && g->nhid < MAXW) g->hid[g->nhid++] = w; return TRUE; }
static void hideAll(Game *g) { g->nhid = 0; EnumWindows(hideCb, (LPARAM)g); for (int i = 0; i < g->nhid; i++) ShowWindowAsync(g->hid[i], SW_HIDE); }
static void showAll(Game *g) { for (int i = g->nhid; i-- > 0;) if (IsWindow(g->hid[i])) ShowWindowAsync(g->hid[i], SW_SHOWNA); g->nhid = 0; }
static HANDLE wproc(Game *g) { return OpenProcess(PROCESS_SUSPEND_RESUME, FALSE, g->wpid ? g->wpid : g->pid); }
static void freeze(Game *g) { if (g->suspended) return; HANDLE h = wproc(g); if (h) { if (NtSuspend && NtSuspend(h) >= 0) g->suspended = 1; CloseHandle(h); } }
static void thaw(Game *g) { if (!g->suspended) return; HANDLE h = wproc(g); if (h) { if (NtResume) NtResume(h); CloseHandle(h); } g->suspended = 0; }
static void unstyle(Game *g) { // wieder ein normales Fenster
  thaw(g); showAll(g); if (!g->styled || !IsWindow(g->w)) return;
  LONG_PTR s = g->st; if (s & WS_POPUP) return; // war schon randlos (Vollbild)
  SetWindowLongPtrW(g->w, GWL_STYLE, s | WS_VISIBLE); SetWindowLongPtrW(g->w, GWL_EXSTYLE, g->ex);
  SetWindowPos(g->w, NULL, g->old.left, g->old.top, g->old.right - g->old.left, g->old.bottom - g->old.top, BASE | SWP_FRAMECHANGED | SWP_NOZORDER);
}

static void goHome(Game *g, int pause) {
  if (g->state == HIDDEN && g->nhid) { say("PAUSED %lu %llu", g->pid, (unsigned long long)(ULONG_PTR)g->w); return; } // schon weggelegt (Knopf zweimal gedrückt)
  g->closing = 0; tLeft = GetTickCount64(); if (CUR == g) CUR = NULL;
  ReleaseCapture(); ClipCursor(NULL);
  if (!IsIconic(HOST)) { SetWindowPos(HOST, HWND_TOP, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE);
    if (g->w && (GetWindowLongPtrW(g->w, GWL_EXSTYLE) & WS_EX_TOPMOST)) SetWindowPos(g->w, HWND_NOTOPMOST, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE);
    for (int i = 0; i < 10; i++) { front(HOST); if (GetForegroundWindow() == HOST) break; Sleep(20); } holdFront(); }
  if (g->w && g->embed && (pause || IsIconic(HOST))) {
    Sleep(120); // das Spiel soll noch merken, dass es den Fokus verliert (Maus freigeben, Tasten loslassen)
    ClipCursor(NULL); hideAll(g); for (int i = 0; i < 50 && IsWindowVisible(g->w); i++) Sleep(10);
    if (!IsIconic(HOST)) front(HOST); // vor dem Anhalten: Ein angehaltenes Programm gibt den Vordergrund nur schwer wieder her
    if (pause) freeze(g);
  }
  if (g->state != CLOSING) g->state = HIDDEN;
  say("PAUSED %lu %llu", g->pid, (unsigned long long)(ULONG_PTR)g->w);
}
static void shown(Game *g) { say("SHOWN %lu %llu", g->pid, (unsigned long long)(ULONG_PTR)g->w); }
static void goGame(Game *g) {
  tFront = 0; thaw(g); showAll(g); if (g->w && !IsWindow(g->w)) { g->w = NULL; g->state = WAIT_WIN; g->told = 0; g->t0 = GetTickCount64(); return; }
  if (!g->w) { Find f = find(g); if (f.dlg || f.best) front(f.dlg ? f.dlg : f.best); if (!g->embed) say("SHOWN %lu", g->pid); else g->state = WAIT_WIN; return; }
  if (IsIconic(HOST)) { ShowWindow(HOST, SW_RESTORE); hostIconic = 0; }
  g->state = SHOWN; CUR = g; g->fixes = 0; raise(g); holdFront(); shown(g);
}
static void doClose(Game *g) {
  tFront = 0; if (CUR == g) CUR = NULL;
  thaw(g); if (g->nhid) { for (int i = 0; i < g->nhid; i++) SetWindowPos(g->hid[i], HWND_BOTTOM, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW); g->nhid = 0; }
  Find f = find(g); HWND w = g->w && IsWindow(g->w) ? g->w : f.best ? f.best : f.dlg;
  g->state = CLOSING; g->closing = 1; g->asked = 0; g->tClose = GetTickCount64();
  if (w) PostMessageW(w, WM_CLOSE, 0, 0); else TerminateProcess(g->h, 0); // ohne Fenster gibt es nichts, was man bitten könnte
}
static void drop(Game *g) { if (CUR == g) { CUR = NULL; if (!IsIconic(HOST)) { front(HOST); holdFront(); } } if (g->state == WAIT_WIN) cover(0); say("GONE %lu", g->pid); CloseHandle(g->h); ZeroMemory(g, sizeof *g); }

static Game *byPid(DWORD p) { for (int i = 0; i < MAXG; i++) if (G[i].used && G[i].pid == p) return &G[i]; return NULL; }
static void line(char *s) {
  char c[16] = ""; unsigned long pid = 0; int a = 0; sscanf(s, "%15s %lu %d", c, &pid, &a); Game *g = byPid(pid);
  if (!strcmp(c, "add") && !g) {
    tFront = 0;
    HANDLE h = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE, FALSE, pid); if (!h) { say("GONE %lu", pid); return; }
    for (int i = 0; i < MAXG; i++) if (!G[i].used) { g = &G[i]; ZeroMemory(g, sizeof *g); g->used = 1; g->pid = g->wpid = pid; g->h = h; g->embed = a; g->t0 = GetTickCount64(); if (a && !IsIconic(HOST)) cover(1); return; }
    CloseHandle(h); return;
  }
  if (!g) { if (pid) say("GONE %lu", pid); return; }
  if (!strcmp(c, "home")) goHome(g, a); else if (!strcmp(c, "resume")) goGame(g); else if (!strcmp(c, "close")) doClose(g);
  else if (!strcmp(c, "toggle")) { if (hostSeen()) say("GO %lu", pid); else { if (IsIconic(HOST)) ShowWindow(HOST, SW_RESTORE); front(HOST); holdFront(); } }
  else if (!strcmp(c, "kill")) { DWORD p[32]; int n = family(g->pid, p, 32); while (n-- > 1) { HANDLE h = OpenProcess(PROCESS_TERMINATE, FALSE, p[n]); if (h) { TerminateProcess(h, 1); CloseHandle(h); } } TerminateProcess(g->h, 1); }
  else if (!strcmp(c, "recover")) { // der Helfer wurde neu gestartet, während das Spiel angehalten und versteckt war
    char *q = strrchr(s, ' '); g->suspended = 1; thaw(g); HWND w = (HWND)(ULONG_PTR)_strtoui64(q ? q : "0", NULL, 10); if (IsWindow(w)) ShowWindowAsync(w, SW_SHOWNA); }
}
// F11 und Alt+Enter im Spiel schalten das Vollbild des Launchers um, das Spiel folgt seiner Größe. Dem Emulator dürfen sie nicht in die Hände fallen:
// Sein eigenes Vollbild würde sofort wieder auf das Launcher-Fenster verkleinert.
static void fullKeys(void) {
  static int have; int want = CUR && CUR->w && GetForegroundWindow() == CUR->w; if (want == have) return; have = want;
  if (want) { RegisterHotKey(MSGW, 1, MOD_NOREPEAT, VK_F11); RegisterHotKey(MSGW, 2, MOD_ALT | MOD_NOREPEAT, VK_RETURN); } else { UnregisterHotKey(MSGW, 1); UnregisterHotKey(MSGW, 2); }
}
static void tick(void) {
  ULONGLONG now = GetTickCount64();
  int ic = IsIconic(HOST); if (ic != hostIconic) { hostIconic = ic; say(ic ? "MIN" : "RESTORE"); }
  seeHost(GetForegroundWindow()); keepFront(now); fullKeys();
  for (int i = 0; i < MAXG; i++) { Game *g = &G[i]; if (!g->used) continue;
    if (!alive(g)) { drop(g); continue; }
    if (g->state == CLOSING) {
      ULONGLONG d = now - g->tClose; if (g->closing && d > 1200 && !g->asked) { Find f = find(g); if (f.dlg) { g->asked = 1; front(f.dlg); say("ASK %lu", g->pid); } }
      if (g->closing && d > 8000) { g->closing = 0; say("STUCK %lu", g->pid); }
      continue;
    }
    if (g->w && !IsWindow(g->w)) { if (CUR == g) CUR = NULL; g->w = NULL; g->styled = 0; if (g->state != HIDDEN) { g->state = WAIT_WIN; g->t0 = now; } }
    if (g->state == WAIT_WIN && g->embed) {
      Find f = find(g);
      if (f.best && f.best == g->cand) { if (now - g->tCand >= 350) {
        g->w = f.best; g->cand = NULL; GetWindowThreadProcessId(g->w, &g->wpid); g->styled = 0; g->told = 0; g->state = SHOWN; g->fixes = 0; strip(g); place(g, HOST, 0);
        // dem Spiel Zeit geben, sein erstes Bild in der neuen Größe zu zeichnen, erst dann nach vorn holen
        Sleep(250); CUR = g; raise(g); shown(g); if (f.dlg) front(f.dlg);
      } } else { g->cand = f.best; g->tCand = now; }
      if (g->state == WAIT_WIN && !g->told && f.dlg && now - g->t0 > 400) { g->told = 1; cover(0); say("DIALOG %lu", g->pid); front(f.dlg); }
      if (g->state == WAIT_WIN && !g->told && now - g->t0 > 20000) { g->told = 1; cover(0); if (f.best) front(f.best); say("NOWIN %lu", g->pid); }
    } else if (g->state == WAIT_WIN && !g->told && now - g->t0 > 300) { Find f = find(g); if (f.best || f.dlg || now - g->t0 > 15000) { g->told = 1; say("SHOWN %lu", g->pid); } }
    if (g->state == HIDDEN && g->w && !g->suspended && !g->nhid && !ic) { RECT r = hostRect(), q; GetWindowRect(g->w, &q); if (!EqualRect(&r, &q) && IsWindowVisible(g->w)) place(g, NULL, SWP_NOZORDER); } // läuft hinter dem Launcher weiter
    if (g == CUR && !ic) { // Das Spiel folgt dem Launcher-Fenster. Ändert es sich ständig selbst, geben wir nach ein paar Versuchen nach.
      RECT r = hostRect(), q; GetWindowRect(g->w, &q);
      static RECT last; if (!EqualRect(&r, &last)) { last = r; g->fixes = 0; }
      if (!EqualRect(&r, &q) && !IsIconic(g->w) && g->fixes < 40) { g->fixes++; strip(g); place(g, NULL, SWP_NOZORDER); }
      HWND f = GetForegroundWindow();
      if (f == HOST) { // jemand hat auf die Titelleiste geklickt: Spiel sofort wieder darüber, Fokus zurück nach dem Loslassen der Maus
        SetWindowPos(g->w, HWND_TOP, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE);
        if (!(GetAsyncKeyState(VK_LBUTTON) & 0x8000) && !(GetAsyncKeyState(VK_RBUTTON) & 0x8000)) { if (++wantFront > 4) { wantFront = 0; front(g->w); } } else wantFront = 0;
      } else { wantFront = 0; if (f == g->w && hostAbove(g->w)) SetWindowPos(g->w, HWND_TOP, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE); }
    }
  }
}
static void CALLBACK onFg(HWINEVENTHOOK h, DWORD e, HWND w, LONG o, LONG c, DWORD t, DWORD ms) {
  (void)h; (void)e; (void)o; (void)c; (void)t; (void)ms; seeHost(w);
  for (int i = 0; i < MAXG; i++) if (G[i].used && G[i].state == HIDDEN && G[i].w == w && !G[i].suspended && !tFront && GetTickCount64() - tLeft > 800) { goGame(&G[i]); return; } // über Alt+Tab zurückgeholt
  if (CUR && w == CUR->w) SetWindowPos(HOST, w, 0, 0, 0, 0, BASE | SWP_NOMOVE | SWP_NOSIZE);
}
static void CALLBACK onMove(HWINEVENTHOOK h, DWORD e, HWND w, LONG o, LONG c, DWORD t, DWORD ms) {
  (void)h; (void)e; (void)c; (void)t; (void)ms; if (CUR && w == HOST && o == OBJID_WINDOW && !IsIconic(HOST)) place(CUR, NULL, SWP_NOZORDER);
}

// ---------- Home-Knopf ----------
// Kommt aus zwei Threads, und manche Controller melden denselben Druck doppelt (Xbox-Nachbildung und eigenes Gerät)
static void home(void) { LONG64 n = GetTickCount64(), o = tHome; if (n - o < 600 || InterlockedCompareExchange64(&tHome, n, o) != o) return; say("HOME"); }
typedef struct { DWORD pkt; WORD b; BYTE lt, rt; SHORT x, y, x2, y2; } XState;
typedef DWORD (WINAPI *XGet)(DWORD, XState *);
static void xpad(void) { // Xbox-Knopf: steckt nur in der unbenannten Funktion 100 der XInput-DLL. Ersatz an jedem Pad: Ansicht + Menü eine Sekunde halten
  static XGet get; static int init, down[4]; static ULONGLONG hold[4], skip[4]; if (!init) { init = 1; HMODULE m = LoadLibraryW(L"xinput1_4.dll"); if (!m) m = LoadLibraryW(L"xinput1_3.dll"); if (m) { get = (XGet)(void *)GetProcAddress(m, (LPCSTR)100); if (!get) get = (XGet)(void *)GetProcAddress(m, "XInputGetState"); } }
  if (!get) return;
  ULONGLONG now = GetTickCount64();
  for (int i = 0; i < 4; i++) { if (now < skip[i]) continue; XState s; ZeroMemory(&s, sizeof s); if (get(i, &s)) { skip[i] = now + 3000; down[i] = 0; hold[i] = 0; continue; }
    int d = !!(s.b & 0x0400); if (d && !down[i]) home(); down[i] = d;
    if ((s.b & 0x0030) == 0x0030) { if (!hold[i]) hold[i] = now; else if (hold[i] != 1 && now - hold[i] >= 1000) { hold[i] = 1; home(); } } else hold[i] = 0; }
}
// Eigener Thread: Während ein Fenster umgeräumt wird oder ein Emulator hängt, ginge ein kurzer Druck sonst verloren
static DWORD WINAPI pads(LPVOID x) { (void)x; SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST); for (;;) { xpad(); Sleep(15); } return 0; }
// PlayStation- und Switch-Controller kommen als normale HID-Geräte
typedef struct { HANDLE h; int down; DWORD vid; } Pad; static Pad PADS[16];
static Pad *padOf(HANDLE h) {
  for (int i = 0; i < 16; i++) if (PADS[i].h == h) return &PADS[i];
  for (int i = 0; i < 16; i++) if (!PADS[i].h) { RID_DEVICE_INFO d; UINT n = sizeof d; d.cbSize = n; PADS[i].h = h; PADS[i].vid = (int)GetRawInputDeviceInfoW(h, RIDI_DEVICEINFO, &d, &n) > 0 ? d.hid.dwVendorId : 0; return &PADS[i]; }
  return NULL;
}
static int homeBit(DWORD vid, HANDLE dev, BYTE *r, DWORD n) { // 1 gedrückt, 0 nicht, -1 Bericht sagt nichts dazu
  if (vid == 0x054C) { if (r[0] == 0x31 && n > 11) return r[11] & 1; if (r[0] == 0x11 && n > 9) return r[9] & 1; }
  else if (vid == 0x057E) { if (r[0] == 0x30 && n > 4) return !!(r[4] & 0x10); }
  else return -1;
  if (r[0] != 0x01 && r[0] != 0x3F) return -1;
  static BYTE pre[16384]; UINT pn = sizeof pre; if ((int)GetRawInputDeviceInfoW(dev, RIDI_PREPARSEDDATA, pre, &pn) <= 0) return -1;
  USAGE u[64]; ULONG un = 64; if (HidP_GetUsages(HidP_Input, HID_USAGE_PAGE_BUTTON, 0, u, &un, (PHIDP_PREPARSED_DATA)pre, (PCHAR)r, n) != HIDP_STATUS_SUCCESS) return -1;
  for (ULONG i = 0; i < un; i++) if (u[i] == 13) return 1;
  return 0;
}
static void raw(HRAWINPUT hr) {
  static BYTE b[4096]; UINT n = sizeof b; if ((int)GetRawInputData(hr, RID_INPUT, b, &n, sizeof(RAWINPUTHEADER)) <= 0) return; RAWINPUT *r = (RAWINPUT *)b; if (r->header.dwType != RIM_TYPEHID) return;
  Pad *p = padOf(r->header.hDevice); if (!p) return;
  for (DWORD i = 0; i < r->data.hid.dwCount; i++) { int d = homeBit(p->vid, p->h, r->data.hid.bRawData + i * r->data.hid.dwSizeHid, r->data.hid.dwSizeHid); if (d < 0) continue; if (d && !p->down) home(); p->down = d; }
}

static LRESULT CALLBACK proc(HWND w, UINT m, WPARAM a, LPARAM l) {
  if (m == WM_LINE) { line((char *)l); free((void *)l); return 0; }
  if (m == WM_EOF) { for (int i = 0; i < MAXG; i++) if (G[i].used) unstyle(&G[i]); ExitProcess(0); }
  if (m == WM_TIMER) { if (!IsWindow(HOST)) { PostMessageW(w, WM_EOF, 0, 0); return 0; } tick(); return 0; }
  if (m == WM_HOTKEY) { say("FULL"); return 0; }
  if (m == WM_INPUT) { raw((HRAWINPUT)l); return DefWindowProcW(w, m, a, l); }
  if (m == WM_INPUT_DEVICE_CHANGE && a == GIDC_REMOVAL) { for (int i = 0; i < 16; i++) if (PADS[i].h == (HANDLE)l) ZeroMemory(&PADS[i], sizeof PADS[i]); return 0; }
  return DefWindowProcW(w, m, a, l);
}
static DWORD WINAPI reader(LPVOID x) {
  (void)x; HANDLE in = GetStdHandle(STD_INPUT_HANDLE); char b[256]; int n = 0; char c; DWORD k;
  while (ReadFile(in, &c, 1, &k, NULL) && k) { if (c == '\n') { b[n] = 0; char *s = malloc(n + 1); memcpy(s, b, n + 1); PostMessageW(MSGW, WM_LINE, 0, (LPARAM)s); n = 0; } else if (n < 255 && c != '\r') b[n++] = c; }
  PostMessageW(MSGW, WM_EOF, 0, 0); return 0;
}
int WINAPI wWinMain(HINSTANCE hi, HINSTANCE hp, LPWSTR cmd, int show) {
  (void)hp; (void)show; HMODULE u = GetModuleHandleW(L"user32.dll"), nt = GetModuleHandleW(L"ntdll.dll");
  BOOL (WINAPI *dpi)(HANDLE) = (void *)GetProcAddress(u, "SetProcessDpiAwarenessContext"); if (dpi) dpi((HANDLE)-4);
  NtSuspend = (NtPR)(void *)GetProcAddress(nt, "NtSuspendProcess"); NtResume = (NtPR)(void *)GetProcAddress(nt, "NtResumeProcess");
  HOST = (HWND)(ULONG_PTR)_wcstoui64(cmd, NULL, 10); if (!IsWindow(HOST)) return 2;
  WNDCLASSW c; ZeroMemory(&c, sizeof c); c.lpfnWndProc = proc; c.hInstance = hi; c.lpszClassName = L"B2FKonsole"; RegisterClassW(&c);
  MSGW = CreateWindowExW(0, c.lpszClassName, L"", 0, 0, 0, 0, 0, HWND_MESSAGE, NULL, hi, NULL);
  RAWINPUTDEVICE d[2] = { { 1, 5, RIDEV_INPUTSINK | RIDEV_DEVNOTIFY, MSGW }, { 1, 4, RIDEV_INPUTSINK | RIDEV_DEVNOTIFY, MSGW } }; RegisterRawInputDevices(d, 2, sizeof d[0]);
  SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, NULL, onFg, 0, 0, WINEVENT_OUTOFCONTEXT);
  DWORD hostPid; DWORD hostTid = GetWindowThreadProcessId(HOST, &hostPid); SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, NULL, onMove, hostPid, hostTid, WINEVENT_OUTOFCONTEXT);
  hostIconic = IsIconic(HOST); SetTimer(MSGW, 1, 50, NULL); CreateThread(NULL, 0, reader, NULL, 0, NULL); CreateThread(NULL, 0, pads, NULL, 0, NULL); say("READY");
  MSG m; while (GetMessageW(&m, NULL, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); } return 0;
}
