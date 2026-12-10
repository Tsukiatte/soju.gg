// Per-route driving zones: local fixes for spots of data/routes.json that the generated corridor cannot race
// well, applied by the race AI when a route is prepared (the route data itself is not regenerated: that would
// re-lay every grid and opening).
//
//   zonesFor(routeId)  -> [{ kind, s0, s1, ... }] (empty array for routes without zones)
//   zoneAt(zones, s, ahead = 0) -> the zone containing route arclength s (or starting within `ahead` m), or null
//
// Kinds
//   'single'   a one-lane stretch: the AI queues in order (no overtaking, follow gap `gap` m, a car alongside at
//              the entry yields to the one ahead). Overtakes are not started `lead` m before it.
//   'hairpin'  a very tight turn: speed capped at `vMax` m/s from s0 to s1 (planned, so the cars brake before it),
//              the line kept within `latMax` m of the path centre,
//              AI cars inside do not collide with each other (race.js ghosting, no blinking): five cars turning on
//              a 9 m radius in one lane otherwise lock into each other.
// Every zone also turns the AI's stuck recovery into brief ghosting (race.ghostFor) instead of a rescue, while
// the car is inside it.

const ZONES = {
  // s 7300-7330: a 12 m radius right-angle kink at hw 4.0 (race-pass4: five cars jammed for 10 s, three rescues)
  // (first try, vMax 9.5 alone: cars still ran wide onto the outer barrier at lat -2.6 and were rescued; the line is
  // now kept within 1 m of the centre and the speed low enough for the kinematic steering range)
  riverview_bridge_sprint: [{ kind: 'hairpin', s0: 7262, s1: 7340, vMax: 6.5, latMax: 1.0 }],
  // s 260-290: a 5.6 m radius left kink where hw drops 6.75 -> 4.0 (race-final 09:30: ai5 held twice, then rescued at s 265)
  granville_island_loop: [{ kind: 'hairpin', s0: 250, s1: 296, vMax: 6.5, latMax: 1.0 }],
  // s 1600-2030: 430 m at hw 2.25-2.75 = one lane (race-pass4: a queue and one rescue at s 1949)
  sea_island_yvr_dash: [{ kind: 'single', s0: 1590, s1: 2045, gap: 11, lead: 60 }],
};

const NONE = [];

export function zonesFor(routeId) {
  return ZONES[routeId] || NONE;
}

export function zoneAt(zones, s, ahead = 0) {
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const lead = ahead > 0 ? Math.max(ahead, z.lead || 0) : 0;
    if (s >= z.s0 - lead && s <= z.s1) return z;
  }
  return null;
}
