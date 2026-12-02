import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import Bokeh from '../src/bokeh.js';

let host, documentEvents, motion, frames, observer;
let nextFrame;

function context() {
  return {
    setTransform() {}, clearRect() {}, drawImage() {}, beginPath() {}, arc() {}, fill() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
}

beforeEach(() => {
  frames = new Map();
  nextFrame = 0;
  documentEvents = new EventTarget();
  motion = Object.assign(new EventTarget(), { matches: false });
  host = {
    nodeType: 1, style: { position: '' }, children: [],
    appendChild(child) { this.children.push(child); },
    getBoundingClientRect() { return { width: 900, height: 600 }; },
  };
  globalThis.document = {
    hidden: false,
    querySelector: selector => selector === '#lights' ? host : null,
    createElement: () => ({
      style: {}, setAttribute() {}, getContext: () => context(),
      remove() { host.children = host.children.filter(child => child !== this); },
    }),
    addEventListener: (...args) => documentEvents.addEventListener(...args),
    removeEventListener: (...args) => documentEvents.removeEventListener(...args),
  };
  globalThis.window = { devicePixelRatio: 3, matchMedia: () => motion };
  globalThis.getComputedStyle = () => ({ position: host.style.position || 'static' });
  globalThis.requestAnimationFrame = callback => { frames.set(++nextFrame, callback); return nextFrame; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observer = this; }
    observe() {}
    disconnect() { this.disconnected = true; }
  };
});

// Existing drift/shimmer tests isolate those effects from dot expiration.
function createEffect(target, options = {}) {
  return new Bokeh(target, { ttl: false, ...options });
}

const layout = effect => effect.dots.map(({ sprite, ...dot }) => dot);

function advanceFrame(time) {
  assert.equal(frames.size, 1, 'exactly one animation callback should be scheduled');
  const [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback(time);
}

test('samples count, placement, colors and depth within configured bounds', () => {
  const counts = new Set();
  for (let seed = 0; seed < 50; seed++) {
    const effect = createEffect(host, { seed, colors: ['#123', '#aabbcc'], count: [3, 7], depth: 0.4, animate: false });
    counts.add(effect.dotCount);
    for (const dot of effect.dots) {
      assert.ok(dot.x >= 0 && dot.x < 1 && dot.y >= 0 && dot.y < 1);
      assert.ok(dot.z >= 0 && dot.z <= 0.4);
      assert.ok(['#123', '#aabbcc'].includes(dot.color));
    }
    effect.destroy();
  }
  assert.deepEqual([...counts].sort(), [3, 4, 5, 6, 7]);
});

test('a seed repeats a composition and a different seed changes it', () => {
  const effect = createEffect('#lights', { count: 5, seed: 'aurora' });
  const first = layout(effect);
  effect.regenerate();
  assert.deepEqual(layout(effect), first);
  effect.regenerate('ocean');
  assert.notDeepEqual(layout(effect), first);
  assert.equal(effect.config.seed, 'aurora');
  effect.destroy();
});

test('fixed and zero counts work; zero depth makes one depth plane', () => {
  const effect = createEffect(host, { count: 12, depth: 0 });
  assert.equal(effect.dotCount, 12);
  assert.ok(effect.dots.every(dot => dot.z === 0));
  effect.setOptions({ count: 0 });
  assert.equal(effect.dotCount, 0);
  effect.destroy();
});

test('invalid options fail without changing a live instance', () => {
  const effect = createEffect(host, { count: 5 });
  const original = effect.config;
  for (const options of [{ colors: [] }, { colors: ['red'] }, { count: [10, 2] }, { count: 1.5 }, { size: [0, 4] }, { blur: 2 }, { depth: NaN }, { opacity: -1 }, { pixelRatio: 0 }, { speed: -1 }, { shimmerSpeed: -1 }, { shimmerSpeed: 6 }, { shimmerSpeed: NaN }, { shimmerSpeed: '1' }, { seed: {} }, { animate: 'yes' }, { fps: 0 }, { fps: 61 }, { fps: 1.5 }, { fps: Infinity }, { fps: NaN }, { fps: '40' }, { ttl: 0 }, { ttl: [30, 10] }, { ttl: NaN }, { ttl: true }, { fadeDuration: -1 }, { fadeDuration: Infinity }]) {
    assert.throws(() => effect.setOptions(options), TypeError);
    assert.deepEqual(effect.config, original);
  }
  assert.throws(() => createEffect('#missing'), TypeError);
  effect.destroy();
});

test('external options and config copies cannot mutate the palette or ranges', () => {
  const colors = ['#fff'];
  const count = [3, 4];
  const effect = createEffect(host, { colors, count });
  colors[0] = '#000'; count[0] = 100;
  const copy = effect.config;
  copy.colors[0] = '#123'; copy.count[0] = 200; copy.size[0] = 300;
  assert.deepEqual(effect.config.colors, ['#fff']);
  assert.deepEqual(effect.config.count, [3, 4]);
  assert.equal(effect.config.size[0], 18);
  effect.destroy();
});

test('pause survives resizing, shuffling, and settings changes; play resumes one frame loop', () => {
  const effect = createEffect(host);
  assert.equal(frames.size, 1);
  effect.pause(); effect.regenerate(); effect.resize(); effect.setOptions({ blur: 0.2 });
  assert.equal(frames.size, 0);
  assert.equal(effect.isPaused, true);
  effect.play(); effect.play();
  assert.equal(frames.size, 1);
  effect.setOptions({ animate: false });
  assert.equal(frames.size, 0);
  effect.destroy();
});

test('with TTL disabled, reduced motion, hidden tabs, and zero speeds suspend animation without discarding the composition', () => {
  motion.matches = true;
  const effect = createEffect(host, { count: 3 });
  const original = layout(effect);
  assert.equal(frames.size, 0);
  motion.matches = false; motion.dispatchEvent(new Event('change'));
  assert.equal(frames.size, 1);
  document.hidden = true; documentEvents.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 0);
  document.hidden = false; documentEvents.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 1);
  effect.setOptions({ speed: 0, shimmerSpeed: 0 });
  assert.equal(frames.size, 0);
  assert.deepEqual(layout(effect), original);
  effect.destroy();
});

