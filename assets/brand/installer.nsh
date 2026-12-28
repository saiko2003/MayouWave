; Retire ce que l'application inscrit elle-même au premier lancement ou depuis ses réglages.
; Ignoré lors d'une mise à jour, qui passe aussi par le désinstallateur.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\mayouwave"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.saikomayou.mayouwave"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.saikomayou.mayouwave"
  ${endIf}
!macroend
