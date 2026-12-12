!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\.gwnative" "" "Groundwork.gwnative"
  WriteRegStr HKCU "Software\Classes\.gwnative" "Content Type" "application/x-groundwork"
  WriteRegStr HKCU "Software\Classes\Groundwork.gwnative" "" "Landscape Logics Design"
  IfFileExists "$INSTDIR\document.ico" 0 +3
    WriteRegStr HKCU "Software\Classes\Groundwork.gwnative\DefaultIcon" "" "$INSTDIR\document.ico,0"
    Goto +2
    WriteRegStr HKCU "Software\Classes\Groundwork.gwnative\DefaultIcon" "" "$INSTDIR\LandscapeLogics.exe,0"
  WriteRegStr HKCU "Software\Classes\Groundwork.gwnative\shell\open\command" "" '"$INSTDIR\LandscapeLogics.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\.json\OpenWithProgids" "Groundwork.gwnative" ""
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Classes\.json\OpenWithProgids" "Groundwork.gwnative"
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
