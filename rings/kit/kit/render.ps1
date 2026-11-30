# ringfall render pack, Windows side. Started by "Render reel.cmd" (powershell -ExecutionPolicy Bypass -File ...).
# 1 Python 3.10-3.13 (installs 3.12 for this user if none)   2 kit\.venv + packages (once)
# 3 ffmpeg (PATH, else the copy inside imageio-ffmpeg)        4 the episode .json + song   5 kit\run.py
# Switches for testing: -DryRun (print what would be installed, change nothing), -NoPause (do not wait for a key).
# RINGFALL_NO_PAUSE=1 in the environment does the same as -NoPause.
# Exit codes: 0 done, 3 failed with a message shown (the window already waited for a key). Anything else means
# PowerShell itself could not run this script, and "Render reel.cmd" pauses so the error stays readable.
param(
    [switch]$DryRun,
    [switch]$NoPause,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$Files
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}

$Kit = Split-Path -Parent $MyInvocation.MyCommand.Path
$Pack = Split-Path -Parent $Kit
$Log = Join-Path $Kit 'log.txt'
$Venv = Join-Path $Kit '.venv'
$VenvPy = Join-Path $Venv 'Scripts\python.exe'
$Req = Join-Path $Kit 'requirements.txt'
$Marker = Join-Path $Venv 'ringfall-requirements.sha256'
$Bin = Join-Path $Kit 'bin'
$RunPy = Join-Path $Kit 'run.py'
$AudioExt = @('.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus', '.webm')
$PyOrgVersion = '3.12.10'      # the last 3.12 release with a Windows installer (later 3.12.x are source-only)
$PyOrgUrl = "https://www.python.org/ftp/python/$PyOrgVersion/python-$PyOrgVersion-amd64.exe"
$WingetArgs = @('install', '-e', '--id', 'Python.Python.3.12', '--scope', 'user', '--architecture', 'x64', '--silent',
                '--accept-package-agreements', '--accept-source-agreements')
$Started = Get-Date

function Write-Log([string]$text) {
    try { [IO.File]::AppendAllText($Log, ((Get-Date -Format 'HH:mm:ss') + ' ' + $text + "`r`n"), [Text.Encoding]::UTF8) } catch {}
}
function Say([string]$text, [string]$color = '') {
    if ($color) { Write-Host $text -ForegroundColor $color } else { Write-Host $text }
    Write-Log $text
}
function Wait-Close {
    if ($NoPause -or $env:RINGFALL_NO_PAUSE -eq '1') { return }
    Write-Host ''
    Write-Host 'Press any key to close this window.'
    try { [void]$Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown') } catch {}
}
function Stop-WithProblem([string]$what, [string]$tip) {
    Write-Log "PROBLEM: $what"
    Write-Log "WHAT TO TRY: $tip"
    Write-Host ''
    Write-Host "PROBLEM: $what" -ForegroundColor Red
    Write-Host "WHAT TO TRY: $tip" -ForegroundColor Yellow
    Write-Host ''
    Write-Host '--- last 20 lines of kit\log.txt ---' -ForegroundColor DarkGray
    try { Get-Content -LiteralPath $Log -Tail 20 | ForEach-Object { Write-Host $_ -ForegroundColor DarkGray } } catch {}
    Wait-Close
    exit 3
}

# Runs a program, sends every output line to the log, and shows the lines that match $show (regex) on screen.
function Invoke-Logged([string]$exe, [string[]]$arguments, [string]$show = '') {
    Write-Log ('$ "' + $exe + '" ' + ($arguments -join ' '))
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $exe @arguments 2>&1 | ForEach-Object {
            $line = "$_"
            Write-Log "   $line"
            if ($show -and $line -match $show) { Write-Host ('   ' + ($line -replace '\s+\(from .*$', '')) }
        }
        return $LASTEXITCODE
    } finally { $ErrorActionPreference = $old }
}

