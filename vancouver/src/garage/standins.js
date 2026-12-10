// Stand-ins for the car roster and the car factory, in the exact contract formats
// (ARCHITECTURE 3.4 / 6.4). The garage uses them only when the real modules
// (src/vehicle/cars/index.js, src/vehicle/carFactory.js) cannot be imported, or when the page
// is opened with ?garageStandin=1 (useful to test the garage without the vehicle code).
//
// Public surface:
//   CARS : CarSpec[] (8 cars from the research roster, kei truck to supercar; the garage sorts them itself)
//   getCar(id) -> CarSpec | undefined
//   buildCar(spec, colorHex, {lod}) -> { root, wheels:[FL,FR,RL,RR], body, setLights({head,brake}), setColor(hex), dispose() }
//       a plain low-poly three-box car sized from spec.dims, lit by the shared uniforms
import * as THREE from 'three';
import { worldMaterial } from '../render/shaderlib.js';

/* eslint-disable max-len */
export const CARS = [
{id:'suzuki_carry_kei_truck',name:'Suzuki Carry KC 4WD kei truck',make:'Suzuki',model:'Carry (DA63T)',year:2008,class:'truck',tier:'economy',price:11500,colors:[{name:'Superior White',hex:'#f2f3f0'},{name:'Silky Silver Metallic',hex:'#b9bcbf'},{name:'Bluish Black Pearl',hex:'#14161a'},{name:'Nocturne Blue Pearl',hex:'#1b2a4e'},{name:'Cool Khaki Pearl Metallic',hex:'#7a7f66'},{name:'Gardening Aqua Metallic',hex:'#6fb7b0'},{name:'Shiny Orange (dealer option)',hex:'#e8641b'}],dims:{length:3.395,width:1.475,height:1.765,wheelbase:1.905,trackF:1.305,trackR:1.29,clearance:0.16},mass:730,drivetrain:'RWD',engine:{layout:'i3',powerKw:37,torqueNm:63,idle:900,redline:7000,turbo:false},gears:[5.106,3.017,1.908,1.264,1],finalDrive:5.375,topSpeedKmh:120,zeroTo100:28,tire:{radius:0.2685,width:0.145,grip:0.65},stats:{speed:0.6,accel:0,handling:0.8,braking:0.9},tagline:'Cab-over one-box cab with a near-vertical flat face, round-cornered rectangular headlights and a tiny black grille slot; there is no hood at all.'},
  {id:'toyota_corolla_le',name:'Toyota Corolla LE',make:'Toyota',model:'Corolla LE',year:2026,class:'sedan',tier:'economy',price:25700,colors:[{name:'Ice Cap',hex:'#f2f3f1'},{name:'Classic Silver Metallic',hex:'#b4b7b9'},{name:'Underground',hex:'#4a4b4d'},{name:'Midnight Black Metallic',hex:'#101113'},{name:'Ruby Flare Pearl',hex:'#a31422'},{name:'Blue Crush Metallic',hex:'#1f4e9c'},{name:'Celestite',hex:'#8e9aa1'}],dims:{length:4.63,width:1.78,height:1.435,wheelbase:2.7,trackF:1.531,trackR:1.544,clearance:0.135},mass:1340,drivetrain:'FWD',engine:{layout:'i4',powerKw:126,torqueNm:205,idle:700,redline:6800,turbo:false},gears:[3.377,2.697,2.155,1.721,1.375,1.098,0.877,0.701,0.56,0.447],finalDrive:4.014,topSpeedKmh:190,zeroTo100:8.6,tire:{radius:0.316,width:0.205,grip:0.83},stats:{speed:2.8,accel:1.5,handling:3.8,braking:4.5},tagline:'Anonymous but instantly familiar three-box compact sedan with a short sloping hood and a fast, cab-forward windshield.'},
  {id:'honda_civic_type_r_ek9',name:'Honda Civic Type R',make:'Honda',model:'Civic Type R (EK9)',year:1998,class:'hatch',tier:'sport compact',price:45000,colors:[{name:'Championship White',hex:'#f5f2e6'},{name:'Sunlight Yellow',hex:'#f4d40f'},{name:'Starlight Black Pearl',hex:'#15161a'},{name:'Vogue Silver Metallic',hex:'#b7bbc0'},{name:'Milano Red (EK4 SiR)',hex:'#c8102e'},{name:'Electron Blue Pearl (EM1 Si)',hex:'#2a4fb8'},{name:'Cypress Green Pearl (EK hatch)',hex:'#1f4a3a'}],dims:{length:4.18,width:1.695,height:1.36,wheelbase:2.62,trackF:1.48,trackR:1.48,clearance:0.135},mass:1050,drivetrain:'FWD',engine:{layout:'i4',powerKw:136,torqueNm:160,idle:900,redline:8400,turbo:false},gears:[3.23,2.105,1.458,1.107,0.848],finalDrive:4.4,topSpeedKmh:225,zeroTo100:6.7,tire:{radius:0.298,width:0.195,grip:0.9},stats:{speed:3.9,accel:2.4,handling:5,braking:5.5},tagline:'Low, light two-box three-door hatch with a long glassy greenhouse and thin pillars - the classic tuner Civic outline.'},
  {id:'mazda_mx5_nd',name:'Mazda MX-5 GS-P',make:'Mazda',model:'MX-5 GS-P',year:2026,class:'sports',tier:'sports',price:39700,colors:[{name:'Soul Red Crystal Metallic',hex:'#a6192e'},{name:'Aero Grey Metallic',hex:'#6e7b85'},{name:'Machine Grey Metallic',hex:'#55595e'},{name:'Zircon Sand Metallic',hex:'#8a8573'},{name:'Snowflake White Pearl Mica',hex:'#f1f1ee'},{name:'Jet Black Mica',hex:'#121315'},{name:'Deep Crystal Blue Mica',hex:'#1b2a4a'}],dims:{length:3.915,width:1.735,height:1.235,wheelbase:2.31,trackF:1.495,trackR:1.505,clearance:0.135},mass:1075,drivetrain:'RWD',engine:{layout:'i4',powerKw:135,torqueNm:205,idle:800,redline:7500,turbo:false},gears:[5.087,2.991,2.035,1.594,1.286,1],finalDrive:2.866,topSpeedKmh:219,zeroTo100:6.5,tire:{radius:0.308,width:0.205,grip:0.92},stats:{speed:3.7,accel:2.6,handling:5.3,braking:6.4},tagline:'Tiny two-seat roadster with a long hood, a cabin pushed right back over the rear axle and a short, pert tail.'},
  {id:'ford_mustang_gt_s650',name:'Ford Mustang GT Fastback',make:'Ford',model:'Mustang GT',year:2026,class:'muscle',tier:'muscle',price:59000,colors:[{name:'Race Red',hex:'#d01c1f'},{name:'Grabber Blue Metallic',hex:'#2e86de'},{name:'Yellow Splash Metallic',hex:'#f0c418'},{name:'Vapor Blue Metallic',hex:'#6f8499'},{name:'Carbonized Grey Metallic',hex:'#4e5357'},{name:'Shadow Black',hex:'#0f1012'},{name:'Oxford White',hex:'#f5f5f2'}],dims:{length:4.811,width:1.915,height:1.397,wheelbase:2.72,trackF:1.585,trackR:1.64,clearance:0.135},mass:1740,drivetrain:'RWD',engine:{layout:'v8',powerKw:362,torqueNm:567,idle:700,redline:7500,turbo:false},gears:[3.237,2.104,1.422,1,0.814,0.622],finalDrive:3.55,topSpeedKmh:250,zeroTo100:4.6,tire:{radius:0.3435,width:0.255,grip:0.96},stats:{speed:4.7,accel:4.4,handling:6,braking:6.4},tagline:'Long-hood fastback with a forward-leaning shark nose and a wide hexagonal grille flanked by tri-bar LED headlights.'},
  {id:'jeep_wrangler_rubicon_jl',name:'Jeep Wrangler Rubicon 4-Door',make:'Jeep',model:'Wrangler Rubicon',year:2026,class:'suv',tier:'truck/suv',price:66000,colors:[{name:'Firecracker Red',hex:'#c8102e'},{name:'Hydro Blue Pearl',hex:'#1f6fd0'},{name:'High Velocity',hex:'#d9e021'},{name:'Sarge Green',hex:'#4e5b3a'},{name:'Punkin Metallic',hex:'#e4611c'},{name:'Tuscadero',hex:'#c2185b'},{name:'Bright White',hex:'#f5f5f3'}],dims:{length:4.785,width:1.875,height:1.868,wheelbase:3.008,trackF:1.598,trackR:1.598,clearance:0.274},mass:2040,drivetrain:'AWD',engine:{layout:'v6',powerKw:213,torqueNm:353,idle:700,redline:6600,turbo:false},gears:[4.714,3.143,2.106,1.667,1.285,1,0.839,0.667],finalDrive:4.1,topSpeedKmh:160,zeroTo100:8,tire:{radius:0.4155,width:0.285,grip:0.68},stats:{speed:1.9,accel:1.8,handling:1.3,braking:1.8},tagline:'Upright military-descended box: seven-slot vertical grille between two round headlights on a flat face.'},
  {id:'porsche_911_carrera_992',name:'Porsche 911 Carrera',make:'Porsche',model:'911 Carrera',year:2026,class:'coupe',tier:'sports',price:143600,colors:[{name:'Guards Red',hex:'#d5001c'},{name:'Racing Yellow',hex:'#f9d100'},{name:'Shark Blue',hex:'#1e6fd9'},{name:'Lava Orange',hex:'#f0501e'},{name:'GT Silver Metallic',hex:'#a8acaf'},{name:'Gentian Blue Metallic',hex:'#1f2f6b'},{name:'White',hex:'#f5f5f2'}],dims:{length:4.542,width:1.852,height:1.302,wheelbase:2.45,trackF:1.589,trackR:1.557,clearance:0.116},mass:1520,drivetrain:'RWD',engine:{layout:'flat6',powerKw:289,torqueNm:450,idle:750,redline:7500,turbo:true},gears:[4.89,3.17,2.15,1.56,1.18,0.94,0.76,0.61],finalDrive:3.39,topSpeedKmh:294,zeroTo100:4.1,tire:{radius:0.3355,width:0.235,grip:1.05},stats:{speed:6.1,accel:5.1,handling:7.5,braking:8.2},tagline:'The unmistakable flyline: the roof peaks early over the driver and falls in one unbroken arc to the tail.'},
  {id:'lamborghini_huracan_evo',name:'Lamborghini Huracan EVO',make:'Lamborghini',model:'Huracan EVO',year:2022,class:'super',tier:'supercar',price:310000,colors:[{name:'Verde Mantis',hex:'#4cbb17'},{name:'Arancio Xanto',hex:'#f58220'},{name:'Giallo Inti',hex:'#f5d000'},{name:'Blu Cepheus',hex:'#1f6fd6'},{name:'Rosso Mars',hex:'#c8102e'},{name:'Viola Pasifae',hex:'#5b2a86'},{name:'Bianco Monocerus',hex:'#f4f4f1'}],dims:{length:4.52,width:1.933,height:1.165,wheelbase:2.62,trackF:1.668,trackR:1.62,clearance:0.125},mass:1600,drivetrain:'AWD',engine:{layout:'v10',powerKw:471,torqueNm:600,idle:900,redline:8500,turbo:false},gears:[3.893,2.588,1.958,1.546,1.216,0.976,0.841],finalDrive:3.938,topSpeedKmh:325,zeroTo100:2.9,tire:{radius:0.3275,width:0.245,grip:1.08},stats:{speed:7,accel:8,handling:8,braking:9.1},tagline:'A single unbroken wedge line runs from the pointed nose, over the tiny cabin, to the tail - only 1.17 m tall.'}
];
/* eslint-enable max-len */

