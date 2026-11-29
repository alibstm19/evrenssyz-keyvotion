Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !error "VERSION is required"
!endif
!ifndef APPDIR
  !error "APPDIR is required"
!endif
!ifndef OUTPUT
  !error "OUTPUT is required"
!endif

Name "Keyvotion Console"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Keyvotion Console"
RequestExecutionLevel user
SetCompressor /SOLID zlib
ShowInstDetails show
ShowUninstDetails show
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1055 "ProductName" "Keyvotion Console"
VIAddVersionKey /LANG=1055 "FileDescription" "Keyvotion Console Kurulum"
VIAddVersionKey /LANG=1055 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1055 "LegalCopyright" "Keyvotion"

!define MUI_ICON "${APPDIR}\resources\app\assets\icon.ico"
!define MUI_UNICON "${APPDIR}\resources\app\assets\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Keyvotion Console'a hoş geldiniz"
!define MUI_WELCOMEPAGE_TEXT "Projelerinizi, yapay zekâ ekibinizi ve görevlerinizi tek çalışma alanında yönetin.$\r$\n$\r$\nBu sihirbaz uygulamayı kullanıcı hesabınıza kurar. İlk açılışta tanıtımı izleyebilir, bağlantı kurmadan gezebilir veya model sağlayıcınızı ekleyebilirsiniz.$\r$\n$\r$\nGüncelleme yapıyorsanız açık Keyvotion pencerelerini kapatın."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Keyvotion Console.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Keyvotion Console'u aç"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Turkish"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Keyvotion Console Windows 10/11 x64 gerektirir."
    Abort
  ${EndIf}
FunctionEnd

Function .onVerifyInstDir
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "Keyvotion Console"
    Abort
  ${EndIf}
FunctionEnd

Section "Keyvotion Console"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "${APPDIR}\*.*"
  SetOverwrite on
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\Keyvotion Console"
  CreateShortcut "$SMPROGRAMS\Keyvotion Console\Keyvotion Console.lnk" "$INSTDIR\Keyvotion Console.exe" "" "$INSTDIR\resources\app\assets\icon.ico" 0
  CreateShortcut "$DESKTOP\Keyvotion Console.lnk" "$INSTDIR\Keyvotion Console.exe" "" "$INSTDIR\resources\app\assets\icon.ico" 0
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole" "DisplayName" "Keyvotion Console"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole" "DisplayIcon" "$INSTDIR\resources\app\assets\icon.ico,0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\Keyvotion Console.lnk"
  Delete "$SMPROGRAMS\Keyvotion Console\Keyvotion Console.lnk"
  RMDir "$SMPROGRAMS\Keyvotion Console"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeyvotionConsole"
  RMDir /r "$INSTDIR"
SectionEnd
