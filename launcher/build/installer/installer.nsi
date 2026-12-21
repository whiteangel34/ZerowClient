; ZerowClient installer - dark "Zerow" theme, per-user, no admin rights needed.
; Artwork comes from brand/make_installer_art.py (sidebar.bmp, header.bmp, splash.bmp).
Unicode true
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "WinMessages.nsh"
!include "FileFunc.nsh"

!define APP "ZerowClient"
!define VERSION "1.0.0"
!define PUBLISHER "TomboyHunters"
!define REPO "https://github.com/whiteangel34/ZerowClient"
!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"

; palette (RRGGBB) - same as the launcher
!define BG "0A0A0C"
!define FG "F2F2F4"
!define DIM "8C8C96"
!define PANEL "16161A"

Name "${APP}"
Caption "${APP} Setup"
OutFile "..\..\dist\ZerowClient-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText " "
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "FileDescription" "${APP} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "${PUBLISHER}"

Var ZwUpdate
Var ZwTitle
Var ZwText
Var ZwFont.Title
Var ZwFont.Body
Var ZwFont.Small
Var ZwRunLabel
Var ZwDeskLabel

; ---------------------------------------------------------------- look
!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_BGCOLOR "${BG}"
!define MUI_TEXTCOLOR "${FG}"
!define MUI_INSTFILESPAGE_COLORS "${FG} ${BG}"
!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"
!define MUI_WELCOMEFINISHPAGE_BITMAP "sidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "sidebar.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "header.bmp"
!define MUI_ABORTWARNING
!define MUI_UNABORTWARNING
!define MUI_CUSTOMFUNCTION_GUIINIT ZwGuiInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.ZwGuiInit

; ---------------------------------------------------------------- pages
!define MUI_PAGE_CUSTOMFUNCTION_PRE WelcomePre
!define MUI_PAGE_CUSTOMFUNCTION_SHOW WelcomeShow
!define MUI_WELCOMEPAGE_TITLE "$ZwTitle"
!define MUI_WELCOMEPAGE_TEXT "$ZwText"
!insertmacro MUI_PAGE_WELCOME

!define MUI_PAGE_CUSTOMFUNCTION_PRE DirPre
!define MUI_PAGE_CUSTOMFUNCTION_SHOW DirShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirLeave
!define MUI_PAGE_HEADER_TEXT "$(ZW_DirHead)"
!define MUI_PAGE_HEADER_SUBTEXT "$(ZW_DirSub)"
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(ZW_DirTop)"
!insertmacro MUI_PAGE_DIRECTORY

!define MUI_PAGE_CUSTOMFUNCTION_SHOW InstShow
!define MUI_PAGE_HEADER_TEXT "$(ZW_InstHead)"
!define MUI_PAGE_HEADER_SUBTEXT "$(ZW_InstSub)"
!define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "$(ZW_DoneHead)"
!define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "$(ZW_DoneSub)"
!insertmacro MUI_PAGE_INSTFILES

!define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishShow
!define MUI_FINISHPAGE_TITLE "$(ZW_FinTitle)"
!define MUI_FINISHPAGE_TEXT "$(ZW_FinText)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP}.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(ZW_Run)"
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(ZW_Desk)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopShortcut
!define MUI_FINISHPAGE_LINK "github.com/whiteangel34/ZerowClient"
!define MUI_FINISHPAGE_LINK_LOCATION "${REPO}"
!define MUI_FINISHPAGE_LINK_COLOR "${DIM}"
!define MUI_FINISHPAGE_NOREBOOTSUPPORT
!insertmacro MUI_PAGE_FINISH

!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.ConfirmShow
!define MUI_PAGE_HEADER_TEXT "$(ZW_UnHead)"
!define MUI_PAGE_HEADER_SUBTEXT "$(ZW_UnSub)"
!insertmacro MUI_UNPAGE_CONFIRM

!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.InstShow
!insertmacro MUI_UNPAGE_INSTFILES

!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.FinishShow
!define MUI_FINISHPAGE_TITLE "$(ZW_UnFinTitle)"
!define MUI_FINISHPAGE_TEXT "$(ZW_UnFinText)"
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "German"

