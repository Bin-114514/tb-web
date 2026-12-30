// Shared constants, 12 arrow definitions, 5 floating-stone arenas, pickup types, and math helpers.

export const WORLD_W = 1280;
export const WORLD_H = 720;
export const FIXED_DT = 1 / 60;
export const DT_MS = FIXED_DT * 1000;
export const BASE_PULL_RATE = 1.25;
export const MIN_DRAW = 0.28;
export const NOCK_COOLDOWN = 0.22;
export const CANCEL_STAMINA_COST = 2;
export const RAPID_WINDOW = 1.25;
export const RAPID_MAX_STACK = 4;
export const STAMINA_REGEN_DELAY = 0.9;
export const STAMINA_REGEN_RATE = 10.5;
export const GRAVITY_Y = 0.95;
export const GRAVITY_SCALE = 0.001;
export const ARROW_AIR_FRICTION = 0.0018;
export const ABYSS_Y = 795;
export const MAX_HP = 100;
export const MAX_STAMINA = 100;
export const JUMP_COST = 10;
export const BO5_WINS = 3;

export const PART_NAMES = [
  'head',
  'torso',
  'upperArmF',
  'lowerArmF',
  'upperArmB',
  'lowerArmB',
  'thighL',
  'calfL',
  'thighR',
  'calfR',
];

export const ARROW_ORDER = [
  'default',
  'poison',
  'electro',
  'balloon',
  'axe',
  'chainsaw',
  'tnt',
  'mace',
  'vampire',
  'magnet',
  'shot',
  'laser',
];

export const DEFAULT_LOADOUT = [
  'default',
  'balloon',
  'chainsaw',
  'tnt',
  'electro',
  'vampire',
];

