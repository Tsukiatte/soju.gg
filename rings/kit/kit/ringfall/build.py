# ringfall engine (soju.gg/rings render pack)
pass
import json
import os
import shutil
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'engine'))
sys.path.insert(0, HERE)
os.environ.setdefault('NUMBA_NUM_THREADS', '1')
import render
def seg(args):
    ep_path, a, b, out = args
    return render.render_range(ep_path, a, b, out)
def run_jobs(jobs, workers):
    pass
    total = sum(b - a for _, a, b, _ in jobs)
    t0 = time.perf_counter()
    last = -1
    with ProcessPoolExecutor(workers) as ex:
        futs = [ex.submit(seg, j) for j in jobs]
        while True:
            done = 0
            for (_, a, b, out), fu in zip(jobs, futs):
                if fu.done():
                    done += b - a
                else:
                    try:
                        with open(out + '.progress') as fh:
                            done += int(fh.read().strip() or 0)
                    except (OSError, ValueError):
                        pass
            pct = int(100 * done / max(1, total))
            if pct != last:
                el = time.perf_counter() - t0
                left = el / done * (total - done) if done > total * 0.03 else None
                print('progress %d%%  (%d of %d frames%s)' % (pct, done, total, '' if left is None else ', about %d min %02d s left' % divmod(int(left), 60)),
                      flush=True)
                last = pct
            if all(fu.done() for fu in futs):
                break
            time.sleep(2)
        segs = [fu.result() for fu in futs]
    for _, _, _, out in jobs:
        try:
            os.remove(out + '.progress')
        except OSError:
            pass
    return segs
def main():
    t0 = time.perf_counter()
    took = {}
    def mark(name):
        nonlocal t0
        took[name] = round(time.perf_counter() - t0, 1)
        t0 = time.perf_counter()
    ep_id = sys.argv[1]
    workers = int(sys.argv[sys.argv.index('--workers') + 1]) if '--workers' in sys.argv else (os.cpu_count() or 6)
    if '--preset' in sys.argv:
        os.environ['RINGFALL_X264_PRESET'] = sys.argv[sys.argv.index('--preset') + 1]
    ep_path = os.path.join(HERE, 'episodes', ep_id + '.json')
    ep = render.load(ep_path)
    od = os.path.join(HERE, 'out', ep_id)
    os.makedirs(od, exist_ok=True)
    reel = render.Reel(ep)
    reel.frame(0)
    mark('set-up (simulation, song, compile)')
    n = reel.n_frames
    silent = os.path.join(od, 'video_silent.mp4')
    wav = os.path.join(od, 'bed.wav')
    import bed
    sound = None
    if '--video-only' not in sys.argv:
        sound = ThreadPoolExecutor(1).submit(bed.build, wav, reel, ep)
    reuse = int(sys.argv[sys.argv.index('--reuse-until') + 1]) if '--reuse-until' in sys.argv else 0
    if reuse or '--skip-video' not in sys.argv:
        keep = []
        if reuse:
            kept = os.path.join(od, 'keep.mp4')
            subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', silent, '-frames:v', str(reuse), '-c', 'copy', kept], check=True)
            got = ''
            if shutil.which('ffprobe'):
                got = subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames',
                                      '-of', 'csv=p=0', kept], capture_output=True, text=True).stdout.strip()
            assert got in (str(reuse), ''), 'the kept part has %s frames, not %d' % (got, reuse)
            keep = [kept]
        step = (n - reuse + workers - 1) // workers
        jobs = [(ep_path, a, min(n, a + step), os.path.join(od, 'seg%02d.mp4' % i)) for i, a in enumerate(range(reuse, n, step))]
        segs = run_jobs(jobs, workers)
        lst = os.path.join(od, 'segs.txt')
        with open(lst, 'w') as fh:
            fh.writelines("file '%s'\n" % os.path.basename(x) for x in keep + segs)
        joined = os.path.join(od, 'video_joined.mp4')
        subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst,
                        '-c', 'copy', joined], check=True, cwd=od)
        os.replace(joined, silent)
        for x in keep + segs:
            os.remove(x)
        mark('picture: %d frames on %d workers' % (n - reuse, workers))
    if '--video-only' in sys.argv:
        print(silent, took)
        return
    sound.result()
    mark('sound (finished after the picture)')
    final = os.path.join(od, ep_id + '.mp4')
    subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', silent, '-i', wav, '-map', '0:v', '-map', '1:a',
                    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', final], check=True)
    mark('join picture and sound')
    import audit
    res = audit.audit(ep, reel, final, wav)
    mark('audit')
    res['build_seconds'] = dict(took, total=round(sum(took.values()), 1))
    with open(os.path.join(od, 'audit.json'), 'w') as fh:
        json.dump(res, fh, indent=1)
    print(json.dumps({k: res[k] for k in ('pass', 'failed', 'build_seconds')}, indent=1))
    print(final)
    if '--no-vault' not in sys.argv:
        try:
            import vault
            vault.update(ep_id=ep_id)
        except Exception as e:
            print('vault: skipped (%s)' % e)
if __name__ == '__main__':
    main()
