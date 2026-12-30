// Execute the actual controller with a minimal DOM. No network or audio playback.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

export async function loadGame() {
  globalThis.Matter = createRequire(import.meta.url)('../games/ragdoll-archers/vendor/matter.min.js');
  const base = new URL('../games/ragdoll-archers/', import.meta.url);
  const source = readFileSync(new URL('main.js', base), 'utf8');
  const bindings = {};
  for (const match of source.matchAll(/import\s+[\s\S]*?from\s+'([^']+)';/g)) {
    Object.assign(bindings, await import(new URL(match[1], base)));
  }
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) {
      const classes = new Set(['hidden']);
      const listeners = new Map();
      elements.set(id, {
        id, style: {}, dataset: {}, tagName: 'DIV', listeners,
        classList: {
          add: (...xs) => xs.forEach(x => classes.add(x)),
          remove: (...xs) => xs.forEach(x => classes.delete(x)),
          contains: x => classes.has(x),
          toggle(x, force = !classes.has(x)) { force ? classes.add(x) : classes.delete(x); },
        },
        addEventListener(name, fn) { listeners.set(name, fn); },
        setAttribute() {}, querySelectorAll() { return []; }, querySelector() { return null; },
        getContext() { return {}; },
        getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720 }; },
      });
    }
    return elements.get(id);
  };
  const timers = new Map();
  let timerId = 0;
  const window = { addEventListener() {}, devicePixelRatio: 1 };
  globalThis.window = window;
  const context = vm.createContext({
    ...bindings, window, console, performance,
    document: { getElementById: element, addEventListener() {}, documentElement: {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    requestAnimationFrame() {},
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(source.replace(/import\s+[\s\S]*?from\s+'[^']+';/g, ''), context);
  // Canvas rendering is verified separately; state transitions use the real world.
  vm.runInContext('renderer.render = () => {}; renderer.renderLobbyBackdrop = () => {};', context);
  return {
    run: code => vm.runInContext(code, context, { timeout: 5000 }),
    element,
    timers,
  };
}