test('shimmer changes brightness while zero drift keeps lights in place', () => {
  const effect = createEffect(host, { count: 1, seed: 1, speed: 0, shimmerSpeed: 1 });
  let alpha;
  effect.context.drawImage = function () { alpha = this.globalAlpha; };
  effect.draw();
  const originalAlpha = alpha;
  const originalLayout = layout(effect);
  advanceFrame(0);
  for (let time = 25; time <= 15000; time += 25) {
    advanceFrame(time);
    if (alpha !== originalAlpha) break;
  }
  assert.notEqual(alpha, originalAlpha);
  assert.deepEqual(layout(effect), originalLayout);
  assert.equal(effect.isRunning, true);
  effect.destroy();
});

test('drift changes position while zero shimmer keeps brightness steady', () => {
  const effect = createEffect(host, { count: 1, seed: 1, speed: 1, shimmerSpeed: 0 });
  const dot = effect.dots[0];
  dot.x = 0.4; dot.vx = 9; dot.vy = 0;
  let alpha;
  effect.context.drawImage = function () { alpha = this.globalAlpha; };
  effect.draw();
  const originalAlpha = alpha;
  advanceFrame(0); advanceFrame(25);
  assert.ok(dot.x > 0.4);
  assert.equal(alpha, originalAlpha);
  effect.destroy();
});

test('adjusting either speed preserves the light arrangement and current brightness', () => {
  const effect = createEffect(host, { count: 1, seed: 1, shimmerSpeed: 1 });
  let alpha;
  effect.context.drawImage = function () { alpha = this.globalAlpha; };
  advanceFrame(0); advanceFrame(25);
  const originalAlpha = alpha;
  const originalLayout = layout(effect);
  for (const options of [{ speed: 2 }, { shimmerSpeed: 2 }, { shimmerSpeed: 0 }, { speed: 0 }]) {
    effect.setOptions(options);
    assert.equal(alpha, originalAlpha);
    assert.deepEqual(layout(effect), originalLayout);
  }
  assert.equal(frames.size, 0);
  effect.setOptions({ shimmerSpeed: 1 });
  assert.equal(frames.size, 1);
  effect.pause();
  effect.setOptions({ speed: 1, shimmerSpeed: 2 });
  assert.equal(frames.size, 0, 'changing speeds must not override Pause');
  effect.play();
  assert.equal(frames.size, 1);
  effect.destroy();
});

