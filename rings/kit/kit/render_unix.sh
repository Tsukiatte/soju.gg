#!/bin/bash
# ringfall render pack, macOS/Linux side. Started by "Render reel.command" (macOS) or render.sh (Linux).
# 1 Python 3.10-3.13   2 kit/.venv + packages (once)   3 ffmpeg (PATH, else the copy inside imageio-ffmpeg)
# 4 the episode .json + song   5 kit/run.py
# Testing: --dry-run prints what would be installed and changes nothing. RINGFALL_NO_PAUSE=1 skips the final key wait.
# Written for the bash 3.2 that ships with macOS (no bash 4 features).
set -u

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACK="$(dirname "$KIT")"
LOG="$KIT/log.txt"
VENV="$KIT/.venv"
VPY="$VENV/bin/python"
REQ="$KIT/requirements.txt"
MARKER="$VENV/ringfall-requirements.sha256"
BIN="$KIT/bin"
OS="$(uname -s)"
PYORG_PKG="https://www.python.org/ftp/python/3.12.10/python-3.12.10-macos11.pkg"
STARTED=$(date +%s)
DRYRUN=0

FILES=()
for a in "$@"; do
    if [ "$a" = "--dry-run" ]; then DRYRUN=1; else FILES+=("$a"); fi
done

log() { printf '%s %s\n' "$(date '+%H:%M:%S')" "$*" >> "$LOG" 2>/dev/null; }
say() { printf '%s\n' "$*"; log "$*"; }
wait_close() {
    [ "${RINGFALL_NO_PAUSE:-}" = "1" ] && return
    printf '\nPress any key to close this window.\n'
    read -r -n 1 -s _ </dev/tty 2>/dev/null || true
}
problem() {     # problem "what failed" "what to try"
    log "PROBLEM: $1"; log "WHAT TO TRY: $2"
    printf '\n\033[31mPROBLEM: %s\033[0m\n\033[33mWHAT TO TRY: %s\033[0m\n\n' "$1" "$2"
    printf -- '--- last 20 lines of kit/log.txt ---\n'
    tail -n 20 "$LOG" 2>/dev/null
    wait_close
    exit 3
}
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }
is_audio() {
    case "$(lower "$1")" in *.mp3|*.wav|*.m4a|*.aac|*.ogg|*.flac|*.opus|*.webm) return 0 ;; esac
    return 1
}
is_episode() {  # quick check without Python; run.py checks the file properly
    [ -f "$1" ] && grep -q '"studio"[[:space:]]*:' "$1" && grep -q '"plan"[[:space:]]*:' "$1"
}
sha() {
    if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
    elif command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
    else cksum "$1" | cut -d' ' -f1; fi
}

# Prints "3.12" when $1 is 64-bit CPython 3.10-3.13 with the venv module, else fails.
check_python() {
    local exe="$1" out
    [ -n "$exe" ] || return 1
    command -v "$exe" >/dev/null 2>&1 || [ -x "$exe" ] || return 1
    if [ "$OS" = "Darwin" ] && [ "$(command -v "$exe" 2>/dev/null)" = "/usr/bin/python3" ]; then
        xcode-select -p >/dev/null 2>&1 || return 1       # the stub would pop up an "install developer tools" dialog
    fi
    out="$("$exe" -c 'import sys,struct,venv,ensurepip; v=sys.version_info; print("%d.%d" % v[:2] if v[0]==3 and 10<=v[1]<=13 and struct.calcsize("P")==8 else "no")' 2>/dev/null)" || return 1
    [ -n "$out" ] && [ "$out" != "no" ] || return 1
    printf '%s' "$out"
}

find_python() {
    local c v
    for c in python3.13 python3.12 python3.11 python3.10 \
             /opt/homebrew/bin/python3.13 /opt/homebrew/bin/python3.12 /opt/homebrew/bin/python3.11 /opt/homebrew/bin/python3.10 \
             /usr/local/bin/python3.13 /usr/local/bin/python3.12 /usr/local/bin/python3.11 /usr/local/bin/python3.10 \
             /Library/Frameworks/Python.framework/Versions/3.13/bin/python3 \
             /Library/Frameworks/Python.framework/Versions/3.12/bin/python3 \
             /Library/Frameworks/Python.framework/Versions/3.11/bin/python3 \
             /Library/Frameworks/Python.framework/Versions/3.10/bin/python3 \
             python3 python; do
        if v="$(check_python "$c")"; then PY="$c"; PYVER="$v"; return 0; fi
    done
    return 1
}