; ---------------------------------------------------------------- texts
LangString ZW_Title       ${LANG_ENGLISH} "Welcome to ${APP}"
LangString ZW_Title       ${LANG_GERMAN}  "Willkommen bei ${APP}"
LangString ZW_UpTitle     ${LANG_ENGLISH} "Update ${APP}"
LangString ZW_UpTitle     ${LANG_GERMAN}  "${APP} aktualisieren"
LangString ZW_Text        ${LANG_ENGLISH} "The performance-first Minecraft launcher with its own in-game client.$\r$\n$\r$\n•   Zerow FPS engine and smooth frame pacing$\r$\n•   Friends, invites and joining singleplayer worlds$\r$\n•   Custom menus, shaders and resource packs$\r$\n•   AI Doctor for crashes and lag$\r$\n$\r$\nClick Next to continue."
LangString ZW_Text        ${LANG_GERMAN}  "Der Minecraft-Launcher, der auf Leistung gebaut ist - mit eigenem Ingame-Client.$\r$\n$\r$\n•   Zerow-FPS-Engine und flüssiges Frame-Pacing$\r$\n•   Freunde, Einladungen und Beitreten in Einzelspielerwelten$\r$\n•   Eigene Menüs, Shader und Ressourcenpakete$\r$\n•   AI Doctor bei Abstürzen und Lags$\r$\n$\r$\nKlicke auf Weiter, um fortzufahren."
LangString ZW_UpText      ${LANG_ENGLISH} "${APP} is already installed in:$\r$\n$INSTDIR$\r$\n$\r$\nSetup will update it to version ${VERSION}. Your worlds, profiles, friends and settings stay exactly as they are.$\r$\n$\r$\nClick Next to update."
LangString ZW_UpText      ${LANG_GERMAN}  "${APP} ist bereits installiert in:$\r$\n$INSTDIR$\r$\n$\r$\nDas Setup aktualisiert auf Version ${VERSION}. Deine Welten, Profile, Freunde und Einstellungen bleiben genau so, wie sie sind.$\r$\n$\r$\nKlicke auf Weiter, um zu aktualisieren."
LangString ZW_Foot        ${LANG_ENGLISH} "v${VERSION}   ·   installs for your Windows user   ·   no admin needed"
LangString ZW_Foot        ${LANG_GERMAN}  "v${VERSION}   ·   nur für deinen Windows-Benutzer   ·   keine Adminrechte"
LangString ZW_DirHead     ${LANG_ENGLISH} "Install location"
LangString ZW_DirHead     ${LANG_GERMAN}  "Installationsort"
LangString ZW_DirSub      ${LANG_ENGLISH} "Choose where ${APP} should live."
LangString ZW_DirSub      ${LANG_GERMAN}  "Wähle, wohin ${APP} installiert wird."
LangString ZW_DirTop      ${LANG_ENGLISH} "${APP} will be installed into this folder. Your game data is kept separately in %APPDATA%\.zerow."
LangString ZW_DirTop      ${LANG_GERMAN}  "${APP} wird in diesen Ordner installiert. Deine Spieldaten liegen getrennt in %APPDATA%\.zerow."
LangString ZW_InstHead    ${LANG_ENGLISH} "Installing"
LangString ZW_InstHead    ${LANG_GERMAN}  "Wird installiert"
LangString ZW_InstSub     ${LANG_ENGLISH} "Hang tight, ${APP} is being set up."
LangString ZW_InstSub     ${LANG_GERMAN}  "Einen Moment, ${APP} wird eingerichtet."
LangString ZW_DoneHead    ${LANG_ENGLISH} "Done"
LangString ZW_DoneHead    ${LANG_GERMAN}  "Fertig"
LangString ZW_DoneSub     ${LANG_ENGLISH} "${APP} was installed."
LangString ZW_DoneSub     ${LANG_GERMAN}  "${APP} wurde installiert."
LangString ZW_StClose     ${LANG_ENGLISH} "Closing the running launcher..."
LangString ZW_StClose     ${LANG_GERMAN}  "Laufender Launcher wird geschlossen..."
LangString ZW_StFiles     ${LANG_ENGLISH} "Copying ${APP}..."
LangString ZW_StFiles     ${LANG_GERMAN}  "${APP} wird kopiert..."
LangString ZW_StLinks     ${LANG_ENGLISH} "Creating shortcuts..."
LangString ZW_StLinks     ${LANG_GERMAN}  "Verknüpfungen werden erstellt..."
LangString ZW_StDone      ${LANG_ENGLISH} "Finishing up..."
LangString ZW_StDone      ${LANG_GERMAN}  "Wird abgeschlossen..."
LangString ZW_FinTitle    ${LANG_ENGLISH} "You're all set."
LangString ZW_FinTitle    ${LANG_GERMAN}  "Alles bereit."
LangString ZW_FinText     ${LANG_ENGLISH} "${APP} is installed. On first launch, sign in with your Microsoft account and pick a version - that's it."
LangString ZW_FinText     ${LANG_GERMAN}  "${APP} ist installiert. Beim ersten Start meldest du dich mit deinem Microsoft-Konto an und wählst eine Version - fertig."
LangString ZW_Run         ${LANG_ENGLISH} "Launch ${APP} now"
LangString ZW_Run         ${LANG_GERMAN}  "${APP} jetzt starten"
LangString ZW_Desk        ${LANG_ENGLISH} "Create a desktop shortcut"
LangString ZW_Desk        ${LANG_GERMAN}  "Desktop-Verknüpfung erstellen"
LangString ZW_UnHead      ${LANG_ENGLISH} "Uninstall ${APP}"
LangString ZW_UnHead      ${LANG_GERMAN}  "${APP} deinstallieren"
LangString ZW_UnSub       ${LANG_ENGLISH} "The launcher will be removed. Your game data stays."
LangString ZW_UnSub       ${LANG_GERMAN}  "Der Launcher wird entfernt. Deine Spieldaten bleiben."
LangString ZW_UnFinTitle  ${LANG_ENGLISH} "${APP} was removed"
LangString ZW_UnFinTitle  ${LANG_GERMAN}  "${APP} wurde entfernt"
LangString ZW_UnFinText   ${LANG_ENGLISH} "Your worlds, profiles and settings were kept in %APPDATA%\.zerow. Delete that folder yourself if you don't need them anymore.$\r$\n$\r$\nThanks for playing with Zerow."
LangString ZW_UnFinText   ${LANG_GERMAN}  "Deine Welten, Profile und Einstellungen wurden in %APPDATA%\.zerow behalten. Lösche den Ordner selbst, wenn du sie nicht mehr brauchst.$\r$\n$\r$\nDanke, dass du mit Zerow spielst."

