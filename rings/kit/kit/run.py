"""Render pack runner: episode file + song -> finished reel next to "Render reel".

Called by render.ps1 (Windows) or render_unix.sh (macOS/Linux) after they have set up Python, the packages and
ffmpeg. It can also be run by hand:

  python run.py --pack <pack folder> --episode <id>.json --song <song file> [--no-open]

Steps: check the episode file, import it (song -> wav) into kit/ringfall/, build it with every CPU core, copy
<id>.mp4 into the pack folder, make <id>_phone.mp4 (720x1280, H.264 4 Mbit/s, AAC 160k), open the folder.
Everything is also written to kit/log.txt. Exit code 0 = done, 1 = failed (the message says why).
"""
import argparse
import codecs
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time

KIT = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.join(KIT, 'ringfall')
LOG = os.path.join(KIT, 'log.txt')
QUIET_NOTE_S = 60          # print a "still working" line when the build has been silent this long
MIN_FREE_GB = 2.0          # segments + the final file + the phone copy need well under this


class Fail(Exception):
    def __init__(self, what, tip):
        Exception.__init__(self, what)
        self.what, self.tip = what, tip


def log(text):
    try:
        with open(LOG, 'a', encoding='utf-8') as fh:
            fh.write(text if text.endswith('\n') else text + '\n')
    except OSError:
        pass


def say(text=''):
    print(text, flush=True)
    log('%s run.py  %s' % (time.strftime('%H:%M:%S'), text))


def clock(seconds):
    m, s = divmod(int(seconds), 60)
    h, m = divmod(m, 60)
    return '%d:%02d:%02d' % (h, m, s) if h else '%d:%02d' % (m, s)


def stream(cmd, label, t0, hide=(), hide_json=False, hide_paths=False):
    """Run cmd, pass its output through live (carriage-return progress lines too), prefix every line with the
    elapsed time, and log the finished lines. These go to the log only (they are meant for developers): lines
    starting with one of `hide`, a JSON block from a line '{' to a line '}' (hide_json), lines that are just a
    file path (hide_paths). Returns the exit code."""
    env = dict(os.environ, PYTHONUNBUFFERED='1', PYTHONUTF8='1', PYTHONIOENCODING='utf-8')
    log('%s run.py  $ %s' % (time.strftime('%H:%M:%S'), subprocess.list2cmdline(cmd)))
    p = subprocess.Popen(cmd, cwd=PROJ, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, bufsize=0)
    dec = codecs.getincrementaldecoder('utf-8')('replace')
    lock = threading.Lock()
    state = {'start': True, 'pending': '', 'last': time.time(), 'cr': '', 'json': False}
    out = sys.stdout

    def emit(chunk):
        with lock:
            state['last'] = time.time()
            chunk = state['cr'] + chunk                  # Windows line ends (\r\n) are plain line ends, not redraws
            stripped = chunk.rstrip('\r')
            chunk, state['cr'] = stripped, chunk[len(stripped):]
            chunk = re.sub(r'\r+\n', '\n', chunk)
            for ch in chunk:                             # whole lines are shown, each with the elapsed time in front
                if ch not in '\r\n':
                    state['pending'] += ch
                    continue
                text = state['pending']
                state['pending'] = ''
                if ch == '\n':
                    log('%s %s  %s' % (time.strftime('%H:%M:%S'), label, text.rstrip()))
                    if hide_json and text == '{':        # build.py's audit summary (Instagram rules): log only
                        state['json'] = True
                    if state['json'] or text.startswith(hide) or (hide_paths and os.path.isabs(text.strip())):
                        if text == '}':
                            state['json'] = False
                        continue
                # '\r' = a progress line that redraws itself: shown, but not logged (the final version is)
                out.write(('[%s] %s%s' % (clock(time.time() - t0), text, ch)) if text else ch)
            state['start'] = not state['pending']
            out.flush()

    stop = threading.Event()

    def heartbeat():
        while not stop.wait(5):
            with lock:
                if time.time() - state['last'] >= QUIET_NOTE_S and state['start']:
                    msg = '[%s] still working...' % clock(time.time() - t0)
                    out.write(msg + '\n')
                    out.flush()
                    log('%s run.py  %s' % (time.strftime('%H:%M:%S'), msg))
                    state['last'] = time.time()

    hb = threading.Thread(target=heartbeat, daemon=True)
    hb.start()
    try:
        while True:
            data = os.read(p.stdout.fileno(), 4096)
            if not data:
                break
            emit(dec.decode(data))
        emit(dec.decode(b'', final=True))
        if state['cr']:
            state['cr'] = ''
            emit('\n')
        if state['pending']:
            emit('\n')
        return p.wait()
    except KeyboardInterrupt:
        p.kill()
        raise
    finally:
        stop.set()


