// Matter.js v2 physics engine: 10-part capsule ragdolls, removable helmets, bow deflection,
// real-time stamina & tremor, all 12 special arrows, floating pickups/bombs, PvP BO5 & Solo Endless Boss AI.

import {
  WORLD_W,
  WORLD_H,
  FIXED_DT,
  DT_MS,
  BASE_PULL_RATE,
  MIN_DRAW,
  NOCK_COOLDOWN,
  CANCEL_STAMINA_COST,
  RAPID_WINDOW,
  RAPID_MAX_STACK,
  STAMINA_REGEN_DELAY,
  STAMINA_REGEN_RATE,
  GRAVITY_Y,
  GRAVITY_SCALE,
  ARROW_AIR_FRICTION,
  ABYSS_Y,
  MAX_HP,
  MAX_STAMINA,
  JUMP_COST,
  BO5_WINS,
  PART_NAMES,
  ARROW_ORDER,
  DEFAULT_LOADOUT,
  ARROWS,
  ARENAS,
  PVP_ARENA_INDICES,
  arrowSpeedFromPower,
  bodyToWorldOffset,
} from './arrows.js';
import {
  CHESTPLATE_MAX_DURABILITY,
  BUCKLER_MAX_DURABILITY,
  HEADSHOT_BOUNTY,
  createEmptyEquip,
  cloneEquip,
} from './equipment.js';
import {
  SOLO_GREEN_STAMINA,
  SOLO_GOLD_APPLE_GOLD,
  SOLO_WING_HP,
  SOLO_WING_STAMINA,
  SOLO_WING_GOLD,
  MAX_EXTRA_LIVES,
  SOLO_START_UNLOCKED_SLOTS,
  BABY_MIN_DRAW,
  BABY_NOCK_COOLDOWN,
  BABY_COST_MULT,
  BABY_GOLD_MULT,
  BABY_ENEMY_DMG_MULT,
  BABY_ENEMY_HEADSHOT_CAP,
  STANDARD_MINION_HEADSHOT_CAP,
  STANDARD_BOSS_HEADSHOT_CAP,
  getSoloPickupInterval,
  rollSoloPickupType,
  calcSoloAppleHeal,
  getWaveConfig,
  getMinionKillGold,
  getBossKillGold,
  pickMinionArrow,
  rollMinionSpec,
} from './progression.js';
import {
  BOSS_ARROWS,
  getBossSpecForWave,
  getBossTowerPlatforms,
  pickBossArrow,
} from './bosses.js';

const MAX_STUCK_ARROWS = 25;
const MAX_BALLOONS = 10;
const MAX_BALLOONS_PER_ARCHER = 2;
const MAX_DROPPED_HELMETS = 6;
const MAX_LINEAR_VEL = 28;
const MAX_ANGULAR_VEL = 0.38;
const DEAD_CORPSE_LIFETIME = 2.5;
const DEAD_CORPSE_FADE_START = 1.7;
const ENEMY_RESPAWN_DELAY = 0.85;
const CRACKER_SPLIT_DELAY = 0.6;
const MINI_CRACKER_FUSE = 0.7;
const MINI_CRACKER_RADIUS = 82;
const MINI_CRACKER_DMG = 16;
const MINI_CRACKER_FORCE = 0.022;

const DEFLECTABLE_ARROWS = new Set([
  'default',
  'poison',
  'electro',
  'balloon',
  'vampire',
  'magnet',
  'shot',
]);

const HELMET_SHATTER_ARROWS = new Set(['axe', 'mace', 'siege_bolt']);
const BUCKLER_SHATTER_ARROWS = new Set(['axe', 'mace', 'siege_bolt']);
const DEFAULT_BASE_STATS = {
  maxHp: MAX_HP,
  maxStamina: MAX_STAMINA,
  staminaRegenRate: STAMINA_REGEN_RATE,
  pullRate: BASE_PULL_RATE,
  damageMult: 1.0,
};

const SHOT_OFFSETS = [-0.14, 0, 0.14];

const LASER_BEAM_LEN = 92;
const LASER_SPIN_SPEED = 9;
const LASER_HIT_COOLDOWN = 0.28;
const LASER_BURN_DMG = 8;

const TNT_FUSE_DURATION = 1.6;
const TNT_EXPLOSION_RADIUS = 145;
const TNT_MAX_DMG = 32;
const TNT_MAX_FORCE = 0.045;
const TNT_UP_FORCE = -0.015;
const TNT_STUN_MAX = 0.45;

const BOMB_EXPLOSION_RADIUS = 150;
const BOMB_MAX_DMG = 34;
const BOMB_MAX_FORCE = 0.05;

const CHAINSAW_DURATION = 1.0;
const CHAINSAW_TICK_INTERVAL = 0.2;
const CHAINSAW_TICK_DMG = 5;

const POISON_DURATION = 4.0;
const POISON_TICK_INTERVAL = 0.5;
const POISON_TICK_DMG = 3;

const ELECTRO_DURATION = 1.2;
const ELECTRO_STUN = 0.45;
const ELECTRO_STAMINA_DRAIN = 12;

const PICKUP_WORLD_GRAVITY = GRAVITY_Y * GRAVITY_SCALE * DT_MS * DT_MS * 3600;
const PICKUP_RADIUS = 16;

const PART_HIT_RADII = {
  head: 15.5,
  torso: 19,
  upperArmF: 9,
  lowerArmF: 8,
  upperArmB: 9,
  lowerArmB: 8,
  thighL: 11,
  calfL: 10,
  thighR: 11,
  calfR: 10,
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function wrapAngle(a) {
  if (!Number.isFinite(a)) return 0;
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function r1(n) {
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
}

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function isActiveStuckArrow(s) {
  if (!s) return false;
  if (s.type === 'tnt') return (s.fuseElapsed || 0) < TNT_FUSE_DURATION;
  if (s.type === 'cracker') return (s.fuseElapsed || 0) < CRACKER_SPLIT_DELAY;
  if (s.type === 'chainsaw') return (s.activeTimer || 0) > 0;
  return false;
}

function getArrowDef(id) {
  if (id && ARROWS && ARROWS[id]) return ARROWS[id];
  if (id && BOSS_ARROWS && BOSS_ARROWS[id]) return BOSS_ARROWS[id];
  if (ARROWS && ARROWS.default) return ARROWS.default;
  return {
    id: 'default',
    baseDamage: 26,
    shotCost: 5.5,
    holdMult: 0.45,
    weight: 0.85,
    speedMult: 1.05,
    stick: true,
  };
}

function normalizeArrowId(id) {
  if (id && ARROWS && ARROWS[id]) return id;
  if (id && BOSS_ARROWS && BOSS_ARROWS[id]) return id;
  return 'default';
}

function normalizeLoadout(arr) {
  const base = Array.isArray(arr) && arr.length > 0 ? arr : DEFAULT_LOADOUT;
  const out = [];
  for (let i = 0; i < 6; i++) {
    out.push(normalizeArrowId(base[i] ?? DEFAULT_LOADOUT[i] ?? 'default'));
  }
  return out;
}

function wrapArenaIndex(idx) {
  const len = Array.isArray(ARENAS) && ARENAS.length > 0 ? ARENAS.length : 1;
  const n = Number.isFinite(idx) ? Math.floor(idx) : 0;
  return ((n % len) + len) % len;
}

function normalizeArenaIndex(mode, idx) {
  if (mode !== 'pvp') return wrapArenaIndex(idx);
  const pool = Array.isArray(PVP_ARENA_INDICES) && PVP_ARENA_INDICES.length > 0 ? PVP_ARENA_INDICES : [0];
  const n = Number.isFinite(idx) ? Math.floor(idx) : 0;
  const wrapped = wrapArenaIndex(n);
  if (pool.includes(wrapped)) return wrapped;
  return pool[((n % pool.length) + pool.length) % pool.length];
}

function nextArenaIndex(mode, currentIdx) {
  if (mode !== 'pvp') return wrapArenaIndex(currentIdx + 1);
  const pool = Array.isArray(PVP_ARENA_INDICES) && PVP_ARENA_INDICES.length > 0 ? PVP_ARENA_INDICES : [0];
  const pos = pool.indexOf(currentIdx);
  return pool[pos === -1 ? 0 : (pos + 1) % pool.length];
}

function worldToBodyLocal(body, wx, wy, wAngle = 0) {
  const dx = wx - body.position.x;
  const dy = wy - body.position.y;
  const cos = Math.cos(-body.angle);
  const sin = Math.sin(-body.angle);
  return {
    localX: dx * cos - dy * sin,
    localY: dx * sin + dy * cos,
    localAngle: wAngle - body.angle,
  };
}

function distPointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segmentsIntersect(ax1, ay1, ax2, ay2, bx1, by1, bx2, by2) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax1, ay1, bx1, by1, bx2, by2) !== ccw(ax2, ay2, bx1, by1, bx2, by2) &&
    ccw(ax1, ay1, ax2, ay2, bx1, by1) !== ccw(ax1, ay1, ax2, ay2, bx2, by2)
  );
}

function distSegmentToSegment(ax1, ay1, ax2, ay2, bx1, by1, bx2, by2) {
  if (segmentsIntersect(ax1, ay1, ax2, ay2, bx1, by1, bx2, by2)) return 0;
  return Math.min(
    distPointToSegment(ax1, ay1, bx1, by1, bx2, by2),
    distPointToSegment(ax2, ay2, bx1, by1, bx2, by2),
    distPointToSegment(bx1, by1, ax1, ay1, ax2, ay2),
    distPointToSegment(bx2, by2, ax1, ay1, ax2, ay2)
  );
}

function randomArrowId(preferSpecial = false) {
  if (!preferSpecial) {
    return ARROW_ORDER[Math.floor(Math.random() * ARROW_ORDER.length)] || 'default';
  }
  const specials = ARROW_ORDER.filter((id) => id !== 'default');
  return specials[Math.floor(Math.random() * specials.length)] || 'default';
}

export class PhysicsWorld {
  constructor({
    mode = 'solo',
    soloPreset = 'standard',
    arenaIndex = 0,
    loadouts = [DEFAULT_LOADOUT, DEFAULT_LOADOUT],
    randomMode = false,
  } = {}) {
    const M = globalThis.Matter;
    if (!M) throw new Error('Matter.js not loaded');
    this.M = M;

    this.mode = mode === 'pvp' ? 'pvp' : 'solo';
    this.soloPreset = this.mode === 'solo' && soloPreset === 'baby' ? 'baby' : 'standard';
    this.arenaIndex = normalizeArenaIndex(this.mode, arenaIndex);
    this.loadouts = [
      normalizeLoadout(loadouts?.[0]),
      normalizeLoadout(loadouts?.[1]),
    ];
    this.randomModes = [Boolean(randomMode), Boolean(randomMode)];
    this.randomMode = Boolean(randomMode);
    this.selectedSlots = [0, 0];

    this.scores = [0, 0];
    this.round = 1;
    this.wave = 1;
    this.kills = 0;
    this.bossesKilled = 0;
    this.bossActive = false;
    this.winner = -1;
    this.winnerSide = null;
    this.matchWinner = -1;
    this.matchWinnerSide = null;
    this.winReason = '';
    this.pendingEquipment = [createEmptyEquip(), createEmptyEquip()];
    this.playerGold = [0, 0];
    this.playerStats = { ...DEFAULT_BASE_STATS };
    this.soloCarryHp = null;
    this.playerExtraLives = 0;
    this.unlockedSlots = this.mode === 'solo'
      ? (this.soloPreset === 'baby' ? 6 : SOLO_START_UNLOCKED_SLOTS)
      : 6;
    this.baseArcherMass = 0;
    this.waveGoldEarned = 0;
    this.waveTotalEnemies = 1;
    this.waveMaxConcurrent = 1;

    this.engine = null;
    this.resetMatch({
      mode: this.mode,
      soloPreset: this.soloPreset,
      arenaIndex: this.arenaIndex,
      loadouts: this.loadouts,
      randomMode: this.randomMode,
    });
  }

  _isBabyP1(archer) {
    return Boolean(this.mode === 'solo' && this.soloPreset === 'baby' && archer && archer.id === 0);
  }

  _getArcherById(id) {
    if (this.archerById && this.archerById.has(id)) return this.archerById.get(id);
    if (this.archers) {
      for (const a of this.archers) {
        if (a && a.id === id) return a;
      }
    }
    return null;
  }

  getActiveBodyCount() {
    if (!this.engine) return 0;
    return this.M.Composite.allBodies(this.engine.world).length;
  }

  setPlayerStats(stats = {}, { healDelta = 0, stamDelta = 0 } = {}) {
    this.playerStats = {
      maxHp: Math.max(MAX_HP, Number(stats.maxHp) || this.playerStats.maxHp),
      maxStamina: Math.max(MAX_STAMINA, Number(stats.maxStamina) || this.playerStats.maxStamina),
      staminaRegenRate: Number(stats.staminaRegenRate) || this.playerStats.staminaRegenRate,
      pullRate: Number(stats.pullRate) || this.playerStats.pullRate,
      damageMult: Number(stats.damageMult) || this.playerStats.damageMult,
    };
    const p0 = this.archers?.[0];
    if (p0) {
      p0.stats = { ...this.playerStats };
      p0.maxHp = p0.stats.maxHp;
      p0.maxStamina = p0.stats.maxStamina;
      if (healDelta > 0) {
        p0.hp = Math.min(p0.stats.maxHp, Math.round((p0.hp + healDelta) * 10) / 10);
      } else {
        p0.hp = Math.min(p0.stats.maxHp, p0.hp);
      }
      if (stamDelta > 0) {
        p0.stamina = Math.min(p0.stats.maxStamina, Math.round((p0.stamina + stamDelta) * 10) / 10);
      } else {
        p0.stamina = Math.min(p0.stats.maxStamina, p0.stamina);
      }
      if (this.mode === 'solo') {
        this.soloCarryHp = p0.hp;
      }
    }
  }

  healPlayer(amount) {
    const p0 = this.archers?.[0];
    if (!p0 || !p0.alive) return 0;
    const prev = p0.hp;
    p0.hp = Math.min(p0.stats.maxHp, Math.round((p0.hp + Math.max(0, Number(amount) || 0)) * 10) / 10);
    if (this.mode === 'solo') this.soloCarryHp = p0.hp;
    return p0.hp - prev;
  }

  setPlayerExtraLives(lives) {
    const clamped = clamp(Math.floor(Number(lives) || 0), 0, MAX_EXTRA_LIVES);
    this.playerExtraLives = clamped;
    if (this.archers?.[0]) this.archers[0].extraLives = clamped;
  }

  setUnlockedSlots(count) {
    const clamped = this.mode === 'solo' ? clamp(Math.floor(Number(count) || SOLO_START_UNLOCKED_SLOTS), 1, 6) : 6;
    this.unlockedSlots = clamped;
    if (this.selectedSlots[0] >= clamped) {
      this.selectArrowSlot(0, 0);
    }
  }

  jumpToWave(waveNum) {
    const w = Math.max(1, Math.floor(Number(waveNum) || 1));
    this.wave = w;
    this.bossesKilled = Math.floor((w - 1) / 5);
    this.winner = -1;
    this.winnerSide = null;
    this.matchWinner = -1;
    this.matchWinnerSide = null;
    if (this.mode === 'solo' && this.archers?.[0]?.alive) {
      this.soloCarryHp = clamp(this.archers[0].hp, 1, this.playerStats.maxHp);
    }
    this._setupRound();
  }

  resetMatch(options = {}) {
    if (options.mode !== undefined) {
      this.mode = options.mode === 'pvp' ? 'pvp' : 'solo';
    }
    if (options.soloPreset !== undefined) {
      this.soloPreset = this.mode === 'solo' && options.soloPreset === 'baby' ? 'baby' : 'standard';
    } else if (this.mode !== 'solo') {
      this.soloPreset = 'standard';
    }
    if (options.arenaIndex !== undefined) {
      this.arenaIndex = normalizeArenaIndex(this.mode, options.arenaIndex);
    } else {
      this.arenaIndex = normalizeArenaIndex(this.mode, this.arenaIndex);
    }
    if (Array.isArray(options.loadouts)) {
      if (options.loadouts[0]) this.loadouts[0] = normalizeLoadout(options.loadouts[0]);
      if (options.loadouts[1]) this.loadouts[1] = normalizeLoadout(options.loadouts[1]);
    }
    if (options.randomMode !== undefined) {
      this.randomMode = Boolean(options.randomMode);
      this.randomModes = [this.randomMode, this.randomMode];
    }
    if (Array.isArray(options.equipment)) {
      this.pendingEquipment = [
        cloneEquip(options.equipment[0]),
        cloneEquip(options.equipment[1]),
      ];
    } else if (options.equipment === undefined) {
      this.pendingEquipment = [createEmptyEquip(), createEmptyEquip()];
    }
    if (Array.isArray(options.gold)) {
      this.playerGold = [
        Math.max(0, Math.floor(Number(options.gold[0]) || 0)),
        Math.max(0, Math.floor(Number(options.gold[1]) || 0)),
      ];
    }

    this.playerStats = options.playerStats ? { ...DEFAULT_BASE_STATS, ...options.playerStats } : { ...DEFAULT_BASE_STATS };
    this.soloCarryHp = null;
    this.playerExtraLives = Math.max(0, Math.min(MAX_EXTRA_LIVES, Math.floor(Number(options.extraLives) || 0)));
    const defaultSlots = this.soloPreset === 'baby' ? 6 : SOLO_START_UNLOCKED_SLOTS;
    this.unlockedSlots = this.mode === 'solo'
      ? clamp(Math.floor(Number(options.unlockedSlots) || defaultSlots), 1, 6)
      : 6;
    this.bossesKilled = 0;

    this.scores = [0, 0];
    this.round = 1;
    this.wave = 1;
    this.kills = 0;
    this.winnerSide = null;
    this.matchWinner = -1;
    this.matchWinnerSide = null;
    this.selectedSlots = [0, 0];
    this._setupRound();
  }

  nextRound(arenaIndex) {
    if (this.mode === 'solo') {
      if (this.soloPreset === 'baby') {
        this.soloCarryHp = this.playerStats.maxHp;
      } else {
        const p0 = this.archers?.[0];
        if (p0 && p0.alive) {
          this.soloCarryHp = clamp(p0.hp, 1, this.playerStats.maxHp);
        }
      }
      if (this.winner === 0) {
        this.wave += 1;
      }
    }
    this.round += 1;
    if (arenaIndex !== undefined && arenaIndex !== null) {
      this.arenaIndex = normalizeArenaIndex(this.mode, arenaIndex);
    } else {
      this.arenaIndex = nextArenaIndex(this.mode, this.arenaIndex);
    }
    this._setupRound();
  }

  setEquipment(pid, eq) {
    if (pid !== 0 && pid !== 1) return;
    const clean = cloneEquip(eq);
    this.pendingEquipment[pid] = clean;
    const archer = this._getArcherById(pid);
    if (archer) {
      archer.equipment = cloneEquip(clean);
      archer.helmet = clean.helmet ? Math.max(archer.helmet || 0, 1) : 0;
      archer.chestplateHp = clean.chestplate ? clean.chestplateHp : 0;
      archer.bucklerHp = clean.buckler ? clean.bucklerHp : 0;
    }
  }

  syncGold(goldArr) {
    if (!Array.isArray(goldArr)) return;
    this.playerGold = [
      Math.max(0, Math.floor(Number(goldArr[0]) || 0)),
      Math.max(0, Math.floor(Number(goldArr[1]) || 0)),
    ];
    if (this.archers) {
      const p0 = this._getArcherById(0);
      const p1 = this.mode === 'pvp' ? this._getArcherById(1) : null;
      if (p0) p0.gold = this.playerGold[0];
      if (p1) p1.gold = this.playerGold[1];
    }
  }

  setLoadout(pid, arr6, randomMode = false) {
    if (pid !== 0 && pid !== 1) return;
    this.loadouts[pid] = normalizeLoadout(arr6);
    this.randomModes[pid] = Boolean(randomMode);
    if (pid === 0) this.randomMode = this.randomModes[0];
    const archer = this._getArcherById(pid);
    if (archer) {
      const maxSlot = this.mode === 'solo' && pid === 0 ? Math.max(0, this.unlockedSlots - 1) : 5;
      const slot = clamp(this.selectedSlots[pid] || 0, 0, maxSlot);
      archer.arrowType = this.randomModes[pid]
        ? randomArrowId(false)
        : this.loadouts[pid][slot];
    }
  }

  selectArrowSlot(pid, slotIndex) {
    if (pid !== 0 && pid !== 1) return 'default';
    const maxSlots = this.mode === 'solo' && pid === 0 && !this.randomModes[0]
      ? Math.max(1, Math.min(6, this.unlockedSlots))
      : 6;
    const idx = ((Math.floor(Number(slotIndex) || 0) % maxSlots) + maxSlots) % maxSlots;
    this.selectedSlots[pid] = idx;
    const archer = this._getArcherById(pid);
    if (this.randomModes[pid]) {
      return archer ? archer.arrowType : 'default';
    }
    const arrowId = normalizeArrowId(this.loadouts[pid][idx]);
    if (archer) {
      archer.arrowType = arrowId;
    }
    return arrowId;
  }

