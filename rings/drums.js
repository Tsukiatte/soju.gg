/* Drum hits from decoded audio, in the browser. A port of engine/song.py drums() (librosa 0.11):
   centred STFT (n_fft 1024, hop 128, periodic Hann, zero padding as librosa's pad_mode 'constant'),
   HPSS soft mask (kernel 31x31, margin 3, power 2; scipy median_filter mode 'reflect'),
   log1p(30 P) spectral flux in 30-150 Hz / 150-4000 Hz / >= 6 kHz, 99th-percentile normalisation,
   weights [1, 0.9, 0.45], librosa.util.peak_pick(6, 6, 24, 24, 0.25, 8), parabolic sub-frame peak,
   then times moved n_fft / (2 sr) + 10 ms later.

   RingDrums.detect(y, sr, onProgress) -> Promise<[[time s, strength 0-1, kind], ...]>
     y: mono Float32Array (22050 Hz), times are relative to y[0]; kind 0 kick/bass, 1 snare/clap, 2 hat.
   Works in a window or a worker (no DOM). The spectrogram is processed in chunks of frames, so memory
   stays a few MB for any song length.

   RingEvents.detect(y, sr, onProgress) -> Promise<{kick, snare, hat, drums, bass, vocals, other}>: per-instrument
   onsets for previews, from the same pass (see the RingEvents section below). */
