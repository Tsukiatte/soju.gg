// Minimal synchronous event emitter.
export class Emitter {
  constructor() {
    this._m = new Map();
  }
  on(name, fn) {
    let a = this._m.get(name);
    if (!a) this._m.set(name, (a = []));
    a.push(fn);
    return () => this.off(name, fn);
  }
  once(name, fn) {
    const off = this.on(name, (p) => {
      off();
      fn(p);
    });
    return off;
  }
  off(name, fn) {
    const a = this._m.get(name);
    if (!a) return;
    const i = a.indexOf(fn);
    if (i >= 0) a.splice(i, 1);
  }
  emit(name, payload) {
    const a = this._m.get(name);
    if (!a || a.length === 0) return;
    // copy so handlers may unsubscribe during dispatch
    const list = a.length === 1 ? a : a.slice();
    for (let i = 0; i < list.length; i++) {
      try {
        list[i](payload);
      } catch (err) {
        console.error(`[events] handler for "${name}" threw`, err);
      }
    }
  }
}