; ---------------------------------------------------------------- theme helpers
; Built for both the installer and the uninstaller (un. prefix).
!macro ZW_THEME UN

; Window frame: dark background, no etched separator lines, no branding text.
Function ${UN}ZwFrame
  Push $0
  GetDlgItem $0 $HWNDPARENT 1035
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 1036
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 1045
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 1028
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 1256
  ShowWindow $0 ${SW_HIDE}
  Pop $0
FunctionEnd

Function ${UN}ZwGuiInit
  SetCtlColors $HWNDPARENT "${FG}" "${BG}"
  ; dark title bar (Windows 10 2004+ / 11; ignored on older systems)
  System::Call 'dwmapi::DwmSetWindowAttribute(p$HWNDPARENT,i20,*i1,i4)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p$HWNDPARENT,i35,*i0x000C0A0A,i4)'
  ; dark Back / Next / Cancel buttons (falls back to normal buttons on old Windows)
  Push $0
  GetDlgItem $0 $HWNDPARENT 1
  System::Call 'UXTHEME::SetWindowTheme(p$0,w"DarkMode_Explorer",n)'
  GetDlgItem $0 $HWNDPARENT 2
  System::Call 'UXTHEME::SetWindowTheme(p$0,w"DarkMode_Explorer",n)'
  GetDlgItem $0 $HWNDPARENT 3
  System::Call 'UXTHEME::SetWindowTheme(p$0,w"DarkMode_Explorer",n)'
  Pop $0
  CreateFont $ZwFont.Title "Segoe UI Semibold" 15 600
  CreateFont $ZwFont.Body "Segoe UI" 9 400
  CreateFont $ZwFont.Small "Segoe UI" 8 400
  Push $0
  Push $1
  CreateFont $1 "Segoe UI Semibold" 10 600
  GetDlgItem $0 $HWNDPARENT 1037
  SendMessage $0 ${WM_SETFONT} $1 0
  GetDlgItem $0 $HWNDPARENT 1038
  SetCtlColors $0 "${DIM}" "${BG}"
  SendMessage $0 ${WM_SETFONT} $ZwFont.Body 0
  Pop $1
  Pop $0
  Call ${UN}ZwFrame
