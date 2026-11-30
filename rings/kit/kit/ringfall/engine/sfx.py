# ringfall engine (soju.gg/rings render pack)
pass
import math
import wave
import subprocess
import numpy as np
SR = 48000
NOTE = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'Gb': 6,
        'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}
def midi(name):
    pass
    n, o = name[:-1], int(name[-1])
    return 12 * (o + 1) + NOTE[n]
def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12.0)
def _t(dur):
    return np.arange(int(dur * SR)) / SR
def env(n, a=0.005, d=0.08, s=0.6, r=0.05, dur=None):
    pass
    a_n, d_n, r_n = int(a * SR), int(d * SR), int(r * SR)
    e = np.full(n, s, np.float64)
    a_n = min(a_n, n)
    e[:a_n] = np.linspace(0, 1, a_n, endpoint=False) if a_n else e[:a_n]
    d_end = min(n, a_n + d_n)
    if d_end > a_n:
        e[a_n:d_end] = np.linspace(1, s, d_end - a_n, endpoint=False)
    if r_n and n > r_n:
        e[n - r_n:] *= np.linspace(1, 0, r_n)
    return e
def osc(kind, freq, dur, duty=0.5, phase=0.0):
    t = _t(dur)
    if callable(freq):
        f = freq(t)
        ph = np.cumsum(f) / SR + phase
    else:
        ph = freq * t + phase
    ph = ph % 1.0
    if kind == 'square':
        return np.where(ph < duty, 1.0, -1.0)
    if kind == 'tri':
        return 4 * np.abs(ph - 0.5) - 1
    if kind == 'saw':
        return 2 * ph - 1
    if kind == 'sine':
        return np.sin(2 * np.pi * ph)
    raise ValueError(kind)
_rng = np.random.RandomState(7)
def noise(dur, seed=None):
    r = np.random.RandomState(seed) if seed is not None else _rng
    return r.uniform(-1, 1, int(dur * SR))
