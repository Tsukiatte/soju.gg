"""Glue between the ring studio page and the real engine (engine/sim.py), which runs in the browser on Pyodide.
The page hands over the beat grid and the settings as JSON and gets back the simulated reel as flat arrays."""
import json

import numpy as np

import sim
import song as songmod


def _f32(a):
    return np.ascontiguousarray(np.asarray(a, dtype=np.float32).reshape(-1))


def auto_plan(song_json, params_json):
    """The engine's own timetable for this grid: [[beat, beats, rings per frame], ...]."""
    params = json.loads(params_json)
    params.pop('plan', None)
    p = sim.Params(**params)
    grid = songmod.Grid(json.loads(song_json))
    return json.dumps([[int(b), int(n), int(r)] for b, n, r in sim.timetable(p, grid)])


def run(song_json, params_json):
    song = json.loads(song_json)
    p = sim.Params(**json.loads(params_json))
    s = sim.simulate(p, song)
    info = sim.summary(p, s)
    beats = s['grid'].beats
    esc = np.flatnonzero(s['escape'])
    cat = np.flatnonzero(s['catch'])
    info['escape_ms'] = [round(float(np.min(np.abs(beats - e / p.fps))) * 1000, 1) for e in esc]
    info['escape_frames'] = [int(e) for e in esc]
    info['catch_frames'] = [int(c) for c in cat]
    info['finish_f'] = None if s['finish_f'] is None else int(s['finish_f'])
    info['frames'] = int(len(s['k']))
    info['fps'] = p.fps
    info['geom'] = dict(cx=p.cx, cy=p.cy, R0=p.R0, pitch=p.pitch, ball_r=p.ball_r)
    info['plan_rows'] = [[int(b), int(n), int(r)] for b, n, r in s['plan']]
    info['grid_step'] = float(s['grid_step'])
    return dict(info=json.dumps(info), x=_f32(s['x']), y=_f32(s['y']), k=_f32(s['k']), phi=_f32(s['phi']),
                glow=_f32(s['glow']), out=_f32(s['out']), centre=_f32(s['centre']), hL=_f32(s['hL']), hR=_f32(s['hR']),
                parts=_f32(s['parts']), impacts=_f32(s['impacts']), bounce_t=_f32(s['bounce_t']), shot=_f32(s['shot']))
