// taste home : Strg+Pos1 druecken;  taste fenster <x> <y> <b> <h> : eigenes Fenster mit Fokus, bis der Prozess endet
#include <windows.h>
#include <string.h>
#include <stdlib.h>
int main(int c,char**v){ INPUT i[4]; ZeroMemory(i,sizeof i); if(!strcmp(v[1],"home")){ for(int j=0;j<4;j++) i[j].type=INPUT_KEYBOARD; i[0].ki.wVk=i[3].ki.wVk=VK_CONTROL; i[1].ki.wVk=i[2].ki.wVk=VK_HOME; i[1].ki.dwFlags=KEYEVENTF_EXTENDEDKEY; i[2].ki.dwFlags=KEYEVENTF_EXTENDEDKEY|KEYEVENTF_KEYUP; i[3].ki.dwFlags=KEYEVENTF_KEYUP; SendInput(4,i,sizeof i[0]); Sleep(100); return 0; }
 if(c<6) return 1; HWND w=CreateWindowA("STATIC","Anderes Fenster",WS_POPUP|WS_VISIBLE,atoi(v[2]),atoi(v[3]),atoi(v[4]),atoi(v[5]),0,0,0,0); SendInput(1,i,sizeof i[0]); SetForegroundWindow(w); MSG m; while(GetMessageA(&m,0,0,0)>0) DispatchMessageA(&m); return 0; }
