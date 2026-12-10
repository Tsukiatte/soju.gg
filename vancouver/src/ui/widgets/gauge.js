// Tachometer dial for the HUD: static SVG face (ticks, numbers, redline arc) + an HTML needle that
// is only ever moved with a CSS transform.
//   const tach = buildTach();  tach.el  tach.setScale(maxRpm, redline)  tach.setRpm(rpm)
// The 270 degree sweep starts at 7:30 (0 rpm) and ends at 4:30 (maxRpm).
import { h, svg, clear } from './dom.js';

const SWEEP = 270;
const START = -135; // CSS rotation of the needle at 0 rpm (0deg = straight up)
const NEEDLE_STEPS = 270;
const R_RED = 86;
const RAD = Math.PI / 180;

// Pre-built transform strings: moving the needle never allocates.
const NEEDLE_T = [];
for (let i = 0; i <= NEEDLE_STEPS; i++) NEEDLE_T.push('rotate(' + (START + (i * SWEEP) / NEEDLE_STEPS).toFixed(1) + 'deg)');

export function buildTach() {
  const red = svg('circle', { cx: 100, cy: 100, r: R_RED, class: 'tach-red', transform: 'rotate(135 100 100)' });
  const ticks = svg('g', { class: 'tach-ticks' });
  const labels = svg('g', { class: 'tach-labels' });
  const cap = svg('text', { x: 100, y: 163, class: 'tach-cap' });
  cap.textContent = 'RPM x1000';
  const face = svg('svg', { class: 'hud-tach-svg', viewBox: '0 0 200 200' },
    svg('circle', { cx: 100, cy: 100, r: 97, class: 'tach-rim' }),
    svg('circle', { cx: 100, cy: 100, r: 91, class: 'tach-face' }),
    red, ticks, labels, cap);
  const needle = h('div', { class: 'hud-needle' }, h('i'));
  const el = h('div', { class: 'hud-tach' }, face, needle, h('div', { class: 'hud-tach-hub' }));
  let max = 8000;
  let last = -1;

  return {
    el,
    setScale(maxRpm, redline) {
      max = Math.max(2000, maxRpm);
      const n = Math.round(max / 1000);
      clear(ticks);
      clear(labels);
      for (let i = 0; i <= n * 2; i++) {
        const ang = START + (SWEEP * i) / (n * 2);
        const major = i % 2 === 0;
        const hot = i * 500 >= redline;
        ticks.appendChild(svg('line', {
          x1: 100, y1: major ? 10 : 12, x2: 100, y2: major ? 24 : 19, transform: `rotate(${ang.toFixed(2)} 100 100)`,
          class: (major ? 'major' : 'minor') + (hot ? ' hot' : ''),
        }));
        if (major) {
          const t = svg('text', {
            x: (100 + 62 * Math.sin(ang * RAD)).toFixed(1), y: (100 - 62 * Math.cos(ang * RAD) + 7).toFixed(1),
            class: hot ? 'hot' : '',
          });
          t.textContent = String(i / 2);
          labels.appendChild(t);
        }
      }
      const c = 2 * Math.PI * R_RED;
      const f = Math.min(1, redline / max);
      red.setAttribute('stroke-dasharray', `0 ${(f * 0.75 * c).toFixed(1)} ${((1 - f) * 0.75 * c).toFixed(1)} ${c.toFixed(1)}`);
      last = -1;
    },
    setRpm(rpm) {
      let i = Math.round((rpm / max) * NEEDLE_STEPS);
      if (i < 0) i = 0;
      else if (i > NEEDLE_STEPS) i = NEEDLE_STEPS;
      if (i === last) return;
      last = i;
      needle.style.transform = NEEDLE_T[i];
    },
  };
}
