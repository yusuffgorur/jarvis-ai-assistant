$projectDir = $PSScriptRoot
$pythonw = (Get-Command pythonw.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $pythonw) {
    $python = (Get-Command python.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
    if ($python) {
        $candidate = Join-Path (Split-Path $python) "pythonw.exe"
        if (Test-Path $candidate) { $pythonw = $candidate } else { $pythonw = $python }
    } else {
        Write-Error "Python not found on PATH. Please install Python 3.10+ first."
        exit 1
    }
}

$desk = [Environment]::GetFolderPath('Desktop')
$ws = New-Object -ComObject WScript.Shell
$shortcutPath = Join-Path $desk 'J.A.R.V.I.S..lnk'
$sc = $ws.CreateShortcut($shortcutPath)
$sc.TargetPath = $pythonw
$sc.Arguments = "`"$(Join-Path $projectDir 'jarvis_app.pyw')`""
$sc.WorkingDirectory = $projectDir
$sc.IconLocation = "$(Join-Path $projectDir 'static\jarvis.ico'),0"
$sc.Description = 'J.A.R.V.I.S. Mark VII - Stark Industries AI Assistant'
$sc.Save()
Write-Output ("Desktop shortcut created: " + $shortcutPath)
