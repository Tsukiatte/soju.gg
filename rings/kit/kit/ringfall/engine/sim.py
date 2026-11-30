# ringfall engine (soju.gg/rings render pack)
pass
import math
import os
import sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import song as songmod
TAU = 2 * math.pi
DEG = math.pi / 180
class Params:
    def __init__(self, **kw):
        self.cx, self.cy = 540.0, 992.0
        self.R0 = 276.0
        self.pitch = 6.0
        self.ball_r = 9.0
        self.speed = 1800.0
        self.w = 26 * DEG
        self.h_first = 3.2 * DEG
        self.tight = 18
        self.tight_slope = 0.06 * DEG
        self.h_chain = 12 * DEG
        self.slope = 0.22 * DEG
        self.h_cap = 34 * DEG
        self.h_final = 104 * DEG
        self.core = 3.2 * DEG
        self.exit_max = 0.85
        self.exit_min = 0.20
        self.bounce_div = 2
        self.beta_min = 0.26
        self.beta_max = 0.90
        self.look = 4
        self.catch_spread = 0.15
        self.catch_fast = 1.6
        self.sync = 'grid'
        self.drum_v = (0.78, 1.25)
        self.drum_kind_w = (1.0, 0.9, 0.5)
        self.orbit = 52.0
        self.first_window = (1.85, 2.9)
        self.hook_beats = 3
        self.early_until = 12.0
        self.early_gap = 6
        self.early_beats = 3
        self.max_wait = 6
        self.mid_beats = 3
        self.build_beats = 16
        self.build_len = 2
        self.finish = 57.7
        self.final_beats = 12
        self.hi_energy = 0.75
        self.rate_hi = 2
        self.plan = None
        self.sections = None
        self.fps = 60
        self.sub = 6
        self.seed = 1
        self.__dict__.update(kw)
TWIST_MAX = 2.0
EDGE_MIN = 0.003
GAP_MIN = 5.4
def twist_core(twist_deg):
    pass
    return abs(float(twist_deg)) * 2.3 + 0.9
def wrap(a):
    return (a + math.pi) % TAU - math.pi
def edge_noise(n, rng):
    pass
    out = np.zeros(n)
    i = 0
    block = 0.0
    block_left = 0
    while i < n:
        run = int(rng.choice([1, 1, 2, 2, 3, 4, 6]))
        v = rng.normal(0, 2.0) if rng.rand() < 0.72 else rng.uniform(-13, 4)
        if block_left <= 0:
            block_left = int(rng.randint(6, 23))
            block = rng.normal(0, 3.0)
        block_left -= run
        out[i:i + run] = (v + block) * DEG
        i += run
    return out
def timetable(p, grid):
    pass
    if p.plan:
        return [tuple(int(x) for x in row) for row in p.plan]
    beats, bar, energy, strength = grid.beats, grid.bar, grid.energy, grid.strength
    cand = [i for i, t in enumerate(beats) if p.first_window[0] <= t <= p.first_window[1]]
    b0 = max(cand, key=lambda i: (bar[i] == 0) * 2 + strength[i])
    b_end = [i for i, t in enumerate(beats) if t <= p.finish and bar[i] == 0][-1]
    b_final = b_end - p.final_beats
    def loud(b):
        return float(energy[b:b + 8].mean()) >= p.hi_energy
    drop = None
    for a in grid.anchors:
        if b0 + 8 <= a <= b_final - 8 and loud(a) and float(energy[a:b_final].mean()) >= p.hi_energy:
            drop = a
            break
    plan = [(b0, p.hook_beats, 1)]
    quiet_end = drop if drop is not None else b_final
    marks = [a for a in grid.anchors if b0 + 8 <= a <= quiet_end - 12]
    b = b0
    while True:
        nxt = [a for a in marks if a > b + 4]
        cand_b = min(nxt[0] if nxt else 10 ** 9, b + 32 if b != b0 else 10 ** 9)
        if cand_b == 10 ** 9 and not nxt:
            cand_b = b + 32 if b != b0 else (b0 + 32)
        if cand_b > quiet_end - 12:
            break
        plan.append((cand_b, 4, 1))
        b = cand_b
    if p.early_gap:
        b = b0 + p.early_gap
        while b < quiet_end - 8 and beats[b] <= p.early_until:
            ahead = [(s, r) for s, r, _ in plan if s >= b - 2]
            if not ahead or ahead[0][0] - b >= p.early_gap:
                plan.append((b, p.early_beats, 1))
                b += p.early_gap
            else:
                b = ahead[0][0] + ahead[0][1] + 4
            plan.sort()
    if drop is not None and p.build_beats:
        for b in range(drop - p.build_beats, drop, 4):
            if all(not (s - 3 < b < s + r + 2) for s, r, _ in plan):
                plan.append((b, p.build_len, 1))
        plan.sort()
    if p.max_wait:
        seq = sorted(plan) + [(quiet_end, 0, 0)]
        for (s0, r0, _), (s1, _, _) in zip(seq[:-1], seq[1:]):
            e0, gap = s0 + r0, s1 - (s0 + r0)
            if gap <= p.max_wait:
                continue
            n = 1
            while (gap - n * p.mid_beats) / (n + 1.0) > p.max_wait:
                n += 1
            wait = (gap - n * p.mid_beats) / (n + 1.0)
            prev_end = e0
            for i in range(n):
                c = int(round(e0 + wait * (i + 1) + p.mid_beats * i))
                def fits(x):
                    return x >= prev_end + 2 and x + p.mid_beats + 2 <= s1
                best = [x for want in (0, 2) for x in (c, c + 1, c - 1) if bar[x] == want and fits(x)]
                c = best[0] if best else c
                if fits(c):
                    plan.append((c, p.mid_beats, 1))
                    prev_end = c + p.mid_beats
        plan.sort()
    if drop is not None:
        b = drop
        while b_final - b >= 6:
            r = b_final - 2 - b if b_final - 2 - b <= 20 else 14
            plan.append((b, r, p.rate_hi))
            b += r + 2
    plan.append((b_final, p.final_beats, p.rate_hi if loud(b_final) else 1))
    return plan
