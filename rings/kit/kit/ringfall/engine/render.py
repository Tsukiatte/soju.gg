# ringfall engine (soju.gg/rings render pack)
pass
import colorsys
import json
import math
import os
import subprocess
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sim
import song as songmod
try:
    import fastcore
except Exception:
    fastcore = None
if os.environ.get('RINGFALL_REFERENCE') == '1':
    fastcore = None
W, H, FPS = 1080, 1920, 60
def _font():
    pass
    for p in (os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fonts', 'Montserrat-Bold.ttf'),
              r'C:\Windows\Fonts\Montserrat-Bold.ttf', os.path.expanduser('~/Library/Fonts/Montserrat-Bold.ttf'),
              '/Library/Fonts/Montserrat-Bold.ttf', '/usr/share/fonts/truetype/montserrat/Montserrat-Bold.ttf'):
        if os.path.isfile(p):
            return p
    raise SystemExit('Montserrat-Bold.ttf not found: put it in engine/fonts/')
FONT = _font()
HERE = os.path.dirname(os.path.abspath(__file__))
LINE_W = 2.8
TAIL = 2.4
V_COLOUR = 520.0
V_PULSE = 1500.0
QUIET = ['#B9A7FF', '#8FB4FF', '#C9A0FF', '#F0A6D8', '#FFB8A8', '#F0A6D8', '#C9A0FF']
LOUD = ['#FF3DBB', '#B455FF', '#6A6CFF', '#35C8FF', '#5A8CFF', '#9A5CFF']
EMBER = np.array([1.0, 0.78, 0.44], np.float32)
HALATION = np.array([0.34, 0.13, 0.08], np.float32)
def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255
def sprite(radius, sharp):
    n = int(radius * 2 + 1)
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) - radius
    d = np.sqrt(x * x + y * y) / radius
    return np.clip(np.exp(-(d * sharp) ** 2) - 0.0005, 0, None).astype(np.float32)
BALL_CORE = sprite(11, 2.1)
BALL_GLOW = sprite(34, 2.1)
FLASH_S = sprite(46, 2.0)
FLASH_M = sprite(90, 2.0)
FLASH_L = sprite(170, 2.0)
def add_sprite(img, spr, x, y, rgb, a):
    r = spr.shape[0] // 2
    xi, yi = int(round(x)), int(round(y))
    x0, y0, x1, y1 = xi - r, yi - r, xi + r + 1, yi + r + 1
    sx0, sy0 = max(0, -x0), max(0, -y0)
    x0c, y0c, x1c, y1c = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
    if x1c <= x0c or y1c <= y0c:
        return
    s = spr[sy0:sy0 + (y1c - y0c), sx0:sx0 + (x1c - x0c)] * a
    img[y0c:y1c, x0c:x1c] += s[..., None] * rgb
class Counter:
    pass
    def __init__(self, size=124):
        self.font = ImageFont.truetype(FONT, size)
        self.cell = max(self.font.getbbox(str(d))[2] for d in range(10)) - 4
        asc = self.font.getbbox('0')
        self.h = asc[3] + 8
        self.mid = (asc[1] + asc[3]) / 2
        self.glyph = {}
        for d in '0123456789':
            im = Image.new('L', (self.cell, self.h), 0)
            dr = ImageDraw.Draw(im)
            w = dr.textlength(d, font=self.font)
            dr.text(((self.cell - w) / 2, 0), d, font=self.font, fill=255)
            self.glyph[d] = np.asarray(im, np.float32) / 255
    def draw(self, img, n, cx, cy, scale=1.0, alpha=1.0):
        strip = np.concatenate([self.glyph[c] for c in str(int(n))], axis=1)
        mid = self.mid
        if abs(scale - 1) > 1e-3:
            im = Image.fromarray((strip * 255).astype(np.uint8))
            im = im.resize((max(1, int(strip.shape[1] * scale)), max(1, int(strip.shape[0] * scale))), Image.LANCZOS)
            strip = np.asarray(im, np.float32) / 255
            mid *= scale
        hh, ww = strip.shape
        x0, y0 = int(round(cx - ww / 2)), int(round(cy - mid))
        xa, ya, xb, yb = max(0, x0), max(0, y0), min(W, x0 + ww), min(H, y0 + hh)
        if xb <= xa or yb <= ya:
            return
        a = strip[ya - y0:yb - y0, xa - x0:xb - x0, None] * alpha
        img[ya:yb, xa:xb] = img[ya:yb, xa:xb] * (1 - a) + a
LATCHES = ('grid', 'bass_level', 'kick', 'snare', 'hat', 'drums', 'bass', 'vocals', 'other')
def latch_events(song, kind):
    pass
    ev = (song.get('events') or {}).get(kind)
    if ev:
        return [(float(e[0]), float(e[1]) if len(e) > 1 else 1.0) for e in ev]
    dr = song.get('drums') or []
    want = {'kick': (0,), 'snare': (1,), 'hat': (2,), 'drums': (0, 1, 2)}.get(kind)
    if want:
        return [(float(h[0]), float(h[1])) for h in dr if int(h[2]) in want]
    return []
