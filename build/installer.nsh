!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "x64.nsh"

!define MDZIP_CLSID "{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}"
; The preview handler's class for plain Markdown files: a class of its own, so
; Markdown never gets .mdz behaviour.
!define MDZIP_MD_CLSID "{5B4B0C7E-2B53-4E43-9C3E-3F7C1A6D2E91}"
!define MDZIP_PREVIEW_IID "{8895b1c6-b41f-4c1c-a562-0D564250836F}"
!define MDZIP_PROGID "MDZip.Studio.Document"
; Separate ProgID for .md so plain Markdown does NOT inherit the .mdz preview handler.
!define MDZIP_MD_PROGID "MDZip.Studio.Markdown"
!define MDZIP_CAPABILITIES "Software\MDZip Studio\Capabilities"
!define MDZIP_RUNTIME_URL "https://aka.ms/dotnet/10.0/windowsdesktop-runtime-win-x64.exe"

; The Markdown extensions Studio opens: the ones Windows' Markdown previewers
; handle. Same list as electron/lib/markdown-extensions.js (a test checks).
!macro ForEachMarkdownExtension MACRO
  !insertmacro ${MACRO} ".md"
  !insertmacro ${MACRO} ".markdown"
  !insertmacro ${MACRO} ".mdown"
  !insertmacro ${MACRO} ".mkdn"
  !insertmacro ${MACRO} ".mkd"
  !insertmacro ${MACRO} ".mdwn"
  !insertmacro ${MACRO} ".mdtxt"
  !insertmacro ${MACRO} ".mdtext"
!macroend

; List Studio as a candidate for a Markdown extension (no default hijack): it
; appears under "Open with" and can be chosen in Settings > Default apps.
!macro AddMarkdownOpenWith EXT
  WriteRegStr HKLM "Software\Classes\${EXT}\OpenWithProgids" "${MDZIP_MD_PROGID}" ""
  WriteRegStr HKLM "${MDZIP_CAPABILITIES}\FileAssociations" "${EXT}" "${MDZIP_MD_PROGID}"
!macroend

; The Capabilities values go with their key; only the OpenWithProgids value
; is left to remove. The keys stay: other apps may have values in them.
!macro RemoveMarkdownOpenWith EXT
  DeleteRegValue HKLM "Software\Classes\${EXT}\OpenWithProgids" "${MDZIP_MD_PROGID}"
!macroend