export const ARROWS = {
  default: {
    id: 'default',
    name: 'Standard',
    zhName: '普通箭',
    short: '均衡',
    desc: '轻巧精准、耗力极低的经典木箭',
    color: '#f8fafc',
    accent: '#cbd5e1',
    trailColor: 'rgba(248,250,252,0.55)',
    stats: { dmg: 3, stm: 1, wgt: 2 },
    baseDamage: 26,
    shotCost: 5.5,
    holdMult: 0.45,
    weight: 0.85,
    speedMult: 1.05,
    stick: true,
  },
  poison: {
    id: 'poison',
    name: 'Poison',
    zhName: '毒箭',
    short: '剧毒',
    desc: '命中后触发持续4秒的毒素伤害',
    color: '#4ade80',
    accent: '#16a34a',
    trailColor: 'rgba(74,222,128,0.6)',
    stats: { dmg: 4, stm: 2, wgt: 2 },
    baseDamage: 14,
    shotCost: 10.5,
    holdMult: 0.85,
    weight: 0.95,
    speedMult: 1.0,
    stick: true,
  },
  electro: {
    id: 'electro',
    name: 'Electro',
    zhName: '电击箭',
    short: '麻痹',
    desc: '高压电流令敌人肢体抽搐并流失体力',
    color: '#38bdf8',
    accent: '#e0f2fe',
    trailColor: 'rgba(56,189,248,0.72)',
    stats: { dmg: 3, stm: 3, wgt: 2 },
    baseDamage: 18,
    shotCost: 12.5,
    holdMult: 0.95,
    weight: 0.95,
    speedMult: 1.05,
    stick: true,
  },
  balloon: {
    id: 'balloon',
    name: 'Balloon',
    zhName: '气球箭',
    short: '浮空',
    desc: '绑定氦气球将命中部位缓缓拉向高空',
    color: '#f472b6',
    accent: '#fbcfe8',
    trailColor: 'rgba(244,114,182,0.6)',
    stats: { dmg: 1, stm: 2, wgt: 1 },
    baseDamage: 7,
    shotCost: 10.5,
    holdMult: 0.85,
    weight: 0.72,
    speedMult: 0.96,
    stick: true,
  },
  axe: {
    id: 'axe',
    name: 'Axe',
    zhName: '战斧箭',
    short: '破甲',
    desc: '高速回旋的沉重飞斧，轻松劈碎头盔',
    color: '#94a3b8',
    accent: '#f1f5f9',
    trailColor: 'rgba(148,163,184,0.55)',
    stats: { dmg: 5, stm: 5, wgt: 5 },
    baseDamage: 35,
    shotCost: 25.0,
    holdMult: 1.45,
    weight: 1.55,
    speedMult: 0.86,
    stick: true,
  },
  chainsaw: {
    id: 'chainsaw',
    name: 'Chainsaw',
    zhName: '电锯箭',
    short: '连斩',
    desc: '钉入目标后高速锯切1秒造成连续撕裂',
    color: '#fb923c',
    accent: '#fed7aa',
    trailColor: 'rgba(251,146,60,0.65)',
    stats: { dmg: 4, stm: 4, wgt: 4 },
    baseDamage: 12,
    shotCost: 21.0,
    holdMult: 1.30,
    weight: 1.35,
    speedMult: 0.88,
    stick: true,
  },
  tnt: {
    id: 'tnt',
    name: 'TNT',
    zhName: '炸药箭',
    short: '爆破',
    desc: '引信1.6秒后范围爆破，敌我均伤',
    color: '#ef4444',
    accent: '#fde047',
    trailColor: 'rgba(239,68,68,0.7)',
    stats: { dmg: 5, stm: 5, wgt: 4 },
    baseDamage: 8,
    shotCost: 30.0,
    holdMult: 1.60,
    weight: 1.48,
    speedMult: 0.84,
    stick: true,
  },
  mace: {
    id: 'mace',
    name: 'Mace',
    zhName: '流星锤箭',
    short: '击退',
    desc: '极重钝器弹射撞击，击碎头盔并强力击退',
    color: '#64748b',
    accent: '#e2e8f0',
    trailColor: 'rgba(100,116,139,0.55)',
    stats: { dmg: 4, stm: 5, wgt: 5 },
    baseDamage: 26,
    shotCost: 24.0,
    holdMult: 1.40,
    weight: 1.85,
    speedMult: 0.84,
    stick: false,
  },
  vampire: {
    id: 'vampire',
    name: 'Vampire',
    zhName: '吸血箭',
    short: '续航',
    desc: '按造成伤害的65%回复生命（单箭上限25）',
    color: '#e11d48',
    accent: '#fda4af',
    trailColor: 'rgba(225,29,72,0.65)',
    stats: { dmg: 3, stm: 3, wgt: 2 },
    baseDamage: 19,
    shotCost: 13.0,
    holdMult: 1.00,
    weight: 0.95,
    speedMult: 1.02,
    stick: true,
  },
  magnet: {
    id: 'magnet',
    name: 'Magnet',
    zhName: '磁铁箭',
    short: '牵引',
    desc: '吸附头盔与苹果，偏转敌箭并微曲追踪金属盔',
    color: '#60a5fa',
    accent: '#f87171',
    trailColor: 'rgba(96,165,250,0.6)',
    stats: { dmg: 3, stm: 2, wgt: 3 },
    baseDamage: 21,
    shotCost: 10.0,
    holdMult: 0.80,
    weight: 1.1,
    speedMult: 0.98,
    stick: true,
  },
  shot: {
    id: 'shot',
    name: 'Shot',
    zhName: '霰弹箭',
    short: '散射',
    desc: '一次射出1主2副共3支扇形散射箭',
    color: '#fbbf24',
    accent: '#fef3c7',
    trailColor: 'rgba(251,191,36,0.6)',
    stats: { dmg: 3, stm: 4, wgt: 3 },
    baseDamage: 24,
    mainDamage: 12,
    subDamage: 6,
    shotCost: 19.0,
    holdMult: 1.20,
    weight: 1.2,
    speedMult: 1.08,
    stick: true,
  },
  laser: {
    id: 'laser',
    name: 'Laser',
    zhName: '激光箭',
    short: '切割',
    desc: '飞行中展开双刃旋转激光，灼烧敌身并引爆炸弹',
    color: '#ff2a55',
    accent: '#ffccd5',
    trailColor: 'rgba(255,42,85,0.78)',
    stats: { dmg: 3, stm: 4, wgt: 2 },
    baseDamage: 17,
    shotCost: 18.5,
    holdMult: 1.20,
    weight: 0.92,
    speedMult: 0.95,
    stick: true,
  },
};

