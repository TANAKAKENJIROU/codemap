# CodeMap cleanup (PowerShell)
# Removes local build artifacts. Does NOT delete GitHub releases.

Write-Host "CodeMap Cleanup"

$dirs = @("dist", "build", "release")
foreach ($d in $dirs) {
  if (Test-Path $d) {
    Write-Host "Removing $d/"
    Remove-Item -Recurse -Force $d
  }
}

Get-ChildItem -Recurse -Filter ".DS_Store" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

Write-Host "Done. Next: npm run dist:win"