; Studio's Markdown preview for an extension, unless another program's
; preview is already registered for it machine-wide. (A per-user one, such
; as PowerToys', wins over this anyway.)
!macro AddMarkdownPreview EXT
  ReadRegStr $0 HKLM "Software\Classes\${EXT}\ShellEx\${MDZIP_PREVIEW_IID}" ""
  ${If} $0 == ""
  ${OrIf} $0 == "${MDZIP_MD_CLSID}"
    WriteRegStr HKLM "Software\Classes\${EXT}\ShellEx\${MDZIP_PREVIEW_IID}" "" "${MDZIP_MD_CLSID}"
  ${EndIf}
!macroend

!macro RemoveMarkdownPreview EXT
  ReadRegStr $0 HKLM "Software\Classes\${EXT}\ShellEx\${MDZIP_PREVIEW_IID}" ""
  ${If} $0 == "${MDZIP_MD_CLSID}"
    DeleteRegKey HKLM "Software\Classes\${EXT}\ShellEx\${MDZIP_PREVIEW_IID}"
    DeleteRegKey /ifempty HKLM "Software\Classes\${EXT}\ShellEx"
  ${EndIf}
!macroend

!ifndef BUILD_UNINSTALLER
Var ExplorerIntegrationCheckbox
Var InstallExplorerIntegration
Var MakeMdDefaultCheckbox
Var MakeMdDefault
Var MarkdownPreviewCheckbox
Var MarkdownPreview

Function CustomizeInstallScopePage
  FindWindow $0 "#32770" "" $HWNDPARENT

  FindWindow $1 "Static" "$(selectUserMode)" $0
  SendMessage $1 ${WM_SETTEXT} 0 \
    "STR:Explorer integration is available only with an all-users installation."

  FindWindow $1 "Button" "$(forAll)" $0
  SendMessage $1 ${WM_SETTEXT} 0 \
    "STR:All users (enables optional Explorer integration)"

  FindWindow $2 "Button" "" $0 $1
  ${If} $2 != 0
    SendMessage $2 ${WM_SETTEXT} 0 \
      "STR:Just me (application only)"
  ${EndIf}
FunctionEnd

!define MUI_PAGE_CUSTOMFUNCTION_SHOW CustomizeInstallScopePage

; Sets the installer's header (title and subtitle), which is always visible,
; unlike the details list. MUI's own MUI_HEADER_TEXT isn't defined yet when
; this file is included; 1037 and 1038 are the header's title and subtitle.
!macro MdzipHeaderText TITLE SUBTITLE
  Push $R0
  GetDlgItem $R0 $HWNDPARENT 1037
  SendMessage $R0 ${WM_SETTEXT} 0 "STR:${TITLE}"
  GetDlgItem $R0 $HWNDPARENT 1038
  SendMessage $R0 ${WM_SETTEXT} 0 "STR:${SUBTITLE}"
  Pop $R0
!macroend

; File Explorer previews need the .NET 10 Desktop Runtime (a COM component
; can't bundle its own runtime). The download (~60 MB) and install can take
; minutes, so say so, show progress, and recover instead of hanging (#21):
; mdzip-get-runtime.ps1 retries a stalled download, a busy Windows Installer
; (1618, e.g. left over from a killed attempt) is waited out, and failures
; offer Retry. /SD IDCANCEL keeps a silent install from waiting on a dialog.
Function EnsureDotNetDesktopRuntime
  Push $0
  Push $1

  ; Already installed? IfFileExists takes a wildcard only in the last part of
  ; a path ("10.*\WindowsBase.dll" never matched, so every install downloaded
  ; the runtime), so look in each 10.x folder.
  FindFirst $0 $1 "$PROGRAMFILES64\dotnet\shared\Microsoft.WindowsDesktop.App\10.*"
runtime_find:
  StrCmp $1 "" runtime_missing
  IfFileExists "$PROGRAMFILES64\dotnet\shared\Microsoft.WindowsDesktop.App\$1\WindowsBase.dll" runtime_found
  FindNext $0 $1
  Goto runtime_find
runtime_found:
  FindClose $0
  DetailPrint "The Microsoft .NET 10 Desktop Runtime is already installed ($1)."
  Goto runtime_ready
runtime_missing:
  FindClose $0

  SetDetailsView show
  File "/oname=$PLUGINSDIR\mdzip-get-runtime.ps1" "${BUILD_RESOURCES_DIR}\mdzip-get-runtime.ps1"

runtime_download:
  ; The header is always visible; the details list may not be scrolled down.
  !insertmacro MdzipHeaderText "Downloading the .NET 10 Desktop Runtime"     "File Explorer previews need it. The download is about 60 MB."
  DetailPrint "Downloading the Microsoft .NET 10 Desktop Runtime for File Explorer previews (about 60 MB)..."
  nsExec::ExecToLog \
    '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\mdzip-get-runtime.ps1" -Uri "${MDZIP_RUNTIME_URL}" -OutFile "$PLUGINSDIR\windowsdesktop-runtime.exe"'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION|MB_RETRYCANCEL \
      "MDZip Studio couldn't download the Microsoft .NET 10 Desktop Runtime, which File Explorer previews need.$\r$\n$\r$\nCheck your internet connection, then choose Retry. Cancel stops the installation." \
      /SD IDCANCEL IDRETRY runtime_download
    Abort
  ${EndIf}

  StrCpy $1 0
runtime_install:
  !insertmacro MdzipHeaderText "Installing the .NET 10 Desktop Runtime"     "This can take several minutes. Please don't close Setup."
  DetailPrint "Installing the Microsoft .NET 10 Desktop Runtime. This can take several minutes..."
  ExecWait '"$PLUGINSDIR\windowsdesktop-runtime.exe" /install /quiet /norestart' $0
  ; 1618: another installation is running. Wait up to 5 minutes for it.
  ${If} $0 == 1618
  ${AndIf} $1 < 10
    IntOp $1 $1 + 1
    !insertmacro MdzipHeaderText "Waiting for another installation"       "Another installation is still running. Trying again in 30 seconds ($1 of 10)..."
    DetailPrint "Another installation is in progress. Trying again in 30 seconds ($1 of 10)..."
    Sleep 30000
    Goto runtime_install
  ${EndIf}
  ${If} $0 != 0
  ${AndIf} $0 != 3010
    MessageBox MB_ICONEXCLAMATION|MB_RETRYCANCEL \
      "The Microsoft .NET 10 Desktop Runtime installer stopped with error $0.$\r$\n$\r$\nIf another installation or Windows Update is running, wait for it to finish, then choose Retry. Cancel stops the installation." \
      /SD IDCANCEL IDRETRY runtime_install
    Abort
  ${EndIf}
  DetailPrint "The Microsoft .NET 10 Desktop Runtime is installed."
  !insertmacro MdzipHeaderText "$(MUI_TEXT_INSTALLING_TITLE)" "$(MUI_TEXT_INSTALLING_SUBTITLE)"

runtime_ready:
  Pop $1
  Pop $0
FunctionEnd

!macro customInit
  StrCpy $InstallExplorerIntegration "0"
  StrCpy $MakeMdDefault "0"
  ; Markdown previews come with Explorer integration unless turned off, here
  ; (/mdzipNoMarkdownPreview) or by unchecking them in an earlier install.
  StrCpy $MarkdownPreview "1"
  SetRegView 64
  ReadRegStr $R1 HKLM "Software\MDZip\Studio" "MarkdownPreview"
  ${If} $R1 == "off"
    StrCpy $MarkdownPreview "0"
  ${EndIf}
  SetRegView lastused
  ${GetParameters} $R0
  ${GetOptions} $R0 "/mdzipExplorerIntegration" $R1
  ${IfNot} ${Errors}
    StrCpy $InstallExplorerIntegration "1"
  ${EndIf}
  ${GetOptions} $R0 "/mdzipMakeMdDefault" $R1
  ${IfNot} ${Errors}
    StrCpy $MakeMdDefault "1"
  ${EndIf}
  ${GetOptions} $R0 "/mdzipNoMarkdownPreview" $R1
  ${IfNot} ${Errors}
    StrCpy $MarkdownPreview "0"
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Function ExplorerIntegrationPageCreate
    ${If} $installMode != "all"
      Abort
    ${EndIf}

    GetDlgItem $0 $HWNDPARENT 1037
    SendMessage $0 0x000C 0 "STR:Windows Explorer integration"
    GetDlgItem $0 $HWNDPARENT 1038
    SendMessage $0 0x000C 0 "STR:Choose optional integration for the all-users installation."

    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    ${NSD_CreateCheckbox} 0 0 100% 14u \
      "Install Windows Explorer integration"
    Pop $ExplorerIntegrationCheckbox
    ${NSD_OnClick} $ExplorerIntegrationCheckbox ExplorerIntegrationClicked

    ${NSD_CreateLabel} 14u 15u 94% 24u \
      "Adds .mdz and Markdown file registration and previews of .mdz files. Installs the Microsoft .NET 10 Desktop Runtime if needed."
    Pop $0

    ${NSD_CreateCheckbox} 14u 44u 94% 14u \
      "Preview Markdown files too (.md, .markdown and the like)"
    Pop $MarkdownPreviewCheckbox

    ${NSD_CreateLabel} 28u 59u 88% 24u \
      "If another program previews them, such as PowerToys, its preview is the one File Explorer shows."
    Pop $0

    ${NSD_CreateCheckbox} 0 88u 100% 14u \
      "Make MDZip Studio the default editor for .md files"
    Pop $MakeMdDefaultCheckbox

    ${NSD_CreateLabel} 14u 104u 94% 28u \
      "Optional. Windows protects an existing .md default, so this applies only when .md has no current default; otherwise confirm via Open with > Always or Settings > Default apps."
    Pop $0

    ; Explorer integration is the recommended default for all-users installs.
    StrCpy $InstallExplorerIntegration "1"
    ${NSD_Check} $ExplorerIntegrationCheckbox

    ; Changing the .md default is opt-in (left unchecked by default).
    StrCpy $MakeMdDefault "0"

    ${If} $MarkdownPreview == "1"
      ${NSD_Check} $MarkdownPreviewCheckbox
    ${EndIf}

    nsDialogs::Show
  FunctionEnd

  ; Markdown previews are part of Explorer integration.
  Function ExplorerIntegrationClicked
    Pop $0
    ${NSD_GetState} $ExplorerIntegrationCheckbox $0
    ${If} $0 == ${BST_CHECKED}
      EnableWindow $MarkdownPreviewCheckbox 1
    ${Else}
      EnableWindow $MarkdownPreviewCheckbox 0
    ${EndIf}
  FunctionEnd

  Function ExplorerIntegrationPageLeave
    ${NSD_GetState} $ExplorerIntegrationCheckbox $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $InstallExplorerIntegration "1"
    ${Else}
      StrCpy $InstallExplorerIntegration "0"
    ${EndIf}

    ${NSD_GetState} $MakeMdDefaultCheckbox $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $MakeMdDefault "1"
    ${Else}
      StrCpy $MakeMdDefault "0"
    ${EndIf}

    ${NSD_GetState} $MarkdownPreviewCheckbox $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $MarkdownPreview "1"
    ${Else}
      StrCpy $MarkdownPreview "0"
    ${EndIf}
  FunctionEnd

  Page custom ExplorerIntegrationPageCreate ExplorerIntegrationPageLeave
!macroend
!endif

!macro customInstall
  SetRegView 64

  ${If} $installMode == "all"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayName \
      "MDZip Studio (All Users)"
  ${Else}
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayName \
      "MDZip Studio (Current User)"
  ${EndIf}

  ${If} $InstallExplorerIntegration == "1"
  ${AndIf} $installMode == "all"
    Call EnsureDotNetDesktopRuntime

    ; Release any loaded preview-handler binaries before an upgrade replaces them.
    nsExec::ExecToLog 'taskkill /F /IM prevhost.exe'

    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}" "" "MDZip Preview Handler"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}" "AppID" "${MDZIP_CLSID}"
    WriteRegDWORD HKLM "Software\Classes\CLSID\${MDZIP_CLSID}" "DisableLowILProcessIsolation" 1
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}\InprocServer32" "" \
      "$INSTDIR\resources\preview-handler\mdz.WinPrev.comhost.dll"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}\InprocServer32" "ThreadingModel" "Apartment"

    WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_CLSID}" "" "MDZip Preview Handler"
    WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_CLSID}" "DllSurrogate" "Prevhost.exe"

    ; Markdown previews: the same DLL, its own class and AppID (one preview
    ; host process per class). Remembered when turned off, so an upgrade,
    ; silent or not, keeps them off; a real uninstall forgets it.
    ${If} $MarkdownPreview == "1"
      DeleteRegValue HKLM "Software\MDZip\Studio" "MarkdownPreview"
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}" "" "MDZip Markdown Preview Handler"
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}" "AppID" "${MDZIP_MD_CLSID}"
      WriteRegDWORD HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}" "DisableLowILProcessIsolation" 1
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}\InprocServer32" "" \
        "$INSTDIR\resources\preview-handler\mdz.WinPrev.comhost.dll"
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}\InprocServer32" "ThreadingModel" "Apartment"
      WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_MD_CLSID}" "" "MDZip Markdown Preview Handler"
      WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_MD_CLSID}" "DllSurrogate" "Prevhost.exe"
      WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" \
        "${MDZIP_MD_CLSID}" "MDZip Markdown Preview Handler"
      !insertmacro ForEachMarkdownExtension AddMarkdownPreview
    ${Else}
      WriteRegStr HKLM "Software\MDZip\Studio" "MarkdownPreview" "off"
    ${EndIf}

    ; Studio's Help > System Integration can turn the preview off for
    ; everyone; it records that here, and an upgrade keeps it off (the
    ; entries themselves are removed by the old version's uninstaller).
    ReadRegStr $1 HKLM "Software\MDZip\Studio" "ExplorerPreview"
    ${If} $1 != "off"
      WriteRegStr HKLM "Software\Classes\.mdz\ShellEx\${MDZIP_PREVIEW_IID}" "" "${MDZIP_CLSID}"
      ; Also where Windows looks whichever app is the default for .mdz: another
      ; app that takes over .mdz can replace the .mdz key, ShellEx and all, and
      ; Studio's file type is only consulted while Studio is the default. Left
      ; alone if another program's preview is already there.
      ReadRegStr $0 HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${MDZIP_PREVIEW_IID}" ""
      ${If} $0 == ""
      ${OrIf} $0 == "${MDZIP_CLSID}"
        WriteRegStr HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${MDZIP_PREVIEW_IID}" "" "${MDZIP_CLSID}"
      ${EndIf}
    ${EndIf}
    WriteRegStr HKLM "Software\Classes\.mdz\OpenWithProgids" "${MDZIP_PROGID}" ""
    ; System fallback default for .mdz (our own extension, no incumbent to
    ; respect). A per-user UserChoice still overrides this when present.
    WriteRegStr HKLM "Software\Classes\.mdz" "" "${MDZIP_PROGID}"

    WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}" "" "MDZip Document"
    WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}\DefaultIcon" "" \
      "$INSTDIR\resources\file-icons\mdz.ico"
    ${If} $1 != "off"
      WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}\ShellEx\${MDZIP_PREVIEW_IID}" "" "${MDZIP_CLSID}"
    ${EndIf}
    WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}\shell\open\command" "" \
      '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'

    ; Dedicated .md ProgID: open command + icon only, no .mdz preview handler.
    WriteRegStr HKLM "Software\Classes\${MDZIP_MD_PROGID}" "" "Markdown Document"
    WriteRegStr HKLM "Software\Classes\${MDZIP_MD_PROGID}\DefaultIcon" "" \
      "$INSTDIR\resources\file-icons\md.ico"
    WriteRegStr HKLM "Software\Classes\${MDZIP_MD_PROGID}\shell\open\command" "" \
      '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'

    !insertmacro ForEachMarkdownExtension AddMarkdownOpenWith

    WriteRegStr HKLM "${MDZIP_CAPABILITIES}" "ApplicationName" "MDZip Studio"
    WriteRegStr HKLM "${MDZIP_CAPABILITIES}" "ApplicationDescription" \
      "Create, edit, validate, and preview MDZip documents."
    WriteRegStr HKLM "${MDZIP_CAPABILITIES}\FileAssociations" ".mdz" "${MDZIP_PROGID}"
    WriteRegStr HKLM "Software\RegisteredApplications" "MDZip Studio" "${MDZIP_CAPABILITIES}"

    ${If} $MakeMdDefault == "1"
      ; Best-effort per-user default. Windows 10/11 protects an existing .md
      ; UserChoice, so this only takes effect when .md has no current default.
      ; In all-users (elevated) installs HKCU is the setup account's hive, so
      ; the end user may still need to confirm via Open with > Always.
      WriteRegStr HKCU "Software\Classes\.md" "" "${MDZIP_MD_PROGID}"
    ${EndIf}

    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" \
      "${MDZIP_CLSID}" "MDZip Preview Handler"
  ${EndIf}

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro RemoveExplorerIntegration
  ReadRegStr $0 HKLM "Software\Classes\.mdz\ShellEx\${MDZIP_PREVIEW_IID}" ""
  ${If} $0 == "${MDZIP_CLSID}"
    DeleteRegKey HKLM "Software\Classes\.mdz\ShellEx\${MDZIP_PREVIEW_IID}"
  ${EndIf}
  ReadRegStr $0 HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${MDZIP_PREVIEW_IID}" ""
  ${If} $0 == "${MDZIP_CLSID}"
    DeleteRegKey HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${MDZIP_PREVIEW_IID}"
    DeleteRegKey /ifempty HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx"
    DeleteRegKey /ifempty HKLM "Software\Classes\SystemFileAssociations\.mdz"
  ${EndIf}
  DeleteRegValue HKLM "Software\Classes\.mdz\OpenWithProgids" "${MDZIP_PROGID}"
  !insertmacro ForEachMarkdownExtension RemoveMarkdownOpenWith

  ; Drop the .mdz fallback default only if it still points at Studio.
  ReadRegStr $0 HKLM "Software\Classes\.mdz" ""
  ${If} $0 == "${MDZIP_PROGID}"
    DeleteRegValue HKLM "Software\Classes\.mdz" ""
  ${EndIf}

  ; Drop the .md default only if it still points at Studio (don't clobber a
  ; choice the user later made for another editor). The Capabilities key, and
  ; its .md/.mdz FileAssociations values, are removed with the key below.
  ReadRegStr $0 HKCU "Software\Classes\.md" ""
  ${If} $0 == "${MDZIP_MD_PROGID}"
    DeleteRegValue HKCU "Software\Classes\.md" ""
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Classes\${MDZIP_MD_PROGID}\shell\open\command" ""
  ${If} $0 == '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
    DeleteRegKey HKLM "Software\Classes\${MDZIP_MD_PROGID}"
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Classes\${MDZIP_PROGID}\shell\open\command" ""
  ${If} $0 == '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
    DeleteRegKey HKLM "Software\Classes\${MDZIP_PROGID}"
  ${EndIf}

  ReadRegStr $0 HKLM "Software\RegisteredApplications" "MDZip Studio"
  ${If} $0 == "${MDZIP_CAPABILITIES}"
    DeleteRegValue HKLM "Software\RegisteredApplications" "MDZip Studio"
  ${EndIf}
  DeleteRegKey HKLM "${MDZIP_CAPABILITIES}"

  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${MDZIP_CLSID}"
  ${If} $0 == "MDZip Preview Handler"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${MDZIP_CLSID}"
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Classes\CLSID\${MDZIP_CLSID}\InprocServer32" ""
  ${If} $0 == "$INSTDIR\resources\preview-handler\mdz.WinPrev.comhost.dll"
    DeleteRegKey HKLM "Software\Classes\CLSID\${MDZIP_CLSID}"
    DeleteRegKey HKLM "Software\Classes\AppID\${MDZIP_CLSID}"
  ${EndIf}

  !insertmacro ForEachMarkdownExtension RemoveMarkdownPreview
  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${MDZIP_MD_CLSID}"
  ${If} $0 == "MDZip Markdown Preview Handler"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${MDZIP_MD_CLSID}"
  ${EndIf}
  ReadRegStr $0 HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}\InprocServer32" ""
  ${If} $0 == "$INSTDIR\resources\preview-handler\mdz.WinPrev.comhost.dll"
    DeleteRegKey HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}"
    DeleteRegKey HKLM "Software\Classes\AppID\${MDZIP_MD_CLSID}"
  ${EndIf}
!macroend

!macro customUnInstall
  SetRegView 64
  nsExec::ExecToLog 'taskkill /F /IM prevhost.exe'
  !insertmacro RemoveExplorerIntegration
  ; A real uninstall forgets the preview's on/off setting; an upgrade keeps it.
  ${IfNot} ${isUpdated}
    DeleteRegValue HKLM "Software\MDZip\Studio" "ExplorerPreview"
    DeleteRegValue HKLM "Software\MDZip\Studio" "MarkdownPreview"
    DeleteRegKey /ifempty HKLM "Software\MDZip\Studio"
    DeleteRegKey /ifempty HKLM "Software\MDZip"
  ${EndIf}

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
