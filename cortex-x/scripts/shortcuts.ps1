$ErrorActionPreference='Stop'
$desktop=[Environment]::GetFolderPath('DesktopDirectory')
$project=Split-Path $PSScriptRoot -Parent
$runtime=Join-Path $env:LOCALAPPDATA 'CORTEX-X\.venv\Scripts\pythonw.exe'
if (!(Test-Path -LiteralPath $runtime)) { throw 'CORTEX X runtime missing' }
$shell=New-Object -ComObject WScript.Shell
foreach($action in 'Launch','Stop'){
    $path=Join-Path $desktop "$action CORTEX X.lnk"
    $link=$shell.CreateShortcut($path)
    if ((Test-Path -LiteralPath $path) -and ($link.TargetPath -ne $runtime -or !$link.Arguments.Contains("$project\launch.py"))) {
        throw "Existing shortcut belongs to another application: $path"
    }
    $link.TargetPath=$runtime
    $link.Arguments='"'+$project+'\launch.py"'
    if ($action -eq 'Stop') { $link.Arguments+=' --stop' }
    $link.WorkingDirectory=$project
    $link.IconLocation="$project\docs\$action.ico,0"
    $link.Description="$action CORTEX X local EEG laboratory"
    $link.Save()
}