# ---------------------------------------------------------------- Python
# Returns @{Exe; Pre} when the interpreter is 64-bit x86 CPython 3.10-3.13, else $null.
function Test-Python([string]$exe, [string[]]$pre = @()) {
    if (-not $exe) { return $null }
    if ($exe -like '*\WindowsApps\*') { return $null }        # Microsoft Store stubs / Store Python: not used
    # no double quotes in the code: Windows PowerShell 5.1 mangles them when it passes arguments to a program
    $code = "import sys,struct,platform,venv; print('%d.%d %d %s' % (sys.version_info[0], sys.version_info[1], struct.calcsize('P')*8, platform.machine()))"
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = & $exe @pre -c $code 2>$null
        if ($LASTEXITCODE -ne 0 -or -not $out) { return $null }
        $parts = ("$out".Trim()) -split ' '
        $ver = [version]$parts[0]
        if ($ver.Major -ne 3 -or $ver.Minor -lt 10 -or $ver.Minor -gt 13) { return $null }
        if ($parts[1] -ne '64' -or $parts[2] -ne 'AMD64') { return $null }   # numba has wheels for 64-bit x86 only
        return @{ Exe = $exe; Pre = $pre; Version = $parts[0] }
    } catch { return $null } finally { $ErrorActionPreference = $old }
}

function Find-Python([switch]$AfterInstall) {
    $py = Get-Command py.exe -ErrorAction SilentlyContinue
    $launchers = @()
    if ($py) { $launchers += $py.Source }
    if ($AfterInstall) {
        $launchers += (Join-Path $env:LOCALAPPDATA 'Programs\Python\Launcher\py.exe'), (Join-Path $env:WINDIR 'py.exe')
    }
    foreach ($l in ($launchers | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique)) {
        foreach ($v in '3.13', '3.12', '3.11', '3.10') {
            $r = Test-Python $l @("-$v")
            if ($r) { return $r }
        }
    }
    foreach ($name in 'python.exe', 'python3.exe') {
        foreach ($c in @(Get-Command $name -All -ErrorAction SilentlyContinue)) {
            $r = Test-Python $c.Source
            if ($r) { return $r }
        }
    }
    if ($AfterInstall) {                                      # a fresh install is not on this window's PATH yet
        $dirs = @()
        foreach ($root in 'HKCU:\Software\Python\PythonCore', 'HKLM:\Software\Python\PythonCore') {
            foreach ($v in '3.12', '3.13', '3.11', '3.10') {
                try { $dirs += (Get-ItemProperty -LiteralPath "$root\$v\InstallPath" -ErrorAction Stop).'(default)' } catch {}
            }
        }
        $dirs += (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312'), (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313')
        foreach ($d in $dirs) {
            if ($d) { $r = Test-Python (Join-Path $d 'python.exe'); if ($r) { return $r } }
        }
    }
    return $null
}

function Find-Winget {
    $w = Get-Command winget.exe -ErrorAction SilentlyContinue
    if ($w) { return $w.Source }
    $p = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\winget.exe'
    if (Test-Path -LiteralPath $p) { return $p }
    return $null
}

function Install-Python {
    $winget = Find-Winget
    if ($DryRun) {
        Say '[dry run] No Python 3.10-3.13 found. Would install Python 3.12 for this user only (no admin rights):'
        if ($winget) { Say ('[dry run]   "' + $winget + '" ' + ($WingetArgs -join ' ')) }
        else { Say '[dry run]   winget is not available, so that step is skipped.' }
        Say "[dry run]   if that is unavailable or fails: download $PyOrgUrl (about 27 MB),"
        Say '[dry run]   check its signature (Python Software Foundation) and run it with'
        Say '[dry run]   /quiet InstallAllUsers=0 PrependPath=0 Include_test=0 InstallLauncherAllUsers=0'
        return $null
    }
    Say 'Python 3.10-3.13 was not found. Installing Python 3.12 for your user account (about 30 MB, 1-3 minutes)...' 'Cyan'
    if ($winget) {
        Say '   using winget (the Windows package manager)'
        [void](Invoke-Logged $winget $WingetArgs)
        $found = Find-Python -AfterInstall
        if ($found) { return $found }
        Say '   winget did not finish the job; downloading the installer from python.org instead'
    }
    $exe = Join-Path $env:TEMP "python-$PyOrgVersion-amd64.exe"
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        Say "   downloading $PyOrgUrl"
        Invoke-WebRequest -Uri $PyOrgUrl -OutFile $exe -UseBasicParsing
    } catch {
        Stop-WithProblem "Could not download Python ($($_.Exception.Message))." 'Check the internet connection and run "Render reel" again. Or install Python 3.12 yourself from https://www.python.org/downloads/ and run again.'
    }
    $sig = Get-AuthenticodeSignature -LiteralPath $exe
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike '*Python Software Foundation*') {
        Remove-Item -LiteralPath $exe -Force -ErrorAction SilentlyContinue
        Stop-WithProblem 'The downloaded Python installer did not have a valid Python Software Foundation signature.' 'Run "Render reel" again. Or install Python 3.12 yourself from https://www.python.org/downloads/ and run again.'
    }
    Say '   running the Python installer (quiet, for this user only)'
    $p = Start-Process -FilePath $exe -ArgumentList '/quiet', 'InstallAllUsers=0', 'PrependPath=0', 'Include_test=0', 'InstallLauncherAllUsers=0' -Wait -PassThru
    Write-Log "python installer exit code $($p.ExitCode)"
    Remove-Item -LiteralPath $exe -Force -ErrorAction SilentlyContinue
    return (Find-Python -AfterInstall)
}