test('motion advances by elapsed time and wraps lights back into view', () => {
  const effect = createEffect(host, { count: 1, seed: 1, speed: 1, fps: 60 });
  const dot = effect.dots[0];
  dot.vx = 9; dot.vy = 0;
  const x = dot.x;
  advanceFrame(0); advanceFrame(1000 / 60);
  assert.ok(Math.abs(dot.x - (x + 9 / 60 / 900)) < 1e-10);
  dot.x = 3;
  advanceFrame(2000 / 60);
  assert.ok(dot.x < 0);
  effect.destroy();
});

test('FPS defaults to 40 and accepts only integer limits from 1 to 60', () => {
  const effect = createEffect(host);
  assert.equal(effect.config.fps, 40);
  const dots = effect.dots;
  effect.setOptions({ fps: 60 });
  assert.equal(effect.config.fps, 60);
  assert.equal(effect.dots, dots);
  effect.setOptions({ fps: 1 });
  assert.equal(effect.config.fps, 1);
  assert.throws(() => createEffect(host, { fps: 61 }), /fps/);
  effect.destroy();
});

test('render limits hold on 60–240 Hz displays without slowing drift', () => {
  let expectedBrightness;
  for (const refreshRate of [60, 90, 120, 144, 240]) {
    for (const fps of [1, 10, 40, 60]) {
      const effect = createEffect(host, { count: 1, seed: 1, speed: 1, fps });
      const dot = effect.dots[0];
      dot.x = 0.4; dot.vx = 9; dot.vy = 0;
      effect.shimmers.get(dot).wait = 0;
      let paints = 0;
      effect.draw = () => paints++;
      for (let frame = 0; frame <= refreshRate; frame++) advanceFrame(frame * 1000 / refreshRate);
      assert.equal(paints, fps, `${fps} FPS limit on a ${refreshRate} Hz display`);
      assert.ok(Math.abs(dot.x - 0.41) < 1e-10, `drift remains constant at ${fps} FPS on ${refreshRate} Hz`);
      const brightness = effect.shimmers.get(dot).brightness;
      expectedBrightness ??= brightness;
      assert.ok(Math.abs(brightness - expectedBrightness) < 1e-10, `shimmer timing remains constant at ${fps} FPS on ${refreshRate} Hz`);
      effect.destroy();
    }
  }
});

test('flickers brighten or dim and return to baseline within three seconds', () => {
  const effect = createEffect(host, { count: 1, seed: 'flicker', speed: 0, shimmerSpeed: 1 });
  const dot = effect.dots[0];
  let alpha;
  effect.context.drawImage = function () { alpha = this.globalAlpha; };
  const baseline = dot.opacity * effect.config.opacity;
  let min = Infinity, max = -Infinity, pulseStart = null, completed = 0;
  advanceFrame(0);
  for (let time = 25; time <= 120000; time += 25) {
    advanceFrame(time);
    min = Math.min(min, alpha / baseline);
    max = Math.max(max, alpha / baseline);
    const state = effect.shimmers.get(dot);
    if (state.active && pulseStart === null) pulseStart = time;
    if (!state.active && pulseStart !== null) {
      assert.ok(time - pulseStart <= 3000);
      assert.equal(alpha, baseline);
      completed++;
      pulseStart = null;
    }
  }
  assert.ok(min < 0.65, 'negative flickers visibly dim the light');
  assert.ok(max > 1.4, 'positive flickers visibly brighten the light');
  assert.ok(completed >= 5, 'short flickers repeat with rests at baseline');
  effect.destroy();
});

test('changing shimmer speed preserves an active pulse and its three-second limit', () => {
  const effect = createEffect(host, { count: 1, seed: 1, speed: 0, shimmerSpeed: 1 });
  const state = effect.shimmers.get(effect.dots[0]);
  advanceFrame(0);
  let time = 0;
  while (!state.active) { time += 25; advanceFrame(time); }
  const duration = state.duration;
  const brightness = state.brightness;
  effect.setOptions({ shimmerSpeed: 0.01 });
  assert.equal(state.brightness, brightness);
  assert.equal(state.duration, duration);
  advanceFrame(time);
  const start = time;
  while (state.active && time - start <= 3000) { time += 25; advanceFrame(time); }
  assert.equal(state.active, false);
  assert.equal(state.brightness, 1);
  assert.ok(time - start <= 3000, 'even very slow shimmer completes an active pulse within three seconds');
  effect.destroy();
});

test('each light starts with an independent random pause between zero and fifteen seconds', () => {
  const effect = createEffect(host, { count: 30, seed: 'pauses' });
  const waits = [...effect.shimmers.values()].map(state => state.wait);
  assert.ok(waits.every(wait => wait >= 0 && wait <= 15));
  assert.ok(Math.min(...waits) < 3 && Math.max(...waits) > 12);
  assert.equal(new Set(waits).size, 30);
  effect.destroy();
});