export const getCar = (id) => CARS.find((c) => c.id === id);

const GLASS = [0.05, 0.07, 0.1];
const TRIM = [0.03, 0.03, 0.035];
const TYRE = [0.02, 0.02, 0.022];
const RIM = [0.55, 0.56, 0.58];
const HEAD = [0.9, 0.9, 0.82];
const TAIL = [0.45, 0.02, 0.02];
const WHEEL_SIDES = 12;

/** Append a convex prism: `ring` = bottom rectangle + top rectangle corners (8 × [x,y,z]). */
function hexa(out, c, col) {
  // faces: indices into the 8 corners (0-3 bottom ccw from above: FL, FR, RR, RL; 4-7 top)
  const faces = [[4, 7, 6, 5], [0, 1, 2, 3], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  for (const f of faces) {
    const a = c[f[0]];
    const b = c[f[1]];
    const d = c[f[2]];
    const e = c[f[3]];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = e[0] - a[0];
    const vy = e[1] - a[1];
    const vz = e[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const base = out.pos.length / 3;
    for (const p of [a, b, d, e]) {
      out.pos.push(p[0], p[1], p[2]);
      out.nrm.push(nx, ny, nz);
      // cheap baked gradient: darker towards the ground
      const k = 0.72 + 0.28 * Math.min(1, Math.max(0, p[1] / 1.2));
      out.col.push(col[0] * k, col[1] * k, col[2] * k);
    }
    out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/** Corners of a box whose top face may be shrunk: x half widths, z front/back, y range. */
function corners(xb, xt, zfB, zbB, zfT, zbT, y0, y1) {
  return [
    [-xb, y0, zfB], [xb, y0, zfB], [xb, y0, zbB], [-xb, y0, zbB],
    [-xt, y1, zfT], [xt, y1, zfT], [xt, y1, zbT], [-xt, y1, zbT],
  ];
}

function toGeometry(o) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((o.pos.length / 3) * 2), 2));
  g.setIndex(o.idx);
  g.computeBoundingSphere();
  return g;
}
const soup = () => ({ pos: [], nrm: [], col: [], idx: [] });

function wheelGeometry(radius, width) {
  const o = soup();
  const hw = width / 2;
  for (let i = 0; i < WHEEL_SIDES; i++) {
    const a0 = (i / WHEEL_SIDES) * Math.PI * 2;
    const a1 = ((i + 1) / WHEEL_SIDES) * Math.PI * 2;
    const y0 = Math.cos(a0) * radius;
    const z0 = Math.sin(a0) * radius;
    const y1 = Math.cos(a1) * radius;
    const z1 = Math.sin(a1) * radius;
    const am = (a0 + a1) / 2;
    let b = o.pos.length / 3;
    o.pos.push(-hw, y0, z0, hw, y0, z0, hw, y1, z1, -hw, y1, z1); // tread
    for (let k = 0; k < 4; k++) {
      o.nrm.push(0, Math.cos(am), Math.sin(am));
      o.col.push(...TYRE);
    }
    o.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    for (const s of [-1, 1]) {
      // side wall + rim disc
      b = o.pos.length / 3;
      const x = s * hw;
      o.pos.push(x, 0, 0, x, y0 * 0.62, z0 * 0.62, x, y1 * 0.62, z1 * 0.62, x, y0, z0, x, y1, z1);
      for (let k = 0; k < 5; k++) o.nrm.push(s, 0, 0);
      o.col.push(...RIM, ...RIM, ...RIM, ...TYRE, ...TYRE);
      if (s > 0) o.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2);
      else o.idx.push(b, b + 2, b + 1, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4);
    }
  }
  return toGeometry(o);
}