# ---------------------------------------------------------------- inputs
function Test-Episode([string]$path) {
    try {
        $j = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
        return ($null -ne $j.studio -and $null -ne $j.sim -and @($j.sim.plan).Count -gt 0)
    } catch { return $false }
}

function Find-Inputs {
    $eps = @(); $songs = @()
    foreach ($f in $Files) {
        if (-not $f) { continue }
        if (-not (Test-Path -LiteralPath $f -PathType Leaf)) {
            Stop-WithProblem "This is not a file: $f" 'Drag the episode .json file and the song file onto "Render reel", or just double-click it.'
        }
        $ext = [IO.Path]::GetExtension($f).ToLowerInvariant()
        if ($ext -eq '.json') { $eps += (Resolve-Path -LiteralPath $f).Path }
        elseif ($AudioExt -contains $ext) { $songs += (Resolve-Path -LiteralPath $f).Path }
        else { Stop-WithProblem "Not an episode or a song: $f" ('Drag the episode .json file and a song (' + ($AudioExt -join ' ') + ') onto "Render reel".') }
    }
    if ($eps.Count -gt 1) { Stop-WithProblem 'More than one episode file was dragged in.' 'Drag in one episode .json file (and its song).' }
    if ($songs.Count -gt 1) { Stop-WithProblem 'More than one song was dragged in.' 'Drag in one song file (and the episode .json).' }
    if ($eps.Count -eq 0) {
        $eps = @(Get-ChildItem -LiteralPath $Pack -Filter '*.json' -File | Where-Object { Test-Episode $_.FullName } | ForEach-Object { $_.FullName })
        if ($eps.Count -eq 0) { Stop-WithProblem 'No episode file was found in this folder.' 'Export the episode from https://soju.gg/rings/ and put the .json file next to "Render reel" (or drag it onto "Render reel").' }
        if ($eps.Count -gt 1) { Stop-WithProblem ('There are ' + $eps.Count + ' episode files here: ' + (($eps | ForEach-Object { Split-Path -Leaf $_ }) -join ', ')) 'Keep only the one you want in this folder, or drag that one onto "Render reel".' }
    } elseif (-not (Test-Episode $eps[0])) {
        Stop-WithProblem ((Split-Path -Leaf $eps[0]) + ' is not a ring studio episode file.') 'Use the .json file that the Export button on https://soju.gg/rings/ saves.'
    }
    if ($songs.Count -eq 0) {
        $songs = @(Get-ChildItem -LiteralPath $Pack -File | Where-Object { $AudioExt -contains $_.Extension.ToLowerInvariant() } | ForEach-Object { $_.FullName })
        if ($songs.Count -eq 0) { Stop-WithProblem 'No song was found in this folder.' ('Put the song (' + ($AudioExt -join ' ') + ') next to "Render reel", or drag it onto "Render reel".') }
        if ($songs.Count -gt 1) { Stop-WithProblem ('There are ' + $songs.Count + ' songs here: ' + (($songs | ForEach-Object { Split-Path -Leaf $_ }) -join ', ')) 'Keep only the song you want in this folder, or drag that one onto "Render reel".' }
    }
    return @($eps[0], $songs[0])
}