def layout(p, grid, rng):
    pass
    plan = timetable(p, grid)
    behind = int(math.ceil((p.orbit + p.ball_r + 2.5) / p.pitch))
    sizes = []
    for j, (b, r, rate) in enumerate(plan):
        n = int(round(rate * 60.0 * grid.beat_len * r))
        sizes.append(n + (behind if j < len(plan) - 1 else 0))
    edges = np.concatenate([[0], np.cumsum(sizes)]).astype(int)
    N = int(edges[-1])
    centre = np.zeros(N)
    half = np.zeros(N)
    run_of = np.zeros(N, int)
    rate_of = np.ones(N, int)
    core_of = np.full(N, p.core)
    lean_of = np.zeros(N)
    rough_of = np.ones(N)
    twist_of = np.zeros(N)
    run_centre = []
    run_core = []
    secs = list(p.sections or [])
    c = rng.uniform(0, TAU)
    for j, (b, r, rate) in enumerate(plan):
        o = (secs[j] if j < len(secs) and secs[j] else {})
        i, end = int(edges[j]), int(edges[j + 1])
        final = j == len(plan) - 1
        h_first = max(GAP_MIN, o['gap']) / 2 * DEG if o.get('gap') is not None else p.h_first
        core = max(GAP_MIN, o['gap']) / 2 * DEG if o.get('gap') is not None else p.core
        if o.get('twist'):
            core = max(core, twist_core(max(-TWIST_MAX, min(TWIST_MAX, float(o['twist'])))) * DEG)
            h_first = max(h_first, core)
        tight = int(o['slot']) if o.get('slot') is not None else p.tight
        t_slope = o['slot_grow'] / 2 * DEG if o.get('slot_grow') is not None else p.tight_slope
        slope = o['fan'] / 2 * DEG if o.get('fan') is not None else p.slope
        cap = o['max'] / 2 * DEG if o.get('max') is not None else (p.h_final if final else p.h_cap)
        cap = max(cap, h_first)
        jit = (o['jitter'] if o.get('jitter') is not None else 4.0) / 4.0
        turn = rng.choice([-1, 1]) * rng.uniform(68, 125) * DEG
        if o.get('jump') is not None:
            turn = float(o['jump']) * DEG
            if j > 0:
                need = run_core[-1] + h_first + (p.ball_r + 4.0) / (p.R0 + p.orbit) + 2 * DEG
                if abs(wrap(turn)) < need:
                    turn = math.copysign(need, turn if turn != 0 else 1.0)
        c += turn
        run_centre.append(c)
        run_core.append(core)
        run_of[i:end] = j
        rate_of[i:end] = rate
        core_of[i:end] = core
        lean_of[i:end] = max(-1.0, min(1.0, float(o.get('lean') or 0.0)))
        rough_of[i:end] = max(0.0, float(o['rough'])) if o.get('rough') is not None else 1.0
        twist_of[i:end] = max(-TWIST_MAX, min(TWIST_MAX, float(o.get('twist') or 0.0))) * DEG
        i0 = i
        cc, first = c, True
        while i < end:
            left = end - i
            n = left if left <= 115 else int(rng.uniform(55, 100))
            if not first:
                cc = c + rng.uniform(-4, 4) * DEG * jit
            m = np.arange(n)
            centre[i:i + n] = cc
            if first:
                grow = t_slope * np.minimum(m, tight) + slope * np.maximum(m - tight, 0)
                h0 = h_first
            else:
                grow = slope * m
                h0 = max(h_first, p.h_chain + (8 * DEG if final else 0))
            half[i:i + n] = np.minimum(h0 + grow, cap)
            i, first = i + n, False
        if twist_of[i0] != 0.0:
            centre[i0:end] += twist_of[i0] * np.arange(end - i0)
    n_final = sizes[-1]
    h_last = run_core[-1]
    cap_last = (secs[-1].get('max') / 2 * DEG) if len(secs) >= len(plan) and secs[-1] and secs[-1].get('max') is not None else p.h_final
    wide = h_last + (max(cap_last, h_last) - h_last) * np.clip((np.arange(N) - (N - n_final) - 12) / 150.0, 0, 1)
    wide[:N - n_final] = 0.0
    half = np.maximum(half, wide)
    rough = np.clip(half / (26 * DEG), 0.0, 1.0) * rough_of
    nL, nR = edge_noise(N, rng) * rough, edge_noise(N, rng) * rough
    fanL = half - core_of
    halfL = core_of + np.maximum(fanL, 0) * (1 - lean_of) + np.minimum(fanL, 0)
    halfR = core_of + np.maximum(fanL, 0) * (1 + lean_of) + np.minimum(fanL, 0)
    rc = np.array(run_centre)[run_of]
    if np.any(twist_of != 0.0):
        steps = np.arange(N) - np.asarray(edges[:-1])[run_of]
        rc = rc + twist_of * steps
    off = np.array([wrap(x) for x in (centre - rc)])
    nR = np.maximum(nR, core_of - off - halfR)
    nL = np.maximum(nL, core_of + off - halfL)
    for i in edges[:-1]:
        nL[i], nR[i] = core_of[i] - halfL[i], core_of[i] - halfR[i]
    times = np.array([grid.beats[b] for b, _, _ in plan])
    hL, hR = halfL + nL, halfR + nR
    bad = (hL < EDGE_MIN) | (hR < EDGE_MIN)
    if np.any(bad):
        mid = (hR - hL) / 2
        centre = np.where(bad, centre + mid, centre)
        w = np.maximum((hL + hR) / 2, EDGE_MIN)
        hL, hR = np.where(bad, w, hL), np.where(bad, w, hR)
    hL, hR = np.minimum(hL, math.pi - EDGE_MIN), np.minimum(hR, math.pi - EDGE_MIN)
    return dict(N=N, centre=centre, hL=hL, hR=hR, run_of=run_of, rate_of=rate_of, twist_of=twist_of,
                run_centre=np.array(run_centre), run_core=np.array(run_core), run_start=edges[:-1], plan=plan, times=times, behind=behind)
