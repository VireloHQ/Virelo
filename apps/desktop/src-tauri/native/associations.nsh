; Register an eligible per-user application. Windows owns the actual choice.
; Never replace an extension's default, PerceivedType or shell extensions.
!macro VireloExtensions Operation
  !insertmacro ${Operation} "mp4"
  !insertmacro ${Operation} "m4v"
  !insertmacro ${Operation} "mkv"
  !insertmacro ${Operation} "webm"
  !insertmacro ${Operation} "avi"
  !insertmacro ${Operation} "mov"
  !insertmacro ${Operation} "wmv"
  !insertmacro ${Operation} "flv"
  !insertmacro ${Operation} "f4v"
  !insertmacro ${Operation} "mpg"
  !insertmacro ${Operation} "mpeg"
  !insertmacro ${Operation} "vob"
  !insertmacro ${Operation} "mts"
  !insertmacro ${Operation} "m2ts"
  !insertmacro ${Operation} "ts"
  !insertmacro ${Operation} "3gp"
  !insertmacro ${Operation} "ogv"
  !insertmacro ${Operation} "asf"
  !insertmacro ${Operation} "divx"
  !insertmacro ${Operation} "mxf"
  !insertmacro ${Operation} "rm"
  !insertmacro ${Operation} "rmvb"
  !insertmacro ${Operation} "av1"
  !insertmacro ${Operation} "m2v"
  !insertmacro ${Operation} "hevc"
  !insertmacro ${Operation} "h264"
!macroend

; An existing provider can be registered on the extension, system association,
; old ProgID or video type. Carry it forward only on our own format's ProgID.
!macro VireloProvider EXT IID
  ReadRegStr $R2 HKCR ".${EXT}\ShellEx\${IID}" ""
  ${If} $R2 == ""
    ReadRegStr $R2 HKCR "SystemFileAssociations\.${EXT}\ShellEx\${IID}" ""
  ${EndIf}
  ${If} $R2 == ""
  ${AndIf} $R1 != ""
  ${AndIf} $R1 != "Virelo.Video.${EXT}"
    ReadRegStr $R2 HKCR "$R1\ShellEx\${IID}" ""
  ${EndIf}
  ${If} $R2 == ""
    ReadRegStr $R2 HKCR "SystemFileAssociations\video\ShellEx\${IID}" ""
  ${EndIf}
  ${If} $R2 != ""
    WriteRegStr HKCU "Software\Classes\Virelo.Video.${EXT}\ShellEx\${IID}" "" "$R2"
  ${EndIf}
!macroend

!macro VireloRegister EXT
  ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.${EXT}\UserChoice" "ProgId"
  ${If} $R1 == ""
    ReadRegStr $R1 HKCR ".${EXT}" ""
  ${EndIf}
  WriteRegStr HKCU "Software\Virelo\Capabilities\FileAssociations" ".${EXT}" "Virelo.Video.${EXT}"
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Virelo.Video.${EXT}" ""
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".${EXT}" ""
  WriteRegStr HKCU "Software\Classes\Virelo.Video.${EXT}" "" "Virelo Video (.${EXT})"
  WriteRegDWORD HKCU "Software\Classes\Virelo.Video.${EXT}" "Treatment" 3
  ; An empty TypeOverlay suppresses the app badge on Explorer thumbnails.
  WriteRegStr HKCU "Software\Classes\Virelo.Video.${EXT}" "TypeOverlay" ""
  WriteRegStr HKCU "Software\Classes\Virelo.Video.${EXT}\DefaultIcon" "" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "Software\Classes\Virelo.Video.${EXT}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  !insertmacro VireloProvider "${EXT}" "{E357FCCD-A995-4576-B01F-234630154E96}"
  !insertmacro VireloProvider "${EXT}" "{BB2E617C-0920-11D1-9A0B-00C04FC2D6C1}"
  !insertmacro VireloProvider "${EXT}" "{8895B1C6-B41F-4C1C-A562-0D564250836F}"
!macroend

!macro VireloUnregister EXT
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "Virelo.Video.${EXT}"
  DeleteRegKey /ifempty HKCU "Software\Classes\.${EXT}\OpenWithProgids"
  DeleteRegKey /ifempty HKCU "Software\Classes\.${EXT}"
  DeleteRegKey HKCU "Software\Classes\Virelo.Video.${EXT}"
!macroend

; The wizard passes /NS so the silent installer leaves shortcut decisions to
; these two independent options. Only replace links pointing at this install.
!macro VireloShortcut DIRECTORY FLAG
  StrCpy $R3 0
  ${If} ${FileExists} "${DIRECTORY}\${PRODUCTNAME}.lnk"
    !insertmacro IsShortcutTarget "${DIRECTORY}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $R3
  ${EndIf}
  ${If} $R3 == 1
  ${OrIfNot} ${FileExists} "${DIRECTORY}\${PRODUCTNAME}.lnk"
    ClearErrors
    ${GetOptions} $InstallerArgs "${FLAG}" $R2
    ${IfNot} ${Errors}
      CreateShortcut "${DIRECTORY}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "${DIRECTORY}\${PRODUCTNAME}.lnk"
    ${ElseIf} $R3 == 1
      Delete "${DIRECTORY}\${PRODUCTNAME}.lnk"
    ${EndIf}
    ClearErrors
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $R1
  Push $R2
  Push $R3
  ClearErrors
  ${GetOptions} $InstallerArgs "/VIRELOWIZARD" $R2
  ${IfNot} ${Errors}
    !insertmacro VireloShortcut "$DESKTOP" "/VIRELODESKTOP"
    !insertmacro VireloShortcut "$SMPROGRAMS" "/VIRELOMENU"
  ${EndIf}
  ClearErrors
  Pop $R3
  WriteRegStr HKCU "Software\Virelo\Capabilities" "ApplicationName" "Virelo"
  WriteRegStr HKCU "Software\Virelo\Capabilities" "ApplicationDescription" "Virelo Desktop video player"
  WriteRegStr HKCU "Software\Virelo\Capabilities" "ApplicationIcon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "Software\RegisteredApplications" "Virelo" "Software\Virelo\Capabilities"
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "Virelo"
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe" "TypeOverlay" ""
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  !insertmacro VireloExtensions VireloRegister
  Pop $R2
  Pop $R1
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Virelo\Desktop" "Language"
    DeleteRegKey /ifempty HKCU "Software\Virelo\Desktop"
  ${EndIf}
  !insertmacro VireloExtensions VireloUnregister
  DeleteRegValue HKCU "Software\RegisteredApplications" "Virelo"
  DeleteRegKey HKCU "Software\Virelo\Capabilities"
  DeleteRegKey HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
