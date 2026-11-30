# ringfall engine (soju.gg/rings render pack)
pass
import json
import re
import subprocess
import wave
import numpy as np
W, H = 1080, 1920
SW, SH = 135, 240
BAIT = re.compile(r"\b(send this|share this|share with|tag (a|your|someone|a friend)|comment ['\"“]?\w+['\"”]? (below|if|for|and)|"
                  r"like if|double tap|follow for|save this|repost this|drop a ['\"“]?\w+|dm (you|me))", re.I)
def probe(mp4):
    import shutil
    if not shutil.which('ffprobe'):
        err = subprocess.run(['ffmpeg', '-hide_banner', '-i', mp4], capture_output=True, text=True).stderr
        wh = re.search(r'Video:.*?(\d{2,5})x(\d{2,5})', err)
        hh, mm, ss = re.search(r'Duration: (\d+):(\d+):([\d.]+)', err).groups()
        return int(wh.group(1)), int(wh.group(2)), int(hh) * 3600 + int(mm) * 60 + float(ss)
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                          'stream=width,height,r_frame_rate:format=duration', '-of', 'json', mp4],
                         capture_output=True, text=True).stdout
    j = json.loads(out)
    st = j['streams'][0]
    return st['width'], st['height'], float(j['format']['duration'])
def gray_frames(mp4):
    p = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', mp4, '-vf', 'scale=%d:%d' % (SW, SH),
                        '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True)
    return np.frombuffer(p.stdout, np.uint8).reshape(-1, SH, SW).astype(np.float32)
def rgb_at(mp4, t):
    p = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-ss', str(t), '-i', mp4, '-frames:v', '1',
                        '-vf', 'scale=270:480', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True)
    return np.frombuffer(p.stdout, np.uint8).reshape(480, 270, 3).astype(np.float32) / 255
def hue_spread(img):
    mx, mn = img.max(2), img.min(2)
    sat = (mx - mn) / (mx + 1e-6)
    m = (sat > 0.25) & (mx > 0.15)
    if m.sum() < 50:
        return 0.0
    r, g, b = img[..., 0][m], img[..., 1][m], img[..., 2][m]
    hue = np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)
    c, s = np.cos(hue).mean(), np.sin(hue).mean()
    return float(np.degrees(np.sqrt(-2 * np.log(max(1e-9, np.hypot(c, s))))))