no_python() {
    if [ "$OS" = "Darwin" ]; then
        if command -v brew >/dev/null 2>&1; then
            say "Python 3.10-3.13 was not found. Homebrew can install Python 3.12 (about 70 MB, a few minutes):"
            say "    brew install python@3.12"
            if [ "$DRYRUN" = "1" ]; then say "[dry run] would ask before running that"; return 1; fi
            printf 'Install it now? Type y and press Return (anything else cancels): '
            read -r ans </dev/tty || ans=""
            log "brew answer: $ans"
            if [ "$ans" = "y" ] || [ "$ans" = "Y" ]; then
                brew install python@3.12 2>&1 | tee -a "$LOG"
                find_python && return 0
                problem "Homebrew did not install a usable Python." "Install Python 3.12 from $PYORG_PKG and double-click \"Render reel\" again."
            fi
            problem "Python is needed to make the video." "Install Python 3.12 from $PYORG_PKG (or run: brew install python@3.12), then double-click \"Render reel\" again."
        fi
        say "Python 3.10-3.13 was not found. Python 3.12 from python.org is a normal Mac installer (about 46 MB):"
        say "    $PYORG_PKG"
        if [ "$DRYRUN" = "1" ]; then say "[dry run] would ask before opening that download"; return 1; fi
        printf 'Open the download in your browser now? Type y and press Return: '
        read -r ans </dev/tty || ans=""
        if [ "$ans" = "y" ] || [ "$ans" = "Y" ]; then open "$PYORG_PKG"; fi
        problem "Python is needed to make the video." "Install Python 3.12 (open the downloaded .pkg and click through it), then double-click \"Render reel\" again."
    fi
    say "Python 3.10-3.13 was not found. Install it with your package manager, for example:"
    say "    Ubuntu/Debian:  sudo apt install python3 python3-venv python3-pip"
    say "    Fedora:         sudo dnf install python3.12"
    [ "$DRYRUN" = "1" ] && return 1
    problem "Python 3.10-3.13 is needed to make the video." "Install it with one of the commands above, then run render.sh again."
}

ffmpeg_ok() {
    [ -n "$1" ] && "$1" -hide_banner -encoders 2>/dev/null | grep -q libx264
}

# ================================================================= main
: >> "$LOG" 2>/dev/null
log ""
log "================ Render reel  $(date '+%Y-%m-%d %H:%M:%S')  dry run: $DRYRUN"
log "pack: $PACK"
log "system: $(uname -a)"
printf '\n  RINGFALL  -  render reel\n\n'

# inputs first, so a missing file is reported before any long install
EP=""; SONG=""
for f in ${FILES[@]+"${FILES[@]}"}; do
    [ -f "$f" ] || problem "This is not a file: $f" "Pass the episode .json file and the song file, or run with no arguments."
    case "$(lower "$f")" in
        *.json) [ -z "$EP" ] || problem "More than one episode file was given." "Give one episode .json file (and its song)."; EP="$f" ;;
        *) if is_audio "$f"; then
               [ -z "$SONG" ] || problem "More than one song was given." "Give one song file (and the episode .json)."; SONG="$f"
           else problem "Not an episode or a song: $f" "Use the episode .json file and a song (mp3 wav m4a aac ogg flac opus webm)."; fi ;;
    esac
