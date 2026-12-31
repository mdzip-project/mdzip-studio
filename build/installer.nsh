!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "x64.nsh"

!define MDZIP_CLSID "{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}"
; The preview handler's class for plain Markdown files: a class of its own, so
; Markdown never gets .mdz behaviour.
!define MDZIP_MD_CLSID "{5B4B0C7E-2B53-4E43-9C3E-3F7C1A6D2E91}"
!define MDZIP_PREVIEW_IID "{8895b1c6-b41f-4c1c-a562-0D564250836F}"
; The .mdz thumbnail provider, in the same DLL. Windows runs it in a
; dllhost.exe, so it needs no AppID.
!define MDZIP_THUMB_CLSID "{BCF97231-E9B4-4860-8093-C871C0F4CB6D}"
!define MDZIP_THUMB_IID "{e357fccd-a995-4576-b01f-234630154e96}"
; The .mdz filter for Windows Search, a DLL of its own: its class, and the
; persistent handler that ties it to the file type.
!define MDZIP_SEARCH_CLSID "{7C0F2E5B-4D36-4B0A-9E57-2A6D81C3F94E}"
!define MDZIP_SEARCH_HANDLER "{A3D5E1C2-6B7F-4E08-8C19-5F20B4D7E63A}"
!define MDZIP_FILTER_IID "{89BCB740-6119-101A-BCB7-00DD010655AF}"
!define MDZIP_PROGID "MDZip.Studio.Document"
; Separate ProgID for .md so plain Markdown does NOT inherit the .mdz preview handler.
!define MDZIP_MD_PROGID "MDZip.Studio.Markdown"
!define MDZIP_MMD_PROGID "MDZip.Studio.Mermaid"
!define MDZIP_CAPABILITIES "Software\MDZip Studio\Capabilities"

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

; Mermaid diagram files: "Open with" only, never the default. Same list as
; electron/lib/markdown-extensions.js (a test checks).
!macro ForEachMermaidExtension MACRO
  !insertmacro ${MACRO} ".mmd"
  !insertmacro ${MACRO} ".mermaid"
!macroend

!macro AddMermaidOpenWith EXT
  WriteRegStr HKLM "Software\Classes\${EXT}\OpenWithProgids" "${MDZIP_MMD_PROGID}" ""
  WriteRegStr HKLM "${MDZIP_CAPABILITIES}\FileAssociations" "${EXT}" "${MDZIP_MMD_PROGID}"
!macroend

!macro RemoveMermaidOpenWith EXT
  DeleteRegValue HKLM "Software\Classes\${EXT}\OpenWithProgids" "${MDZIP_MMD_PROGID}"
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

; Studio's shell extension for .mdz files, preview or thumbnail, in the places
; Windows looks for it. SystemFileAssociations is where it looks whichever app
; is the default for .mdz: another app that takes over .mdz can replace the
; .mdz key, ShellEx and all, and Studio's file type is only consulted while
; Studio is the default. Left alone there if another program's is already set.
!macro AddMdzShellEx IID CLSID
  WriteRegStr HKLM "Software\Classes\.mdz\ShellEx\${IID}" "" "${CLSID}"
  WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}\ShellEx\${IID}" "" "${CLSID}"
  ReadRegStr $0 HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${IID}" ""
  ${If} $0 == ""
  ${OrIf} $0 == "${CLSID}"
    WriteRegStr HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${IID}" "" "${CLSID}"
  ${EndIf}
!macroend

