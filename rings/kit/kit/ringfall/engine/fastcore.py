# ringfall engine (soju.gg/rings render pack)
pass
import math
import numpy as np
from numba import njit, prange
PI = math.pi
TAU = 2 * math.pi
NG = 4096
GMAX = 40.0
GAUSS = np.exp(-np.linspace(0.0, GMAX, NG + 1)).astype(np.float64)
GAUSS[-1] = 0.0
GK = NG / GMAX
NR = 4096
RMAX = 6.7
ROLL = (0.7 + 0.3 * (1.0 - np.exp(-np.linspace(0.0, RMAX - 0.7, NR + 1) / 0.3))).astype(np.float64)
RK = NR / (RMAX - 0.7)
@njit(cache=True, inline='always')
def bell(a2, lut):
    pass
    if a2 >= GMAX:
        return 0.0
    t = a2 * GK
    i = int(t)
    return lut[i] + (lut[i + 1] - lut[i]) * (t - i)
@njit(cache=True, inline='always')
def wrap(a):
    if a > PI:
        a -= TAU
    elif a < -PI:
        a += TAU
    return a
@njit(cache=True, parallel=True)
def compose(img, cx, cy, f, R0, pitch, line_w, k, N, pg, cg, sg, hL, hR, cL, cR, sL, sR, var, col_src, uniform_col, kick, full,
            fps_vc, fps_vp, breath0, breath_k, s2, kick0, full0, white, bg, c_now, col0, front, edge_amp,
            recent, glow, glow_on, rip, done, flash, wave, keep, rim_a, rim_b, rim_c, lut):
    pass
    H, W = img.shape[0], img.shape[1]
    ncol, nk = col_src.shape[0], kick.shape[0]
    n_rip, n_wave = rip.shape[0], wave.shape[0]
    half_line = line_w / 2 + 0.5
    disc_edge = R0 - line_w / 2
    d0r, d0g, d0b = c_now[0] * 0.085 + 0.012, c_now[1] * 0.085 + 0.012, c_now[2] * 0.085 + 0.012
    kg = min(k, N - 1)
    for y in prange(H):
        dy = (y + 0.5) - cy
        for x in range(W):
            dx = (x + 0.5) - cx
            R = math.sqrt(dx * dx + dy * dy)
            inv = 1.0 / R if R > 1e-9 else 0.0
            out_px = R - R0 if R > R0 else 0.0
            if uniform_col:
                cr, cg_, cb = col0[0], col0[1], col0[2]
            else:
                ic = f - int(out_px * fps_vc)
                ic = 0 if ic < 0 else (ncol - 1 if ic > ncol - 1 else ic)
                cr, cg_, cb = col_src[ic, 0], col_src[ic, 1], col_src[ic, 2]
            ib = f - int(out_px * fps_vp)
            ib = 0 if ib < 0 else (nk - 1 if ib > nk - 1 else ib)
            kf, ff = kick[ib], full[ib]
            if s2 > 0.0:
                kf = kf * (1 - s2) + kick0 * s2
                ff = ff * (1 - s2) + full0 * s2
            breath = (breath0 + breath_k * kf + 0.08 * ff) * (1.0 - out_px * 0.00011)
            u = (R - R0) / pitch + k
            iu = math.floor(u + 0.5)
            line = half_line - abs(u - iu) * pitch
            line = 0.0 if line < 0 else (1.0 if line > 1 else line)
            ring = 0.0
            lum = 0.0
            if line > 0.0:
                idx = int(iu)
                idx = 0 if idx < 0 else (N + 7 if idx > N + 7 else idx)
                dot = (dx * cg[idx] + dy * sg[idx]) * inv
                right = dy * cg[idx] - dx * sg[idx] > 0
                c_in = cR[idx] if right else cL[idx]
                s_in = sR[idx] if right else sL[idx]
                d = 1.5 * inv
                if dot >= c_in + 1e-7:
                    solid = 0.0
                elif dot <= c_in - d * s_in - d * d - 1e-7:
                    solid = 1.0
                else:
                    dth = wrap(math.atan2(dy, dx) - pg[idx])
                    half = hR[idx] if dth > 0 else hL[idx]
                    solid = (abs(dth) - half) * R / 1.5
                    solid = 0.0 if solid < 0 else (1.0 if solid > 1 else solid)
                ring = line * solid * var[idx]
                if iu >= k and iu < N:
                    lum = ring * breath
                    if front >= 0.0:
                        v = (front - R) / 46.0
                        lum *= 0.0 if v < 0 else (1.0 if v > 1 else v)
            r = lum * (cr * (1 - white) + (white - bg[0])) + bg[0]
            g = lum * (cg_ * (1 - white) + (white - bg[1])) + bg[1]
            b = lum * (cb * (1 - white) + (white - bg[2])) + bg[2]
            if edge_amp > 0.0 and R > R0:
                a = (R - front) / 30.0
                e = bell(a * a, lut) * edge_amp
                r += e * (0.5 * col0[0] + 0.5)
                g += e * (0.5 * col0[1] + 0.5)
                b += e * (0.5 * col0[2] + 0.5)
            inside = disc_edge - R
            if inside > 0.0:
                if inside > 1.0:
                    inside = 1.0
                q = R / R0
                if q > 1.0:
                    q = 1.0
                dm = 0.70 + 0.30 * q * q
                r = r * (1 - inside) + d0r * dm * inside
                g = g * (1 - inside) + d0g * dm * inside
                b = b * (1 - inside) + d0b * dm * inside
            if recent > 0 and ring > 0.0 and iu < k and iu >= k - recent:
                fd = 1.0 - (k - iu) / (recent + 1.0)
                if fd > 0.0:
                    a = ring * (fd ** 1.6) * 1.25
                    r += a * (0.35 * c_now[0] + 0.65)
                    g += a * (0.35 * c_now[1] + 0.65)
                    b += a * (0.35 * c_now[2] + 0.65)
            dr = R - R0
            if glow_on and abs(dr) < 220.0:
                dot = (dx * cg[kg] + dy * sg[kg]) * inv
                right = dy * cg[kg] - dx * sg[kg] > 0
                h0 = hR[kg] if right else hL[kg]
                lo_a, hi_a = h0 - 0.2, h0 + 0.2
                if lo_a > 0.0 and dot > math.cos(lo_a) + 1e-7:
                    a0, a_soft = 0.0, 0.0
                elif hi_a < PI and dot < math.cos(hi_a) - 1e-7:
                    a0, a_soft = 1.0, 1.0
                else:
                    d0 = wrap(math.atan2(dy, dx) - pg[kg])
                    h0 = hR[kg] if d0 > 0 else hL[kg]
                    a0 = (abs(d0) - h0) * R0 / 2.0
                    a0 = 0.0 if a0 < 0 else (1.0 if a0 > 1 else a0)
                    a_soft = (abs(d0) - h0) / 0.35 + 0.5
                    a_soft = 0.0 if a_soft < 0 else (1.0 if a_soft > 1 else a_soft)
                if a_soft > 0.0:
                    outer = 1.0 if dr >= 0 else bell(dr * dr / 81.0, lut)
                    gn = (bell(dr * dr / 20.25, lut) * a0 + (0.42 * bell(dr * dr / 484.0, lut) + 0.12 * bell(dr * dr / 4900.0, lut)) * a_soft * outer) * glow
                    r += gn * (0.30 * c_now[0] + 0.70)
                    g += gn * (0.30 * c_now[1] + 0.70)
                    b += gn * (0.30 * c_now[2] + 0.70)
            for j in range(n_rip):
                ddx, ddy = (x + 0.5) - rip[j, 0], (y + 0.5) - rip[j, 1]
                a = (math.sqrt(ddx * ddx + ddy * ddy) - 1100.0 * rip[j, 2]) / 16.0
                if a * a < GMAX:
                    e = bell(a * a, lut) * rip[j, 3] * (0.25 + ring)
                    r += e * (0.3 * c_now[0] + 0.7)
                    g += e * (0.3 * c_now[1] + 0.7)
                    b += e * (0.3 * c_now[2] + 0.7)
            if done:
                r += flash
                g += flash
                b += flash
                ws = 0.0
                for j in range(n_wave):
                    a = (R - wave[j, 0]) / wave[j, 1]
                    ws += bell(a * a, lut) * wave[j, 2]
                rim = bell(dr * dr / 16.0, lut) * rim_a
                if dr > 0:
                    rim += bell(dr * dr / 3600.0, lut) * rim_b + bell(dr * dr / 67600.0, lut) * rim_c
                else:
                    rim += bell(dr * dr / 100.0, lut) * rim_b
                ws *= keep
                rim *= keep
                r += ws * (0.55 * c_now[0] + 0.45) + rim * (0.45 * c_now[0] + 0.55)
                g += ws * (0.55 * c_now[1] + 0.45) + rim * (0.45 * c_now[1] + 0.55)
                b += ws * (0.55 * c_now[2] + 0.45) + rim * (0.45 * c_now[2] + 0.55)
            img[y, x, 0] = r
            img[y, x, 1] = g
            img[y, x, 2] = b
