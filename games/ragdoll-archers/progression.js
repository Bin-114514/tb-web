// Single-player endless mode progression: wave scaling, concurrent enemy cap,
// pickup rebalance, slot unlocks, field bandages, extra lives, and permanent stat tree.
// Pure ES module (zero DOM/Matter dependencies).

import {
  MAX_HP,
  MAX_STAMINA,
  STAMINA_REGEN_RATE,
  BASE_PULL_RATE,
  ARROWS,
  DEFAULT_LOADOUT,
} from './arrows.js';

export const SOLO_GREEN_STAMINA = 35;
export const SOLO_GOLD_APPLE_GOLD = 15;
export const SOLO_WING_HP = 80;
export const SOLO_WING_STAMINA = 80;
export const SOLO_WING_GOLD = 30;
export const MAX_EXTRA_LIVES = 2;

export const SOLO_PRESETS = ['standard', 'baby'];
export const BABY_BASE_PULL_RATE = 2.6;
export const BABY_MIN_DRAW = 0.14;
export const BABY_NOCK_COOLDOWN = 0.10;
export const BABY_COST_MULT = 0.45;
export const BABY_REGEN_MULT = 1.6;
export const BABY_GOLD_MULT = 2.0;
export const BABY_ENEMY_DMG_MULT = 0.70;
export const BABY_ENEMY_HEADSHOT_CAP = 1.20;
export const STANDARD_MINION_HEADSHOT_CAP = 1.40;
export const STANDARD_BOSS_HEADSHOT_CAP = 1.55;

export const SOLO_START_UNLOCKED_SLOTS = 3;
export const SLOT_UNLOCK_COSTS = [100, 200, 350]; // indices 3, 4, 5 (slots 4, 5, 6)

export const UPGRADE_ORDER = [
  'maxHp',
  'maxStamina',
  'staminaRegen',
  'pullSpeed',
  'bowDamage',
];