; (Those of Studio's file type go with its key.)
!macro RemoveMdzShellEx IID CLSID
  ReadRegStr $0 HKLM "Software\Classes\.mdz\ShellEx\${IID}" ""
  ${If} $0 == "${CLSID}"
    DeleteRegKey HKLM "Software\Classes\.mdz\ShellEx\${IID}"
  ${EndIf}
  ReadRegStr $0 HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${IID}" ""
  ${If} $0 == "${CLSID}"
    DeleteRegKey HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx\${IID}"
    DeleteRegKey /ifempty HKLM "Software\Classes\SystemFileAssociations\.mdz\ShellEx"
    DeleteRegKey /ifempty HKLM "Software\Classes\SystemFileAssociations\.mdz"
  ${EndIf}
!macroend

; Takes the search DLL out of the way of the files to be removed. Windows
; Search may have it loaded, so it can't be deleted, only renamed, and only on
; its own drive. Its process isn't ended: Windows then stops reading .mdz files
; for a while, and misses the ones that change meanwhile. A copy still in use
; is left in the temp folder, or in Studio's folder when that's on another
; drive, and goes the next time.
!macro ReleaseSearchDll
  Delete "$TEMP\mdz_win_search.*.old"
  Delete "$INSTDIR\mdz_win_search.*.old"
  StrCpy $0 "$INSTDIR\resources\preview-handler\mdz_win_search.dll"
  Delete "$0"
  ${If} ${FileExists} "$0"
    System::Call 'kernel32::GetTickCount() i .r1'
    StrCpy $2 $TEMP 2
    StrCpy $3 $INSTDIR 2
    ${If} $2 == $3
      Rename "$0" "$TEMP\mdz_win_search.$1.old"
    ${EndIf}
    ${If} ${FileExists} "$0"
      Rename "$0" "$INSTDIR\mdz_win_search.$1.old"
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

; Ends the processes Windows runs the preview DLL in, which keep it locked: previews'
; prevhost.exe, and the dllhost.exe that has it loaded for thumbnails (others
; belong to other programs). By Sysnative, as this installer is 32-bit, and a
; 32-bit taskkill can't see what a 64-bit process has loaded.
!macro EndPreviewHosts
  nsExec::ExecToLog '"$WINDIR\Sysnative\taskkill.exe" /F /IM prevhost.exe'
  Pop $0
  nsExec::ExecToLog '"$WINDIR\Sysnative\taskkill.exe" /F /IM dllhost.exe /FI "MODULES eq mdz_win_prev.dll"'
  Pop $0
!macroend

!ifndef BUILD_UNINSTALLER
Var ExplorerIntegrationCheckbox
Var InstallExplorerIntegration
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


!macro customInit
  StrCpy $InstallExplorerIntegration "0"
  ; Markdown previews come with Explorer integration unless turned off, here
  ; (/mdzipNoMarkdownPreview) or by unchecking them in an earlier install.
  StrCpy $MarkdownPreview "1"
  SetRegView 64
  ReadRegStr $R1 HKLM "Software\MDZip\Studio" "MarkdownPreview"
  ${If} $R1 == "off"
    StrCpy $MarkdownPreview "0"
  ${EndIf}
  ; Keep Explorer integration that an earlier install put in, even when this
  ; one runs silently without /mdzipExplorerIntegration (an upgrade's old
  ; uninstaller removes it before this install would put it back). Read
  ; before that uninstaller runs; the options page, when shown, still decides.
  ReadRegStr $R1 HKLM "Software\Classes\CLSID\${MDZIP_CLSID}\InprocServer32" ""
  ${If} $R1 != ""
  ${AndIf} ${FileExists} "$R1"
    StrCpy $InstallExplorerIntegration "1"
  ${EndIf}
  SetRegView lastused
  ${GetParameters} $R0
  ${GetOptions} $R0 "/mdzipExplorerIntegration" $R1
  ${IfNot} ${Errors}
    StrCpy $InstallExplorerIntegration "1"
  ${EndIf}
  ; /mdzipMakeMdDefault, from older scripts, is accepted and ignored: Windows
  ; doesn't let an installer choose the default app. Studio offers to open
  ; the place to choose it on first run.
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
      "Adds .mdz and Markdown file registration, previews and thumbnails of .mdz files, and Windows Search inside them."
    Pop $0

    ${NSD_CreateCheckbox} 14u 44u 94% 14u \
      "Preview Markdown files too (.md, .markdown and the like)"
    Pop $MarkdownPreviewCheckbox

    ${NSD_CreateLabel} 28u 59u 88% 24u \
      "If another program already previews them, or PowerToys' Markdown preview is on, File Explorer shows that one."
    Pop $0

    ; Explorer integration is the recommended default for all-users installs.
    StrCpy $InstallExplorerIntegration "1"
    ${NSD_Check} $ExplorerIntegrationCheckbox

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
    ; End what still runs an earlier version's DLL, so the new one is used.
    !insertmacro EndPreviewHosts

    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}" "" "MDZip Preview Handler"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}" "AppID" "${MDZIP_CLSID}"
    WriteRegDWORD HKLM "Software\Classes\CLSID\${MDZIP_CLSID}" "DisableLowILProcessIsolation" 1
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}\InprocServer32" "" \
      "$INSTDIR\resources\preview-handler\mdz_win_prev.dll"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_CLSID}\InprocServer32" "ThreadingModel" "Apartment"

    WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_CLSID}" "" "MDZip Preview Handler"
    WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_CLSID}" "DllSurrogate" "Prevhost.exe"

    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_THUMB_CLSID}" "" "MDZip Thumbnail Provider"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_THUMB_CLSID}\InprocServer32" "" \
      "$INSTDIR\resources\preview-handler\mdz_win_prev.dll"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_THUMB_CLSID}\InprocServer32" "ThreadingModel" "Apartment"

    ; Windows Search inside .mdz files. The service isn't restarted, which can
    ; hold up searching for a long time on a large index: Windows reads files
    ; that are new or change from now on, and the others after its next restart.
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_CLSID}" "" "MDZip Search Filter"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_CLSID}\InprocServer32" "" \
      "$INSTDIR\resources\preview-handler\mdz_win_search.dll"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_CLSID}\InprocServer32" "ThreadingModel" "Both"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_HANDLER}" "" "MDZip Persistent Handler"
    WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_HANDLER}\PersistentAddinsRegistered\${MDZIP_FILTER_IID}" "" \
      "${MDZIP_SEARCH_CLSID}"
    ; Unless it's off in Studio's Help > System Integration, which records that
    ; here, or another program's filter is set up for .mdz.
    ReadRegStr $1 HKLM "Software\MDZip\Studio" "WindowsSearch"
    ReadRegStr $0 HKLM "Software\Classes\.mdz\PersistentHandler" ""
    ${If} $1 != "off"
    ${AndIf} $0 == ""
      WriteRegStr HKLM "Software\Classes\.mdz\PersistentHandler" "" "${MDZIP_SEARCH_HANDLER}"
    ${EndIf}

    ; Markdown previews: the same DLL, its own class and AppID (one preview
    ; host process per class). Remembered when turned off, so an upgrade,
    ; silent or not, keeps them off; a real uninstall forgets it.
    ${If} $MarkdownPreview == "1"
      DeleteRegValue HKLM "Software\MDZip\Studio" "MarkdownPreview"
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}" "" "MDZip Markdown Preview Handler"
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}" "AppID" "${MDZIP_MD_CLSID}"
      WriteRegDWORD HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}" "DisableLowILProcessIsolation" 1
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}\InprocServer32" "" \
        "$INSTDIR\resources\preview-handler\mdz_win_prev.dll"
      WriteRegStr HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}\InprocServer32" "ThreadingModel" "Apartment"
      WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_MD_CLSID}" "" "MDZip Markdown Preview Handler"
      WriteRegStr HKLM "Software\Classes\AppID\${MDZIP_MD_CLSID}" "DllSurrogate" "Prevhost.exe"
      WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" \
        "${MDZIP_MD_CLSID}" "MDZip Markdown Preview Handler"
      !insertmacro ForEachMarkdownExtension AddMarkdownPreview
    ${Else}
      WriteRegStr HKLM "Software\MDZip\Studio" "MarkdownPreview" "off"
    ${EndIf}

    ; Studio's Help > System Integration can turn the preview, and thumbnails
    ; with it, off for everyone; it records that here, and an upgrade keeps it off (the
    ; entries themselves are removed by the old version's uninstaller).
    ReadRegStr $1 HKLM "Software\MDZip\Studio" "ExplorerPreview"
    ${If} $1 != "off"
      !insertmacro AddMdzShellEx "${MDZIP_PREVIEW_IID}" "${MDZIP_CLSID}"
      !insertmacro AddMdzShellEx "${MDZIP_THUMB_IID}" "${MDZIP_THUMB_CLSID}"
    ${EndIf}
    WriteRegStr HKLM "Software\Classes\.mdz\OpenWithProgids" "${MDZIP_PROGID}" ""
    ; System fallback default for .mdz (our own extension, no incumbent to
    ; respect). A per-user UserChoice still overrides this when present.
    WriteRegStr HKLM "Software\Classes\.mdz" "" "${MDZIP_PROGID}"

    WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}" "" "MDZip Document"
    WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}\DefaultIcon" "" \
      "$INSTDIR\resources\file-icons\mdz.ico"
    ; Empty: Windows would otherwise put Studio's icon over a thumbnail's corner.
    WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}" "TypeOverlay" ""
    WriteRegStr HKLM "Software\Classes\${MDZIP_PROGID}\shell\open\command" "" \
      '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'

    ; Dedicated .md ProgID: open command + icon only, no .mdz preview handler.
    WriteRegStr HKLM "Software\Classes\${MDZIP_MD_PROGID}" "" "Markdown Document"
    WriteRegStr HKLM "Software\Classes\${MDZIP_MD_PROGID}\DefaultIcon" "" \
      "$INSTDIR\resources\file-icons\md.ico"
    WriteRegStr HKLM "Software\Classes\${MDZIP_MD_PROGID}\shell\open\command" "" \
      '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'

    !insertmacro ForEachMarkdownExtension AddMarkdownOpenWith

    WriteRegStr HKLM "Software\Classes\${MDZIP_MMD_PROGID}" "" "Mermaid Diagram"
    WriteRegStr HKLM "Software\Classes\${MDZIP_MMD_PROGID}\DefaultIcon" "" \
      "$INSTDIR\resources\file-icons\md.ico"
    WriteRegStr HKLM "Software\Classes\${MDZIP_MMD_PROGID}\shell\open\command" "" \
      '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
    !insertmacro ForEachMermaidExtension AddMermaidOpenWith

    WriteRegStr HKLM "${MDZIP_CAPABILITIES}" "ApplicationName" "MDZip Studio"
    WriteRegStr HKLM "${MDZIP_CAPABILITIES}" "ApplicationDescription" \
      "Create, edit, validate, and preview MDZip documents."
    WriteRegStr HKLM "${MDZIP_CAPABILITIES}\FileAssociations" ".mdz" "${MDZIP_PROGID}"
    WriteRegStr HKLM "Software\RegisteredApplications" "MDZip Studio" "${MDZIP_CAPABILITIES}"

    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" \
      "${MDZIP_CLSID}" "MDZip Preview Handler"
  ${EndIf}

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro RemoveExplorerIntegration
  !insertmacro RemoveMdzShellEx "${MDZIP_PREVIEW_IID}" "${MDZIP_CLSID}"
  !insertmacro RemoveMdzShellEx "${MDZIP_THUMB_IID}" "${MDZIP_THUMB_CLSID}"
  DeleteRegValue HKLM "Software\Classes\.mdz\OpenWithProgids" "${MDZIP_PROGID}"
  !insertmacro ForEachMarkdownExtension RemoveMarkdownOpenWith
  !insertmacro ForEachMermaidExtension RemoveMermaidOpenWith

  ; Drop the .mdz fallback default only if it still points at Studio.
  ReadRegStr $0 HKLM "Software\Classes\.mdz" ""
  ${If} $0 == "${MDZIP_PROGID}"
    DeleteRegValue HKLM "Software\Classes\.mdz" ""
  ${EndIf}

  ; Earlier versions could set this .md default; drop it only if it still
  ; points at Studio (don't clobber a choice made later for another editor). The Capabilities key, and
  ; its .md/.mdz FileAssociations values, are removed with the key below.
  ReadRegStr $0 HKCU "Software\Classes\.md" ""
  ${If} $0 == "${MDZIP_MD_PROGID}"
    DeleteRegValue HKCU "Software\Classes\.md" ""
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Classes\${MDZIP_MD_PROGID}\shell\open\command" ""
  ${If} $0 == '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
    DeleteRegKey HKLM "Software\Classes\${MDZIP_MD_PROGID}"
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Classes\${MDZIP_MMD_PROGID}\shell\open\command" ""
  ${If} $0 == '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
    DeleteRegKey HKLM "Software\Classes\${MDZIP_MMD_PROGID}"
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
  ; Up to 1.10 the preview was a .NET DLL; remove entries left naming it too.
  ${If} $0 == "$INSTDIR\resources\preview-handler\mdz_win_prev.dll"
  ${OrIf} $0 == "$INSTDIR\resources\preview-handler\mdz.WinPrev.comhost.dll"
    DeleteRegKey HKLM "Software\Classes\CLSID\${MDZIP_CLSID}"
    DeleteRegKey HKLM "Software\Classes\AppID\${MDZIP_CLSID}"
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Classes\CLSID\${MDZIP_THUMB_CLSID}\InprocServer32" ""
  ${If} $0 == "$INSTDIR\resources\preview-handler\mdz_win_prev.dll"
    DeleteRegKey HKLM "Software\Classes\CLSID\${MDZIP_THUMB_CLSID}"
  ${EndIf}

  ReadRegStr $0 HKLM "Software\Classes\.mdz\PersistentHandler" ""
  ${If} $0 == "${MDZIP_SEARCH_HANDLER}"
    DeleteRegKey HKLM "Software\Classes\.mdz\PersistentHandler"
  ${EndIf}
  ReadRegStr $0 HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_CLSID}\InprocServer32" ""
  ${If} $0 == "$INSTDIR\resources\preview-handler\mdz_win_search.dll"
    DeleteRegKey HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_CLSID}"
    DeleteRegKey HKLM "Software\Classes\CLSID\${MDZIP_SEARCH_HANDLER}"
  ${EndIf}

  !insertmacro ForEachMarkdownExtension RemoveMarkdownPreview
  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${MDZIP_MD_CLSID}"
  ${If} $0 == "MDZip Markdown Preview Handler"
    DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers" "${MDZIP_MD_CLSID}"
  ${EndIf}
  ReadRegStr $0 HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}\InprocServer32" ""
  ; Up to 1.10 the preview was a .NET DLL; remove entries left naming it too.
  ${If} $0 == "$INSTDIR\resources\preview-handler\mdz_win_prev.dll"
  ${OrIf} $0 == "$INSTDIR\resources\preview-handler\mdz.WinPrev.comhost.dll"
    DeleteRegKey HKLM "Software\Classes\CLSID\${MDZIP_MD_CLSID}"
    DeleteRegKey HKLM "Software\Classes\AppID\${MDZIP_MD_CLSID}"
  ${EndIf}
!macroend

!macro customUnInstall
  SetRegView 64
  ; Unregistered first, so File Explorer can't start the hosts again before
  ; the DLL is removed.
  !insertmacro RemoveExplorerIntegration
  !insertmacro EndPreviewHosts
  !insertmacro ReleaseSearchDll
  ; A real uninstall forgets what was turned off; an upgrade keeps it.
  ${IfNot} ${isUpdated}
    DeleteRegValue HKLM "Software\MDZip\Studio" "ExplorerPreview"
    DeleteRegValue HKLM "Software\MDZip\Studio" "MarkdownPreview"
    DeleteRegValue HKLM "Software\MDZip\Studio" "WindowsSearch"
    DeleteRegKey /ifempty HKLM "Software\MDZip\Studio"
    DeleteRegKey /ifempty HKLM "Software\MDZip"
  ${EndIf}

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