export const ARENAS = [
  {
    id: 'twin_pillars',
    name: '双柱悬台',
    spawns: [
      { x: 255, y: 414 },
      { x: 1025, y: 414 },
    ],
    platforms: [
      { x: 255, y: 550, w: 300, h: 96, kind: 'stone', seed: 11 },
      { x: 1025, y: 550, w: 300, h: 96, kind: 'stone', seed: 23 },
      { x: 640, y: 595, w: 170, h: 68, kind: 'stone', seed: 37 },
    ],
  },
  {
    id: 'high_ground',
    name: '高低断崖',
    spawns: [
      { x: 240, y: 346 },
      { x: 1010, y: 458 },
    ],
    platforms: [
      { x: 240, y: 478, w: 280, h: 88, kind: 'stone', seed: 41 },
      { x: 610, y: 562, w: 165, h: 66, kind: 'stone', seed: 53 },
      { x: 1010, y: 590, w: 300, h: 88, kind: 'stone', seed: 67 },
    ],
  },
  {
    id: 'fortress_gap',
    name: '裂隙石堡',
    spawns: [
      { x: 215, y: 403 },
      { x: 1065, y: 403 },
    ],
    platforms: [
      { x: 225, y: 540, w: 270, h: 98, kind: 'stone', seed: 71 },
      { x: 1055, y: 540, w: 270, h: 98, kind: 'stone', seed: 83 },
      { x: 465, y: 585, w: 110, h: 52, kind: 'stone', seed: 101 },
      { x: 815, y: 585, w: 110, h: 52, kind: 'stone', seed: 109 },
      { x: 640, y: 535, w: 68, h: 150, kind: 'pillar', seed: 97 },
    ],
  },
  {
    id: 'sky_bridges',
    name: '浮桥绝壁',
    spawns: [
      { x: 220, y: 391 },
      { x: 1060, y: 391 },
    ],
    platforms: [
      { x: 220, y: 520, w: 240, h: 82, kind: 'stone', seed: 127 },
      { x: 1060, y: 520, w: 240, h: 82, kind: 'stone', seed: 131 },
      { x: 465, y: 565, w: 145, h: 42, kind: 'stone', seed: 139 },
      { x: 815, y: 565, w: 145, h: 42, kind: 'stone', seed: 149 },
      { x: 640, y: 510, w: 58, h: 140, kind: 'pillar', seed: 157 },
    ],
  },
  {
    id: 'narrow_peaks',
    name: '孤峰对峙',
    spawns: [
      { x: 270, y: 378 },
      { x: 1010, y: 378 },
    ],
    platforms: [
      { x: 270, y: 525, w: 210, h: 118, kind: 'pillar', seed: 163 },
      { x: 1010, y: 525, w: 210, h: 118, kind: 'pillar', seed: 179 },
      { x: 640, y: 492, w: 118, h: 112, kind: 'pillar', seed: 191 },
    ],
  },
];

// Mirror-symmetric 3-platform arena indices used exclusively for fair PvP rotation.
export const PVP_ARENA_INDICES = [0, 4];

export const PICKUP_TYPES = [
  'red_apple',
  'green_apple',
  'gold_apple',
  'wing_apple',
  'bomb',
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function arrowSpeedFromPower(draw, arrowId = 'default', weak = false) {
  if (weak) return 5.8;
  const d = clamp(Number(draw) || 0, 0, 1);
  const speedMult = ARROWS[arrowId]?.speedMult || 1;
  return (6.5 + 19.5 * Math.pow(d, 1.25)) * speedMult;
}

export function bodyToWorldOffset(body, localX, localY, localAngle = 0) {
  const a = body.angle || 0;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const wx = body.position.x + localX * cos - localY * sin;
  const wy = body.position.y + localX * sin + localY * cos;
  const wa = a + localAngle;
  return [wx, wy, wa];
}
