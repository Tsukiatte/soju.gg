#!/bin/bash
# ringfall render pack (macOS): double-click to turn the episode file + song in this folder into a video.
cd "$(dirname "$0")" || exit 1
exec /bin/bash "./kit/render_unix.sh" "$@"
