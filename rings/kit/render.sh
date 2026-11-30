#!/bin/bash
# ringfall render pack (Linux): run ./render.sh (or double-click it) to turn the episode file + song in this
# folder into a video. You can also pass the episode .json and/or the song: ./render.sh ep.json song.mp3
cd "$(dirname "$0")" || exit 1
if [ ! -t 1 ] && [ -z "${RINGFALL_IN_TERMINAL:-}" ]; then      # started from a file manager: open a terminal for it
    export RINGFALL_IN_TERMINAL=1
    me="$(pwd)/render.sh"
    for t in x-terminal-emulator gnome-terminal konsole xfce4-terminal mate-terminal xterm; do
        if command -v "$t" >/dev/null 2>&1; then
            case "$t" in
                gnome-terminal) exec "$t" -- /bin/bash "$me" "$@" ;;
                *) exec "$t" -e /bin/bash "$me" "$@" ;;
            esac
        fi
    done
fi
exec /bin/bash "./kit/render_unix.sh" "$@"
