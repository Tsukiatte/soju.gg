# ringfall engine (soju.gg/rings render pack)
pass
import os
import subprocess
import wave
import numpy as np
from scipy.signal import butter, lfilter
from sfx import SR, hz, midi
PROG = [(-3, 0, 4, 7), (-7, -3, 0, 4), (0, 4, 7, 11), (-5, -1, 2, 5)]
ROOT = midi('C4')
KICK_IN_BAR = 4
COMBO_TOP = 12
def lp(x, fc, order=2):
    b, a = butter(order, fc / (SR / 2))
    return lfilter(b, a, x)
def hp(x, fc, order=2):
    b, a = butter(order, fc / (SR / 2), 'high')
    return lfilter(b, a, x)
def t_(dur):
    return np.arange(int(dur * SR)) / SR
MUFFLE_DEF = {'on': True, 'cutoff_hz': 600.0, 'rise_ms': 350.0, 'fall_ms': 400.0}
MUFFLE_OPEN_HZ = 20000.0
MUFFLE_Q = 10 ** (3 / 20.0)
def muffle_spec(ep):
    m = dict(MUFFLE_DEF)
    m.update((ep.get('look') or {}).get('muffle') or {})
    return m
def muffle_open(t, runs, rise, fall):
    pass
    o = np.zeros_like(t)
    for a, b in runs:
        g = np.where((t >= a) & (t <= b), 1.0, 0.0)
        if rise > 1e-3:
            u = np.clip((t - (a - rise)) / rise, 0, 1)
            g = np.maximum(g, np.where(t < a, u ** 3, 0.0))
        if fall > 1e-3:
            u = np.clip((t - b) / fall, 0, 1)
            g = np.maximum(g, np.where(t > b, (1 - u) ** 2, 0.0))
        o = np.maximum(o, g)
    return o
def muffle_hz(openness, cutoff):
    return cutoff * (MUFFLE_OPEN_HZ / cutoff) ** openness
try:
    from numba import njit
except ImportError:
    def njit(*a, **k):
        return (lambda f: f) if not (a and callable(a[0])) else a[0]
@njit(cache=True)
def _sweep_lp(x, fc, sr, q, block):
    pass
    n, ch = x.shape
    y = np.empty_like(x)
    z1 = np.zeros(ch)
    z2 = np.zeros(ch)
    b0 = b1 = b2 = a1 = a2 = 0.0
    for i in range(n):
        if i % block == 0:
            f = min(fc[i], 0.45 * sr)
            w0 = 2 * np.pi * f / sr
            al = np.sin(w0) / (2 * q)
            cw = np.cos(w0)
            a0 = 1 + al
            b0 = (1 - cw) / 2 / a0
            b1 = (1 - cw) / a0
            b2 = b0
            a1 = -2 * cw / a0
            a2 = (1 - al) / a0
        for c in range(ch):
            v = x[i, c]
            o = b0 * v + z1[c]
            z1[c] = b1 * v - a1 * o + z2[c]
            z2[c] = b2 * v - a2 * o
            y[i, c] = o
    return y
def muffle(sig, openness, cutoff):
    pass
    if len(sig) == 0 or np.min(openness) >= 0.999:
        return sig
    return _sweep_lp(np.ascontiguousarray(sig), muffle_hz(openness, cutoff).astype(np.float64), float(SR), MUFFLE_Q, 16)
class Mix:
    def __init__(self, dur):
        self.n = int(round(dur * SR))
        self.L = np.zeros(self.n)
        self.R = np.zeros(self.n)
    def add(self, sig, t0, gain=1.0, pan=0.0):
        o = int(round(t0 * SR))
        if o >= self.n or o + len(sig) <= 0:
            return
        if o < 0:
            sig, o = sig[-o:], 0
        e = min(self.n, o + len(sig))
        s = sig[:e - o] * gain
        self.L[o:e] += s * (1 - max(0, pan))
        self.R[o:e] += s * (1 + min(0, pan))
