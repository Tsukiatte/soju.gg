// Car roster: 30 player cars (sorted by price) and 12 traffic vehicles as CarSpec objects
// (docs/ARCHITECTURE.md 6.4). Base data is generated from the research file (./_research.js);
// the group modules add the body shape parameters understood by carFactory
// (schema: docs/contracts/cars.md).
//
//   CARS : CarSpec[]      TRAFFIC : CarSpec[]      getCar(id) -> CarSpec | undefined
//   ALL_CARS : CarSpec[]  (both lists)             pickTraffic(rand01, zone) -> CarSpec
import { RESEARCH_CARS, RESEARCH_TRAFFIC } from './_research.js';
import economy from './economy.js';
import sportCompact from './sportCompact.js';
import sports from './sports.js';
import muscleLuxury from './muscleLuxury.js';
import trucks from './trucks.js';
import supercars from './supercars.js';
import traffic from './traffic.js';

const OVERRIDES = { ...economy, ...sportCompact, ...sports, ...muscleLuxury, ...trucks, ...supercars, ...traffic };

function finish(base) {
  const o = OVERRIDES[base.id] || {};
  const { spec: top, ...body } = o; // `spec` overrides top-level CarSpec fields, the rest is body shape
  return { ...base, ...(top || {}), body: { ...base.body, ...body } };
}

export const CARS = RESEARCH_CARS.map(finish).sort((a, b) => a.price - b.price);
export const TRAFFIC = RESEARCH_TRAFFIC.map(finish);
export const ALL_CARS = [...CARS, ...TRAFFIC];

const byId = new Map(ALL_CARS.map((c) => [c.id, c]));
export function getCar(id) {
  return byId.get(id);
}

const TOTAL_WEIGHT = { all: 0, city: 0, highway: 0 };
for (const t of TRAFFIC) {
  for (const zone of ['city', 'highway']) if (t.appears === 'all' || t.appears === zone) TOTAL_WEIGHT[zone] += t.spawnWeight;
  if (t.appears === 'all') TOTAL_WEIGHT.all += t.spawnWeight;
}
/** Weighted random traffic type. zone: 'city' | 'highway' | 'all' (types that appear everywhere). */
export function pickTraffic(rand01, zone = 'all') {
  let r = rand01 * (TOTAL_WEIGHT[zone] ?? TOTAL_WEIGHT.all);
  for (const t of TRAFFIC) {
    if (t.appears !== 'all' && t.appears !== zone) continue;
    r -= t.spawnWeight;
    if (r <= 0) return t;
  }
  return TRAFFIC[0];
}