def check_episode(path):
    try:
        with open(path, encoding='utf-8') as fh:
            ep = json.load(fh)
    except (OSError, ValueError) as e:
        raise Fail('Could not read the episode file %s (%s).' % (os.path.basename(path), e),
                   'Export the episode again from https://soju.gg/rings/ and put the new .json file in this folder.')
    if not isinstance(ep, dict) or 'studio' not in ep or not (ep.get('sim') or {}).get('plan') \
            or not (ep.get('music') or {}).get('grid'):
        raise Fail('%s is not a ring studio episode file.' % os.path.basename(path),
                   'Use the .json file that the "Export" button on https://soju.gg/rings/ saves.')
    ep_id = re.sub(r'[^A-Za-z0-9_-]', '', str(ep.get('id', ''))) or 'ep_studio'   # the same rule as import_studio.py
    return ep, ep_id


def ffmpeg_ok():
    exe = shutil.which('ffmpeg')
    if not exe:
        raise Fail('ffmpeg (the video tool) was not found.', 'Run "Render reel" again; it sets ffmpeg up by itself.')
    return exe


def free_gb(folder):
    try:
        return shutil.disk_usage(folder).free / 1e9
    except OSError:
        return 1e9


def deliver(src, dst):
    tmp = dst + '.part'
    try:
        shutil.copyfile(src, tmp)
        os.replace(tmp, dst)
    except PermissionError:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise Fail('Could not write %s.' % dst, 'The old video is probably open in a player. Close it and run "Render reel" again.')


def phone_copy(src, dst):
    tmp = dst + '.part.mp4'
    cmd = ['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', src,
           '-vf', 'scale=720:1280:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-profile:v', 'high',
           '-b:v', '4M', '-maxrate', '5M', '-bufsize', '8M', '-pix_fmt', 'yuv420p',
           '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', tmp]
    log('%s run.py  $ %s' % (time.strftime('%H:%M:%S'), subprocess.list2cmdline(cmd)))
    r = subprocess.run(cmd, capture_output=True, text=True, errors='replace')
    if r.stderr:
        log(r.stderr)
    if r.returncode or not os.path.isfile(tmp):
        if os.path.exists(tmp):
            os.remove(tmp)
        raise Fail('The full-size video is done, but making the smaller phone copy failed.',
                   'The full-size video %s is fine to use. Details are in kit/log.txt.' % os.path.basename(src))
    try:
        os.replace(tmp, dst)
    except PermissionError:
        os.remove(tmp)
        raise Fail('Could not write %s.' % dst, 'The old phone copy is probably open in a player. Close it and run again.')