FunctionEnd

; Colour every control of the inner page dark. Input: $R8 = inner dialog.
Function ${UN}ZwDarkInner
  Push $R9
  SetCtlColors $R8 "${FG}" "${BG}"
  StrCpy $R9 0
  loop:
    FindWindow $R9 "" "" $R8 $R9
    StrCmp $R9 0 done
    SetCtlColors $R9 "${FG}" "${BG}"
    SendMessage $R9 ${WM_SETFONT} $ZwFont.Body 0
    Goto loop
  done:
  Pop $R9
FunctionEnd

; Flat white progress line on a dark rail. Input: $R8 = inner dialog.
Function ${UN}ZwProgress
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  GetDlgItem $0 $R8 1004
  System::Call 'UXTHEME::SetWindowTheme(p$0,w" ",w" ")'
  System::Call 'user32::SetWindowLong(p$0,i-20,i0)'
  SendMessage $0 ${PBM_SETBARCOLOR} 0 0xF4F2F2
  SendMessage $0 ${CCM_SETBKCOLOR} 0 0x1A1616
  ; make it a slim 4px line, vertically centred where the old bar was
  System::Call "*(i,i,i,i)p.r1"
  System::Call 'user32::GetWindowRect(p$0,p$1)'
  System::Call 'user32::MapWindowPoints(p0,p$R8,p$1,i2)'
  System::Call "*$1(i.r2,i.r3,i.r4,i.r5)"
  System::Free $1
  IntOp $4 $4 - $2
  IntOp $5 $5 - $3
  IntOp $5 $5 / 2
  IntOp $3 $3 + $5
  IntOp $3 $3 - 2
  System::Call 'user32::SetWindowPos(p$0,p0,i$2,i$3,i$4,i4,i0x34)'
  ; status line in bright text above it
  GetDlgItem $1 $R8 1006
  SetCtlColors $1 "${FG}" "${BG}"
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Full-window pages (welcome/finish): modern fonts for title and text.
Function ${UN}ZwFullFonts
  ; $R7 = title control, $R8 = text control
  SendMessage $R7 ${WM_SETFONT} $ZwFont.Title 0
  SendMessage $R8 ${WM_SETFONT} $ZwFont.Body 0
  SetCtlColors $R8 "${FG}" "${BG}"
FunctionEnd

!macroend
!insertmacro ZW_THEME ""
!insertmacro ZW_THEME "un."

; ---------------------------------------------------------------- page callbacks
Function .onInit
  StrCpy $ZwUpdate 0
  ReadRegStr $0 HKCU "Software\${APP}" "InstallDir"
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\${APP}.exe"
    StrCpy $ZwUpdate 1
    StrCpy $INSTDIR $0
  ${EndIf}
  IfSilent nosplash
    InitPluginsDir
    File "/oname=$PLUGINSDIR\splash.bmp" "splash.bmp"
    AdvSplash::show 1100 280 220 -1 "$PLUGINSDIR\splash"
    Pop $0
  nosplash:
FunctionEnd

Function WelcomePre
  ${If} $ZwUpdate == 1
    StrCpy $ZwTitle "$(ZW_UpTitle)"
    StrCpy $ZwText "$(ZW_UpText)"
  ${Else}
    StrCpy $ZwTitle "$(ZW_Title)"
    StrCpy $ZwText "$(ZW_Text)"
  ${EndIf}