# ---------------------------------------------------------------- ffmpeg
function Test-Ffmpeg([string]$exe) {
    if (-not $exe -or -not (Test-Path -LiteralPath $exe)) { return $false }
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $enc = & $exe -hide_banner -encoders 2>$null
        return ($LASTEXITCODE -eq 0 -and [bool]($enc | Select-String -SimpleMatch 'libx264'))
    } catch { return $false } finally { $ErrorActionPreference = $old }
}

# ================================================================= main
try {
    Write-Log ''
    Write-Log "================ Render reel  $($Started.ToString('yyyy-MM-dd HH:mm:ss'))  dry run: $DryRun"
    Write-Log "pack: $Pack"
    Write-Log "windows: $([Environment]::OSVersion.VersionString)  cores: $env:NUMBER_OF_PROCESSORS"
    try { $Host.UI.RawUI.WindowTitle = 'Render reel' } catch {}
    Say ''
    Say '  RINGFALL  -  render reel' 'Cyan'
    Say ''

    # inputs first, so a missing file is reported before any long install
    $inputs = Find-Inputs
    $Episode = $inputs[0]; $Song = $inputs[1]
    Say ('Episode: ' + (Split-Path -Leaf $Episode))
    Say ('Song:    ' + (Split-Path -Leaf $Song))
    Say ''

    # 1. Python: the kit's own venv if it already works, else a system Python to make it from
    $venvOk = Test-Python $VenvPy
    $python = $null
    if (-not $venvOk) {
        Say '[1/4] Looking for Python...'
        $python = Find-Python
        if (-not $python) {
            $python = Install-Python
            if (-not $python -and -not $DryRun) {
                Stop-WithProblem 'Python could not be installed automatically.' 'Install Python 3.12 from https://www.python.org/downloads/ (the default options are fine), then double-click "Render reel" again.'
            }
        }
        if ($python) { Say ('      using Python ' + $python.Version + '  (' + ($python.Exe + ' ' + ($python.Pre -join ' ')).Trim() + ')') }
    } else {
        Say ('[1/4] Python ' + $venvOk.Version + ' (already set up)')
    }

    # 2. venv + packages
    $hashNow = (Get-FileHash -LiteralPath $Req -Algorithm SHA256).Hash
    if ($DryRun) {
        if ($venvOk) { Say '[dry run] kit\.venv already exists and works' }
        else { Say "[dry run] would create the Python environment in $Venv" }
        $have = if (Test-Path -LiteralPath $Marker) { (Get-Content -LiteralPath $Marker -Raw).Trim() } else { '' }
        if (-not $venvOk -or $have -ne $hashNow) {
            Say '[dry run] would run: python -m pip install -r kit\requirements.txt   (about 140 MB download, 600 MB on disk):'
            Get-Content -LiteralPath $Req | Where-Object { $_ -and -not $_.StartsWith('#') } | ForEach-Object { Say "[dry run]     $_" }
        } else { Say '[dry run] packages already installed for this requirements.txt' }
        $pathFf = (Get-Command ffmpeg.exe -ErrorAction SilentlyContinue)
        if ($pathFf -and (Test-Ffmpeg $pathFf.Source)) { Say ('[dry run] would use ffmpeg on PATH: ' + $pathFf.Source) }
        else { Say "[dry run] no usable ffmpeg on PATH: would copy the one inside imageio-ffmpeg to $Bin\ffmpeg.exe" }
        Say ('[dry run] would run: python kit\run.py --pack "' + $Pack + '" --episode "' + $Episode + '" --song "' + $Song + '"')
        Say '[dry run] nothing was changed.'
        Wait-Close
        exit 0
    }

    if (-not $venvOk) {
        if (Test-Path -LiteralPath $Venv) {
            Say '      the old Python environment does not work any more; making a new one'
            Remove-Item -LiteralPath $Venv -Recurse -Force
        }
        Say '[2/4] Setting up a private Python environment (first run only)...'
        $rc = Invoke-Logged $python.Exe ($python.Pre + @('-m', 'venv', $Venv))
        $venvOk = Test-Python $VenvPy
        if ($rc -ne 0 -or -not $venvOk) {
            Stop-WithProblem 'Could not create the Python environment in kit\.venv.' 'Move this folder somewhere simple (for example Documents) and run "Render reel" again.'
        }
    }
    $have = if (Test-Path -LiteralPath $Marker) { (Get-Content -LiteralPath $Marker -Raw).Trim() } else { '' }
    $checkImports = @('-c', 'import numpy, scipy, numba, librosa, PIL, soundfile, imageio_ffmpeg')
    for ($attempt = 1; $attempt -le 2; $attempt++) {
        if ($have -ne $hashNow) {
            $t = Get-Date
            Say '[2/4] Downloading and installing the video packages (first run only: about 150 MB, usually 2-6 minutes)...' 'Cyan'
            $rc = Invoke-Logged $VenvPy @('-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--progress-bar', 'off', '-r', $Req) '^(Collecting|Downloading|Installing|Successfully)'
            if ($rc -ne 0) {
                Stop-WithProblem 'Installing the Python packages failed.' 'Check the internet connection and run "Render reel" again (it continues where it stopped).'
            }
            Say ('      packages installed in ' + [int]((Get-Date) - $t).TotalSeconds + ' s')
        } else {
            Say '[2/4] Packages already installed'
        }
        $rc = Invoke-Logged $VenvPy $checkImports
        if ($rc -eq 0) {
            [IO.File]::WriteAllText($Marker, $hashNow)
            break
        }
        Remove-Item -LiteralPath $Marker -Force -ErrorAction SilentlyContinue
        $have = ''
        if ($attempt -eq 2) {
            Stop-WithProblem 'The Python packages are installed but do not load.' 'Delete the folder kit\.venv and run "Render reel" again.'
        }
        Say '      the packages did not load; installing them again'
    }

    # 3. ffmpeg
    $pathFf = Get-Command ffmpeg.exe -ErrorAction SilentlyContinue
    if ($pathFf -and (Test-Ffmpeg $pathFf.Source)) {
        Say ('[3/4] Using ffmpeg from ' + $pathFf.Source)
    } else {
        $local = Join-Path $Bin 'ffmpeg.exe'
        if (-not (Test-Ffmpeg $local)) {
            $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
            $src = & $VenvPy -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())' 2>$null
            $ErrorActionPreference = $old
            if (-not $src -or -not (Test-Path -LiteralPath "$src".Trim())) {
                Stop-WithProblem 'The video tool ffmpeg could not be set up.' 'Delete the folder kit\.venv and run "Render reel" again.'
            }
            New-Item -ItemType Directory -Force -Path $Bin | Out-Null
            Copy-Item -LiteralPath "$src".Trim() -Destination $local -Force
            Write-Log "ffmpeg copied from $src"
        }
        if (-not (Test-Ffmpeg $local)) { Stop-WithProblem 'The video tool ffmpeg does not run.' 'Delete the folders kit\.venv and kit\bin and run "Render reel" again.' }
        Say '[3/4] Using the ffmpeg that came with the packages'
    }
    $env:PATH = "$Bin;$env:PATH"
    $probe = Get-Command ffprobe.exe -ErrorAction SilentlyContinue
    Write-Log ('ffprobe: ' + $(if ($probe) { $probe.Source } else { 'none (the engine reads ffmpeg output instead)' }))

    # 4. render
    Say '[4/4] Making the video' 'Cyan'
    Say ''
    $env:PYTHONUTF8 = '1'; $env:PYTHONUNBUFFERED = '1'; $env:PYTHONIOENCODING = 'utf-8'
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    & $VenvPy -u $RunPy --pack $Pack --episode $Episode --song $Song
    $rc = $LASTEXITCODE
    $ErrorActionPreference = $old
    if ($rc -ne 0) {
        Stop-WithProblem 'The video was not finished (the reason is just above).' 'Follow the tip above, then double-click "Render reel" again.'
    }
    Say ''
    Say ('All done. Total time ' + [int]((Get-Date) - $Started).TotalMinutes + ' min. The video is in this folder: ' + $Pack) 'Green'
    Wait-Close
    exit 0
} catch {
    Write-Log ($_ | Out-String)
    Stop-WithProblem "Something unexpected went wrong: $($_.Exception.Message)" 'Run "Render reel" again. If it happens again, send kit\log.txt to whoever gave you this pack.'
}