def open_folder(path):
    try:
        if sys.platform == 'win32':
            subprocess.Popen('explorer /select,"%s"' % os.path.normpath(path))
        elif sys.platform == 'darwin':
            subprocess.Popen(['open', '-R', path])
        else:
            subprocess.Popen(['xdg-open', os.path.dirname(path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pack', required=True)
    ap.add_argument('--episode', required=True)
    ap.add_argument('--song', required=True)
    ap.add_argument('--no-open', action='store_true')
    a = ap.parse_args()
    t0 = time.time()
    pack = os.path.abspath(a.pack)
    ep_file, song = os.path.abspath(a.episode), os.path.abspath(a.song)

    if not os.path.isfile(os.path.join(PROJ, 'build.py')):
        raise Fail('The render engine (kit/ringfall) is missing from this folder.',
                   'Download the render pack again and unzip the whole folder.')
    if not os.path.isfile(song):
        raise Fail('The song file was not found: %s' % song, 'Put the song in this folder, or drag it onto "Render reel".')
    ep, ep_id = check_episode(ep_file)
    ffmpeg_ok()
    if free_gb(PROJ) < MIN_FREE_GB:
        raise Fail('There is less than %.0f GB of free disk space.' % MIN_FREE_GB, 'Free up some space and run "Render reel" again.')

    for d in ('episodes', 'music', 'out'):              # a zip does not carry empty folders; import_studio needs episodes/
        os.makedirs(os.path.join(PROJ, d), exist_ok=True)
    cores = os.cpu_count() or 4
    say('Episode  %s   (%s)' % (ep_id, os.path.basename(ep_file)))
    say('Song     %s' % os.path.basename(song))
    say('')
    say('Step 1 of 3: reading the song')
    rc = stream([sys.executable, '-u', os.path.join(PROJ, 'import_studio.py'), ep_file, song, '--replace'], 'import', t0,
                hide=('next ',))
    if rc:
        raise Fail('Reading the song failed.',
                   'Check that the song file plays in a normal music player. If it does, convert it to .mp3 or .wav and try again.')

    say('')
    say('Step 2 of 3: rendering the video on %d CPU cores (this is the long part, usually 5 to 30 minutes)' % cores)
    final = os.path.join(PROJ, 'out', ep_id, ep_id + '.mp4')
    t_build = time.time()
    rc = stream([sys.executable, '-u', os.path.join(PROJ, 'build.py'), ep_id, '--no-vault', '--workers', str(cores)], 'build', t0,
                hide_json=True, hide_paths=True)
    made = os.path.isfile(final) and os.path.getmtime(final) >= t_build - 1
    if rc and made:
        say('Note: the video was made, but the quality check at the end of the build stopped with an error (see kit/log.txt).')
    elif rc or not made:
        raise Fail('Rendering the video failed, so no video was made.',
                   'If it stopped within a few seconds, the reel\'s settings hit a bug in the engine: send kit/log.txt to whoever '
                   'gave you this pack. If it stopped part-way through, close other heavy programs and run "Render reel" again.')

    say('')
    say('Step 3 of 3: saving the video and a phone-size copy')
    out_full = os.path.join(pack, ep_id + '.mp4')
    out_phone = os.path.join(pack, ep_id + '_phone.mp4')
    deliver(final, out_full)
    phone_copy(out_full, out_phone)
    say('')
    say('Done in %s.' % clock(time.time() - t0))
    say('  %s   (full quality, 1080x1920)' % out_full)
    say('  %s   (smaller, for sending to a phone)' % out_phone)
    if not a.no_open and os.environ.get('RINGFALL_NO_OPEN') != '1':
        open_folder(out_full)


if __name__ == '__main__':
    try:
        main()
    except Fail as e:
        say('')
        say('PROBLEM: %s' % e.what)
        say('WHAT TO TRY: %s' % e.tip)
        sys.exit(1)
    except KeyboardInterrupt:
        say('')
        say('Stopped.')
        sys.exit(1)
    except Exception as e:                                    # anything unexpected: still a plain message
        import traceback
        log(traceback.format_exc())
        say('')
        say('PROBLEM: something unexpected went wrong (%s: %s).' % (type(e).__name__, e))
        say('WHAT TO TRY: run "Render reel" again. If it happens again, send kit/log.txt to whoever gave you this pack.')
        sys.exit(1)
