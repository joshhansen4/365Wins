; Installs for the current user only, so Windows does not ask for an administrator.
Unicode true
!include MUI2.nsh
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\365Wins"
Name "365Wins"
OutFile "..\dist\365Wins Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\365Wins"
RequestExecutionLevel user
SetCompressor zlib
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\365Wins.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open 365Wins"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section
  SetOutPath "$INSTDIR"
  File /r /x locales "..\dist\365Wins-win32-x64\*.*"
  SetOutPath "$INSTDIR\locales"
  File "..\dist\365Wins-win32-x64\locales\en-US.pak"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\365Wins.lnk" "$INSTDIR\365Wins.exe"
  CreateShortcut "$DESKTOP\365Wins.lnk" "$INSTDIR\365Wins.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "365Wins"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\365Wins.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

; Journal entries live in %APPDATA%\365Wins and are left in place.
Section "Uninstall"
  Delete "$SMPROGRAMS\365Wins.lnk"
  Delete "$DESKTOP\365Wins.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