FunctionEnd

Function WelcomeShow
  Call ZwFrame
  StrCpy $R7 $mui.WelcomePage.Title
  StrCpy $R8 $mui.WelcomePage.Text
  Call ZwFullFonts
  ${NSD_CreateLabel} 120u 179u 195u 10u "$(ZW_Foot)"
  Pop $0
  SetCtlColors $0 "${DIM}" "${BG}"
  SendMessage $0 ${WM_SETFONT} $ZwFont.Small 0
FunctionEnd

Function DirPre
  ; updates go to the existing folder - no need to ask again
  ${If} $ZwUpdate == 1
    Abort
  ${EndIf}
FunctionEnd

; ZerowClient always gets a folder of its own: picking e.g. Desktop installs to Desktop\ZerowClient,
; so uninstalling can never delete files that are not ours.
Function DirLeave
  Push $0
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "${APP}"
    StrCpy $INSTDIR "$INSTDIR\${APP}"
  ${EndIf}
  Pop $0
FunctionEnd

Function DirShow
  Call ZwFrame
  FindWindow $R8 "#32770" "" $HWNDPARENT
  Call ZwDarkInner
  ; the classic group box frame looks out of place on dark - drop it
  GetDlgItem $0 $R8 1020
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $R8 1019
  SetCtlColors $0 "${FG}" "${PANEL}"
  System::Call 'UXTHEME::SetWindowTheme(p$0,w"DarkMode_CFD",n)'
  GetDlgItem $0 $R8 1001
  System::Call 'UXTHEME::SetWindowTheme(p$0,w"DarkMode_Explorer",n)'
  GetDlgItem $0 $R8 1023
  SetCtlColors $0 "${DIM}" "${BG}"
  GetDlgItem $0 $R8 1024
  SetCtlColors $0 "${DIM}" "${BG}"
FunctionEnd

Function InstShow
  Call ZwFrame
  FindWindow $R8 "#32770" "" $HWNDPARENT
  Call ZwDarkInner
  Call ZwProgress
FunctionEnd

; Themed check boxes ignore text colours (black on dark), so the boxes keep
; their modern look and get a separate clickable label next to them.
!macro ZW_CHECK_LABEL CHECK TOP TEXT OUTVAR FUNC
  ${If} ${CHECK} != 0
    SendMessage ${CHECK} ${WM_SETTEXT} 0 "STR:"
    System::Call "*(i0,i0,i11,i10)p.r1"
    System::Call 'user32::MapDialogRect(p$mui.FinishPage,p$1)'
    System::Call "*$1(i,i,i.r2,i.r3)"
    System::Free $1
    System::Call 'user32::SetWindowPos(p${CHECK},p0,i0,i0,i$2,i$3,i0x16)'
    ${NSD_CreateLabel} 133u ${TOP}u 180u 10u "${TEXT}"
    Pop ${OUTVAR}
    SetCtlColors ${OUTVAR} "${FG}" "${BG}"
    SendMessage ${OUTVAR} ${WM_SETFONT} $ZwFont.Body 0
    ${NSD_OnClick} ${OUTVAR} ${FUNC}
  ${EndIf}
!macroend

Function FinishShow
  Call ZwFrame
  StrCpy $R7 $mui.FinishPage.Title
  StrCpy $R8 $mui.FinishPage.Text
  Call ZwFullFonts
  ; finish page layout: title 10u, text 45u (40u tall), options at 90u / 110u
  !insertmacro ZW_CHECK_LABEL $mui.FinishPage.Run 90 "$(ZW_Run)" $ZwRunLabel ToggleRun
  !insertmacro ZW_CHECK_LABEL $mui.FinishPage.ShowReadme 110 "$(ZW_Desk)" $ZwDeskLabel ToggleDesk
  SendMessage $mui.FinishPage.ShowReadme ${BM_SETCHECK} ${BST_CHECKED} 0
  SendMessage $mui.FinishPage.Link ${WM_SETFONT} $ZwFont.Small 0