export function buildCar(spec, colorHex, opts = {}) {
  const d = spec.dims || {};
  const L = d.length || 4.4;
  const W = d.width || 1.8;
  const H = d.height || 1.4;
  const wb = d.wheelbase || L * 0.6;
  const clr = d.clearance || 0.14;
  const R = spec.tire?.radius || 0.32;
  const tw = spec.tire?.width || 0.22;
  const hw = W / 2;
  const zf = -L / 2;
  const zb = L / 2;
  const belt = clr + (H - clr) * (spec.class === 'truck' || spec.class === 'suv' ? 0.56 : 0.5);
  const low = spec.class === 'super' || spec.class === 'sports';
  // cabin: where the glasshouse starts / ends along the length (0 = nose, 1 = tail)
  const cab0 = spec.class === 'truck' ? 0.06 : low ? 0.34 : 0.28;
  const cab1 = spec.class === 'truck' ? 0.42 : spec.class === 'hatch' || spec.class === 'suv' ? 0.94 : 0.8;
  const zc0 = zf + L * cab0;
  const zc1 = zf + L * cab1;
  const rakeF = (H - belt) * (low ? 1.5 : 0.9);
  const rakeR = (H - belt) * (spec.class === 'truck' ? 0.05 : spec.class === 'hatch' || spec.class === 'suv' ? 0.35 : 1.2);

  const paint = soup();
  const detail = soup();
  const WHITE = [1, 1, 1];
  hexa(paint, corners(hw, hw * 0.97, zf, zb, zf + 0.06, zb - 0.05, clr, belt), WHITE); // lower body
  hexa(paint, corners(hw * 0.9, hw * 0.78, zc0 + rakeF, zc1 - rakeR, zc0 + rakeF + 0.05, zc1 - rakeR - 0.05, H - 0.05, H), WHITE); // roof
  hexa(detail, corners(hw * 0.93, hw * 0.8, zc0, zc1, zc0 + rakeF, zc1 - rakeR, belt, H - 0.05), GLASS); // glasshouse
  hexa(detail, corners(hw * 0.98, hw * 0.98, zf - 0.03, zb + 0.03, zf - 0.03, zb + 0.03, clr - 0.02, clr + 0.12), TRIM); // sills + bumpers
  const lamps = [];
  for (const s of [-1, 1]) {
    const x0 = s * hw * 0.42;
    const x1 = s * hw * 0.9;
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    const yl = belt - 0.2;
    lamps.push({ kind: 'head', box: [[lo, yl, zf - 0.02], [hi, yl, zf - 0.02], [hi, yl, zf + 0.05], [lo, yl, zf + 0.05], [lo, yl + 0.12, zf - 0.02], [hi, yl + 0.12, zf - 0.02], [hi, yl + 0.12, zf + 0.05], [lo, yl + 0.12, zf + 0.05]] });
    lamps.push({ kind: 'tail', box: [[lo, yl, zb - 0.05], [hi, yl, zb - 0.05], [hi, yl, zb + 0.02], [lo, yl, zb + 0.02], [lo, yl + 0.1, zb - 0.05], [hi, yl + 0.1, zb - 0.05], [hi, yl + 0.1, zb + 0.02], [lo, yl + 0.1, zb + 0.02]] });
  }
  const head = soup();
  const tail = soup();
  for (const l of lamps) hexa(l.kind === 'head' ? head : tail, l.box, WHITE);

  const root = new THREE.Group();
  root.name = 'standinCar:' + spec.id;
  const body = new THREE.Group();
  const paintMat = worldMaterial({ vertexColors: true, color: colorHex });
  const detailMat = worldMaterial({ vertexColors: true });
  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...HEAD), fog: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...TAIL), fog: false });
  const meshes = [
    new THREE.Mesh(toGeometry(paint), paintMat), new THREE.Mesh(toGeometry(detail), detailMat),
    new THREE.Mesh(toGeometry(head), headMat), new THREE.Mesh(toGeometry(tail), tailMat),
  ];
  for (const m of meshes) body.add(m);
  root.add(body);

  const wheelGeo = wheelGeometry(R, tw);
  const wheels = [];
  const tracks = [d.trackF || W - tw - 0.1, d.trackF || W - tw - 0.1, d.trackR || W - tw - 0.1, d.trackR || W - tw - 0.1];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    pivot.position.set((i % 2 ? 1 : -1) * (tracks[i] / 2), R, i < 2 ? -wb / 2 : wb / 2);
    const wm = new THREE.Mesh(wheelGeo, detailMat);
    if (i % 2 === 0) wm.rotation.y = Math.PI;
    pivot.add(wm);
    root.add(pivot);
    wheels.push(pivot);
  }

  return {
    root,
    wheels,
    body,
    lod: opts.lod ?? 0,
    setLights(l = {}) {
      headMat.color.setRGB(HEAD[0], HEAD[1], HEAD[2]).multiplyScalar(l.head ? 1.6 : 0.55);
      tailMat.color.setRGB(TAIL[0], TAIL[1], TAIL[2]).multiplyScalar(l.brake ? 2.2 : l.head ? 1.2 : 0.8);
    },
    setColor(hex) {
      paintMat.uniforms.uColor.value.set(hex);
    },
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      wheelGeo.dispose();
      paintMat.dispose();
      detailMat.dispose();
      headMat.dispose();
      tailMat.dispose();
    },
  };
}
