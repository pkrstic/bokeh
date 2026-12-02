/*! bokeh-light v1.0.0 | MIT License */
(() => {
'use strict';
const DEFAULTS = Object.freeze({
  colors: Object.freeze(['#74efce', '#4ebbd5', '#efaa78', '#ed738b']),
  count: Object.freeze([35, 65]),
  size: Object.freeze([18, 85]),
  ttl: Object.freeze([10, 30]),
  fadeDuration: 2,
  depth: 0.8,
  blur: 0.55,
  opacity: 0.7,
  speed: 0.5,
  shimmerSpeed: 0.5,
  fps: 40,
  seed: null,
  animate: true,
  respectReducedMotion: true,
  pixelRatio: 2,
});

function range(value, name, min, max, integer = false) {
  const pair = typeof value === 'number' ? [value, value] : value;
  if (!Array.isArray(pair) || pair.length !== 2 || pair.some(n => !Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) || pair[0] > pair[1]) {
    throw new TypeError(`${name} must be ${integer ? 'integers' : 'numbers'} between ${min} and ${max}, or an ascending [min, max] pair.`);
  }
  return [...pair];
}

function validate(options) {
  const next = { ...options };
  next.count = range(next.count, 'count', 0, 500, true);
  next.size = range(next.size, 'size', 1, 400);
  next.ttl = next.ttl === false ? false : range(next.ttl, 'ttl', 1, 3600);
  if (!Number.isFinite(next.fadeDuration) || next.fadeDuration < 0 || next.fadeDuration > 30) throw new TypeError('fadeDuration must be between 0 and 30 seconds.');
  if (!Array.isArray(next.colors) || !next.colors.length || next.colors.some(color => typeof color !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color))) {
    throw new TypeError('colors must be a non-empty array of #RGB or #RRGGBB hex colors.');
  }
  next.colors = [...next.colors];
  for (const key of ['depth', 'blur', 'opacity']) {
    if (!Number.isFinite(next[key]) || next[key] < 0 || next[key] > 1) throw new TypeError(`${key} must be between 0 and 1.`);
  }
  for (const key of ['speed', 'shimmerSpeed']) {
    if (!Number.isFinite(next[key]) || next[key] < 0 || next[key] > 5) throw new TypeError(`${key} must be between 0 and 5.`);
  }
  if (!Number.isInteger(next.fps) || next.fps < 1 || next.fps > 60) throw new TypeError('fps must be an integer between 1 and 60.');
  if (!Number.isFinite(next.pixelRatio) || next.pixelRatio < 1 || next.pixelRatio > 3) throw new TypeError('pixelRatio must be between 1 and 3.');
  if (next.seed !== null && !Number.isFinite(next.seed) && typeof next.seed !== 'string') throw new TypeError('seed must be a finite number, a string, or null.');
  for (const key of ['animate', 'respectReducedMotion']) {
    if (typeof next[key] !== 'boolean') throw new TypeError(`${key} must be a boolean.`);
  }
  return next;
}

function randomSource(seed) {
  if (seed === null) return Math.random;
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function rgb(hex) {
  let value = hex.slice(1);
  if (value.length === 3) value = [...value].map(char => char + char).join('');
  const n = parseInt(value, 16);
  return `${n >> 16}, ${n >> 8 & 255}, ${n & 255}`;
}

/** Randomized, depth-aware bokeh lights for any sized container. */
class Bokeh {
  constructor(target, options = {}) {
    this.options = validate({ ...DEFAULTS, ...options });
    this.container = typeof target === 'string' ? document.querySelector(target) : target;
    if (!this.container || this.container.nodeType !== 1) throw new TypeError('Bokeh needs an element or a selector matching an element.');
    this.canvas = document.createElement('canvas');
    this.context = this.canvas.getContext('2d');
    if (!this.context) throw new Error('A 2D canvas context is required.');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    this.originalPosition = this.container.style.position;
    this.changedPosition = getComputedStyle(this.container).position === 'static';
    if (this.changedPosition) this.container.style.position = 'relative';
    this.container.appendChild(this.canvas);
    this.destroyed = false;
    this.frame = null;
    this.lastTime = null;
    this.nextFrameTime = null;
    this.shimmers = new Map();
    this.lifetimes = new Map();
    this.width = 0;
    this.height = 0;
    this.dots = [];
    this.paused = !this.options.animate;
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.onMotionChange = () => this.syncAnimation();
    this.onVisibilityChange = () => this.syncAnimation();
    this.tick = time => {
      this.frame = null;
      const interval = 1000 / this.options.fps;
      if (this.lastTime === null) {
        this.lastTime = time;
        this.nextFrameTime = time + interval;
      } else if (time + 0.000001 >= this.nextFrameTime) {
        // Keep motion time-based when frames are skipped, including low FPS.
        const dt = Math.min((time - this.lastTime) / 1000, Math.max(0.05, 2 / this.options.fps));
        this.lastTime = time;
        // Carry fractional intervals so 40 FPS doesn't become 30 on a 60 Hz display.
        // Skip missed deadlines after a stall rather than painting catch-up frames.
        this.nextFrameTime += (Math.floor((time - this.nextFrameTime + 0.000001) / interval) + 1) * interval;
        this.updateShimmer(dt);
        this.move(dt);
        this.updateLifetimes(dt);
        this.draw();
      }
      this.frame = requestAnimationFrame(this.tick);
    };
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.motionQuery.addEventListener('change', this.onMotionChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.resize();
    this.regenerate();
  }

  /** A copy of the current configuration; mutating it cannot change the effect. */
  get config() {
    return { ...this.options, colors: [...this.options.colors], count: [...this.options.count], size: [...this.options.size], ttl: this.options.ttl === false ? false : [...this.options.ttl] };
  }

  get dotCount() { return this.dots.length; }
  get isPaused() { return this.paused; }
  get isRunning() { return this.frame !== null; }

  assertActive() {
    if (this.destroyed) throw new Error('This Bokeh instance has been destroyed.');
  }

  resize() {
    if (this.destroyed) return;
    const bounds = this.container.getBoundingClientRect();
    this.width = Math.max(1, bounds.width);
    this.height = Math.max(1, bounds.height);
    this.ratio = Math.min(window.devicePixelRatio || 1, this.options.pixelRatio);
    this.canvas.width = Math.round(this.width * this.ratio);
    this.canvas.height = Math.round(this.height * this.ratio);
    this.context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.draw();
  }

  /** Randomize the composition. A configured seed produces repeatable layouts. */
  regenerate(seed = this.options.seed) {
    this.assertActive();
    if (seed !== null && !Number.isFinite(seed) && typeof seed !== 'string') throw new TypeError('seed must be a finite number, a string, or null.');
    this.dotRandom = randomSource(seed);
    const count = Math.floor(this.options.count[0] + this.dotRandom() * (this.options.count[1] - this.options.count[0] + 1));
    this.shimmerRandom = randomSource(seed === null ? null : `${seed}:shimmer`);
    this.lifetimeRandom = randomSource(seed === null ? null : `${seed}:lifetime`);
    this.dots = Array.from({ length: count }, () => this.createDot()).sort((a, b) => b.z - a.z);
    this.shimmers = new Map(this.dots.map(dot => [dot, this.createShimmer()]));
    this.lifetimes = new Map(this.options.ttl === false ? [] : this.dots.map(dot => [dot, this.createLifetime(true)]));
    this.draw();
    this.syncAnimation();
    return this;
  }

  createDot() {
    const random = this.dotRandom;
    const between = (min, max) => min + random() * (max - min);
    const z = random() * this.options.depth;
    const radius = between(...this.options.size) * (0.65 + z * 0.8);
    const dot = {
      x: random(), y: random(), z, radius,
      color: this.options.colors[Math.floor(random() * this.options.colors.length)],
      opacity: between(0.3, 0.8) * (1 - z * 0.5),
      vx: between(-9, 9) * (0.3 + z),
      vy: between(-7, 7) * (0.3 + z),
    };
    dot.sprite = this.createSprite(dot);
    return dot;
  }

  createShimmer() {
    return {
      active: false,
      wait: this.shimmerRandom() * 15,
      age: 0,
      duration: 0,
      amplitude: 0,
      brightness: 1,
    };
  }

  createLifetime(stagger = false) {
    const [min, max] = this.options.ttl;
    const ttl = min + this.lifetimeRandom() * (max - min);
    // Start with different ages so the whole scene never fades together.
    return { ttl, age: stagger ? this.lifetimeRandom() * ttl : 0 };
  }

  lifetimeOpacity(dot) {
    const lifetime = this.lifetimes.get(dot);
    if (!lifetime) return 1;
    const fade = Math.min(this.options.fadeDuration, lifetime.ttl / 2);
    if (fade === 0) return 1;
    const progress = Math.max(0, Math.min(1, lifetime.age / fade, (lifetime.ttl - lifetime.age) / fade));
    return progress * progress * (3 - 2 * progress);
  }

  updateLifetimes(dt) {
    if (this.options.ttl === false) return;
    let replaced = false;
    for (let i = 0; i < this.dots.length; i++) {
      let dot = this.dots[i];
      let lifetime = this.lifetimes.get(dot);
      lifetime.age += dt;
      while (lifetime.age >= lifetime.ttl) {
        const remaining = lifetime.age - lifetime.ttl;
        this.shimmers.delete(dot);
        this.lifetimes.delete(dot);
        dot = this.createDot();
        lifetime = this.createLifetime();
        lifetime.age = remaining;
        this.dots[i] = dot;
        this.lifetimes.set(dot, lifetime);
        this.shimmers.set(dot, this.createShimmer());
        replaced = true;
      }
    }
    if (replaced) this.dots.sort((a, b) => b.z - a.z);
  }

  createSprite(dot) {
    const sprite = document.createElement('canvas');
    const blur = this.options.blur * (2 + dot.z * 22);
    const padding = blur * 3 + 3;
    const diameter = Math.ceil((dot.radius + padding) * 2);
    sprite.width = diameter;
    sprite.height = diameter;
    const ctx = sprite.getContext('2d');
    const center = diameter / 2;
    const color = rgb(dot.color);
    const gradient = ctx.createRadialGradient(center, center, 0, center, center, dot.radius);
    gradient.addColorStop(0, `rgba(${color}, 0.18)`);
    gradient.addColorStop(0.65, `rgba(${color}, 0.22)`);
    gradient.addColorStop(0.85, `rgba(${color}, 0.30)`);
    gradient.addColorStop(0.94, `rgba(${color}, 0.36)`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(center, center, dot.radius, 0, Math.PI * 2);
    ctx.fill();
    return sprite;
  }

  move(dt) {
    for (const dot of this.dots) {
      dot.x += dot.vx * this.options.speed * dt / this.width;
      dot.y += dot.vy * this.options.speed * dt / this.height;
      const mx = dot.sprite.width / this.width / 2;
      const my = dot.sprite.height / this.height / 2;
      if (dot.x < -mx) dot.x = 1 + mx;
      if (dot.x > 1 + mx) dot.x = -mx;
      if (dot.y < -my) dot.y = 1 + my;
      if (dot.y > 1 + my) dot.y = -my;
    }
  }

  updateShimmer(dt) {
    const speed = this.options.shimmerSpeed;
    if (speed === 0) return;
    const between = (min, max) => min + this.shimmerRandom() * (max - min);
    for (const shimmer of this.shimmers.values()) {
      let remaining = dt;
      while (remaining > 0) {
        if (!shimmer.active) {
          const wait = shimmer.wait;
          if (remaining < wait) {
            shimmer.wait -= remaining;
            break;
          }
          remaining -= wait;
          shimmer.active = true;
          shimmer.age = 0;
          // Speed adjusts pulse pace; every pulse stays within three seconds.
          // A tiny positive minimum keeps a zero-length pulse from looping forever.
          shimmer.duration = Math.max(0.001, Math.min(3, between(0, 3) * 0.5 / speed));
          shimmer.amplitude = this.shimmerRandom() < 0.5 ? -between(0.45, 0.8) : between(0.55, 1.2);
        }
        const step = Math.min(remaining, shimmer.duration - shimmer.age);
        shimmer.age += step;
        remaining -= step;
        if (shimmer.age >= shimmer.duration) {
          shimmer.active = false;
          // Rest is real time and independent of shimmer speed.
          shimmer.wait = between(0, 15);
          shimmer.brightness = 1;
        } else {
          const envelope = Math.sin(Math.PI * shimmer.age / shimmer.duration) ** 2;
          shimmer.brightness = 1 + shimmer.amplitude * envelope;
        }
      }
    }
  }

  /** Paint one frame; the canvas is transparent and inherits its backdrop. */
  draw() {
    const ctx = this.context;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.globalCompositeOperation = 'screen';
    for (const dot of this.dots) {
      const brightness = this.shimmers.get(dot).brightness;
      ctx.globalAlpha = Math.min(1, dot.opacity * this.options.opacity * brightness) * this.lifetimeOpacity(dot);
      ctx.drawImage(dot.sprite, dot.x * this.width - dot.sprite.width / 2, dot.y * this.height - dot.sprite.height / 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Apply validated options. Motion-only changes preserve the composition. */
  setOptions(options = {}) {
    this.assertActive();
    const next = validate({ ...this.options, ...options });
    const regenerate = ['colors', 'count', 'size', 'depth', 'blur', 'seed', 'ttl'].some(key => JSON.stringify(next[key]) !== JSON.stringify(this.options[key]));
    const resize = next.pixelRatio !== this.options.pixelRatio;
    this.options = next;
    if ('animate' in options) this.paused = !next.animate;
    if (resize) this.resize();
    if (regenerate) this.regenerate();
    else { this.draw(); this.syncAnimation(); }
    return this;
  }

  syncAnimation() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.lastTime = null;
    this.nextFrameTime = null;
    const hasMotion = this.options.speed > 0 || this.options.shimmerSpeed > 0 || this.options.ttl !== false;
    if (!this.destroyed && !this.paused && hasMotion && !document.hidden && !(this.options.respectReducedMotion && this.motionQuery.matches)) {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  pause() { this.assertActive(); this.paused = true; this.syncAnimation(); return this; }
  play() { this.assertActive(); this.paused = false; this.syncAnimation(); return this; }

  /** Remove the canvas and release animation frames and observers. Idempotent. */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.syncAnimation();
    this.resizeObserver.disconnect();
    this.motionQuery.removeEventListener('change', this.onMotionChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.remove();
    if (this.changedPosition && this.container.style.position === 'relative') this.container.style.position = this.originalPosition;
    this.dots = [];
    this.shimmers.clear();
    this.lifetimes.clear();
  }
}

globalThis.Bokeh = Bokeh;

})();
