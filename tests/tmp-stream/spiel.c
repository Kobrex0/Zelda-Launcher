// Nachgebautes Spiel: Direct3D 11 mit Flip-Swapchain wie moderne Emulatoren, Farbe wechselt alle halbe Sekunde (gruen / gruen+blau)
#define COBJMACROS
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <stdio.h>
static LRESULT CALLBACK P(HWND w,UINT m,WPARAM a,LPARAM l){ if(m==WM_DESTROY){PostQuitMessage(0);return 0;} return DefWindowProcA(w,m,a,l);}
int main(int c,char**v){ (void)c;(void)v; SetProcessDPIAware(); WNDCLASSA k={0}; k.lpfnWndProc=P; k.lpszClassName="Spiel"; RegisterClassA(&k);
 HWND w=CreateWindowA("Spiel","Spiel",WS_OVERLAPPEDWINDOW|WS_VISIBLE,50,50,640,480,0,0,0,0);
 ID3D11Device*d=0; ID3D11DeviceContext*x=0; D3D_FEATURE_LEVEL fl; HRESULT h=D3D11CreateDevice(0,D3D_DRIVER_TYPE_HARDWARE,0,0,0,0,D3D11_SDK_VERSION,&d,&fl,&x); if(FAILED(h)) h=D3D11CreateDevice(0,D3D_DRIVER_TYPE_WARP,0,0,0,0,D3D11_SDK_VERSION,&d,&fl,&x); if(FAILED(h)) return 3;
 IDXGIDevice*g; IDXGIAdapter*ad; IDXGIFactory2*f; ID3D11Device_QueryInterface(d,&IID_IDXGIDevice,(void**)&g); IDXGIDevice_GetAdapter(g,&ad); IDXGIAdapter_GetParent(ad,&IID_IDXGIFactory2,(void**)&f);
 DXGI_SWAP_CHAIN_DESC1 s={0}; s.Format=DXGI_FORMAT_B8G8R8A8_UNORM; s.SampleDesc.Count=1; s.BufferUsage=DXGI_USAGE_RENDER_TARGET_OUTPUT; s.BufferCount=2; s.SwapEffect=DXGI_SWAP_EFFECT_FLIP_DISCARD; IDXGISwapChain1*sc; if(FAILED(IDXGIFactory2_CreateSwapChainForHwnd(f,(IUnknown*)d,w,&s,0,0,&sc))) return 4;
 int W=0,H=0; for(;;){ MSG m; while(PeekMessageA(&m,0,0,0,PM_REMOVE)){ if(m.message==WM_QUIT) return 0; TranslateMessage(&m); DispatchMessageA(&m);} 
  RECT r; GetClientRect(w,&r); if((r.right!=W||r.bottom!=H)&&r.right){ W=r.right;H=r.bottom; IDXGISwapChain1_ResizeBuffers(sc,0,W,H,DXGI_FORMAT_UNKNOWN,0); }
  ID3D11Texture2D*t; IDXGISwapChain1_GetBuffer(sc,0,&IID_ID3D11Texture2D,(void**)&t); ID3D11RenderTargetView*rv; ID3D11Device_CreateRenderTargetView(d,(ID3D11Resource*)t,0,&rv); static int n; n++; float q[4]={(n%16)/100.f,.8f,(GetTickCount()/500)%2?.8f:0,1}; ID3D11DeviceContext_ClearRenderTargetView(x,rv,q); ID3D11RenderTargetView_Release(rv); ID3D11Texture2D_Release(t); IDXGISwapChain1_Present(sc,1,0); }}
