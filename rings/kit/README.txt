RINGFALL RENDER PACK - turns your ring studio episode into a finished video.

1. This folder holds your episode file (.json), your song, and a "kit" folder with the video maker. Unzip the whole folder first.
2. Windows: double-click "Render reel". Mac: double-click "Render reel.command". Linux: run render.sh.
3. The first run sets itself up: it downloads about 150 MB (Python packages and the ffmpeg video tool, plus Python itself, about 30 MB, if you have none) and takes 3-10 extra minutes. Later runs skip this.
4. Making the video takes about 10 minutes on a fast 8-core computer, up to 30-40 minutes on a small laptop. Leave the window open.
5. When it is done this folder opens with two new videos: <name>.mp4 (full quality, for Instagram) and <name>_phone.mp4 (smaller, for sending to a phone).
6. Windows says "Windows protected your PC"? Click "More info", then "Run anyway". The pack only runs the scripts in this folder.
7. Mac says it "cannot be opened" the first time? Right-click "Render reel.command" and choose Open (on newer macOS: System Settings > Privacy & Security > Open Anyway).
8. To render a different episode or song, replace the .json or the song in this folder (keep one of each), or drag them onto "Render reel" on Windows.
9. If something goes wrong, the window says what failed and what to try. Everything is also written to kit\log.txt; send that file if you need help.
10. Nothing is installed for other users and no admin password is needed; deleting this folder removes everything except Python itself.