def lowpass(x, cutoff):
    a = math.exp(-2 * math.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    b0 = 1 - a
    for i in range(len(x)):
        acc = b0 * x[i] + a * acc
        y[i] = acc
    return y
def highpass_simple(x):
    return np.concatenate([[0.0], np.diff(x)])
def note_square(m, dur, vol=0.25, duty=0.25, a=0.004, d=0.06, s=0.5, r=0.03, vib=0.0):
    f = hz(m)
    if vib:
        fn = lambda t: f * (1 + vib * np.sin(2 * np.pi * 5.5 * t) * np.clip(t * 4, 0, 1))
        w = osc('square', fn, dur, duty)
    else:
        w = osc('square', f, dur, duty)
    return w * env(len(w), a, d, s, r) * vol
def note_tri(m, dur, vol=0.35, a=0.003, d=0.05, s=0.8, r=0.03):
    w = osc('tri', hz(m), dur)
    return w * env(len(w), a, d, s, r) * vol
def kick(vol=0.9):
    dur = 0.18
    fn = lambda t: 50 + 110 * np.exp(-t * 35)
    w = osc('sine', fn, dur)
    return w * np.exp(-_t(dur) * 18) * vol
def snare(vol=0.35):
    dur = 0.14
    n = highpass_simple(noise(dur, 3))
    tone = osc('tri', 190, dur) * 0.4
    return (n * 0.9 + tone) * np.exp(-_t(dur) * 28) * vol
def hat(vol=0.12, open_=False):
    dur = 0.12 if open_ else 0.04
    n = highpass_simple(highpass_simple(noise(dur, 5)))
    return n * np.exp(-_t(dur) * (25 if open_ else 90)) * vol
def sfx_tick(pitch=1.0, vol=0.35):
    dur = 0.06
    w = osc('square', 1800 * pitch, dur, 0.5)
    return w * np.exp(-_t(dur) * 70) * vol
def sfx_blip(up=True, vol=0.3, base=600):
    dur = 0.12
    fn = (lambda t: base + 900 * t / dur) if up else (lambda t: base + 900 - 900 * t / dur)
    w = osc('square', fn, dur, 0.25)
    return w * env(len(w), 0.002, 0.05, 0.5, 0.04) * vol
def sfx_pop(vol=0.4):
    dur = 0.08
    fn = lambda t: 300 + 1500 * np.exp(-t * 60)
    w = osc('sine', fn, dur)
    return w * np.exp(-_t(dur) * 40) * vol
def sfx_ding(m=midi('E6'), vol=0.3, dur=0.9):
    w = osc('sine', hz(m), dur) + 0.35 * osc('sine', hz(m) * 2.01, dur) + 0.15 * osc('sine', hz(m) * 3.02, dur)
    return w * np.exp(-_t(dur) * 5) * vol
def sfx_shimmer(root=midi('C6'), vol=0.22, steps=8, step=0.05):
    notes = [0, 4, 7, 12, 16, 19, 24, 28]
    out = np.zeros(int((steps * step + 0.5) * SR))
    for i in range(steps):
        s = note_square(root + notes[i % len(notes)], 0.4, vol, duty=0.125, d=0.1, s=0.3, r=0.2)
        o = int(i * step * SR)
        out[o:o + len(s)] += s[:len(out) - o]
    return out
def sfx_whoosh(dur=0.6, up=True, vol=0.35):
    n = noise(dur, 11)
    t = _t(dur)
    p = t / dur if up else 1 - t / dur
    bright = highpass_simple(n)
    w = n * (1 - p) * 0.4 + bright * p
    shape = np.sin(np.pi * t / dur) ** 2
    return w * shape * vol
def sfx_riser(dur=2.0, vol=0.3):
    t = _t(dur)
    fn = lambda tt: 200 * 2 ** (3 * tt / dur)
    w = osc('square', fn, dur, 0.5) * 0.5 + highpass_simple(noise(dur, 13)) * 0.6
    return w * (t / dur) ** 2 * vol
def sfx_boom(vol=0.8):
    dur = 0.9
    fn = lambda t: 38 + 90 * np.exp(-t * 12)
    w = osc('sine', fn, dur) * 0.9 + noise(dur, 17) * 0.25 * np.exp(-_t(dur) * 9)
    return w * np.exp(-_t(dur) * 4.5) * vol
def sfx_slide(m0, m1, dur=0.35, vol=0.25, kind='square'):
    f0, f1 = hz(m0), hz(m1)
    fn = lambda t: f0 * (f1 / f0) ** (t / dur)
    w = osc(kind, fn, dur, 0.25)
    return w * env(len(w), 0.005, 0.05, 0.7, 0.08) * vol
def sfx_boing(vol=0.3):
    dur = 0.35
    fn = lambda t: 220 * (1 + 0.5 * np.sin(2 * np.pi * 14 * t) * np.exp(-t * 8)) * (1 + t * 2)
    w = osc('square', fn, dur, 0.25)
    return w * np.exp(-_t(dur) * 7) * vol
def sfx_yawn(vol=0.22):
    return sfx_slide(midi('A4'), midi('D4'), 0.6, vol, 'tri')
CHORDS = {
    'I': [0, 4, 7], 'ii': [2, 5, 9], 'iii': [4, 7, 11], 'IV': [5, 9, 12], 'V': [7, 11, 14],
    'vi': [9, 12, 16], 'bVII': [10, 14, 17], 'i': [0, 3, 7], 'bVI': [8, 12, 15], 'bIII': [3, 7, 10],
    'iv': [5, 8, 12], 'v': [7, 10, 14],
}
def music(bars, bpm=120, key='C', prog=('I', 'vi', 'IV', 'V'), layers=None, seed=1, scale='major'):
    pass
    beat = 60.0 / bpm
    bar_len = 4 * beat
    total = int(bars * bar_len * SR) + SR
    out = np.zeros(total)
    root = midi(key + '3')
    rng = np.random.RandomState(seed)
    pent = [0, 2, 4, 7, 9] if scale == 'major' else [0, 3, 5, 7, 10]
    phrase = []
    deg = 2
    for i in range(16):
        if rng.rand() < 0.3:
            phrase.append(None)
            continue
        deg = int(np.clip(deg + rng.choice([-2, -1, 1, 1, 2]), 0, 9))
        phrase.append(deg)
    def place(sig, t0):
        o = int(t0 * SR)
        if o >= total:
            return
        e = min(total, o + len(sig))
        out[o:e] += sig[:e - o]
    for b in range(bars):
        L = layers(b) if layers else {'bass', 'arp', 'kick', 'snare', 'hat', 'lead'}
        ch = CHORDS[prog[b % len(prog)]]
        t_bar = b * bar_len
        if 'pad' in L:
            for k, off in enumerate(ch):
                place(note_square(root + 12 + off, bar_len, 0.045, duty=0.5, a=0.3, d=0.2, s=0.8, r=0.3), t_bar)
        if 'bass' in L:
            pattern = [0, 0, 12, 0, 0, 12, 7, 12]
            for i, o in enumerate(pattern):
                place(note_tri(root - 12 + ch[0] + o, beat / 2 * 0.9, 0.32), t_bar + i * beat / 2)
        if 'arp' in L:
            arp = ch + [ch[0] + 12]
            for i in range(16):
                m = root + 12 + arp[i % 4]
                place(note_square(m, beat / 4 * 0.8, 0.07, duty=0.125, d=0.04, s=0.3, r=0.02), t_bar + i * beat / 4)
        if 'lead' in L:
            half = (b % 2) * 8
            for i in range(8):
                dg = phrase[half + i]
                if dg is None:
                    continue
                m = root + 24 + pent[dg % 5] + 12 * (dg // 5)
                place(note_square(m, beat / 2 * 0.85, 0.11, duty=0.25, vib=0.004), t_bar + i * beat / 2)
        for i in range(4):
            tb = t_bar + i * beat
            if 'kick' in L and i in (0, 2):
                place(kick(0.7), tb)
            if 'snare' in L and i in (1, 3):
                place(snare(0.3), tb)
            if 'hat' in L:
                place(hat(0.08), tb + beat / 2)
                if 'snare' in L:
                    place(hat(0.05), tb)
    return out
class Mix:
    def __init__(self, duration):
        self.n = int(duration * SR)
        self.buf = np.zeros(self.n)
    def add(self, sig, t0=0.0, gain=1.0):
        o = int(round(t0 * SR))
        if o >= self.n or sig is None:
            return
        e = min(self.n, o + len(sig))
        self.buf[o:e] += sig[:e - o] * gain
    def write(self, path, target_lufs=-16.0):
        x = self.buf.copy()
        f = int(0.003 * SR)
        x[:f] *= np.linspace(0, 1, f)
        x[-f:] *= np.linspace(1, 0, f)
        pk = np.max(np.abs(x)) or 1.0
        x = x / pk * 0.85
        x = np.tanh(x * 1.2) / np.tanh(1.2)
        st = np.stack([x, x], axis=1)
        raw = path + '.raw.wav'
        _write_wav(raw, st)
        subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', raw,
                        '-af', 'loudnorm=I=%.1f:TP=-1.5:LRA=11' % target_lufs, '-ar', str(SR), path], check=True)
        import os
        os.remove(raw)
        return path
def _write_wav(path, st):
    data = (np.clip(st, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
