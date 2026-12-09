// Keyboard + mouse / touch input. Camera-relative axes are resolved by the caller.

const BLOCK = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ', 'KeyN', 'KeyM', 'KeyV', 'KeyR', 'KeyP', 'KeyC']);

export class Input {
  constructor(dom) {
    this.keys = new Set();
    this.pressed = new Set();      // keys that went down since the last endFrame()
    this.mouse = { x: 0, y: 0, down: false, has: false, right: false, hit: false };   // normalised device coords
    this.stick = { x: 0, z: 0, active: false };             // virtual stick (touch)
    this.dom = dom;
    this.touchId = null;
    this.touchStart = null;

    window.addEventListener('keydown', (e) => {
      // Ctrl / Alt / Meta combos belong to the browser (Ctrl+W would close the tab)
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (BLOCK.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; });

    const setMouse = (e) => {
      const r = dom.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
      this.mouse.y = -(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1);
      this.mouse.has = true;
    };
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      setMouse(e);
    });
    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      setMouse(e);
      this.mouse.hit = true;
      if (e.button === 0) this.mouse.down = true;
      if (e.button === 2) this.mouse.right = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button === 0) this.mouse.down = false;
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    // touch: left half of the screen is a movement stick, any other finger swings the staff
    dom.addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) {
        if (this.touchId === null && t.clientX < window.innerWidth * 0.5) {
          this.touchId = t.identifier;
          this.touchStart = { x: t.clientX, y: t.clientY };
          this.stick.active = true;
        } else {
          this.pressed.add('KeyJ');
        }
      }
      e.preventDefault();
    }, { passive: false });
    dom.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== this.touchId) continue;
        const R = 56;
        this.stick.x = Math.max(-1, Math.min(1, (t.clientX - this.touchStart.x) / R));
        this.stick.z = Math.max(-1, Math.min(1, (t.clientY - this.touchStart.y) / R));
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchId) {
          this.touchId = null;
          this.stick.x = this.stick.z = 0;
          this.stick.active = false;
        }
      }
    };
    dom.addEventListener('touchend', end);
    dom.addEventListener('touchcancel', end);
  }

  down(code) { return this.keys.has(code); }

  /** True once for each physical key press. */
  hit(code) { return this.pressed.has(code); }

  /** Raw screen-space movement axes: x = right, z = toward the viewer (down). */
  axes() {
    let x = 0, z = 0;
    if (this.down('KeyW') || this.down('ArrowUp')) z -= 1;
    if (this.down('KeyS') || this.down('ArrowDown')) z += 1;
    if (this.down('KeyA') || this.down('ArrowLeft')) x -= 1;
    if (this.down('KeyD') || this.down('ArrowRight')) x += 1;
    if (this.stick.active) { x += this.stick.x; z += this.stick.z; }
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    return { x, z };
  }

  get running() { return this.down('ShiftLeft') || this.down('ShiftRight'); }
  // Ctrl is deliberately not bound: Ctrl+W closes the tab and cannot be intercepted
  get slow() { return this.down('KeyC'); }

  endFrame() {
    this.pressed.clear();
    this.mouse.right = false;
    this.mouse.hit = false;
  }
}