def simulate(p, song):
    rng = np.random.RandomState(p.seed)
    grid = songmod.Grid(song)
    L = layout(p, grid, rng)
    N, centre, hL, hR, rate_of = L['N'], L['centre'], L['hL'], L['hR'], L['rate_of']
    dt = 1.0 / p.fps
    rw = p.R0 - p.ball_r
    phi0 = rng.uniform(0, TAU)
    def phi_at(t):
        return phi0 + p.w * t
    def contains(ring, theta, t, margin):
        pass
        d = wrap(theta - phi_at(t) - centre[ring])
        return (d < hR[ring] - margin) if d > 0 else (-d < hL[ring] - margin)
    def hit(S, d):
        pass
        b = S[0] * d[0] + S[1] * d[1]
        disc = b * b - (S[0] ** 2 + S[1] ** 2 - rw * rw)
        if disc <= 1e-9:
            return None
        s = -b + math.sqrt(disc)
        Q = S + d * s
        return Q / math.hypot(Q[0], Q[1]) * rw, s
    def mirror(Q, d):
        pass
        nq = -Q / rw
        v = d - 2 * (d @ (-nq)) * (-nq)
        return math.atan2(nq[0] * v[1] - nq[1] * v[0], nq[0] * v[0] + nq[1] * v[1])
    def dir_from(P, beta):
        n_in = -P / math.hypot(P[0], P[1])
        cb, sb = math.cos(beta), math.sin(beta)
        return np.array([cb * n_in[0] - sb * n_in[1], sb * n_in[0] + cb * n_in[1]])
    def beta_of(P, d):
        n_in = -P / math.hypot(P[0], P[1])
        return math.atan2(n_in[0] * d[1] - n_in[1] * d[0], n_in[0] * d[0] + n_in[1] * d[1])
    def leg(P, beta):
        d = dir_from(P, beta)
        Q = P + d * (2 * rw * math.cos(beta))
        Q = Q / math.hypot(Q[0], Q[1]) * rw
        return Q, 2 * rw * math.cos(beta), mirror(Q, d)
    e_len = grid.beat_len / max(1, int(p.bounce_div))
    g0 = float(grid.beats[0])
    L_nom = min(max(p.speed * e_len, 2 * rw * math.cos(p.beta_max) + 8), 2 * rw * math.cos(p.beta_min) - 8)
    beta_nom = math.acos(L_nom / (2 * rw))
    BETAS = np.concatenate([-np.linspace(p.beta_max, p.beta_min, 9), np.linspace(p.beta_min, p.beta_max, 9)])
    def pace(b_):
        pass
        return 0.35 * abs(math.cos(b_) / math.cos(beta_nom) - 1)
    hits = np.array(song.get('drums') or [], np.float64).reshape(-1, 3)
    use_drums = p.sync == 'drums' and len(hits) > 0
    L_lo, L_hi = 2 * rw * math.cos(p.beta_max), 2 * rw * math.cos(p.beta_min)
    v_lo, v_hi = p.speed * p.drum_v[0], p.speed * p.drum_v[1]
    d_lo, d_hi = L_lo / v_hi, L_hi / v_lo
    def drum_leg(P, mir, ts, ring, until):
        pass
        i0, i1 = np.searchsorted(hits[:, 0], [ts + d_lo, min(ts + d_hi, until)])
        if i1 <= i0:
            return None
        c = hits[i0:i1]
        w = np.array(p.drum_kind_w)[c[:, 2].astype(int)]
        score = c[:, 1] * w - 0.35 * np.abs(np.log((c[:, 0] - ts) / e_len))
        sg = 1.0 if mir >= 0 else -1.0
        for j in np.argsort(-score)[:6]:
            th = float(c[j, 0])
            dur = th - ts
            lo_, hi_ = max(L_lo, dur * v_lo), min(L_hi, dur * v_hi)
            if lo_ > hi_:
                continue
            mag = math.acos(min(hi_, max(lo_, p.speed * dur)) / (2 * rw))
            for b in (sg * mag, -sg * mag):
                Q, _s, _n = leg(P, b)
                if ring >= N or not contains(ring, math.atan2(Q[1], Q[0]), th, -0.16):
                    return b, th
        return None
    def solve_drums(P, mir, ts, T, ring, dev):
        pass
        tgt = phi_at(T) + L['run_centre'][L['run_of'][ring]]
        room = max(0.0, L['run_core'][L['run_of'][ring]] - 0.035 - 0.008)
        pts = [np.array([rw * math.cos(tgt + a * room), rw * math.sin(tgt + a * room)]) for a in (0.0, -0.45, 0.45, -0.8, 0.8)]
        kw = np.array(p.drum_kind_w)
        best = [None, 1e9]
        def times_for(t_, Ls):
            i0, i1 = np.searchsorted(hits[:, 0], [t_ + Ls / v_hi, min(t_ + Ls / v_lo, T - d_lo)])
            if i1 <= i0:
                return []
            c = hits[i0:i1]
            sc = c[:, 1] * kw[c[:, 2].astype(int)] - 0.35 * np.abs(np.log((c[:, 0] - t_) * p.speed / Ls))
            return [float(c[j, 0]) for j in np.argsort(-sc)[:2]]
        def walk(P_, mir_, t_, legs, cost, depth):
            if cost >= best[1]:
                return
            D = T - t_
            for Qa in pts:
                v = Qa - P_
                ln = math.hypot(v[0], v[1])
                if ln < 60 or not v_lo * D <= ln <= v_hi * D:
                    continue
                bl = beta_of(P_, v / ln)
                if not p.exit_min <= abs(bl) <= p.exit_max or abs(bl - mir_) > dev:
                    continue
                c = cost + abs(bl - mir_) + 0.35 * abs(math.log(ln / (p.speed * D))) + rng.uniform(0, 0.01)
                if c < best[1]:
                    best[0], best[1] = legs + [(bl, T)], c
            if depth >= p.look:
                return
            for bn in sorted(BETAS, key=lambda b_: abs(b_ - mir_)):
                dv = abs(bn - mir_)
                if dv > dev or cost + dv >= best[1]:
                    break
                Q, Ls, nxt = leg(P_, bn)
                for t2 in times_for(t_, Ls):
                    if contains(ring, math.atan2(Q[1], Q[0]), t2, -0.14):
                        continue
                    walk(Q, nxt, t2, legs + [(bn, t2)], cost + dv + 0.35 * abs(math.log(Ls / (p.speed * (t2 - t_)))), depth + 1)
        walk(P, mir, ts, [], 0.0, 0)
        return best[0]
    def next_grid(t, least=0.7):
        pass
        return g0 + math.ceil((t + least * e_len - g0) / e_len - 1e-9) * e_len
    def solve(moves, direct, n, tg, ring, dev):
        pass
        T = tg + (n - 1) * e_len
        tgt = phi_at(T) + L['run_centre'][L['run_of'][ring]]
        room = max(0.0, L['run_core'][L['run_of'][ring]] - 0.035 - 0.008)
        pts = [np.array([rw * math.cos(tgt + a * room), rw * math.sin(tgt + a * room)]) for a in (0.0, -0.45, 0.45, -0.8, 0.8)]
        best = [None, 1e9]
        def walk(first, P_, mir, betas, cost, t_, left):
            if cost >= best[1]:
                return
            if left == 1:
                for Qa in pts:
                    v = Qa - P_
                    ln = math.hypot(v[0], v[1])
                    if ln < 60:
                        continue
                    bl = beta_of(P_, v / ln)
                    if not p.exit_min <= abs(bl) <= p.exit_max or abs(bl - mir) > dev:
                        continue
                    c = cost + abs(bl - mir) + pace(bl) + rng.uniform(0, 0.01)
                    if c < best[1]:
                        best[0], best[1] = (first, betas + [bl]), c
                return
            for bn in sorted(BETAS, key=lambda b_: abs(b_ - mir)):
                dv = abs(bn - mir)
                if dv > dev or cost + dv >= best[1]:
                    break
                Q, _s, nxt = leg(P_, bn)
                if contains(ring, math.atan2(Q[1], Q[0]), t_ + e_len, -0.14):
                    continue
                walk(first, Q, nxt, betas + [bn], cost + dv + pace(bn), t_ + e_len, left - 1)
        if n == 1:
            for Qa in pts:
                r_ = direct(Qa)
                if r_ is not None and r_[1] < best[1]:
                    best[0], best[1] = (r_[0], []), r_[1]
        else:
            for first, Q1, m1, c1 in moves:
                if not contains(ring, math.atan2(Q1[1], Q1[0]), tg, -0.14):
                    walk(first, Q1, m1, [], c1, tg, n - 1)
        return best[0]
    k = 0
    mode = 'in'
    out_run, out_start, tw_run = 0, 0, 0.0
    th_last = 0.0
    spiral_j = 0
    pending = 0
    entering = False
    tg0 = next_grid(0.0, 0.5)
    for _try in range(300):
        a0 = rng.uniform(0, TAU)
        P0 = np.array([rw * math.cos(a0), rw * math.sin(a0)])
        b_first = beta_nom * rng.choice([-1, 1])
        Q0, L0, _m0 = leg(P0, b_first)
        if not contains(0, math.atan2(Q0[1], Q0[0]), tg0, -0.3):
            break
    vel = dir_from(P0, b_first)
    run0 = min(0.97 * L0, p.speed * tg0)
    pos = Q0 * (1 - 1e-4) - vel * run0
    leg_speed = run0 / tg0
    shot = [float(P0[0]), float(P0[1]), float(Q0[0]), float(Q0[1]), float(pos[0]), float(pos[1]), float(leg_speed), float(L0 / e_len)]
    queue = []
    n_run = 0
    delta = 0.0
    r_b = 0.0
    tau = 0.0
    glow = 0.0
    finish_f = None
    off_plan = 0
    free_speed = 0.0
    rec = {key: [] for key in ('x', 'y', 'k', 'phi', 'glow', 'out', 'sub', 'bounce', 'escape', 'catch', 'broke')}
    parts = []
    impacts = []
    bounce_t = []
    plan = L['plan']
    t_frames = int((grid.beats[plan[-1][0] + plan[-1][1]] + 6.0) * p.fps)
    def break_ring(f, ring, t):
        pass
        gc = phi_at(t) + centre[ring]
        span = TAU - hL[ring] - hR[ring]
        for _i in range(5):
            a = gc + hR[ring] + rng.uniform(0, 1) * span
            sp_t = rng.choice([-1, 1]) * rng.uniform(40, 260)
            sp_r = rng.uniform(-60, 190)
            ca, sa = math.cos(a), math.sin(a)
            rr = p.R0 + rng.uniform(-3, 5)
            parts.append((f, rr * ca, rr * sa, sp_r * ca - sp_t * sa, sp_r * sa + sp_t * ca,
                          int(rng.uniform(0.25, 0.85) * p.fps), rng.uniform(0.45, 1.0), 0))
        for side, hh in ((1, hR[ring]), (-1, hL[ring])):
            a = gc + side * (hh + rng.uniform(0, 0.12))
            ca, sa = math.cos(a), math.sin(a)
            sp_r, sp_t = rng.uniform(40, 260), side * rng.uniform(60, 320)
            parts.append((f, p.R0 * ca, p.R0 * sa, sp_r * ca - sp_t * sa, sp_r * sa + sp_t * ca,
                          int(rng.uniform(0.4, 1.1) * p.fps), rng.uniform(0.8, 1.3), 1))
    def burst(f, x, y, n, speed, inward=None, kind=0, life=(0.2, 0.7)):
        for _i in range(n):
            a = rng.uniform(0, TAU) if inward is None else inward + rng.normal(0, 0.7)
            sp = rng.uniform(0.15, 1.0) * speed
            parts.append((f, x, y, sp * math.cos(a), sp * math.sin(a), int(rng.uniform(*life) * p.fps), rng.uniform(0.5, 1.2), kind))
    def escape_plan(make_moves, make_direct, tg, ring):
        pass
        on_start = n_run < len(L['times']) and ring == L['run_start'][n_run]
        n = int(round((L['times'][n_run] - tg) / e_len)) + 1 if on_start else 0
        if n > p.look:
            return None
        for m in ([n] if n >= 1 else [1, 2, 3]):
            for dev in (0.6, 1.0, 1.5):
                sol = solve(make_moves(dev), make_direct(dev), m, tg, ring, dev)
                if sol is not None:
                    return sol
        return None
    def bounce_off_wall(P, mir, ts, ring):
        pass
        nonlocal queue
        tg = next_grid(ts)
        beta = queue.pop(0) if queue else None
        if isinstance(beta, tuple):
            return beta[0], 2 * rw * math.cos(beta[0]) / max(1e-3, beta[1] - ts)
        if beta is None and ring < N and use_drums:
            on_start = n_run < len(L['times']) and ring == L['run_start'][n_run]
            if on_start and 0 < L['times'][n_run] - ts <= 1.25 * p.look * e_len:
                for dev in (0.6, 1.0, 1.5):
                    plan_d = solve_drums(P, mir, ts, L['times'][n_run], ring, dev)
                    if plan_d:
                        queue = list(plan_d[1:])
                        b0, t0 = plan_d[0]
                        return b0, 2 * rw * math.cos(b0) / (t0 - ts)
        if beta is None and ring < N:
            def moves(dev):
                out_ = []
                for bn in BETAS:
                    if abs(bn - mir) <= dev:
                        Q, _s, nxt = leg(P, bn)
                        out_.append((bn, Q, nxt, abs(bn - mir) + pace(bn)))
                return out_
            def direct(dev):
                def aim(Qa):
                    v = Qa - P
                    ln = math.hypot(v[0], v[1])
                    if ln < 60:
                        return None
                    bl = beta_of(P, v / ln)
                    if not p.exit_min <= abs(bl) <= p.exit_max or abs(bl - mir) > dev:
                        return None
                    return bl, abs(bl - mir) + pace(bl)
                return aim
            sol = escape_plan(moves, direct, tg, ring)
            if sol is not None:
                beta, queue = sol[0], list(sol[1])
        if beta is None and use_drums:
            on_start = n_run < len(L['times']) and ring == L['run_start'][n_run]
            until = L['times'][n_run] - (p.look + 0.5) * e_len if on_start else ts + 1e9
            dl = drum_leg(P, mir, ts, ring, until)
            if dl is not None:
                return dl[0], 2 * rw * math.cos(dl[0]) / (dl[1] - ts)
        if beta is None:
            sg = 1.0 if mir >= 0 else -1.0
            mag = min(p.beta_max, max(p.beta_min, abs(mir) + 0.4 * (beta_nom - abs(mir)) + rng.normal(0, 0.07)))
            order = [sg * mag] + [sg * min(p.beta_max, max(p.beta_min, mag + x)) for x in (0.1, -0.1, 0.2, -0.2, 0.3, -0.3)]
            order += [-sg * mag, -sg * p.beta_min, -sg * p.beta_max]
            beta = order[0]
            for bb in order:
                Q, _s, _n = leg(P, bb)
                if ring >= N or not contains(ring, math.atan2(Q[1], Q[0]), tg, -0.16):
                    beta = bb
                    break
        return beta, 2 * rw * math.cos(beta) / (tg - ts)
    def knocked_back(S, radial_in, t0, ring):
        pass
        nonlocal queue
        far = 2 * rw + (math.hypot(S[0], S[1]) - rw)
        tg = next_grid(t0, far / (p.catch_fast * p.speed) / e_len)
        def moves(dev):
            out_ = []
            for a in np.linspace(-p.catch_spread, p.catch_spread, 7):
                d = np.array([math.cos(radial_in + a), math.sin(radial_in + a)])
                h = hit(S, d)
                if h is not None:
                    out_.append((d, h[0], mirror(h[0], d), abs(a) * 0.3))
            return out_
        def direct(dev):
            def aim(Qa):
                v = Qa - S
                d = v / math.hypot(v[0], v[1])
                a = abs(wrap(math.atan2(d[1], d[0]) - radial_in))
                if a > p.catch_spread or (d @ Qa) / rw < math.cos(p.exit_max):
                    return None
                return d, a * 0.3
            return aim
        queue = []
        d = None
        if use_drums:
            lo_t = t0 + far / (p.catch_fast * p.speed)
            i0, i1 = np.searchsorted(hits[:, 0], [lo_t, lo_t + 1.5 * e_len])
            if i1 > i0:
                c = hits[i0:i1]
                j = int(np.argmax(c[:, 1] * np.array(p.drum_kind_w)[c[:, 2].astype(int)] - 0.5 * (c[:, 0] - lo_t) / e_len))
                tg = float(c[j, 0])
        if ring < N and not use_drums:
            sol = escape_plan(moves, direct, tg, ring)
            if sol is not None:
                d, queue = sol[0], list(sol[1])
        if d is None:
            for a in [0.0] + [sg * x for x in (0.05, 0.1, 0.15) for sg in (1, -1)]:
                dd = np.array([math.cos(radial_in + a), math.sin(radial_in + a)])
                if d is None:
                    d = dd
                Q, _s2 = hit(S, dd)
                if ring >= N or not contains(ring, math.atan2(Q[1], Q[0]), tg, -0.16):
                    d = dd
                    break
        return d, hit(S, d)[1] / (tg - t0)
    for f in range(t_frames):
        t = f * dt
        phi = phi_at(t)
        out = mode == 'out'
        glow += ((1.0 if (out or pending > 0) and k < N else 0.0) - glow) * (1 - math.exp(-dt / (0.07 if out else 0.30)))
        subs = []
        bounce = escape = catch = 0
        k0 = k
        if mode == 'in':
            if pending > 0:
                for _i in range(min(int(rate_of[k]), pending)):
                    break_ring(f, k, t)
                    k += 1
                    pending -= 1
            for s_ in range(p.sub):
                ts = t + (s_ + 1) * dt / p.sub
                pos = pos + vel * leg_speed * dt / p.sub
                r = math.hypot(pos[0], pos[1])
                if entering:
                    if r < rw - 2:
                        entering = False
                elif r >= rw:
                    step = leg_speed * dt / p.sub
                    back = hit(pos - vel * step, vel)
                    left = 0.0
                    if back is not None and 0.0 <= back[1] <= step:
                        pos, left = back[0], (step - back[1]) / leg_speed
                        ts -= left
                        r = rw
                    th = math.atan2(pos[1], pos[0])
                    nrm = pos / r
                    if k < N and pending == 0 and contains(k, th, ts, 0.035):
                        mode, escape = 'out', 1
                        if abs(ts - L['times'][min(n_run, len(L['times']) - 1)]) > 0.05:
                            off_plan += 1
                        n_run = int(L['run_of'][k]) + 1
                        tau, r_b, queue = 0.0, r, []
                        delta = wrap(th - phi_at(ts))
                        out_run, out_start = int(L['run_of'][k]), k
                        tw_run = float(L['twist_of'][k])
                        th_last = th
                        impacts.append((f, pos[0], pos[1], 2))
                        burst(f, pos[0], pos[1], 14, 380, inward=th, kind=1)
                        subs.append((pos[0], pos[1]))
                        break
                    P = nrm * rw
                    v = vel - 2 * (vel @ nrm) * nrm if vel @ nrm > 0 else vel
                    beta, leg_speed = bounce_off_wall(P, beta_of(P, v), ts, min(k + pending, N))
                    vel = dir_from(P, beta)
                    pos = P * (1 - 1e-4) + vel * leg_speed * left
                    bounce += 1
                    bounce_t.append(ts)
                    impacts.append((f, P[0] / rw * p.R0, P[1] / rw * p.R0, 0))
                    burst(f, P[0], P[1], 4, 220, inward=math.atan2(-P[1], -P[0]), kind=0, life=(0.12, 0.35))
                subs.append((pos[0], pos[1]))
        elif mode == 'out':
            tau += dt
            def th_at(ring_f):
                return phi + delta + tw_run * (ring_f - out_start)
            th_b = th_at(k + max(0.0, r_b - p.R0) / p.pitch)
            marg = (p.ball_r + 2.0) / (p.R0 + p.orbit)
            if k < N and tau > 0.5 * dt:
                for _i in range(int(rate_of[k])):
                    if k < N and contains(k, th_at(k) if L['run_of'][k] == out_run else th_b, t, marg):
                        break_ring(f, k, t)
                        k += 1
                th_b = th_at(k + max(0.0, r_b - p.R0) / p.pitch)
                if k >= N:
                    finish_f = f
            limit, j = 1e9, k
            while j < min(N, k + 26):
                if not contains(j, th_at(j) if L['run_of'][j] == out_run else th_b, t, marg):
                    limit = p.R0 + (j - k) * p.pitch - p.ball_r - 2.5
                    break
                j += 1
            r_prev = r_b
            r_b = min(r_b + (p.R0 + p.orbit - r_b) * (1 - math.exp(-dt / 0.05)), limit)
            th_prev = th_b - p.w * dt
            if tw_run != 0.0:
                th_prev = th_last
                th_b = th_at(k + max(0.0, r_b - p.R0) / p.pitch)
            th_last = th_b
            for s_ in range(p.sub):
                u = (s_ + 1) / p.sub
                a = th_prev + (th_b - th_prev) * u
                rr = r_prev + (r_b - r_prev) * u
                subs.append((rr * math.cos(a), rr * math.sin(a)))
            pos = np.array([r_b * math.cos(th_b), r_b * math.sin(th_b)])
            if finish_f == f:
                mode = 'free'
                a = th_b + 0.9
                vel = np.array([math.cos(a), math.sin(a)])
                free_speed = 500.0
                impacts.append((f, 0.0, 0.0, 3))
                for _i in range(3400):
                    a2 = rng.uniform(0, TAU)
                    rr = p.R0 * rng.uniform(0.95, 1.2)
                    sp = rng.uniform(120, 2500) * rng.uniform(0.25, 1.0)
                    parts.append((f, rr * math.cos(a2), rr * math.sin(a2), sp * math.cos(a2 + rng.normal(0, 0.25)),
                                  sp * math.sin(a2 + rng.normal(0, 0.25)), int(rng.uniform(1.0, 2.6) * p.fps), rng.uniform(0.6, 1.4),
                                  int(rng.choice([0, 1, 1, 2]))))
            elif k < N and limit <= r_b + 0.5:
                mode, catch = 'in', 1
                entering, pending = True, j - k
                hx, hy = pos[0] + (p.ball_r + 2) * math.cos(th_b), pos[1] + (p.ball_r + 2) * math.sin(th_b)
                impacts.append((f, hx, hy, 1))
                burst(f, hx, hy, 70, 620, inward=th_b + math.pi, kind=1, life=(0.25, 0.9))
                burst(f, hx, hy, 30, 300, kind=0, life=(0.3, 1.0))
                radial_in = math.atan2(-pos[1], -pos[0])
                if tw_run != 0.0:
                    mode, spiral_j = 'spiral', j
                else:
                    vel, leg_speed = knocked_back(pos.copy(), radial_in, t + dt, j)
        elif mode == 'spiral':
            if pending > 0:
                for _i in range(min(int(rate_of[k]), pending)):
                    break_ring(f, k, t)
                    k += 1
                    pending -= 1
            r_prev, th_prev = r_b, th_last
            r_b = r_b - p.speed * 1.3 * dt
            if r_b <= rw:
                r_b = rw * (1 - 1e-4)
            th_b = th_at(k + max(0.0, r_b - p.R0) / p.pitch)
            th_last = th_b
            for s_ in range(p.sub):
                u = (s_ + 1) / p.sub
                a = th_prev + (th_b - th_prev) * u
                rr = r_prev + (r_b - r_prev) * u
                subs.append((rr * math.cos(a), rr * math.sin(a)))
            pos = np.array([r_b * math.cos(th_b), r_b * math.sin(th_b)])
            if r_b < rw:
                mode, entering = 'in', True
                vel, leg_speed = knocked_back(pos.copy(), math.atan2(-pos[1], -pos[0]), t + dt, spiral_j)
        else:
            free_speed = min(2600.0, free_speed + 5200.0 * dt)
            for s_ in range(p.sub):
                pos = pos + vel * free_speed * dt / p.sub
                subs.append((pos[0], pos[1]))
        for key, val in (('x', pos[0]), ('y', pos[1]), ('k', k), ('phi', phi), ('glow', glow),
                         ('out', 1 if mode == 'out' else 0), ('sub', subs), ('bounce', bounce),
                         ('escape', escape), ('catch', catch), ('broke', k - k0)):
            rec[key].append(val)
        if finish_f is not None and f > finish_f + int(3.2 * p.fps):
            break
    res = {key: (np.array(v) if key != 'sub' else v) for key, v in rec.items()}
    res['parts'] = np.array(parts, np.float64).reshape(-1, 8)
    res['impacts'] = np.array(impacts, np.float64).reshape(-1, 4)
    res.update(shot=np.array(shot), bounce_t=np.array(bounce_t), grid_step=e_len, N=N, centre=centre, hL=hL, hR=hR, rate_of=rate_of, finish_f=finish_f, plan=plan, times=L['times'],
               phi0=phi0, off_plan=off_plan, grid=grid)
    return res