def pulse_env(times, acc, m, shift=0.0):
    pass
    t = np.arange(m) / float(FPS)
    out = np.zeros(m, np.float32)
    if len(times):
        pt = np.asarray(times, float) + shift
        order = np.argsort(pt)
        pt, ac = pt[order], np.asarray(acc, float)[order]
        j = np.searchsorted(pt, t, side='right') - 1
        ok = j >= 0
        out[ok] = (np.exp(-(t[ok] - pt[j[ok]]) / 0.12) * ac[j[ok]]).astype(np.float32)
    return out
def flash_curve(spec, kick, grid, song, m):
    pass
    latch = spec.get('latch')
    every = spec.get('every')
    if latch is None:
        latch = 'bass_level' if every is None or every == 'bass' else 'grid'
    strength = float(spec.get('strength', 1.0))
    shift = float(spec.get('offset_ms', 0.0)) / 1000.0
    if latch == 'bass_level':
        out = kick.astype(np.float32)
        k = int(round(shift * FPS))
        if k > 0:
            out = np.concatenate([np.zeros(k, np.float32), out[:-k]])
        elif k < 0:
            out = np.concatenate([out[-k:], np.zeros(-k, np.float32)])
    elif latch == 'grid':
        if not every:
            return np.zeros(m, np.float32)
        beats, bar = grid.beats, grid.bar
        b0 = int(np.flatnonzero(bar == 0)[0]) if np.any(bar == 0) else 0
        pulses = []
        if float(every) < 1:
            for i in range(len(beats) - 1):
                pulses += [(beats[i], 1.0 if bar[i] == 0 else 0.7), ((beats[i] + beats[i + 1]) / 2, 0.7)]
        else:
            kk = int(round(float(every)))
            pulses = [(beats[i], 1.0 if bar[i] == 0 else 0.7) for i in range(len(beats)) if (i - b0) % kk == 0]
        out = pulse_env([p_[0] for p_ in pulses], [p_[1] for p_ in pulses], m, shift)
    else:
        ev = latch_events(song, latch)
        out = pulse_env([e[0] for e in ev], [0.5 + 0.5 * min(1.0, e[1]) for e in ev], m, shift)
    return np.clip(out * strength, 0, 2).astype(np.float32)
def flash_track(fl, sections, plan, kick, grid, m, song=None):
    pass
    song = song or {}
    cache = {}
    def curve(spec):
        key = json.dumps(spec, sort_keys=True)
        if key not in cache:
            cache[key] = flash_curve(spec, kick, grid, song, m)
        return cache[key]
    base = {k: fl[k] for k in ('latch', 'every', 'strength', 'offset_ms') if k in fl}
    out = curve(base).copy()
    starts = [float(grid.beats[min(int(b), len(grid.beats) - 1)]) for b, _, _ in plan]
    for j, st in enumerate(starts):
        o = sections[j] if j < len(sections) and sections[j] else {}
        if 'flash_every' not in o and 'flash_strength' not in o:
            continue
        spec = dict(base, every=o.get('flash_every', base.get('every')), strength=o.get('flash_strength', base.get('strength', 1.0)))
        if spec['every'] == 'bass':
            spec['every'] = None
        spec.pop('latch', None)
        a = int(round(st * FPS))
        b = int(round(starts[j + 1] * FPS)) if j + 1 < len(starts) else m
        out[a:b] = curve(spec)[a:b]
    for z in fl.get('zones') or []:
        spec = {k: z[k] for k in ('latch', 'every', 'strength', 'offset_ms') if k in z}
        if spec.get('every') == 'bass':
            spec['every'] = None
        a, b = max(0, int(round(float(z['start']) * FPS))), min(m, int(round(float(z['end']) * FPS)))
        if b > a:
            out[a:b] = curve(spec)[a:b]
    delay = int(round(float(fl.get('delay_ms', 0.0)) / 1000.0 * FPS))
    if delay > 0:
        out = np.concatenate([np.zeros(delay, np.float32), out[:-delay]])
    elif delay < 0:
        out = np.concatenate([out[-delay:], np.zeros(-delay, np.float32)])
    return out.astype(np.float32)
def flash_envelope(fl, kick, grid, m):
    pass
    return flash_curve(fl, kick, grid, {}, m)
def sstep(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)
class Preroll:
    pass
    def __init__(self, shot):
        self.P0, self.Q0, self.pos0 = np.array(shot[0:2]), np.array(shot[2:4]), np.array(shot[4:6])
        self.v0, self.v = float(shot[6]), float(shot[7])
        self.rw = float(np.hypot(*self.P0))
        self.a0 = math.atan2(self.P0[1], self.P0[0])
        a1 = math.atan2(self.Q0[1], self.Q0[0])
        self.step = (a1 - self.a0 + math.pi) % sim.TAU - math.pi
        chord = self.Q0 - self.P0
        self.L = float(np.hypot(*chord))
        self.dir = chord / self.L
        self.tau0 = -float(np.hypot(*(self.pos0 - self.P0))) / self.v0
        self.leg = self.L / self.v
    def wall(self, m):
        a = self.a0 + m * self.step
        return np.array([self.rw * math.cos(a), self.rw * math.sin(a)])
    def at(self, tau):
        if tau >= self.tau0:
            return self.pos0 + self.dir * self.v0 * tau
        back = (self.tau0 - tau) / self.leg
        j = int(back)
        fr = back - j
        return self.wall(-j) * (1 - fr) + self.wall(-j - 1) * fr
    def bounces(self, since):
        pass
        out, t = [], self.tau0
        while t > since:
            out.append(t)
            t -= self.leg
        return out