test('every completed pulse samples a new zero-to-fifteen-second rest at base brightness', () => {
  const effect = createEffect(host, { count: 1, shimmerSpeed: 0.5 });
  const state = effect.shimmers.get(effect.dots[0]);
  for (const random of [0, 0.25, 0.5, 0.999999999]) {
    effect.shimmerRandom = () => random;
    Object.assign(state, { active: true, age: 0, duration: 0.025, brightness: 0.5 });
    effect.updateShimmer(0.025);
    assert.equal(state.active, false);
    assert.equal(state.brightness, 1);
    assert.equal(state.wait, random * 15);
    const wait = state.wait;
    effect.updateShimmer(wait / 2);
    assert.equal(state.active, false);
    assert.equal(state.brightness, 1);
    effect.updateShimmer(wait / 2 + 0.0001);
    assert.equal(state.active, true);
    assert.ok(state.duration > 0 && state.duration <= 3);
  }
  effect.destroy();
});

test('rest timers use real seconds at every shimmer speed and freeze at zero', () => {
  const effect = createEffect(host, { count: 1, speed: 0 });
  const state = effect.shimmers.get(effect.dots[0]);
  for (const speed of [0.01, 0.5, 1, 5]) {
    effect.setOptions({ shimmerSpeed: speed });
    Object.assign(state, { active: false, wait: 2, brightness: 1 });
    effect.updateShimmer(1);
    assert.equal(state.wait, 1);
    assert.equal(state.active, false);
    effect.updateShimmer(1.01);
    assert.equal(state.active, true);
    assert.ok(state.duration > 0 && state.duration <= 3);
  }
  Object.assign(state, { active: false, wait: 2, brightness: 1 });
  effect.setOptions({ shimmerSpeed: 0 });
  effect.updateShimmer(1);
  assert.equal(state.wait, 2);
  effect.destroy();
});

test('zero shimmer and Pause freeze an active flicker; resuming continues it', () => {
  const effect = createEffect(host, { count: 1, seed: 1, speed: 1, shimmerSpeed: 1 });
  const state = effect.shimmers.get(effect.dots[0]);
  advanceFrame(0);
  let time = 0;
  while (state.brightness === 1) { time += 25; advanceFrame(time); }
  effect.setOptions({ shimmerSpeed: 0 });
  const brightness = state.brightness;
  advanceFrame(time); advanceFrame(time + 25);
  assert.equal(state.brightness, brightness);
  effect.setOptions({ shimmerSpeed: 1 });
  effect.pause();
  assert.equal(frames.size, 0);
  assert.equal(state.brightness, brightness);
  effect.play();
  advanceFrame(10000); advanceFrame(10025);
  assert.notEqual(state.brightness, brightness);
  effect.destroy();
});

test('lower-refresh displays cannot exceed their refresh rate', () => {
  const effect = createEffect(host, { fps: 60 });
  let paints = 0;
  effect.draw = () => paints++;
  for (let frame = 0; frame <= 30; frame++) advanceFrame(frame * 1000 / 30);
  assert.equal(paints, 30);
  effect.destroy();
});

test('pause and runtime FPS changes reset timing without reshuffling or catching up', () => {
  const effect = createEffect(host, { count: 1, speed: 1 });
  const dot = effect.dots[0];
  dot.x = 0.4; dot.vx = 9; dot.vy = 0;
  advanceFrame(0); advanceFrame(25);
  const beforePause = dot.x;
  effect.pause();
  effect.setOptions({ fps: 60 });
  assert.equal(effect.dots[0], dot);
  assert.equal(frames.size, 0);
  effect.play();
  advanceFrame(10000); advanceFrame(10001);
  assert.equal(dot.x, beforePause);
  advanceFrame(10000 + 1000 / 60);
  assert.ok(Math.abs(dot.x - beforePause - 9 / 60 / 900) < 1e-10);
  effect.destroy();
});

test('a stalled callback paints once and skips missed frame deadlines', () => {
  const effect = createEffect(host);
  let paints = 0;
  effect.draw = () => paints++;
  advanceFrame(0); advanceFrame(1000);
  assert.equal(paints, 1);
  advanceFrame(1001);
  assert.equal(paints, 1);
  advanceFrame(1025);
  assert.equal(paints, 2);
  effect.destroy();
});