FunctionEnd

Function ToggleRun
  Pop $0
  ${NSD_GetState} $mui.FinishPage.Run $0
  ${If} $0 == ${BST_CHECKED}
    ${NSD_Uncheck} $mui.FinishPage.Run
  ${Else}
    ${NSD_Check} $mui.FinishPage.Run
  ${EndIf}
FunctionEnd

Function ToggleDesk
  Pop $0
  ${NSD_GetState} $mui.FinishPage.ShowReadme $0
  ${If} $0 == ${BST_CHECKED}
    ${NSD_Uncheck} $mui.FinishPage.ShowReadme
  ${Else}
    ${NSD_Check} $mui.FinishPage.ShowReadme
  ${EndIf}
FunctionEnd

Function DesktopShortcut
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${APP}.exe"
FunctionEnd

Function un.ConfirmShow
  Call un.ZwFrame
  FindWindow $R8 "#32770" "" $HWNDPARENT
  Call un.ZwDarkInner
  GetDlgItem $0 $R8 1000
  SetCtlColors $0 "${FG}" "${PANEL}"
FunctionEnd

Function un.InstShow
  Call un.ZwFrame
  FindWindow $R8 "#32770" "" $HWNDPARENT
  Call un.ZwDarkInner
  Call un.ZwProgress
FunctionEnd

Function un.FinishShow
  Call un.ZwFrame
  StrCpy $R7 $mui.FinishPage.Title
  StrCpy $R8 $mui.FinishPage.Text
  Call un.ZwFullFonts
FunctionEnd

; ---------------------------------------------------------------- install
Section "Install"
  SetDetailsPrint textonly
  DetailPrint "$(ZW_StClose)"
  SetDetailsPrint none
  ; close a running launcher first so files can be replaced
  nsExec::Exec 'taskkill /IM "${APP}.exe" /F'
  Pop $0

  SetDetailsPrint textonly
  DetailPrint "$(ZW_StFiles)"
  SetDetailsPrint none
  SetOutPath "$INSTDIR"
  File /r "..\..\dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Uninstall ${APP}.exe"

  SetDetailsPrint textonly
  DetailPrint "$(ZW_StLinks)"
  SetDetailsPrint none
  CreateDirectory "$SMPROGRAMS\${APP}"
  CreateShortcut "$SMPROGRAMS\${APP}\${APP}.lnk" "$INSTDIR\${APP}.exe"
  ${If} ${Silent}
    CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${APP}.exe"
  ${EndIf}

  SetDetailsPrint textonly
  DetailPrint "$(ZW_StDone)"
  SetDetailsPrint none
  WriteRegStr HKCU "Software\${APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\${APP}.exe"
  WriteRegStr HKCU "${UNINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "URLInfoAbout" "${REPO}"
  WriteRegStr HKCU "${UNINST}" "HelpLink" "${REPO}/issues"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Uninstall ${APP}.exe"'
  WriteRegStr HKCU "${UNINST}" "QuietUninstallString" '"$INSTDIR\Uninstall ${APP}.exe" /S'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST}" "EstimatedSize" "$0"
  SetDetailsPrint textonly
  DetailPrint "$(ZW_DoneSub)"
SectionEnd

Section "Uninstall"
  SetDetailsPrint none
  nsExec::Exec 'taskkill /IM "${APP}.exe" /F'
  Pop $0
  ; the app only - your worlds, profiles and settings in %APPDATA%\.zerow stay
  ; only ever remove a folder that really is ZerowClient's (named after it and holding its exe)
  Push $0
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 == "${APP}"
  ${AndIf} ${FileExists} "$INSTDIR\${APP}.exe"
    RMDir /r "$INSTDIR"
  ${Else}
    Delete "$INSTDIR\Uninstall ${APP}.exe"
    RMDir "$INSTDIR"
  ${EndIf}
  Pop $0
  Delete "$DESKTOP\${APP}.lnk"
  RMDir /r "$SMPROGRAMS\${APP}"
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegKey HKCU "Software\${APP}"
SectionEnd
