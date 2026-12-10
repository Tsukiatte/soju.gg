// World facade: the single place gameplay code asks about the ground, obstacles and roads.
// Terrain / roads / buildings systems attach themselves (game.world.terrain = this, ...).
// Everything degrades gracefully when a system is missing (flat grass at y = 0).
import { LC, LC_TO_SURFACE, SURFACE } from '../core/config.js';

const _road = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };

export class World {
  constructor(game) {
    this.game = game;
    /** TerrainSystem: heightAt(x,z), normalAt(x,z,out), landclassAt(x,z), ready */
    this.terrain = null;
    /** RoadSystem: surfaceAt(x,z,yRef,out) -> bool, nearest(...), readyAround(x,z,r) */
    this.roads = null;
    /** BuildingSystem: queryObstacles(minX,minZ,maxX,maxZ,out,count) -> count, readyAround */
    this.buildings = null;
    /** Extra static collider providers: objects with queryObstacles(minX,minZ,maxX,maxZ,out,count) -> count */
    this.colliderProviders = [];
    /**
     * Moving things the player can hit. Each entry is an ARRAY owned by a system (traffic.vehicles,
     * net.vehicles, race.vehicles ...) that the owner mutates in place. Items look like
     *   { pos:Vector3, yaw, quat?, vel:Vector3 (m/s world), speed, half:{x,y,z}, mass, kind,
     *     onHit?(impulse:Vector3, point:Vector3, by) }
     * Register with world.dynamic.push(array) once at init.
     */
    this.dynamic = [];
  }

  heightAt(x, z) {
    return this.terrain ? this.terrain.heightAt(x, z) : 0;
  }

  normalAt(x, z, out) {
    if (this.terrain) return this.terrain.normalAt(x, z, out);
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  }

  landclassAt(x, z) {
    return this.terrain ? this.terrain.landclassAt(x, z) : LC.GRASS;
  }

  /**
   * Merged drivable surface under (x, z). Picks the highest surface with y <= yRef + 1.2.
   * out = { y, nx, ny, nz, surface, edge }. Never allocates.
   */
  ground(x, z, yRef, out) {
    const t = this.terrain;
    let ty = 0;
    if (t) {
      ty = t.heightAt(x, z);
      t.normalAt(x, z, out); // writes out.x/y/z
      out.nx = out.x;
      out.ny = out.y;
      out.nz = out.z;
      out.surface = LC_TO_SURFACE[t.landclassAt(x, z)] ?? SURFACE.GRASS;
    } else {
      out.nx = 0;
      out.ny = 1;
      out.nz = 0;
      out.surface = SURFACE.GRASS;
    }
    out.y = ty;
    out.edge = null;

    const r = this.roads;
    if (r && r.surfaceAt(x, z, yRef, _road)) {
      // A road ribbon is here at a reachable height. It wins over terrain unless it is
      // buried well below it (should not happen: terrain is burned to the roads).
      if (_road.y >= ty - 1.5) {
        out.y = _road.y;
        out.nx = _road.nx;
        out.ny = _road.ny;
        out.nz = _road.nz;
        out.surface = _road.surface;
        out.edge = _road.edge;
      }
    }
    return out;
  }

  /** Static wall segments {x1,z1,x2,z2,y0,y1} intersecting the box. Returns the count written to out[]. */
  obstacles(minX, minZ, maxX, maxZ, out) {
    let n = 0;
    if (this.buildings && this.buildings.queryObstacles) {
      n = this.buildings.queryObstacles(minX, minZ, maxX, maxZ, out, n);
    }
    const ps = this.colliderProviders;
    for (let i = 0; i < ps.length; i++) n = ps[i].queryObstacles(minX, minZ, maxX, maxZ, out, n);
    return n;
  }

  nearestRoad(x, z, maxDist = 300, filter = null) {
    return this.roads ? this.roads.nearest(x, z, maxDist, filter) : null;
  }

  /** True when the data needed to simulate physics around (x,z) is loaded. */
  readyAround(x, z, radius = 200) {
    if (this.terrain && this.terrain.ready === false) return false;
    if (this.roads && this.roads.readyAround && !this.roads.readyAround(x, z, radius)) return false;
    if (this.buildings && this.buildings.readyAround && !this.buildings.readyAround(x, z, radius)) return false;
    return true;
  }
}
