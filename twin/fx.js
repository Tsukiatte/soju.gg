// Canvas effects: the twin-rings hero and the confetti burst.
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GREEN = '#1ed760', PINK = '#ff4fa3', VIOLET = '#8b6cff', YELLOW = '#f5e94a';

export function heroRings(canvas) {
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, raf = 0, visible = true;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const BARS = 96;

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Two listeners. Same song (shared wave), slightly different rooms (own wave).
  function ring(cx, cy, r, t, color, seed) {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, r * 0.035);
    for (let i = 0; i < BARS; i++) {
      const a = (i / BARS) * Math.PI * 2;
      const shared = Math.sin(a * 3 + t * 1.6) * 0.5 + Math.sin(a * 7 - t * 2.3) * 0.3;
      const own = Math.sin(a * 5 + t * 0.9 + seed) * 0.2;
      const len = r * (0.16 + 0.22 * Math.abs(shared + own));
      const c = Math.cos(a), s = Math.sin(a);
      ctx.globalAlpha = 0.35 + 0.65 * Math.abs(shared);
      ctx.beginPath();
      ctx.moveTo(cx + c * r, cy + s * r);
      ctx.lineTo(cx + c * (r + len), cy + s * (r + len));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function frame(ms) {
    const t = ms / 1000;
    pointer.x += (pointer.tx - pointer.x) * 0.05;
    pointer.y += (pointer.ty - pointer.y) * 0.05;
    ctx.clearRect(0, 0, w, h);
    const wide = w > 820;
    const r = Math.min(w, h) * (wide ? 0.2 : 0.24);
    const cx = wide ? w * 0.74 : w * 0.5, cy = wide ? h * 0.5 : h * 0.24;
    // The rings drift apart and back together, never quite settling.
    const gap = r * (0.62 + 0.3 * Math.sin(t * 0.45));
    const px = pointer.x * 18, py = pointer.y * 18;

    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 3.2);
    glow.addColorStop(0, 'rgba(139,108,255,0.22)');
    glow.addColorStop(1, 'rgba(139,108,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'lighter';
    ring(cx - gap + px, cy - gap * 0.25 + py, r, t, GREEN, 0);
    ring(cx + gap - px, cy + gap * 0.25 - py, r, t, PINK, 1.7);
    ctx.globalCompositeOperation = 'source-over';
    if (!reduced && visible) raf = requestAnimationFrame(frame);
  }

  const start = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); };
  new ResizeObserver(() => { resize(); start(); }).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; if (visible) start(); });
  addEventListener('pointermove', (e) => { pointer.tx = e.clientX / innerWidth - 0.5; pointer.ty = e.clientY / innerHeight - 0.5; }, { passive: true });
  resize(); start();
}

export function confetti(canvas) {
  if (reduced) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const colors = [GREEN, PINK, VIOLET, YELLOW, '#ffffff'];
  const bits = Array.from({ length: 140 }, (_, i) => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9, v = 9 + Math.random() * 13;
    return { x: innerWidth / 2, y: innerHeight * 0.62, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 5 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[i % colors.length], round: i % 3 === 0 };
  });
  const t0 = performance.now();
  (function tick(now) {
    const life = (now - t0) / 2600;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (life >= 1) return;
    for (const b of bits) {
      b.vy += 0.38; b.vx *= 0.985; b.x += b.vx; b.y += b.vy; b.r += b.vr;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1 - life) * 2);
      ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.fillStyle = b.c;
      if (b.round) { ctx.beginPath(); ctx.arc(0, 0, b.s / 2, 0, 7); ctx.fill(); }
      else ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
      ctx.restore();
    }
    requestAnimationFrame(tick);
  })(t0);
}

/** Fade-and-rise for anything with .reveal as it scrolls into view. */
export function revealOnScroll(root = document) {
  const els = [...root.querySelectorAll('.reveal:not(.in)')];
  if (reduced) return els.forEach((el) => el.classList.add('in'));
  const io = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      e.target.style.transitionDelay = i * 70 + 'ms';
      e.target.classList.add('in');
      io.unobserve(e.target);
    });
  }, { threshold: 0.15 });
  els.forEach((el) => io.observe(el));
}

export function countUp(el, to, ms = 900) {
  if (reduced) { el.textContent = to; return; }
  const t0 = performance.now();
  (function tick(now) {
    const p = Math.min(1, (now - t0) / ms);
    el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(tick);
  })(t0);
}
