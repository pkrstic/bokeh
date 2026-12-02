(() => {

const $ = id => document.getElementById(id);
const palettes = [
  { name: 'Aurora', colors: ['#74efce', '#4ebbd5', '#efaa78', '#ed738b'] },
  { name: 'Golden hour', colors: ['#ffcd70', '#f2a15a', '#ed7965', '#d688a0'] },
  { name: 'After hours', colors: ['#a786ed', '#748ef5', '#da80c7', '#65c8dc'] },
  { name: 'Ocean', colors: ['#55d8ca', '#53a8d8', '#79c6e8', '#b0e2d1'] },
];
let activePalette = palettes[0];
let toastTimer;
const effect = new Bokeh('#background', { colors: activePalette.colors, count: 50, size: [18, 90], opacity: 0.95 });

function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 2800);
}

function showSwatches() {
  $('color-swatches').replaceChildren(...activePalette.colors.map(color => {
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = color;
    swatch.title = color;
    return swatch;
  }));
  $('palette-name').textContent = activePalette.name;
  $('custom-colors').value = activePalette.colors.join(', ');
  $('custom-colors').removeAttribute('aria-invalid');
  $('color-error').hidden = true;
  for (const button of $('palette-buttons').children) {
    const active = button.dataset.name === activePalette.name;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  $('preview').setAttribute('aria-label', `Page background with bokeh lights in the ${activePalette.name} palette`);
}

for (const palette of palettes) {
  const button = document.createElement('button');
  button.className = 'palette-button';
  button.dataset.name = palette.name;
  button.title = palette.name;
  button.setAttribute('aria-label', `${palette.name} palette`);
  for (const color of palette.colors) {
    const dot = document.createElement('span');
    dot.style.background = color;
    button.append(dot);
  }
  button.addEventListener('click', () => {
    activePalette = palette;
    effect.setOptions({ colors: palette.colors });
    showSwatches();
    updateMeta();
    updateCode();
  });
  $('palette-buttons').append(button);
}

function readOptions() {
  const count = Number($('count').value);
  const size = Number($('size').value);
  return {
    count,
    size: [Math.round(size * 0.3), Math.round(size * 1.5)],
    depth: Number($('depth').value) / 100,
    blur: Number($('blur').value) / 100,
    ttl: [Math.round(Number($('lifetime').value) / 3), Number($('lifetime').value)],
    fadeDuration: 2,
    speed: Number($('speed').value) / 100,
    shimmerSpeed: Number($('shimmer-speed').value) / 100,
    fps: Number($('fps').value),
  };
}

function updateSliders() {
  for (const id of ['count', 'size', 'depth', 'blur', 'lifetime', 'speed', 'shimmer-speed', 'fps']) {
    const input = $(id);
    const value = Number(input.value);
    input.style.setProperty('--fill', `${(value - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
    const formatted = id === 'depth' || id === 'blur' ? `${value}%` : id === 'speed' || id === 'shimmer-speed' ? `${(value / 100).toFixed(1)}×` : id === 'lifetime' ? `${Math.round(value / 3)}–${value} s` : id === 'fps' ? `${value} FPS` : String(value);
    $(`${id}-value`).value = formatted;
    input.setAttribute('aria-valuetext', id === 'size' ? `${value} pixels` : formatted);
  }
}

function updateMeta() {
  $('pause').querySelector('span').textContent = effect.isPaused ? 'Play' : 'Pause';
  $('pause').setAttribute('aria-label', effect.isPaused ? 'Play animation' : 'Pause animation');
  $('pause').querySelector('path').setAttribute('d', effect.isPaused ? 'm7 4 9 6-9 6Z' : 'M7 5v10M13 5v10');
}

function codeText() {
  const options = readOptions();
  return `<div id="background" aria-hidden="true"\n  style="position: fixed; inset: 0; z-index: -1;\n         pointer-events: none; background: #0b121a;"></div>\n<script src="./bokeh.js"></script>\n<script>\nconst lights = new Bokeh('#background', {\n  colors: [${activePalette.colors.map(c => `'${c}'`).join(', ')}],\n  count: ${JSON.stringify(options.count)},\n  size: ${JSON.stringify(options.size)},\n  depth: ${options.depth},\n  blur: ${options.blur},\n  ttl: ${JSON.stringify(options.ttl)},\n  fadeDuration: ${options.fadeDuration},\n  speed: ${options.speed},\n  shimmerSpeed: ${options.shimmerSpeed},\n  fps: ${options.fps},\n  opacity: 0.95,\n});\n</script>`;
}

function updateCode() {
  const code = codeText();
  // Tokenize only known JavaScript literals, keeping custom values out of HTML.
  const tokens = code.split(/('[^']*'|\b(?:import|from|const|new)\b)/g);
  $('code-example').replaceChildren(...tokens.map(token => {
    if (!token.startsWith("'") && !/^(import|from|const|new)$/.test(token)) return document.createTextNode(token);
    const span = document.createElement('span');
    span.className = token.startsWith("'") ? 'code-string' : 'code-keyword';
    span.textContent = token;
    return span;
  }));
}

let pendingOptions = null;
function applyControls() {
  updateSliders();
  if (pendingOptions !== null) cancelAnimationFrame(pendingOptions);
  pendingOptions = requestAnimationFrame(() => {
    pendingOptions = null;
    effect.setOptions(readOptions());
    updateMeta();
    updateCode();
  });
}

for (const id of ['count', 'size', 'depth', 'blur', 'lifetime', 'speed', 'shimmer-speed', 'fps']) $(id).addEventListener('input', applyControls);

function applyCustomColors() {
  const colors = $('custom-colors').value.split(',').map(color => color.trim());
  try {
    if (colors.length > 12) throw new TypeError('Choose up to 12 colors.');
    effect.setOptions({ colors });
    activePalette = { name: 'Custom', colors };
    showSwatches();
    updateMeta();
    updateCode();
  } catch (error) {
    $('color-error').textContent = error.message;
    $('color-error').hidden = false;
    $('custom-colors').setAttribute('aria-invalid', 'true');
  }
}
$('apply-colors').addEventListener('click', applyCustomColors);
$('custom-colors').addEventListener('keydown', event => { if (event.key === 'Enter') applyCustomColors(); });

function shuffle() { effect.regenerate(); updateMeta(); }
$('regenerate').addEventListener('click', shuffle);
document.addEventListener('keydown', event => {
  if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(document.activeElement.tagName) && !document.activeElement.isContentEditable) shuffle();
});

$('pause').addEventListener('click', () => { effect.isPaused ? effect.play() : effect.pause(); updateMeta(); });
$('reset').addEventListener('click', () => {
  if (pendingOptions !== null) { cancelAnimationFrame(pendingOptions); pendingOptions = null; }
  for (const [id, value] of Object.entries({ count: 50, size: 60, depth: 80, blur: 55, lifetime: 30, speed: 50, 'shimmer-speed': 50, fps: 40 })) $(id).value = value;
  activePalette = palettes[0];
  effect.setOptions({ ...readOptions(), colors: activePalette.colors, animate: true });
  showSwatches(); updateSliders(); updateMeta(); updateCode();
});

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(codeText()); toast('Code copied. Bring a little light to your project.'); }
  catch { toast('Clipboard unavailable. Select and copy the example code.'); }
});

window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', updateMeta);
document.addEventListener('visibilitychange', updateMeta);
window.addEventListener('pagehide', () => {
  if (pendingOptions !== null) cancelAnimationFrame(pendingOptions);
  effect.destroy();
}, { once: true });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

showSwatches(); updateSliders(); updateMeta(); updateCode();
})();