test('size tracking caps DPR; motion-only changes preserve layout', () => {
  const effect = createEffect(host, { count: 4 });
  assert.equal(effect.canvas.width, 1800);
  const dots = effect.dots;
  effect.setOptions({ speed: 1, opacity: 0.2 });
  assert.equal(effect.dots, dots);
  host.getBoundingClientRect = () => ({ width: 400, height: 300 });
  observer.callback();
  assert.equal(effect.canvas.width, 800);
  assert.equal(effect.canvas.height, 600);
  effect.destroy();
});

test('destroy releases the canvas, frame loop, observer and event listeners', () => {
  const effect = createEffect(host);
  assert.equal(host.style.position, 'relative');
  effect.destroy(); effect.destroy();
  assert.equal(frames.size, 0);
  assert.equal(host.children.length, 0);
  assert.equal(host.style.position, '');
  assert.equal(observer.disconnected, true);
  assert.equal(effect.dotCount, 0);
  documentEvents.dispatchEvent(new Event('visibilitychange'));
  motion.dispatchEvent(new Event('change'));
  assert.equal(frames.size, 0);
  assert.throws(() => effect.regenerate(), /destroyed/);
  assert.throws(() => effect.play(), /destroyed/);
});

test('the classic script works without ES modules, a server, or network requests', async () => {
  const source = await readFile(new URL('../bokeh.js', import.meta.url), 'utf8');
  const sandbox = {
    document, window, getComputedStyle, requestAnimationFrame, cancelAnimationFrame, ResizeObserver,
  };
  runInNewContext(source, sandbox);
  assert.equal(typeof sandbox.Bokeh, 'function');
  const effect = new sandbox.Bokeh(host, { count: 7, colors: ['#fff'], animate: false });
  assert.equal(effect.dotCount, 7);
  assert.equal(effect.config.fps, 40);
  assert.equal(effect.config.shimmerSpeed, 0.5);
  assert.deepEqual(Array.from(effect.config.ttl), [10, 30]);
  assert.equal(effect.lifetimes.size, 7);
  assert.equal(host.children.length, 1);
  effect.destroy();
  assert.equal(host.children.length, 0);
});

test('lifetimes default to a random 10–30 seconds with independent seeded ages', () => {
  const ttl = [10, 30];
  const effect = new Bokeh(host, { count: 30, seed: 'lifetimes', ttl });
  assert.equal(effect.config.fadeDuration, 2);
  const initial = [...effect.lifetimes.values()].map(state => ({ ...state }));
  assert.ok(initial.every(({ ttl, age }) => ttl >= 10 && ttl <= 30 && age >= 0 && age < ttl));
  assert.equal(new Set(initial.map(state => state.ttl)).size, 30);
  assert.equal(new Set(initial.map(state => state.age)).size, 30);
  ttl[0] = 25;
  effect.config.ttl[0] = 20;
  assert.deepEqual(effect.config.ttl, [10, 30]);
  effect.regenerate();
  assert.deepEqual([...effect.lifetimes.values()], initial);
  effect.destroy();
});

test('rendered opacity fades smoothly from zero and back to zero over a dot lifetime', () => {
  const effect = new Bokeh(host, { count: 1, ttl: 10, fadeDuration: 2, speed: 0, shimmerSpeed: 0 });
  const dot = effect.dots[0];
  const state = effect.lifetimes.get(dot);
  const baseline = dot.opacity * effect.config.opacity;
  let alpha;
  effect.context.drawImage = function () { alpha = this.globalAlpha; };
  for (const [age, expected] of [[0, 0], [0.5, 0.15625], [1, 0.5], [2, 1], [5, 1], [8, 1], [9, 0.5], [9.5, 0.15625], [10, 0]]) {
    state.age = age;
    effect.draw();
    assert.ok(Math.abs(alpha / baseline - expected) < 1e-10, `opacity envelope at age ${age}`);
  }
  effect.destroy();
});

