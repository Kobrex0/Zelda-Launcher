@echo off
setlocal
cd /d "%~dp0"
set "VER=2.03"
title Boat2Frendian %VER% zusammensetzen
tasklist /fi "imagename eq The Legend of Zelda Launcher.exe" 2>nul | find /i "Zelda" >nul && (
  echo Bitte schliesse zuerst den alten Launcher und starte diese Datei dann noch einmal.
  pause
  exit /b 1
)
tasklist /fi "imagename eq Boat2Frendian.exe" 2>nul | find /i "Boat2Frendian" >nul && (
  echo Bitte schliesse zuerst Boat2Frendian und starte diese Datei dann noch einmal.
  pause
  exit /b 1
)
rem Datenordner = Ordner ueber Download (Dokumente\Zelda Launcher oder schon Dokumente\Boat2Frendian)
for %%R in ("%~dp0..") do set "ROOT=%%~fR"
for %%R in ("%ROOT%") do set "ROOTNAME=%%~nxR"
for %%R in ("%ROOT%\..") do set "DOCS=%%~fR"
rem Muell-Ordner suchen (mit ue), sonst anlegen
set "MUELL="
for /d %%D in ("..\M*ll") do set "MUELL=%%~fD"
if not defined MUELL ( mkdir "..\Muell" & set "MUELL=%ROOT%\Muell" )
for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm"') do set "STAMP=%%T"
set "ALT=%MUELL%\Alte Version %STAMP%"
echo Setze Boat2Frendian %VER% zusammen ...
rem Das Zip wird gleich im Backup-Ordner zusammengesetzt und von dort entpackt (spart eine Kopie): Backups\Version x, wird nie geloescht
set "BK=%ROOT%\Backups\Version %VER%"
mkdir "%BK%" 2>nul
set "ZIP=%BK%\Boat2Frendian-%VER%.zip"
rem genau die Teile dieser Version (ein uebrig gebliebener Teil einer aelteren Version wird nicht mitgenommen)
set "LIST=ZeldaLauncher.zip.part00+ZeldaLauncher.zip.part01+ZeldaLauncher.zip.part02+ZeldaLauncher.zip.part03+ZeldaLauncher.zip.part04+ZeldaLauncher.zip.part05+ZeldaLauncher.zip.part06"
copy /y /b %LIST% "%ZIP%" >nul || ( echo Zusammensetzen fehlgeschlagen. & pause & exit /b 1 )
if exist "zelda-launcher-quellcode.tar.gz" copy /y "zelda-launcher-quellcode.tar.gz" "%BK%\Boat2Frendian-%VER%-Quellcode.tar.gz" >nul
rem Alte Launcher-Ordner (mit der .exe) in den Muell verschieben
mkdir "%ALT%" 2>nul
if exist "The Legend of Zelda Launcher\" move "The Legend of Zelda Launcher" "%ALT%\" >nul
if exist "..\The Legend of Zelda Launcher\" move "..\The Legend of Zelda Launcher" "%ALT%\" >nul
if exist "Boat2Frendian\" move "Boat2Frendian" "%ALT%\" >nul
if exist "..\Boat2Frendian\Boat2Frendian.exe" move "..\Boat2Frendian" "%ALT%\" >nul
echo Entpacke die neue Version ...
rem tar ist in Windows 10/11 eingebaut und viel schneller als PowerShell (Expand-Archive). Nur falls es fehlt: PowerShell.
mkdir "Boat2Frendian" 2>nul
set "OK="
where tar >nul 2>nul && tar -xf "%ZIP%" -C "Boat2Frendian" && if exist "Boat2Frendian\Boat2Frendian.exe" set "OK=1"
if not defined OK powershell -NoProfile -Command "Expand-Archive -Force -LiteralPath '%ZIP%' -DestinationPath 'Boat2Frendian'"
if not exist "Boat2Frendian\Boat2Frendian.exe" ( echo Entpacken fehlgeschlagen. & pause & exit /b 1 )
rem Zusammensetz-Dateien dieser Version in den Muell legen, sie werden nicht mehr gebraucht
mkdir "%ALT%\Zusammensetz-Dateien" 2>nul
move ZeldaLauncher.zip.part* "%ALT%\Zusammensetz-Dateien\" >nul
set "RENAME="
set "B2F_COPY=%TEMP%\boat2frendian-ordner-umbenennen.bat"
if /i "%ROOTNAME%"=="Zelda Launcher" if not exist "%DOCS%\Boat2Frendian\" if exist "ORDNER-UMBENENNEN.bat" copy /y "ORDNER-UMBENENNEN.bat" "%B2F_COPY%" >nul && set "RENAME=1"
echo.
echo Fertig! Boat2Frendian %VER% ist ausgepackt.
echo Backup dieser Version: "%BK%"
echo Die alte Version und die Zusammensetz-Dateien liegen im Muell-Ordner.
echo Einstellungen und Spielstaende bleiben wie bisher.
rem Desktop-Verknuepfung zur Boat2Frendian.exe: gibt es sie schon, nur das Ziel auffrischen, sonst fragen (J = ja, N = nein).
rem Zieht der Ordner gleich noch um, stellt ORDNER-UMBENENNEN.bat die Verknuepfung selbst um.
set "B2F_EXE=%~dp0Boat2Frendian\Boat2Frendian.exe"
powershell -NoProfile -Command "if (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Boat2Frendian.lnk')) { exit 3 }"
if errorlevel 3 goto verknuepfen
echo.
choice /c JN /n /m "Desktop-Verknuepfung zu Boat2Frendian anlegen? [J/N] "
if errorlevel 2 goto weiter
:verknuepfen
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; try { $l=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Boat2Frendian.lnk')); $l.TargetPath=$env:B2F_EXE; $l.WorkingDirectory=Split-Path $env:B2F_EXE; $l.IconLocation=$env:B2F_EXE+',0'; $l.Save() } catch { exit 1 }"
if errorlevel 1 ( echo Die Desktop-Verknuepfung konnte nicht angelegt werden. Der Rest ist fertig. ) else ( echo Die Desktop-Verknuepfung ist da. )
:weiter
if defined RENAME (
  echo.
  echo Gleich wird der Ordner "Dokumente\Zelda Launcher" in "Dokumente\Boat2Frendian" umbenannt.
  echo Das macht ORDNER-UMBENENNEN.bat in einem eigenen Fenster, sobald dieses hier zu ist.
) else (
  start "" "Boat2Frendian"
)
pause
if not defined RENAME goto ende
rem Das Umbenennen laeuft aus dem Temp-Ordner, sobald dieses Fenster zu ist (solange es offen ist, ist der Ordner belegt)
set "B2F_FROM=%~dp0."
cd /d "%USERPROFILE%"
start "Boat2Frendian: Ordner umbenennen" cmd /c ""%B2F_COPY%" run"
:ende
(goto) 2>nul & move "%~f0" "%ALT%\Zusammensetz-Dateien\" >nul
