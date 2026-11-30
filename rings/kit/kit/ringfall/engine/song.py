# ringfall engine (soju.gg/rings render pack)
pass
import json
import os
import numpy as np
DRUM_CAL = 0.010
def standin(bpm, duration, kick_bar=4):
    beat = 60.0 / bpm
    n = int(duration / beat) + 2
    beats = np.arange(n) * beat
    bar = np.arange(n) % 4
    bars = np.arange(n) // 4
    energy = np.where(bars < kick_bar, 0.35, np.where((bars // 8) % 2 == 0, 0.7, 0.9))
    strength = np.where(bar == 0, 1.0, np.where(bar == 2, 0.7, 0.5))
    return dict(bpm=float(bpm), beats=beats.tolist(), bar=bar.tolist(), energy=energy.tolist(),
                strength=strength.tolist(), source='stand-in grid at %g BPM (no song file yet)' % bpm)
def analyse(path, start=0.0, duration=62.0, cache=True):
    cpath = '%s.%.2f_%.0f.beats.json' % (path, start, duration)
    if cache and os.path.exists(cpath) and os.path.getmtime(cpath) >= os.path.getmtime(path):
        with open(cpath) as fh:
            return json.load(fh)
    import librosa
    y, sr = librosa.load(path, sr=22050, mono=True, offset=start, duration=duration)
    hop = 256
    env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
    tempo, frames = librosa.beat.beat_track(onset_envelope=env, sr=sr, hop_length=hop, start_bpm=120, tightness=120)
    tempo = float(np.atleast_1d(tempo)[0])
    beats = librosa.frames_to_time(frames, sr=sr, hop_length=hop)
    fine_hop = 64
    fenv = librosa.onset.onset_strength(y=y, sr=sr, hop_length=fine_hop)
    ft = np.arange(len(fenv)) * fine_hop / sr
    def comb(bpm, phases):
        T = 60.0 / bpm
        best = (-1.0, 0.0)
        for ph in phases(T):
            v = float(np.interp(np.arange(ph, ft[-1], T), ft, fenv).sum())
            if v > best[0]:
                best = (v, ph)
        return best
    coarse = [(comb(b_, lambda T: np.linspace(0, T, 48, endpoint=False)), b_) for b_ in np.arange(tempo - 3.0, tempo + 3.0, 0.02)]
    bpm0 = max(coarse)[1]
    fine = [(comb(b_, lambda T: np.linspace(0, T, 96, endpoint=False)), b_) for b_ in np.arange(bpm0 - 0.03, bpm0 + 0.0301, 0.002)]
    (_, ph0), tempo = max(fine)
    T = 60.0 / tempo
    (_, ph0) = comb(tempo, lambda T_: np.arange(ph0 - 0.012, ph0 + 0.012, 0.001) % T_)
    beats = np.arange(ph0 % T, duration, T)
    st = np.array([env[min(len(env) - 1, int(round(b * sr / hop)))] for b in beats])
    low = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop, fmax=160)
    lo = np.array([low[max(0, int(round(b * sr / hop)) - 1):int(round(b * sr / hop)) + 2].max() for b in beats])
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=hop)[0]
    bdb = np.array([20 * np.log10(np.sqrt(np.mean(rms[int(b * sr / hop):max(int(b * sr / hop) + 1, int((b + 60 / tempo) * sr / hop))] ** 2)) + 1e-6)
                    for b in beats])
    jump = np.array([bdb[i:i + 4].mean() - bdb[i - 4:i].mean() if 4 <= i <= len(bdb) - 4 else 0.0 for i in range(len(bdb))])
    by_step = [np.sort(np.abs(jump[ph::4]))[-8:].sum() for ph in range(4)]
    by_kick = [lo[ph::4].mean() + 0.5 * st[ph::4].mean() for ph in range(4)]
    phase = int(np.argmax(by_step)) if max(by_step) > 1.15 * sorted(by_step)[-2] else int(np.argmax(by_kick))
    bar = (np.arange(len(beats)) - phase) % 4
    e = []
    for i, b in enumerate(beats):
        a = int(b * sr / hop)
        z = int((beats[i + 1] if i + 1 < len(beats) else b + 60 / tempo) * sr / hop)
        e.append(float(np.sqrt(np.mean(rms[a:max(a + 1, z)] ** 2))))
    e = np.array(e)
    db = 20 * np.log10(e + 1e-6)
    energy = np.clip((db - np.percentile(db, 5)) / max(1e-6, np.percentile(db, 95) - np.percentile(db, 5)), 0, 1)
    out = dict(bpm=round(tempo, 3), beats=[round(float(b), 4) for b in beats], bar=bar.tolist(),
               energy=[round(float(x), 3) for x in energy], strength=[round(float(x), 3) for x in st / (st.max() + 1e-9)],
               source='%s from %.2f s' % (os.path.basename(path), start))
    if cache:
        with open(cpath, 'w') as fh:
            json.dump(out, fh)
    return out
def drums(y, sr, hop=128):
    pass
    import librosa
    n_fft = 1024
    S = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop))
    _, P = librosa.decompose.hpss(S, kernel_size=(31, 31), margin=3.0)
    f = librosa.fft_frequencies(sr=sr, n_fft=n_fft)
    L = np.log1p(30.0 * P)
    flux = np.maximum(0.0, np.diff(L, axis=1, prepend=L[:, :1]))
    weight = np.array([1.0, 0.9, 0.45])
    bands = [(f >= 30) & (f < 150), (f >= 150) & (f < 4000), f >= 6000]
    env = np.stack([flux[b].sum(axis=0) for b in bands])
    env /= np.percentile(env, 99, axis=1, keepdims=True) + 1e-9
    total = weight @ env
    total = total / (np.percentile(total, 99) + 1e-9)
    pk = librosa.util.peak_pick(total, pre_max=6, post_max=6, pre_avg=24, post_avg=24, delta=0.25, wait=8)
    late = n_fft / (2.0 * sr) + DRUM_CAL
    out = []
    for i in pk:
        d = 0.0
        if 0 < i < len(total) - 1:
            a, b, c = total[i - 1], total[i], total[i + 1]
            den = a - 2 * b + c
            d = 0.5 * (a - c) / den if den != 0 else 0.0
        t = (i + d) * hop / sr + late
        kind = int(np.argmax(env[:, i] * weight))
        out.append([round(float(t), 4), round(float(min(1.0, total[i])), 3), kind])
    return out