test('expiration replaces invisible dots, preserves count and depth ordering, and releases old state', () => {
  const effect = new Bokeh(host, { count: 12, seed: 'renewal', ttl: [1, 2], colors: ['#abc', '#123'] });
  const previous = [...effect.dots];
  for (const dot of previous) {
    const state = effect.lifetimes.get(dot);
    state.age = state.ttl;
    assert.equal(effect.lifetimeOpacity(dot), 0);
  }
  effect.updateLifetimes(0);
  assert.equal(effect.dotCount, 12);
  assert.equal(effect.lifetimes.size, 12);
  assert.equal(effect.shimmers.size, 12);
  for (const dot of previous) {
    assert.ok(!effect.dots.includes(dot));
    assert.equal(effect.lifetimes.has(dot), false);
    assert.equal(effect.shimmers.has(dot), false);
  }
  for (const [i, dot] of effect.dots.entries()) {
    assert.equal(effect.lifetimeOpacity(dot), 0, 'replacement begins fully transparent');
    assert.ok(['#abc', '#123'].includes(dot.color));
    assert.ok(dot.x >= 0 && dot.x < 1 && dot.y >= 0 && dot.y < 1);
    if (i > 0) assert.ok(effect.dots[i - 1].z >= dot.z);
  }
  effect.updateLifetimes(0.1);
  assert.ok(effect.dots.every(dot => effect.lifetimeOpacity(dot) > 0));
  for (let cycle = 0; cycle < 100; cycle++) effect.updateLifetimes(2);
  assert.equal(effect.dotCount, 12);
  assert.equal(effect.lifetimes.size, 12);
  assert.equal(effect.shimmers.size, 12);
  effect.destroy();
  assert.equal(effect.lifetimes.size, 0);
  assert.equal(effect.shimmers.size, 0);
});

test('short lifetimes clamp fade duration so the dot reaches full visibility halfway through', () => {
  const effect = new Bokeh(host, { count: 1, ttl: 1, fadeDuration: 30 });
  const dot = effect.dots[0];
  const state = effect.lifetimes.get(dot);
  for (const [age, expected] of [[0, 0], [0.25, 0.5], [0.5, 1], [0.75, 0.5], [1, 0]]) {
    state.age = age;
    assert.equal(effect.lifetimeOpacity(dot), expected);
  }
  effect.destroy();
});

test('lifetimes advance with zero drift and shimmer, and freeze on Pause, hidden tabs, and reduced motion', () => {
  const effect = new Bokeh(host, { count: 1, ttl: 30, speed: 0, shimmerSpeed: 0 });
  const state = effect.lifetimes.get(effect.dots[0]);
  state.age = 5;
  advanceFrame(0); advanceFrame(25);
  assert.equal(state.age, 5.025);
  effect.pause(); effect.resize(); effect.setOptions({ fps: 60 });
  assert.equal(frames.size, 0);
  assert.equal(state.age, 5.025);
  effect.play();
  advanceFrame(10000); advanceFrame(10000 + 1000 / 60);
  assert.ok(Math.abs(state.age - (5.025 + 1 / 60)) < 1e-10);
  const age = state.age;
  document.hidden = true; documentEvents.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 0);
  document.hidden = false; documentEvents.dispatchEvent(new Event('visibilitychange'));
  motion.matches = true; motion.dispatchEvent(new Event('change'));
  assert.equal(frames.size, 0);
  assert.equal(state.age, age);
  motion.matches = false; motion.dispatchEvent(new Event('change'));
  assert.equal(frames.size, 1);
  effect.setOptions({ ttl: false });
  assert.equal(frames.size, 0);
  assert.equal(effect.lifetimes.size, 0);
  effect.destroy();
});

test('TTL age is elapsed time and does not vary with the FPS limit', () => {
  for (const fps of [1, 10, 40, 60]) {
    const effect = new Bokeh(host, { count: 1, ttl: 30, speed: 0, shimmerSpeed: 0, fps });
    const state = effect.lifetimes.get(effect.dots[0]);
    state.age = 0;
    for (let frame = 0; frame <= 120; frame++) advanceFrame(frame * 1000 / 120);
    assert.ok(Math.abs(state.age - 1) < 1e-10, `${fps} FPS must advance one second of lifetime`);
    effect.destroy();
  }
});

test('the demo references existing local assets using classic script tags', async () => {
  const root = new URL('../', import.meta.url);
  const html = await readFile(new URL('index.html', root), 'utf8');
  assert.ok(!html.includes('type="module"'));
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(scripts, ['./bokeh.js', './demo/demo.js']);
  for (const path of [...scripts, './demo/style.css']) {
    assert.ok((await readFile(new URL(path, root), 'utf8')).length > 0);
  }
  const demo = await readFile(new URL('demo/demo.js', root), 'utf8');
  const css = await readFile(new URL('demo/style.css', root), 'utf8');
  assert.doesNotThrow(() => new Function(demo));
  assert.ok(!css.includes('@import'));
});