def pad(notes, dur, vol):
    t = t_(dur)
    s = sum(np.sin(2 * np.pi * hz(m) * d * t + d * 3) for m in notes for d in (0.996, 1.0, 1.004))
    env = np.minimum(1, t / 1.2) * np.minimum(1, (dur - t) / 1.4)
    return lp(s, 1400) * env * vol
def bell(m, dur=2.4, vol=0.1):
    t = t_(dur)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t * 3) + 0.2 * np.sin(2 * np.pi * f * 3.01 * t) * np.exp(-t * 6)
    return s * np.exp(-t * 2.2) * np.minimum(1, t / 0.003) * vol
def kick(vol):
    t = t_(0.35)
    f = 48 + 95 * np.exp(-t * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9) * vol
def snap(vol, seed):
    t = t_(0.22)
    n = np.random.RandomState(seed).uniform(-1, 1, len(t))
    return hp(lp(n, 6000), 900) * np.exp(-t * 22) * vol
def hat(vol, seed):
    t = t_(0.06)
    n = np.random.RandomState(seed).uniform(-1, 1, len(t))
    return hp(n, 7000) * np.exp(-t * 70) * vol
def bass(m, dur, vol):
    t = t_(dur)
    s = np.sin(2 * np.pi * hz(m) * t) + 0.25 * np.sin(2 * np.pi * hz(m) * 2 * t)
    return s * np.minimum(1, t / 0.01) * np.minimum(1, (dur - t) / 0.08) * vol
def tick(m, vol):
    t = t_(0.5)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * 18)
    return s * np.exp(-t * 9) * np.minimum(1, t / 0.001) * vol
def swell(dur, vol, seed=3):
    t = t_(dur)
    n = np.random.RandomState(seed).uniform(-1, 1, len(t))
    s = lp(n, 2500) * (0.25 + 0.75 * (t / dur) ** 1.6)
    return s * vol