  _setupRound() {
    if (this.engine) {
      this.M.World.clear(this.engine.world, false);
      this.M.Engine.clear(this.engine);
    }

    this.arena = ARENAS[this.arenaIndex] || ARENAS[0];
    this.mapId = this.arena.id;

    this.engine = this.M.Engine.create({
      positionIterations: 8,
      velocityIterations: 6,
      constraintIterations: 3,
    });
    this.engine.gravity.y = GRAVITY_Y;
    this.engine.gravity.scale = GRAVITY_SCALE;

    this.tick = 0;
    this.time = 0;
    this.winner = -1;
    this.winnerSide = null;
    this.winReason = '';
    this._inStep = false;
    this._pvpDeathReasons = ['', ''];
    this.hitstopTimer = 0;
    this.slowMoTimer = 0;
    this.slowMoFactor = 1;

    this.events = [];
    this.nextArrowId = 1;
    this.nextVolleyId = 1;
    this.nextPickupId = 1;
    this.nextHelmetId = 1;
    this.nextBalloonId = 1;
    this.nextArcherId = 1;
    this.nextMiniCrackerId = 1;

    this.apples = [];
    this.pickupTimer = this.mode === 'solo' ? getSoloPickupInterval(this.wave) * 0.55 : 2.4;
    this.flyingArrows = [];
    this.stuckArrows = [];
    this.droppedHelmets = [];
    this.balloons = [];
    this.miniCrackers = [];

    this.arrowByBodyId = new Map();
    this.partByBodyId = new Map();
    this.shieldByBodyId = new Map();
    this.archerById = new Map();
    this.inputsById = new Map();
    this.aiById = new Map();
    this.staticBodies = [];
    this.extraPlatforms = [];
    this.enemyQueue = [];
    this.spawnTimer = 0;
    this.waveGoldEarned = 0;

    const p0Spawn = this.arena.spawns[0];
    const p1Spawn = this.arena.spawns[1];

    const waveCfg = this.mode === 'solo' ? getWaveConfig(this.wave, this.bossesKilled) : null;
    const isBossWave = Boolean(this.mode === 'solo' && waveCfg.isBossWave);
    const bossSpec = isBossWave ? getBossSpecForWave(this.wave) : null;
    this.bossActive = isBossWave;
    this.activeBossSpec = bossSpec;

    this.wavePlatforms = [...this.arena.platforms];
    this.rightPerches = [];
    this.waveMaxConcurrent = 1;

    if (this.mode === 'solo') {
      const leftPlats = this.arena.platforms.filter((p) => p.x < 540);
      const makePerch = (slab, slot) => ({
        slot,
        x: slab.x,
        y: slab.y - slab.h * 0.5 - 86,
      });

      if (bossSpec && bossSpec.bossKey === 'sniper') {
        const towerPlats = getBossTowerPlatforms();
        // Reserve right-rear for Sniper tower; place 2 non-overlapping front/mid-low escort slabs
        const escortSlabs = [
          { x: 675, y: 558, w: 136, h: 44, kind: 'stone', seed: 401 },
          { x: 848, y: 492, w: 132, h: 44, kind: 'stone', seed: 409 },
        ];
        this.extraPlatforms = [...towerPlats, ...escortSlabs];
        this.wavePlatforms = [...leftPlats, ...this.extraPlatforms];
        this.rightPerches = [
          { slot: 0, x: 1052, y: 244, isTower: true },
          makePerch(escortSlabs[0], 1),
          makePerch(escortSlabs[1], 2),
        ];
        this.waveMaxConcurrent = Math.min(waveCfg.maxConcurrent, 3);
      } else {
        const presetIdx = (this.wave - 1) % 3;
        let rightSlabs = [];
        if (presetIdx === 0) {
          // Preset 0: Front-low, mid-step, back-high staircase (+ optional upper-front slab for 4-enemy waves)
          const sA = { x: 685, y: 572, w: 146, h: 46, kind: 'stone', seed: 501 };
          const sB = { x: 895, y: 504, w: 156, h: 48, kind: 'stone', seed: 509 };
          const sC = { x: 1115, y: 428, w: 156, h: 50, kind: 'stone', seed: 521 };
          rightSlabs = [sA, sB, sC];
          this.rightPerches = [makePerch(sB, 0), makePerch(sA, 1), makePerch(sC, 2)];
          if (waveCfg.maxConcurrent >= 4) {
            const sD = { x: 785, y: 318, w: 132, h: 38, kind: 'stone', seed: 529 };
            rightSlabs.push(sD);
            this.rightPerches.push(makePerch(sD, 3));
          }
        } else if (presetIdx === 1) {
          // Preset 1: Front mid-low + rear stacked low/high pair (+ optional mid-high slab for 4-enemy waves)
          const sA = { x: 705, y: 556, w: 156, h: 48, kind: 'stone', seed: 541 };
          const sB = { x: 980, y: 568, w: 170, h: 52, kind: 'stone', seed: 547 };
          const sC = { x: 1120, y: 378, w: 158, h: 46, kind: 'stone', seed: 557 };
          rightSlabs = [sA, sB, sC];
          this.rightPerches = [makePerch(sB, 0), makePerch(sA, 1), makePerch(sC, 2)];
          if (waveCfg.maxConcurrent >= 4) {
            const sD = { x: 845, y: 360, w: 138, h: 40, kind: 'stone', seed: 563 };
            rightSlabs.push(sD);
            this.rightPerches.push(makePerch(sD, 3));
          }
        } else {
          // Preset 2: Staggered 4-slab matrix
          const sA = { x: 675, y: 562, w: 146, h: 46, kind: 'stone', seed: 571 };
          const sB = { x: 830, y: 416, w: 144, h: 44, kind: 'stone', seed: 577 };
          const sC = { x: 995, y: 544, w: 160, h: 50, kind: 'stone', seed: 587 };
          const sD = { x: 1145, y: 366, w: 146, h: 44, kind: 'stone', seed: 593 };
          rightSlabs = [sA, sB, sC, sD];
          this.rightPerches = [makePerch(sC, 0), makePerch(sA, 1), makePerch(sB, 2), makePerch(sD, 3)];
        }
        this.extraPlatforms = rightSlabs;
        this.wavePlatforms = [...leftPlats, ...rightSlabs];
        this.waveMaxConcurrent = waveCfg.maxConcurrent;
      }
    }

    for (const p of this.wavePlatforms) {
      const body = this.M.Bodies.rectangle(p.x, p.y, p.w, p.h, {
        isStatic: true,
        friction: 0.95,
        frictionStatic: 2.5,
        restitution: 0.04,
        label: `platform:${p.kind}`,
      });
      body._platform = p;
      this.staticBodies.push(body);
      this.M.Composite.add(this.engine.world, body);
    }

    const p0Equip = cloneEquip(this.pendingEquipment[0]);
    const p0Helmet = p0Equip.helmet ? 1 : 0;
    const p0Stats = this.mode === 'solo' ? { ...this.playerStats } : { ...DEFAULT_BASE_STATS };
    const p0Hp = this.mode === 'solo' && this.soloCarryHp !== null
      ? clamp(this.soloCarryHp, 1, p0Stats.maxHp)
      : p0Stats.maxHp;

    const p0StartArrow = this.randomModes[0]
      ? randomArrowId(false)
      : this.loadouts[0][clamp(this.selectedSlots[0] || 0, 0, Math.max(0, this.unlockedSlots - 1))];

    const player0 = this._createArcher(0, p0Spawn.x, p0Spawn.y, 1, {
      scale: 1.0,
      isBoss: false,
      stats: p0Stats,
      startHp: p0Hp,
      helmet: p0Helmet,
      equipment: p0Equip,
      gold: this.playerGold[0] || 0,
      extraLives: this.mode === 'solo' ? this.playerExtraLives : 0,
      arrowType: p0StartArrow,
    });
    if (!this.baseArcherMass) {
      this.baseArcherMass = player0.totalMass;
    }

    this.archers = [player0];
    this.archerById.set(0, player0);
    this.inputs = [{ crouch: false, aim: false, ang: 0.08, pwr: 0 }];
    this.inputsById.set(0, this.inputs[0]);

    if (this.mode === 'pvp') {
      const p1Equip = cloneEquip(this.pendingEquipment[1]);
      const p1Helmet = p1Equip.helmet ? 1 : 0;
      const p1StartArrow = this.randomModes[1]
        ? randomArrowId(false)
        : this.loadouts[1][this.selectedSlots[1] || 0];
      const player1 = this._createArcher(1, p1Spawn.x, p1Spawn.y, -1, {
        scale: 1.0,
        isBoss: false,
        stats: { ...DEFAULT_BASE_STATS },
        startHp: MAX_HP,
        helmet: p1Helmet,
        equipment: p1Equip,
        gold: this.playerGold[1] || 0,
        arrowType: p1StartArrow,
      });
      this.archers.push(player1);
      this.archerById.set(1, player1);
      const inp1 = { crouch: false, aim: false, ang: Math.PI - 0.08, pwr: 0 };
      this.inputs.push(inp1);
      this.inputsById.set(1, inp1);
      this.ai = null;
      this.waveTotalEnemies = 1;
    } else {
      // Build Solo wave spawn queue (Boss first if Boss wave, then wave minions)
      if (isBossWave && bossSpec) {
        this.enemyQueue.push(bossSpec);
      }
      for (let i = 0; i < waveCfg.minionCount; i++) {
        this.enemyQueue.push(rollMinionSpec(this.wave));
      }
      this.waveTotalEnemies = this.enemyQueue.length;

      // Spawn up to waveMaxConcurrent enemies onto staggered right-side perches
      const initialCount = Math.min(this.waveMaxConcurrent, this.enemyQueue.length);
      for (let i = 0; i < initialCount; i++) {
        this._spawnNextSoloEnemy();
      }
      this.ai = this.aiById.get(this.archers[1]?.id) || null;
    }

    this.M.Events.on(this.engine, 'collisionStart', (evt) => this._handleCollisions(evt));
  }

  _pickOpenPerch(isBoss = false, bossKey = '') {
    if (isBoss && bossKey === 'sniper' && this.rightPerches[0]) {
      return this.rightPerches[0];
    }
    const usedSlots = new Set();
    for (const a of this.archers) {
      if (a.id !== 0 && !a.removed && a.perchSlot >= 0) {
        usedSlots.add(a.perchSlot);
      }
    }
    for (const p of this.rightPerches) {
      if (isBoss && p.slot === 0 && !usedSlots.has(0)) return p;
      if (!isBoss && this.activeBossSpec?.bossKey === 'sniper' && p.slot === 0) continue;
      if (!usedSlots.has(p.slot)) return p;
    }
    return this.rightPerches[0] || { slot: 0, x: this.arena.spawns[1].x, y: this.arena.spawns[1].y };
  }

  _spawnNextSoloEnemy() {
    if (this.enemyQueue.length === 0) return null;
    const spec = this.enemyQueue.shift();
    const id = this.nextArcherId++;
    const perch = this._pickOpenPerch(Boolean(spec.isBoss), spec.bossKey || '');
    const s = spec.scale || 1.0;
    const spawnY = perch.y - (s - 1) * 86;

    const massMult = spec.isBoss ? (spec.massMult || 2.6) : 1.0;
    const densityMult = spec.isBoss ? massMult / Math.max(1, s * s) : 1.0;

    const enemy = this._createArcher(id, perch.x, spawnY, -1, {
      scale: s,
      densityMult,
      isBoss: Boolean(spec.isBoss),
      bossKey: spec.bossKey || '',
      bossSpec: spec.isBoss ? spec : null,
      stats: {
        maxHp: spec.maxHp,
        maxStamina: spec.isBoss ? 140 : MAX_STAMINA,
        staminaRegenRate: spec.isBoss ? 14.5 : STAMINA_REGEN_RATE,
        pullRate: spec.pullRate || BASE_PULL_RATE,
        damageMult: spec.damageMult || 1.0,
      },
      startHp: spec.maxHp,
      helmet: spec.helmet || 0,
      equipment: spec.equipment || createEmptyEquip(),
      gold: 0,
      arrowType: spec.startArrow || 'default',
      perchSlot: perch.slot,
      arrowVisualScale: spec.arrowVisualScale || 1.0,
      aimErrorRad: spec.aimErrorRad ?? 0.22,
    });

    if (spec.isBoss && spec.bossKey === 'bulwark' && spec.shieldMaxHp > 0) {
      const shW = 14 * s;
      const shH = 66 * s;
      const shX = perch.x - 28 * s;
      const shY = spawnY - 4 * s;
      const shieldBody = this.M.Bodies.rectangle(shX, shY, shW, shH, {
        isStatic: false,
        collisionFilter: { group: enemy.group },
        density: 0.0004,
        friction: 0.5,
        frictionAir: 0.08,
        restitution: 0.05,
        label: `shield:${id}`,
      });
      this.M.Body.setInertia(shieldBody, Infinity);
      this.M.Composite.add(this.engine.world, shieldBody);
      enemy.shieldBody = shieldBody;
      enemy.shieldHp = spec.shieldMaxHp;
      enemy.shieldMaxHp = spec.shieldMaxHp;
      enemy.shieldW = shW;
      enemy.shieldH = shH;
      this.shieldByBodyId.set(shieldBody.id, enemy);
    }

    const inp = { crouch: false, aim: false, ang: Math.PI - 0.12, pwr: 0 };
    this.inputsById.set(id, inp);

    const reloadBase = spec.isBoss
      ? spec.reloadMin + Math.random() * Math.max(0.1, spec.reloadMax - spec.reloadMin)
      : Math.max(0.55, 0.95 - this.wave * 0.02) + Math.random() * 0.5;
    const aiState = {
      phase: 'think',
      timer: reloadBase * 0.65,
      aimAngle: Math.PI - 0.12,
      targetPower: 0.72,
      dodgeCd: 0,
      jumpDodgeCd: 0,
      crouchTimer: 0,
      homePlatform: this._findPlatformNear(perch.x, perch.y + 88),
      shotCount: 0,
      sniperLockTimer: 0,
      sniperLockStarted: false,
      sniperLockedAngle: Math.PI - 0.1,
      bombSummonTimer: spec.bombSummonInterval || 6.0,
      chargeGlow: 0,
    };
    this.aiById.set(id, aiState);

    this.archers.push(enemy);
    this.archerById.set(id, enemy);

    if (spec.isBoss) {
      this.events.push({
        e: 'boss_spawn',
        wave: this.wave,
        bossKey: spec.bossKey,
        name: spec.zhName,
        sub: spec.subtitle,
        accent: spec.accent,
        x: Math.round(perch.x),
        y: Math.round(spawnY),
      });
    }
    return enemy;
  }

  _pickAIArrow(isBoss = false, archer = null) {
    if (isBoss && archer?.bossKey) {
      const ai = this.aiById.get(archer.id);
      return pickBossArrow(archer.bossKey, ai ? ai.shotCount : 0);
    }
    return pickMinionArrow(this.wave);
  }