@njit(cache=True, parallel=True)
def box_down(img, small):
    pass
    h, w = small.shape[0], small.shape[1]
    for y in prange(h):
        for x in range(w):
            for c in range(3):
                acc = 0
                for yy in range(8):
                    for xx in range(8):
                        v = img[y * 8 + yy, x * 8 + xx, c]
                        if v > 0.0:
                            acc += 255 if v >= 1.0 else int(v * 255.0)
                small[y, x, c] = math.floor(acc / 64.0 + 0.5) / 255.0
@njit(cache=True, parallel=True)
def finish1(img, bloom, hal_s, k_bloom, hal, roll):
    pass
    H, W = img.shape[0], img.shape[1]
    h, w = bloom.shape[0], bloom.shape[1]
    for y in prange(H):
        sy = (y + 0.5) / 8.0 - 0.5
        y0 = int(math.floor(sy))
        fy = sy - y0
        y1 = y0 + 1
        y0 = 0 if y0 < 0 else (h - 1 if y0 > h - 1 else y0)
        y1 = 0 if y1 < 0 else (h - 1 if y1 > h - 1 else y1)
        for x in range(W):
            sx = (x + 0.5) / 8.0 - 0.5
            x0 = int(math.floor(sx))
            fx = sx - x0
            x1 = x0 + 1
            x0 = 0 if x0 < 0 else (w - 1 if x0 > w - 1 else x0)
            x1 = 0 if x1 < 0 else (w - 1 if x1 > w - 1 else x1)
            w00, w01, w10, w11 = (1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy
            hv = hal_s[y0, x0] * w00 + hal_s[y0, x1] * w01 + hal_s[y1, x0] * w10 + hal_s[y1, x1] * w11
            for c in range(3):
                bv = bloom[y0, x0, c] * w00 + bloom[y0, x1, c] * w01 + bloom[y1, x0, c] * w10 + bloom[y1, x1, c] * w11
                v = img[y, x, c] + bv * k_bloom + hv * hal[c]
                if v > 0.7:
                    if v >= RMAX:
                        v = 1.0
                    else:
                        t = (v - 0.7) * RK
                        i = int(t)
                        v = roll[i] + (roll[i + 1] - roll[i]) * (t - i)
                img[y, x, c] = v
@njit(cache=True, parallel=True)
def finish2(img, vign, grain, fade, tmp, out, a_red, a_blue):
    pass
    H, W = img.shape[0], img.shape[1]
    for y in prange(H):
        for x in range(W):
            vg = vign[y, x]
            green = img[y, x, 1] * vg * 2.0
            green = 0.0 if green < 0 else (1.0 if green > 1 else green)
            gr = grain[y // 2, x // 2] * 0.022 * (0.35 + 0.65 * green)
            for c in range(3):
                v = (img[y, x, c] * vg + gr) * fade
                v = 0.0 if v < 0 else (1.0 if v > 1 else v)
                tmp[y, x, c] = np.uint8(v * 255.0 + 0.5)
    for y in prange(H):
        for x in range(W):
            out[y, x, 1] = tmp[y, x, 1]
        for c in (0, 2):
            a = a_red if c == 0 else a_blue
            yin = a * (y + 0.5) + (1 - a) * H / 2
            for x in range(W):
                xin = a * (x + 0.5) + (1 - a) * W / 2
                if xin < 0.0 or xin >= W or yin < 0.0 or yin >= H:
                    out[y, x, c] = 0
                    continue
                sx, sy = xin - 0.5, yin - 0.5
                x0, y0 = int(math.floor(sx)), int(math.floor(sy))
                fx, fy = sx - x0, sy - y0
                x1, y1 = x0 + 1, y0 + 1
                x0 = 0 if x0 < 0 else (W - 1 if x0 > W - 1 else x0)
                x1 = 0 if x1 < 0 else (W - 1 if x1 > W - 1 else x1)
                y0 = 0 if y0 < 0 else (H - 1 if y0 > H - 1 else y0)
                y1 = 0 if y1 < 0 else (H - 1 if y1 > H - 1 else y1)
                top = tmp[y0, x0, c] + (float(tmp[y0, x1, c]) - tmp[y0, x0, c]) * fx
                bot = tmp[y1, x0, c] + (float(tmp[y1, x1, c]) - tmp[y1, x0, c]) * fx
                out[y, x, c] = np.uint8(top + (bot - top) * fy)