def window(path, start, duration):
    pass
    cpath = '%s.win_%.3f_%.2f_v%d.json' % (path, start, duration, WINDOW_VERSION)
    if os.path.exists(cpath) and os.path.getmtime(cpath) >= os.path.getmtime(path):
        with open(cpath) as fh:
            return json.load(fh)
    out = _window(path, start, duration)
    with open(cpath, 'w') as fh:
        json.dump(out, fh)
    return out
WINDOW_VERSION = 2
def _window(path, start, duration):
    import librosa
    total = librosa.get_duration(path=path)
    full = analyse(path, 0.0, total)
    beats = np.array(full['beats'])
    m = (beats >= start - 0.02) & (beats <= start + duration)
    idx = np.flatnonzero(m)
    y, sr = librosa.load(path, sr=22050, mono=True, offset=start, duration=duration + 1.0)
    b = beats[idx] - start
    db = []
    for i, t in enumerate(b):
        t1 = b[i + 1] if i + 1 < len(b) else t + 60.0 / full['bpm']
        x = y[int(max(0, t) * sr):int(t1 * sr)]
        db.append(20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9) if len(x) else -90.0)
    db = np.array(db)
    lo, hi = np.percentile(db, 5), np.percentile(db, 95)
    energy = np.clip((db - lo) / max(1e-6, hi - lo), 0, 1)
    st = np.array(full['strength'])[idx]
    dr = drums(y[:int((duration + 1.0) * sr)], sr)
    return dict(drums=dr, bpm=full['bpm'], beats=[round(float(x), 4) for x in np.maximum(b, 0.0)], bar=[int(x) for x in np.array(full['bar'])[idx]],
                energy=[round(float(x), 3) for x in energy], strength=[round(float(x), 3) for x in st / (st.max() + 1e-9)],
                loud_db=[round(float(x), 1) for x in db],
                source='%s, %.2f s to %.2f s' % (os.path.basename(path), start, start + duration))
def load(ep, root):
    m = ep.get('music', {})
    f = m.get('file')
    if m.get('grid'):
        out = dict(m['grid'])
    elif f and os.path.exists(os.path.join(root, f)):
        out = window(os.path.join(root, f), float(m.get('start', 0.0)), float(m.get('duration', 62.0)))
    else:
        return standin(float(m.get('bpm', 128)), 64.0)
    if f and os.path.exists(os.path.join(root, f)):
        ev = stem_events(os.path.join(root, f), float(m.get('start', 0.0)), float(m.get('duration', 62.0)), root)
        if ev:
            out['events'] = ev
            out['events_source'] = 'stems'
    return out
