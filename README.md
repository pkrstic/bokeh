# bokeh-light

A dependency-free JavaScript library that paints gently drifting bokeh lights on a transparent canvas. Every composition has a random number of lights, random positions, randomized depth, and colors sampled from your palette.

**[Try the live demo](https://pkrstic.github.io/bokeh/)**

[![Softly blurred bokeh lights in the Aurora palette on a dark background](docs/preview.png)](https://pkrstic.github.io/bokeh/)

## Run the demo

Open **index.html** directly in your browser. No server, installation, build step, or internet connection is needed. Keep `bokeh.js` and the `demo/` folder alongside it.

The demo paints the lights across the entire page background, behind the content and translucent controls. It includes four palettes, custom hex colors, separate drift and shimmer controls, adjustable random lifetimes with soft fades, an exact light-count slider, pause/play, and a copyable background example that follows your settings. Press **R** to shuffle while outside an interactive control. Clipboard availability depends on your browser's local-file permissions.

## GitHub Pages

The demo can be hosted directly from the repository's `main` branch. In **Settings → Pages**, choose **Deploy from a branch**, then **main** and **/ (root)**. The included `.nojekyll` file keeps the site as plain static HTML, CSS, and JavaScript. Later pushes to `main` update the hosted demo automatically.

The same files continue to work when opened locally without a server.

## Use the library

Copy **bokeh.js** into your project and include it with a regular script tag. This works with both local HTML files and hosted websites.

```html
<div id="background" style="height: 500px; background: #0b121a;"></div>
<script src="./bokeh.js"></script>
<script>
  const lights = new Bokeh('#background', {
    colors: ['#74efce', '#4ebbd5', '#efaa78', '#ed738b'],
    count: [35, 65],
    size: [18, 85],
    depth: 0.8,
    blur: 0.55,
    ttl: [10, 30],
    fadeDuration: 2,
    speed: 0.5,
    shimmerSpeed: 0.5,
    fps: 40,
  });
</script>
```

For projects that use ES modules, the original module is also available:

```js
import Bokeh from './src/bokeh.js';
```

The target can be a selector or a DOM element. Give it a width and height. The library adds an absolutely positioned canvas, makes a static target relatively positioned, and automatically tracks the target's size. A dark background shows the lights best; the library's canvas itself stays transparent. Use a dedicated target behind your content.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `colors` | Mint, blue, peach, rose | Non-empty array of `#RGB` or `#RRGGBB` strings. Colors are sampled uniformly. |
| `count` | `[35, 65]` | Fixed integer or inclusive random `[min, max]` range, from 0 to 500. Sampled whenever a composition regenerates. |
| `size` | `[18, 85]` | Base radius in CSS pixels, fixed or an ascending range from 1 to 400. Depth scales the rendered radius. |
| `depth` | `0.8` | 0–1. Controls variation in distance, radius, softness, opacity, and movement. At 0, lights share one depth plane. |
| `blur` | `0.55` | 0–1. Optical softness. 0 produces defined discs. |
| `opacity` | `0.7` | 0–1. Overall intensity. |
| `ttl` | `[10, 30]` | Dot lifetime in seconds, including fades. Fixed number or ascending random range from 1 to 3600. Expired dots are replaced with new random positions, depth, size, color, and lifetime. `false` disables expiration and fades. |
| `fadeDuration` | `2` | Seconds for each soft fade-in and fade-out, from 0 to 30. Limited to half each dot's lifetime. 0 disables fades. |
| `speed` | `0.5` | 0–5. Drift speed only; 0 holds light positions still. |
| `shimmerSpeed` | `0.5` | 0–5. Pace of independent, randomized brightness pulses. Each cycle has a brighter-or-dimmer pulse lasting up to 3 seconds, followed by a random 0–15 second pause at base brightness. Higher speed shortens pulses; pauses always use real seconds. 0 freezes the pulse and pause timers. Independent of drift speed. |
| `fps` | `40` | Animation frame-rate limit. Integer from 1 to 60; values outside this range throw a `TypeError`. Actual FPS depends on the display and browser. |
| `seed` | `null` | Number or string for repeatable compositions. `null` uses `Math.random()`. |
| `animate` | `true` | Whether the effect starts playing. |
| `respectReducedMotion` | `true` | Render a still frame when the user prefers reduced motion. |
| `pixelRatio` | `2` | Maximum device pixel ratio, 1–3. |

Unknown options are ignored. Invalid supported values throw a `TypeError` before applying changes.

Each dot fades in, lives for its random TTL, fades out, and is replaced invisibly by a new dot that fades in. Lifetimes include both fades. Initial ages are staggered so lights expire independently and the scene is immediately visible. The chosen dot count stays constant, including dots currently fading. Lifetimes advance independently of drift and shimmer speed; Pause, hidden tabs, and reduced-motion preference freeze all animation timers. Use `ttl: false` to keep the same dots indefinitely.

Each light has its own shimmer cycle. At the default speed, a pulse duration is sampled uniformly from 0–3 seconds, with a 1 ms minimum to keep the animation progressing. A pulse returns to the light's base brightness before a new pause is sampled uniformly from 0–15 seconds. Initial pauses are randomized too, so lights do not start together. Speed changes affect the duration of future pulses, capped at 3 seconds; an active pulse keeps its duration. Pause and zero shimmer speed freeze the current cycle and resume it without jumping ahead.

```js
lights.setOptions({ colors: ['#ffd28a', '#f58d73'], count: [20, 50] });
lights.regenerate();                // New random composition (or repeat configured seed)
lights.regenerate('my-composition'); // One-off repeatable layout; does not change config.seed
lights.pause();
lights.play();                     // Continues to respect reduced-motion preference
lights.setOptions({ fps: 60 });     // Change the frame-rate limit without reshuffling
lights.setOptions({ speed: 0, shimmerSpeed: 1 }); // Stationary lights with brightness shimmer
lights.setOptions({ speed: 1, shimmerSpeed: 0 }); // Drifting lights with steady brightness
lights.resize();                   // Usually unnecessary: ResizeObserver handles this
console.log(lights.dotCount);       // Actual generated number of lights
console.log(lights.config);         // Defensive copy of current options
console.log(lights.isPaused);       // Explicit pause state
console.log(lights.isRunning);      // Whether animation is currently scheduled
const canvas = lights.canvas;      // For custom export or compositing
lights.destroy();                  // Release canvas, observer, event listeners, and RAF
```

`setOptions()` regenerates for changes to the palette, count, size, depth, blur, seed, or TTL. Drift speed, shimmer speed, opacity, and FPS changes preserve the current layout and current brightness phase. Both speeds default to 0.5 and can be adjusted separately. Setting both speeds to 0 stops drift and shimmer; TTL fades and replacements continue unless `ttl` is `false`. Pause freezes drift, shimmer, and lifetimes together. Animation defaults to a 40 FPS limit and never accepts a limit above 60. Lowering the limit preserves drift speed: movement uses elapsed time rather than the number of frames. Initial rendering, resizing, and explicit settings changes still repaint immediately. Pause persists through regeneration and resizing. `setOptions({ animate: true })` or `play()` resumes playback. Hidden tabs automatically stop requesting animation frames. Call `destroy()` on unmount; repeated calls are safe. Do not reuse a destroyed instance.

The library requires a modern browser with Canvas 2D (including the canvas `filter` property), `ResizeObserver`, and `MediaQueryList.addEventListener`. There are no runtime dependencies or network requests.

## Development

Node.js 18 or newer is only needed to run tests or rebuild the checked-in classic script after editing `src/bokeh.js`. The demo uses the included build immediately.

```sh
npm run build
npm test
npm run check
```

MIT licensed.
