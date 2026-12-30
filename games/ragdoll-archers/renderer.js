// Studio-grade minimalist cold-stone Canvas 2D renderer for Ragdoll Archers v2.
// Consumes unified snapshot state for local host, interpolated client, and live lobby backdrop.

import {
  WORLD_W,
  WORLD_H,
  DT_MS,
  MIN_DRAW,
  GRAVITY_Y,
  GRAVITY_SCALE,
  ARROW_AIR_FRICTION,
  PART_NAMES,
  ARROWS,
  ARENAS,
  arrowSpeedFromPower,
} from './arrows.js';
import { CHESTPLATE_MAX_DURABILITY, BUCKLER_MAX_DURABILITY } from './equipment.js';
import {
  BOSS_ARROWS,
  drawBossHeadDecor,
  drawBossTorsoDecor,
  drawTowerShield,
  drawSiegeCrossbow,
  drawBossProjectile,
  drawMiniCracker,
  drawSniperLaserSight,
} from './bosses.js';

const PART_INDEX = Object.fromEntries(PART_NAMES.map((n, i) => [n, i]));

const PALETTE_P1 = { scarf: '#38bdf8', scarfDark: '#0284c7', accent: '#7dd3fc' };
const PALETTE_P2 = { scarf: '#f87171', scarfDark: '#dc2626', accent: '#fca5a5' };
const PALETTE_BOSS = { scarf: '#facc15', scarfDark: '#b45309', accent: '#fef08a' };

const BALLOON_COLORS = ['#f472b6', '#38bdf8', '#facc15', '#4ade80', '#a78bfa', '#fb923c'];

const MAX_PLATFORM_DECALS = 96;
const MAX_LIMB_DECALS_PER_PLAYER = 26;
const MAX_PARTICLES = 280;
const TRAIL_MAX_POINTS = 14;

/**
 * Deterministic pseudo-random helper for stable stone geometry and cracks.
 */
function seededRand(seed) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Inline SVG icons for all 12 custom arrows — used in HUD 6-slot dock & Lobby 12->6 loadout picker.
 */