def stem_events(path, start, duration, root):
    pass
    import subprocess
    import sys
    py = os.path.join(root, '.stems_venv', 'Scripts' if sys.platform == 'win32' else 'bin', 'python.exe' if sys.platform == 'win32' else 'python')
    script = os.path.join(root, 'engine', 'stems.py')
    if not (os.path.isfile(py) and os.path.isfile(script)) or os.environ.get('RINGFALL_NO_STEMS') == '1':
        return None
    out = '%s.events_%.3f_%.2f.tmp.json' % (path, start, duration)
    try:
        r = subprocess.run([py, script, path, '--start', '%.4f' % start, '--duration', '%.3f' % duration, '--out', out],
                           capture_output=True, text=True, timeout=1800)
        if r.returncode or not os.path.isfile(out):
            print('stems: not used (%s)' % (r.stderr.strip().splitlines() or ['failed'])[-1][:160])
            return None
        with open(out, encoding='utf8') as fh:
            ev = json.load(fh)
        os.remove(out)
        return ev.get('events', ev) if isinstance(ev, dict) else None
    except Exception as e:
        print('stems: not used (%s)' % e)
        return None
class Grid:
    pass
    def __init__(self, song):
        self.song = song
        self.beats = np.array(song['beats'])
        self.bar = np.array(song['bar'])
        self.energy = np.array(song['energy'])
        self.strength = np.array(song['strength'])
        self.beat_len = float(np.median(np.diff(self.beats)))
        self.anchors = []
        lines = np.flatnonzero(self.bar == 0)
        for j in range(1, len(lines) - 2):
            p_, b_, n1, n2 = lines[j - 1], lines[j], lines[j + 1], lines[j + 2]
            step = self.energy[b_:n1].mean() - self.energy[p_:b_].mean()
            held = self.energy[b_:n2].mean() - self.energy[p_:b_].mean()
            if step >= 0.15 and held >= 0.15:
                if not self.anchors or b_ - self.anchors[-1] >= 16:
                    self.anchors.append(int(b_))
    def energy_at(self, t):
        return float(self.energy[self.phase(t)[0]])
    def phase(self, t):
        pass
        i = int(np.clip(np.searchsorted(self.beats, t, side='right') - 1, 0, len(self.beats) - 2))
        return i, float(np.clip((t - self.beats[i]) / (self.beats[i + 1] - self.beats[i]), 0, 1))
    def bars_before(self, t):
        pass
        i, _ = self.phase(t)
        if t < self.beats[0]:
            return 0, 0.0
        n = int(np.sum(self.bar[:i + 1] == 0))
        last = np.flatnonzero(self.bar[:i + 1] == 0)
        since = t - self.beats[last[-1]] if len(last) else t
        return n, float(since)
def envelope(ep, root, n, fps, grid):
    pass
    m = ep.get('music', {})
    f = m.get('file')
    t = np.arange(n) / fps
    if f and os.path.exists(os.path.join(root, f)):
        import librosa
        from scipy.signal import butter, sosfilt
        sr = 22050
        y, _ = librosa.load(os.path.join(root, f), sr=sr, mono=True, offset=float(m.get('start', 0.0)), duration=n / fps + 0.5)
        lo = sosfilt(butter(4, 150 / (sr / 2), output='sos'), y)
        kick = np.zeros(n)
        full = np.zeros(n)
        for i in range(n):
            a, b = int(i * sr / fps), int((i + 1) * sr / fps)
            if a >= len(y):
                break
            kick[i] = np.sqrt(np.mean(lo[a:b] ** 2))
            full[i] = np.sqrt(np.mean(y[a:b] ** 2))
        kick = kick / (np.percentile(kick, 97) + 1e-9)
        full = full / (np.percentile(full, 97) + 1e-9)
    else:
        kick = np.zeros(n)
        for i, tt in enumerate(t):
            j, frac = grid.phase(tt)
            kick[i] = math_exp(-frac * grid.beat_len / 0.12) * (1.0 if grid.bar[j] == 0 else 0.6)
        full = np.array([grid.energy_at(tt) for tt in t])
    out_k = np.zeros(n)
    acc = 0.0
    for i in range(n):
        acc = max(float(kick[i]), acc * np.exp(-1.0 / fps / 0.14))
        out_k[i] = min(1.0, acc)
    k = np.ones(13) / 13
    full_s = np.clip(np.convolve(np.pad(full, 6, mode='edge'), k, mode='valid'), 0, 1)
    loud = np.array([grid.energy_at(tt) for tt in t])
    kk = np.ones(41) / 41
    loud_s = np.convolve(np.pad(loud, 20, mode='edge'), kk, mode='valid')
    return dict(kick=out_k, full=full_s, loud=np.clip(loud_s, 0, 1))
def math_exp(x):
    return float(np.exp(x))
