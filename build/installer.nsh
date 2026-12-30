; Without a name, "RMDir /r $APPDATA\<name>" below deletes all application data of the user.
!ifndef PRODUCT_NAME
  !error "PRODUCT_NAME is not defined"
!endif
!if "${PRODUCT_NAME}" == ""
  !error "PRODUCT_NAME is empty"
!endif

; Must agree with getProgIdPrefix in build/windowsNames.js.
!searchreplace PROGID_PREFIX "${PRODUCT_FILENAME}" "." ""
!searchreplace PROGID_PREFIX "${PROGID_PREFIX}" " " ""
!if "${PROGID_PREFIX}" == ""
  !error "PRODUCT_FILENAME gives an empty ProgID prefix"
!endif

!ifndef BUILD_UNINSTALLER
  Function AddToStartup
    CreateShortCut "$SMSTARTUP\${PRODUCT_FILENAME}.lnk" "$INSTDIR\${PRODUCT_FILENAME}.exe" ""
  FunctionEnd

  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Run at startup"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION AddToStartup
!endif

!ifdef BUILD_UNINSTALLER
  Function un.AddAppData
    ; Electron names the data folder after productName, and executableName can change PRODUCT_FILENAME.
    RMDir /r "$APPDATA\${PRODUCT_NAME}"
  FunctionEnd

  ; Using the read me setting to add option to remove app data
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Remove user data"
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION un.AddAppData
!endif

!macro customInstall
  ; Remove dangling reference of version 2.13.1
  ${If} $installMode == "all"
    DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\66bed7da-e601-54e6-b2e8-7be611d82556"
  ${Else}
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\66bed7da-e601-54e6-b2e8-7be611d82556"
  ${EndIf}
  !insertMacro disableAutoUpdates
  Delete "$SMSTARTUP\Rocket.Chat+.lnk"
  !insertMacro registerTelephonyCapabilities
!macroend

!macro customUnInstall
  ${IfNot} ${Silent}
    Delete "$SMSTARTUP\${PRODUCT_FILENAME}.lnk"
  ${EndIf}
  !insertMacro unregisterTelephonyCapabilities
!macroend

; Register the app in RegisteredApplications + Capabilities\URLAssociations so
; the Windows 11 Default Apps picker exposes it as a candidate for tel/callto/sip
; and the `ms-settings:defaultapps?registeredApp{User|Machine}=<PRODUCT_FILENAME>` deep
; link lands on the app-specific page.
!macro registerTelephonyCapabilities
  ${If} $installMode == "all"
    !insertMacro writeTelephonyCapabilities HKLM
  ${Else}
    !insertMacro writeTelephonyCapabilities HKCU
  ${EndIf}
!macroend

!macro writeTelephonyCapabilities ROOT
  ; Per-scheme ProgIDs that the picker references through URLAssociations.
  ; The commands use $\" because a name with an apostrophe ends a single-quoted string.
  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.tel" "" "URL:${PRODUCT_NAME} Telephony"
  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.tel" "URL Protocol" ""
  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.tel\DefaultIcon" "" "$INSTDIR\${PRODUCT_FILENAME}.exe,0"
  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.tel\shell\open\command" "" "$\"$INSTDIR\${PRODUCT_FILENAME}.exe$\" $\"%1$\""

  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.callto" "" "URL:${PRODUCT_NAME} Telephony"
  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.callto" "URL Protocol" ""
  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.callto\DefaultIcon" "" "$INSTDIR\${PRODUCT_FILENAME}.exe,0"
  WriteRegStr ${ROOT} "Software\Classes\${PROGID_PREFIX}.callto\shell\open\command" "" "$\"$INSTDIR\${PRODUCT_FILENAME}.exe$\" $\"%1$\""

  ; Capabilities surface consumed by Windows 11 Default Apps.
  WriteRegStr ${ROOT} "Software\${PRODUCT_FILENAME}\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr ${ROOT} "Software\${PRODUCT_FILENAME}\Capabilities" "ApplicationDescription" "${PRODUCT_NAME} Desktop"
  WriteRegStr ${ROOT} "Software\${PRODUCT_FILENAME}\Capabilities" "ApplicationIcon" "$INSTDIR\${PRODUCT_FILENAME}.exe,0"
  WriteRegStr ${ROOT} "Software\${PRODUCT_FILENAME}\Capabilities\URLAssociations" "tel" "${PROGID_PREFIX}.tel"
  WriteRegStr ${ROOT} "Software\${PRODUCT_FILENAME}\Capabilities\URLAssociations" "callto" "${PROGID_PREFIX}.callto"

  ; Entry point picked up by Default Apps and the ms-settings deep link.
  WriteRegStr ${ROOT} "Software\RegisteredApplications" "${PRODUCT_FILENAME}" "Software\${PRODUCT_FILENAME}\Capabilities"
!macroend

!macro unregisterTelephonyCapabilities
  ${If} $installMode == "all"
    !insertMacro deleteTelephonyCapabilities HKLM
  ${Else}
    !insertMacro deleteTelephonyCapabilities HKCU
  ${EndIf}
!macroend

!macro deleteTelephonyCapabilities ROOT
  DeleteRegValue ${ROOT} "Software\RegisteredApplications" "${PRODUCT_FILENAME}"
  DeleteRegKey ${ROOT} "Software\${PRODUCT_FILENAME}\Capabilities"
  DeleteRegKey /ifempty ${ROOT} "Software\${PRODUCT_FILENAME}"
  DeleteRegKey ${ROOT} "Software\Classes\${PROGID_PREFIX}.tel"
  DeleteRegKey ${ROOT} "Software\Classes\${PROGID_PREFIX}.callto"
  ; Prior versions may have created the sip ProgId; clean it up just in case.
  DeleteRegKey ${ROOT} "Software\Classes\${PROGID_PREFIX}.sip"
!macroend

!macro disableAutoUpdates
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/disableAutoUpdates" $R1
  ${IfNot} ${Errors}
    !insertMacro writeUpdateFile
  ${EndIf}
!macroend

!macro writeUpdateFile
  FileOpen $4 '$INSTDIR\resources\update.json' w
  FileWrite $4 '{$\r$\n'
  FileWrite $4 '  "canUpdate": false,$\r$\n'
  FileWrite $4 '  "autoUpdate": false$\r$\n'
  FileWrite $4 '}$\r$\n'
  FileClose $4
!macroend