  _findPlatformNear(x, y) {
    let best = null;
    let bestScore = Infinity;
    const list = this.wavePlatforms || this.arena.platforms;
    for (const p of list) {
      if (p.isParapet) continue;
      const top = p.y - p.h * 0.5;
      const dx = Math.abs(x - p.x);
      const dy = Math.abs(y - top);
      const score = dx + dy * 1.5;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  _createArcher(id, x, y, facing, opts = {}) {
    const { Bodies, Constraint, Body, Composite } = this.M;
    const s = opts.scale || 1.0;
    const dm = opts.densityMult || 1.0;
    const isBoss = Boolean(opts.isBoss);
    const equipment = cloneEquip(opts.equipment);
    // Preserve above-cap Elite/Boss armor durability (cloneEquip clamps player gear to standard caps)
    if (opts.equipment?.chestplate && Number(opts.equipment.chestplateHp) > CHESTPLATE_MAX_DURABILITY) {
      equipment.chestplateHp = Math.round(opts.equipment.chestplateHp);
    }
    if (opts.equipment?.buckler && Number(opts.equipment.bucklerHp) > BUCKLER_MAX_DURABILITY) {
      equipment.bucklerHp = Math.round(opts.equipment.bucklerHp);
    }
    const helmet = opts.helmet !== undefined ? Math.max(0, Math.floor(opts.helmet)) : (equipment.helmet ? 1 : 0);
    equipment.helmet = helmet > 0;
    const group = Body.nextGroup(true);

    const baseOpts = (part, density = 0.0022) => ({
      collisionFilter: { group },
      density: density * dm,
      friction: 0.78,
      frictionAir: 0.018,
      restitution: 0.06,
      label: `archer:${id}:${part}`,
    });

    const head = Bodies.circle(x, y - 47 * s, 15.5 * s, baseOpts('head', 0.0018));
    const torso = Bodies.rectangle(x, y, 24 * s, 54 * s, {
      ...baseOpts('torso', 0.0032),
      chamfer: { radius: 10 * s },
    });
    const upperArmF = Bodies.rectangle(x + facing * 14 * s, y - 16 * s, 26 * s, 11 * s, {
      ...baseOpts('upperArmF', 0.001),
      chamfer: { radius: 5 * s },
    });
    const lowerArmF = Bodies.rectangle(x + facing * 34 * s, y - 16 * s, 26 * s, 10 * s, {
      ...baseOpts('lowerArmF', 0.0008),
      chamfer: { radius: 4.5 * s },
    });
    const upperArmB = Bodies.rectangle(x - facing * 12 * s, y - 16 * s, 24 * s, 11 * s, {
      ...baseOpts('upperArmB', 0.001),
      chamfer: { radius: 5 * s },
    });
    const lowerArmB = Bodies.rectangle(x - facing * 28 * s, y - 16 * s, 24 * s, 10 * s, {
      ...baseOpts('lowerArmB', 0.0008),
      chamfer: { radius: 4.5 * s },
    });
    const thighL = Bodies.rectangle(x - 8 * s, y + 40 * s, 13 * s, 35 * s, {
      ...baseOpts('thighL', 0.0018),
      chamfer: { radius: 6 * s },
    });
    const calfL = Bodies.rectangle(x - 10 * s, y + 70 * s, 11 * s, 33 * s, {
      ...baseOpts('calfL', 0.0016),
      friction: 0.95,
      frictionStatic: 2.5,
      chamfer: { radius: 5 * s },
    });
    const thighR = Bodies.rectangle(x + 8 * s, y + 40 * s, 13 * s, 35 * s, {
      ...baseOpts('thighR', 0.0018),
      chamfer: { radius: 6 * s },
    });
    const calfR = Bodies.rectangle(x + 10 * s, y + 70 * s, 11 * s, 33 * s, {
      ...baseOpts('calfR', 0.0016),
      friction: 0.95,
      frictionStatic: 2.5,
      chamfer: { radius: 5 * s },
    });

    const parts = {
      head,
      torso,
      upperArmF,
      lowerArmF,
      upperArmB,
      lowerArmB,
      thighL,
      calfL,
      thighR,
      calfR,
    };

    const pin = (bodyA, pointA, bodyB, pointB, stiffness = 0.82) =>
      Constraint.create({
        bodyA,
        pointA,
        bodyB,
        pointB,
        length: 0,
        stiffness,
        damping: 0.16,
      });

    const constraints = [
      pin(torso, { x: 0, y: -26 * s }, head, { x: 0, y: 14 * s }, 0.84),
      pin(torso, { x: facing * 6 * s, y: -16 * s }, upperArmF, { x: -facing * 10 * s, y: 0 }, 0.74),
      pin(upperArmF, { x: facing * 11 * s, y: 0 }, lowerArmF, { x: -facing * 11 * s, y: 0 }, 0.74),
      pin(torso, { x: -facing * 6 * s, y: -16 * s }, upperArmB, { x: facing * 10 * s, y: 0 }, 0.72),
      pin(upperArmB, { x: -facing * 10 * s, y: 0 }, lowerArmB, { x: facing * 10 * s, y: 0 }, 0.72),
      pin(torso, { x: -9 * s, y: 24 * s }, thighL, { x: 0, y: -14 * s }, 0.84),
      pin(thighL, { x: 0, y: 14 * s }, calfL, { x: 0, y: -14 * s }, 0.82),
      pin(torso, { x: 9 * s, y: 24 * s }, thighR, { x: 0, y: -14 * s }, 0.84),
      pin(thighR, { x: 0, y: 14 * s }, calfR, { x: 0, y: -14 * s }, 0.82),
    ];

    const bodyList = PART_NAMES.map((n) => parts[n]);
    const totalMass = bodyList.reduce((sum, b) => sum + b.mass, 0);
    for (const n of PART_NAMES) {
      this.partByBodyId.set(parts[n].id, { archerId: id, part: n });
    }
    Composite.add(this.engine.world, [...bodyList, ...constraints]);

    const stats = {
      maxHp: opts.stats?.maxHp ?? opts.maxHp ?? MAX_HP,
      maxStamina: opts.stats?.maxStamina ?? MAX_STAMINA,
      staminaRegenRate: opts.stats?.staminaRegenRate ?? STAMINA_REGEN_RATE,
      pullRate: opts.stats?.pullRate ?? BASE_PULL_RATE,
      damageMult: opts.stats?.damageMult ?? 1.0,
    };
    const startHp = clamp(
      opts.startHp !== undefined ? opts.startHp : stats.maxHp,
      1,
      stats.maxHp
    );

    return {
      id,
      group,
      facing,
      scale: s,
      isBoss,
      bossKey: opts.bossKey || '',
      bossSpec: opts.bossSpec || null,
      perchSlot: opts.perchSlot ?? -1,
      arrowVisualScale: opts.arrowVisualScale ?? 1.0,
      aimErrorRad: opts.aimErrorRad ?? 0.22,
      parts,
      bodyList,
      constraints,
      totalMass,
      stats,
      hp: startHp,
      maxHp: stats.maxHp,
      stamina: stats.maxStamina,
      maxStamina: stats.maxStamina,
      staminaRegenDelay: 0,
      exhaustedLock: 0,
      nockCooldown: 0,
      rapidStack: 0,
      sinceLastShot: 99,
      rapidDecayTimer: 0,
      lastVolleyId: 0,
      lastVolleyTime: -99,
      tremor: 0,
      helmet,
      equipment,
      chestplateHp: equipment.chestplate ? equipment.chestplateHp : 0,
      chestplateMaxHp: Math.max(CHESTPLATE_MAX_DURABILITY, equipment.chestplateHp || 0),
      bucklerHp: equipment.buckler ? equipment.bucklerHp : 0,
      shieldBody: null,
      shieldHp: 0,
      shieldMaxHp: 0,
      shieldW: 0,
      shieldH: 0,
      extraLives: Math.max(0, Math.floor(Number(opts.extraLives) || 0)),
      invulnTimer: 0,
      deathTimer: 0,
      fadeAlpha: 1,
      removed: false,
      gold: Math.max(0, Math.floor(Number(opts.gold) || 0)),
      hitKnockbackTimer: 0,
      alive: true,
      crouching: false,
      stunTimer: 0,
      interruptTimer: 0,
      jumpCd: 0,
      burnTimer: 0,
      poisonTimer: 0,
      poisonTick: 0,
      poisonOwnerId: -1,
      electroTimer: 0,
      electroTick: 0,
      arrowType: normalizeArrowId(opts.arrowType),
      aiming: false,
      aimAngle: facing === 1 ? 0.08 : Math.PI - 0.08,
      draw: 0,
      power: 0,
    };
  }

  setInput(pid, input = {}) {
    const a = this._getArcherById(pid);
    if (!a) return;
    if ((pid === 0 || pid === 1) && input.slot !== undefined && input.slot !== null && !(this.mode === 'solo' && pid === 1)) {
      const maxSlots = this.mode === 'solo' && pid === 0 && !this.randomModes[0] ? Math.max(1, this.unlockedSlots) : 6;
      const idx = ((Math.floor(Number(input.slot) || 0) % maxSlots) + maxSlots) % maxSlots;
      if (idx !== this.selectedSlots[pid] && !this.randomModes[pid]) {
        this.selectArrowSlot(pid, idx);
      }
    }
    const prev = this.inputsById.get(pid) || { crouch: false, aim: false, ang: a.aimAngle, pwr: 0 };
    const next = {
      crouch: Boolean(input.crouch),
      aim: Boolean(input.aim),
      ang: wrapAngle(Number.isFinite(input.ang) ? input.ang : prev.ang),
      pwr: clamp(Number(input.pwr) || 0, 0, 1),
    };
    this.inputsById.set(pid, next);
    if (pid === 0 || pid === 1) this.inputs[pid] = next;
  }

  jump(pid) {
    const a = this._getArcherById(pid);
    if (!a || !a.alive || this.winner !== -1) return false;
    if (a.jumpCd > 0 || a.stamina < JUMP_COST) return false;

    a.stamina = Math.max(0, a.stamina - JUMP_COST);
    a.staminaRegenDelay = STAMINA_REGEN_DELAY;
    a.jumpCd = 0.42;

    const { Body } = this.M;
    const { torso, head, thighL, thighR } = a.parts;
    const mScale = this.baseArcherMass > 0 ? a.totalMass / this.baseArcherMass : a.scale * a.scale;
    const jumpMult = a.equipment.boots ? 0.85 : 1;
    const torsoAng = wrapAngle(torso.angle);
    const knockedDown = Math.abs(torsoAng) > 0.85;
    // Gentle center-ward edge-rescue pull only when knocked near a stone platform edge.
    const plat = this._findPlatformNear(torso.position.x, torso.position.y + 84 * a.scale);
    const edgeRescueX =
      plat && Math.abs(torso.position.x - plat.x) > plat.w * 0.26
        ? Math.sign(plat.x - torso.position.x) * 0.016 * mScale
        : 0;

    if (knockedDown) {
      // Strong directional uprighting flip torque + upward pop to scramble back onto feet!
      const flipDir = -Math.sign(torsoAng || 1);
      Body.setAngularVelocity(torso, clamp(torso.angularVelocity + flipDir * 0.28, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL));
      Body.setAngularVelocity(head, clamp(head.angularVelocity + flipDir * 0.22, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL));
      Body.applyForce(torso, torso.position, {
        x: edgeRescueX,
        y: -0.21 * mScale * jumpMult,
      });
      Body.applyForce(head, head.position, { x: 0, y: -0.06 * mScale * jumpMult });
      Body.applyForce(thighL, thighL.position, { x: 0, y: -0.025 * mScale * jumpMult });
      Body.applyForce(thighR, thighR.position, { x: 0, y: -0.025 * mScale * jumpMult });
      a.stunTimer = Math.min(a.stunTimer, 0.08);
    } else {
      const grounded = this._isGrounded(a);
      const boost = (grounded ? -0.185 : -0.115) * mScale * jumpMult;
      Body.applyForce(torso, torso.position, { x: edgeRescueX, y: boost });
      Body.applyForce(head, head.position, { x: 0, y: boost * 0.28 });
      Body.applyForce(thighL, thighL.position, { x: 0, y: boost * 0.18 });
      Body.applyForce(thighR, thighR.position, { x: 0, y: boost * 0.18 });
    }

    this.events.push({
      e: 'jump',
      p: pid,
      x: Math.round(torso.position.x),
      y: Math.round(torso.position.y),
      getup: knockedDown,
    });
    return true;
  }

  shoot(pid, angle, forceWeak = false) {
    const a = this._getArcherById(pid);
    if (!a || !a.alive || this.winner !== -1) return false;
    if (!forceWeak && (a.exhaustedLock > 0 || a.nockCooldown > 0 || a.interruptTimer > 0)) return false;

    const isBabyP1 = this._isBabyP1(a);
    const minDraw = isBabyP1 ? BABY_MIN_DRAW : MIN_DRAW;
    const actualDraw = clamp(a.draw, 0, 1);

    // Layer 3: Below minimum draw threshold -> cancel release (no shot, small anti-spam cost).
    if (!forceWeak && actualDraw < minDraw) {
      a.aiming = false;
      a.draw = 0;
      a.power = 0;
      const curInp = this.inputsById.get(pid);
      if (curInp) curInp.aim = false;
      a.stamina = Math.max(0, a.stamina - CANCEL_STAMINA_COST * (isBabyP1 ? BABY_COST_MULT : 1));
      a.staminaRegenDelay = STAMINA_REGEN_DELAY;
      this.events.push({
        e: 'draw_cancel',
        p: pid,
        x: Math.round(a.parts.torso.position.x),
        y: Math.round(a.parts.torso.position.y),
      });
      return false;
    }

    const arrowType = normalizeArrowId(a.arrowType);
    const arrowDef = getArrowDef(arrowType);
    const nextRapidStack = isBabyP1
      ? 0
      : a.sinceLastShot < RAPID_WINDOW
        ? Math.min(RAPID_MAX_STACK, a.rapidStack + 1)
        : a.rapidStack;
    const bracerCostMult = a.equipment.bracers ? 0.85 : 1;
    const finalShotCost =
      (arrowDef.shotCost ?? 5.5) *
      (1 + 0.35 * Math.min(RAPID_MAX_STACK, nextRapidStack)) *
      bracerCostMult *
      (isBabyP1 ? BABY_COST_MULT : 1);

    let isWeak = Boolean(forceWeak);
    if (!isWeak && a.stamina < finalShotCost * 0.35) {
      isWeak = true;
      a.exhaustedLock = 0.45;
    }

    a.stamina = isWeak ? 0 : Math.max(0, a.stamina - finalShotCost);
    a.staminaRegenDelay = STAMINA_REGEN_DELAY;
    a.nockCooldown = isBabyP1 ? BABY_NOCK_COOLDOWN : NOCK_COOLDOWN;
    a.rapidStack = nextRapidStack;
    a.sinceLastShot = 0;
    a.rapidDecayTimer = 0;

    const ang = wrapAngle(Number.isFinite(angle) ? angle : a.aimAngle);
    const speedMultBoss = a.bossKey === 'sniper' ? 1.32 : 1.0;
    const speed =
      arrowSpeedFromPower(actualDraw, arrowType, isWeak) *
      (!isWeak && a.equipment.longbow ? 1.08 : 1) *
      (arrowType === 'siege_bolt' || arrowType === 'cracker' ? (arrowDef.speedMult || 1) : 1) *
      speedMultBoss;

    a.facing = Math.cos(ang) >= 0 ? 1 : -1;
    a.aimAngle = ang;
    a.aiming = false;
    a.draw = 0;
    a.power = 0;
    const curInp = this.inputsById.get(pid);
    if (curInp) curInp.aim = false;

    const shoulder = this._shoulderPos(a);
    const muzzleDist = (a.bossKey === 'siege' ? 48 : 36) * a.scale;
    const originX = shoulder.x + Math.cos(ang) * muzzleDist;
    const originY = shoulder.y + Math.sin(ang) * muzzleDist;
    const arrowVScale = a.arrowVisualScale || 1.0;

    if (arrowType === 'shot') {
      const volleyId = this.nextVolleyId++;
      for (const off of SHOT_OFFSETS) {
        const isMain = off === 0;
        const sMult = isMain ? 1.0 : 0.97 + Math.random() * 0.05;
        this._spawnArrow(a, originX, originY, ang + off, speed * sMult, arrowType, isWeak, {
          draw: actualDraw,
          baseDamage: isMain ? (arrowDef.mainDamage ?? 12) : (arrowDef.subDamage ?? 6),
          kbMult: isMain ? 0.55 : 0.30,
          visualScale: (isMain ? 1.0 : 0.78) * arrowVScale,
          volleyId,
        });
      }
    } else {
      this._spawnArrow(a, originX, originY, ang, speed, arrowType, isWeak, {
        draw: actualDraw,
        baseDamage: arrowDef.baseDamage,
        kbMult: arrowType === 'siege_bolt' ? 2.15 : null,
        visualScale: arrowVScale,
        volleyId: 0,
      });
    }

    // Punchy lean-back rotational kick with minimal translational recoil so feet never slide off platforms.
    const weight = arrowDef.weight || 1;
    const mScale = this.baseArcherMass > 0 ? a.totalMass / this.baseArcherMass : a.scale * a.scale;
    const bossRecoilDamp = a.isBoss ? 0.35 : 1.0;
    const recoilMag = 0.0025 * weight * (isWeak ? 0.35 : 0.45 + 0.7 * actualDraw) * mScale * bossRecoilDamp;
    this.M.Body.applyForce(a.parts.torso, a.parts.torso.position, {
      x: -Math.cos(ang) * recoilMag,
      y: -Math.sin(ang) * recoilMag,
    });
    this.M.Body.applyForce(a.parts.lowerArmF, a.parts.lowerArmF.position, {
      x: -Math.cos(ang) * recoilMag * 0.45,
      y: -Math.sin(ang) * recoilMag * 0.45,
    });
    const dir = Math.cos(ang) >= 0 ? 1 : -1;
    const kickBase = (isWeak ? 0.3 : 0.45 + 0.7 * actualDraw) * clamp(weight, 0.7, 2.0) * bossRecoilDamp;
    this.M.Body.setAngularVelocity(
      a.parts.torso,
      clamp(a.parts.torso.angularVelocity - dir * 0.095 * kickBase, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL)
    );
    this.M.Body.setAngularVelocity(
      a.parts.upperArmF,
      clamp(a.parts.upperArmF.angularVelocity - dir * 0.16 * kickBase, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL)
    );
    this.M.Body.setAngularVelocity(
      a.parts.lowerArmF,
      clamp(a.parts.lowerArmF.angularVelocity - dir * 0.22 * kickBase, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL)
    );

    if (isWeak) {
      this.events.push({
        e: 'weak_shoot',
        p: pid,
        kind: arrowType,
        x: Math.round(originX),
        y: Math.round(originY),
      });
    } else {
      this.events.push({
        e: 'shoot',
        p: pid,
        kind: arrowType,
        x: Math.round(originX),
        y: Math.round(originY),
        ang: r2(ang),
      });
    }

    // Rotate arrow in random blind-box mode (or AI next pick in Solo)
    if (this.mode === 'solo' && pid !== 0) {
      const ai = this.aiById.get(pid);
      if (ai) ai.shotCount += 1;
      a.arrowType = !a.isBoss && a.stamina < 45 ? 'default' : this._pickAIArrow(a.isBoss, a);
    } else if (this.randomModes[pid]) {
      a.arrowType = randomArrowId(false);
    }
    return true;
  }

  _shoulderPos(a) {
    const off = 14 * a.scale;
    return {
      x: a.parts.torso.position.x + Math.sin(a.parts.torso.angle) * off,
      y: a.parts.torso.position.y - Math.cos(a.parts.torso.angle) * off,
    };
  }

  _bowSegment(a) {
    const bowAng = a.aiming ? a.aimAngle : a.facing === 1 ? 0.12 : Math.PI - 0.12;
    const [hx, hy] = bodyToWorldOffset(a.parts.lowerArmF, a.facing * 12 * a.scale, 0);
    const cx = hx + Math.cos(bowAng) * 6 * a.scale;
    const cy = hy + Math.sin(bowAng) * 6 * a.scale;
    const halfLen = (a.equipment.longbow ? 24 * 1.35 : 24) * a.scale;
    const px = -Math.sin(bowAng) * halfLen;
    const py = Math.cos(bowAng) * halfLen;
    return {
      x1: cx - px,
      y1: cy - py,
      x2: cx + px,
      y2: cy + py,
      cx,
      cy,
      nx: Math.cos(bowAng),
      ny: Math.sin(bowAng),
    };
  }

  _bucklerSegment(a) {
    if (!a.equipment?.buckler || a.bucklerHp <= 0) return null;
    const f = a.facing || 1;
    const s = a.scale;
    const torso = a.parts.torso;
    const ang = a.aiming ? a.aimAngle : f === 1 ? 0.15 : Math.PI - 0.15;
    const cx = torso.position.x + f * 18 * s;
    const cy = torso.position.y - 10 * s;
    const half = 17 * s;
    const dx = Math.sin(ang) * half * 0.25;
    const dy = half;
    return {
      x1: cx - dx,
      y1: cy - dy,
      x2: cx + dx,
      y2: cy + dy,
      cx,
      cy,
      nx: f,
      ny: -0.15,
    };
  }

  _shieldSegment(a) {
    if (!a.shieldBody || a.shieldHp <= 0) return null;
    const b = a.shieldBody;
    const hh = (a.shieldH || 66 * a.scale) * 0.5;
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    return {
      x1: b.position.x + sin * hh,
      y1: b.position.y - cos * hh,
      x2: b.position.x - sin * hh,
      y2: b.position.y + cos * hh,
      cx: b.position.x,
      cy: b.position.y,
      nx: a.facing || -1,
      ny: 0,
      halfW: (a.shieldW || 14 * a.scale) * 0.5,
    };
  }

  _spawnArrow(owner, x, y, angle, speed, type, weak = false, meta = {}) {
    const arrowDef = getArrowDef(type);
    const visualScale = meta.visualScale ?? 1;
    const density = 0.0013 * clamp(arrowDef.weight || 1, 0.65, 2.0);
    const w = type === 'mace' ? 36 : type === 'axe' ? 40 : type === 'siege_bolt' ? 52 : type === 'shot' ? Math.round(32 * visualScale) : 48;
    const h = type === 'mace' ? 12 : type === 'axe' ? 10 : type === 'siege_bolt' ? 9 : 5;
    const body = this.M.Bodies.rectangle(x, y, w, h, {
      collisionFilter: { group: owner.group },
      density,
      friction: 0.45,
      frictionAir: ARROW_AIR_FRICTION,
      restitution: type === 'mace' ? 0.45 : 0.03,
      label: `arrow:${this.nextArrowId}`,
    });
    this.M.Body.setAngle(body, angle);
    this.M.Body.setVelocity(body, {
      x: Math.cos(angle) * speed,
      y: Math.sin(angle) * speed,
    });
    const arrow = {
      id: this.nextArrowId++,
      ownerId: owner.id,
      ownerIsBoss: Boolean(owner.isBoss),
      type,
      weak,
      draw: clamp(meta.draw ?? 0, 0, 1),
      baseDamage: meta.baseDamage ?? arrowDef.baseDamage,
      ownerDamageMult: owner.stats.damageMult,
      headshotMult: owner.equipment?.visor ? 2.85 : 2.5,
      kbMult: meta.kbMult ?? null,
      visualScale,
      volleyId: meta.volleyId ?? 0,
      body,
      prevX: x,
      prevY: y,
      life: 0,
      spin: angle,
      deflected: false,
      deflectCooldown: 0,
      hitCooldown: 0,
      bounces: 0,
      laserCooldown: 0,
      magnetPulseCd: 0,
      removed: false,
    };
    this.flyingArrows.push(arrow);
    this.arrowByBodyId.set(body.id, arrow);
    this.M.Composite.add(this.engine.world, body);
  }

  _isGrounded(a) {
    const footY = Math.max(a.parts.calfL.position.y, a.parts.calfR.position.y) + 18 * a.scale;
    const fx = (a.parts.calfL.position.x + a.parts.calfR.position.x) * 0.5;
    const list = this.wavePlatforms || this.arena.platforms;
    for (const p of list) {
      if (p.kind === 'wall' || p.isParapet) continue;
      const top = p.y - p.h * 0.5;
      if (fx >= p.x - p.w * 0.5 - 24 * a.scale && fx <= p.x + p.w * 0.5 + 24 * a.scale) {
        if (footY >= top - 18 * a.scale && footY <= top + 46 * a.scale) return true;
      }
    }
    return false;
  }

  _groundYBelow(x, y, scale = 1) {
    let best = Infinity;
    const list = this.wavePlatforms || this.arena.platforms;
    for (const p of list) {
      if (p.kind === 'wall' || p.isParapet) continue;
      const top = p.y - p.h * 0.5;
      if (top >= y - 12 * scale && x >= p.x - p.w * 0.5 - 14 * scale && x <= p.x + p.w * 0.5 + 14 * scale) {
        if (top < best) best = top;
      }
    }
    return best;
  }

  _getStandingPlatform(a) {
    const footY = Math.max(a.parts.calfL.position.y, a.parts.calfR.position.y) + 18 * a.scale;
    const fx = (a.parts.calfL.position.x + a.parts.calfR.position.x) * 0.5;
    const list = this.wavePlatforms || this.arena.platforms;
    for (const p of list) {
      if (p.kind === 'wall' || p.isParapet) continue;
      const top = p.y - p.h * 0.5;
      if (fx >= p.x - p.w * 0.5 - 6 * a.scale && fx <= p.x + p.w * 0.5 + 6 * a.scale) {
        if (footY >= top - 10 * a.scale && footY <= top + 30 * a.scale) return p;
      }
    }
    return null;
  }

  _updateArcherState(a, inp, dt) {
    const { Body } = this.M;
    a.jumpCd = Math.max(0, a.jumpCd - dt);
    a.stunTimer = Math.max(0, a.stunTimer - dt);
    a.interruptTimer = Math.max(0, a.interruptTimer - dt);
    a.burnTimer = Math.max(0, a.burnTimer - dt);
    a.exhaustedLock = Math.max(0, a.exhaustedLock - dt);
    a.nockCooldown = Math.max(0, a.nockCooldown - dt);
    a.staminaRegenDelay = Math.max(0, a.staminaRegenDelay - dt);
    a.hitKnockbackTimer = Math.max(0, a.hitKnockbackTimer - dt);
    a.invulnTimer = Math.max(0, (a.invulnTimer || 0) - dt);
    a.sinceLastShot += dt;

    if (a.rapidStack > 0) {
      a.rapidDecayTimer += dt;
      while (a.rapidDecayTimer >= RAPID_WINDOW && a.rapidStack > 0) {
        a.rapidDecayTimer -= RAPID_WINDOW;
        a.rapidStack -= 1;
      }
      if (a.rapidStack === 0) a.rapidDecayTimer = 0;
    }

    if (!a.alive) {
      a.aiming = false;
      a.crouching = false;
      a.draw = 0;
      a.power = 0;
      a.nockCooldown = 0;
      a.rapidStack = 0;
      a.tremor = 0;
      a.interruptTimer = 0;
      return;
    }

    // Keep Boss #2's independent Tower Shield rigidly positioned in front of its torso
    if (a.shieldBody && a.shieldHp > 0) {
      const f = a.facing || -1;
      const sx = a.parts.torso.position.x + f * 26 * a.scale;
      const sy = a.parts.torso.position.y - 4 * a.scale;
      Body.setPosition(a.shieldBody, { x: sx, y: sy });
      Body.setVelocity(a.shieldBody, { x: 0, y: 0 });
      Body.setAngle(a.shieldBody, clamp(wrapAngle(a.parts.torso.angle) * 0.25, -0.25, 0.25));
      Body.setAngularVelocity(a.shieldBody, 0);
    }

    a.crouching = this.winner === -1 && Boolean(inp.crouch) && Math.abs(wrapAngle(a.parts.torso.angle)) <= 0.85;

    // Layer 1 & 2: Time-gated draw progress + gentle hold drain.
    const wantsAim = this.winner === -1 && inp.aim && a.exhaustedLock <= 0 && a.nockCooldown <= 0 && a.interruptTimer <= 0;
    if (wantsAim) {
      const targetDraw = clamp(inp.pwr, 0, 1);
      a.aiming = true;
      a.draw = Math.min(targetDraw, a.draw + a.stats.pullRate * dt);
      a.power = a.draw;
      a.facing = Math.cos(inp.ang) >= 0 ? 1 : -1;

      const arrowDef = getArrowDef(a.arrowType);
      const bracerMult = a.equipment.bracers ? 0.85 : 1;
      const babyCostMult = this._isBabyP1(a) ? BABY_COST_MULT : 1;
      const holdDrain = (3.5 + 11.5 * Math.pow(a.draw, 1.5)) * (arrowDef.holdMult ?? 1) * bracerMult * babyCostMult;
      a.stamina = Math.max(0, a.stamina - holdDrain * dt);
      a.staminaRegenDelay = STAMINA_REGEN_DELAY;

      if (a.stamina < 22) {
        a.tremor = clamp((22 - a.stamina) / 22, 0, 1);
        const jitter =
          (Math.sin(this.time * 43 + a.id * 7.1) * 0.55 +
            Math.sin(this.time * 71 + a.id * 3.3) * 0.45) *
          0.14 *
          a.tremor;
        a.aimAngle = inp.ang + jitter;
      } else {
        a.tremor = 0;
        a.aimAngle = inp.ang;
      }

      // Forced weak release when stamina hits 0.
      if (a.stamina <= 0) {
        a.stamina = 0;
        a.exhaustedLock = 0.45;
        a.tremor = 1;
        inp.aim = false;
        this.shoot(a.id, a.aimAngle, true);
      }
    } else {
      a.aiming = false;
      a.draw = 0;
      a.power = 0;
      a.tremor = a.stamina < 22 ? clamp((22 - a.stamina) / 22, 0, 1) : 0;
      if (a.staminaRegenDelay <= 0) {
        const bracerRegenMult = a.equipment.bracers ? 1.25 : 1;
        a.stamina = Math.min(a.stats.maxStamina, a.stamina + a.stats.staminaRegenRate * bracerRegenMult * dt);
      }
    }

    // Poison DoT (reduced -40% by Blast Cloak)
    if (this.winner === -1 && a.poisonTimer > 0) {
      a.poisonTimer = Math.max(0, a.poisonTimer - dt);
      a.poisonTick += dt;
      if (a.poisonTick >= POISON_TICK_INTERVAL) {
        a.poisonTick -= POISON_TICK_INTERVAL;
        const px = a.parts.torso.position.x;
        const py = a.parts.torso.position.y - 20 * a.scale;
        const babyDmgMult = this.mode === 'solo' && this.soloPreset === 'baby' && a.id === 0 && a.poisonOwnerId !== 0 ? BABY_ENEMY_DMG_MULT : 1;
        const pDmg = Math.round(POISON_TICK_DMG * (a.equipment?.cloak ? 0.6 : 1) * babyDmgMult * 10) / 10;
        this.events.push({
          e: 'poison',
          p: a.id,
          dmg: pDmg,
          x: Math.round(px),
          y: Math.round(py),
        });
        this._applyDamage(a, pDmg, px, py, 'poison', { suppressHitEvent: true });
        if (!a.alive) return;
      }
    }

    // Electro spasms: violent random limb torque for 1.5s
    if (this.winner === -1 && a.electroTimer > 0) {
      a.electroTimer = Math.max(0, a.electroTimer - dt);
      a.electroTick += dt;
      const mScale = this.baseArcherMass > 0 ? a.totalMass / this.baseArcherMass : a.scale * a.scale;
      for (const b of a.bodyList) {
        const spasm = (Math.random() - 0.5) * 0.34;
        Body.setAngularVelocity(b, clamp(b.angularVelocity + spasm, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL));
      }
      Body.applyForce(a.parts.torso, a.parts.torso.position, {
        x: (Math.random() - 0.5) * 0.014 * mScale,
        y: (Math.random() - 0.5) * 0.008 * mScale,
      });
      if (a.electroTick >= 0.28) {
        a.electroTick -= 0.28;
        this.events.push({
          e: 'electro',
          p: a.id,
          x: Math.round(a.parts.torso.position.x),
          y: Math.round(a.parts.torso.position.y),
        });
      }
    }

    this._stabilizeArcher(a, a.crouching);
  }

  _stabilizeArcher(a, crouch) {
    const { Body } = this.M;
    const s = a.scale;
    const {
      torso,
      head,
      thighL,
      thighR,
      calfL,
      calfR,
      upperArmF,
      lowerArmF,
      upperArmB,
      lowerArmB,
    } = a.parts;

    const gY = this._groundYBelow(torso.position.x, torso.position.y, s);
    const heightAbove = gY - torso.position.y;
    const knockedDown = Math.abs(wrapAngle(torso.angle)) > 0.85;
    const electroWeak = a.electroTimer > 0 ? 0.35 : 1;
    const supportFactor = (a.stunTimer > 0 ? 0.22 : knockedDown ? 0.32 : 1) * electroWeak;
    const activeCrouch = Boolean(crouch) && !knockedDown && heightAbove < 105 * s;

    const gUnit = GRAVITY_Y * GRAVITY_SCALE;
    const totalWeight = a.totalMass * gUnit;
    const mScale = this.baseArcherMass > 0 ? a.totalMass / this.baseArcherMass : s * s;

    // Calibrated zero-hover anti-collapse buoyancy; lowers cleanly when crouching.
    const targetH = (activeCrouch ? 52 : 84) * s;
    if (heightAbove < 96 * s && heightAbove > 16 * s) {
      const err = targetH - heightAbove;
      const lift =
        clamp(
          totalWeight * (activeCrouch ? 0.36 : 0.5) + err * 0.00095 * (mScale / Math.max(0.5, s)) - torso.velocity.y * 0.0022 * (mScale / Math.max(0.5, s)),
          0,
          totalWeight * 2.35
        ) * supportFactor;
      Body.applyForce(torso, torso.position, { x: 0, y: -lift });
      Body.applyForce(head, head.position, {
        x: 0,
        y: activeCrouch ? head.mass * gUnit * 0.25 : -head.mass * gUnit * 0.78 * supportFactor,
      });
    }

    const alignAngle = (body, target, kp, kd) => {
      const diff = wrapAngle(target - body.angle);
      const next = body.angularVelocity + (diff * kp - body.angularVelocity * kd);
      Body.setAngularVelocity(body, clamp(next, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL));
    };

    const sway = activeCrouch ? 0 : Math.sin(this.time * 2.4 + a.id * 2.1) * 0.032;
    alignAngle(torso, activeCrouch ? a.facing * 0.2 : sway, 0.09 * supportFactor, 0.26);
    alignAngle(head, activeCrouch ? a.facing * 0.1 : sway * 0.5, 0.065 * supportFactor, 0.24);

    // Pure vertical stance/crouch angles (no horizontal walk forces or stride).
    if (activeCrouch) {
      alignAngle(thighL, 0.64, 0.085 * supportFactor, 0.24);
      alignAngle(calfL, -0.48, 0.075 * supportFactor, 0.24);
      alignAngle(thighR, -0.64, 0.085 * supportFactor, 0.24);
      alignAngle(calfR, 0.48, 0.075 * supportFactor, 0.24);
    } else {
      // Positive thighL (+0.16) leans left leg outward left; negative thighR (-0.16) leans right leg outward right.
      alignAngle(thighL, 0.16, 0.068 * supportFactor, 0.22);
      alignAngle(thighR, -0.16, 0.068 * supportFactor, 0.22);
      alignAngle(calfL, -0.04, 0.055 * supportFactor, 0.24);
      alignAngle(calfR, 0.04, 0.055 * supportFactor, 0.24);
    }

    // Front bow arm aims smoothly; rear arm hangs relaxed downward when idle (never T-pose).
    const restAngle = a.facing === 1 ? 0.12 : Math.PI - 0.12;
    const armTarget = a.aiming ? a.aimAngle : restAngle;
    const armVec = a.facing === 1 ? armTarget : wrapAngle(armTarget - Math.PI);
    alignAngle(upperArmF, armVec, 0.16 * electroWeak, 0.3);
    alignAngle(lowerArmF, armVec, 0.16 * electroWeak, 0.3);

    const rearUpperTarget = a.aiming ? armVec : a.facing === 1 ? -1.15 : 1.15;
    const rearLowerTarget = a.aiming ? armVec * 0.22 : a.facing === 1 ? -0.45 : 0.45;
    alignAngle(upperArmB, rearUpperTarget, 0.1 * electroWeak, 0.32);
    alignAngle(lowerArmB, rearLowerTarget, 0.1 * electroWeak, 0.32);

    // Gentle standing soft-anchor keeps un-hit grounded archers centered on their stone slab.
    const standPlat = this._getStandingPlatform(a);
    const hasBalloon = this.balloons.some((bl) => bl.archerId === a.id);
    if (
      standPlat &&
      !knockedDown &&
      !hasBalloon &&
      a.hitKnockbackTimer <= 0 &&
      a.electroTimer <= 0 &&
      a.stunTimer <= 0
    ) {
      const dx = standPlat.x - torso.position.x;
      const safeBand = Math.max(16, standPlat.w * 0.12);
      const restore =
        Math.abs(dx) > safeBand
          ? clamp((dx - Math.sign(dx) * safeBand) * 0.00018 * mScale, -0.0055 * mScale, 0.0055 * mScale)
          : clamp(dx * 0.00004 * mScale, -0.0012 * mScale, 0.0012 * mScale);
      const dampX = clamp(-torso.velocity.x * 0.0042 * mScale, -0.008 * mScale, 0.008 * mScale);
      Body.applyForce(torso, torso.position, { x: restore + dampX, y: 0 });
    }
  }

  _markArrowDeflected(arrow, deflectCooldown = 0.25, hitCooldown = 0) {
    arrow.deflected = true;
    arrow.deflectCooldown = Math.max(arrow.deflectCooldown || 0, deflectCooldown);
    if (hitCooldown > 0) {
      arrow.hitCooldown = Math.max(arrow.hitCooldown || 0, hitCooldown);
    }
    if (arrow.body?.collisionFilter) {
      arrow.body.collisionFilter.group = 0;
    }
  }

  _mitigateBuckler(target, dmg, hitX, hitY, isArmorBreaker = false) {
    if (this.winner !== -1) return { blocked: false, broken: false };
    if (!target?.equipment?.buckler || target.bucklerHp <= 0) return { blocked: false, broken: false };
    const loss = isArmorBreaker ? target.bucklerHp : Math.max(10, Math.round(dmg * 0.65));
    target.bucklerHp = Math.max(0, Math.round((target.bucklerHp - loss) * 10) / 10);
    if (target.bucklerHp <= 0) {
      target.equipment.buckler = false;
      target.bucklerHp = 0;
      this.events.push({
        e: 'armor_break',
        p: target.id,
        item: 'buckler',
        x: Math.round(hitX),
        y: Math.round(hitY),
      });
      return { blocked: !isArmorBreaker, broken: true };
    }
    this.events.push({
      e: 'shield_block',
      p: target.id,
      item: 'buckler',
      x: Math.round(hitX),
      y: Math.round(hitY),
    });
    return { blocked: true, broken: false };
  }

  _removeBossShield(boss) {
    if (!boss) return;
    const shieldBody = boss.shieldBody;
    if (shieldBody) {
      this.shieldByBodyId.delete(shieldBody.id);
      this.M.Composite.remove(this.engine.world, shieldBody);
      boss.shieldBody = null;
    }
    boss.shieldHp = 0;
    this.stuckArrows = this.stuckArrows.filter(
      (s) => !(shieldBody && s.targetBody === shieldBody) && !(s.targetPart === 'tower_shield' && s.targetArcherId === boss.id)
    );
  }

  _damageBossShield(boss, dmg, hitX, hitY) {
    if (this.winner !== -1) return false;
    if (!boss || !boss.shieldBody || boss.shieldHp <= 0) return false;
    const loss = Math.max(0, Number(dmg) || 0);
    boss.shieldHp = Math.max(0, Math.round((boss.shieldHp - loss) * 10) / 10);
    if (boss.shieldHp <= 0) {
      this._removeBossShield(boss);
      boss.stunTimer = Math.max(boss.stunTimer, 1.2);
      boss.interruptTimer = Math.max(boss.interruptTimer, 1.2);
      boss.aiming = false;
      boss.draw = 0;
      boss.power = 0;
      this.events.push({
        e: 'armor_break',
        p: boss.id,
        item: 'tower_shield',
        x: Math.round(hitX),
        y: Math.round(hitY),
      });
      return true;
    }
    this.events.push({
      e: 'shield_block',
      p: boss.id,
      item: 'tower_shield',
      x: Math.round(hitX),
      y: Math.round(hitY),
    });
    return false;
  }

  _triggerRevive(target) {
    if (!target || target.id !== 0 || this.mode !== 'solo' || (target.extraLives || 0) <= 0) return false;
    const { Body } = this.M;
    target.extraLives -= 1;
    this.playerExtraLives = target.extraLives;

    const spawn = this.arena.spawns[0];
    const tx = target.parts.torso.position.x;
    const ty = target.parts.torso.position.y;
    const dx = spawn.x - tx;
    const dy = spawn.y - ty;
    for (const b of target.bodyList) {
      Body.setPosition(b, { x: b.position.x + dx, y: b.position.y + dy });
      Body.setVelocity(b, { x: 0, y: 0 });
      Body.setAngularVelocity(b, 0);
      Body.setAngle(b, 0);
    }

    target.hp = Math.round(target.stats.maxHp * 0.60);
    target.stamina = target.stats.maxStamina;
    target.exhaustedLock = 0;
    target.stunTimer = 0;
    target.interruptTimer = 0;
    target.poisonTimer = 0;
    target.electroTimer = 0;
    target.burnTimer = 0;
    target.invulnTimer = 1.5;
    target.alive = true;
    target.aiming = false;
    target.draw = 0;
    target.power = 0;
    this.soloCarryHp = target.hp;

    // Remove stuck arrows & balloons attached to P1
    this.stuckArrows = this.stuckArrows.filter((s) => s.targetArcherId !== 0);
    this.balloons = this.balloons.filter((bl) => bl.archerId !== 0);

    // Clear nearby incoming arrows with a protective shockwave
    for (const arrow of this.flyingArrows) {
      if (arrow.removed || arrow.ownerId === 0) continue;
      const adx = arrow.body.position.x - spawn.x;
      const ady = arrow.body.position.y - spawn.y;
      const d = Math.hypot(adx, ady);
      if (d < 260 && d > 1) {
        Body.setVelocity(arrow.body, {
          x: (adx / d) * 16,
          y: (ady / d) * 10 - 5,
        });
        this._markArrowDeflected(arrow, 0.5);
      }
    }

    this.events.push({
      e: 'player_revive',
      p: 0,
      lives: target.extraLives,
      hp: Math.round(target.hp),
      x: Math.round(spawn.x),
      y: Math.round(spawn.y),
    });
    return true;
  }

  _mitigateChestplate(target, dmg, hitX, hitY, isArmorBreaker = false) {
    if (this.winner !== -1) return dmg;
    if (!target?.equipment?.chestplate || target.chestplateHp <= 0) return dmg;
    const absorbed = dmg * 0.4;
    const reduced = dmg - absorbed;
    const durLoss = isArmorBreaker ? Math.max(CHESTPLATE_MAX_DURABILITY * 0.5, absorbed) : absorbed;
    target.chestplateHp = Math.max(0, Math.round((target.chestplateHp - durLoss) * 10) / 10);
    if (target.chestplateHp <= 0) {
      target.equipment.chestplate = false;
      target.chestplateHp = 0;
      this.events.push({
        e: 'armor_break',
        p: target.id,
        item: 'chestplate',
        x: Math.round(hitX),
        y: Math.round(hitY),
      });
    } else {
      this.events.push({
        e: 'armor_hit',
        p: target.id,
        item: 'chestplate',
        x: Math.round(hitX),
        y: Math.round(hitY),
      });
    }
    return reduced;
  }

  _interruptArcherDraw(target, duration = 0.45, reason = 'heavy') {
    if (!target || !target.alive) return false;
    // Baby mode player is completely immune to all draw interruptions.
    if (this._isBabyP1(target)) return false;

    const dur = target.isBoss ? duration * 0.45 : duration;
    const wasDrawing = Boolean(target.aiming || target.draw > 0.02);
    target.interruptTimer = Math.max(target.interruptTimer, dur);
    target.stunTimer = Math.max(target.stunTimer, dur);
    target.aiming = false;
    target.draw = 0;
    target.power = 0;

    const ai = this.aiById?.get(target.id);
    if (ai && (ai.phase === 'draw' || ai.phase === 'lock')) {
      ai.phase = 'think';
      ai.timer = Math.max(ai.timer || 0, 0.55);
      ai.sniperLockTimer = 0;
      ai.sniperLockStarted = false;
      ai.chargeGlow = 0;
    }

    if (wasDrawing) {
      this.events.push({
        e: 'draw_interrupt',
        p: target.id,
        reason,
        x: Math.round(target.parts.head.position.x),
        y: Math.round(target.parts.head.position.y - 20 * target.scale),
      });
    }
    return wasDrawing;
  }

  _winLabelFromReason(reason) {
    return reason === 'cliff'
      ? '坠入深渊'
      : reason === 'headshot'
        ? '爆头绝杀'
        : reason === 'explosion'
          ? '爆破终结'
          : reason === 'chainsaw'
            ? '电锯终结'
            : reason === 'laser'
              ? '激光切割'
              : '击倒获胜';
  }

  _resolveDeferredPvpOutcome(fallbackReason = '') {
    if (this.mode !== 'pvp' || this.winner !== -1) return;
    const p0Alive = Boolean(this.archers?.[0]?.alive);
    const p1Alive = Boolean(this.archers?.[1]?.alive);
    if (!p0Alive && !p1Alive) {
      const bothCliff = this._pvpDeathReasons[0] === 'cliff' && this._pvpDeathReasons[1] === 'cliff';
      this._finishRound(2, bothCliff || fallbackReason === 'cliff' ? '同归于尽 · 坠渊' : '同归于尽');
    } else if (!p0Alive) {
      this._finishRound(1, this._winLabelFromReason(this._pvpDeathReasons[0] || fallbackReason));
    } else if (!p1Alive) {
      this._finishRound(0, this._winLabelFromReason(this._pvpDeathReasons[1] || fallbackReason));
    }
  }

  _triggerDramaticSlowMo() {
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.05);
    this.slowMoTimer = Math.max(this.slowMoTimer, 0.45);
    this.slowMoFactor = 0.25;
  }

  _applyDamage(target, amount, x, y, reason, opts = {}) {
    if (!target || !target.alive) return 0;
    if (this.winner !== -1) return 0;
    if ((target.invulnTimer || 0) > 0 && reason !== 'cliff') return 0;
    const dmg = Math.max(0, Number(amount) || 0);
    const prevHp = target.hp;
    target.hp = Math.max(0, Math.round((target.hp - dmg) * 10) / 10);
    const dealt = prevHp - target.hp;

    if (!opts.suppressHitEvent) {
      if (reason === 'headshot') {
        this.events.push({
          e: 'headshot',
          p: target.id,
          dmg: Math.round(dmg),
          x: Math.round(x),
          y: Math.round(y),
          crit: true,
        });
      } else {
        this.events.push({
          e: 'hit',
          p: target.id,
          dmg: Math.round(dmg),
          x: Math.round(x),
          y: Math.round(y),
          kind: reason === 'explosion' ? 'blast' : reason || 'arrow',
          crit: false,
          ff: Boolean(opts.friendlyFire),
        });
      }
    }

    const killingBlow = target.hp <= 0;
    if (killingBlow && target.id === 0 && this.mode === 'solo' && (target.extraLives || 0) > 0) {
      this._triggerRevive(target);
      return dealt;
    }

    if ((reason === 'headshot' && !opts.helmetBlocked) || killingBlow) {
      if (reason !== 'cliff') {
        this._triggerDramaticSlowMo();
      }
    }

    if (killingBlow) {
      target.alive = false;
      target.hp = 0;
      target.poisonTimer = 0;
      target.electroTimer = 0;
      target.burnTimer = 0;
      target.aiming = false;
      target.power = 0;
      target.deathTimer = 0;
      if (target.shieldBody) {
        this._removeBossShield(target);
      }

      if (this.mode === 'solo' && target.id !== 0) {
        this.kills += 1;
        this.scores[0] = this.kills;
        const isBoss = Boolean(target.isBoss);
        if (isBoss) {
          this.bossesKilled += 1;
        }
        const baseBounty = isBoss ? getBossKillGold(this.wave) : getMinionKillGold(this.wave);
        const hsBonus = reason === 'headshot' ? HEADSHOT_BOUNTY : 0;
        const goldMult = this.soloPreset === 'baby' ? BABY_GOLD_MULT : 1;
        const baseGold = Math.round(baseBounty * goldMult);
        const hsGold = Math.round(hsBonus * goldMult);
        const totalBounty = baseGold + hsGold;
        this.waveGoldEarned += totalBounty;
        this.events.push({
          e: 'gold_gain',
          p: 0,
          amt: totalBounty,
          baseAmt: baseGold,
          hsAmt: hsGold,
          reason: isBoss ? 'boss_kill' : reason === 'headshot' ? 'headshot_kill' : 'kill',
          x: Math.round(x),
          y: Math.round(Math.min(y, WORLD_H - 70)),
        });

        // Clear enemy queue check: win wave only when all alive enemies are dead AND queue is empty
        const aliveEnemies = this.archers.filter((a) => a.id !== 0 && a.alive).length;
        if (aliveEnemies === 0 && this.enemyQueue.length === 0 && this.winner === -1) {
          const p0 = this._getArcherById(0);
          if (p0) {
            p0.poisonTimer = 0;
            p0.burnTimer = 0;
            p0.electroTimer = 0;
            if (this.soloPreset === 'baby') {
              p0.hp = p0.stats.maxHp;
              p0.stamina = p0.stats.maxStamina;
              this.soloCarryHp = p0.stats.maxHp;
            } else {
              this.soloCarryHp = clamp(p0.hp, 1, p0.stats.maxHp);
            }
          }
          const label = reason === 'headshot' ? '爆头绝杀' : isBoss ? '击破BOSS' : '波次清空';
          this._finishRound(0, label, { skipKillInc: true });
        }
        return dealt;
      }

      if (this.mode === 'pvp' && (target.id === 0 || target.id === 1) && !this._pvpDeathReasons[target.id]) {
        this._pvpDeathReasons[target.id] = reason || 'arrow';
      }

      if (this.winner === -1 && !((opts.deferWinCheck || this._inStep) && this.mode === 'pvp')) {
        const winId = target.id === 0 ? 1 : 0;
        this._finishRound(winId, this._winLabelFromReason(reason));
      }
    }
    return dealt;
  }

  _finishRound(winnerId, reason, opts = {}) {
    this.winner = winnerId;
    this.winReason = reason;

    if (this.mode === 'pvp') {
      const winnerSide = winnerId === 0 ? 'p1' : winnerId === 1 ? 'p2' : 'draw';
      this.winnerSide = winnerSide;
      if (winnerId === 0 || winnerId === 1) {
        this.scores[winnerId] += 1;
      }
      this.events.push({
        e: 'round_win',
        winner: winnerId,
        winnerSide,
        p1Score: this.scores[0],
        p2Score: this.scores[1],
        reason,
        round: this.round,
        scores: [this.scores[0], this.scores[1]],
      });
      if ((winnerId === 0 || winnerId === 1) && this.scores[winnerId] >= BO5_WINS) {
        this.matchWinner = winnerId;
        this.matchWinnerSide = winnerSide;
        this.events.push({
          e: 'match_win',
          winner: winnerId,
          winnerSide,
          p1Score: this.scores[0],
          p2Score: this.scores[1],
          reason,
          scores: [this.scores[0], this.scores[1]],
          round: this.round,
        });
      }
    } else {
      // Solo Endless mode
      if (winnerId === 0) {
        this.winnerSide = 'p1';
        if (!opts.skipKillInc) {
          this.kills += 1;
          this.scores[0] = this.kills;
        }
        const p0 = this._getArcherById(0);
        if (p0) {
          p0.poisonTimer = 0;
          p0.burnTimer = 0;
          p0.electroTimer = 0;
          if (this.soloPreset === 'baby') {
            p0.hp = p0.stats.maxHp;
            p0.stamina = p0.stats.maxStamina;
            this.soloCarryHp = p0.stats.maxHp;
          } else {
            this.soloCarryHp = clamp(p0.hp, 1, p0.stats.maxHp);
          }
        }
        this.events.push({
          e: 'round_win',
          winner: 0,
          winnerSide: 'p1',
          p1Score: this.scores[0],
          p2Score: this.scores[1],
          reason,
          wave: this.wave,
          kills: this.kills,
          scores: [this.scores[0], this.scores[1]],
        });
      } else {
        this.winnerSide = 'p2';
        this.matchWinner = 1;
        this.matchWinnerSide = 'p2';
        this.events.push({
          e: 'match_win',
          winner: 1,
          winnerSide: 'p2',
          p1Score: this.scores[0],
          p2Score: this.scores[1],
          reason,
          wave: this.wave,
          kills: this.kills,
          scores: [this.scores[0], this.scores[1]],
        });
      }
    }
  }

  _spawnDroppedHelmet(archer, hitVx, hitVy) {
    const { Bodies, Body, Composite } = this.M;
    const s = archer.scale;
    const head = archer.parts.head;
    const hx = head.position.x;
    const hy = head.position.y - 10 * s;

    const body = Bodies.circle(hx, hy, 14 * s, {
      density: 0.0018,
      restitution: 0.45,
      friction: 0.42,
      frictionAir: 0.012,
      collisionFilter: { group: archer.group },
      label: `helmet:${this.nextHelmetId}`,
    });
    Body.setVelocity(body, {
      x: clamp(hitVx * 0.35 + (Math.random() - 0.5) * 3.5, -14, 14),
      y: clamp(-5.8 - Math.random() * 2.5 + hitVy * 0.15, -12, -2),
    });
    Body.setAngularVelocity(body, (hitVx >= 0 ? 1 : -1) * (0.22 + Math.random() * 0.14));

    const helmet = {
      id: this.nextHelmetId++,
      ownerId: archer.id,
      scale: s,
      body,
    };
    this.droppedHelmets.push(helmet);
    Composite.add(this.engine.world, body);

    if (this.droppedHelmets.length > MAX_DROPPED_HELMETS) {
      const oldest = this.droppedHelmets.shift();
      Composite.remove(this.engine.world, oldest.body);
    }
  }

  _handleCollisions(evt) {
    for (const pair of evt.pairs) {
      const aArrow = this.arrowByBodyId.get(pair.bodyA.id);
      const bArrow = this.arrowByBodyId.get(pair.bodyB.id);
      if (aArrow && !aArrow.removed) {
        this._onArrowHit(aArrow, pair.bodyB);
      } else if (bArrow && !bArrow.removed) {
        this._onArrowHit(bArrow, pair.bodyA);
      }
    }
  }

  _onArrowHit(arrow, other) {
    if (arrow.removed) return;
    if (this.arrowByBodyId.has(other.id)) return;
    if (arrow.hitCooldown > 0) return;

    // Boss #2 Tower Shield collision handling
    const shieldBoss = this.shieldByBodyId?.get(other.id);
    if (shieldBoss) {
      if (arrow.ownerId === shieldBoss.id && !arrow.deflected) return;
      if (this.winner !== -1) {
        this._removeFlyingArrow(arrow);
        return;
      }
      const hitX = arrow.body.position.x + Math.cos(arrow.body.angle) * 18;
      const hitY = arrow.body.position.y + Math.sin(arrow.body.angle) * 18;
      const isHeavyBreaker = arrow.type === 'axe' || arrow.type === 'mace';
      const isStickHeavy = arrow.type === 'tnt' || arrow.type === 'chainsaw' || arrow.type === 'cracker';
      if (isHeavyBreaker) {
        this._damageBossShield(shieldBoss, 55, hitX, hitY);
        if (arrow.type === 'mace') {
          this._bounceMace(arrow, arrow.body.velocity.x, arrow.body.velocity.y);
        } else {
          this._removeFlyingArrow(arrow);
        }
        return;
      }
      if (isStickHeavy) {
        const broken = this._damageBossShield(shieldBoss, arrow.type === 'chainsaw' ? 42 : 12, hitX, hitY);
        if (!broken && shieldBoss.shieldBody && shieldBoss.shieldHp > 0) {
          this._stickArrow(arrow, other, hitX, hitY, arrow.body.angle, shieldBoss.id, 'tower_shield');
        }
        this._removeFlyingArrow(arrow);
        return;
      }
      // Regular / tactical arrows spark and bounce off Tower Shield (0 Boss HP dmg, 6 chip)
      this._damageBossShield(shieldBoss, 6, hitX, hitY);
      this.M.Body.setVelocity(arrow.body, {
        x: clamp(-arrow.body.velocity.x * 0.55 + (shieldBoss.facing || -1) * 3.5, -18, 18),
        y: clamp(-arrow.body.velocity.y * 0.35 - 3.8, -14, 12),
      });
      this.M.Body.setAngularVelocity(arrow.body, (arrow.body.velocity.x >= 0 ? -1 : 1) * 0.3);
      this._markArrowDeflected(arrow, 0.28, 0.16);
      return;
    }

    const partInfo = this.partByBodyId.get(other.id);
    if (partInfo && partInfo.archerId === arrow.ownerId && !arrow.deflected) return;
    if (arrow.deflected && arrow.deflectCooldown > 0) return;

    // Ignore hitting dropped helmets
    if (other.label && other.label.startsWith('helmet:')) return;

    const arrowDef = getArrowDef(arrow.type);
    const hitX = arrow.body.position.x + Math.cos(arrow.body.angle) * 18;
    const hitY = arrow.body.position.y + Math.sin(arrow.body.angle) * 18;
    const vx = arrow.body.velocity.x;
    const vy = arrow.body.velocity.y;

    if (partInfo) {
      if (this.winner !== -1) {
        this._removeFlyingArrow(arrow);
        return;
      }
      const target = this._getArcherById(partInfo.archerId);
      if (!target || target.removed) {
        this._removeFlyingArrow(arrow);
        return;
      }
      const part = partInfo.part;
      const isHead = part === 'head';
      const isTorso = part === 'torso';
      const isLeg = part === 'thighL' || part === 'calfL' || part === 'thighR' || part === 'calfR';
      const isArm = part === 'upperArmF' || part === 'lowerArmF' || part === 'upperArmB' || part === 'lowerArmB';

      // Buckler frontal guard check for torso / front upper arm
      const isArmorBreaker = BUCKLER_SHATTER_ARROWS.has(arrow.type);
      const isFromFront = (target.facing === 1 && vx < 0) || (target.facing === -1 && vx > 0);
      if (
        (isTorso || part === 'upperArmF') &&
        isFromFront &&
        target.equipment?.buckler &&
        target.bucklerHp > 0 &&
        (DEFLECTABLE_ARROWS.has(arrow.type) || isArmorBreaker)
      ) {
        const bRes = this._mitigateBuckler(target, arrow.baseDamage ?? arrowDef.baseDamage, hitX, hitY, isArmorBreaker);
        if (bRes.blocked && !isArmorBreaker) {
          this.M.Body.setVelocity(arrow.body, {
            x: clamp(-vx * 0.58 + (target.facing || 1) * 3.8, -18, 18),
            y: clamp(-vy * 0.35 - 3.6, -14, 12),
          });
          this.M.Body.setAngularVelocity(arrow.body, (vx >= 0 ? -1 : 1) * 0.32);
          this._markArrowDeflected(arrow, 0.25, 0.16);
          return;
        }
      }

      let hsMult = arrow.headshotMult ?? 2.5;
      if (this.mode === 'solo' && arrow.ownerId !== 0 && target.id === 0) {
        if (this.soloPreset === 'baby') {
          hsMult = Math.min(hsMult, BABY_ENEMY_HEADSHOT_CAP);
        } else {
          hsMult = Math.min(hsMult, arrow.ownerIsBoss ? STANDARD_BOSS_HEADSHOT_CAP : STANDARD_MINION_HEADSHOT_CAP);
        }
      }
      const zoneMult = isHead ? hsMult : isTorso ? 1.0 : 0.6;
      const d = clamp(arrow.draw ?? 0, 0, 1);
      const dmgScale = 0.28 + 0.72 * Math.pow(d, 1.6);
      let dmg = (arrow.baseDamage ?? arrowDef.baseDamage) * dmgScale * zoneMult * (arrow.ownerDamageMult ?? 1);
      if (arrow.weak) dmg *= 0.45;
      if (this.mode === 'solo' && this.soloPreset === 'baby' && target.id === 0 && arrow.ownerId !== 0) {
        dmg *= BABY_ENEMY_DMG_MULT;
      }

      // Greaves: -45% damage on limbs/lower legs (no jump height penalty)
      if ((isLeg || isArm) && target.equipment?.greaves) {
        dmg *= 0.55;
      }

      // Helmet protection check on headshot
      let helmetBlocked = false;
      let helmetJustBroke = false;
      if (isHead && target.helmet > 0) {
        helmetBlocked = true;
        if (HELMET_SHATTER_ARROWS.has(arrow.type)) {
          target.helmet = 0;
          target.equipment.helmet = false;
          helmetJustBroke = true;
          this._spawnDroppedHelmet(target, vx, vy);
          this.events.push({
            e: 'helmet_pop',
            p: target.id,
            x: Math.round(hitX),
            y: Math.round(hitY),
            broken: true,
          });
        } else {
          target.helmet = Math.max(0, target.helmet - 1);
          const broken = target.helmet <= 0;
          if (broken) {
            target.equipment.helmet = false;
            helmetJustBroke = true;
            this._spawnDroppedHelmet(target, vx, vy);
          }
          this.events.push({
            e: 'helmet_pop',
            p: target.id,
            x: Math.round(hitX),
            y: Math.round(hitY),
            broken,
          });
        }
        dmg *= 0.25;
      }

      // Chestplate mitigation on torso hit (40% reduction, 2-hit shatter on axe/mace)
      const isChestBreaker = HELMET_SHATTER_ARROWS.has(arrow.type);
      const hadChestplate = Boolean(isTorso && target.equipment.chestplate && target.chestplateHp > 0);
      if (hadChestplate) {
        dmg = this._mitigateChestplate(target, dmg, hitX, hitY, isChestBreaker);
      }

      // Disable standing soft-anchor for 0.9s so knockback can cleanly ring-out enemies
      target.hitKnockbackTimer = Math.max(target.hitKnockbackTimer, target.isBoss ? 0.45 : 0.9);

      // Knockback impulse (nonlinear draw scaling + same-volley multi-hit decay + Boss resilience + Greaves)
      const kbScale = 0.22 + 0.78 * Math.pow(d, 1.5);
      let volleyKbMult = 1;
      if (arrow.volleyId > 0) {
        if (target.lastVolleyId === arrow.volleyId && this.time - target.lastVolleyTime <= 0.1) {
          volleyKbMult = 0.5;
        } else {
          target.lastVolleyId = arrow.volleyId;
          target.lastVolleyTime = this.time;
        }
      }
      let knockScale = isHead ? 0.011 : isTorso ? 0.0085 : 0.006;
      if (arrow.type === 'mace') knockScale *= 2.05;
      else if (arrow.type === 'axe') knockScale *= 1.55;
      else if (arrow.type === 'siege_bolt') knockScale *= 2.25;
      else if (arrow.type === 'shot') knockScale *= (arrow.kbMult ?? 0.55);
      if (hadChestplate && !isChestBreaker) knockScale *= 0.55;
      if (isLeg && target.equipment?.greaves) knockScale *= 0.35;
      if (target.isBoss) {
        const isHeavyArrow = arrow.type === 'mace' || arrow.type === 'axe' || arrow.type === 'siege_bolt';
        knockScale *= isHeavyArrow ? (target.bossSpec?.heavyKbMult ?? 0.45) : (target.bossSpec?.kbMult ?? 0.30);
      }
      knockScale *= kbScale * volleyKbMult;

      const bootKb = target.equipment.boots ? 0.55 : 1;
      const bossKbY = target.isBoss ? 0.30 : 1;
      const kbY = (arrow.type === 'mace' ? -0.022 : arrow.type === 'siege_bolt' ? -0.006 : -0.012) * kbScale * volleyKbMult * bossKbY;
      this.M.Body.applyForce(other, { x: hitX, y: hitY }, {
        x: vx * knockScale * bootKb,
        y: (vy * knockScale + kbY) * bootKb,
      });

      const stunBase = arrow.type === 'mace' || arrow.type === 'siege_bolt'
        ? 0.65
        : isHead && !helmetBlocked
          ? 0.72
          : isLeg && target.equipment?.greaves
            ? 0.08
            : 0.34;
      target.stunTimer = Math.max(target.stunTimer, target.isBoss ? stunBase * 0.45 : stunBase);
      if (isLeg && target.equipment?.greaves) {
        this.M.Body.setAngularVelocity(other, clamp(other.angularVelocity * 0.35, -0.18, 0.18));
      }

      if (!helmetBlocked) {
        this.events.push({
          e: 'blood_splat',
          p: target.id,
          part,
          x: Math.round(hitX),
          y: Math.round(hitY),
          vx: r1(vx * 0.45),
          vy: r1(vy * 0.45),
          count: isHead ? 16 : isTorso ? 10 : 6,
          r: isHead ? 9 : isTorso ? 7 : 5,
        });
      }

      const isFriendlyFire = this.mode === 'solo' && arrow.ownerId !== 0 && target.id !== 0 && arrow.ownerId !== target.id && target.alive;
      const reason = isHead && !helmetBlocked ? 'headshot' : arrow.type === 'mace' || arrow.type === 'axe' ? arrow.type : 'arrow';
      const dealt = this._applyDamage(target, dmg, hitX, hitY, reason, { helmetBlocked, friendlyFire: isFriendlyFire });
      if (isFriendlyFire && dealt > 0) {
        this.events.push({
          e: 'friendly_fire',
          shooter: arrow.ownerId,
          target: target.id,
          dmg: Math.round(dmg),
          headshot: Boolean(isHead && !helmetBlocked),
          x: Math.round(hitX),
          y: Math.round(hitY),
        });
      }

      // Arrow-specific on-hit effects
      if (arrow.type === 'poison' && target.alive) {
        target.poisonTimer = POISON_DURATION;
        target.poisonTick = 0;
        target.poisonOwnerId = arrow.ownerId;
        this.events.push({
          e: 'poison',
          p: target.id,
          dmg: 0,
          x: Math.round(hitX),
          y: Math.round(hitY),
        });
      } else if (arrow.type === 'electro' && target.alive) {
        target.electroTimer = ELECTRO_DURATION;
        target.electroTick = 0;
        target.stamina = Math.max(0, target.stamina - ELECTRO_STAMINA_DRAIN);
        target.staminaRegenDelay = STAMINA_REGEN_DELAY;
        target.stunTimer = Math.max(target.stunTimer, ELECTRO_STUN);
        this.events.push({
          e: 'electro',
          p: target.id,
          x: Math.round(hitX),
          y: Math.round(hitY),
        });
        this._interruptArcherDraw(target, ELECTRO_STUN, 'electro');
      } else if (arrow.type === 'balloon') {
        this._attachBalloon(other, partInfo.archerId, hitX, hitY);
      } else if (arrow.type === 'vampire') {
        const owner = this._getArcherById(arrow.ownerId);
        if (owner && owner.alive && dealt > 0) {
          const rawHeal = Math.min(25, dealt * 0.65);
          const prevHp = owner.hp;
          const nextHp = Math.min(owner.stats.maxHp, Math.round((prevHp + rawHeal) * 10) / 10);
          owner.hp = nextHp;
          const actualHeal = r1(nextHp - prevHp);
          if (actualHeal > 0) {
            this.events.push({
              e: 'vampire_drain',
              p: owner.id,
              amt: actualHeal,
              sx: Math.round(hitX),
              sy: Math.round(hitY),
              tx: Math.round(owner.parts.torso.position.x),
              ty: Math.round(owner.parts.torso.position.y),
            });
          }
        }
      }

      // Tiered draw interruption: only heavy/CC hits or unhelmeted/helmet-breaking headshots interrupt.
      if (target.alive) {
        if (arrow.type === 'mace') {
          this._interruptArcherDraw(target, 0.55, 'mace');
        } else if (arrow.type === 'siege_bolt' || arrowDef.interruptsDraw) {
          this._interruptArcherDraw(target, 0.55, 'siege_bolt');
        } else if (isHead && (!helmetBlocked || helmetJustBroke)) {
          this._interruptArcherDraw(target, helmetJustBroke ? 0.45 : 0.55, 'headshot');
        }
      }

      // Mace bounces off instead of sticking
      if (!arrowDef.stick) {
        this._bounceMace(arrow, vx, vy);
        return;
      }

      this._stickArrow(arrow, other, hitX, hitY, arrow.body.angle, partInfo.archerId, part);
      this._removeFlyingArrow(arrow);
      return;
    }

    if (other.isStatic) {
      if (other._platform?.kind === 'wall') {
        this._removeFlyingArrow(arrow);
        return;
      }
      this.events.push({
        e: 'thunk',
        x: Math.round(hitX),
        y: Math.round(hitY),
        kind: arrow.type,
      });

      if (!arrowDef.stick) {
        this._bounceMace(arrow, vx, vy);
        return;
      }

      this._stickArrow(arrow, other, hitX, hitY, arrow.body.angle, -1);
      this._removeFlyingArrow(arrow);
    }
  }

  _bounceMace(arrow, vx, vy) {
    arrow.bounces += 1;
    arrow.hitCooldown = 0.28;
    if (arrow.bounces >= 2) {
      this._removeFlyingArrow(arrow);
      return;
    }
    this.M.Body.setVelocity(arrow.body, {
      x: clamp(-vx * 0.42 + (Math.random() - 0.5) * 2.5, -14, 14),
      y: clamp(-Math.abs(vy) * 0.35 - 3.2, -12, 8),
    });
    this.M.Body.setAngularVelocity(arrow.body, (vx >= 0 ? -1 : 1) * 0.32);
  }

  _enforceStuckArrowCap() {
    while (this.stuckArrows.length > MAX_STUCK_ARROWS) {
      const inactiveIdx = this.stuckArrows.findIndex((s) => !isActiveStuckArrow(s));
      if (inactiveIdx !== -1) {
        this.stuckArrows.splice(inactiveIdx, 1);
      } else {
        this.stuckArrows.shift();
      }
    }
  }

  _stickArrow(arrow, targetBody, tipX, tipY, angle, targetArcherId = -1, targetPart = '') {
    const cx = tipX - Math.cos(angle) * 18;
    const cy = tipY - Math.sin(angle) * 18;
    const local = worldToBodyLocal(targetBody, cx, cy, angle);
    const stuck = {
      id: arrow.id,
      type: arrow.type,
      ownerId: arrow.ownerId,
      targetBody,
      targetArcherId,
      targetPart,
      localX: local.localX,
      localY: local.localY,
      localAngle: local.localAngle,
      visualScale: arrow.visualScale ?? 1,
      fuseElapsed: 0,
      fuseRatio: 0,
      tntTickAcc: 0,
      activeTimer: arrow.type === 'chainsaw' ? CHAINSAW_DURATION : arrow.type === 'cracker' ? CRACKER_SPLIT_DELAY : 0,
      grindAcc: 0,
    };
    this.stuckArrows.push(stuck);
    this._enforceStuckArrowCap();
  }

  _attachBalloon(targetBody, archerId, hitX, hitY) {
    // Cap active balloons per archer by replacing the earliest one.
    if (archerId >= 0) {
      const owned = [];
      for (let i = 0; i < this.balloons.length; i++) {
        if (this.balloons[i].archerId === archerId) owned.push(i);
      }
      while (owned.length >= MAX_BALLOONS_PER_ARCHER) {
        const idx = owned.shift();
        const popped = this.balloons.splice(idx, 1)[0];
        for (let j = 0; j < owned.length; j++) if (owned[j] > idx) owned[j] -= 1;
        this.events.push({
          e: 'balloon_pop',
          id: popped.id,
          x: Math.round(popped.x),
          y: Math.round(popped.y),
          ci: popped.ci,
        });
      }
    }

    const local = worldToBodyLocal(targetBody, hitX, hitY, 0);
    const ci = Math.floor(Math.random() * 5);
    const bl = {
      id: this.nextBalloonId++,
      targetBody,
      archerId,
      localX: local.localX,
      localY: local.localY,
      x: hitX,
      y: hitY - 46,
      r: 17,
      ci,
      // Real buoyancy calibrated in [-0.014, -0.022] to lift ragdoll slowly off the stone platform
      lift: 0.014 + Math.random() * 0.008,
      life: 14,
    };
    this.balloons.push(bl);
    if (this.balloons.length > MAX_BALLOONS) {
      const popped = this.balloons.shift();
      this.events.push({
        e: 'balloon_pop',
        id: popped.id,
        x: Math.round(popped.x),
        y: Math.round(popped.y),
        ci: popped.ci,
      });
    }
    this.events.push({
      e: 'balloon_attach',
      p: archerId,
      id: bl.id,
      x: Math.round(hitX),
      y: Math.round(hitY),
      ci,
    });
  }

  _removeFlyingArrow(arrow) {
    if (arrow.removed) return;
    arrow.removed = true;
    this.arrowByBodyId.delete(arrow.body.id);
    this.M.Composite.remove(this.engine.world, arrow.body);
  }

  _triggerExplosion(x, y, radius = TNT_EXPLOSION_RADIUS, maxDmg = TNT_MAX_DMG, maxForce = TNT_MAX_FORCE, depth = 0, opts = {}) {
    const upForce = opts.upForce ?? TNT_UP_FORCE;
    const stunMax = opts.stunMax ?? TNT_STUN_MAX;
    this.events.push({
      e: 'explode',
      x: Math.round(x),
      y: Math.round(y),
      r: radius,
      big: radius >= 145,
    });

    // Blast & hurt EVERY archer in radius (including shooter!)
    for (const a of this.archers) {
      if (a.removed) continue;
      const cloakDmgMult = a.equipment?.cloak ? 0.6 : 1;
      const cloakKbMult = a.equipment?.cloak ? 0.65 : 1;
      const dx = a.parts.torso.position.x - x;
      const dy = a.parts.torso.position.y - y;
      const d = Math.hypot(dx, dy);
      if (this.winner === -1 && d < radius + 36) {
        const falloff = clamp(1 - d / (radius + 36), 0.15, 1);
        const babyExpMult = this.mode === 'solo' && this.soloPreset === 'baby' && a.id === 0 && opts.ownerId !== undefined && opts.ownerId !== 0 && opts.ownerId !== -1 ? BABY_ENEMY_DMG_MULT : 1;
        const dmg = maxDmg * falloff * cloakDmgMult * babyExpMult;
        const isFriendlyFire = this.mode === 'solo' && opts.ownerId > 0 && a.id !== 0 && a.id !== opts.ownerId && a.alive;
        if (a.alive) {
          this.events.push({
            e: 'blood_splat',
            p: a.id,
            part: 'torso',
            x: Math.round(a.parts.torso.position.x),
            y: Math.round(a.parts.torso.position.y),
            vx: r1((dx / Math.max(1, d)) * 6),
            vy: r1((dy / Math.max(1, d)) * 6 - 3),
            count: 10,
            r: 7,
          });
          const dealt = this._applyDamage(a, dmg, a.parts.torso.position.x, a.parts.torso.position.y - 18, 'explosion', { friendlyFire: isFriendlyFire, deferWinCheck: this.mode === 'pvp' });
          if (isFriendlyFire && dealt > 0) {
            this.events.push({
              e: 'friendly_fire',
              shooter: opts.ownerId,
              target: a.id,
              dmg: Math.round(dmg),
              headshot: false,
              x: Math.round(a.parts.torso.position.x),
              y: Math.round(a.parts.torso.position.y - 18),
            });
          }
          if (a.alive) {
            this._interruptArcherDraw(a, Math.max(0.28, stunMax * falloff), 'explosion');
          }
        }
        a.stunTimer = Math.max(a.stunTimer, stunMax * falloff * (a.isBoss ? 0.5 : 1));
        a.hitKnockbackTimer = Math.max(a.hitKnockbackTimer, a.isBoss ? 0.45 : 0.9);
      }

      // Explosions also heavily damage Boss #2's Tower Shield
      if (this.winner === -1 && a.shieldBody && a.shieldHp > 0) {
        const sd = Math.hypot(a.shieldBody.position.x - x, a.shieldBody.position.y - y);
        if (sd < radius + 28) {
          const sFall = clamp(1 - sd / (radius + 28), 0.25, 1);
          this._damageBossShield(a, 65 * sFall, a.shieldBody.position.x, a.shieldBody.position.y);
        }
      }

      if (this.winner !== -1 && a.alive) continue;
      const bootKb = a.equipment.boots ? 0.55 : 1;
      const bossKb = a.isBoss ? 0.35 : 1;
      for (const body of a.bodyList) {
        const bdx = body.position.x - x;
        const bdy = body.position.y - y;
        const bd = Math.hypot(bdx, bdy);
        if (bd < radius + 24 && bd > 0.5) {
          a.hitKnockbackTimer = Math.max(a.hitKnockbackTimer, a.isBoss ? 0.45 : 0.9);
          const fall = 1 - bd / (radius + 24);
          const f = fall * maxForce * bootKb * cloakKbMult * bossKb;
          this.M.Body.applyForce(body, body.position, {
            x: (bdx / bd) * f,
            y: (bdy / bd) * f + upForce * fall * bootKb * cloakKbMult * bossKb,
          });
        }
      }
    }

    // Blast dropped helmets
    for (const h of this.droppedHelmets) {
      const dx = h.body.position.x - x;
      const dy = h.body.position.y - y;
      const d = Math.hypot(dx, dy);
      if (d < radius && d > 1) {
        const fall = 1 - d / radius;
        this.M.Body.applyForce(h.body, h.body.position, {
          x: (dx / d) * fall * 0.04,
          y: (dy / d) * fall * 0.04 - 0.015,
        });
      }
    }

    // Pop nearby balloons
    for (let i = this.balloons.length - 1; i >= 0; i--) {
      const bl = this.balloons[i];
      if (Math.hypot(bl.x - x, bl.y - y) < radius + 18) {
        this.events.push({
          e: 'balloon_pop',
          id: bl.id,
          x: Math.round(bl.x),
          y: Math.round(bl.y),
          ci: bl.ci,
        });
        this.balloons.splice(i, 1);
      }
    }

    // Chain-detonate floating bombs!
    if (depth < 4) {
      const chainBombs = [];
      for (let i = this.apples.length - 1; i >= 0; i--) {
        const ap = this.apples[i];
        if (ap.type === 'bomb' && Math.hypot(ap.x - x, ap.y - y) < radius + 20) {
          chainBombs.push(ap);
          this.apples.splice(i, 1);
        }
      }
      for (const b of chainBombs) {
        this._triggerExplosion(b.x, b.y, BOMB_EXPLOSION_RADIUS, BOMB_MAX_DMG, BOMB_MAX_FORCE, depth + 1, { upForce: -0.018, stunMax: 0.5, ownerId: b.ownerId });
      }
    }
    if (depth === 0 && !this._inStep) {
      this._resolveDeferredPvpOutcome('explosion');
    }
  }

  _updateStuckArrows(dt) {
    const snapshot = this.stuckArrows.slice();
    for (let i = snapshot.length - 1; i >= 0; i--) {
      const s = snapshot[i];
      const idx = this.stuckArrows.indexOf(s);
      if (idx === -1) continue;

      if (s.targetPart === 'tower_shield') {
        const shieldOwner = s.targetArcherId >= 0 ? this._getArcherById(s.targetArcherId) : null;
        if (!shieldOwner || !shieldOwner.shieldBody || shieldOwner.shieldHp <= 0 || shieldOwner.shieldBody !== s.targetBody) {
          this.stuckArrows.splice(idx, 1);
          continue;
        }
      }

      if (s.type === 'tnt') {
        s.fuseElapsed += dt;
        s.fuseRatio = clamp(s.fuseElapsed / TNT_FUSE_DURATION, 0, 1);
        const urgent = s.fuseRatio > 0.7;
        s.tntTickAcc += dt;
        const interval = urgent ? 0.12 : 0.28;
        if (s.tntTickAcc >= interval) {
          s.tntTickAcc -= interval;
          const [wx, wy] = bodyToWorldOffset(s.targetBody, s.localX, s.localY, s.localAngle);
          this.events.push({
            e: 'tnt_tick',
            id: s.id,
            x: Math.round(wx),
            y: Math.round(wy),
            urgent,
            fuseRatio: r2(s.fuseRatio),
          });
        }
        if (s.fuseElapsed >= TNT_FUSE_DURATION) {
          const [wx, wy] = bodyToWorldOffset(s.targetBody, s.localX, s.localY, s.localAngle);
          const curIdx = this.stuckArrows.indexOf(s);
          if (curIdx !== -1) this.stuckArrows.splice(curIdx, 1);
          this._triggerExplosion(wx, wy, TNT_EXPLOSION_RADIUS, TNT_MAX_DMG, TNT_MAX_FORCE, 0, { upForce: TNT_UP_FORCE, stunMax: TNT_STUN_MAX, ownerId: s.ownerId });
        }
      } else if (s.type === 'cracker') {
        s.fuseElapsed += dt;
        s.fuseRatio = clamp(s.fuseElapsed / CRACKER_SPLIT_DELAY, 0, 1);
        if (s.fuseElapsed >= CRACKER_SPLIT_DELAY) {
          const [wx, wy] = bodyToWorldOffset(s.targetBody, s.localX, s.localY, s.localAngle);
          const curIdx = this.stuckArrows.indexOf(s);
          if (curIdx !== -1) this.stuckArrows.splice(curIdx, 1);
          this.events.push({
            e: 'cracker_pop',
            x: Math.round(wx),
            y: Math.round(wy),
          });
          // Eject 3 bouncing mini-crackers that detonate after 0.7s
          const spreads = [-4.2, 0, 4.2];
          for (const vxBase of spreads) {
            this.miniCrackers.push({
              id: this.nextMiniCrackerId++,
              ownerId: s.ownerId,
              x: wx,
              y: wy - 8,
              vx: vxBase + (Math.random() - 0.5) * 1.4,
              vy: -6.2 - Math.random() * 1.8,
              fuse: 0,
              fuseMax: MINI_CRACKER_FUSE,
            });
          }
        }
      } else if (s.type === 'chainsaw' && s.activeTimer > 0) {
        s.activeTimer = Math.max(0, s.activeTimer - dt);
        s.grindAcc += dt;
        if (this.winner === -1 && s.grindAcc >= CHAINSAW_TICK_INTERVAL) {
          s.grindAcc -= CHAINSAW_TICK_INTERVAL;
          const [wx, wy] = bodyToWorldOffset(s.targetBody, s.localX, s.localY, s.localAngle);
          const target = s.targetArcherId >= 0 ? this._getArcherById(s.targetArcherId) : null;
          if (s.targetPart === 'tower_shield' && target) {
            this._damageBossShield(target, 14, wx, wy);
            this.events.push({ e: 'chainsaw_tick', p: target.id, dmg: 0, x: Math.round(wx), y: Math.round(wy) });
          } else if (target && target.alive) {
            target.hitKnockbackTimer = Math.max(target.hitKnockbackTimer, 0.9);
            const bootKb = target.equipment.boots ? 0.55 : 1;
            const cloakMult = target.equipment?.cloak ? 0.6 : 1;
            const babyMult = this.mode === 'solo' && this.soloPreset === 'baby' && target.id === 0 && s.ownerId !== 0 ? BABY_ENEMY_DMG_MULT : 1;
            const rawTick = CHAINSAW_TICK_DMG * cloakMult * babyMult;
            const dmg =
              s.targetPart === 'torso'
                ? this._mitigateChestplate(target, rawTick, wx, wy, false)
                : rawTick;
            const isFriendlyFire = this.mode === 'solo' && s.ownerId !== 0 && target.id !== 0 && s.ownerId !== target.id && target.alive;
            this.M.Body.applyForce(s.targetBody, { x: wx, y: wy }, {
              x: (Math.random() - 0.5) * 0.02 * bootKb * (target.isBoss ? 0.3 : 1),
              y: (-0.008 + (Math.random() - 0.5) * 0.012) * bootKb * (target.isBoss ? 0.3 : 1),
            });
            this.events.push({
              e: 'chainsaw_tick',
              p: target.id,
              dmg: Math.round(dmg),
              x: Math.round(wx),
              y: Math.round(wy),
            });
            this.events.push({
              e: 'blood_splat',
              p: target.id,
              part: 'torso',
              x: Math.round(wx),
              y: Math.round(wy),
              vx: r1((Math.random() - 0.5) * 7),
              vy: r1(-2 - Math.random() * 4),
              count: 6,
              r: 5,
            });
            const dealt = this._applyDamage(target, dmg, wx, wy, 'chainsaw', { suppressHitEvent: true, friendlyFire: isFriendlyFire });
            if (isFriendlyFire && dealt > 0) {
              this.events.push({
                e: 'friendly_fire',
                shooter: s.ownerId,
                target: target.id,
                dmg: Math.round(dmg),
                headshot: false,
                x: Math.round(wx),
                y: Math.round(wy),
              });
            }
          } else {
            this.events.push({
              e: 'chainsaw_tick',
              p: -1,
              dmg: 0,
              x: Math.round(wx),
              y: Math.round(wy),
            });
          }
        }
      }
    }
  }

  _updateMiniCrackers(dt) {
    const plats = this.wavePlatforms || this.arena.platforms;
    const g = 16.5;
    for (let i = this.miniCrackers.length - 1; i >= 0; i--) {
      const ck = this.miniCrackers[i];
      ck.fuse += dt;
      ck.vy += g * dt;
      ck.x += ck.vx * 60 * dt;
      ck.y += ck.vy * 60 * dt;

      for (const p of plats) {
        if (p.isParapet) continue;
        const top = p.y - p.h * 0.5;
        if (ck.x >= p.x - p.w * 0.5 && ck.x <= p.x + p.w * 0.5 && ck.y >= top - 6 && ck.y <= top + 16 && ck.vy > 0) {
          ck.y = top - 6;
          ck.vy = -Math.max(2.0, Math.abs(ck.vy) * 0.52);
          ck.vx *= 0.85;
        }
      }

      if (ck.fuse >= ck.fuseMax) {
        this.miniCrackers.splice(i, 1);
        this._triggerExplosion(ck.x, ck.y, MINI_CRACKER_RADIUS, MINI_CRACKER_DMG, MINI_CRACKER_FORCE, 1, { upForce: -0.01, stunMax: 0.25, ownerId: ck.ownerId });
      } else if (ck.y > ABYSS_Y + 60) {
        this.miniCrackers.splice(i, 1);
      }
    }
  }

  _updateBalloons(dt) {
    const { Body } = this.M;
    for (let i = this.balloons.length - 1; i >= 0; i--) {
      const bl = this.balloons[i];
      bl.life -= dt;
      const [ax, ay] = bodyToWorldOffset(bl.targetBody, bl.localX, bl.localY, 0);
      const targetX = ax + Math.sin(this.time * 2.5 + bl.id * 1.7) * 9;
      const targetY = ay - 46 - (bl.id % 3) * 4;
      bl.x += (targetX - bl.x) * clamp(dt * 12, 0, 1);
      bl.y += (targetY - bl.y) * clamp(dt * 12, 0, 1);

      // Smoothly lift ragdoll slowly off the stone platform with real upward buoyancy (boots -50%, Boss -80%)
      const blOwner = bl.archerId >= 0 ? this._getArcherById(bl.archerId) : null;
      const bootBalloon = blOwner?.equipment?.boots ? 0.5 : 1;
      const bossBalloon = blOwner?.isBoss ? (blOwner.bossSpec?.balloonLiftMult ?? 0.20) : 1;
      const vyUp = Math.max(0, -bl.targetBody.velocity.y);
      const damp = clamp(1 - vyUp / 3.4, 0.18, 1);
      Body.applyForce(bl.targetBody, { x: ax, y: ay }, {
        x: Math.sin(this.time * 1.8 + bl.id) * 0.00045 * bootBalloon * bossBalloon,
        y: -bl.lift * damp * bootBalloon * bossBalloon,
      });

      // Auto-pop at very high altitude or timeout
      if (bl.life <= 0 || bl.y < -150 || ay > ABYSS_Y + 80) {
        this.events.push({
          e: 'balloon_pop',
          id: bl.id,
          x: Math.round(bl.x),
          y: Math.round(bl.y),
          ci: bl.ci,
        });
        this.balloons.splice(i, 1);
      }
    }
  }

  _updateSpecialFlyingArrows(dt) {
    const { Body } = this.M;

    for (const arrow of this.flyingArrows) {
      if (arrow.removed) continue;
      arrow.hitCooldown = Math.max(0, arrow.hitCooldown - dt);
      arrow.deflectCooldown = Math.max(0, arrow.deflectCooldown - dt);
      arrow.laserCooldown = Math.max(0, arrow.laserCooldown - dt);
      arrow.magnetPulseCd = Math.max(0, arrow.magnetPulseCd - dt);

      const ax = arrow.body.position.x;
      const ay = arrow.body.position.y;

      // 1a. Boss #2 Tower Shield segment sweep check (blocks regular/tactical arrows cleanly even at high speed)
      if (this.winner === -1 && (!arrow.deflected || arrow.deflectCooldown <= 0) && arrow.life > 0.02) {
        let hitShield = false;
        for (const defender of this.archers) {
          if ((defender.id === arrow.ownerId && !arrow.deflected) || !defender.alive || !defender.shieldBody || defender.shieldHp <= 0) continue;
          const sh = this._shieldSegment(defender);
          if (!sh) continue;
          const d = distSegmentToSegment(arrow.prevX, arrow.prevY, ax, ay, sh.x1, sh.y1, sh.x2, sh.y2);
          if (d < sh.halfW + 6) {
            hitShield = true;
            this._onArrowHit(arrow, defender.shieldBody);
            break;
          }
        }
        if (hitShield && arrow.removed) continue;
      }

      // 1b. Buckler frontal segment sweep & Bow Deflection check (siege_bolt bypasses bow deflection!)
      if (this.winner === -1 && !arrow.deflected && arrow.life > 0.04 && DEFLECTABLE_ARROWS.has(arrow.type)) {
        for (const defender of this.archers) {
          if (defender.id === arrow.ownerId || !defender.alive) continue;
          const vx = arrow.body.velocity.x;
          const vy = arrow.body.velocity.y;
          const isFromFront = (defender.facing === 1 && vx < 0) || (defender.facing === -1 && vx > 0);
          const bk = isFromFront ? this._bucklerSegment(defender) : null;
          if (bk) {
            const db = distSegmentToSegment(arrow.prevX, arrow.prevY, ax, ay, bk.x1, bk.y1, bk.x2, bk.y2);
            if (db < 11 * defender.scale) {
              const res = this._mitigateBuckler(defender, arrow.baseDamage ?? 18, bk.cx, bk.cy, false);
              if (res.blocked) {
                Body.setVelocity(arrow.body, {
                  x: clamp(-vx * 0.58 + bk.nx * 4.2, -20, 20),
                  y: clamp(-vy * 0.35 - 3.8, -18, 14),
                });
                Body.setAngularVelocity(arrow.body, (vx >= 0 ? -1 : 1) * 0.32);
                this._markArrowDeflected(arrow, 0.25);
                break;
              }
            }
          }

          const bow = this._bowSegment(defender);
          const d = distSegmentToSegment(
            arrow.prevX,
            arrow.prevY,
            ax,
            ay,
            bow.x1,
            bow.y1,
            bow.x2,
            bow.y2
          );
          if (d < (defender.equipment.longbow ? 14.85 : 11) * defender.scale) {
            const speed = Math.hypot(vx, vy);
            if (speed > 2) {
              const reflectX = -vx * 0.62 + bow.nx * 4.5 + (Math.random() - 0.5) * 2.4;
              const reflectY = -vy * 0.42 - 4.2 + (Math.random() - 0.5) * 2.4;
              Body.setVelocity(arrow.body, {
                x: clamp(reflectX, -20, 20),
                y: clamp(reflectY, -20, 14),
              });
              Body.setAngularVelocity(arrow.body, (vx >= 0 ? -1 : 1) * 0.34);
              this._markArrowDeflected(arrow, 0.25);
              // Slight recoil on defender's bow arm
              Body.applyForce(defender.parts.lowerArmF, defender.parts.lowerArmF.position, {
                x: vx * 0.0025,
                y: vy * 0.0025,
              });
              this.events.push({
                e: 'bow_block',
                p: defender.id,
                x: Math.round(bow.cx),
                y: Math.round(bow.cy),
                kind: arrow.type,
              });
              break;
            }
          }
        }
      }

      // 2. Flying arrows pop active balloons
      for (let j = this.balloons.length - 1; j >= 0; j--) {
        const bl = this.balloons[j];
        const d = distPointToSegment(bl.x, bl.y, arrow.prevX, arrow.prevY, ax, ay);
        if (d < bl.r + 8) {
          this.events.push({
            e: 'balloon_pop',
            id: bl.id,
            x: Math.round(bl.x),
            y: Math.round(bl.y),
            ci: bl.ci,
          });
          this.balloons.splice(j, 1);
        }
      }

      // 3. Axe rapid mid-flight spin
      if (arrow.type === 'axe') {
        const dir = arrow.body.velocity.x >= 0 ? 1 : -1;
        arrow.spin += dir * 22 * dt;
      }

      // 4. Magnet pull (dropped helmets & apples r=180, enemy arrows r=130, curve toward helmeted enemy r=210)
      if (arrow.type === 'magnet') {
        let pulledX = null;
        let pulledY = null;

        for (const h of this.droppedHelmets) {
          const dx = ax - h.body.position.x;
          const dy = ay - h.body.position.y;
          const d = Math.hypot(dx, dy);
          if (d < 180 && d > 2) {
            const strength = 1 - d / 180;
            Body.applyForce(h.body, h.body.position, {
              x: (dx / d) * 0.004 * strength,
              y: (dy / d) * 0.004 * strength,
            });
            pulledX = h.body.position.x;
            pulledY = h.body.position.y;
          }
        }

        for (const ap of this.apples) {
          if (ap.type === 'bomb') continue;
          const dx = ax - ap.x;
          const dy = ay - ap.y;
          const d = Math.hypot(dx, dy);
          if (d < 180 && d > 2) {
            const pull = (1 - d / 180) * 620 * dt;
            ap.vx += (dx / d) * pull;
            ap.vy += (dy / d) * pull;
            pulledX = ap.x;
            pulledY = ap.y;
          }
        }

        for (const other of this.flyingArrows) {
          if (other === arrow || other.removed || other.ownerId === arrow.ownerId) continue;
          const dx = ax - other.body.position.x;
          const dy = ay - other.body.position.y;
          const d = Math.hypot(dx, dy);
          if (d < 130 && d > 2) {
            const strength = 1 - d / 130;
            // Deflect enemy arrow perpendicular + slightly off course
            Body.setVelocity(other.body, {
              x: other.body.velocity.x + (-dy / d) * 0.65 * strength,
              y: other.body.velocity.y + (dx / d) * 0.65 * strength - 0.35 * strength,
            });
            pulledX = other.body.position.x;
            pulledY = other.body.position.y;
          }
        }

        // Slight homing curve toward nearest helmeted enemy (r = 210)
        let foe = null;
        let foeDist = 210;
        for (const cand of this.archers) {
          if (cand.id === arrow.ownerId || !cand.alive || cand.helmet <= 0) continue;
          const d = Math.hypot(cand.parts.head.position.x - ax, cand.parts.head.position.y - ay);
          if (d < foeDist) {
            foeDist = d;
            foe = cand;
          }
        }
        if (foe) {
          const hx = foe.parts.head.position.x;
          const hy = foe.parts.head.position.y;
          const dx = hx - ax;
          const dy = hy - ay;
          const d = foeDist;
          if (d > 8) {
            const vx = arrow.body.velocity.x;
            const vy = arrow.body.velocity.y;
            const spd = Math.hypot(vx, vy);
            if (spd > 3) {
              const turn = (1 - d / 210) * 3.8 * dt;
              const desiredVx = (dx / d) * spd;
              const desiredVy = (dy / d) * spd;
              const nvx = vx + (desiredVx - vx) * turn;
              const nvy = vy + (desiredVy - vy) * turn;
              const nSpd = Math.hypot(nvx, nvy) || 1;
              Body.setVelocity(arrow.body, {
                x: (nvx / nSpd) * spd,
                y: (nvy / nSpd) * spd,
              });
              pulledX = hx;
              pulledY = hy;
            }
          }
        }

        if (pulledX !== null && arrow.magnetPulseCd <= 0) {
          arrow.magnetPulseCd = 0.24;
          this.events.push({
            e: 'magnet_pull',
            x: Math.round(ax),
            y: Math.round(ay),
            tx: Math.round(pulledX),
            ty: Math.round(pulledY),
          });
        }
      }

      // 5. Laser twin rotating red beams (len = 92px, spinning 9 rad/s)
      if (arrow.type === 'laser') {
        arrow.spin += LASER_SPIN_SPEED * dt;
        const dx = Math.cos(arrow.spin) * LASER_BEAM_LEN;
        const dy = Math.sin(arrow.spin) * LASER_BEAM_LEN;
        const lx1 = ax - dx;
        const ly1 = ay - dy;
        const lx2 = ax + dx;
        const ly2 = ay + dy;

        // Burn enemies (or Boss #2 Tower Shield) touching beams
        if (this.winner === -1 && arrow.laserCooldown <= 0) {
          for (const foe of this.archers) {
            if ((foe.id === arrow.ownerId && !arrow.deflected) || !foe.alive) continue;
            if (foe.shieldBody && foe.shieldHp > 0) {
              const ds = distPointToSegment(foe.shieldBody.position.x, foe.shieldBody.position.y, lx1, ly1, lx2, ly2);
              if (ds < 32 * foe.scale) {
                arrow.laserCooldown = LASER_HIT_COOLDOWN;
                this._damageBossShield(foe, 28, foe.shieldBody.position.x, foe.shieldBody.position.y);
                break;
              }
            }
            let burned = false;
            for (const partName of PART_NAMES) {
              const b = foe.parts[partName];
              const pr = (PART_HIT_RADII[partName] || 10) * foe.scale;
              const d = distPointToSegment(b.position.x, b.position.y, lx1, ly1, lx2, ly2);
              if (d < pr + 6) {
                arrow.laserCooldown = LASER_HIT_COOLDOWN;
                foe.burnTimer = Math.max(foe.burnTimer, 0.55);
                foe.hitKnockbackTimer = Math.max(foe.hitKnockbackTimer, foe.isBoss ? 0.45 : 0.9);
                const bootKb = foe.equipment.boots ? 0.55 : 1;
                const cloakMult = foe.equipment?.cloak ? 0.6 : 1;
                const babyMult = this.mode === 'solo' && this.soloPreset === 'baby' && foe.id === 0 && arrow.ownerId !== 0 ? BABY_ENEMY_DMG_MULT : 1;
                const rawBurn = LASER_BURN_DMG * cloakMult * babyMult;
                const dmg =
                  partName === 'torso'
                    ? this._mitigateChestplate(foe, rawBurn, b.position.x, b.position.y, false)
                    : rawBurn;
                const isFriendlyFire = this.mode === 'solo' && arrow.ownerId !== 0 && foe.id !== 0 && arrow.ownerId !== foe.id && foe.alive;
                Body.applyForce(b, b.position, {
                  x: (b.position.x - ax) * 0.00018 * bootKb * (foe.isBoss ? 0.3 : 1),
                  y: -0.006 * bootKb * (foe.isBoss ? 0.3 : 1),
                });
                this.events.push({
                  e: 'laser_burn',
                  p: foe.id,
                  dmg: Math.round(dmg),
                  x: Math.round(b.position.x),
                  y: Math.round(b.position.y),
                });
                const dealt = this._applyDamage(foe, dmg, b.position.x, b.position.y, 'laser', {
                  suppressHitEvent: true,
                  friendlyFire: isFriendlyFire,
                });
                if (isFriendlyFire && dealt > 0) {
                  this.events.push({
                    e: 'friendly_fire',
                    shooter: arrow.ownerId,
                    target: foe.id,
                    dmg: Math.round(dmg),
                    headshot: false,
                    x: Math.round(b.position.x),
                    y: Math.round(b.position.y),
                  });
                }
                burned = true;
                break;
              }
            }
            if (burned) break;
          }
        }

        // Immediately detonate floating bombs touched by laser beams!
        for (let j = this.apples.length - 1; j >= 0; j--) {
          const ap = this.apples[j];
          if (ap.type !== 'bomb') continue;
          const d = distPointToSegment(ap.x, ap.y, lx1, ly1, lx2, ly2);
          if (d < 26) {
            this.apples.splice(j, 1);
            this._triggerExplosion(ap.x, ap.y, BOMB_EXPLOSION_RADIUS, BOMB_MAX_DMG, BOMB_MAX_FORCE, 0, { upForce: -0.018, stunMax: 0.5, ownerId: ap.ownerId });
          }
        }

        // Laser beams also pop balloons
        for (let j = this.balloons.length - 1; j >= 0; j--) {
          const bl = this.balloons[j];
          const d = distPointToSegment(bl.x, bl.y, lx1, ly1, lx2, ly2);
          if (d < bl.r + 6) {
            this.events.push({
              e: 'balloon_pop',
              id: bl.id,
              x: Math.round(bl.x),
              y: Math.round(bl.y),
              ci: bl.ci,
            });
            this.balloons.splice(j, 1);
          }
        }
      }
    }
  }

  _pickPickupSpawnX(type) {
    const minX = 340;
    const maxX = 940;
    if (type !== 'bomb') return minX + Math.random() * (maxX - minX);
    for (let attempt = 0; attempt < 8; attempt++) {
      const cx = minX + Math.random() * (maxX - minX);
      const tooClose = this.archers.some(
        (a) => a.alive && Math.abs(cx - a.parts.torso.position.x) < 140
      );
      if (!tooClose) return cx;
    }
    return WORLD_W * 0.5 + (Math.random() - 0.5) * 90;
  }

  _spawnAerialBomb(x, ownerId) {
    this.apples.push({
      id: this.nextPickupId++,
      type: 'bomb',
      ownerId,
      x,
      y: -28,
      vx: (Math.random() - 0.5) * 32,
      vy: 20 + Math.random() * 18,
      ay: PICKUP_WORLD_GRAVITY * 0.115,
      lr: 1,
    });
  }

  _updatePickups(dt) {
    this.pickupTimer -= dt;
    const isSolo = this.mode === 'solo';
    if (this.pickupTimer <= 0 && this.apples.length < (isSolo ? 4 : 3) && this.winner === -1) {
      if (isSolo) {
        this.pickupTimer = getSoloPickupInterval(this.wave);
      } else {
        this.pickupTimer = 4.0 + Math.random() * 1.8;
      }
      const r = Math.random();
      const type = isSolo
        ? rollSoloPickupType(r)
        : r < 0.3
          ? 'red_apple'
          : r < 0.56
            ? 'green_apple'
            : r < 0.72
              ? 'gold_apple'
              : r < 0.82
                ? 'wing_apple'
                : 'bomb';

      const x = this._pickPickupSpawnX(type);
      const gScale = type === 'wing_apple' ? 0.078 : 0.085 + Math.random() * 0.04;
      this.apples.push({
        id: this.nextPickupId++,
        type,
        x,
        y: -24,
        vx: (Math.random() - 0.5) * 34,
        vy: 14 + Math.random() * 18,
        ay: PICKUP_WORLD_GRAVITY * gScale,
        lr: 1,
      });
    }

    const plats = this.wavePlatforms || this.arena.platforms;
    for (let i = this.apples.length - 1; i >= 0; i--) {
      const ap = this.apples[i];
      ap.vy += ap.ay * dt;
      ap.x += ap.vx * dt;
      ap.y += ap.vy * dt;

      // Collide falling pickups with floating stone slabs
      let detonated = false;
      for (const plat of plats) {
        if (plat.kind === 'wall' || plat.isParapet) continue;
        const left = plat.x - plat.w * 0.5;
        const right = plat.x + plat.w * 0.5;
        const top = plat.y - plat.h * 0.5;
        const bottom = plat.y + plat.h * 0.5;
        const cx = clamp(ap.x, left, right);
        const cy = clamp(ap.y, top, bottom);
        const dx = ap.x - cx;
        const dy = ap.y - cy;
        if (dx * dx + dy * dy < PICKUP_RADIUS * PICKUP_RADIUS) {
          if (ap.type === 'bomb') {
            this.apples.splice(i, 1);
            this._triggerExplosion(ap.x, ap.y, BOMB_EXPLOSION_RADIUS, BOMB_MAX_DMG, BOMB_MAX_FORCE, 0, { upForce: -0.018, stunMax: 0.5, ownerId: ap.ownerId });
            detonated = true;
            break;
          }
          // Gentle bounce & roll outward off the stone surface toward the abyss
          if (ap.y <= top + 8) {
            ap.y = top - PICKUP_RADIUS;
            ap.vy = -Math.max(40, Math.abs(ap.vy) * 0.42);
            const pushDir = ap.x >= plat.x ? 1 : -1;
            ap.vx = pushDir * Math.max(42, Math.abs(ap.vx) + 18);
          } else {
            ap.vx = -ap.vx * 0.6;
            ap.x += Math.sign(dx || (ap.x >= plat.x ? 1 : -1)) * 4;
          }
        }
      }
      if (detonated) continue;

      if (ap.y > ABYSS_Y + 30 || ap.x < -80 || ap.x > WORLD_W + 80) {
        this.apples.splice(i, 1);
      }
    }

    if (this.winner === -1) {
      for (const arrow of this.flyingArrows) {
        if (arrow.removed) continue;
        for (let i = this.apples.length - 1; i >= 0; i--) {
          const ap = this.apples[i];
          const d = distPointToSegment(
            ap.x,
            ap.y,
            arrow.prevX,
            arrow.prevY,
            arrow.body.position.x,
            arrow.body.position.y
          );
          if (d <= 24) {
            this.apples.splice(i, 1);
            if (ap.type === 'bomb') {
              this._removeFlyingArrow(arrow);
              this._triggerExplosion(ap.x, ap.y, BOMB_EXPLOSION_RADIUS, BOMB_MAX_DMG, BOMB_MAX_FORCE, 0, { upForce: -0.018, stunMax: 0.5, ownerId: ap.ownerId });
              break;
            }
            const owner = this._getArcherById(arrow.ownerId);
            let healAmt = 0;
            let stamAmt = 0;
            let gotExtraLife = false;
            let goldAmt = 0;
            if (owner && owner.alive) {
              if (isSolo && owner.id === 0) {
                if (ap.type === 'red_apple') {
                  healAmt = calcSoloAppleHeal(owner.stats.maxHp);
                  owner.hp = Math.min(owner.stats.maxHp, Math.round((owner.hp + healAmt) * 10) / 10);
                } else if (ap.type === 'green_apple') {
                  stamAmt = SOLO_GREEN_STAMINA;
                  owner.stamina = Math.min(owner.stats.maxStamina, Math.round((owner.stamina + stamAmt) * 10) / 10);
                } else if (ap.type === 'gold_apple') {
                  healAmt = calcSoloAppleHeal(owner.stats.maxHp);
                  stamAmt = SOLO_GREEN_STAMINA;
                  goldAmt = SOLO_GOLD_APPLE_GOLD;
                  owner.hp = Math.min(owner.stats.maxHp, Math.round((owner.hp + healAmt) * 10) / 10);
                  owner.stamina = Math.min(owner.stats.maxStamina, Math.round((owner.stamina + stamAmt) * 10) / 10);
                } else if (ap.type === 'wing_apple') {
                  healAmt = SOLO_WING_HP;
                  stamAmt = SOLO_WING_STAMINA;
                  goldAmt = SOLO_WING_GOLD;
                  owner.hp = Math.min(owner.stats.maxHp, Math.round((owner.hp + healAmt) * 10) / 10);
                  owner.stamina = Math.min(owner.stats.maxStamina, Math.round((owner.stamina + stamAmt) * 10) / 10);
                  owner.exhaustedLock = 0;
                  if ((owner.extraLives || 0) < MAX_EXTRA_LIVES) {
                    owner.extraLives = (owner.extraLives || 0) + 1;
                    this.playerExtraLives = owner.extraLives;
                    gotExtraLife = true;
                  }
                }
              } else {
                // PvP (and enemy hits) keep exact baseline apple values
                if (ap.type === 'red_apple') {
                  healAmt = 30;
                  owner.hp = Math.min(owner.stats.maxHp, Math.round((owner.hp + 30) * 10) / 10);
                } else if (ap.type === 'green_apple') {
                  stamAmt = 30;
                  owner.stamina = Math.min(owner.stats.maxStamina, Math.round((owner.stamina + 30) * 10) / 10);
                } else if (ap.type === 'gold_apple') {
                  healAmt = 30;
                  stamAmt = 30;
                  goldAmt = 10;
                  owner.hp = Math.min(owner.stats.maxHp, Math.round((owner.hp + 30) * 10) / 10);
                  owner.stamina = Math.min(owner.stats.maxStamina, Math.round((owner.stamina + 30) * 10) / 10);
                } else if (ap.type === 'wing_apple') {
                  healAmt = 60;
                  stamAmt = owner.stats.maxStamina;
                  goldAmt = 10;
                  owner.hp = Math.min(owner.stats.maxHp, Math.round((owner.hp + 60) * 10) / 10);
                  owner.stamina = owner.stats.maxStamina;
                  owner.exhaustedLock = 0;
                }
              }
            }
            this.events.push({
              e: 'apple',
              p: arrow.ownerId,
              kind: ap.type,
              heal: healAmt,
              stam: stamAmt,
              extraLife: gotExtraLife,
              lives: owner?.id === 0 ? (owner.extraLives || 0) : 0,
              x: Math.round(ap.x),
              y: Math.round(ap.y),
            });
            if (goldAmt > 0 && (!isSolo || arrow.ownerId === 0)) {
              const finalGold = isSolo && this.soloPreset === 'baby'
                ? Math.round(goldAmt * BABY_GOLD_MULT)
                : goldAmt;
              this.events.push({
                e: 'gold_gain',
                p: arrow.ownerId,
                amt: finalGold,
                reason: ap.type,
                x: Math.round(ap.x),
                y: Math.round(Math.min(ap.y, WORLD_H - 70)),
              });
            }
          }
        }
      }
    }
  }

  _updateAI(dt) {
    const foe = this._getArcherById(0);
    if (!foe) return;

    for (const me of this.archers) {
      if (me.id === 0 || me.removed) continue;
      const ai = this.aiById.get(me.id);
      if (!ai) continue;

      if (!me.alive || this.winner !== -1) {
        ai.sniperLockTimer = 0;
        ai.sniperLockStarted = false;
        ai.chargeGlow = 0;
        this.setInput(me.id, { crouch: false, aim: false, ang: Math.PI, pwr: 0 });
        continue;
      }

      // Boss #5 Pyro Fiend: every 6s summon 2 extra accelerating aerial bombs
      if (me.bossKey === 'pyro' && me.bossSpec?.bombSummonInterval > 0) {
        ai.bombSummonTimer -= dt;
        if (ai.bombSummonTimer <= 0) {
          ai.bombSummonTimer = me.bossSpec.bombSummonInterval;
          const bx1 = 220 + Math.random() * 300;
          const bx2 = 560 + Math.random() * 320;
          this._spawnAerialBomb(bx1, me.id);
          this._spawnAerialBomb(bx2, me.id);
          this.events.push({
            e: 'boss_summon',
            bossKey: 'pyro',
            x: Math.round(me.parts.torso.position.x),
            y: Math.round(me.parts.torso.position.y - 38 * me.scale),
          });
        }
      }

      ai.dodgeCd = Math.max(0, ai.dodgeCd - dt);
      ai.jumpDodgeCd = Math.max(0, (ai.jumpDodgeCd || 0) - dt);
      ai.crouchTimer = Math.max(0, ai.crouchTimer - dt);

      // Get-up scramble if knocked down
      if (Math.abs(wrapAngle(me.parts.torso.angle)) > 0.85 && me.jumpCd <= 0 && me.stamina >= JUMP_COST) {
        this.jump(me.id);
      }

      // Reactive dodge: crouch under high shots or jump vertically over incoming arrows
      if (ai.dodgeCd <= 0 && me.bossKey !== 'bulwark' && me.bossKey !== 'sniper') {
        for (const arrow of this.flyingArrows) {
          if (arrow.removed || arrow.ownerId !== 0) continue;
          if (arrow.body.velocity.x > 3.5) {
            const dx = me.parts.torso.position.x - arrow.body.position.x;
            const dy = Math.abs(me.parts.torso.position.y - arrow.body.position.y);
            if (dx > 0 && dx < 290 && dy < 115 * me.scale) {
              const isEarlyMinion = !me.isBoss && this.wave <= 3;
              if (arrow.body.position.y < me.parts.torso.position.y - 8 * me.scale && Math.random() < (isEarlyMinion ? 0.45 : 0.55)) {
                ai.crouchTimer = 0.5;
                ai.dodgeCd = isEarlyMinion ? 1.1 : 0.9;
              } else if (isEarlyMinion) {
                if (ai.jumpDodgeCd <= 0 && me.stamina >= JUMP_COST + 18) {
                  const jumpChance = this.wave === 1 ? 0.16 : this.wave === 2 ? 0.24 : 0.32;
                  if (Math.random() < jumpChance) {
                    this.jump(me.id);
                    ai.jumpDodgeCd = 3.5 + Math.random() * 1.5;
                  }
                  ai.dodgeCd = 1.2;
                } else {
                  ai.dodgeCd = 0.9;
                }
              } else if (me.stamina >= JUMP_COST + 18) {
                this.jump(me.id);
                ai.dodgeCd = me.isBoss ? 1.35 : 1.05;
              }
              break;
            }
          }
        }
      }

      // Edge protection: hop upward near platform edge (never walk sideways)
      const px = me.parts.torso.position.x;
      const py = me.parts.torso.position.y;
      const plat = this._findPlatformNear(px, py + 84 * me.scale) || ai.homePlatform;
      if (plat && Math.abs(px - plat.x) > plat.w * 0.37 && me.jumpCd <= 0 && me.stamina >= JUMP_COST + 10) {
        this.jump(me.id);
      }

      const crouch = ai.crouchTimer > 0 && me.bossKey !== 'bulwark';

      // Fallback to light default arrow when stamina is below 45 for non-boss minions
      if (!me.isBoss && me.stamina < 45 && me.arrowType !== 'default') {
        me.arrowType = 'default';
      }

      const restFloor = me.isBoss ? 18 : me.arrowType === 'default' ? 24 : 45;
      if (me.interruptTimer > 0 || me.exhaustedLock > 0 || me.nockCooldown > 0 || (ai.phase === 'think' && me.stamina < restFloor)) {
        if ((ai.phase === 'draw' || ai.phase === 'lock') && (me.exhaustedLock > 0 || me.interruptTimer > 0)) {
          ai.phase = 'think';
          ai.timer = 0.55;
          ai.sniperLockTimer = 0;
          ai.sniperLockStarted = false;
          ai.chargeGlow = 0;
        }
        this.setInput(me.id, { crouch, aim: false, ang: ai.aimAngle, pwr: 0 });
        continue;
      }

      const getReloadTime = () => {
        if (me.isBoss && me.bossSpec) {
          return me.bossSpec.reloadMin + Math.random() * Math.max(0.05, me.bossSpec.reloadMax - me.bossSpec.reloadMin);
        }
        return Math.max(0.42, 0.88 - this.wave * 0.022) + Math.random() * 0.5;
      };

      if (ai.phase === 'think') {
        ai.chargeGlow = 0;
        ai.sniperLockTimer = 0;
        ai.sniperLockStarted = false;
        ai.timer -= dt;
        this.setInput(me.id, { crouch, aim: false, ang: ai.aimAngle, pwr: 0 });
        if (ai.timer <= 0) {
          let target = null;
          if (!me.isBoss && me.hp < me.stats.maxHp * 0.55) {
            const healAp = this.apples.find((a) => a.type !== 'bomb' && a.y > 0 && a.y < 520);
            if (healAp && Math.random() < 0.35) {
              target = { x: healAp.x, y: healAp.y };
            }
          }
          if (!target) {
            const aimHead = Math.random() < (me.bossKey === 'sniper' ? 0.55 : me.isBoss ? 0.42 : 0.30);
            target = {
              x: foe.parts.torso.position.x,
              y: aimHead ? foe.parts.head.position.y : foe.parts.torso.position.y - 6,
            };
          }

          const s = this._shoulderPos(me);
          const dx = target.x - s.x;
          const dy = target.y - s.y;
          const dist = Math.abs(dx);
          const power = me.bossKey === 'siege'
            ? 0.96
            : me.bossKey === 'sniper'
              ? 0.92
              : clamp(0.65 + (dist - 480) / 1600 + (Math.random() - 0.5) * 0.14, 0.65, 0.95);
          const spdBossMult = me.bossKey === 'sniper' ? 1.32 : 1.0;
          const spd = arrowSpeedFromPower(power, me.arrowType, false) * spdBossMult * (me.equipment.longbow ? 1.08 : 1);
          const flightTicks = dist / Math.max(6, spd * 0.88);
          const gDrop = 0.5 * GRAVITY_Y * GRAVITY_SCALE * DT_MS * DT_MS * flightTicks * flightTicks;
          const spread = me.aimErrorRad ?? (clamp(13.0 - 0.5 * (this.wave - 1), 3.5, 13.0) * Math.PI) / 180;

          ai.aimAngle = Math.atan2(dy - gDrop * (me.bossKey === 'siege' ? 0.65 : 0.82), dx) + (Math.random() - 0.5) * spread * 2;
          ai.targetPower = power;
          ai.phase = 'draw';
        }
      } else if (ai.phase === 'lock') {
        // Boss #3 High-Tower Sniper 0.70s crimson laser lock telegraph before firing!
        ai.sniperLockTimer = Math.max(0, ai.sniperLockTimer - dt);
        const lockTotal = me.bossSpec?.lockDuration || 0.70;
        const freezeTime = me.bossSpec?.lockFreezeTime || 0.48;
        if (ai.sniperLockTimer > freezeTime) {
          // Track player gently in the first ~0.22s, then freeze angle so player can crouch/jump dodge
          const s = this._shoulderPos(me);
          const dx = foe.parts.torso.position.x - s.x;
          const dy = foe.parts.head.position.y - s.y;
          ai.sniperLockedAngle = Math.atan2(dy - 14, dx);
        }
        ai.aimAngle = ai.sniperLockedAngle;
        this.setInput(me.id, { crouch: false, aim: true, ang: ai.aimAngle, pwr: ai.targetPower });
        if (ai.sniperLockTimer <= 0) {
          this.shoot(me.id, ai.sniperLockedAngle, false);
          ai.phase = 'think';
          ai.timer = getReloadTime();
          ai.sniperLockStarted = false;
        }
        void lockTotal;
      } else {
        // Normal draw phase
        this.setInput(me.id, { crouch, aim: true, ang: ai.aimAngle, pwr: ai.targetPower });
        if (me.bossKey === 'siege') {
          ai.chargeGlow = clamp((me.draw - 0.58) / 0.38, 0, 1);
        }
        const arrowDef = getArrowDef(me.arrowType);
        const estCost = (arrowDef.shotCost ?? 5.5) * (1 + 0.35 * Math.min(RAPID_MAX_STACK, me.rapidStack));

        if (me.draw >= ai.targetPower - 0.01 || (!me.isBoss && me.draw >= MIN_DRAW && me.stamina < estCost * 0.55)) {
          if (me.bossKey === 'sniper' && !ai.sniperLockStarted) {
            ai.sniperLockStarted = true;
            ai.sniperLockTimer = me.bossSpec?.lockDuration || 0.70;
            ai.sniperLockedAngle = ai.aimAngle;
            ai.phase = 'lock';
            const s = this._shoulderPos(me);
            this.events.push({
              e: 'sniper_lock',
              p: me.id,
              x: Math.round(s.x),
              y: Math.round(s.y),
            });
          } else {
            this.shoot(me.id, me.aimAngle, false);
            ai.phase = 'think';
            ai.timer = getReloadTime();
            ai.chargeGlow = 0;
          }
        }
      }
    }
  }

  cleanupWorld(dt) {
    // 1. Cap stuck arrows strictly at MAX_STUCK_ARROWS (25)
    this._enforceStuckArrowCap();

    // 2. Fade & purge dead enemy ragdolls after 2.5s (bodies + joints + shield + stuck arrows + balloons)
    for (let i = this.archers.length - 1; i >= 0; i--) {
      const a = this.archers[i];
      if (a.id === 0 || a.alive || this.mode !== 'solo') continue;

      a.deathTimer = (a.deathTimer || 0) + dt;
      if (a.deathTimer >= DEAD_CORPSE_FADE_START) {
        const t = (a.deathTimer - DEAD_CORPSE_FADE_START) / (DEAD_CORPSE_LIFETIME - DEAD_CORPSE_FADE_START);
        a.fadeAlpha = clamp(1 - t, 0, 1);
      }

      if (a.deathTimer >= DEAD_CORPSE_LIFETIME) {
        a.removed = true;
        if (a.shieldBody) {
          this._removeBossShield(a);
        }
        if (Array.isArray(a.constraints)) {
          for (const c of a.constraints) {
            this.M.Composite.remove(this.engine.world, c);
          }
          a.constraints = [];
        }
        for (const b of a.bodyList) {
          this.partByBodyId.delete(b.id);
          this.M.Composite.remove(this.engine.world, b);
        }
        this.stuckArrows = this.stuckArrows.filter((s) => s.targetArcherId !== a.id);
        this.balloons = this.balloons.filter((bl) => bl.archerId !== a.id);
        this.archerById.delete(a.id);
        this.inputsById.delete(a.id);
        this.aiById.delete(a.id);
        this.archers.splice(i, 1);
      }
    }

    // 3. Progressive wave spawning from enemyQueue onto open perches
    if (this.mode === 'solo' && this.winner === -1 && this.enemyQueue.length > 0) {
      const aliveEnemies = this.archers.filter((a) => a.id !== 0 && a.alive).length;
      if (aliveEnemies < this.waveMaxConcurrent) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = ENEMY_RESPAWN_DELAY;
          this._spawnNextSoloEnemy();
        }
      }
    }
  }

  _clampVelocities() {
    const { Body } = this.M;
    const clampBody = (b, maxV, maxW) => {
      let vx = Number.isFinite(b.velocity.x) ? b.velocity.x : 0;
      let vy = Number.isFinite(b.velocity.y) ? b.velocity.y : 0;
      const cvx = clamp(vx, -maxV, maxV);
      const cvy = clamp(vy, -maxV, maxV);
      if (cvx !== b.velocity.x || cvy !== b.velocity.y) {
        Body.setVelocity(b, { x: cvx, y: cvy });
      }
      const w = Number.isFinite(b.angularVelocity) ? b.angularVelocity : 0;
      const cw = clamp(w, -maxW, maxW);
      if (cw !== b.angularVelocity) {
        Body.setAngularVelocity(b, cw);
      }
    };

    for (const a of this.archers) {
      for (const b of a.bodyList) {
        clampBody(b, MAX_LINEAR_VEL, MAX_ANGULAR_VEL);
      }
    }
    for (const h of this.droppedHelmets) {
      clampBody(h.body, MAX_LINEAR_VEL, MAX_ANGULAR_VEL);
    }
    for (const arrow of this.flyingArrows) {
      if (arrow.removed) continue;
      clampBody(arrow.body, 30, MAX_ANGULAR_VEL);
    }
  }

  step(useAI = false) {
    const realDt = FIXED_DT;
    this.tick += 1;

    // Hitstop freeze: decrement with real DT while skipping Matter.Engine.update
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - realDt);
      return;
    }

    // Slow-Mo time dilation: engine steps at FIXED_DT * 0.25 during slow-mo.
    this._inStep = true;
    try {
      if (this.slowMoTimer > 0) {
        this.slowMoTimer = Math.max(0, this.slowMoTimer - realDt);
        this.slowMoFactor = this.slowMoTimer > 0 ? 0.25 : 1;
      } else {
        this.slowMoFactor = 1;
      }

      const simMs = FIXED_DT * 1000 * this.slowMoFactor;
      const dt = FIXED_DT * this.slowMoFactor;
      this.time += dt;

      if (useAI) this._updateAI(dt);

      for (const a of this.archers) {
        if (a.removed) continue;
        const inp = this.inputsById.get(a.id) || { crouch: false, aim: false, ang: a.aimAngle, pwr: 0 };
        this._updateArcherState(a, inp, dt);
      }

      for (const arrow of this.flyingArrows) {
        if (arrow.removed) continue;
        arrow.prevX = arrow.body.position.x;
        arrow.prevY = arrow.body.position.y;
        if (arrow.type !== 'axe' && !arrow.deflected) {
          const { x: vx, y: vy } = arrow.body.velocity;
          if (vx * vx + vy * vy > 0.08) {
            this.M.Body.setAngle(arrow.body, Math.atan2(vy, vx));
          }
        }
      }

      this._updateBalloons(dt);
      this._clampVelocities();
      this.M.Engine.update(this.engine, simMs);
      this._updateSpecialFlyingArrows(dt);
      this._updateStuckArrows(dt);
      this._updateMiniCrackers(dt);
      this._updatePickups(dt);
      this.cleanupWorld(dt);

      // Cleanup flying arrows outside invisible outer screen edges / abyss / timeout
      for (let i = this.flyingArrows.length - 1; i >= 0; i--) {
        const arrow = this.flyingArrows[i];
        arrow.life += dt;
        const { x, y } = arrow.body.position;
        if (
          arrow.removed ||
          arrow.life > 6.5 ||
          y > ABYSS_Y + 90 ||
          x < -120 ||
          x > WORLD_W + 120 ||
          !Number.isFinite(x) ||
          !Number.isFinite(y)
        ) {
          this._removeFlyingArrow(arrow);
          this.flyingArrows.splice(i, 1);
        }
      }

      // Cleanup dropped helmets fallen into abyss
      for (let i = this.droppedHelmets.length - 1; i >= 0; i--) {
        const h = this.droppedHelmets[i];
        if (h.body.position.y > ABYSS_Y + 120 || h.body.position.x < -160 || h.body.position.x > WORLD_W + 160) {
          this.M.Composite.remove(this.engine.world, h.body);
          this.droppedHelmets.splice(i, 1);
        }
      }

      // Ring-out / abyss check (Solo P1 revive rescue check inside _applyDamage)
      if (this.winner === -1) {
        for (const a of this.archers) {
          if (a.alive && !a.removed && a.parts.torso.position.y > ABYSS_Y) {
            if (a.id === 0 && this.mode === 'solo' && (a.extraLives || 0) > 0) {
              this._triggerRevive(a);
            } else {
              this._applyDamage(a, 999, a.parts.torso.position.x, WORLD_H - 20, 'cliff', { deferWinCheck: this.mode === 'pvp' });
            }
          }
        }
      }

      if (this.mode === 'pvp' && this.winner === -1) {
        this._resolveDeferredPvpOutcome();
      }
    } finally {
      this._inStep = false;
    }
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  getSnapshot(events = []) {
    const lasers = [];
    let bossSummary = null;

    if (this.mode === 'solo') {
      for (const a of this.archers) {
        if (a.removed) continue;
        if (a.isBoss && a.alive) {
          bossSummary = {
            k: a.bossKey,
            n: a.bossSpec?.zhName || 'BOSS',
            hp: r1(a.hp),
            mh: r1(a.stats.maxHp),
            sh: Math.round(a.shieldHp || 0),
            ms: Math.round(a.shieldMaxHp || 0),
            ac: a.bossSpec?.accent || '#f59e0b',
          };
        }
        const ai = this.aiById.get(a.id);
        if (ai && ai.phase === 'lock' && ai.sniperLockTimer > 0 && a.alive) {
          const s = this._shoulderPos(a);
          const ang = ai.sniperLockedAngle;
          const lockTotal = a.bossSpec?.lockDuration || 0.70;
          lasers.push([
            Math.round(s.x),
            Math.round(s.y),
            Math.round(s.x + Math.cos(ang) * 1450),
            Math.round(s.y + Math.sin(ang) * 1450),
            r2(clamp(1 - ai.sniperLockTimer / lockTotal, 0, 1)),
          ]);
        }
      }
    }

    const aliveEnemies = this.archers.filter((a) => a.id !== 0 && a.alive).length;
    const balloonCounts = new Map();
    for (const bl of this.balloons) {
      if (bl.archerId >= 0) {
        balloonCounts.set(bl.archerId, (balloonCounts.get(bl.archerId) || 0) + 1);
      }
    }

    return {
      t: 'st',
      k: this.tick,
      md: this.mode,
      sp: this.mode === 'solo' ? this.soloPreset : null,
      ai: this.arenaIndex,
      m: this.mapId,
      rd: this.round,
      wv: this.wave,
      kl: this.kills,
      bk: this.bossesKilled,
      bs: this.bossActive ? 1 : 0,
      bi: bossSummary,
      qe: this.enemyQueue ? this.enemyQueue.length : 0,
      rm: aliveEnemies + (this.enemyQueue ? this.enemyQueue.length : 0),
      tm: this.waveTotalEnemies || 1,
      ul: this.unlockedSlots,
      sc: [this.scores[0], this.scores[1]],
      p1Score: this.scores[0],
      p2Score: this.scores[1],
      w: this.winner,
      winnerSide: this.winnerSide,
      mw: this.matchWinner,
      matchWinnerSide: this.matchWinnerSide,
      wr: this.winReason,
      sl: r2(this.slowMoFactor),
      pl: this.mode === 'solo' ? this.wavePlatforms : null,
      xp: this.extraPlatforms || [],
      ls: lasers,
      ck: this.miniCrackers.map((ck) => [ck.id, r1(ck.x), r1(ck.y), r2(clamp(ck.fuse / ck.fuseMax, 0, 1))]),
      p: this.archers.map((a) => {
        const ai = this.aiById?.get(a.id);
        return {
          id: a.id,
          hp: r1(a.hp),
          mh: r1(a.stats.maxHp),
          st: r1(a.stamina),
          ms: r1(a.stats.maxStamina),
          al: a.alive ? 1 : 0,
          f: a.facing,
          am: a.aiming ? 1 : 0,
          ag: r2(a.aimAngle),
          pw: r2(a.draw),
          rs: a.rapidStack,
          nc: a.nockCooldown > 0 ? 1 : 0,
          mdr: this._isBabyP1(a) ? BABY_MIN_DRAW : MIN_DRAW,
          at: a.arrowType,
          hl: a.helmet,
          gd: Math.floor(a.gold || 0),
          lv: a.id === 0 ? (a.extraLives || 0) : 0,
          iv: (a.invulnTimer || 0) > 0 ? 1 : 0,
          fa: r2(a.fadeAlpha ?? 1),
          cg: ai ? r2(ai.chargeGlow || 0) : 0,
          bk: a.bossKey || '',
          sb: a.shieldBody && a.shieldHp > 0
            ? [
                r1(a.shieldBody.position.x),
                r1(a.shieldBody.position.y),
                r2(a.shieldBody.angle),
                r1(a.shieldW || 14),
                r1(a.shieldH || 66),
                r2(clamp(a.shieldHp / Math.max(1, a.shieldMaxHp), 0, 1)),
              ]
            : null,
          eq: [
            a.helmet,
            a.equipment.chestplate ? 1 : 0,
            Math.round(a.chestplateHp || 0),
            a.equipment.boots ? 1 : 0,
            a.equipment.bracers ? 1 : 0,
            a.equipment.longbow ? 1 : 0,
            a.equipment.buckler ? 1 : 0,
            Math.round(a.bucklerHp || 0),
            a.equipment.greaves ? 1 : 0,
            a.equipment.cloak ? 1 : 0,
            a.equipment.visor ? 1 : 0,
          ],
          sc: r2(a.scale),
          bo: a.isBoss ? 1 : 0,
          bc: balloonCounts.get(a.id) || 0,
          bn: a.burnTimer > 0 ? 1 : 0,
          ps: a.poisonTimer > 0 ? 1 : 0,
          el: a.electroTimer > 0 ? 1 : 0,
          ex: a.exhaustedLock > 0 ? 1 : 0,
          cr: a.crouching ? 1 : 0,
          tr: r2(a.tremor),
          b: PART_NAMES.map((n) => [
            r1(a.parts[n].position.x),
            r1(a.parts[n].position.y),
            r2(a.parts[n].angle),
          ]),
        };
      }),
      ar: this.flyingArrows.map((arrow) => [
        arrow.id,
        r1(arrow.body.position.x),
        r1(arrow.body.position.y),
        r2(arrow.body.angle),
        arrow.type,
        arrow.ownerId,
        r2(arrow.spin),
        r2(arrow.visualScale || 1),
      ]),
      sa: this.stuckArrows.map((s) => {
        const [wx, wy, wa] = bodyToWorldOffset(s.targetBody, s.localX, s.localY, s.localAngle);
        return [s.id, r1(wx), r1(wy), r2(wa), s.type, r2(s.fuseRatio), r2(s.activeTimer), r2(s.visualScale || 1)];
      }),
      hl: this.droppedHelmets.map((h) => [
        h.id,
        r1(h.body.position.x),
        r1(h.body.position.y),
        r2(h.body.angle),
        r2(h.scale),
        h.ownerId,
      ]),
      bl: this.balloons.map((bl) => {
        const [ax, ay] = bodyToWorldOffset(bl.targetBody, bl.localX, bl.localY, 0);
        return [bl.id, r1(bl.x), r1(bl.y), r1(ax), r1(ay), bl.ci, bl.r];
      }),
      ap: this.apples.map((ap) => [ap.id, r1(ap.x), r1(ap.y), ap.type, r2(ap.lr)]),
      ev: events,
    };
  }
}