export const UPGRADE_DEFS = {
  maxHp: {
    id: 'maxHp',
    zhName: '生命上限',
    enName: 'Max HP',
    baseCost: 60,
    rate: 1.42,
    maxLv: 12,
    perLv: 25,
    color: '#f87171',
    desc: '每级 +25 最大生命，购买时同步回复 +25 HP',
  },
  maxStamina: {
    id: 'maxStamina',
    zhName: '体力上限',
    enName: 'Max Stamina',
    baseCost: 60,
    rate: 1.40,
    maxLv: 10,
    perLv: 20,
    color: '#38bdf8',
    desc: '每级 +20 最大体力（100 → 300）',
  },
  staminaRegen: {
    id: 'staminaRegen',
    zhName: '体力回复',
    enName: 'Stamina Regen',
    baseCost: 75,
    rate: 1.45,
    maxLv: 8,
    perLvPct: 12,
    color: '#4ade80',
    desc: '每级 +12% 基础体力回复速度',
  },
  pullSpeed: {
    id: 'pullSpeed',
    zhName: '拉弓速度',
    enName: 'Pull Speed',
    baseCost: 80,
    rate: 1.48,
    maxLv: 8,
    perLvPct: 10,
    color: '#facc15',
    desc: '每级 +10% 基础拉弓速度',
  },
  bowDamage: {
    id: 'bowDamage',
    zhName: '基础伤害',
    enName: 'Bow Damage',
    baseCost: 90,
    rate: 1.48,
    maxLv: 10,
    perLvPct: 8,
    color: '#fb923c',
    desc: '每级 +8% 全箭基础伤害倍率',
  },
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function r1(n) {
  return Math.round(n * 10) / 10;
}

function r2(n) {
  return Math.round(n * 100) / 100;
}

// --- Solo Pickup Rebalance ---

export function getSoloPickupInterval(wave = 1) {
  const w = Math.max(1, Number(wave) || 1);
  return r1(8.9 - 0.1 * Math.min(24, w - 1));
}

export function rollSoloPickupType(rand = Math.random()) {
  if (rand < 0.38) return 'red_apple';
  if (rand < 0.69) return 'green_apple';
  if (rand < 0.85) return 'gold_apple';
  if (rand < 0.95) return 'bomb';
  return 'wing_apple';
}

export function calcSoloAppleHeal(maxHp = MAX_HP) {
  const mh = Math.max(MAX_HP, Number(maxHp) || MAX_HP);
  return Math.round(30 + 0.08 * (mh - MAX_HP));
}

// --- Wave Curve & Enemy Spawning ---

export function isBossWaveNumber(wave) {
  const w = Math.floor(Number(wave) || 1);
  return w >= 5 && w % 5 === 0;
}

export function getMaxConcurrentEnemies(wave = 1) {
  const w = Math.max(1, Math.floor(Number(wave) || 1));
  if (w <= 1) return 1;
  if (w <= 3) return 2;
  if (w <= 9) return 3;
  return 4;
}

export function getMinionKillGold(wave = 1) {
  return 30 + Math.max(1, Math.floor(Number(wave) || 1)) * 2;
}

export function getBossKillGold(wave = 5) {
  const tier = Math.max(1, Math.floor((Number(wave) || 5) / 5));
  return 140 + 55 * tier;
}

export function getWaveConfig(wave = 1) {
  const w = Math.max(1, Math.floor(Number(wave) || 1));
  const isBossWave = isBossWaveNumber(w);
  const damageMult =
    w === 1 ? 0.78
      : w === 2 ? 0.88
        : w === 3 ? 0.96
          : r2(1.05 + 0.038 * (w - 4));
  const aimErrorDeg = r1(Math.max(3.5, 13.0 - 0.5 * (w - 1)));
  const aimErrorRad = (aimErrorDeg * Math.PI) / 180;
  const minionHp =
    w === 1 ? 80
      : w === 2 ? 95
        : w === 3 ? 110
          : w <= 15 ? 85 + 10 * w
            : 235 + 8 * (w - 15);
  const maxConcurrent = getMaxConcurrentEnemies(w);

  let minionCount = 0;
  if (isBossWave) {
    if (w === 5) minionCount = 1;
    else if (w <= 25) minionCount = 2;
    else minionCount = 3;
  } else if (w === 1) {
    minionCount = 1;
  } else if (w === 2) {
    minionCount = 2;
  } else if (w <= 4) {
    minionCount = 3;
  } else if (w <= 7) {
    minionCount = 4;
  } else if (w <= 12) {
    minionCount = 5;
  } else if (w <= 17) {
    minionCount = 6;
  } else if (w <= 22) {
    minionCount = 7;
  } else if (w <= 24) {
    minionCount = 8;
  } else {
    minionCount = Math.min(12, 8 + Math.floor((w - 25) / 3));
  }

  return {
    wave: w,
    isBossWave,
    damageMult,
    aimErrorDeg,
    aimErrorRad,
    minionHp,
    maxConcurrent,
    minionCount,
    totalEnemies: minionCount + (isBossWave ? 1 : 0),
    killGold: getMinionKillGold(w),
    bossGold: isBossWave ? getBossKillGold(w) : 0,
  };
}

export function getMinionArrowPool(wave = 1) {
  const w = Math.max(1, Math.floor(Number(wave) || 1));
  if (w === 1) return ['default'];
  if (w === 2) return ['default', 'poison'];
  if (w <= 7) return ['default', 'poison', 'balloon'];
  if (w <= 14) return ['default', 'poison', 'balloon', 'electro', 'vampire', 'magnet'];
  if (w <= 19) return ['default', 'poison', 'balloon', 'electro', 'vampire', 'magnet', 'shot', 'tnt'];
  return ['default', 'poison', 'balloon', 'electro', 'vampire', 'magnet', 'shot', 'tnt', 'axe', 'chainsaw', 'mace', 'laser'];
}

export function pickMinionArrow(wave = 1, rand = Math.random) {
  const w = Math.max(1, Math.floor(Number(wave) || 1));
  if (w === 1) return 'default';
  if (w === 2) return rand() < 0.12 ? 'poison' : 'default';
  const pool = getMinionArrowPool(w).filter((id) => id !== 'default');
  const specialChance = w <= 7
    ? 0.22 + (w - 3) * 0.04
    : w <= 14
      ? 0.42 + (w - 8) * 0.03
      : w <= 19
        ? 0.62
        : 0.72;
  if (rand() >= specialChance || pool.length === 0) return 'default';
  return pool[Math.floor(rand() * pool.length)] || 'default';
}

export function rollMinionSpec(wave = 1, rand = Math.random) {
  const w = Math.max(1, Math.floor(Number(wave) || 1));
  const cfg = getWaveConfig(w);
  let helmetChance = 0;
  let greavesChance = 0;
  let chestChance = 0;
  let bucklerChance = 0;
  let cloakChance = 0;

  if (w === 2) {
    helmetChance = 0.1;
  } else if (w <= 7) {
    helmetChance = 0.2 + (w - 3) * 0.04;
  } else if (w <= 14) {
    helmetChance = 0.4;
    greavesChance = 0.4;
    chestChance = w >= 9 ? 0.18 : 0;
  } else if (w <= 19) {
    helmetChance = 0.5;
    greavesChance = 0.5;
    chestChance = 0.3;
    bucklerChance = 0.18;
  } else {
    helmetChance = 0.62;
    greavesChance = 0.62;
    chestChance = 0.45;
    bucklerChance = 0.25;
    cloakChance = 0.25;
  }

  const isEliteWave = w >= 30;
  const hasHelmet = rand() < helmetChance;
  const hasChest = rand() < chestChance;
  const hasBuckler = rand() < bucklerChance;
  const hasGreaves = rand() < greavesChance;
  const hasCloak = rand() < cloakChance;

  return {
    isBoss: false,
    maxHp: cfg.minionHp,
    damageMult: cfg.damageMult,
    aimErrorRad: cfg.aimErrorRad,
    helmet: hasHelmet ? (isEliteWave ? 2 : 1) : 0,
    equipment: {
      helmet: hasHelmet,
      chestplate: hasChest,
      chestplateHp: hasChest ? (isEliteWave ? 120 : 60) : 0,
      boots: w >= 12 && rand() < 0.25,
      bracers: false,
      longbow: false,
      buckler: hasBuckler,
      bucklerHp: hasBuckler ? (isEliteWave ? 100 : 50) : 0,
      greaves: hasGreaves,
      cloak: hasCloak,
      visor: false,
    },
    arrowPool: getMinionArrowPool(w),
    startArrow: pickMinionArrow(w, rand),
  };
}

// --- Solo Quiver Loadout (Slot 1 fixed 'default') ---

export function buildSoloLoadout(userSlots = DEFAULT_LOADOUT) {
  const safe = Array.isArray(userSlots) ? userSlots : DEFAULT_LOADOUT;
  const normalized = [];
  for (let i = 0; i < 6; i++) {
    const id = safe[i];
    normalized.push(typeof id === 'string' && ARROWS[id] ? id : (DEFAULT_LOADOUT[i] || 'default'));
  }
  if (normalized[0] === 'default') return normalized;

  const rest = normalized.filter((id) => id !== 'default');
  const out = ['default'];
  for (let i = 0; i < 5; i++) {
    out.push(rest[i] || DEFAULT_LOADOUT[i + 1] || 'default');
  }
  return out;
}

// --- Solo Shop Pricing & Stat Calculations ---

export function getBandageCost(completedWave = 1) {
  return 45 + 15 * Math.floor(Math.max(0, Math.floor(Number(completedWave) || 0)) / 5);
}

export function getExtraLifeCost(boughtCount = 0) {
  const n = Math.max(0, Math.floor(Number(boughtCount) || 0));
  const table = [250, 450, 750, 1200];
  return n < table.length ? table[n] : 1200 + (n - 3) * 500;
}

export function getSlotUnlockCost(unlockedSlots = SOLO_START_UNLOCKED_SLOTS) {
  const idx = Math.floor(Number(unlockedSlots) || SOLO_START_UNLOCKED_SLOTS) - SOLO_START_UNLOCKED_SLOTS;
  if (idx < 0 || idx >= SLOT_UNLOCK_COSTS.length) return null;
  return SLOT_UNLOCK_COSTS[idx];
}

export function getUpgradePrice(statId, currentLv = 0) {
  const def = UPGRADE_DEFS[statId];
  if (!def) return null;
  const lv = Math.max(0, Math.floor(Number(currentLv) || 0));
  if (lv >= def.maxLv) return null;
  return Math.round((def.baseCost * Math.pow(def.rate, lv)) / 5) * 5;
}

export function computeSoloPlayerStats(upgrades = {}, soloPreset = 'standard') {
  const lv = (id) => clamp(Math.floor(Number(upgrades?.[id]) || 0), 0, UPGRADE_DEFS[id].maxLv);
  const maxHpLv = lv('maxHp');
  const maxStLv = lv('maxStamina');
  const regenLv = lv('staminaRegen');
  const pullLv = lv('pullSpeed');
  const dmgLv = lv('bowDamage');
  const isBaby = soloPreset === 'baby';
  const basePull = isBaby ? BABY_BASE_PULL_RATE : BASE_PULL_RATE;
  const baseRegen = isBaby ? STAMINA_REGEN_RATE * BABY_REGEN_MULT : STAMINA_REGEN_RATE;

  return {
    maxHp: MAX_HP + maxHpLv * 25,
    maxStamina: MAX_STAMINA + maxStLv * 20,
    staminaRegenRate: r2(baseRegen * (1 + 0.12 * regenLv)),
    pullRate: r2(basePull * (1 + 0.10 * pullLv)),
    damageMult: r2(1 + 0.08 * dmgLv),
  };
}

export function formatUpgradeValue(statId, lv, soloPreset = 'standard') {
  const stats = computeSoloPlayerStats({ [statId]: lv }, soloPreset);
  switch (statId) {
    case 'maxHp':
      return `${stats.maxHp} HP`;
    case 'maxStamina':
      return `${stats.maxStamina}`;
    case 'staminaRegen':
      return `${stats.staminaRegenRate.toFixed(1)}/s`;
    case 'pullSpeed':
      return `${stats.pullRate.toFixed(2)}/s (${(1 / stats.pullRate).toFixed(2)}s)`;
    case 'bowDamage':
      return `${Math.round(stats.damageMult * 100)}%`;
    default:
      return '';
  }
}

export function createSoloProgression(soloPreset = 'standard') {
  return {
    unlockedSlots: soloPreset === 'baby' ? 6 : SOLO_START_UNLOCKED_SLOTS,
    extraLives: 0,
    livesBought: 0,
    bandageBoughtWave: -1,
    upgrades: {
      maxHp: 0,
      maxStamina: 0,
      staminaRegen: 0,
      pullSpeed: 0,
      bowDamage: 0,
    },
  };
}

export function cloneSoloProgression(prog) {
  if (!prog || typeof prog !== 'object') return createSoloProgression();
  return {
    unlockedSlots: clamp(Math.floor(Number(prog.unlockedSlots) || SOLO_START_UNLOCKED_SLOTS), SOLO_START_UNLOCKED_SLOTS, 6),
    extraLives: clamp(Math.floor(Number(prog.extraLives) || 0), 0, MAX_EXTRA_LIVES),
    livesBought: Math.max(0, Math.floor(Number(prog.livesBought) || 0)),
    bandageBoughtWave: Number.isFinite(prog.bandageBoughtWave) ? Math.floor(prog.bandageBoughtWave) : -1,
    upgrades: {
      maxHp: clamp(Math.floor(Number(prog.upgrades?.maxHp) || 0), 0, UPGRADE_DEFS.maxHp.maxLv),
      maxStamina: clamp(Math.floor(Number(prog.upgrades?.maxStamina) || 0), 0, UPGRADE_DEFS.maxStamina.maxLv),
      staminaRegen: clamp(Math.floor(Number(prog.upgrades?.staminaRegen) || 0), 0, UPGRADE_DEFS.staminaRegen.maxLv),
      pullSpeed: clamp(Math.floor(Number(prog.upgrades?.pullSpeed) || 0), 0, UPGRADE_DEFS.pullSpeed.maxLv),
      bowDamage: clamp(Math.floor(Number(prog.upgrades?.bowDamage) || 0), 0, UPGRADE_DEFS.bowDamage.maxLv),
    },
  };
}

// --- Pure Transaction Helpers ---

export function buySoloBandage(econ, prog, completedWave, currentHp, maxHp) {
  if (!econ || !prog) return { ok: false };
  if (prog.bandageBoughtWave === completedWave) return { ok: false };
  if (currentHp >= maxHp) return { ok: false };
  const cost = getBandageCost(completedWave);
  if ((econ.gold[0] || 0) < cost) return { ok: false };
  econ.gold[0] -= cost;
  prog.bandageBoughtWave = completedWave;
  const healAmt = Math.round(maxHp * 0.35);
  return { ok: true, cost, healAmt };
}

export function buySoloExtraLife(econ, prog) {
  if (!econ || !prog) return { ok: false };
  if (prog.extraLives >= MAX_EXTRA_LIVES) return { ok: false };
  const cost = getExtraLifeCost(prog.livesBought);
  if ((econ.gold[0] || 0) < cost) return { ok: false };
  econ.gold[0] -= cost;
  prog.extraLives += 1;
  prog.livesBought += 1;
  return { ok: true, cost, extraLives: prog.extraLives };
}

export function unlockSoloArrowSlot(econ, prog) {
  if (!econ || !prog) return { ok: false };
  if (prog.unlockedSlots >= 6) return { ok: false };
  const cost = getSlotUnlockCost(prog.unlockedSlots);
  if (cost === null || (econ.gold[0] || 0) < cost) return { ok: false };
  econ.gold[0] -= cost;
  prog.unlockedSlots += 1;
  return { ok: true, cost, unlockedSlots: prog.unlockedSlots };
}

export function buySoloUpgrade(econ, prog, statId, soloPreset = 'standard') {
  if (!econ || !prog || !UPGRADE_DEFS[statId]) return { ok: false };
  const def = UPGRADE_DEFS[statId];
  const curLv = prog.upgrades[statId] || 0;
  if (curLv >= def.maxLv) return { ok: false };
  const cost = getUpgradePrice(statId, curLv);
  if (cost === null || (econ.gold[0] || 0) < cost) return { ok: false };
  econ.gold[0] -= cost;
  prog.upgrades[statId] = curLv + 1;
  const stats = computeSoloPlayerStats(prog.upgrades, soloPreset);
  return {
    ok: true,
    cost,
    statId,
    level: prog.upgrades[statId],
    healDelta: statId === 'maxHp' ? def.perLv : 0,
    stamDelta: statId === 'maxStamina' ? def.perLv : 0,
    stats,
  };
}