(function (root) {
  'use strict';

  var N_FFT = 1024;
  var NB = N_FFT / 2 + 1;            // 513 frequency bins
  var HOP = 128;
  var K = 31;                        // HPSS kernel (harmonic along time, percussive along frequency)
  var R = (K - 1) / 2;               // 15
  var MARGIN = 3.0;
  var TINY = 1.1754943508222875e-38; // np.finfo(float32).tiny, softmask's "both are zero" cut
  var WEIGHT = [1.0, 0.9, 0.45];
  var PRE_MAX = 6, POST_MAX = 6, PRE_AVG = 24, POST_AVG = 24, DELTA = 0.25, WAIT = 8;
  var DRUM_CAL = 0.010;              // s, measured on "Clarity" (song.py)
  var CHUNK = 2048;                  // output frames per chunk
  var YIELD_MS = 25;

  // ---- FFT (radix 2, complex, size N_FFT); two real frames per transform ----
  var LOG2 = 10;
  var rev = new Uint16Array(N_FFT);
  for (var i = 0; i < N_FFT; i++) {
    var r = 0;
    for (var b = 0; b < LOG2; b++) r |= ((i >> b) & 1) << (LOG2 - 1 - b);
    rev[i] = r;
  }
  var cosT = new Float64Array(N_FFT / 2), sinT = new Float64Array(N_FFT / 2);
  for (i = 0; i < N_FFT / 2; i++) {
    cosT[i] = Math.cos(2 * Math.PI * i / N_FFT);
    sinT[i] = -Math.sin(2 * Math.PI * i / N_FFT);
  }
  var hann = new Float64Array(N_FFT);  // scipy.signal.get_window('hann', N, fftbins=True)
  for (i = 0; i < N_FFT; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N_FFT);

  function fft(re, im) {
    var n = N_FFT, i, j, t;
    for (i = 0; i < n; i++) {
      j = rev[i];
      if (j > i) { t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (var size = 2; size <= n; size <<= 1) {
      var half = size >> 1, step = n / size;
      for (var start = 0; start < n; start += size) {
        for (var k = 0, w = 0; k < half; k++, w += step) {
          var a = start + k, c = a + half;
          var wr = cosT[w], wi = sinT[w];
          var xr = re[c] * wr - im[c] * wi, xi = re[c] * wi + im[c] * wr;
          re[c] = re[a] - xr; im[c] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }

  // |STFT| of frames fa and fb (fb < 0: none) into rows ra, rb of S (Float32Array, NB per row)
  var zr = new Float64Array(N_FFT), zi = new Float64Array(N_FFT);
  function frames2(y, fa, fb, S, ra, rb) {
    var n0a = fa * HOP - N_FFT / 2, n0b = fb * HOP - N_FFT / 2, len = y.length, n, s;
    for (n = 0; n < N_FFT; n++) {
      s = n0a + n;
      zr[n] = (s >= 0 && s < len) ? y[s] * hann[n] : 0;
      s = n0b + n;
      zi[n] = (fb >= 0 && s >= 0 && s < len) ? y[s] * hann[n] : 0;
    }
    fft(zr, zi);
    var oa = ra * NB, ob = rb * NB;
    for (var k = 0; k < NB; k++) {
      var m = (N_FFT - k) & (N_FFT - 1);
      var ar = 0.5 * (zr[k] + zr[m]), ai = 0.5 * (zi[k] - zi[m]);
      S[oa + k] = Math.sqrt(ar * ar + ai * ai);
      if (fb >= 0) {
        var br = 0.5 * (zi[k] + zi[m]), bi = -0.5 * (zr[k] - zr[m]);
        S[ob + k] = Math.sqrt(br * br + bi * bi);
      }
    }
  }

  // ---- sliding median of 31: a sorted window w[o .. o+30] plus a +Infinity sentinel at w[o+31] ----
  var WS = 32;                         // window stride
  function winInit(w, o) {             // insertion sort of w[o .. o+30], then the sentinel
    for (var i = 1; i < K; i++) {
      var v = w[o + i], j = i - 1;
      while (j >= 0 && w[o + j] > v) { w[o + j + 1] = w[o + j]; j--; }
      w[o + j + 1] = v;
    }
    w[o + K] = Infinity;
  }
  function winReplace(w, o, old, nw) { // remove one copy of old (present), insert nw; keeps w sorted
    var p = o;                         // branchless lower bound of old over 32 slots
    p += (w[p + 15] < old) << 4; p += (w[p + 7] < old) << 3; p += (w[p + 3] < old) << 2;
    p += (w[p + 1] < old) << 1; p += (w[p] < old) | 0;
    if (nw > old) { while (w[p + 1] < nw) { w[p] = w[p + 1]; p++; } }      // sentinel stops it
    else { while (p > o && w[p - 1] > nw) { w[p] = w[p - 1]; p--; } }
    w[p] = nw;
  }
  function reflect(j, n) {             // scipy.ndimage mode 'reflect': d c b a | a b c d | d c b a
    while (j < 0 || j >= n) j = j < 0 ? -j - 1 : 2 * n - 1 - j;
    return j;
  }

  function percentile(arr, q) {        // numpy default ('linear')
    var a = Float64Array.from(arr).sort(), n = a.length;
    if (!n) return 0;
    var idx = q / 100 * (n - 1), lo = Math.floor(idx), t = idx - lo;
    if (lo + 1 >= n) return a[n - 1];
    var x = a[lo], z = a[lo + 1];
    return t >= 0.5 ? z - (z - x) * (1 - t) : x + (z - x) * t;
  }

  // librosa.util.peak_pick (numba kernel), on Float64Array x
  function peakPick(x) {
    var n = x.length, out = [], i, m, s;
    if (!n) return out;
    m = -Infinity; for (i = 0; i < Math.min(POST_MAX, n); i++) if (x[i] > m) m = x[i];
    s = 0; for (i = 0; i < Math.min(POST_AVG, n); i++) s += x[i];
    var p0 = x[0] >= m && x[0] >= s / Math.min(POST_AVG, n) + DELTA;
    if (p0) out.push(0);
    var k = p0 ? WAIT + 1 : 1;
    while (k < n) {
      var a = Math.max(0, k - PRE_MAX), b = Math.min(k + POST_MAX, n);
      m = -Infinity; for (i = a; i < b; i++) if (x[i] > m) m = x[i];
      if (x[k] !== m) { k++; continue; }
      a = Math.max(0, k - PRE_AVG); b = Math.min(k + POST_AVG, n);
      s = 0; for (i = a; i < b; i++) s += x[i];
      if (!(x[k] >= s / (b - a) + DELTA)) { k++; continue; }
      out.push(k);
      k += WAIT + 1;
    }
    return out;
  }

  // The hot loops live in small synchronous functions (V8 optimises these far better than code inside
  // the async detect()).
  function stftRows(y, nFrames, c0, nRows, S) {
    for (var i = 0; i < nRows; i += 2) {
      var fa = reflect(c0 - R + i, nFrames);
      var fb = i + 1 < nRows ? reflect(c0 - R + i + 1, nFrames) : -1;
      frames2(y, fa, fb, S, i, i + 1);
    }
  }

  var extIdx = new Int32Array(NB + 2 * R);   // bin index of position j - R, reflected
  for (i = 0; i < NB + 2 * R; i++) extIdx[i] = reflect(i - R, NB);

  // percussive median along frequency for output frames 0..nOut-1 (S row t + R), only for the bins in
  // runs ([k0, k1) pairs of bins that feed a band)
  var pwin = new Float32Array(WS);
  function percRows(S, Pm, nOut, runs) {
    for (var t = 0; t < nOut; t++) {
      var o = (t + R) * NB, po = t * NB;
      for (var r = 0; r < runs.length; r++) {
        var k0 = runs[r][0], k1 = runs[r][1], j, k;
        for (j = 0; j < K; j++) pwin[j] = S[o + extIdx[k0 + j]];
        winInit(pwin, 0);
        Pm[po + k0] = pwin[R];
        for (k = k0 + 1; k < k1; k++) {
          winReplace(pwin, 0, S[o + extIdx[k - 1]], S[o + extIdx[k + K - 1]]);
          Pm[po + k] = pwin[R];
        }
      }
    }
  }

  // harmonic median along time for bins k0..k1-1, soft mask, log flux added into the band envelopes.
  // GROUP neighbouring bins walk the frames together so each S row is read from one cache line.
  var GROUP = 16;
  var gwin = new Float32Array(GROUP * WS);
  function harmBins(S, Pm, nOut, c0, k0, k1, bandOf, env, prevP) {
    var g, j, t, k, n = k1 - k0;
    for (g = 0; g < n; g++) {
      for (j = 0; j < K; j++) gwin[g * WS + j] = S[j * NB + k0 + g];
      winInit(gwin, g * WS);
    }
    for (t = 0; t < nOut; t++) {
      var tf = c0 + t, ro = (t - 1) * NB, ri = (t + 2 * R) * NB, rc = (t + R) * NB, rp = t * NB;
      for (g = 0; g < n; g++) {
        k = k0 + g;
        var w0 = g * WS;
        if (t > 0) winReplace(gwin, w0, S[ro + k], S[ri + k]);
        var hm = Math.fround(gwin[w0 + R] * MARGIN);
        var pm = Pm[rp + k];
        var p = 0;
        if (pm >= TINY || hm >= TINY) {        // softmask power 2 (squares of float32 values cannot underflow a double)
          var a = pm * pm;
          p = S[rc + k] * a / (a + hm * hm);
        }
        // flux max(0, log1p(30 p) - log1p(30 p_prev)) = log1p(30 (p - p_prev) / (1 + 30 p_prev)) when p > p_prev
        var pp = prevP[k];
        if (p > pp && tf > 0) env[bandOf[k]][tf] += Math.log1p(30 * (p - pp) / (1 + 30 * pp));
        prevP[k] = p;
      }
    }
  }
  // harmBins plus the harmonic part H = S * mask_H, mask_H = h^2 / (h^2 + (hmargin p)^2) (h, p: the two
  // medians), written into Hc (row t, column k - hk0). Used by RingEvents only; the drum flux is the same code.
  // Also adds p^2 of the percussive part into pe[pbOf[k]] (the kick / snare / hat level bands).
  function harmBinsEv(S, Pm, nOut, c0, k0, k1, bandOf, env, prevP, Hc, hk0, hk1, nh, hmargin, pbOf, pe) {
    var g, j, t, k, n = k1 - k0;
    for (g = 0; g < n; g++) {
      for (j = 0; j < K; j++) gwin[g * WS + j] = S[j * NB + k0 + g];
      winInit(gwin, g * WS);
    }
    for (t = 0; t < nOut; t++) {
      var tf = c0 + t, ro = (t - 1) * NB, ri = (t + 2 * R) * NB, rc = (t + R) * NB, rp = t * NB, ho = t * nh - hk0;
      for (g = 0; g < n; g++) {
        k = k0 + g;
        var w0 = g * WS;
        if (t > 0) winReplace(gwin, w0, S[ro + k], S[ri + k]);
        var hmed = gwin[w0 + R];
        var hm = Math.fround(hmed * MARGIN);
        var pm = Pm[rp + k];
        var p = 0;
        if (pm >= TINY || hm >= TINY) {
          var a = pm * pm;
          p = S[rc + k] * a / (a + hm * hm);
        }
        var pp = prevP[k];
        if (p > pp && tf > 0) env[bandOf[k]][tf] += Math.log1p(30 * (p - pp) / (1 + 30 * pp));
        prevP[k] = p;
        if (pbOf[k] >= 0) pe[pbOf[k]][tf] += p * p;
        if (k < hk1) {
          var hh = hmed * hmed, pq = pm * hmargin;
          pq *= pq;
          Hc[ho + k] = hh + pq > 0 ? S[rc + k] * hh / (hh + pq) : 0;
        }
      }
    }
  }

  function now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

  async function detect(y, sr, onProgress) {
    var a = await analyse(y, sr || 22050, onProgress, null);
    var out = pickDrums(a.env, a.nFrames, sr || 22050);
    if (onProgress) { try { onProgress(1); } catch (e2) { /* ignore */ } }
    return out;
  }

  // One pass over the song: STFT, HPSS, the three drum band envelopes; with harm (RingEvents) also the
  // harmonic part of 30-4000 Hz, handed to harm.frames(Hc, nOut, c0) chunk by chunk.
  async function analyse(y, sr, onProgress, harm) {
    var nFrames = 1 + Math.floor(y.length / HOP);
    var bandOf = new Int8Array(NB), k;
    for (k = 0; k < NB; k++) {
      var f = k * sr / N_FFT;
      bandOf[k] = (f >= 30 && f < 150) ? 0 : (f >= 150 && f < 4000) ? 1 : (f >= 6000) ? 2 : -1;
    }
    var spans = [];                            // runs of up to GROUP neighbouring bins inside a band
    for (k = 0; k < NB; k++) {
      if (bandOf[k] < 0) continue;
      var last_ = spans.length ? spans[spans.length - 1] : null;
      if (last_ && last_[1] === k && k - last_[0] < GROUP) last_[1] = k + 1; else spans.push([k, k + 1]);
    }
    var runs = [];                             // contiguous runs of band bins (for the percussive median)
    for (k = 0; k < NB; k++) {
      if (bandOf[k] < 0) continue;
      if (runs.length && runs[runs.length - 1][1] === k) runs[runs.length - 1][1] = k + 1; else runs.push([k, k + 1]);
    }
    var env = [new Float64Array(nFrames), new Float64Array(nFrames), new Float64Array(nFrames)];
    var prevP = new Float64Array(NB);           // P of the previous frame, per bin
    var rowsMax = CHUNK + 2 * R;
    var S = new Float32Array(rowsMax * NB);    // |STFT|, row i = frame reflect(c0 - R + i)
    var Pm = new Float32Array(CHUNK * NB);     // percussive median (along frequency)
    var last = now();
    async function breathe(frac) {
      if (now() - last > YIELD_MS) {
        if (onProgress) { try { onProgress(frac); } catch (e) { /* caller's problem */ } }
        await new Promise(function (r) { setTimeout(r); });
        last = now();
      }
    }

    for (var c0 = 0; c0 < nFrames; c0 += CHUNK) {
      var c1 = Math.min(nFrames, c0 + CHUNK), nOut = c1 - c0, nRows = nOut + 2 * R;
      stftRows(y, nFrames, c0, nRows, S);                       // 1. |STFT| rows
      await breathe((c0 + nOut * 0.2) / nFrames);
      percRows(S, Pm, nOut, runs);                               // 2. percussive median
      await breathe((c0 + nOut * 0.4) / nFrames);
      for (var s = 0; s < spans.length; s++) {                   // 3. harmonic median, mask, flux
        if (harm) {
          harmBinsEv(S, Pm, nOut, c0, spans[s][0], spans[s][1], bandOf, env, prevP, harm.Hc, harm.k0, harm.k1, harm.nh,
                     harm.hmargin, harm.pbOf, harm.pe);
        } else {
          harmBins(S, Pm, nOut, c0, spans[s][0], spans[s][1], bandOf, env, prevP);
        }
        await breathe((c0 + nOut * (0.4 + 0.6 * (s + 1) / spans.length)) / nFrames);
      }
      if (harm) harm.frames(harm.Hc, nOut, c0);
    }
    return { env: env, nFrames: nFrames };
  }

  function pickDrums(env, nFrames, sr) {
    var t;

    // 4. normalise, weight, pick peaks
    var b;
    for (b = 0; b < 3; b++) {
      var q = percentile(env[b], 99) + 1e-9;
      for (t = 0; t < nFrames; t++) env[b][t] /= q;
    }
    var total = new Float64Array(nFrames);
    for (t = 0; t < nFrames; t++) total[t] = WEIGHT[0] * env[0][t] + WEIGHT[1] * env[1][t] + WEIGHT[2] * env[2][t];
    var qt = percentile(total, 99) + 1e-9;
    for (t = 0; t < nFrames; t++) total[t] /= qt;
    var pk = peakPick(total);
    var late = N_FFT / (2 * sr) + DRUM_CAL, out = [];
    for (var n = 0; n < pk.length; n++) {
      var ix = pk[n], dd = 0;
      if (ix > 0 && ix < nFrames - 1) {
        var A = total[ix - 1], B = total[ix], C = total[ix + 1], den = A - 2 * B + C;
        dd = den !== 0 ? 0.5 * (A - C) / den : 0;
      }
      var kind = 0, best = -Infinity;
      for (b = 0; b < 3; b++) { var v = env[b][ix] * WEIGHT[b]; if (v > best) { best = v; kind = b; } }
      out.push([Math.round(((ix + dd) * HOP / sr + late) * 1e4) / 1e4,
                Math.round(Math.min(1, total[ix]) * 1e3) / 1e3, kind]);
    }
    return out;
  }

  root.RingDrums = { detect: detect };

  // ======================= RingEvents: per-instrument onsets =======================
  /* RingEvents.detect(y, sr, onProgress) -> Promise<{kick, snare, hat, drums, bass, vocals, other}>
       each a sorted list of [time s (relative to y[0]), strength 0-1]; times use the drum convention
       (frame time + n_fft / 2 / sr + 10 ms).
     One pass shared with the drum detector (same STFT and HPSS), so it costs about as much as RingDrums.detect:
       drums  exactly RingDrums.detect's hits;
       kick / snare / hat  the hits that are a real attack in that drum's band (a hit can be both kick and hat);
       bass   changes of the harmonic 30-500 Hz spectrum (a new note changes its shape; a held or re-pumped note
              does not), timed on the steepest rise of the harmonic 30-250 Hz level;
       vocals onsets of the harmonic 1-4 kHz part (formants and presence of a voice) whose level jumps;
       other  onsets of the harmonic 250-4000 Hz part whose 250-1000 Hz level jumps (chords, synth notes),
              not already a vocal onset.
     There is no source separation: vocals and other are guesses from where in the spectrum an onset rises.
     Tuned on "Clarity" against Demucs-stem events (engine/stems.py); params may be changed before a call. */
  var P = {
    hmargin: 1,     // harmonic soft mask h^2 / (h^2 + (hmargin p)^2) (h, p: the HPSS medians)
    gain: 30,       // harmonic flux on log1p(gain H), as the drum flux
    lag: 2,         // frames between the compared harmonic spectra (2 x 5.8 ms)
    kick: { rise: 20 },          // dB jump of the percussive 30-150 Hz level at the hit
    snare: { flux: 1 },          // the hit's 150-4000 Hz drum flux, in units of its 99th percentile
    hat: { rise: 12 },           // dB jump of the percussive >= 7 kHz level, and at least the jump of the other two
    bass: { change: 0.1, gap: 0.08, floorDb: -20, shift: -0.01 },   // 1 - cosine between the 30-500 Hz spectra 70 ms before / after
    vocals: { delta: 0.2, gap: 0.09, rise: 2, floorDb: -30, shift: -0.02 },
    other: { delta: 0.2, gap: 0.06, rise: 1, floorDb: -30, apart: 0.01, shift: 0 }
  };
  var LAGMAX = 8;
  var SIDE = 2, SPAN = 12;      // bass: spectra averaged over frames [i + SIDE, i + SIDE + SPAN) and the mirror before
  var LOW_HZ = 500, BASS_HZ = 250, VOX_HZ = 1000, TOP_HZ = 4000;

  function peakPickP(x, preMax, postMax, preAvg, postAvg, delta, wait) {   // librosa.util.peak_pick
    var n = x.length, out = [], i, m, s, a, b;
    if (!n) return out;
    m = -Infinity; for (i = 0; i < Math.min(postMax, n); i++) if (x[i] > m) m = x[i];
    s = 0; for (i = 0; i < Math.min(postAvg, n); i++) s += x[i];
    var p0 = x[0] >= m && x[0] >= s / Math.min(postAvg, n) + delta;
    if (p0) out.push(0);
    var k = p0 ? wait + 1 : 1;
    while (k < n) {
      a = Math.max(0, k - preMax); b = Math.min(k + postMax, n);
      m = -Infinity; for (i = a; i < b; i++) if (x[i] > m) m = x[i];
      if (x[k] !== m) { k++; continue; }
      a = Math.max(0, k - preAvg); b = Math.min(k + postAvg, n);
      s = 0; for (i = a; i < b; i++) s += x[i];
      if (!(x[k] >= s / (b - a) + delta)) { k++; continue; }
      out.push(k);
      k += wait + 1;
    }
    return out;
  }

  function dbOf(e) {
    var o = new Float64Array(e.length);
    for (var i = 0; i < e.length; i++) o[i] = 10 * Math.log10(e[i] + 1e-10);
    return o;
  }
  // level after an onset at frame ix (max of frames ix-1 .. ix+6, -6..+35 ms) and its jump over the mean of
  // frames ix-11 .. ix-2 (-64..-12 ms)
  function after(db, ix) {
    var m = -Infinity;
    for (var i = Math.max(0, ix - 1); i <= Math.min(db.length - 1, ix + 6); i++) if (db[i] > m) m = db[i];
    return m;
  }
  function rise(db, ix) {
    var s = 0, n = 0;
    for (var i = Math.max(0, ix - 11); i <= ix - 2; i++) { s += db[i]; n++; }
    return n ? after(db, ix) - s / n : 0;
  }
  function frac(x, ix) {         // parabolic peak offset, as the drums
    if (ix <= 0 || ix >= x.length - 1) return 0;
    var A = x[ix - 1], B = x[ix], C = x[ix + 1], den = A - 2 * B + C;
    return den !== 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (A - C) / den)) : 0;
  }
  function norm99(x) {
    var q = percentile(x, 99) + 1e-9, o = new Float64Array(x.length);
    for (var i = 0; i < x.length; i++) o[i] = x[i] / q;
    return o;
  }
  function r3(v) { return Math.round(Math.min(1, Math.max(0, v)) * 1e3) / 1e3; }
  function r4(v) { return Math.round(v * 1e4) / 1e4; }

  async function detectEvents(y, sr, onProgress) {
    sr = sr || 22050;
    var nFrames = 1 + Math.floor(y.length / HOP), k, i, t, c;
    var k0 = Math.ceil(30 * N_FFT / sr), k1 = Math.ceil(TOP_HZ * N_FFT / sr);   // harmonic bins = drum bands 0-1
    var kb = Math.ceil(BASS_HZ * N_FFT / sr), kv = Math.ceil(VOX_HZ * N_FFT / sr);
    var nh = k1 - k0, nl = Math.ceil(LOW_HZ * N_FFT / sr) - k0;
    var lag = Math.max(1, Math.min(LAGMAX - 1, P.lag | 0)), gain = P.gain;
    var fB = new Float64Array(nFrames), fM = new Float64Array(nFrames), fV = new Float64Array(nFrames);   // flux
    var eB = new Float64Array(nFrames), eM = new Float64Array(nFrames), eV = new Float64Array(nFrames);   // energy
    var low = new Float32Array(nFrames * nl);      // sqrt(H) below 500 Hz, for the bass spectrum change
    var ring = new Float64Array(LAGMAX * nh);      // log1p(gain H) of the last LAGMAX frames

    function frames(Hc, nOut, c0) {                // per-frame features of one chunk of H
      for (var t = 0; t < nOut; t++) {
        var tf = c0 + t, ro = t * nh, rc = (tf % LAGMAX) * nh, rl = ((tf - lag + LAGMAX) % LAGMAX) * nh;
        var sb = 0, sm = 0, sv = 0, b2 = 0, m2 = 0, v2 = 0, j, lo = tf * nl;
        for (j = 0; j < nh; j++) {
          var h = Hc[ro + j], L = Math.log1p(gain * h), k = j + k0;
          var d = tf >= lag ? L - ring[rl + j] : 0;
          ring[rc + j] = L;
          if (j < nl) low[lo + j] = Math.sqrt(h);
          if (k < kb) { if (d > 0) sb += d; b2 += h * h; }
          else {
            if (d > 0) sm += d;
            m2 += h * h;
            if (k >= kv) { v2 += h * h; if (d > 0) sv += d; }
          }
        }
        fB[tf] = sb; fM[tf] = sm; fV[tf] = sv; eB[tf] = b2; eM[tf] = m2; eV[tf] = v2;
      }
    }

    var pbOf = new Int8Array(NB), pe = [new Float64Array(nFrames), new Float64Array(nFrames), new Float64Array(nFrames)];
    for (k = 0; k < NB; k++) {                     // percussive level bands: kick body, snare crack, hat
      var fk = k * sr / N_FFT;
      pbOf[k] = (fk >= 30 && fk < 150) ? 0 : (fk >= 1000 && fk < 4000) ? 1 : (fk >= 7000) ? 2 : -1;
    }
    var harm = { k0: k0, k1: k1, nh: nh, hmargin: P.hmargin, Hc: new Float32Array(CHUNK * nh), frames: frames,
                 pbOf: pbOf, pe: pe };
    var a = await analyse(y, sr, onProgress ? function (fr) { onProgress(0.97 * fr); } : null, harm);
    var hits = pickDrums(a.env, a.nFrames, sr), env = a.env;      // env: normalised by pickDrums
    var late = N_FFT / (2 * sr) + DRUM_CAL, fps = sr / HOP;
    var res = { kick: [], snare: [], hat: [], drums: [], bass: [], vocals: [], other: [] };

    // drums
    var pdb = [dbOf(pe[0]), dbOf(pe[1]), dbOf(pe[2])];
    for (i = 0; i < hits.length; i++) {
      var hit = [hits[i][0], hits[i][1]], ix = Math.max(0, Math.min(nFrames - 1, Math.round((hits[i][0] - late) * fps)));
      res.drums.push(hit);
      var rk = rise(pdb[0], ix), rs = rise(pdb[1], ix), rh = rise(pdb[2], ix);
      if (rk >= P.kick.rise) res.kick.push(hit);
      var es = 0;
      for (t = Math.max(0, ix - 1); t <= Math.min(nFrames - 1, ix + 1); t++) if (env[1][t] > es) es = env[1][t];
      if (es >= P.snare.flux) res.snare.push(hit);
      if (rh >= P.hat.rise && rh >= rk && rh >= rs) res.hat.push(hit);
    }
    await new Promise(function (r) { setTimeout(r); });

    // bass: 1 - cosine of the mean 30-500 Hz spectra just after and just before each frame
    var bq = P.bass, csum = new Float64Array((nFrames + 1) * nl), sc = new Float64Array(nFrames);
    for (t = 0; t < nFrames; t++) for (k = 0; k < nl; k++) csum[(t + 1) * nl + k] = csum[t * nl + k] + low[t * nl + k];
    for (t = 0; t < nFrames; t++) {
      var a0 = Math.min(nFrames, t + SIDE), a1 = Math.min(nFrames, t + SIDE + SPAN);
      var b0 = Math.max(0, t - SIDE - SPAN), b1 = Math.max(0, t - SIDE);
      if (a1 <= a0 || b1 <= b0) continue;
      var num = 0, na = 0, nb = 0;
      for (k = 0; k < nl; k++) {
        var u = csum[a1 * nl + k] - csum[a0 * nl + k], v = csum[b1 * nl + k] - csum[b0 * nl + k];
        num += u * v; na += u * u; nb += v * v;
      }
      sc[t] = 1 - num / (Math.sqrt(na * nb) + 1e-12);
    }
    var dbB = dbOf(eB), loudB = percentile(dbB, 95), xB = norm99(fB), scq = percentile(sc, 99) + 1e-9;
    var pk = peakPickP(sc, 6, 6, 24, 24, 0, Math.max(1, Math.round(bq.gap * fps)));
    for (i = 0; i < pk.length; i++) {
      c = pk[i];
      if (sc[c] < bq.change || after(dbB, c) - loudB < bq.floorDb) continue;
      var j = c, m = -Infinity;                    // time: the steepest low-level rise from 35 ms before to 17 after
      for (t = Math.max(0, c - 6); t <= Math.min(nFrames - 1, c + 3); t++) if (xB[t] > m) { m = xB[t]; j = t; }
      res.bass.push([r4((j + frac(xB, j)) / fps + late + bq.shift), r3(sc[c] / scq)]);
    }

    // vocals: 1-4 kHz harmonic onsets whose 1-4 kHz level jumps; other: 250-4000 Hz onsets whose 250-1000 Hz
    // level jumps, apart from the vocal onsets
    var dbM = dbOf(eM), loudM = percentile(dbM, 95), dbV = dbOf(eV), eL = new Float64Array(nFrames);
    for (t = 0; t < nFrames; t++) eL[t] = Math.max(0, eM[t] - eV[t]);
    var dbL = dbOf(eL), vq = P.vocals, oq = P.other, xV = norm99(fV), xM = norm99(fM);
    pk = peakPickP(xV, 6, 6, 24, 24, vq.delta, Math.max(1, Math.round(vq.gap * fps)));
    for (i = 0; i < pk.length; i++) {
      c = pk[i];
      if (after(dbM, c) - loudM < vq.floorDb || rise(dbV, c) < vq.rise) continue;
      res.vocals.push([r4((c + frac(xV, c)) / fps + late + vq.shift), r3(xV[c])]);
    }
    pk = peakPickP(xM, 6, 6, 24, 24, oq.delta, Math.max(1, Math.round(oq.gap * fps)));
    var vi = 0;
    for (i = 0; i < pk.length; i++) {
      c = pk[i];
      if (after(dbM, c) - loudM < oq.floorDb || rise(dbL, c) < oq.rise) continue;
      var tt = r4((c + frac(xM, c)) / fps + late + oq.shift);
      while (vi < res.vocals.length && res.vocals[vi][0] < tt - oq.apart) vi++;
      if (vi < res.vocals.length && Math.abs(res.vocals[vi][0] - tt) <= oq.apart) continue;
      res.other.push([tt, r3(xM[c])]);
    }
    for (var key in res) res[key].sort(function (p, q) { return p[0] - q[0]; });
    if (onProgress) { try { onProgress(1); } catch (e3) { /* ignore */ } }
    return res;
  }

  root.RingEvents = { detect: detectEvents, params: P };
})(typeof self !== 'undefined' ? self : this);