done
if [ -z "$EP" ]; then
    n=0; names=""
    for f in "$PACK"/*.json; do
        if is_episode "$f"; then n=$((n + 1)); EP="$f"; names="$names $(basename "$f")"; fi
    done
    [ "$n" -eq 0 ] && problem "No episode file was found in this folder." "Export the episode from https://soju.gg/rings/ and put the .json file next to \"Render reel\"."
    [ "$n" -gt 1 ] && problem "There are $n episode files here:$names" "Keep only the one you want in this folder."
elif ! is_episode "$EP"; then
    problem "$(basename "$EP") is not a ring studio episode file." "Use the .json file that the Export button on https://soju.gg/rings/ saves."
fi
if [ -z "$SONG" ]; then
    n=0; names=""
    for f in "$PACK"/*; do
        if [ -f "$f" ] && is_audio "$f"; then n=$((n + 1)); SONG="$f"; names="$names $(basename "$f")"; fi
    done
    [ "$n" -eq 0 ] && problem "No song was found in this folder." "Put the song (mp3 wav m4a aac ogg flac opus webm) next to \"Render reel\"."
    [ "$n" -gt 1 ] && problem "There are $n songs here:$names" "Keep only the song you want in this folder."
fi
EP="$(cd "$(dirname "$EP")" && pwd)/$(basename "$EP")"
SONG="$(cd "$(dirname "$SONG")" && pwd)/$(basename "$SONG")"
say "Episode: $(basename "$EP")"
say "Song:    $(basename "$SONG")"
say ""

# 1. Python
PY=""; PYVER=""
if VENVVER="$(check_python "$VPY")"; then
    say "[1/4] Python $VENVVER (already set up)"
    VENV_OK=1
else
    VENV_OK=0
    say "[1/4] Looking for Python..."
    if find_python; then say "      using Python $PYVER ($PY)"
    else no_python || true; fi
fi

HASH_NOW="$(sha "$REQ")"
HAVE=""; [ -f "$MARKER" ] && HAVE="$(cat "$MARKER")"
if [ "$DRYRUN" = "1" ]; then
    if [ "$VENV_OK" = "1" ]; then say "[dry run] kit/.venv already exists and works"; else say "[dry run] would create the Python environment in $VENV"; fi
    if [ "$VENV_OK" != "1" ] || [ "$HAVE" != "$HASH_NOW" ]; then
        say "[dry run] would run: python -m pip install -r kit/requirements.txt (about 150 MB download):"
        grep -v '^#' "$REQ" | grep -v '^$' | while IFS= read -r l; do say "[dry run]     $l"; done
    else say "[dry run] packages already installed for this requirements.txt"; fi
    if ffmpeg_ok "$(command -v ffmpeg)"; then say "[dry run] would use ffmpeg on PATH: $(command -v ffmpeg)"
    else say "[dry run] no usable ffmpeg on PATH: would copy the one inside imageio-ffmpeg to $BIN/ffmpeg"; fi
    say "[dry run] would run: python kit/run.py --pack \"$PACK\" --episode \"$EP\" --song \"$SONG\""
    say "[dry run] nothing was changed."
    wait_close
    exit 0
fi

# 2. venv + packages
if [ "$VENV_OK" != "1" ]; then
    [ -d "$VENV" ] && { say "      the old Python environment does not work any more; making a new one"; rm -rf "$VENV"; }
    say "[2/4] Setting up a private Python environment (first run only)..."
    "$PY" -m venv "$VENV" >> "$LOG" 2>&1
    if ! check_python "$VPY" >/dev/null; then
        if [ "$OS" = "Linux" ]; then
            problem "Could not create the Python environment in kit/.venv." "On Ubuntu/Debian install the venv module: sudo apt install python3-venv (or python$PYVER-venv), then run again."
        fi
        problem "Could not create the Python environment in kit/.venv." "Move this folder somewhere simple (for example Documents) and run \"Render reel\" again."
    fi
    HAVE=""
fi
attempt=1
while :; do
    if [ "$HAVE" != "$HASH_NOW" ]; then
        t=$(date +%s)
        say "[2/4] Downloading and installing the video packages (first run only: about 150 MB, usually 2-6 minutes)..."
        "$VPY" -m pip install --disable-pip-version-check --no-input --progress-bar off -r "$REQ" 2>&1 | while IFS= read -r l; do
            log "   $l"
            case "$l" in Collecting*|Downloading*|Installing*|Successfully*) printf '   %s\n' "${l%% (from *}" ;; esac
        done
        [ "${PIPESTATUS[0]}" -eq 0 ] || problem "Installing the Python packages failed." "Check the internet connection and run \"Render reel\" again (it continues where it stopped)."
        say "      packages installed in $(( $(date +%s) - t )) s"
    else
        say "[2/4] Packages already installed"
    fi
    if "$VPY" -c 'import numpy, scipy, numba, librosa, PIL, soundfile, imageio_ffmpeg' >> "$LOG" 2>&1; then
        printf '%s' "$HASH_NOW" > "$MARKER"
        break
    fi
    rm -f "$MARKER"; HAVE=""
    [ "$attempt" -ge 2 ] && problem "The Python packages are installed but do not load." "Delete the folder kit/.venv and run \"Render reel\" again."
    say "      the packages did not load; installing them again"
    attempt=2
done

# 3. ffmpeg
if ffmpeg_ok "$(command -v ffmpeg)"; then
    say "[3/4] Using ffmpeg from $(command -v ffmpeg)"
else
    if ! ffmpeg_ok "$BIN/ffmpeg"; then
        src="$("$VPY" -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())' 2>>"$LOG")"
        [ -n "$src" ] && [ -f "$src" ] || problem "The video tool ffmpeg could not be set up." "Delete the folder kit/.venv and run \"Render reel\" again."
        mkdir -p "$BIN" && cp "$src" "$BIN/ffmpeg" && chmod +x "$BIN/ffmpeg"
        [ "$OS" = "Darwin" ] && xattr -d com.apple.quarantine "$BIN/ffmpeg" 2>/dev/null
        log "ffmpeg copied from $src"
    fi
    ffmpeg_ok "$BIN/ffmpeg" || problem "The video tool ffmpeg does not run." "Delete the folders kit/.venv and kit/bin and run \"Render reel\" again."
    say "[3/4] Using the ffmpeg that came with the packages"
fi
export PATH="$BIN:$PATH"
log "ffprobe: $(command -v ffprobe || echo 'none (the engine reads ffmpeg output instead)')"

# 4. render
say "[4/4] Making the video"
say ""
export PYTHONUTF8=1 PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8
"$VPY" -u "$KIT/run.py" --pack "$PACK" --episode "$EP" --song "$SONG"
[ $? -eq 0 ] || problem "The video was not finished (the reason is just above)." "Follow the tip above, then run \"Render reel\" again."
say ""
say "All done. Total time $(( ($(date +%s) - STARTED) / 60 )) min. The video is in this folder: $PACK"
wait_close
exit 0
