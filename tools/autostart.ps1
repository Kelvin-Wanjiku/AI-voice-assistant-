# Adds (or removes) a shortcut in the Windows Startup folder, so Milo starts when you log in.
$root = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath("Startup")
$link = Join-Path $startup "Milo.lnk"
if (Test-Path $link) {
  Remove-Item $link
  Write-Host "Milo will no longer start by itself." -ForegroundColor Yellow
} else {
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($link)
  $shortcut.TargetPath = Join-Path $root "Start Milo.bat"
  $shortcut.WorkingDirectory = $root
  $shortcut.WindowStyle = 7  # minimised
  $shortcut.Description = "Start Milo"
  $shortcut.Save()
  Write-Host "Milo will now start by itself when you log in to Windows." -ForegroundColor Green
}
