// Traffic signal timing (contract A of docs/contracts/shared-wave2.md).
// Pure module: no state, no three import. Every peer in a room computes the same lights from
// the shared clock, so nothing about signals is ever sent over the network.
//
//   CYCLE                               seconds per full cycle
//   signalOffset(nodeId)                -> integer seconds 0..CYCLE-1 (hash of the node id)
//   signalState(nodeId, group, t)       -> 0 red | 1 yellow | 2 green      group 0 = primary axis, 1 = cross axis
//   approachGroup(roads, nodeId, edge)  -> 0 | 1
//   signalClock(game)                   -> seconds (room clock when online, else game.time.now)
// Extras used by traffic and props (same maths as approachGroup, exposed so nobody re-derives it):
//   edgeHeadingFromNode(edge, nodeId)   -> compass heading (rad) of the edge leaving the node
//   nodeAxisHeading(edges, nodeId)      -> heading of the primary axis at the node (rad), or 0
//   isSignalised(edge, nodeId) / hasStopSign(edge, nodeId)

export const CYCLE = 50;
export const RED = 0;
export const YELLOW = 1;
export const GREEN = 2;

const FLAG_SIGNAL_A = 1 << 13;
const FLAG_SIGNAL_B = 1 << 14;
const EXTRA_STOP_A = 1 << 5;
const EXTRA_STOP_B = 1 << 6;
const HALF_PI = Math.PI / 2;

export function signalOffset(nodeId) {
  let h = nodeId | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return (h >>> 0) % CYCLE;
}

export function signalState(nodeId, group, t) {
  let local = (t + signalOffset(nodeId)) % CYCLE;
  if (local < 0) local += CYCLE;
  if (group === 0) return local < 21 ? GREEN : local < 24 ? YELLOW : RED;
  return local >= 25 && local < 46 ? GREEN : local >= 46 && local < 49 ? YELLOW : RED;
}

/** Compass heading (clockwise from north, rad) of `edge` as it leaves `nodeId`. */
export function edgeHeadingFromNode(edge, nodeId) {
  const p = edge.pts;
  const n = p.length;
  if (edge.a === nodeId) return Math.atan2(p[3] - p[0], -(p[5] - p[2]));
  return Math.atan2(p[n - 6] - p[n - 3], -(p[n - 4] - p[n - 1]));
}

/** Heading of the primary axis at a node: the incident edge with the lowest class (ties: widest, lowest id). */
export function nodeAxisHeading(edges, nodeId) {
  let best = null;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (
      !best || e.cls < best.cls ||
      (e.cls === best.cls && (e.width > best.width || (e.width === best.width && e.id < best.id)))
    ) best = e;
  }
  return best ? edgeHeadingFromNode(best, nodeId) : 0;
}

/** 0 when the heading is within 45 degrees of the axis (mod 180 degrees), else 1. */
export function headingGroup(heading, axis) {
  let d = (heading - axis) % Math.PI;
  if (d < 0) d += Math.PI;
  if (d > HALF_PI) d = Math.PI - d;
  return d <= Math.PI / 4 ? 0 : 1;
}

export function approachGroup(roads, nodeId, edge) {
  const edges = roads.edgesAt(nodeId);
  if (!edges || edges.length === 0) return 0;
  return headingGroup(edgeHeadingFromNode(edge, nodeId), nodeAxisHeading(edges, nodeId));
}

export function isSignalised(edge, nodeId) {
  return (edge.a === nodeId && (edge.flags & FLAG_SIGNAL_A) !== 0) || (edge.b === nodeId && (edge.flags & FLAG_SIGNAL_B) !== 0);
}

export function hasStopSign(edge, nodeId) {
  const x = edge.extra | 0;
  return (edge.a === nodeId && (x & EXTRA_STOP_A) !== 0) || (edge.b === nodeId && (x & EXTRA_STOP_B) !== 0);
}

export function signalClock(game) {
  return game.systems?.net?.time?.() ?? game.time.now;
}