class Reel:
    def __init__(self, ep):
        self.ep = ep
        self.p = p = sim.Params(**ep.get('sim', {}))
        root = os.path.join(HERE, '..')
        self.song = songmod.load(ep, root)
        self.s = s = sim.simulate(p, self.song)
        self.grid = grid = s['grid']
        self.N = s['N']
        assert s['finish_f'] is not None, 'the count never reached 0'
        self.finish = s['finish_f'] / FPS
        look = ep.get('look', {})
        self.loop = look.get('loop')
        if self.loop:
            self.n_frames = n = int(round((self.finish + float(self.loop.get('beats', 8)) * grid.beat_len) * FPS))
            self.duration = n / float(FPS)
            self.f_rw = int(round((self.finish + float(self.loop.get('hold', 3)) * grid.beat_len) * FPS))
            self.loop_spin = float(self.loop.get('spin_turns', 1.25)) * sim.TAU
            self.pre = Preroll(s['shot'])
        else:
            self.duration = round(self.finish + float(look.get('tail_s', TAIL)), 2)
            self.n_frames = n = int(round(self.duration * FPS))
        self.counter = Counter()
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        self.X, self.Y = xx + 0.5, yy + 0.5
        self.vign = (1 - 0.26 * np.clip(np.hypot(xx - W / 2, yy - H / 2) / math.hypot(W / 2, H / 2), 0, 1) ** 2.4).astype(np.float32)
        self.parts = s['parts']
        self.part_birth = np.ascontiguousarray(self.parts[:, 0]) if len(self.parts) else np.zeros(0)
        self.part_life_max = float(self.parts[:, 5].max()) + 1 if len(self.parts) else 0.0
        self.buf = np.zeros((H, W, 3), np.float32)
        self.tmp8 = np.zeros((H, W, 3), np.uint8)
        self.small = np.zeros((H // 8, W // 8, 3), np.float32)
        self.impacts = s['impacts']
        pad = np.zeros(8, np.float32)
        self.hL = np.concatenate([s['hL'].astype(np.float32), pad])
        self.hR = np.concatenate([s['hR'].astype(np.float32), pad])
        self.gc = np.concatenate([s['centre'].astype(np.float32), pad])
        assert float(self.hL[:self.N].min()) > 0 and float(self.hR[:self.N].min()) > 0 and float(max(self.hL.max(), self.hR.max())) < math.pi
        self.gc64 = self.gc.astype(np.float64)
        self.cosL, self.sinL = np.cos(self.hL.astype(np.float64)), np.sin(self.hL.astype(np.float64))
        self.cosR, self.sinR = np.cos(self.hR.astype(np.float64)), np.sin(self.hR.astype(np.float64))
        rng = np.random.RandomState(9)
        self.ring_var = np.concatenate([(1 + rng.normal(0, 0.06, self.N)).astype(np.float32), np.ones(8, np.float32)])
        self.env = {k_: v.astype(np.float32) for k_, v in songmod.envelope(ep, root, n + 8, FPS, grid).items()}
        self.env['kick'] = flash_track(look.get('flash') or {}, (ep.get('sim') or {}).get('sections') or [], s['plan'],
                                       self.env['kick'], grid, n + 8, self.song)
        self.beats_after = [float(b) for b in grid.beats if b > self.finish + 0.2]
        quiet = [hexrgb(c) for c in look.get('quiet', QUIET)]
        loud = [hexrgb(c) for c in look.get('loud', LOUD)]
        src = np.zeros((n + 8, 3), np.float32)
        for f in range(n + 8):
            t = f / FPS
            nb, since = grid.bars_before(t)
            x = min(1.0, since / (2 * grid.beat_len))
            pos = max(0, nb - 2) + (x * x * (3 - 2 * x) if nb > 1 else 0.0)
            i0, fr = int(pos), pos - int(pos)
            cq = quiet[i0 % len(quiet)] * (1 - fr) + quiet[(i0 + 1) % len(quiet)] * fr
            cl = loud[i0 % len(loud)] * (1 - fr) + loud[(i0 + 1) % len(loud)] * fr
            wl = float(np.clip((self.env['loud'][f] - 0.55) / 0.25, 0, 1))
            src[f] = cq * (1 - wl) + cl * wl
        self.col_src = src
        follow, om = look.get('follow', 0.5), look.get('cam_speed', 2.5)
        m = len(s['x'])
        cam = np.zeros((m, 2))
        pos = np.zeros(2)
        vel = np.zeros(2)
        dt = 1.0 / FPS
        kick_at = {int(r[0]): (r[1], r[2]) for r in self.impacts if int(r[3]) == 1}
        nudge = np.zeros(2)
        nudge_left = 0
        for i in range(m):
            tgt = follow * np.array([s['x'][i], s['y'][i]])
            if i > s['finish_f']:
                tgt = tgt * 0.0
            if i in kick_at:
                hx, hy = kick_at[i]
                nudge = -np.array([hx, hy]) / (math.hypot(hx, hy) + 1e-9) * 18.0
                nudge_left = 6
            acc = om * om * (tgt - pos) - 2 * om * vel
            vel = vel + acc * dt
            if nudge_left > 0:
                vel = vel + nudge
                nudge_left -= 1
            pos = pos + vel * dt
            cam[i] = pos
        self.cam = cam
    def frame(self, f):
        pass
        if fastcore is None:
            return self.frame_reference(f)
        p, s = self.p, self.s
        i = min(f, len(s['k']) - 1)
        t = f / FPS
        k = int(s['k'][i])
        N = self.N
        phi, glow = float(s['phi'][i]), float(s['glow'][i])
        left = N - k
        e_end = min(1.0, max(0.0, 1 - left / 500.0))
        done = t >= self.finish
        te = t - self.finish
        rw = self.loop is not None and f >= self.f_rw
        ur = back = 0.0
        cam_k = 1.0
        if rw:
            ur = (f - self.f_rw) / float(self.n_frames - self.f_rw)
            back = sstep(ur / 0.6)
            e_end = 1.0 - back
            k, glow = 0, 0.0
            left = int(round(N * sstep(ur / 0.92)))
            phi = float(s['phi'][0]) + p.w * (f - self.n_frames) / FPS - self.loop_spin * (1.0 - ur) ** 3
            cam_k = 1.0 - sstep(ur)
        cx, cy = p.cx - float(self.cam[i, 0]) * cam_k, p.cy - float(self.cam[i, 1]) * cam_k
        c_now = self.col_src[min(f, len(self.col_src) - 1)]
        if rw:
            c_now = (c_now * (1 - back) + self.col_src[0] * back).astype(np.float32)
        loud_now = float(self.env['loud'][min(f, len(self.env['loud']) - 1)])
        s2 = 0.0
        front, edge_amp = -1.0, 0.0
        if rw:
            s2 = sstep((ur - 0.7) / 0.3)
            loud_now = loud_now * (1 - back) + float(self.env['loud'][0]) * back
            x_f = min(1.0, ur / 0.72)
            front = p.R0 + 1500.0 * (1 - (1 - x_f) ** 3)
            if ur < 0.72:
                edge_amp = 0.55 * (1 - ur / 0.72)
        white = min(0.85, 0.04 + 0.12 * glow + 0.45 * e_end)
        bg = (c_now * 0.030 + np.array([0.004, 0.005, 0.012], np.float32)).astype(np.float32)
        recent = int(k - s['k'][max(0, i - 7)])
        imp = self.impacts
        hits = []
        if len(imp):
            age = f - imp[:, 0]
            hits = [(row, a / FPS) for row, a in zip(imp[(age >= 0) & (age < 26)], age[(age >= 0) & (age < 26)]) if int(row[3]) != 3]
        rip = np.array([[cx + row[1], cy + row[2], ag, 0.55 * math.exp(-ag / 0.16)] for row, ag in hits if int(row[3]) == 1], np.float64).reshape(-1, 4)
        kick_now = float(self.env['kick'][min(f, len(self.env['kick']) - 1)])
        waves, flash, keep, rim_a, rim_b, rim_c = [], 0.0, 1.0, 0.0, 0.0, 0.0
        if done:
            keep = 1.0 - sstep(ur / 0.5) if rw else 1.0
            flash = 0.34 * math.exp(-te / 0.10)
            waves.append((p.R0 + 2300.0 * (1 - math.exp(-1.7 * te)), 26 + 50 * te, math.exp(-te / 0.5)))
            for n_b, tb in enumerate(self.beats_after):
                ab = t - tb
                if 0 <= ab < 1.6:
                    waves.append((p.R0 + 1250.0 * ab, 18 + 46 * ab, 0.42 * 0.8 ** n_b * math.exp(-ab / 0.55)))
            rise = min(1.0, te / 0.25)
            rim_a, rim_b, rim_c = (0.75 + 0.25 * kick_now) * rise, (0.30 + 0.22 * kick_now) * rise, 0.13 * rise
        wave = np.array(waves, np.float64).reshape(-1, 3)
        img = self.buf
        pg = np.mod(phi + self.gc64 + math.pi, sim.TAU) - math.pi
        fastcore.compose(img, cx, cy, f, p.R0, p.pitch, LINE_W, k, N, pg, np.cos(pg), np.sin(pg), self.hL, self.hR,
                         self.cosL, self.cosR, self.sinL, self.sinR, self.ring_var,
                         self.col_src, rw, self.env['kick'], self.env['full'], FPS / V_COLOUR, FPS / V_PULSE,
                         0.80 + 0.16 * max(glow, e_end), 0.10 + 0.20 * loud_now, s2, float(self.env['kick'][0]), float(self.env['full'][0]),
                         white, bg, c_now, self.col_src[0], front, edge_amp, recent, glow, glow > 0.01 and k < N,
                         rip, done, flash, wave, keep, rim_a, rim_b, rim_c, fastcore.GAUSS)
        for row, ag in hits:
            kind = int(row[3])
            hx, hy = cx + row[1], cy + row[2]
            if kind == 0:
                add_sprite(img, FLASH_S, hx, hy, 0.5 * c_now + 0.5, 0.55 * math.exp(-ag / 0.05))
            elif kind == 2:
                add_sprite(img, FLASH_M, hx, hy, 0.4 * c_now + 0.6, 0.7 * math.exp(-ag / 0.07))
            else:
                add_sprite(img, FLASH_L, hx, hy, 0.3 * c_now + 0.7, 1.0 * math.exp(-ag / 0.07))
        pr = self.parts
        if len(pr):
            lo, hi = np.searchsorted(self.part_birth, [f - self.part_life_max, f], side='right')
            q0 = pr[lo:hi]
            age = f - q0[:, 0]
            m = (age >= 0) & (age < q0[:, 5])
            if m.any():
                q = q0[m]
                ag = age[m] / FPS
                drag = 1.9
                mv = (1 - np.exp(-ag * drag)) / drag
                vnow = np.exp(-ag * drag)
                al = q[:, 6] * (1 - age[m] / q[:, 5]) ** 1.3
                kind = q[:, 7].astype(int)
                rgb = np.where((kind == 0)[:, None], 0.75 + 0.25 * c_now[None, :],
                               np.where((kind == 1)[:, None], 0.45 + 0.55 * c_now[None, :], EMBER[None, :])).astype(np.float32)
                for step, wgt in ((0.0, 1.0), (0.012, 0.6), (0.024, 0.36), (0.036, 0.2)):
                    px = cx + q[:, 1] + q[:, 3] * mv - q[:, 3] * vnow * step
                    py = cy + q[:, 2] + q[:, 4] * mv - q[:, 4] * vnow * step
                    for ox, oy, w2 in ((0, 0, 1.0), (1, 0, 0.5), (0, 1, 0.5), (1, 1, 0.3)):
                        xi = np.rint(px).astype(np.int32) + ox
                        yi = np.rint(py).astype(np.int32) + oy
                        ok = (xi >= 0) & (xi < W) & (yi >= 0) & (yi < H)
                        np.add.at(img, (yi[ok], xi[ok]), ((al[ok] * (wgt * w2 * 2.4))[:, None] * rgb[ok]).astype(np.float32))
        hue = ((120 + 120 * (t - 1.0)) % 360) / 360.0
        brgb = np.array(colorsys.hsv_to_rgb(hue, 0.85, 1.0), np.float32)
        pts = []
        ball_a = 1.0
        if rw:
            ball_a = sstep(ur / 0.22)
            tau = (f + 1 - self.n_frames) / float(FPS)
            n_tr = 6 * (1 + int(round(3 * (1 - sstep((ur - 0.85) / 0.15)))))
            pts = [tuple(self.pre.at(tau - m_ / (6.0 * FPS))) for m_ in range(n_tr - 1, -1, -1)]
        else:
            for j in range(max(0, i - (9 if done else 3)), i + 1):
                pts += list(s['sub'][j])
        n_p = len(pts)
        for n_, (x, y) in enumerate(pts):
            fr = (n_ + 1) / n_p
            add_sprite(img, BALL_GLOW, cx + x, cy + y, brgb, 0.045 * fr * ball_a)
            add_sprite(img, BALL_CORE, cx + x, cy + y, brgb, 0.10 * fr ** 2 * ball_a)
        x, y = pts[-1]
        add_sprite(img, BALL_GLOW, cx + x, cy + y, brgb, 0.5 * ball_a)
        add_sprite(img, BALL_CORE, cx + x, cy + y, brgb * 0.6 + 0.4, 1.0 * ball_a)
        small = self.small
        fastcore.box_down(img, small)
        bloom = gaussian_filter(small, (2.2, 2.2, 0))
        hot = np.clip(small.max(axis=2) - 0.55, 0, None) / 0.45
        hal = gaussian_filter(hot, 6.0)
        bloom = (np.floor(np.clip(bloom, 0, 1) * 255) / 255).astype(np.float32)
        hal = (np.floor(np.clip(hal, 0, 1) * 255) / 255).astype(np.float32)
        fastcore.finish1(img, bloom, hal, 0.10 + 0.18 * glow + 0.26 * e_end, HALATION, fastcore.ROLL)
        pop = 1.0
        if done:
            pop = 1 + (0.22 * math.exp(-te / 0.16) + 0.04 * kick_now) * (1.0 - sstep(ur))
        self.counter.draw(img, left, cx, cy, pop, 1.0)
        g = np.random.RandomState(1000 + f).normal(0, 1, (H // 2, W // 2)).astype(np.float32)
        fade = 1.0
        if self.loop is None and t > self.duration - 0.6:
            fade = max(0.0, (self.duration - t) / 0.6)
        out = np.empty((H, W, 3), np.uint8)
        fastcore.finish2(img, self.vign, g, fade, self.tmp8, out, 1.0 / 1.0016, 1.0 / 0.9984)
        return out
    def frame_reference(self, f):
        p, s = self.p, self.s
        i = min(f, len(s['k']) - 1)
        t = f / FPS
        k = int(s['k'][i])
        N = self.N
        phi, glow = float(s['phi'][i]), float(s['glow'][i])
        left = N - k
        e_end = min(1.0, max(0.0, 1 - left / 500.0))
        done = t >= self.finish
        te = t - self.finish
        rw = self.loop is not None and f >= self.f_rw
        ur = back = 0.0
        cam_k = 1.0
        if rw:
            ur = (f - self.f_rw) / float(self.n_frames - self.f_rw)
            back = sstep(ur / 0.6)
            e_end = 1.0 - back
            k, glow = 0, 0.0
            left = int(round(N * sstep(ur / 0.92)))
            phi = float(s['phi'][0]) + p.w * (f - self.n_frames) / FPS - self.loop_spin * (1.0 - ur) ** 3
            cam_k = 1.0 - sstep(ur)
        cx, cy = p.cx - float(self.cam[i, 0]) * cam_k, p.cy - float(self.cam[i, 1]) * cam_k
        dx, dy = self.X - cx, self.Y - cy
        R = np.sqrt(dx * dx + dy * dy)
        TH = np.arctan2(dy, dx)
        c_now = self.col_src[min(f, len(self.col_src) - 1)]
        if rw:
            c_now = (c_now * (1 - back) + self.col_src[0] * back).astype(np.float32)
        out_px = np.clip(R - p.R0, 0, None)
        ic = np.clip(f - (out_px * (FPS / V_COLOUR)).astype(np.int32), 0, len(self.col_src) - 1)
        col = self.col_src[ic] if not rw else self.col_src[0][None, None, :]
        ib = np.clip(f - (out_px * (FPS / V_PULSE)).astype(np.int32), 0, len(self.env['kick']) - 1)
        loud_now = float(self.env['loud'][min(f, len(self.env['loud']) - 1)])
        kf, ff = self.env['kick'][ib], self.env['full'][ib]
        if rw:
            s2 = np.float32(sstep((ur - 0.7) / 0.3))
            kf = kf * (1 - s2) + self.env['kick'][0] * s2
            ff = ff * (1 - s2) + self.env['full'][0] * s2
            loud_now = loud_now * (1 - back) + float(self.env['loud'][0]) * back
        breath = np.float32(0.80 + 0.16 * max(glow, e_end)) + np.float32(0.10 + 0.20 * loud_now) * kf + np.float32(0.08) * ff
        breath *= np.float32(1.0) - out_px * np.float32(0.00011)
        u = (R - p.R0) / p.pitch + k
        iu = np.rint(u)
        line = np.clip(LINE_W / 2 + 0.5 - np.abs(u - iu) * p.pitch, 0, 1)
        idx = np.clip(iu, 0, N + 7).astype(np.int32)
        dth = np.mod(TH - phi - self.gc[idx] + math.pi, sim.TAU) - math.pi
        adth = np.abs(dth)
        half = np.where(dth > 0, self.hR[idx], self.hL[idx])
        solid = np.clip((adth - half) * R / 1.5, 0, 1)
        ring = line * solid * self.ring_var[idx]
        lum = ring * ((iu >= k) & (iu < N)) * breath
        front = None
        if rw:
            x_f = min(1.0, ur / 0.72)
            front = np.float32(p.R0 + 1500.0 * (1 - (1 - x_f) ** 3))
            lum *= np.clip((front - R) / np.float32(46.0), 0, 1)
        white = np.float32(min(0.85, 0.04 + 0.12 * glow + 0.45 * e_end))
        bg = (c_now * 0.030 + np.array([0.004, 0.005, 0.012], np.float32)).astype(np.float32)
        img = lum[..., None] * (col * (np.float32(1) - white) + (white - bg))
        img += bg
        if front is not None and ur < 0.72:
            edge = np.exp(-((R - front) / np.float32(30.0)) ** 2) * np.float32(0.55 * (1 - ur / 0.72)) * (R > p.R0)
            img += edge[..., None] * (0.5 * self.col_src[0] + 0.5).astype(np.float32)
        inside = np.clip(p.R0 - LINE_W / 2 - R, 0, 1)[..., None]
        dcol = (c_now * 0.085 + 0.012).astype(np.float32)[None, None, :] * (np.float32(0.70) + np.float32(0.30) * np.clip(R * np.float32(1 / p.R0), 0, 1) ** 2)[..., None]
        img = img * (np.float32(1) - inside) + dcol * inside
        recent = int(k - s['k'][max(0, i - 7)])
        if recent > 0:
            dead = ring * ((iu < k) & (iu >= k - recent))
            fade = np.clip(np.float32(1) - (np.float32(k) - iu) * np.float32(1 / (recent + 1.0)), 0, 1) ** np.float32(1.6)
            img += (dead * fade * np.float32(1.25))[..., None] * (0.35 * c_now + 0.65).astype(np.float32)
        if glow > 0.01 and k < N:
            d0 = np.mod(TH - phi - self.gc[k] + math.pi, sim.TAU) - math.pi
            ad0 = np.abs(d0)
            h0 = np.where(d0 > 0, self.hR[k], self.hL[k])
            a0 = np.clip((ad0 - h0) * p.R0 / 2.0, 0, 1)
            dr = R - p.R0
            a_soft = np.clip((ad0 - h0) / 0.35 + 0.5, 0, 1)
            outer = np.where(dr >= 0, np.float32(1.0), np.exp(-(np.minimum(dr, 0) / 9.0) ** 2)).astype(np.float32)
            near = np.abs(dr) < 220
            drn = dr[near]
            gn = (np.exp(-(drn / 4.5) ** 2) * a0[near] + (0.42 * np.exp(-(drn / 22.0) ** 2) + 0.12 * np.exp(-(drn / 70.0) ** 2)) * a_soft[near] * outer[near]) * np.float32(glow)
            img[near] += gn[:, None].astype(np.float32) * (0.30 * c_now + 0.70).astype(np.float32)
        imp = self.impacts
        if len(imp):
            age = f - imp[:, 0]
            for row, a in zip(imp[(age >= 0) & (age < 26)], age[(age >= 0) & (age < 26)]):
                ag = a / FPS
                kind = int(row[3])
                if kind == 3:
                    continue
                hx, hy = cx + row[1], cy + row[2]
                if kind == 0:
                    add_sprite(img, FLASH_S, hx, hy, 0.5 * c_now + 0.5, 0.55 * math.exp(-ag / 0.05))
                elif kind == 2:
                    add_sprite(img, FLASH_M, hx, hy, 0.4 * c_now + 0.6, 0.7 * math.exp(-ag / 0.07))
                else:
                    add_sprite(img, FLASH_L, hx, hy, 0.3 * c_now + 0.7, 1.0 * math.exp(-ag / 0.07))
                    dd = np.sqrt((self.X - hx) ** 2 + (self.Y - hy) ** 2)
                    rip = np.exp(-((dd - 1100.0 * ag) / 16.0) ** 2) * 0.55 * math.exp(-ag / 0.16)
                    img += (rip * (0.25 + ring))[..., None] * (0.3 * c_now + 0.7)
        if done:
            kick_now = float(self.env['kick'][min(f, len(self.env['kick']) - 1)])
            keep = np.float32(1.0 - sstep(ur / 0.5)) if rw else np.float32(1.0)
            img += np.float32(0.34 * math.exp(-te / 0.10))
            rr = p.R0 + 2300.0 * (1 - math.exp(-1.7 * te))
            wave = np.exp(-((R - np.float32(rr)) / np.float32(26 + 50 * te)) ** 2) * np.float32(1.0 * math.exp(-te / 0.5))
            for n_b, tb in enumerate(self.beats_after):
                ab = t - tb
                if 0 <= ab < 1.6:
                    wave += np.exp(-((R - np.float32(p.R0 + 1250.0 * ab)) / np.float32(18 + 46 * ab)) ** 2) * np.float32(0.42 * 0.8 ** n_b * math.exp(-ab / 0.55))
            img += (wave * keep)[..., None] * (0.55 * c_now + 0.45).astype(np.float32)
            dr = R - np.float32(p.R0)
            rise = min(1.0, te / 0.25)
            rim = np.exp(-(dr / 4.0) ** 2) * np.float32((0.75 + 0.25 * kick_now) * rise)
            rim += np.where(dr > 0, np.exp(-(dr / 60.0) ** 2), np.exp(-(dr / 10.0) ** 2)) * np.float32((0.30 + 0.22 * kick_now) * rise)
            rim += np.where(dr > 0, np.exp(-(dr / 260.0) ** 2), 0).astype(np.float32) * np.float32(0.13 * rise)
            img += (rim * keep)[..., None] * (0.45 * c_now + 0.55).astype(np.float32)
        pr = self.parts
        if len(pr):
            age = f - pr[:, 0]
            m = (age >= 0) & (age < pr[:, 5])
            if m.any():
                q = pr[m]
                ag = age[m] / FPS
                drag = 1.9
                mv = (1 - np.exp(-ag * drag)) / drag
                vnow = np.exp(-ag * drag)
                al = q[:, 6] * (1 - age[m] / q[:, 5]) ** 1.3
                kind = q[:, 7].astype(int)
                rgb = np.where((kind == 0)[:, None], 0.75 + 0.25 * c_now[None, :],
                               np.where((kind == 1)[:, None], 0.45 + 0.55 * c_now[None, :], EMBER[None, :])).astype(np.float32)
                for step, wgt in ((0.0, 1.0), (0.012, 0.6), (0.024, 0.36), (0.036, 0.2)):
                    px = cx + q[:, 1] + q[:, 3] * mv - q[:, 3] * vnow * step
                    py = cy + q[:, 2] + q[:, 4] * mv - q[:, 4] * vnow * step
                    for ox, oy, w2 in ((0, 0, 1.0), (1, 0, 0.5), (0, 1, 0.5), (1, 1, 0.3)):
                        xi = np.rint(px).astype(np.int32) + ox
                        yi = np.rint(py).astype(np.int32) + oy
                        ok = (xi >= 0) & (xi < W) & (yi >= 0) & (yi < H)
                        np.add.at(img, (yi[ok], xi[ok]), ((al[ok] * (wgt * w2 * 2.4))[:, None] * rgb[ok]).astype(np.float32))
        hue = ((120 + 120 * (t - 1.0)) % 360) / 360.0
        brgb = np.array(colorsys.hsv_to_rgb(hue, 0.85, 1.0), np.float32)
        pts = []
        ball_a = 1.0
        if rw:
            ball_a = sstep(ur / 0.22)
            tau = (f + 1 - self.n_frames) / float(FPS)
            n_tr = 6 * (1 + int(round(3 * (1 - sstep((ur - 0.85) / 0.15)))))
            pts = [tuple(self.pre.at(tau - m / (6.0 * FPS))) for m in range(n_tr - 1, -1, -1)]
        else:
            for j in range(max(0, i - (9 if done else 3)), i + 1):
                pts += list(s['sub'][j])
        n_p = len(pts)
        for n_, (x, y) in enumerate(pts):
            fr = (n_ + 1) / n_p
            add_sprite(img, BALL_GLOW, cx + x, cy + y, brgb, 0.045 * fr * ball_a)
            add_sprite(img, BALL_CORE, cx + x, cy + y, brgb, 0.10 * fr ** 2 * ball_a)
        x, y = pts[-1]
        add_sprite(img, BALL_GLOW, cx + x, cy + y, brgb, 0.5 * ball_a)
        add_sprite(img, BALL_CORE, cx + x, cy + y, brgb * 0.6 + 0.4, 1.0 * ball_a)
        small = np.asarray(Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).resize((W // 8, H // 8), Image.BOX), np.float32) / 255
        bloom = gaussian_filter(small, (2.2, 2.2, 0))
        hot = np.clip(small.max(axis=2) - 0.55, 0, None) / 0.45
        hal = gaussian_filter(hot, 6.0)
        up = np.asarray(Image.fromarray((np.clip(bloom, 0, 1) * 255).astype(np.uint8)).resize((W, H), Image.BILINEAR), np.float32) / 255
        uph = np.asarray(Image.fromarray((np.clip(hal, 0, 1) * 255).astype(np.uint8)).resize((W, H), Image.BILINEAR), np.float32) / 255
        img += up * np.float32(0.10 + 0.18 * glow + 0.26 * e_end)
        img += uph[..., None] * np.array([0.34, 0.13, 0.08], np.float32)
        hi_m = img > 0.7
        img[hi_m] = np.float32(0.7) + np.float32(0.3) * (np.float32(1) - np.exp(-(img[hi_m] - np.float32(0.7)) / np.float32(0.3)))
        pop = 1.0
        if done:
            pop = 1 + (0.22 * math.exp(-te / 0.16) + 0.04 * float(self.env['kick'][min(f, len(self.env['kick']) - 1)])) * (1.0 - sstep(ur))
        self.counter.draw(img, left, cx, cy, pop, 1.0)
        img *= self.vign[..., None]
        g = np.random.RandomState(1000 + f).normal(0, 1, (H // 2, W // 2)).astype(np.float32)
        g = np.repeat(np.repeat(g, 2, axis=0), 2, axis=1)
        img += (g * np.float32(0.022))[..., None] * (np.float32(0.35) + np.float32(0.65) * np.clip(img[..., 1:2] * np.float32(2), 0, 1))
        if self.loop is None and t > self.duration - 0.6:
            img *= np.float32(max(0.0, (self.duration - t) / 0.6))
        out = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
        for ch, sc in ((0, 1.0016), (2, 0.9984)):
            im = Image.fromarray(out[..., ch])
            a = 1.0 / sc
            im = im.transform((W, H), Image.AFFINE, (a, 0, (1 - a) * W / 2, 0, a, (1 - a) * H / 2), resample=Image.BILINEAR)
            out[..., ch] = np.asarray(im)
        return out
def load(path):
    with open(path, encoding='utf8') as fh:
        return json.load(fh)
def render_range(ep_path, a, b, out):
    reel = Reel(load(ep_path))
    cmd = ['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
           '-s', '%dx%d' % (W, H), '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', os.environ.get('RINGFALL_X264_PRESET', 'medium'),
           '-crf', '16', '-pix_fmt', 'yuv420p', '-x264-params', 'aq-mode=3', out]
    pr = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    prog = out + '.progress'
    for f in range(a, min(b, reel.n_frames)):
        pr.stdin.write(reel.frame(f).tobytes())
        if (f - a) % 20 == 19:
            try:
                with open(prog, 'w') as fh:
                    fh.write(str(f - a + 1))
            except OSError:
                pass
    pr.stdin.close()
    pr.wait()
    return out
if __name__ == '__main__':
    ep_path = sys.argv[1]
    ep = load(ep_path)
    if '--stills' in sys.argv:
        ts = [float(x) for x in sys.argv[sys.argv.index('--stills') + 1].split(',')]
        reel = Reel(ep)
        print('finish', reel.finish, 'duration', reel.duration, reel.song['source'], sim.summary(reel.p, reel.s))
        od = os.path.join(HERE, '..', 'out', 'stills')
        os.makedirs(od, exist_ok=True)
        import time
        t0 = time.time()
        for t in ts:
            f = min(reel.n_frames - 1, int(round((t if t >= 0 else reel.duration + t) * FPS)))
            Image.fromarray(reel.frame(f)).save(os.path.join(od, '%s_%06.2f.png' % (ep['id'], f / FPS)))
        print('stills written, %.2f s per frame' % ((time.time() - t0) / len(ts)))
    elif '--frames' in sys.argv:
        a, b = map(int, sys.argv[sys.argv.index('--frames') + 1].split(':'))
        render_range(ep_path, a, b, sys.argv[sys.argv.index('--out') + 1])