def build(path, reel, ep):
    D = reel.duration
    finish = reel.finish
    fps = reel.p.fps
    s = reel.s
    mix = Mix(D)
    grid = reel.grid
    BEAT = grid.beat_len
    BAR = 4 * BEAT
    lines = [t for t, pos in zip(grid.beats, grid.bar) if pos == 0]
    song_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', ep.get('music', {}).get('file', '') or 'none')
    has_song = os.path.isfile(song_file)
    pent = [0, 2, 4, 7, 9]
    for b, t0 in enumerate(lines):
        if has_song:
            break
        if t0 >= finish + 0.2:
            break
        ch = PROG[b % len(PROG)]
        mix.add(pad([ROOT + c - 12 for c in ch] + [ROOT + ch[1]], BAR + 1.4, 0.022 if b < KICK_IN_BAR else 0.04), t0 - 0.2)
        for i in range(8):
            if i in (5, 7) and b % 2 == 0:
                continue
            m = ROOT + 12 + ch[(i * 2 + b) % 4] + (12 if i == 6 else 0)
            mix.add(bell(m, vol=0.026 if b < KICK_IN_BAR else 0.08), t0 + i * BEAT / 2, pan=0.35 * (1 if i % 2 else -1))
        if b >= KICK_IN_BAR:
            for q in range(4):
                tb = t0 + q * BEAT
                if tb >= finish:
                    break
                if q in (0, 2):
                    mix.add(kick(0.8), tb)
                if q in (1, 3):
                    mix.add(snap(0.24, b * 4 + q), tb)
                for h in range(2):
                    mix.add(hat(0.05 if h else 0.035, b * 8 + q * 2 + h), tb + h * BEAT / 2, pan=0.3)
            for q in range(2):
                mix.add(bass(ROOT - 24 + ch[0] % 12, BEAT * 2 - 0.05, 0.24), t0 + q * 2 * BEAT)
    if not has_song:
        for m in (ROOT + 12, ROOT + 19, ROOT + 24):
            mix.add(bell(m, dur=2.4, vol=0.05), 0.0)
    r = np.random.RandomState(11)
    for i in np.flatnonzero(s['bounce'] > 0):
        mix.add(tick(midi('C5') + pent[r.randint(5)], 0.016), i / fps, pan=float(np.clip(s['x'][i] / 300, -0.6, 0.6)))
    esc = np.flatnonzero(s['escape'] > 0)
    cat = list(np.flatnonzero(s['catch'] > 0)) + [int(round(finish * fps))]
    runs = [(i / fps, min(finish, cat[n_] / fps) if n_ < len(cat) else finish) for n_, i in enumerate(esc)] + [(finish, 1e9)]
    mf = muffle_spec(ep)
    mf_on, mf_cut = bool(mf.get('on', True)), float(np.clip(float(mf.get('cutoff_hz', 600)), 80, 12000))
    mf_rise, mf_fall = max(0.0, float(mf.get('rise_ms', 350)) / 1000.0), max(0.0, float(mf.get('fall_ms', 400)) / 1000.0)
    def song_muffle(sig, t_reel):
        return muffle(sig, muffle_open(t_reel, runs, mf_rise, mf_fall), mf_cut) if mf_on else sig
    for n_, i in enumerate(esc):
        t0 = i / fps
        t1 = min(finish, cat[n_] / fps) if n_ < len(cat) else finish
        mix.add(bell(ROOT + 24, dur=0.9, vol=0.05), t0)
        mix.add(bell(ROOT + 31, dur=0.9, vol=0.04), t0 + 0.07)
        dur = max(0.15, t1 - t0)
        tt = t_(dur)
        sh = hp(np.random.RandomState(100 + n_).uniform(-1, 1, len(tt)), 5500) * (0.6 + 0.4 * np.sin(2 * np.pi * 15 * tt))
        sh *= np.minimum(1, tt / 0.06) * np.minimum(1, (dur - tt) / 0.08) * 0.018
        mix.add(sh, t0)
        for q, j in enumerate(range(i, int(round(t1 * fps)), 6)):
            st_ = min(q, COMBO_TOP)
            m = midi('C5') + 12 * (st_ // 5) + pent[st_ % 5] + (12 if q > COMBO_TOP and q % 2 else 0)
            mix.add(tick(m, 0.03 * (1 + 0.5 * st_ / COMBO_TOP)), j / fps, pan=float(np.clip(s['x'][min(j, len(s['x']) - 1)] / 400, -0.6, 0.6)))
        if t1 < finish:
            mix.add(kick(0.55), t1)
            mix.add(snap(0.22, 500 + n_), t1)
            mix.add(bell(ROOT + 12, dur=0.6, vol=0.05), t1)
    if getattr(reel, 'loop', None):
        t_in = reel.f_rw / float(fps) + 0.22 * (D - reel.f_rw / float(fps))
        for tb in reel.pre.bounces(t_in - D):
            if D + tb < D - 0.02:
                mix.add(tick(midi('C5') + pent[r.randint(5)], 0.016), D + tb)
        rise = swell(1.5, 0.10, seed=7)
        mix.add(rise * np.minimum(1, t_(1.5) / 0.4), D - 1.5)
    mix.add(kick(0.9), finish)
    mix.add(swell(0.5, 0.25)[::-1] * np.linspace(1, 0, int(0.5 * SR)), finish)
    if not has_song:
        for j, m in enumerate((ROOT + 12, ROOT + 16, ROOT + 19, ROOT + 24, ROOT + 28)):
            mix.add(bell(m, dur=D - finish, vol=0.09), finish + j * 0.03)
        mix.add(kick(0.7), finish)
        mix.add(pad([ROOT - 12, ROOT - 5, ROOT + 4], D - finish, 0.05), finish)
    else:
        st = float(ep['music'].get('start', 0.0))
        raw_song = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-ss', str(st), '-t', str(D), '-i', song_file,
                                   '-f', 's16le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout
        sg = np.frombuffer(raw_song, np.int16).astype(np.float64).reshape(-1, 2) / 32768
        sg = sg[:mix.n].copy()
        loop = getattr(reel, 'loop', None)
        if loop:
            lp = loop if isinstance(loop, dict) else {}
            Dn = len(sg) / float(SR)
            half = Dn / 2
            out = float(lp.get('fade_out_ms', 600)) / 1000.0
            out_end = float(np.clip(float(lp.get('fade_out_end_ms', 300)) / 1000.0, -half, half))
            fin = float(lp.get('fade_in_ms', 1500)) / 1000.0
            early = float(np.clip(float(lp.get('fade_in_early_ms', 300)) / 1000.0, -half, half))
            t = np.arange(len(sg)) / float(SR)
            def start_g(x):
                if fin <= 0.01:
                    return (x >= -early).astype(float)
                return np.where(x < -early, 0.0, np.minimum(1, (x + early) / fin) ** 2)
            def ending_g(x):
                if out <= 0.01:
                    return (x < -out_end).astype(float)
                return np.where(x >= -out_end, 0.0, np.where(x > -out_end - out, np.clip((-out_end - x) / out, 0, 1) ** 2, 1.0))
            def song_at(t0, dur):
                n = int(round(dur * SR))
                buf = np.zeros((n, 2))
                a0, a1 = max(0.0, t0), t0 + dur
                if a1 <= a0 or n == 0:
                    return buf
                raw_x = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-ss', '%.6f' % a0, '-t', '%.6f' % (a1 - a0 + 0.1),
                                        '-i', song_file, '-f', 's16le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout
                got = np.frombuffer(raw_x, np.int16).astype(np.float64).reshape(-1, 2) / 32768
                i0_ = int(round((a0 - t0) * SR))
                k = max(0, min(n - i0_, len(got)))
                buf[i0_:i0_ + k] = got[:k]
                return buf
            sg = song_muffle(sg * np.minimum(start_g(t), ending_g(t - Dn))[:, None], t)
            if early > 0.01:
                n_lead = int(round(early * SR))
                tl = t[len(sg) - n_lead:] - Dn
                sg[len(sg) - n_lead:] += song_muffle(song_at(st - early, early)[:n_lead] * start_g(tl)[:, None], tl)
            if out_end < -0.01:
                n_tl = min(len(sg), int(round(-out_end * SR)))
                sg[:n_tl] += song_at(st + Dn, n_tl / float(SR))[:n_tl] * ending_g(t[:n_tl])[:, None]
        else:
            fin = int(0.03 * SR)
            sg[:fin] *= np.linspace(0, 1, fin)[:, None]
            sg = song_muffle(sg, np.arange(len(sg)) / float(SR))
        fx_peak = max(np.max(np.abs(mix.L)), np.max(np.abs(mix.R)), 1e-9)
        sp = max(np.max(np.abs(sg)), 1e-9)
        k_fx = 0.16 * sp / fx_peak
        mix.L *= k_fx
        mix.R *= k_fx
        mix.L[:len(sg)] += sg[:, 0]
        mix.R[:len(sg)] += sg[:, 1]
    if not getattr(reel, 'loop', None):
        fade = int(0.35 * SR)
        for chn in (mix.L, mix.R):
            chn[-fade:] *= np.linspace(1, 0, fade)
    x = np.stack([mix.L, mix.R], 1)
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.9
    x = np.tanh(x * 1.3) / np.tanh(1.3)
    raw = path + '.raw.wav'
    with wave.open(raw, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    import json
    import re
    m = subprocess.run(['ffmpeg', '-hide_banner', '-i', raw, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json',
                        '-f', 'null', '-'], capture_output=True, text=True).stderr
    js = json.loads(re.findall(r'\{[^{}]*\}', m)[-1])
    af = ('loudnorm=I=-16:TP=-1.5:LRA=11:linear=true:measured_I={input_i}:measured_TP={input_tp}:'
          'measured_LRA={input_lra}:measured_thresh={input_thresh}:offset={target_offset}').format(**js)
    subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', raw, '-af', af, '-ar', str(SR), path], check=True)
    os.remove(raw)
    return path
