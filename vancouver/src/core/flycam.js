// Debug / fallback free-fly camera. Active when ?cam=fly or when no player system exists.
// WASD move, Q/E down/up, hold right mouse (or left) and drag to look, Shift = fast, wheel = speed.
import { yawForward } from './geo.js';

export function create(game) {
  const cam = game.camera;
  const st = { yaw: game.spawn.yaw, pitch: -0.25, speed: 120, drag: false };
  const keys = new Set();
  let active = false;

  const onDown = (e) => keys.add(e.code);
  const onUp = (e) => keys.delete(e.code);
  const onMouseDown = () => (st.drag = true);
  const onMouseUp = () => (st.drag = false);
  const onMove = (e) => {
    if (!st.drag || !active) return;
    st.yaw += e.movementX * 0.004;
    st.pitch = Math.max(-1.55, Math.min(1.55, st.pitch - e.movementY * 0.004));
  };
  const onWheel = (e) => {
    if (active) st.speed = Math.max(5, Math.min(4000, st.speed * (e.deltaY < 0 ? 1.25 : 0.8)));
  };

  return {
    name: 'flycam',
    get active() {
      return active;
    },
    state: st,
    init() {
      active = game.params.get('cam') === 'fly' || !game.systems.player;
      if (!active) return;
      window.addEventListener('keydown', onDown);
      window.addEventListener('keyup', onUp);
      game.canvas.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mouseup', onMouseUp);
      window.addEventListener('mousemove', onMove);
      game.canvas.addEventListener('wheel', onWheel, { passive: true });
      const alt = Number(game.params.get('alt') ?? 120);
      const pitch = game.params.get('pitch');
      if (pitch != null) st.pitch = (Number(pitch) * Math.PI) / 180;
      const y = game.world.heightAt(game.spawn.x, game.spawn.z);
      cam.position.set(game.spawn.x, Math.max(y, 0) + alt, game.spawn.z);
      game.flycam = this;
      // follow game.teleport(): keep the height above ground, face the given heading
      game.events.on('teleport', ({ x, z, yaw }) => {
        if (!active) return;
        const ground = (px, pz) => Math.max(0, game.world.heightAt(px, pz) || 0); // unloaded terrain: sea level
        const above = Math.max(20, cam.position.y - ground(cam.position.x, cam.position.z));
        cam.position.set(x, ground(x, z) + above, z);
        if (typeof yaw === 'number') st.yaw = yaw;
        game.focus.copy(cam.position);
      });
    },
    setActive(v) {
      active = v;
    },
    lateUpdate(dt) {
      if (!active) return;
      const f = yawForward(st.yaw);
      const sp = st.speed * (keys.has('ShiftLeft') ? 5 : 1) * dt;
      const fw = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      const rt = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const up = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
      const cp = Math.cos(st.pitch);
      cam.position.x += (f.x * cp * fw + Math.cos(st.yaw) * rt) * sp;
      cam.position.z += (f.z * cp * fw + Math.sin(st.yaw) * rt) * sp;
      cam.position.y += (Math.sin(st.pitch) * fw + up) * sp;
      const ground = game.world.heightAt(cam.position.x, cam.position.z);
      if (cam.position.y < ground + 1.5) cam.position.y = ground + 1.5;
      cam.rotation.set(st.pitch, -st.yaw, 0, 'YXZ');
      game.focus.copy(cam.position);
      game.focusVel.set(0, 0, 0);
    },
  };
}