def loudness(path):
    err = subprocess.run(['ffmpeg', '-hide_banner', '-i', path, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    i = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', err)[-1])
    tp = float(re.findall(r'Peak:\s+(-?[\d.]+) dBFS', err)[-1])
    return i, tp
def audit(ep, reel, mp4, wav):
    w, h, D = probe(mp4)
    fr = gray_frames(mp4)
    fps = len(fr) / D
    step = np.abs(np.diff(fr, axis=0)).mean(axis=(1, 2))
    first_move = next((i / fps for i in range(1, len(fr)) if np.abs(fr[i] - fr[0]).mean() > 0.5), None)
    run = best = 0
    for s in step:
        run = run + 1 if s < 0.08 else 0
        best = max(best, run)
    seam = float(np.abs(fr[-1] - fr[0]).mean())
    typical = float(np.median(step))
    esc = np.flatnonzero(reel.s['escape'] > 0)
    first_burst = esc[0] / reel.p.fps if len(esc) else None
    final_run = (reel.s['finish_f'] - esc[-1]) / reel.p.fps if len(esc) else 0.0
    broke = reel.s['broke'][:reel.s['finish_f'] + 1]
    rate = (reel.N / ((broke > 0).sum() / reel.p.fps)) if (broke > 0).sum() else 0.0
    import sim as _sim
    beat_err = [float(np.min(np.abs(reel.grid.beats - e / reel.p.fps))) for e in esc]
    back = np.flatnonzero(reel.s['catch'] > 0)
    back_err = [float(np.min(np.abs(reel.grid.beats - c / reel.p.fps))) for c in back]
    ball_on_ring = _sim.overlaps(reel.p, reel.s)
    cam_v = np.diff(reel.cam[:reel.n_frames], axis=0) * reel.p.fps
    cam_jerk = float(np.abs(np.diff(cam_v, axis=0)).max()) if len(cam_v) > 1 else 0.0
    cam_max = float(np.abs(reel.cam[:reel.n_frames]).max())
    r0 = float(np.hypot(reel.s['x'][0], reel.s['y'][0]))
    hues = [hue_spread(rgb_at(mp4, t)) for t in (0.5, 5, 10, 18, 25, 33, 40, 48)]
    bright = float(np.median(fr[: int(40 * fps)].mean(axis=(1, 2))))
    with wave.open(wav) as wf:
        sr = wf.getframerate()
        a = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).astype(np.float32).reshape(-1, 2).mean(1) / 32768
    def db(t0, t1):
        x = a[int(t0 * sr):int(t1 * sr)]
        return float(20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9))
    per_s = [db(t, t + 1) for t in range(int(D))]
    lift, lift_at = max(((np.mean(per_s[i:i + 3]) - np.mean(per_s[max(0, i - 3):i]), i) for i in range(3, 20)))
    lufs, tp = loudness(mp4)
    cap = ep['caption']
    tags = re.findall(r'#\w+', cap)
    music = ep.get('music', {})
    cy0, cy1 = reel.p.cy - 62 - cam_max, reel.p.cy + 62 + cam_max
    r = dict(episode=ep['id'], size=[w, h], duration=round(D, 2), first_move_s=first_move, longest_still_s=round(best / fps, 2),
             first_escape_s=first_burst, escapes=int(len(esc)), final_run_s=round(float(final_run), 2), rings_per_s_while_out=round(float(rate), 1), song=reel.song['source'], bpm=reel.song['bpm'],
             worst_beat_error_ms=round(max(beat_err) * 1000, 1) if beat_err else None, ball_on_ring_frames=int(ball_on_ring),
             bounce_backs=int(len(back)), worst_bounce_back_error_ms=round(max(back_err) * 1000, 1) if back_err else None,
             escape_plan=' '.join('%.1fs:%db@%d' % (t_, r_, q_) for t_, (b_, r_, q_) in zip(reel.s['times'], reel.s['plan'])),
             camera_max_offset_px=round(cam_max, 1), camera_max_speed_change_px_s=round(cam_jerk, 1), rings=reel.N, hue_spread_deg=[round(x, 1) for x in hues], median_brightness=round(bright, 1),
             finish_s=round(reel.finish, 2), ending_s=round(D - reel.finish, 2),
             typical_step=round(typical, 3), first_half_second_dbfs=round(db(0, 0.5), 1), lift_db=round(float(lift), 1),
             lift_at_s=int(lift_at), lufs=lufs, true_peak=tp, hashtags=tags, bait=[m.group(0) for m in BAIT.finditer(cap)])
    c = {
        'F1_1080x1920': (w, h) == (W, H),
        'F2_length_45_to_63s': 45 <= D <= 63,
        'F3_frame0_full_rings_and_count': fr[0].mean() > 40 and reel.s['k'][0] == 0,
        'F4_moves_within_1s': first_move is not None and first_move <= 1.0,
        'F5_no_still_over_3s': best / fps <= 3.0,
        'F6_first_escape_1p8_to_3s': first_burst is not None and 1.8 <= first_burst <= 3.0,
        'F7_at_least_1500_rings': reel.N >= 1500,
        'F8_neighbouring_colours_no_rainbow': max(hues) < 60,
        'F9_not_dark': bright >= 45,
        'F10_counter_hits_0_ending_2p5s_or_less': reel.s['k'][-1] >= reel.N and (D - reel.finish <= 2.5 or (getattr(reel, 'loop', None) is not None and D - reel.finish <= 5.0)),
        'F11_final_run_3s_or_more': final_run >= 3.0,
        'F12_count_in_safe_zone': 0.14 * H <= cy0 and cy1 <= 0.65 * H,
        'F13_sound_from_0s': db(0, 0.5) > -35,
        'F14_kick_in_6dB_at_6_12s': lift >= 6 and 6 <= lift_at <= 12,
        'F15_loudness': -19 <= lufs <= -13 and tp <= -1.0,
        'F16_song_pick_and_backups': bool(music.get('pick', {}).get('title')) and (bool(music.get('baked')) or len(music.get('backups', [])) >= 2),
        'F18_mechanic_matches_reference': r0 < reel.p.R0 and 55 <= rate <= 125 and 4 <= len(esc) <= 30,
        'F19_escapes_on_the_beat': bool(beat_err) and max(beat_err) <= 0.035,
        'F20_ball_never_on_a_ring': ball_on_ring == 0,
        'F21_camera_eases': cam_jerk <= 40.0,
        'F17_caption_rules': 3 <= len(tags) <= 5 and not r['bait'] and len(cap) <= 2200 and music.get('pick', {}).get('artist', '~') in cap,
    }
    r['checks'] = {k: bool(v) for k, v in c.items()}
    r['failed'] = [k for k, v in r['checks'].items() if not v]
    r['pass'] = not r['failed']
    return r