export function drawArrowIconSVG(arrowId) {
  const id = ARROWS[arrowId] ? arrowId : 'default';
  const wrap = (inner) =>
    `<svg viewBox="0 0 48 48" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`;

  switch (id) {
    case 'default':
      return wrap(`
        <g transform="translate(24 24) rotate(-38)">
          <line x1="-18" y1="0" x2="12" y2="0" stroke="#e2e8f0" stroke-width="3.2" stroke-linecap="round"/>
          <polygon points="20,0 10,-5 12,0 10,5" fill="#f8fafc" stroke="#1e293b" stroke-width="1"/>
          <path d="M-12 0 L-19 -5 L-15 0 L-19 5 Z" fill="#cbd5e1"/>
        </g>
      `);
    case 'poison':
      return wrap(`
        <g transform="translate(24 24) rotate(-38)">
          <line x1="-18" y1="0" x2="10" y2="0" stroke="#d1fae5" stroke-width="3" stroke-linecap="round"/>
          <path d="M-12 0 L-19 -5 L-15 0 L-19 5 Z" fill="#4ade80"/>
          <polygon points="20,0 9,-5.5 11,0 9,5.5" fill="#22c55e" stroke="#14532d" stroke-width="1"/>
          <circle cx="13" cy="6.5" r="2.6" fill="#4ade80"/>
          <circle cx="6" cy="-5.8" r="1.8" fill="#86efac"/>
        </g>
      `);
    case 'electro':
      return wrap(`
        <g transform="translate(24 24) rotate(-38)">
          <line x1="-18" y1="0" x2="9" y2="0" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round"/>
          <path d="M-12 0 L-19 -5 L-15 0 L-19 5 Z" fill="#38bdf8"/>
          <path d="M8 -6 L19 -2 L13 0 L19 2 L8 6 L11 0 Z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1"/>
          <polyline points="2,-9 6,-4 1,-2 5,3" stroke="#7dd3fc" stroke-width="1.6" stroke-linecap="round"/>
        </g>
      `);
    case 'balloon':
      return wrap(`
        <path d="M29 18 Q24 28 18 35" stroke="#cbd5e1" stroke-width="1.6" stroke-linecap="round"/>
        <ellipse cx="29" cy="14" rx="9" ry="10.5" fill="#f472b6" stroke="#fbcfe8" stroke-width="1.2"/>
        <ellipse cx="25.5" cy="10.5" rx="2.6" ry="4" transform="rotate(-24 25.5 10.5)" fill="rgba(255,255,255,0.48)"/>
        <polygon points="29,24.5 26.8,27 31.2,27" fill="#ec4899"/>
        <g transform="translate(15 34) rotate(-38)">
          <line x1="-10" y1="0" x2="8" y2="0" stroke="#f8fafc" stroke-width="2.6" stroke-linecap="round"/>
          <polygon points="12,0 6,-3.5 6,3.5" fill="#f472b6"/>
        </g>
      `);
    case 'axe':
      return wrap(`
        <g transform="translate(24 24) rotate(-34)">
          <rect x="-20" y="-2.2" width="32" height="4.4" rx="2" fill="#78716c" stroke="#1e293b" stroke-width="1"/>
          <path d="M4 -12 Q18 -14 17 0 Q18 14 4 12 L7 0 Z" fill="#cbd5e1" stroke="#334155" stroke-width="1.4"/>
          <path d="M4 -12 Q-6 -12 -5 0 Q-6 12 4 12 L1 0 Z" fill="#94a3b8" stroke="#334155" stroke-width="1.4"/>
          <path d="M13 -9 Q16 0 13 9" stroke="#f8fafc" stroke-width="1.6" stroke-linecap="round"/>
        </g>
      `);
    case 'chainsaw':
      return wrap(`
        <g transform="translate(24 24) rotate(-32)">
          <rect x="-17" y="-7" width="17" height="14" rx="3" fill="#f97316" stroke="#1e293b" stroke-width="1.3"/>
          <rect x="-14" y="-4" width="6" height="8" rx="1.5" fill="#1e293b"/>
          <path d="M0 -4 L15 -4 A4 4 0 0 1 15 4 L0 4 Z" fill="#cbd5e1" stroke="#334155" stroke-width="1.4"/>
          <line x1="2" y1="-4.5" x2="15" y2="-4.5" stroke="#475569" stroke-width="2" stroke-dasharray="2.4 2"/>
          <line x1="2" y1="4.5" x2="15" y2="4.5" stroke="#475569" stroke-width="2" stroke-dasharray="2.4 2"/>
        </g>
      `);
    case 'tnt':
      return wrap(`
        <g transform="translate(24 24) rotate(-32)">
          <rect x="-11" y="-8" width="22" height="16" rx="2.5" fill="#ef4444" stroke="#1e293b" stroke-width="1.4"/>
          <rect x="-6" y="-8" width="4" height="16" fill="#fef2f2"/>
          <rect x="2" y="-8" width="4" height="16" fill="#fef2f2"/>
          <line x1="-11" y1="-3" x2="11" y2="-3" stroke="#1e293b" stroke-width="1.8"/>
          <line x1="-11" y1="3" x2="11" y2="3" stroke="#1e293b" stroke-width="1.8"/>
          <circle cx="15" cy="0" r="3.4" fill="#fde047"/>
          <path d="M11 0 L15 0" stroke="#78350f" stroke-width="2"/>
        </g>
      `);
    case 'mace':
      return wrap(`
        <g transform="translate(24 24) rotate(-36)">
          <line x1="-18" y1="0" x2="3" y2="0" stroke="#94a3b8" stroke-width="2.6" stroke-dasharray="4 2.6" stroke-linecap="round"/>
          <circle cx="10" cy="0" r="8.2" fill="#475569" stroke="#1e293b" stroke-width="1.4"/>
          <polygon points="10,-12 12.5,-7 7.5,-7" fill="#e2e8f0"/>
          <polygon points="10,12 12.5,7 7.5,7" fill="#e2e8f0"/>
          <polygon points="22,0 16.5,-2.5 16.5,2.5" fill="#e2e8f0"/>
          <circle cx="7.5" cy="-3" r="2.2" fill="rgba(255,255,255,0.28)"/>
        </g>
      `);
    case 'vampire':
      return wrap(`
        <g transform="translate(24 24) rotate(-38)">
          <line x1="-16" y1="0" x2="10" y2="0" stroke="#450a0a" stroke-width="3.2" stroke-linecap="round"/>
          <path d="M-8 0 Q-14 -11 -20 -8 Q-17 -3 -13 0 Q-17 3 -20 8 Q-14 11 -8 0 Z" fill="#e11d48" stroke="#881337" stroke-width="1"/>
          <polygon points="20,0 8,-6 11,0 8,6" fill="#fb7185" stroke="#881337" stroke-width="1"/>
          <circle cx="12" cy="0" r="2" fill="#fff1f2"/>
        </g>
      `);
    case 'magnet':
      return wrap(`
        <g transform="translate(24 24) rotate(-36)">
          <line x1="-18" y1="0" x2="-2" y2="0" stroke="#e2e8f0" stroke-width="3" stroke-linecap="round"/>
          <path d="M-2 -8 L8 -8 A8 8 0 0 1 8 8 L-2 8" stroke="#3b82f6" stroke-width="5" stroke-linecap="butt"/>
          <path d="M8 -8 A8 8 0 0 1 16 0" stroke="#ef4444" stroke-width="5"/>
          <path d="M-2 -8 L8 -8" stroke="#ef4444" stroke-width="5"/>
          <rect x="-5" y="-10.5" width="4" height="5" fill="#f1f5f9"/>
          <rect x="-5" y="5.5" width="4" height="5" fill="#f1f5f9"/>
        </g>
      `);
    case 'shot':
      return wrap(`
        <g transform="translate(24 24) rotate(-34)">
          <polygon points="18,0 2,-5 -10,-3 -10,3 2,5" fill="#fbbf24" stroke="#78350f" stroke-width="1.2"/>
          <polygon points="16,-9 4,-11 -6,-8 4,-6" fill="#fde68a" opacity="0.88"/>
          <polygon points="16,9 4,11 -6,8 4,6" fill="#fde68a" opacity="0.88"/>
          <line x1="-16" y1="0" x2="-8" y2="0" stroke="#fef3c7" stroke-width="2.4" stroke-linecap="round"/>
        </g>
      `);
    case 'laser':
      return wrap(`
        <line x1="24" y1="4" x2="24" y2="44" stroke="#ff2a55" stroke-width="3.2" opacity="0.85" stroke-linecap="round"/>
        <line x1="4" y1="24" x2="44" y2="24" stroke="#ff2a55" stroke-width="3.2" opacity="0.85" stroke-linecap="round"/>
        <line x1="24" y1="4" x2="24" y2="44" stroke="#ffe4e6" stroke-width="1.1"/>
        <line x1="4" y1="24" x2="44" y2="24" stroke="#ffe4e6" stroke-width="1.1"/>
        <circle cx="24" cy="24" r="7.5" fill="#1e293b" stroke="#ff2a55" stroke-width="2"/>
        <circle cx="24" cy="24" r="3.4" fill="#ff2a55"/>
        <circle cx="24" cy="24" r="1.4" fill="#ffffff"/>
      `);
  }
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.settings = { blood: true, shake: true };

    this.time = 0;
    this.particles = [];
    this.texts = [];
    this.banner = null;
    this.bossHudBottom = null;
    this.electricArcs = [];
    this.vampOrbs = [];
    this.trails = new Map();
    this.platformDecals = [];
    this.limbDecals = new Map();
    this.scarves = new Map();

    this.shake = 0;
    this.hitFlash = 0;
    this.lastArenaIndex = 0;
    this.focusPoint = { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };
    this.cam = { x: WORLD_W * 0.5, y: WORLD_H * 0.5, zoom: 1 };
    this.view = { w: WORLD_W, h: WORLD_H, dpr: 1, scale: 1, offsetX: 0, offsetY: 0 };

    this._initAtmosphere();
    this._initArtAssets();
    this._buildLobbyScene();
    this.resize();
  }

  _initArtAssets() {
    this.bgImages = {};
    this.bossAvatars = {};
    if (typeof Image !== 'function') return;

    const loadImg = (src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
      return img;
    };

    this.bgImages = {
      moon: loadImg('./assets/bg-moon.webp'),
      storm: loadImg('./assets/bg-storm.webp'),
      ember: loadImg('./assets/bg-ember.webp'),
    };
    this.bossAvatars = {
      colossus: loadImg('./assets/boss-colossus.webp'),
      bulwark: loadImg('./assets/boss-bulwark.webp'),
      sniper: loadImg('./assets/boss-sniper.webp'),
      siege: loadImg('./assets/boss-siege.webp'),
      pyro: loadImg('./assets/boss-pyro.webp'),
    };
  }

  _resolveBackdropTheme(state) {
    if (state && state.bi && state.bi.mh > 0) return 'ember';
    const arena = this._getArena(state);
    if (arena && (arena.id === 'fortress_gap' || arena.id === 'sky_bridges' || arena.id === 'narrow_peaks')) {
      return 'storm';
    }
    return 'moon';
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width > 1 ? rect.width : WORLD_W;
    const h = rect.height > 1 ? rect.height : WORLD_H;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    const scale = Math.min(w / WORLD_W, h / WORLD_H);
    this.view = {
      w,
      h,
      dpr,
      scale,
      offsetX: (w - WORLD_W * scale) * 0.5,
      offsetY: (h - WORLD_H * scale) * 0.5,
    };
    this.refreshBossHudOffset(null, rect.top);
  }

  refreshBossHudOffset(hudEl = null, canvasTop = null) {
    const hud = hudEl || (typeof document !== 'undefined' ? document.getElementById('bossHudBar') : null);
    if (!hud || hud.classList?.contains('hidden') || typeof hud.getBoundingClientRect !== 'function') {
      this.bossHudBottom = null;
      return null;
    }
    const cTop = typeof canvasTop === 'number'
      ? canvasTop
      : (typeof this.canvas?.getBoundingClientRect === 'function' ? this.canvas.getBoundingClientRect().top : NaN);
    const bottom = hud.getBoundingClientRect().bottom - cTop;
    this.bossHudBottom = Number.isFinite(bottom) && bottom > 0 ? bottom : null;
    return this.bossHudBottom;
  }

  clientToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width > 1 ? rect.width : WORLD_W;
    const h = rect.height > 1 ? rect.height : WORLD_H;
    const scale = Math.min(w / WORLD_W, h / WORLD_H);
    const offsetX = (w - WORLD_W * scale) * 0.5;
    const offsetY = (h - WORLD_H * scale) * 0.5;
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale,
    };
  }

  _syncViewport() {
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    if (cw > 1 && ch > 1 && (Math.abs(cw - this.view.w) > 0.5 || Math.abs(ch - this.view.h) > 0.5)) {
      this.resize();
    }
  }

  _initAtmosphere() {
    const r = seededRand(1337);
    this.dust = Array.from({ length: 48 }, () => ({
      nx: r(),
      ny: r(),
      r: 0.9 + r() * 2.1,
      nvx: (-4 + r() * 8) / WORLD_W,
      nvy: (-5 - r() * 8) / WORLD_H,
      a: 0.1 + r() * 0.25,
      phase: r() * Math.PI * 2,
    }));

    // 3 parallax distant floating stone pillar silhouette layers extended past viewport edges
    this.pillarLayers = [
      { speed: 0.04, color: '#141a23', items: this._makePillars(11, 101, 58, 120, 170, 390) },
      { speed: 0.09, color: '#10151c', items: this._makePillars(9, 209, 82, 160, 220, 440) },
      { speed: 0.16, color: '#0c1016', items: this._makePillars(8, 317, 110, 210, 290, 500) },
    ];

    this.platformCache = new Map();
  }

  _makePillars(count, seed, minW, maxW, minY, maxY) {
    const r = seededRand(seed);
    const items = [];
    const startX = -WORLD_W * 0.65;
    const spanX = WORLD_W * 2.3;
    for (let i = 0; i < count; i++) {
      const w = minW + r() * (maxW - minW);
      const x = startX + (i / count) * spanX + (r() - 0.5) * 90;
      const y = minY + r() * (maxY - minY);
      const h = WORLD_H - y + 640;
      items.push({ x, y, w, h, topSlope: (r() - 0.5) * 26, notch: 0.25 + r() * 0.5 });
    }
    return items;
  }

  _buildLobbyScene() {
    this.lobbyArrows = [
      { x: 240, y: 210, vx: 72, vy: -8, type: 'default', age: 0 },
      { x: 1020, y: 175, vx: -64, vy: 12, type: 'vampire', age: 2.2 },
    ];
  }

  setSettings({ blood, shake } = {}) {
    if (typeof blood === 'boolean') this.settings.blood = blood;
    if (typeof shake === 'boolean') this.settings.shake = shake;
    if (!this.settings.blood) {
      this.platformDecals = [];
      this.limbDecals.clear();
    }
  }

  clearEffects() {
    this.particles = [];
    this.texts = [];
    this.banner = null;
    this.bossHudBottom = null;
    this.electricArcs = [];
    this.vampOrbs = [];
    this.trails.clear();
    this.scarves.clear();
    this.shake = 0;
    this.hitFlash = 0;
  }

  clearDecals() {
    this.platformDecals = [];
    this.limbDecals.clear();
  }

  _archerKey(p, fallbackIdx = 0) {
    return p && p.id !== undefined && p.id !== null ? p.id : fallbackIdx;
  }

  _getArena(state) {
    if (state && typeof state.ai === 'number' && ARENAS[state.ai]) {
      return ARENAS[state.ai];
    }
    if (state && typeof state.m === 'string') {
      const found = ARENAS.find((a) => a.id === state.m);
      if (found) return found;
    }
    return ARENAS[this.lastArenaIndex] || ARENAS[0];
  }

  _getPlatformShape(plat) {
    const key = `${plat.x}:${plat.y}:${plat.w}:${plat.h}:${plat.seed || 1}:${plat.kind || 'stone'}`;
    if (this.platformCache.has(key)) return this.platformCache.get(key);

    const r = seededRand((plat.seed || 1) * 97 + Math.round(plat.x + plat.y));
    const hw = plat.w * 0.5;
    const hh = plat.h * 0.5;
    const isPillar = plat.kind === 'pillar';

    const underside = [];
    const segs = isPillar ? Math.max(3, Math.floor(plat.w / 24)) : Math.max(5, Math.floor(plat.w / 46));
    const deepMin = isPillar ? 26 : 36;
    const deepMax = isPillar ? 68 : 108;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const px = -hw + t * plat.w;
      const edgeFade = Math.sin(t * Math.PI);
      const depth = i === 0 || i === segs ? 4 : deepMin + edgeFade * (deepMax - deepMin) * (0.45 + r() * 0.7);
      underside.push({ x: px, y: hh + depth });
    }

    const cracks = [];
    const crackCount = isPillar ? 2 : 3 + Math.floor(r() * 4);
    for (let i = 0; i < crackCount; i++) {
      const sx = -hw + 14 + r() * Math.max(10, plat.w - 28);
      const sy = -hh + 6 + r() * Math.max(8, plat.h - 14);
      const pts = [{ x: sx, y: sy }];
      let cx = sx;
      let cy = sy;
      const steps = 2 + Math.floor(r() * 3);
      for (let j = 0; j < steps; j++) {
        cx += (r() - 0.5) * 18;
        cy += 4 + r() * 11;
        pts.push({ x: clamp(cx, -hw + 6, hw - 6), y: clamp(cy, -hh + 5, hh + 24) });
      }
      cracks.push(pts);
    }

    const pebbles = [];
    const pebbleCount = isPillar ? 2 : 4 + Math.floor(r() * 5);
    for (let i = 0; i < pebbleCount; i++) {
      pebbles.push({
        x: -hw + 10 + r() * Math.max(8, plat.w - 20),
        y: -hh - 1.5,
        rx: 2 + r() * 4.5,
        ry: 1.2 + r() * 2.1,
      });
    }

    const shape = { underside, cracks, pebbles };
    this.platformCache.set(key, shape);
    return shape;
  }

  applyEvents(events) {
    if (!events || !events.length) return;

    for (const ev of events) {
      switch (ev.e) {
        case 'hit': {
          const isBlast = ev.kind === 'blast';
          const isCrit = ev.dmg >= 28;
          this._spawnBurst(ev.x, ev.y, isBlast ? '#fb923c' : '#cbd5e1', isBlast ? 12 : 7, isBlast ? 5.2 : 3.8);
          if (this.settings.blood && !isBlast) {
            this._spawnBloodSpray(ev.x, ev.y, isCrit ? 12 : 7, isCrit ? 5.5 : 3.8, ev.p);
          }
          if (ev.dmg > 0 && !ev.ff) {
            this.texts.push({
              x: ev.x + (Math.random() - 0.5) * 14,
              y: ev.y - 14,
              text: `-${Math.round(ev.dmg)}`,
              color: isCrit ? '#fde047' : isBlast ? '#fdba74' : '#fca5a5',
              size: isCrit ? 24 : 20,
              life: 0.85,
              maxLife: 0.85,
            });
          }
          this._addShake(isBlast ? 7 : isCrit ? 6 : 3.8);
          break;
        }
        case 'blood_splat': {
          if (this.settings.blood) {
            this._spawnBloodSpray(ev.x, ev.y, ev.count || 10, 4.4, ev.p);
            this._stampDecalNear(ev.x, ev.y, ev.r || 6);
          }
          break;
        }
        case 'headshot': {
          if (this.settings.blood) {
            this._spawnBloodSpray(ev.x, ev.y, 18, 6.4, ev.p);
          }
          this._spawnBurst(ev.x, ev.y, '#fde047', 12, 5.6);
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 8,
            maxR: 54,
            color: '#f8fafc',
            life: 0.28,
            maxLife: 0.28,
          });
          this.texts.push({
            x: ev.x,
            y: ev.y - 24,
            text: `-${Math.round(ev.dmg || 0)}!`,
            color: '#fde047',
            size: 29,
            life: 1.05,
            maxLife: 1.05,
          });
          this.banner = {
            text: 'HEADSHOT!',
            sub: '',
            x: clamp(ev.x, 160, WORLD_W - 160),
            y: clamp(ev.y - 60, 100, WORLD_H - 220),
            color: '#fde047',
            life: 1.15,
            maxLife: 1.15,
          };
          this.focusPoint = { x: ev.x, y: ev.y };
          this.hitFlash = 0.22;
          this._addShake(11);
          break;
        }
        case 'helmet_pop': {
          this._spawnBurst(ev.x, ev.y, '#e2e8f0', 12, 5.0);
          this._spawnBurst(ev.x, ev.y, '#94a3b8', 6, 3.6);
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 6,
            maxR: 34,
            color: '#cbd5e1',
            life: 0.22,
            maxLife: 0.22,
          });
          this.texts.push({
            x: ev.x,
            y: ev.y - 28,
            text: '盔碎!',
            color: '#e2e8f0',
            size: 16,
            life: 0.72,
            maxLife: 0.72,
          });
          this._addShake(5.5);
          break;
        }
        case 'armor_hit': {
          this._spawnBurst(ev.x, ev.y, '#e2e8f0', 7, 4.4);
          this._spawnBurst(ev.x, ev.y, '#fde047', 4, 3.6);
          this._addShake(2.5);
          break;
        }
        case 'armor_break': {
          const shards = ['#cbd5e1', '#94a3b8', '#475569', '#f8fafc'];
          for (let i = 0; i < 14; i++) {
            const a = Math.random() * Math.PI * 2;
            const s = 2.4 + Math.random() * 5.6;
            const life = 0.52 + Math.random() * 0.4;
            this.particles.push({
              kind: 'confetti',
              x: ev.x,
              y: ev.y,
              vx: Math.cos(a) * s,
              vy: Math.sin(a) * s - 2.4,
              rot: Math.random() * Math.PI,
              vrot: (Math.random() - 0.5) * 16,
              w: 6 + Math.random() * 4,
              h: 3 + Math.random() * 3.5,
              color: shards[i % shards.length],
              life,
              maxLife: life,
            });
          }
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 8,
            maxR: 46,
            color: '#cbd5e1',
            life: 0.28,
            maxLife: 0.28,
          });
          this.texts.push({
            x: ev.x,
            y: ev.y - 26,
            text: '护甲碎裂!',
            color: '#e2e8f0',
            size: 18,
            life: 0.9,
            maxLife: 0.9,
          });
          this._addShake(7.5);
          break;
        }
        case 'gold_gain': {
          this._spawnBurst(ev.x, ev.y, '#facc15', 10, 4.0);
          const baseY = Math.min(ev.y, WORLD_H - 72);
          if (ev.hsAmt > 0 && ev.baseAmt > 0) {
            this.texts.push({
              x: ev.x,
              y: baseY - 34,
              text: `+${ev.baseAmt}G`,
              color: '#facc15',
              size: 22,
              life: 1.25,
              maxLife: 1.25,
            });
            this.texts.push({
              x: ev.x,
              y: baseY - 58,
              text: `+${ev.hsAmt}G 爆头`,
              color: '#fef08a',
              size: 17,
              life: 1.38,
              maxLife: 1.38,
            });
          } else {
            const isBossKill = ev.reason === 'boss_kill';
            this.texts.push({
              x: ev.x,
              y: baseY - 34,
              text: `+${ev.amt || 10}G`,
              color: '#facc15',
              size: isBossKill ? 26 : 21,
              life: isBossKill ? 1.4 : 1.2,
              maxLife: isBossKill ? 1.4 : 1.2,
            });
          }
          break;
        }
        case 'friendly_fire': {
          this._spawnBurst(ev.x, ev.y, '#f59e0b', 10, 4.6);
          this.texts.push({
            x: ev.x,
            y: ev.y - (ev.headshot ? 48 : 30),
            text: `误伤! -${Math.round(ev.dmg || 0)}`,
            color: '#f59e0b',
            size: 22,
            life: 1.3,
            maxLife: 1.3,
          });
          break;
        }
        case 'bow_block': {
          this._spawnBurst(ev.x, ev.y, '#fef08a', 10, 5.4);
          this._spawnBurst(ev.x, ev.y, '#f8fafc', 6, 4.2);
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 4,
            maxR: 28,
            color: '#bae6fd',
            life: 0.18,
            maxLife: 0.18,
          });
          this.texts.push({
            x: ev.x,
            y: ev.y - 22,
            text: 'BLOCK!',
            color: '#7dd3fc',
            size: 16,
            life: 0.65,
            maxLife: 0.65,
          });
          this._addShake(3.2);
          break;
        }
        case 'shield_block': {
          this._spawnBurst(ev.x, ev.y, '#e2e8f0', 11, 5.6);
          this._spawnBurst(ev.x, ev.y, '#38bdf8', 6, 4.4);
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 5,
            maxR: 32,
            color: '#38bdf8',
            life: 0.2,
            maxLife: 0.2,
          });
          this.texts.push({
            x: ev.x,
            y: ev.y - 24,
            text: '格挡!',
            color: '#bae6fd',
            size: 16,
            life: 0.62,
            maxLife: 0.62,
          });
          this._addShake(3.6);
          break;
        }
        case 'sniper_lock': {
          this._spawnBurst(ev.x, ev.y, '#ff2a55', 8, 3.8);
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 18,
            maxR: 48,
            color: '#ff2a55',
            life: 0.34,
            maxLife: 0.34,
          });
          break;
        }
        case 'cracker_pop': {
          this._spawnBurst(ev.x, ev.y, '#f59e0b', 14, 5.8);
          this._spawnBurst(ev.x, ev.y, '#ef4444', 8, 4.4);
          this._addShake(4.8);
          break;
        }
        case 'boss_summon': {
          this._spawnBurst(ev.x, ev.y, '#f59e0b', 12, 4.6);
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 10,
            maxR: 54,
            color: '#fb923c',
            life: 0.36,
            maxLife: 0.36,
          });
          break;
        }
        case 'player_revive': {
          this._spawnBurst(ev.x, ev.y, '#fef08a', 24, 7.2);
          this._spawnBurst(ev.x, ev.y, '#38bdf8', 16, 5.8);
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 12,
            maxR: 120,
            color: '#fde047',
            life: 0.5,
            maxLife: 0.5,
          });
          this.banner = {
            text: 'REVIVED!',
            sub: `消耗1条复活命 · 恢复至 ${ev.hp || 60} HP`,
            x: WORLD_W * 0.5,
            y: 195,
            color: '#fef08a',
            life: 1.5,
            maxLife: 1.5,
          };
          this.hitFlash = 0.3;
          this._addShake(9);
          break;
        }
        case 'poison': {
          for (let i = 0; i < 4; i++) {
            const life = 0.55 + Math.random() * 0.45;
            this.particles.push({
              kind: 'bubble',
              x: ev.x + (Math.random() - 0.5) * 20,
              y: ev.y + (Math.random() - 0.5) * 14,
              vx: (Math.random() - 0.5) * 18,
              vy: -38 - Math.random() * 34,
              r: 2.5 + Math.random() * 3.5,
              color: '#4ade80',
              life,
              maxLife: life,
            });
          }
          if (ev.dmg) {
            this.texts.push({ x: ev.x, y: ev.y - 12, text: `-${Math.round(ev.dmg)}`, color: '#4ade80', size: 15, life: 0.65, maxLife: 0.65 });
          }
          break;
        }
        case 'electro': {
          this._spawnBurst(ev.x, ev.y, '#7dd3fc', 8, 4.5);
          this._spawnElectricArc(ev.x, ev.y, 44, 3);
          this._addShake(2.8);
          break;
        }
        case 'chainsaw_tick': {
          this._spawnBurst(ev.x, ev.y, '#fde047', 6, 5.2);
          this._spawnBurst(ev.x, ev.y, '#fb923c', 5, 4.0);
          if (this.settings.blood) {
            this._spawnBloodSpray(ev.x, ev.y, 5, 4.5);
          }
          this._addShake(3.5);
          break;
        }
        case 'balloon_attach': {
          this._spawnBurst(ev.x, ev.y, '#fbcfe8', 8, 3.2);
          break;
        }
        case 'balloon_pop': {
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            const s = 2 + Math.random() * 5.2;
            const col = BALLOON_COLORS[i % BALLOON_COLORS.length];
            const life = 0.48 + Math.random() * 0.42;
            this.particles.push({
              kind: 'confetti',
              x: ev.x,
              y: ev.y,
              vx: Math.cos(a) * s,
              vy: Math.sin(a) * s - 2,
              rot: Math.random() * Math.PI,
              vrot: (Math.random() - 0.5) * 14,
              w: 5 + Math.random() * 4,
              h: 3 + Math.random() * 3,
              color: col,
              life,
              maxLife: life,
            });
          }
          this.particles.push({ kind: 'ring', x: ev.x, y: ev.y, r: 6, maxR: 32, color: '#f472b6', life: 0.22, maxLife: 0.22 });
          break;
        }
        case 'tnt_tick': {
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 4,
            maxR: ev.urgent ? 38 : 22,
            color: ev.urgent ? '#ef4444' : '#facc15',
            life: 0.2,
            maxLife: 0.2,
          });
          break;
        }
        case 'explode': {
          const rad = ev.r || 165;
          const big = rad >= 180;
          this._spawnBurst(ev.x, ev.y, '#fef08a', big ? 24 : 18, big ? 9.5 : 7.8);
          this._spawnBurst(ev.x, ev.y, '#f97316', big ? 26 : 18, big ? 7.8 : 6.4);
          for (let i = 0; i < (big ? 16 : 10); i++) {
            const a = Math.random() * Math.PI * 2;
            const s = 1.2 + Math.random() * 3.8;
            const life = 0.55 + Math.random() * 0.55;
            this.particles.push({
              kind: 'smoke',
              x: ev.x + Math.cos(a) * 10,
              y: ev.y + Math.sin(a) * 10,
              vx: Math.cos(a) * s,
              vy: Math.sin(a) * s - 1.4,
              r: 10 + Math.random() * 14,
              color: '#334155',
              life,
              maxLife: life,
            });
          }
          this.particles.push({ kind: 'ring', x: ev.x, y: ev.y, r: 16, maxR: rad, color: '#fde047', life: 0.38, maxLife: 0.38 });
          this.particles.push({ kind: 'ring', x: ev.x, y: ev.y, r: 8, maxR: rad * 0.72, color: '#f97316', life: 0.28, maxLife: 0.28 });
          this.focusPoint = { x: ev.x, y: ev.y };
          this.hitFlash = big ? 0.34 : 0.22;
          this._addShake(big ? 18 : 13);
          break;
        }
        case 'vampire_drain': {
          const amt = Math.round((Number(ev.amt) || 0) * 10) / 10;
          if (amt <= 0) break;
          const count = 4;
          for (let i = 0; i < count; i++) {
            this.vampOrbs.push({
              x: ev.sx,
              y: ev.sy,
              sx: ev.sx,
              sy: ev.sy,
              tx: ev.tx,
              ty: ev.ty,
              t: -i * 0.08,
              arc: (Math.random() - 0.5) * 120,
              r: 4 + Math.random() * 2.5,
            });
          }
          const label = Number.isInteger(amt) ? String(amt) : amt.toFixed(1);
          this.texts.push({ x: ev.tx, y: ev.ty - 34, text: `+${label} HP`, color: '#fb7185', size: 17, life: 0.85, maxLife: 0.85 });
          break;
        }
        case 'magnet_pull': {
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 42,
            maxR: 12,
            color: '#60a5fa',
            life: 0.26,
            maxLife: 0.26,
          });
          break;
        }
        case 'laser_burn': {
          this._spawnBurst(ev.x, ev.y, '#ff2a55', 8, 4.4);
          this._spawnBurst(ev.x, ev.y, '#ffe4e6', 4, 3.2);
          if (ev.dmg) {
            this.texts.push({ x: ev.x, y: ev.y - 14, text: `-${Math.round(ev.dmg)}`, color: '#ff6b8b', size: 17, life: 0.65, maxLife: 0.65 });
          }
          break;
        }
        case 'burn': {
          this._spawnBurst(ev.x, ev.y, '#fb923c', 5, 2.4);
          if (ev.dmg) {
            this.texts.push({ x: ev.x, y: ev.y - 12, text: `-${Math.round(ev.dmg)}`, color: '#fdba74', size: 16, life: 0.62, maxLife: 0.62 });
          }
          break;
        }
        case 'apple': {
          const k = ev.kind || 'red_apple';
          let col = '#f87171';
          let label = `+${ev.heal || 30} HP`;
          if (k === 'green_apple' || k === 'green') {
            col = '#4ade80';
            label = `+${ev.stam || 30} 体力`;
          } else if (k === 'gold_apple' || k === 'gold') {
            col = '#facc15';
            label = `+${ev.heal || 30} HP & 体力`;
          } else if (k === 'wing_apple' || k === 'wing') {
            col = '#fef08a';
            label = ev.extraLife ? `+${ev.heal || 80}HP & +1复活命!` : `+${ev.heal || 80}HP & 体力`;
          }
          this._spawnBurst(ev.x, ev.y, col, 14, 4.8);
          this.particles.push({ kind: 'ring', x: ev.x, y: ev.y, r: 6, maxR: 40, color: col, life: 0.3, maxLife: 0.3 });
          this.texts.push({ x: ev.x, y: ev.y - 16, text: label, color: col, size: 19, life: 1.0, maxLife: 1.0 });
          break;
        }
        case 'jump': {
          this._spawnBurst(ev.x, ev.y + 42, '#94a3b8', 6, 2.6);
          break;
        }
        case 'thunk': {
          this._spawnBurst(ev.x, ev.y, '#94a3b8', 4, 2.5);
          break;
        }
        case 'weak_shoot': {
          this.texts.push({ x: ev.x, y: ev.y - 42, text: '力竭!', color: '#f87171', size: 16, life: 0.72, maxLife: 0.72 });
          break;
        }
        case 'draw_interrupt': {
          const col = ev.reason === 'electro' ? '#38bdf8' : '#fb923c';
          this.particles.push({
            kind: 'ring',
            x: ev.x,
            y: ev.y,
            r: 6,
            maxR: 34,
            color: col,
            life: 0.24,
            maxLife: 0.24,
          });
          this.texts.push({ x: ev.x, y: ev.y - 18, text: '打断!', color: col, size: 20, life: 0.92, maxLife: 0.92 });
          break;
        }
        case 'boss_spawn': {
          this.banner = {
            text: ev.name || 'BOSS!',
            sub: ev.sub || '巨型守卫降临',
            bossKey: ev.bossKey || '',
            x: WORLD_W * 0.5,
            y: 170,
            color: ev.accent || '#facc15',
            life: 2.2,
            maxLife: 2.2,
          };
          this.refreshBossHudOffset();
          this._addShake(9);
          break;
        }
      }
    }
  }

  _addShake(amount) {
    if (!this.settings.shake) return;
    this.shake = Math.max(this.shake, amount);
  }

  _spawnBurst(x, y, color, count, speed) {
    if (this.particles.length > MAX_PARTICLES) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.35 + Math.random() * 0.75) * speed;
      const life = 0.25 + Math.random() * 0.32;
      this.particles.push({
        kind: 'dot',
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 1.1,
        r: 1.8 + Math.random() * 3.1,
        color,
        life,
        maxLife: life,
      });
    }
  }

  _spawnBloodSpray(x, y, count, speed, targetArcherId = null) {
    if (!this.settings.blood || this.particles.length > MAX_PARTICLES + 40) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.3 + Math.random() * 0.85) * speed;
      const life = 0.55 + Math.random() * 0.65;
      this.particles.push({
        kind: 'blood_drop',
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 1.8,
        r: 1.8 + Math.random() * 2.8,
        color: Math.random() < 0.35 ? '#7f1d1d' : '#b91c1c',
        life,
        maxLife: life,
      });
    }
    this._recordLimbDecalNear(x, y, targetArcherId);
  }

  _spawnElectricArc(x, y, radius, count = 2) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const tx = x + Math.cos(a) * radius;
      const ty = y + Math.sin(a) * radius;
      const pts = [{ x, y }];
      const segs = 4;
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        pts.push({
          x: x + (tx - x) * t + (Math.random() - 0.5) * 18,
          y: y + (ty - y) * t + (Math.random() - 0.5) * 18,
        });
      }
      pts.push({ x: tx, y: ty });
      this.electricArcs.push({ pts, life: 0.16, maxLife: 0.16 });
    }
  }

  _stampDecalNear(x, y, r = 6) {
    const plats = this.lastAllPlatforms || (ARENAS[this.lastArenaIndex] || ARENAS[0]).platforms;
    for (const plat of plats) {
      if (plat.isParapet) continue;
      const top = plat.y - plat.h * 0.5;
      if (x >= plat.x - plat.w * 0.5 + 4 && x <= plat.x + plat.w * 0.5 - 4 && Math.abs(y - top) < 38) {
        this._addPlatformDecal(x, top, r);
        return;
      }
    }
  }

  _addPlatformDecal(x, topY, r) {
    this.platformDecals.push({
      x,
      y: topY,
      rx: r * (1.0 + Math.random() * 1.1),
      ry: 2.2 + Math.random() * 2.2,
      color: Math.random() < 0.4 ? '#5f0f15' : '#88131d',
      alpha: 0.72 + Math.random() * 0.22,
    });
    if (this.platformDecals.length > MAX_PLATFORM_DECALS) {
      this.platformDecals.shift();
    }
  }

  _recordLimbDecalNear(wx, wy, targetArcherId = null) {
    if (!this.lastPlayers || !this.settings.blood) return;
    const findBestPart = (p, maxDist) => {
      if (!p || !p.b) return null;
      let part = -1;
      let dist = maxDist;
      for (let bi = 0; bi < p.b.length; bi++) {
        const [bx, by] = p.b[bi];
        const d = Math.hypot(wx - bx, wy - by);
        if (d < dist) {
          dist = d;
          part = bi;
        }
      }
      return part >= 0 ? { part, dist } : null;
    };

    let bestPlayer = null;
    let bestKey = null;
    let bestPart = -1;
    let bestDist = 42;

    if (targetArcherId !== null && targetArcherId !== undefined) {
      for (let pi = 0; pi < this.lastPlayers.length; pi++) {
        const p = this.lastPlayers[pi];
        const key = this._archerKey(p, pi);
        if (key !== targetArcherId) continue;
        const found = findBestPart(p, bestDist);
        if (found) {
          bestPlayer = p;
          bestKey = key;
          bestPart = found.part;
          bestDist = found.dist;
        }
        break;
      }
    }

    if (bestPart < 0) {
      for (let pi = 0; pi < this.lastPlayers.length; pi++) {
        const p = this.lastPlayers[pi];
        const found = findBestPart(p, bestDist);
        if (found) {
          bestPlayer = p;
          bestKey = this._archerKey(p, pi);
          bestPart = found.part;
          bestDist = found.dist;
        }
      }
    }

    if (bestPlayer && bestKey !== null && bestPart >= 0) {
      const [bx, by, ba] = bestPlayer.b[bestPart];
      const dx = wx - bx;
      const dy = wy - by;
      const cos = Math.cos(-ba);
      const sin = Math.sin(-ba);
      const lx = clamp(dx * cos - dy * sin, -9, 9);
      const ly = clamp(dx * sin + dy * cos, -9, 9);
      let list = this.limbDecals.get(bestKey);
      if (!list) {
        list = [];
        this.limbDecals.set(bestKey, list);
      }
      list.push({ part: bestPart, lx, ly, r: 2.4 + Math.random() * 2.4, color: Math.random() < 0.4 ? '#7f1d1d' : '#b91c1c' });
      if (list.length > MAX_LIMB_DECALS_PER_PLAYER) list.shift();
    }
  }

  update(dt, state) {
    const safeDt = Math.min(dt || 0.016, 0.05);
    this.time += safeDt;

    if (state) {
      if (typeof state.ai === 'number') this.lastArenaIndex = state.ai;
      this.lastPlayers = state.p;
    }

    this.shake = Math.max(0, this.shake - safeDt * 30);
    this.hitFlash = Math.max(0, this.hitFlash - safeDt * 1.8);

    // Drift dust motes in normalized viewport space
    for (const m of this.dust) {
      m.nx += m.nvx * safeDt;
      m.ny += m.nvy * safeDt;
      if (m.ny < -0.02) { m.ny = 1.02; m.nx = Math.random(); }
      if (m.nx < -0.02) m.nx = 1.02;
      if (m.nx > 1.02) m.nx = -0.02;
    }

    // Update trails from active arrows
    const seenArrows = new Set();
    if (state && state.ar) {
      for (const ar of state.ar) {
        const [id, x, y, , type] = ar;
        seenArrows.add(id);
        let tr = this.trails.get(id);
        if (!tr) {
          tr = { points: [], type: type || 'default', life: 0.25 };
          this.trails.set(id, tr);
        }
        tr.life = 0.25;
        tr.type = type || tr.type;
        const last = tr.points[tr.points.length - 1];
        if (!last || Math.hypot(x - last.x, y - last.y) > 4) {
          tr.points.push({ x, y });
          if (tr.points.length > TRAIL_MAX_POINTS) tr.points.shift();
        }
      }
    }
    for (const [id, tr] of this.trails.entries()) {
      if (!seenArrows.has(id)) {
        tr.life -= safeDt;
        if (tr.points.length > 0 && Math.random() < 0.65) tr.points.shift();
        if (tr.life <= 0 || tr.points.length < 2) this.trails.delete(id);
      }
    }

    // Update fluttering cloth scarves and purge obsolete archer effects
    const seenArcherKeys = new Set();
    if (state && state.p) {
      for (let i = 0; i < state.p.length; i++) {
        const p = state.p[i];
        if (!p || !p.b) continue;
        const key = this._archerKey(p, i);
        seenArcherKeys.add(key);
        this._updateScarf(key, p, safeDt);

        if (p.al && p.el > 0 && Math.random() < 0.35) {
          const [tx, ty] = p.b[PART_INDEX.torso];
          this._spawnElectricArc(tx + (Math.random() - 0.5) * 20, ty + (Math.random() - 0.5) * 26, 28, 1);
        }
        if (p.al && p.ps > 0 && Math.random() < 0.14) {
          const [hx, hy] = p.b[PART_INDEX.head];
          this.particles.push({
            kind: 'bubble',
            x: hx + (Math.random() - 0.5) * 18,
            y: hy - 8,
            vx: (Math.random() - 0.5) * 14,
            vy: -32 - Math.random() * 24,
            r: 2 + Math.random() * 2.5,
            color: '#4ade80',
            life: 0.6,
            maxLife: 0.6,
          });
        }
        if (p.al && p.bn && Math.random() < 0.38) {
          const [tx, ty] = p.b[PART_INDEX.torso];
          this.particles.push({
            kind: 'dot',
            x: tx + (Math.random() - 0.5) * 18,
            y: ty - 14 + (Math.random() - 0.5) * 18,
            vx: (Math.random() - 0.5) * 0.9,
            vy: -1.8 - Math.random() * 1.4,
            r: 2.6 + Math.random() * 2.4,
            color: Math.random() < 0.5 ? '#fb923c' : '#fde047',
            life: 0.32,
            maxLife: 0.32,
          });
        }
      }
    }
    for (const key of this.scarves.keys()) {
      if (!seenArcherKeys.has(key)) this.scarves.delete(key);
    }
    for (const key of this.limbDecals.keys()) {
      if (!seenArcherKeys.has(key)) this.limbDecals.delete(key);
    }

    // Update particles & blood droplets landing on stone tops
    const arena = this._getArena(state);
    const decalPlats = this.lastAllPlatforms || arena.platforms;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= safeDt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.kind === 'dot' || pt.kind === 'blood_drop') {
        const prevY = pt.y;
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += pt.kind === 'blood_drop' ? 0.24 : 0.16;

        if (pt.kind === 'blood_drop' && pt.vy > 0) {
          for (const plat of decalPlats) {
            if (plat.isParapet) continue;
            const top = plat.y - plat.h * 0.5;
            if (pt.x >= plat.x - plat.w * 0.5 + 3 && pt.x <= plat.x + plat.w * 0.5 - 3 && prevY <= top && pt.y >= top) {
              this._addPlatformDecal(pt.x, top, pt.r * 2.4);
              pt.life = 0;
              break;
            }
          }
        }
      } else if (pt.kind === 'bubble') {
        pt.x += pt.vx * safeDt + Math.sin(this.time * 8 + i) * 0.3;
        pt.y += pt.vy * safeDt;
      } else if (pt.kind === 'confetti') {
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.15;
        pt.vx *= 0.985;
        pt.rot += pt.vrot * safeDt;
      } else if (pt.kind === 'smoke') {
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vx *= 0.96;
        pt.vy *= 0.96;
        pt.r += safeDt * 18;
      } else if (pt.kind === 'ring') {
        const p = 1 - pt.life / pt.maxLife;
        pt.r = pt.maxR * p;
      }
    }

    for (let i = this.electricArcs.length - 1; i >= 0; i--) {
      this.electricArcs[i].life -= safeDt;
      if (this.electricArcs[i].life <= 0) this.electricArcs.splice(i, 1);
    }

    for (let i = this.vampOrbs.length - 1; i >= 0; i--) {
      const orb = this.vampOrbs[i];
      orb.t += safeDt * 1.9;
      if (orb.t >= 1) {
        this._spawnBurst(orb.tx, orb.ty, '#fb7185', 4, 2.2);
        this.vampOrbs.splice(i, 1);
        continue;
      }
      if (orb.t > 0) {
        const u = orb.t;
        const cx = (orb.sx + orb.tx) * 0.5;
        const cy = Math.min(orb.sy, orb.ty) - Math.abs(orb.arc) * 0.6;
        orb.x = (1 - u) * (1 - u) * orb.sx + 2 * (1 - u) * u * cx + u * u * orb.tx;
        orb.y = (1 - u) * (1 - u) * orb.sy + 2 * (1 - u) * u * cy + u * u * orb.ty;
      }
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= safeDt;
      t.y -= safeDt * 38;
      if (t.life <= 0) this.texts.splice(i, 1);
    }

    if (this.banner) {
      this.banner.life -= safeDt;
      this.banner.y -= safeDt * 14;
      if (this.banner.life <= 0) this.banner = null;
    }
  }

  _updateScarf(archerKey, p, dt) {
    const scale = p.sc || 1;
    const [hx, hy, ha] = p.b[PART_INDEX.head];
    const phase = typeof archerKey === 'number' ? archerKey : 0;
    const f = p.f || (archerKey === 0 ? 1 : -1);
    const anchorX = hx - Math.cos(ha) * f * 12 * scale;
    const anchorY = hy - 2 * scale - Math.sin(ha) * f * 6 * scale;

    let nodes = this.scarves.get(archerKey);
    const count = 6;
    const segLen = 7.2 * scale;
    if (!nodes || nodes.length !== count) {
      nodes = Array.from({ length: count }, (_, idx) => ({ x: anchorX - f * idx * segLen, y: anchorY + idx * 1.5 }));
      this.scarves.set(archerKey, nodes);
    }

    nodes[0].x = anchorX;
    nodes[0].y = anchorY;

    const windX = -f * (22 + Math.sin(this.time * 4.5 + phase * 2) * 14);
    for (let i = 1; i < count; i++) {
      const n = nodes[i];
      n.x += windX * dt;
      n.y += (Math.sin(this.time * 9 + i * 1.15 + phase) * 28 + 18) * dt;

      const prev = nodes[i - 1];
      const dx = n.x - prev.x;
      const dy = n.y - prev.y;
      const d = Math.hypot(dx, dy) || 0.001;
      n.x = prev.x + (dx / d) * segLen;
      n.y = prev.y + (dy / d) * segLen;
    }
  }

  render(state, dragInfo = null, localPlayerId = 0) {
    this._syncViewport();
    const { w: viewW, h: viewH, dpr, scale, offsetX, offsetY } = this.view;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();

    // Update dynamic camera: subtle pull toward drag vector + slow-mo zoom
    const isSlowMo = state && typeof state.sl === 'number' && state.sl < 0.9;
    let targetZoom = 1;
    let targetX = WORLD_W * 0.5;
    let targetY = WORLD_H * 0.5;

    if (isSlowMo) {
      targetZoom = 1.11;
      targetX = WORLD_W * 0.5 * 0.65 + this.focusPoint.x * 0.35;
      targetY = WORLD_H * 0.5 * 0.65 + this.focusPoint.y * 0.35;
    } else if (dragInfo && dragInfo.active) {
      const ang = dragInfo.angle ?? dragInfo.ang ?? 0;
      const pid = typeof dragInfo.playerId === 'number' ? dragInfo.playerId : localPlayerId;
      const pwr = clamp(state?.p?.[pid]?.pw ?? 0, 0, 1);
      targetX += Math.cos(ang) * pwr * 26;
      targetY += Math.sin(ang) * pwr * 16;
    }

    this.cam.x += (targetX - this.cam.x) * 0.1;
    this.cam.y += (targetY - this.cam.y) * 0.1;
    this.cam.zoom += (targetZoom - this.cam.zoom) * 0.09;

    const shakeX = this.settings.shake && this.shake > 0.2 ? (Math.random() - 0.5) * this.shake : 0;
    const shakeY = this.settings.shake && this.shake > 0.2 ? (Math.random() - 0.5) * this.shake : 0;

    // Sky & background layers across full viewport
    this._drawSkyAndAtmosphere(ctx, (this.cam.x - WORLD_W * 0.5) * 0.5, this._resolveBackdropTheme(state));

    // Map fixed logical world with contain scaling (no distortion, no platform clipping)
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // Apply camera transform
    ctx.save();
    ctx.translate(WORLD_W * 0.5 + shakeX, WORLD_H * 0.5 + shakeY);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    const arena = this._getArena(state);
    const allPlatforms = state && Array.isArray(state.pl) && state.pl.length > 0
      ? state.pl
      : (state && Array.isArray(state.xp) && state.xp.length > 0
        ? [...arena.platforms, ...state.xp]
        : arena.platforms);
    this.lastAllPlatforms = allPlatforms;
    this._drawPlatforms(ctx, { platforms: allPlatforms });
    this._drawPlatformDecals(ctx);

    if (state) {
      // Micro HP/Stamina strips tucked subtly beneath each living archer's platform
      this._drawPlatformMicroBars(ctx, { platforms: allPlatforms }, state.p);

      // Boss #3 Sniper crimson laser sight telegraph
      if (state.ls && state.ls.length > 0) {
        for (const ls of state.ls) {
          drawSniperLaserSight(ctx, ls[0], ls[1], ls[2], ls[3], ls[4] || 0, this.time);
        }
      }

      // Pickups & floating bombs
      if (state.ap) {
        for (const ap of state.ap) this._drawPickup(ctx, ap[1], ap[2], ap[3], ap[4]);
      }

      // Bouncing mini-crackers (Boss #5 Pyro Fiend)
      if (state.ck && state.ck.length > 0) {
        for (const ck of state.ck) {
          drawMiniCracker(ctx, ck[1], ck[2], ck[3] || 0, this.time);
        }
      }

      // Motion trails behind flying arrows
      this._drawArrowTrails(ctx);

      // Stuck arrows
      if (state.sa) {
        for (const sa of state.sa) {
          this._drawArrow(ctx, sa[1], sa[2], sa[3], sa[4], {
            alpha: 0.96,
            fuseRatio: sa[5] || 0,
            activeTimer: sa[6] || 0,
            scale: sa[7] || 1,
            isStuck: true,
          });
        }
      }

      // Ragdoll archers
      if (state.p) {
        for (let i = 0; i < state.p.length; i++) {
          const p = state.p[i];
          const key = this._archerKey(p, i);
          const isBoss = Boolean(p.bo) || (key !== 0 && (p.sc || 1) > 1.2);
          const palette = key === 0 ? PALETTE_P1 : isBoss ? PALETTE_BOSS : PALETTE_P2;
          this._drawArcher(ctx, p, key, palette);
        }
      }

      // Dropped spinning metal helmets
      if (state.hl) {
        for (const hl of state.hl) {
          this._drawDroppedHelmet(ctx, hl[1], hl[2], hl[3], hl[4] || 1, hl[5] || 0);
        }
      }

      // Helium balloons + taut strings
      if (state.bl) {
        for (const bl of state.bl) {
          this._drawBalloon(ctx, bl[1], bl[2], bl[3], bl[4], bl[5] || 0, bl[6] || 22);
        }
      }

      // Flying arrows (on top for crisp readability)
      if (state.ar) {
        for (const ar of state.ar) {
          this._drawArrow(ctx, ar[1], ar[2], ar[3], ar[4], {
            alpha: 1,
            spin: ar[6] || 0,
            scale: ar[7] || 1,
            isFlying: true,
          });
        }
      }

      // Reverse-drag aim guide + exact Matter.js ballistic dots
      if (dragInfo && dragInfo.active && state.p) {
        const pid = typeof dragInfo.playerId === 'number' ? dragInfo.playerId : localPlayerId;
        const localArcher = state.p[pid];
        if (localArcher && localArcher.al) {
          this._drawAimPreview(ctx, localArcher, dragInfo);
        }
      }
    }

    this._drawElectricArcs(ctx);
    this._drawVampireOrbs(ctx);
    this._drawParticles(ctx);
    this._drawTexts(ctx);

    ctx.restore(); // end camera
    ctx.restore(); // end world contain transform

    // Foreground abyss mist & radial vignette across full viewport
    this._drawAbyssMist(ctx);
    this._drawVignette(ctx);

    if (this.hitFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${this.hitFlash * 0.18})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    ctx.restore();
  }

  renderLobbyBackdrop(dt) {
    this._syncViewport();
    const { dpr, scale, offsetX, offsetY } = this.view;
    const safeDt = Math.min(dt || 0.016, 0.05);
    this.time += safeDt;
    for (const m of this.dust) {
      m.nx += m.nvx * safeDt;
      m.ny += m.nvy * safeDt;
      if (m.ny < -0.02) { m.ny = 1.02; m.nx = Math.random(); }
      if (m.nx < -0.02) m.nx = 1.02;
      if (m.nx > 1.02) m.nx = -0.02;
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    this._drawSkyAndAtmosphere(ctx, Math.sin(this.time * 0.2) * 18, 'moon');

    // Showcase twin floating stone pillars over abyss in contain world space
    const arena = ARENAS[0];
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    ctx.save();
    const bob = Math.sin(this.time * 0.7) * 5;
    ctx.translate(0, bob);
    this._drawPlatforms(ctx, arena);

    // Two gentle living ambient archer silhouettes on the stone slabs
    const p1 = this._makeLobbyArcher(arena.spawns[0].x, arena.spawns[0].y, 1, -0.25 + Math.sin(this.time * 0.9) * 0.08);
    const p2 = this._makeLobbyArcher(arena.spawns[1].x, arena.spawns[1].y, -1, Math.PI + 0.22 + Math.cos(this.time * 0.85) * 0.08);
    this._updateScarf(0, p1, safeDt);
    this._updateScarf(1, p2, safeDt);
    this._drawArcher(ctx, p1, 0, PALETTE_P1);
    this._drawArcher(ctx, p2, 1, PALETTE_P2);

    // Ambient floating pickup apple
    this._drawPickup(ctx, WORLD_W * 0.5, 290 + Math.sin(this.time * 1.6) * 12, 'gold_apple', 1);
    ctx.restore();

    // Gentle drifting ambient arrow gliding high across the sky
    for (const a of this.lobbyArrows) {
      a.age += safeDt;
      a.x += a.vx * safeDt;
      a.y += (a.vy + Math.sin(a.age * 2.1) * 18) * safeDt;
      if (a.x > WORLD_W + 120 || a.x < -120) {
        a.x = a.vx > 0 ? -90 : WORLD_W + 90;
        a.y = 140 + Math.random() * 140;
      }
      const ang = Math.atan2(a.vy + Math.sin(a.age * 2.1) * 18, a.vx);
      ctx.save();
      ctx.globalAlpha = 0.45;
      this._drawArrow(ctx, a.x, a.y, ang, a.type, { alpha: 0.5, isFlying: true });
      ctx.restore();
    }
    ctx.restore(); // end world contain transform

    this._drawAbyssMist(ctx);
    this._drawVignette(ctx);
    ctx.restore();
  }

  _makeLobbyArcher(x, y, facing, aimAngle) {
    const sway = Math.sin(this.time * 1.5 + facing) * 0.04;
    const tx = x;
    const ty = y + 26;
    const hx = tx + Math.sin(sway) * 32;
    const hy = ty - 34;
    return {
      hp: 100, mh: 100, st: 100, ms: 100, al: true, f: facing,
      am: true, ag: aimAngle, pw: 0.42 + Math.sin(this.time * 1.3 + facing) * 0.14,
      at: facing > 0 ? 'electro' : 'vampire',
      hl: 1, sc: 1, bo: false, bn: false, ps: 0, el: 0, ex: false, tr: 0,
      b: [
        [hx, hy, sway],
        [tx, ty, sway],
        [tx + facing * 12, ty - 14, aimAngle],
        [tx + facing * 26, ty - 12, aimAngle],
        [tx - facing * 12, ty - 10, facing > 0 ? Math.PI * 0.42 : Math.PI * 0.58],
        [tx - facing * 18, ty + 8, facing > 0 ? Math.PI * 0.48 : Math.PI * 0.52],
        [tx - 10, ty + 32, 0.16],
        [tx - 14, ty + 58, 0.04],
        [tx + 10, ty + 32, -0.16],
        [tx + 14, ty + 58, -0.04],
      ],
    };
  }

  _drawSkyAndAtmosphere(ctx, parallaxX, themeKey = 'moon') {
    const { w: viewW, h: viewH, scale, offsetX, offsetY } = this.view;
    const isEmber = themeKey === 'ember';
    const grad = ctx.createLinearGradient(0, 0, 0, viewH);
    if (isEmber) {
      grad.addColorStop(0, '#22151a');
      grad.addColorStop(0.56, '#140f14');
      grad.addColorStop(1, '#0b090d');
    } else {
      grad.addColorStop(0, '#1e242c');
      grad.addColorStop(0.56, '#12171e');
      grad.addColorStop(1, '#0b0e13');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);

    const bgImg = this.bgImages && this.bgImages[themeKey];
    const hasBgImg = Boolean(bgImg && bgImg.complete && bgImg.naturalWidth > 0);
    if (hasBgImg) {
      const iw = bgImg.naturalWidth;
      const ih = bgImg.naturalHeight;
      const coverScale = Math.max(viewW / iw, viewH / ih) * 1.04;
      const dw = iw * coverScale;
      const dh = ih * coverScale;
      const maxShift = Math.max(0, (dw - viewW) * 0.45);
      const shiftX = clamp(-parallaxX * 0.025, -maxShift, maxShift);
      ctx.save();
      ctx.globalAlpha = isEmber ? 0.62 : 0.56;
      ctx.drawImage(bgImg, (viewW - dw) * 0.5 + shiftX, (viewH - dh) * 0.5, dw, dh);
      ctx.restore();

      // Subtle dark readability veil over the combat center
      const veil = ctx.createRadialGradient(
        viewW * 0.5, viewH * 0.52, Math.min(viewW, viewH) * 0.08,
        viewW * 0.5, viewH * 0.52, Math.max(viewW, viewH) * 0.58
      );
      veil.addColorStop(0, isEmber ? 'rgba(12, 9, 13, 0.30)' : 'rgba(9, 13, 19, 0.28)');
      veil.addColorStop(1, isEmber ? 'rgba(12, 9, 13, 0.08)' : 'rgba(9, 13, 19, 0.08)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // Ultra-soft zenith wash
    const glow = ctx.createRadialGradient(viewW * 0.5, viewH * 0.15, 24, viewW * 0.5, viewH * 0.25, Math.max(viewW, viewH) * 0.5);
    glow.addColorStop(0, isEmber ? 'rgba(249, 115, 22, 0.07)' : 'rgba(148, 163, 184, 0.09)');
    glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, viewW, viewH);

    // 3 ultra-low-contrast distant floating stone pillar silhouette layers in world scale
    ctx.save();
    if (hasBgImg) ctx.globalAlpha = 0.32;
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    for (const layer of this.pillarLayers) {
      ctx.fillStyle = layer.color;
      const ox = -parallaxX * layer.speed;
      for (const p of layer.items) {
        ctx.beginPath();
        ctx.moveTo(p.x + ox, p.y);
        ctx.lineTo(p.x + ox + p.w * p.notch, p.y - 10 + p.topSlope * 0.5);
        ctx.lineTo(p.x + ox + p.w, p.y + p.topSlope);
        ctx.lineTo(p.x + ox + p.w * 0.94, p.y + p.h);
        ctx.lineTo(p.x + ox + p.w * 0.06, p.y + p.h);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // Subtle drifting dust motes across entire viewport
    for (const m of this.dust) {
      const pulse = 0.7 + Math.sin(this.time * 1.8 + m.phase) * 0.3;
      ctx.fillStyle = isEmber
        ? `rgba(251, 191, 136, ${m.a * pulse})`
        : `rgba(203, 213, 225, ${m.a * pulse})`;
      ctx.beginPath();
      ctx.arc(m.nx * viewW, m.ny * viewH, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawAbyssMist(ctx) {
    const { w: viewW, h: viewH } = this.view;
    const mistH = Math.max(120, viewH * 0.26);
    const mist = ctx.createLinearGradient(0, viewH - mistH, 0, viewH);
    mist.addColorStop(0, 'rgba(11, 14, 19, 0)');
    mist.addColorStop(0.55, 'rgba(20, 27, 36, 0.28)');
    mist.addColorStop(1, 'rgba(7, 10, 14, 0.62)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, viewH - mistH, viewW, mistH);
  }

  _drawVignette(ctx) {
    const { w: viewW, h: viewH } = this.view;
    const maxDim = Math.max(viewW, viewH);
    const vig = ctx.createRadialGradient(
      viewW * 0.5, viewH * 0.48, Math.min(viewW, viewH) * 0.36,
      viewW * 0.5, viewH * 0.5, maxDim * 0.68
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4,7,11,0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, viewW, viewH);
  }

  _drawPlatforms(ctx, arena) {
    if (!arena || !arena.platforms) return;

    for (const plat of arena.platforms) {
      const hw = plat.w * 0.5;
      const hh = plat.h * 0.5;
      const shape = this._getPlatformShape(plat);

      ctx.save();
      ctx.translate(plat.x, plat.y);

      // Dark jagged hanging stone underside
      ctx.beginPath();
      ctx.moveTo(-hw + 1, hh - 2);
      for (const pt of shape.underside) ctx.lineTo(pt.x, pt.y);
      ctx.lineTo(hw - 1, hh - 2);
      ctx.closePath();

      const uGrad = ctx.createLinearGradient(0, hh - 2, 0, hh + 95);
      uGrad.addColorStop(0, '#1d242e');
      uGrad.addColorStop(0.55, '#131820');
      uGrad.addColorStop(1, '#0c1016');
      ctx.fillStyle = uGrad;
      ctx.fill();

      // Subtle facet shading on underside
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1.5;
      for (let i = 1; i < shape.underside.length - 1; i++) {
        const pt = shape.underside[i];
        ctx.beginPath();
        ctx.moveTo(pt.x * 0.92, hh);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }

      // Main thick beveled stone slab body
      const bodyGrad = ctx.createLinearGradient(0, -hh, 0, hh);
      bodyGrad.addColorStop(0, '#3a4554');
      bodyGrad.addColorStop(0.45, '#2b3440');
      bodyGrad.addColorStop(1, '#1e252e');

      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, plat.w, plat.h, [6, 6, 3, 3]);
      ctx.fill();

      // Subtle stone cracks
      ctx.strokeStyle = 'rgba(11, 14, 19, 0.45)';
      ctx.lineWidth = 1.4;
      for (const cr of shape.cracks) {
        ctx.beginPath();
        ctx.moveTo(cr[0].x, cr[0].y);
        for (let k = 1; k < cr.length; k++) ctx.lineTo(cr[k].x, cr[k].y);
        ctx.stroke();
      }

      // Crisp light top bevel cut
      const topGrad = ctx.createLinearGradient(0, -hh, 0, -hh + 10);
      topGrad.addColorStop(0, '#64748b');
      topGrad.addColorStop(1, '#435061');
      ctx.fillStyle = topGrad;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, plat.w, Math.min(10, plat.h * 0.36), [6, 6, 1, 1]);
      ctx.fill();

      // Razor-sharp lit top rim highlight
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-hw + 6, -hh + 1);
      ctx.lineTo(hw - 6, -hh + 1);
      ctx.stroke();

      // Tiny surface pebbles along platform top
      ctx.fillStyle = '#475569';
      for (const pb of shape.pebbles) {
        ctx.beginPath();
        ctx.ellipse(pb.x, pb.y, pb.rx, pb.ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Outer charcoal silhouette outline
      ctx.strokeStyle = '#0f141b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, plat.w, plat.h, [6, 6, 3, 3]);
      ctx.stroke();

      ctx.restore();
    }
  }

  _drawPlatformDecals(ctx) {
    if (!this.settings.blood || !this.platformDecals.length) return;
    ctx.save();
    for (const d of this.platformDecals) {
      ctx.fillStyle = d.color;
      ctx.globalAlpha = d.alpha;
      ctx.beginPath();
      ctx.ellipse(d.x, d.y + 1, d.rx, d.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawPlatformMicroBars(ctx, arena, players) {
    if (!arena || !arena.platforms || !players) return;
    const usedPlatCounts = new Map();
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p || !p.al || !p.b) continue;
      const [tx, ty] = p.b[PART_INDEX.torso];

      // Find stone platform directly under this archer's torso
      let best = null;
      let minScore = 240;
      for (const plat of arena.platforms) {
        if (plat.isParapet) continue;
        const top = plat.y - plat.h * 0.5;
        const dx = Math.abs(plat.x - tx);
        const dy = top - ty;
        if (dx <= plat.w * 0.65 && dy > -10 && dy < 150) {
          const sc = dx + Math.abs(dy - 80) * 0.5;
          if (sc < minScore) { minScore = sc; best = plat; }
        }
      }
      if (!best) continue;

      const slotOff = usedPlatCounts.get(best) || 0;
      usedPlatCounts.set(best, slotOff + 1);

      const bw = Math.min(82, best.w * 0.62);
      const bx = best.x - bw * 0.5;
      const by = best.y + 6 + slotOff * 12;
      const hpRatio = clamp(p.hp / (p.mh || 100), 0, 1);
      const stRatio = clamp(p.st / (p.ms || 100), 0, 1);

      ctx.save();
      ctx.fillStyle = 'rgba(9, 13, 19, 0.58)';
      ctx.beginPath();
      ctx.roundRect(bx - 1, by - 1, bw + 2, 5, 2.5);
      ctx.fill();

      ctx.fillStyle = i === 0 ? 'rgba(248, 113, 113, 0.82)' : p.bo ? 'rgba(250, 204, 21, 0.85)' : 'rgba(248, 113, 113, 0.82)';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw * hpRatio, 3, 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(9, 13, 19, 0.5)';
      ctx.beginPath();
      ctx.roundRect(bx - 1, by + 5, bw + 2, 4, 2);
      ctx.fill();

      ctx.fillStyle = p.ex
        ? 'rgba(239, 68, 68, 0.85)'
        : (p.rs || 0) >= 2
          ? 'rgba(245, 158, 11, 0.88)'
          : 'rgba(56, 189, 248, 0.78)';
      ctx.beginPath();
      ctx.roundRect(bx, by + 6, bw * stRatio, 2, 1);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawCapsule(ctx, x, y, angle, len, thick, fill, outline = '#1e293b', outlineW = 2.4) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.lineCap = 'round';
    ctx.strokeStyle = outline;
    ctx.lineWidth = thick + outlineW * 2;
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.lineTo(len * 0.5, 0);
    ctx.stroke();

    ctx.strokeStyle = fill;
    ctx.lineWidth = thick;
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.lineTo(len * 0.5, 0);
    ctx.stroke();
    ctx.restore();
  }

  _drawArcher(ctx, p, archerKey, palette) {
    if (!p || !p.b) return;
    const b = p.b;
    const scale = p.sc || 1;
    const isBoss = Boolean(p.bo) || scale > 1.2;
    const bossKey = p.bk || '';
    const fadeAlpha = p.fa !== undefined ? clamp(p.fa, 0, 1) : 1;
    if (fadeAlpha <= 0.01) return;

    ctx.save();
    if (fadeAlpha < 0.99) ctx.globalAlpha = fadeAlpha;

    const frontFill = p.al ? (p.ps > 0 ? '#dcfce7' : '#f1f5f9') : '#94a3b8';
    const backFill = p.al ? (p.ps > 0 ? '#bbf7d0' : '#cbd5e1') : '#64748b';
    const outline = p.el > 0 ? '#38bdf8' : '#1e293b';
    const outlineW = 2.2 * Math.max(1, scale * 0.9);
    const eq = p.eq || [p.hl || 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const hasChestplate = Boolean(eq[1] && eq[2] > 0);
    const chestRatio = clamp((eq[2] || 0) / CHESTPLATE_MAX_DURABILITY, 0, 1);
    const hasBoots = Boolean(eq[3]);
    const hasBracers = Boolean(eq[4]);
    const hasLongbow = Boolean(eq[5]);
    const hasBuckler = Boolean(eq[6] && eq[7] > 0);
    const bucklerRatio = clamp((eq[7] || 0) / BUCKLER_MAX_DURABILITY, 0, 1);
    const hasGreaves = Boolean(eq[8]);
    const hasCloak = Boolean(eq[9]);
    const hasVisor = Boolean(eq[10]);

    const drawLeg = (idx, col) => {
      const [x, y, a] = b[idx];
      this._drawCapsule(ctx, x, y, a + Math.PI * 0.5, 28 * scale, 10.5 * scale, col, outline, outlineW);
    };
    const drawArm = (idx, col) => {
      const [x, y, a] = b[idx];
      this._drawCapsule(ctx, x, y, a, 22 * scale, 8.8 * scale, col, outline, outlineW);
    };

    // Subtle ground contact shadow if near any active platform
    const [tx, ty, ta] = b[PART_INDEX.torso];
    const shadowPlats = this.lastAllPlatforms || (ARENAS[this.lastArenaIndex] || ARENAS[0]).platforms;
    for (const plat of shadowPlats) {
      if (plat.isParapet) continue;
      const top = plat.y - plat.h * 0.5;
      if (tx >= plat.x - plat.w * 0.5 && tx <= plat.x + plat.w * 0.5 && ty < top && top - ty < 110 * scale) {
        const alpha = clamp(1 - (top - ty - 55 * scale) / (65 * scale), 0.1, 0.36);
        ctx.fillStyle = `rgba(2, 6, 23, ${alpha})`;
        ctx.beginPath();
        ctx.ellipse(tx, top + 2, 22 * scale, 4.5 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
    }

    // Invulnerability golden shield ring after revive
    if (p.iv && p.al) {
      const pulse = 0.5 + Math.sin(this.time * 18) * 0.25;
      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${pulse})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(tx, ty - 6, 48 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Blast Cloak behind torso (3-segment swaying geometric dark slate short cape)
    if (hasCloak) {
      this._drawCloak(ctx, tx, ty, ta, scale, p.f || 1, typeof archerKey === 'number' ? archerKey : 0);
    }

    // Back limbs + equipment
    drawArm(PART_INDEX.upperArmB, backFill);
    drawArm(PART_INDEX.lowerArmB, backFill);
    if (hasBracers) {
      const [bx, by, ba] = b[PART_INDEX.lowerArmB];
      this._drawBracer(ctx, bx, by, ba, scale);
    }
    drawLeg(PART_INDEX.thighL, backFill);
    drawLeg(PART_INDEX.calfL, backFill);
    if (hasGreaves) {
      const [lx, ly, la] = b[PART_INDEX.calfL];
      this._drawGreave(ctx, lx, ly, la, scale, p.f || 1);
    }
    if (hasBoots) {
      const [lx, ly, la] = b[PART_INDEX.calfL];
      this._drawBoot(ctx, lx, ly, la, scale, p.f || 1);
    }

    // Torso + Knight Chestplate + Boss Torso Decor (Pyro ember diamond)
    this._drawCapsule(ctx, tx, ty, ta + Math.PI * 0.5, 38 * scale, 19 * scale, frontFill, outline, outlineW);
    if (hasChestplate) {
      this._drawChestplate(ctx, tx, ty, ta, scale, chestRatio);
    }
    if (bossKey) {
      drawBossTorsoDecor(ctx, bossKey, tx, ty, ta, scale, this.time);
    }

    // Front leg + Iron Greave + Heavy Boot
    drawLeg(PART_INDEX.thighR, frontFill);
    drawLeg(PART_INDEX.calfR, frontFill);
    if (hasGreaves) {
      const [rx, ry, ra] = b[PART_INDEX.calfR];
      this._drawGreave(ctx, rx, ry, ra, scale, p.f || 1);
    }
    if (hasBoots) {
      const [rx, ry, ra] = b[PART_INDEX.calfR];
      this._drawBoot(ctx, rx, ry, ra, scale, p.f || 1);
    }

    // Head
    const [hx, hy, ha] = b[PART_INDEX.head];
    const headR = 14.5 * scale;

    // Fluttering cloth scarf ribbon behind head
    this._drawScarfRibbon(ctx, archerKey, palette, scale);

    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(ha);

    // Pure white capsule head
    ctx.fillStyle = frontFill;
    ctx.strokeStyle = outline;
    ctx.lineWidth = outlineW + 0.6;
    ctx.beginPath();
    ctx.arc(0, 0, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Subtle back shading crescent for plump roundness
    ctx.fillStyle = 'rgba(100, 116, 139, 0.16)';
    ctx.beginPath();
    ctx.arc(-p.f * 3 * scale, 2 * scale, headR * 0.85, 0, Math.PI * 2);
    ctx.fill();

    // Minimalist headband
    ctx.fillStyle = palette.scarf;
    ctx.fillRect(-headR * 0.96, -headR * 0.52, headR * 1.92, 5.2 * scale);
    ctx.strokeStyle = palette.scarfDark;
    ctx.lineWidth = 1;
    ctx.strokeRect(-headR * 0.96, -headR * 0.52, headR * 1.92, 5.2 * scale);

    // Crisp eyes
    const ex = (p.f || 1) * 5.2 * scale;
    const ey = 0.5 * scale;
    if (p.al) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      if (p.am) {
        ctx.ellipse(ex, ey, 2.7 * scale, 1.9 * scale, 0, 0, Math.PI * 2);
      } else {
        ctx.arc(ex, ey, 2.4 * scale, 0, Math.PI * 2);
      }
      ctx.fill();
    } else {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.2 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - 3.2 * scale, ey - 3.2 * scale);
      ctx.lineTo(ex + 3.2 * scale, ey + 3.2 * scale);
      ctx.moveTo(ex + 3.2 * scale, ey - 3.2 * scale);
      ctx.lineTo(ex - 3.2 * scale, ey + 3.2 * scale);
      ctx.stroke();
    }

    // Removable metal helmet when p.hl > 0 (or Colossus horned crown)
    if (bossKey === 'colossus' && p.hl > 0) {
      drawBossHeadDecor(ctx, 'colossus', headR * 1.15, p.f || 1);
    } else if (p.hl > 0) {
      this._drawHelmetShape(ctx, 0, -2.2 * scale, headR * 1.12, p.f || 1, isBoss, p.hl === 1 && isBoss);
    }
    if (bossKey === 'sniper' || bossKey === 'pyro') {
      drawBossHeadDecor(ctx, bossKey, headR * 1.08, p.f || 1);
    }

    // Tactical cyan visor across eye line (can coexist with Iron Helmet!)
    if (hasVisor && p.al) {
      this._drawVisor(ctx, p.f || 1, headR, scale);
    }
    ctx.restore();

    // Persistent limb blood decals on white ragdoll
    const decals = this.limbDecals.get(archerKey);
    if (this.settings.blood && decals) {
      for (const dec of decals) {
        const part = b[dec.part];
        if (!part) continue;
        const [bx, by, ba] = part;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(ba);
        ctx.fillStyle = dec.color;
        ctx.globalAlpha = 0.85 * fadeAlpha;
        ctx.beginPath();
        ctx.arc(dec.lx, dec.ly, dec.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Front arm + Agile Bracer + Arm Buckler
    drawArm(PART_INDEX.upperArmF, frontFill);
    drawArm(PART_INDEX.lowerArmF, frontFill);
    if (hasBracers) {
      const [fx, fy, fa] = b[PART_INDEX.lowerArmF];
      this._drawBracer(ctx, fx, fy, fa, scale);
    }
    if (hasBuckler) {
      const [fx, fy, fa] = b[PART_INDEX.upperArmF];
      this._drawBuckler(ctx, fx, fy, fa, scale, p.f || 1, bucklerRatio);
    }

    // Boss #2 independent Tower Shield
    if (p.sb && Array.isArray(p.sb)) {
      drawTowerShield(ctx, p.sb[0], p.sb[1], p.sb[2], p.sb[3], p.sb[4], p.sb[5]);
    }

    // Subtle exhausted sweat bead
    if (p.al && (p.ex || p.tr > 0.45)) {
      const sy = hy - headR - 5 + Math.sin(this.time * 12) * 3;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(hx - (p.f || 1) * headR * 0.9, sy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bow / Siege Crossbow & nocked arrow
    if (p.al) {
      const shX = tx + Math.sin(ta) * 14 * scale;
      const shY = ty - Math.cos(ta) * 14 * scale;
      const draw = p.am ? clamp(p.pw || 0, 0, 1) : 0;
      if (bossKey === 'siege') {
        drawSiegeCrossbow(ctx, shX, shY, p.ag || 0, draw, p.cg || 0, scale, !!p.am);
      } else {
        this._drawBow(ctx, shX, shY, p.ag || 0, draw, p.at || 'default', !!p.am, scale, hasLongbow);
      }
    }

    ctx.restore();
  }

  _drawCloak(ctx, tx, ty, ta, scale = 1, facing = 1, seed = 0) {
    ctx.save();
    ctx.translate(tx, ty - 18 * scale);
    ctx.rotate(ta * 0.5);
    const sway1 = Math.sin(this.time * 4.2 + seed) * 5 * scale;
    const sway2 = Math.sin(this.time * 4.2 + seed - 0.9) * 9 * scale;
    const dir = -facing;
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2 * scale;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(dir * 6 * scale, 0);
    ctx.lineTo(dir * (18 * scale) + sway1 * 0.4, 18 * scale);
    ctx.lineTo(dir * (24 * scale) + sway2, 42 * scale);
    ctx.lineTo(dir * (11 * scale) + sway2 * 0.7, 36 * scale);
    ctx.lineTo(dir * (2 * scale) + sway1 * 0.5, 42 * scale);
    ctx.lineTo(0, 6 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.moveTo(dir * 9 * scale, 4 * scale);
    ctx.lineTo(dir * 16 * scale + sway2 * 0.75, 34 * scale);
    ctx.stroke();
    ctx.restore();
  }

  _drawGreave(ctx, x, y, angle, scale = 1, facing = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(facing, 1);

    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.roundRect(-5.5 * scale, -10 * scale, 11.5 * scale, 22 * scale, [3 * scale, 4 * scale, 2 * scale, 2 * scale]);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.3 * scale;
    ctx.beginPath();
    ctx.moveTo(2.5 * scale, -7 * scale);
    ctx.lineTo(2.5 * scale, 9 * scale);
    ctx.stroke();
    ctx.restore();
  }

  _drawBuckler(ctx, x, y, angle, scale = 1, facing = 1, durRatio = 1) {
    ctx.save();
    ctx.translate(x + facing * 7 * scale, y + 1 * scale);
    ctx.rotate(angle * 0.35 + facing * -0.25);

    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.9 * scale;
    ctx.beginPath();
    ctx.moveTo(-6 * scale, -14 * scale);
    ctx.lineTo(7 * scale, -10 * scale);
    ctx.lineTo(8 * scale, 10 * scale);
    ctx.lineTo(-4 * scale, 14 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.fillRect(-3 * scale, -9 * scale, 4.5 * scale, 18 * scale);

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(2.5 * scale, 0, 2.2 * scale, 0, Math.PI * 2);
    ctx.fill();

    if (durRatio < 0.5) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.moveTo(-3 * scale, -8 * scale);
      ctx.lineTo(2 * scale, 0);
      ctx.lineTo(5 * scale, 8 * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawVisor(ctx, facing = 1, headR = 14.5, scale = 1) {
    ctx.save();
    ctx.scale(facing, 1);
    const y = -1.2 * scale;
    ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
    ctx.fillRect(-headR * 0.2, y - 3.6 * scale, headR * 1.32, 7.2 * scale);

    ctx.fillStyle = '#22d3ee';
    ctx.strokeStyle = '#083344';
    ctx.lineWidth = 1 * scale;
    ctx.beginPath();
    ctx.roundRect(0.5 * scale, y - 2.1 * scale, headR * 1.05, 4.2 * scale, 2 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ecfeff';
    ctx.fillRect(2.2 * scale, y - 1.1 * scale, headR * 0.55, 1.3 * scale);
    ctx.restore();
  }

  _drawChestplate(ctx, tx, ty, ta, scale = 1, durRatio = 1) {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(ta);

    const w = 26 * scale;
    const h = 44 * scale;
    const hw = w * 0.5;
    const hh = h * 0.5;

    const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    grad.addColorStop(0, '#475569');
    grad.addColorStop(0.42, '#cbd5e1');
    grad.addColorStop(1, '#334155');

    // Segmented iron-gray breastplate
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, w, h, [8 * scale, 8 * scale, 6 * scale, 6 * scale]);
    ctx.fill();
    ctx.stroke();

    // Lower waist lames
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.moveTo(-hw + 2 * scale, hh * 0.2);
    ctx.lineTo(hw - 2 * scale, hh * 0.2);
    ctx.moveTo(-hw + 3 * scale, hh * 0.58);
    ctx.lineTo(hw - 3 * scale, hh * 0.58);
    ctx.stroke();

    // Subtle specular highlight
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.roundRect(-hw + 4 * scale, -hh + 4 * scale, 6 * scale, h * 0.42, 3 * scale);
    ctx.fill();

    // Shoulder rivets
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(-hw + 5 * scale, -hh + 6 * scale, 1.8 * scale, 0, Math.PI * 2);
    ctx.arc(hw - 5 * scale, -hh + 6 * scale, 1.8 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Visible fracture cracks when durability drops below 50%
    if (durRatio < 0.5) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.9 * scale;
      ctx.beginPath();
      ctx.moveTo(-hw + 6 * scale, -hh + 10 * scale);
      ctx.lineTo(2 * scale, -2 * scale);
      ctx.lineTo(-4 * scale, 8 * scale);
      ctx.lineTo(hw - 5 * scale, hh - 9 * scale);
      ctx.moveTo(2 * scale, -2 * scale);
      ctx.lineTo(hw - 4 * scale, -6 * scale);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawBoot(ctx, x, y, angle, scale = 1, facing = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(facing, 1);

    // Lower heavy iron greave
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8 * scale;
    ctx.beginPath();
    ctx.roundRect(-7.5 * scale, 2 * scale, 15 * scale, 15 * scale, 3 * scale);
    ctx.fill();
    ctx.stroke();

    // Thick armored toe boot
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(-7.5 * scale, 11 * scale, 21 * scale, 8 * scale, [2 * scale, 4.5 * scale, 2 * scale, 2 * scale]);
    ctx.fill();
    ctx.stroke();

    // Silver ankle buckle
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-3 * scale, 7 * scale, 7 * scale, 3.2 * scale);
    ctx.restore();
  }

  _drawBracer(ctx, x, y, angle, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8 * scale;
    ctx.beginPath();
    ctx.roundRect(-9 * scale, -5.8 * scale, 18 * scale, 11.6 * scale, 3.5 * scale);
    ctx.fill();
    ctx.stroke();

    // Subtle cyan energy trim
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.moveTo(-6 * scale, -2.1 * scale);
    ctx.lineTo(6 * scale, -2.1 * scale);
    ctx.moveTo(-6 * scale, 2.1 * scale);
    ctx.lineTo(6 * scale, 2.1 * scale);
    ctx.stroke();
    ctx.restore();
  }

  _drawScarfRibbon(ctx, archerKey, palette, scale) {
    const nodes = this.scarves.get(archerKey);
    if (!nodes || nodes.length < 2) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Dark subtle border
    ctx.strokeStyle = palette.scarfDark;
    ctx.lineWidth = 6.8 * scale;
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
    ctx.stroke();

    // Main bright cloth ribbon
    ctx.strokeStyle = palette.scarf;
    ctx.lineWidth = 4.6 * scale;
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i < nodes.length; i++) ctx.lineTo(nodes[i].x, nodes[i].y);
    ctx.stroke();
    ctx.restore();
  }

  _drawHelmetShape(ctx, cx, cy, r, facing = 1, isBoss = false, cracked = false) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(facing, 1);

    const grad = ctx.createLinearGradient(-r, -r, r, r);
    grad.addColorStop(0, isBoss ? '#92400e' : '#475569');
    grad.addColorStop(0.45, isBoss ? '#fde047' : '#e2e8f0');
    grad.addColorStop(1, isBoss ? '#78350f' : '#334155');

    // Steel dome visor
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, Math.PI * 0.92, Math.PI * 2.08);
    ctx.lineTo(r * 0.96, r * 0.16);
    ctx.quadraticCurveTo(0, r * 0.02, -r * 0.96, r * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Metallic rim / gold crest for boss
    ctx.strokeStyle = isBoss ? '#facc15' : '#94a3b8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-r * 0.96, r * 0.08);
    ctx.lineTo(r * 0.96, -r * 0.04);
    ctx.stroke();

    if (isBoss) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-r * 0.35, -r * 0.9);
      ctx.quadraticCurveTo(0, -r * 1.48, r * 0.55, -r * 0.78);
      ctx.lineTo(r * 0.25, -r * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Specular gleam
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.22, -r * 0.45, r * 0.34, r * 0.14, -0.45, 0, Math.PI * 2);
    ctx.fill();

    if (cracked) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(r * 0.15, -r * 0.8);
      ctx.lineTo(r * 0.02, -r * 0.4);
      ctx.lineTo(r * 0.2, -r * 0.1);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawDroppedHelmet(ctx, x, y, angle, scale = 1, ownerId = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    this._drawHelmetShape(ctx, 0, 0, 16 * scale, 1, ownerId === 1 && scale > 1.2, false);
    ctx.restore();
  }

  _drawBow(ctx, sx, sy, angle, drawPower, arrowType, showNocked, scale = 1, hasLongbow = false) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(angle);

    const gripX = 34 * scale;
    const pull = drawPower * 22 * scale;
    const limbBack = ((hasLongbow ? -9 : -7) - drawPower * 5.5) * scale;
    const halfH = (hasLongbow ? 33 : 26) * scale;
    const bendX = (hasLongbow ? 15 : 12) * scale;

    // Minimalist steel/slate curved bow (or gold-inlaid reinforced recurve longbow)
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = (hasLongbow ? 8.8 : 7) * scale;
    ctx.beginPath();
    ctx.moveTo(gripX + limbBack, -halfH);
    ctx.quadraticCurveTo(gripX + bendX, 0, gripX + limbBack, halfH);
    ctx.stroke();

    ctx.strokeStyle = hasLongbow ? '#facc15' : '#e2e8f0';
    ctx.lineWidth = (hasLongbow ? 4.8 : 3.8) * scale;
    ctx.beginPath();
    ctx.moveTo(gripX + limbBack, -halfH);
    ctx.quadraticCurveTo(gripX + bendX, 0, gripX + limbBack, halfH);
    ctx.stroke();

    if (hasLongbow) {
      // Gold recurve tips & inner bright inlay
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.1 * scale;
      ctx.beginPath();
      ctx.moveTo(gripX + limbBack - 4 * scale, -halfH - 2 * scale);
      ctx.lineTo(gripX + limbBack + 1 * scale, -halfH + 4 * scale);
      ctx.moveTo(gripX + limbBack - 4 * scale, halfH + 2 * scale);
      ctx.lineTo(gripX + limbBack + 1 * scale, halfH - 4 * scale);
      ctx.stroke();
    }

    // Bowstring
    const nockX = gripX - 6 * scale - pull;
    ctx.strokeStyle = drawPower > 0.88 ? '#fde047' : '#cbd5e1';
    ctx.lineWidth = 1.7 * scale;
    ctx.beginPath();
    ctx.moveTo(gripX + limbBack, -halfH);
    ctx.lineTo(nockX, 0);
    ctx.lineTo(gripX + limbBack, halfH);
    ctx.stroke();

    if (showNocked) {
      this._drawArrow(ctx, nockX + 20 * scale, 0, 0, arrowType, { alpha: 1, scale, isNocked: true });
    }
    ctx.restore();
  }

  _drawArrowTrails(ctx) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const tr of this.trails.values()) {
      const pts = tr.points;
      if (pts.length < 2) continue;
      const meta = ARROWS[tr.type] || BOSS_ARROWS[tr.type] || ARROWS.default;
      const baseColor = meta ? meta.trailColor : 'rgba(248,250,252,0.45)';
      const alphaScale = clamp(tr.life / 0.25, 0, 1);

      for (let i = 1; i < pts.length; i++) {
        const t = i / pts.length;
        ctx.strokeStyle = baseColor;
        ctx.globalAlpha = t * 0.65 * alphaScale;
        ctx.lineWidth = Math.max(0.8, t * 4.5);
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawArrow(ctx, x, y, angle, type = 'default', opts = {}) {
    const {
      alpha = 1,
      scale = 1,
      spin = 0,
      fuseRatio = 0,
      activeTimer = 0,
      isFlying = false,
      isStuck = false,
    } = opts;

    if (type === 'siege_bolt' || type === 'cracker') {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(angle);
      drawBossProjectile(ctx, type, { scale, fuseRatio }, this.time);
      ctx.restore();
      return;
    }

    const id = ARROWS[type] ? type : 'default';
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (scale !== 1) ctx.scale(scale, scale);

    switch (id) {
      case 'default': {
        this._drawBaseShaft(ctx, '#e2e8f0', '#cbd5e1', '#f8fafc');
        break;
      }
      case 'poison': {
        this._drawBaseShaft(ctx, '#dcfce7', '#4ade80', '#22c55e');
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.arc(17, 4 + (Math.sin(this.time * 8 + x) * 1.6), 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(12, -4.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'electro': {
        this._drawBaseShaft(ctx, '#e0f2fe', '#38bdf8', '#7dd3fc');
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(14, -5); ctx.lineTo(26, -2);
        ctx.moveTo(14, 5); ctx.lineTo(26, 2);
        ctx.stroke();
        if (isFlying || Math.random() < 0.25) {
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(6, -6); ctx.lineTo(12, -2); ctx.lineTo(10, 4); ctx.lineTo(18, 6);
          ctx.stroke();
        }
        break;
      }
      case 'balloon': {
        this._drawBaseShaft(ctx, '#f8fafc', '#f472b6', '#f472b6');
        ctx.fillStyle = '#fbcfe8';
        ctx.beginPath();
        ctx.arc(14, 0, 3.6, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'axe': {
        ctx.save();
        if (isFlying) ctx.rotate(spin);
        ctx.fillStyle = '#78716c';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-24, -2.5, 38, 5, 2);
        ctx.fill();
        ctx.stroke();
        // Double crescent battle axe blades
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(6, -15);
        ctx.quadraticCurveTo(22, -17, 20, 0);
        ctx.quadraticCurveTo(22, 17, 6, 15);
        ctx.lineTo(9, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(6, -15);
        ctx.quadraticCurveTo(-7, -14, -5, 0);
        ctx.quadraticCurveTo(-7, 14, 6, 15);
        ctx.lineTo(3, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(15, -11); ctx.quadraticCurveTo(19, 0, 15, 11);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'chainsaw': {
        // Orange motorized housing
        ctx.fillStyle = '#f97316';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-22, -7.5, 19, 15, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-18, -4.5, 6, 9);
        // Toothed buzzing blade bar
        const buzzing = activeTimer > 0 || isFlying;
        const j = buzzing ? Math.sin(this.time * 55) * 1.1 : 0;
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.roundRect(-3, -4.4 + j, 25, 8.8, [0, 4, 4, 0]);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.setLineDash([2.5, 2.2]);
        ctx.lineDashOffset = buzzing ? -this.time * 42 : 0;
        ctx.beginPath();
        ctx.moveTo(-2, -4.6 + j); ctx.lineTo(20, -4.6 + j);
        ctx.moveTo(-2, 4.6 + j); ctx.lineTo(20, 4.6 + j);
        ctx.stroke();
        ctx.setLineDash([]);
        break;
      }
      case 'tnt': {
        this._drawBaseShaft(ctx, '#cbd5e1', '#ef4444', '#ef4444');
        ctx.fillStyle = '#ef4444';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(-6, -7.5, 22, 15, 2.5);
        ctx.fill();
        ctx.stroke();
        // Strapped white stripes
        ctx.fillStyle = '#fef2f2';
        ctx.fillRect(-1, -7.5, 3.6, 15);
        ctx.fillRect(7, -7.5, 3.6, 15);
        // Urgent pulsing red LED when fuse burning
        if (fuseRatio > 0) {
          const speed = 10 + fuseRatio * 34;
          const pulse = (Math.sin(this.time * speed) + 1) * 0.5;
          ctx.fillStyle = `rgba(255, 42, 85, ${0.4 + pulse * 0.6})`;
          ctx.beginPath();
          ctx.arc(5, 0, 5 + pulse * 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = pulse > 0.5 ? '#ffffff' : '#ff2a55';
          ctx.beginPath();
          ctx.arc(5, 0, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'mace': {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([4.5, 2.8]);
        ctx.beginPath();
        ctx.moveTo(-28, 0); ctx.lineTo(6, 0);
        ctx.stroke();
        ctx.setLineDash([]);
        // Spiked iron ball
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(12, 0, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        for (let i = 0; i < 6; i++) {
          const sa = (i / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(12 + Math.cos(sa - 0.25) * 8.5, Math.sin(sa - 0.25) * 8.5);
          ctx.lineTo(12 + Math.cos(sa) * 14.5, Math.sin(sa) * 14.5);
          ctx.lineTo(12 + Math.cos(sa + 0.25) * 8.5, Math.sin(sa + 0.25) * 8.5);
          ctx.closePath();
          ctx.fill();
        }
        break;
      }
      case 'vampire': {
        ctx.strokeStyle = '#450a0a';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(18, 0); ctx.stroke();
        // Bat-wing fletching
        ctx.fillStyle = '#e11d48';
        ctx.strokeStyle = '#881337';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.quadraticCurveTo(-20, -11, -28, -7);
        ctx.quadraticCurveTo(-24, -2, -21, 0);
        ctx.quadraticCurveTo(-24, 2, -28, 7);
        ctx.quadraticCurveTo(-20, 11, -14, 0);
        ctx.fill();
        ctx.stroke();
        // Ruby barbed tip
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.moveTo(27, 0); ctx.lineTo(13, -6); ctx.lineTo(16, 0); ctx.lineTo(13, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'magnet': {
        this._drawBaseShaft(ctx, '#e2e8f0', '#60a5fa', '#60a5fa');
        // Red / Blue U-shaped horseshoe magnet head
        ctx.lineWidth = 5;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = '#3b82f6';
        ctx.beginPath();
        ctx.arc(15, 0, 7.5, Math.PI * 0.5, Math.PI * 1.5, true);
        ctx.stroke();
        ctx.strokeStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(15, 0, 7.5, -Math.PI * 0.5, Math.PI * 0.5, false);
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(10, -10, 4, 5);
        ctx.fillRect(10, 5, 4, 5);
        break;
      }
      case 'shot': {
        // Golden stubby flechette shard
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(20, 0);
        ctx.lineTo(2, -5.5);
        ctx.lineTo(-13, -2.6);
        ctx.lineTo(-13, 2.6);
        ctx.lineTo(2, 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.moveTo(14, 0); ctx.lineTo(1, -2.2); ctx.lineTo(1, 2.2);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'laser': {
        // Sci-fi rotating twin red laser beams during flight
        if (isFlying || (!isStuck && opts.isNocked)) {
          const beamLen = isFlying ? 92 : 24;
          const bAngle = isFlying ? (spin || this.time * 9) - angle : 0;
          ctx.save();
          ctx.rotate(bAngle);
          ctx.globalCompositeOperation = 'lighter';
          // Outer soft red glow
          ctx.strokeStyle = 'rgba(255, 42, 85, 0.36)';
          ctx.lineWidth = isFlying ? 11 : 6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-beamLen, 0); ctx.lineTo(beamLen, 0);
          ctx.stroke();
          // Bright laser core
          ctx.strokeStyle = '#ff2a55';
          ctx.lineWidth = isFlying ? 4.4 : 2.6;
          ctx.beginPath();
          ctx.moveTo(-beamLen, 0); ctx.lineTo(beamLen, 0);
          ctx.stroke();
          ctx.strokeStyle = '#ffe4e6';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(-beamLen, 0); ctx.lineTo(beamLen, 0);
          ctx.stroke();
          ctx.restore();
        }
        // Core emitter pod
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#ff2a55';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ff2a55';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
    }

    ctx.restore();
  }

  _drawBaseShaft(ctx, shaftCol, fletchCol, tipCol) {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.lineTo(17, 0);
    ctx.stroke();

    ctx.strokeStyle = shaftCol;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.lineTo(17, 0);
    ctx.stroke();

    // Fletching
    ctx.strokeStyle = fletchCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-19, 0); ctx.lineTo(-27, -4.5);
    ctx.moveTo(-19, 0); ctx.lineTo(-27, 4.5);
    ctx.stroke();

    // Arrowhead
    ctx.fillStyle = tipCol;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(14, -4.8);
    ctx.lineTo(16, 0);
    ctx.lineTo(14, 4.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  _drawBalloon(ctx, bx, by, ax, ay, colorIdx = 0, r = 22) {
    const col = BALLOON_COLORS[Math.abs(colorIdx) % BALLOON_COLORS.length];
    ctx.save();
    // Taut slightly curved helium string
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    const mx = (ax + bx) * 0.5 + Math.sin(this.time * 5 + colorIdx) * 4;
    const my = (ay + by) * 0.5;
    ctx.quadraticCurveTo(mx, my, bx, by + r * 0.92);
    ctx.stroke();

    // Knot
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(bx, by + r * 0.9);
    ctx.lineTo(bx - 3.5, by + r + 4);
    ctx.lineTo(bx + 3.5, by + r + 4);
    ctx.closePath();
    ctx.fill();

    // Balloon body
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.ellipse(bx, by, r * 0.9, r * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Glossy specular oval
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.ellipse(bx - r * 0.3, by - r * 0.32, r * 0.22, r * 0.36, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawPickup(ctx, x, y, type = 'red_apple', lifeRatio = 1) {
    ctx.save();
    ctx.translate(x, y);

    if (type === 'bomb') {
      // Drifting black bomb that explodes when shot
      const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 30);
      glow.addColorStop(0, 'rgba(239, 68, 68, 0.32)');
      glow.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 2, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.fillRect(-5, -16, 10, 6);
      // Burning fuse spark
      ctx.strokeStyle = '#a16207';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(8, -22, 12, -18);
      ctx.stroke();

      const sp = 4 + Math.sin(this.time * 28) * 2;
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(12, -18, sp, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(-5, -3, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const isWing = type === 'wing_apple';
    const isGold = type === 'gold_apple' || type === 'gold';
    const isGreen = type === 'green_apple' || type === 'green';
    const color = isWing ? '#fef08a' : isGold ? '#facc15' : isGreen ? '#22c55e' : '#ef4444';
    const glowCol = isWing ? 'rgba(254,240,138,0.42)' : isGold ? 'rgba(250,204,21,0.34)' : isGreen ? 'rgba(34,197,94,0.28)' : 'rgba(239,68,68,0.28)';

    // Soft halo
    ctx.fillStyle = glowCol;
    ctx.beginPath();
    ctx.arc(0, 0, isWing ? 28 : 23, 0, Math.PI * 2);
    ctx.fill();

    // Animated tiny wings for rare wing_apple
    if (isWing) {
      const flap = Math.sin(this.time * 14) * 5;
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(dir * 11, -2);
        ctx.quadraticCurveTo(dir * 26, -16 + flap, dir * 30, -4 + flap);
        ctx.quadraticCurveTo(dir * 20, 4 + flap * 0.4, dir * 11, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Circular timer ring only when actively counting down
      if (typeof lifeRatio === 'number' && lifeRatio < 0.99) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 21, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * clamp(lifeRatio, 0, 1));
        ctx.stroke();
      }
    }

    ctx.fillStyle = color;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.48)';
    ctx.beginPath();
    ctx.arc(-4.5, -4.5, 3.8, 0, Math.PI * 2);
    ctx.fill();

    // Stem + leaf
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -12); ctx.lineTo(2, -19);
    ctx.stroke();
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.ellipse(6.5, -16.5, 5.5, 2.8, -0.42, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawAimPreview(ctx, archer, drag) {
    const scale = archer.sc || 1;
    const [tx, ty, ta] = archer.b[PART_INDEX.torso];
    const angle = drag.angle ?? drag.ang ?? 0;
    const realDraw = clamp(archer.pw || 0, 0, 1);
    const minDraw = typeof archer.mdr === 'number' ? archer.mdr : MIN_DRAW;
    const readyToFire = realDraw >= minDraw;
    const inNock = Boolean(archer.nc);
    const rapidStack = archer.rs || 0;
    const sx = tx + Math.sin(ta) * 14 * scale + Math.cos(angle) * 34 * scale;
    const sy = ty - Math.cos(ta) * 14 * scale + Math.sin(angle) * 34 * scale;

    ctx.save();
    // Reverse-drag slingshot line & pull handle with real-draw progress arc
    if (typeof drag.startX === 'number' && typeof drag.curX === 'number') {
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.28)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(drag.startX, drag.startY);
      ctx.lineTo(drag.curX, drag.curY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.beginPath();
      ctx.arc(drag.startX, drag.startY, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Subtle pulsing amber halo when rapid-fire fatigue >= 2 stacks
      if (rapidStack >= 2) {
        const pulse = 0.45 + Math.sin(this.time * 12) * 0.3;
        ctx.strokeStyle = `rgba(245, 158, 11, ${pulse})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(drag.curX, drag.curY, 16, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Base ring
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(drag.curX, drag.curY, 11, 0, Math.PI * 2);
      ctx.stroke();

      // Authoritative realDraw progress arc
      const arcColor = archer.ex
        ? '#ef4444'
        : !readyToFire
          ? '#94a3b8'
          : realDraw >= 0.94
            ? '#fde047'
            : '#38bdf8';
      if (realDraw > 0.01) {
        ctx.strokeStyle = arcColor;
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(drag.curX, drag.curY, 11, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * realDraw);
        ctx.stroke();
      }
    }

    // Exact Matter.js ballistic trajectory dots driven strictly by real draw
    if (inNock || realDraw <= 0.02) {
      ctx.restore();
      return;
    }

    const arrowId = archer.at || 'default';
    const meta = ARROWS[arrowId] || ARROWS.default;
    const speed = arrowSpeedFromPower(realDraw, arrowId, false) * (archer.eq?.[5] ? 1.08 : 1);
    const tremor = archer.ex ? 1 : clamp(archer.tr || 0, 0, 1);

    let px = sx;
    let py = sy;
    let vx = Math.cos(angle) * speed;
    let vy = Math.sin(angle) * speed;
    const gTick = GRAVITY_Y * GRAVITY_SCALE * DT_MS * DT_MS;
    const damp = 1 - ARROW_AIR_FRICTION;

    const hasVisor = Boolean(archer.eq?.[10]);
    const dotCount = Math.round(Math.max(4, Math.round(4 + realDraw * 12)) * (hasVisor ? 1.7 : 1));
    const dotCol = archer.ex ? '#ef4444' : !readyToFire ? '#94a3b8' : meta.color || '#f8fafc';
    const alphaMult = readyToFire ? 0.82 : 0.38;
    for (let i = 1; i <= dotCount; i++) {
      // Simulate 2 physics ticks per preview dot so arc stretches visibly forward
      for (let sub = 0; sub < 2; sub++) {
        vy = (vy + gTick) * damp;
        vx *= damp;
        px += vx;
        py += vy;
      }
      const jx = tremor > 0 ? Math.sin(this.time * 42 + i * 2.1) * tremor * i * 0.8 : 0;
      const jy = tremor > 0 ? Math.cos(this.time * 37 + i * 1.7) * tremor * i * 0.8 : 0;
      const alpha = (1 - i / (dotCount + 1.5)) * alphaMult;
      ctx.fillStyle = dotCol;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(px + jx, py + jy, Math.max(1.8, 4.2 - i * 0.14), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawElectricArcs(ctx) {
    if (!this.electricArcs.length) return;
    ctx.save();
    for (const arc of this.electricArcs) {
      const a = clamp(arc.life / arc.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(arc.pts[0].x, arc.pts[0].y);
      for (let i = 1; i < arc.pts.length; i++) ctx.lineTo(arc.pts[i].x, arc.pts[i].y);
      ctx.stroke();

      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawVampireOrbs(ctx) {
    if (!this.vampOrbs.length) return;
    ctx.save();
    for (const orb of this.vampOrbs) {
      if (orb.t < 0) continue;
      ctx.fillStyle = 'rgba(225, 29, 72, 0.35)';
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.r * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawParticles(ctx) {
    for (const pt of this.particles) {
      const a = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = pt.kind === 'smoke' ? a * 0.45 : a;
      if (pt.kind === 'dot' || pt.kind === 'blood_drop') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'bubble') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(134, 239, 172, 0.32)';
        ctx.fill();
      } else if (pt.kind === 'confetti') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.w * 0.5, -pt.h * 0.5, pt.w, pt.h);
      } else if (pt.kind === 'smoke') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = Math.max(1.2, 5.5 * a);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawTexts(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      const a = clamp(t.life / t.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.font = `800 ${t.size}px -apple-system, "Segoe UI", "PingFang SC", sans-serif`;
      ctx.strokeStyle = 'rgba(7, 10, 14, 0.88)';
      ctx.lineWidth = 4;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }

    if (this.banner) {
      const a = clamp(this.banner.life / this.banner.maxLife, 0, 1);
      const pop = 1 + (1 - Math.min(1, a * 2)) * 0.14;
      ctx.globalAlpha = Math.min(1, a * 1.45);
      ctx.save();
      let bannerY = this.banner.y;
      if (this.banner.bossKey && this.bossHudBottom !== null) {
        // Keep the entrance title below the DOM health bar even during camera shake.
        const transform = ctx.getTransform();
        bannerY = Math.max(bannerY, ((this.bossHudBottom + 6) * this.view.dpr - transform.f) / transform.d + 34 * pop);
      }
      ctx.translate(this.banner.x, bannerY);
      ctx.scale(pop, pop);
      const bossAvatar = this.banner.bossKey && this.bossAvatars && this.bossAvatars[this.banner.bossKey];
      if (bossAvatar && bossAvatar.complete && bossAvatar.naturalWidth > 0) {
        const cy = -2;
        const r = 28;
        ctx.save();
        ctx.translate(-146, 0);
        ctx.fillStyle = '#0f141b';
        ctx.beginPath();
        ctx.arc(0, cy, r + 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, cy, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(bossAvatar, -r, cy - r, r * 2, r * 2);
        ctx.restore();
        ctx.strokeStyle = this.banner.color || '#fde047';
        ctx.lineWidth = 3;
        ctx.shadowColor = this.banner.color || '#fde047';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(0, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.font = '900 32px -apple-system, "Segoe UI", sans-serif';
      ctx.strokeStyle = '#070a0e';
      ctx.lineWidth = 7;
      ctx.strokeText(this.banner.text, 0, 0);
      ctx.fillStyle = this.banner.color || '#fde047';
      ctx.fillText(this.banner.text, 0, 0);
      if (this.banner.sub) {
        ctx.font = '700 15px -apple-system, "PingFang SC", sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeText(this.banner.sub, 0, 26);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(this.banner.sub, 0, 26);
      }
      ctx.restore();
    }
    ctx.restore();
  }
}