def overlaps(p, s):
    pass
    bad = 0
    N = s['N']
    for f in range(len(s['k'])):
        k = int(s['k'][f])
        if k >= N:
            break
        x, y = s['x'][f], s['y'][f]
        r = math.hypot(x, y)
        if r < p.R0 - p.ball_r + 0.5:
            continue
        th = math.atan2(y, x)
        phi = s['phi'][f]
        for ring in range(k, min(N, k + int((r + p.ball_r - p.R0) / p.pitch) + 2)):
            rr = p.R0 + (ring - k) * p.pitch
            if abs(rr - r) > p.ball_r - 1.0:
                continue
            d = wrap(th - phi - s['centre'][ring])
            if not ((d < s['hR'][ring]) if d > 0 else (-d < s['hL'][ring])):
                bad += 1
                break
    return bad
def summary(p, s):
    k = s['k']
    N = s['N']
    esc = np.flatnonzero(s['escape'])
    cat = np.flatnonzero(s['catch'])
    beats = s['grid'].beats
    err = [float(np.min(np.abs(beats - e / p.fps))) for e in esc]
    cerr = [float(np.min(np.abs(beats - c / p.fps))) for c in cat]
    out = dict(seed=p.seed, N=N, finish=None if s['finish_f'] is None else round(s['finish_f'] / p.fps, 2),
               first_escape=round(esc[0] / p.fps, 2) if len(esc) else None, escapes=len(esc), planned=len(s['plan']),
               off_plan=s['off_plan'], worst_beat_error_ms=round(max(err) * 1000) if err else None,
               worst_bounce_back_error_ms=round(max(cerr) * 1000) if cerr else None, overlaps=overlaps(p, s),
               bounces=int(s['bounce'].sum()))
    gb = (s['bounce_t'] - beats[0]) / s['grid_step']
    off = np.abs(gb - np.round(gb)) * s['grid_step'] * 1000
    out['bounces_off_grid_ms'] = [round(float(np.median(off)), 1), round(float(off.max()), 1), int((off > 10).sum())] if len(off) else None
    hits = np.array(s['grid'].song.get('drums') or [], np.float64).reshape(-1, 3)
    if len(hits) and len(s['bounce_t']):
        near = np.array([np.min(np.abs(hits[:, 0] - b)) for b in s['bounce_t']])
        out['bounces_on_drums'] = '%d of %d' % (int((near < 0.008).sum()), len(near))
    out['final_run'] = round((s['finish_f'] - esc[-1]) / p.fps, 2) if s['finish_f'] is not None else None
    out['left_at'] = [int(N - k[min(len(k) - 1, t * p.fps)]) for t in (3, 10, 20, 30, 40, 50)]
    out['plan'] = ' '.join('%.1f:%d@%d' % (t, r, rate) for t, (b, r, rate) in zip(s['times'], s['plan']))
    return out
if __name__ == '__main__':
    import json
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    ep = json.load(open(os.path.join(root, 'episodes', 'ep001.json'), encoding='utf8'))
    sg = songmod.load(ep, root)
    g = songmod.Grid(sg)
    print(sg['source'], sg['bpm'], 'anchors at', [round(float(g.beats[a]), 2) for a in g.anchors])
    seeds = range(1, 9) if len(sys.argv) < 2 else [int(x) for x in sys.argv[1:]]
    for sd in seeds:
        p = Params(**{**ep.get('sim', {}), 'seed': sd})
        print(summary(p, simulate(p, sg)))
