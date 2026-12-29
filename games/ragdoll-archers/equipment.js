// Equipment definitions, in-match economy helpers, and inline SVG icons.
// Pure ES module (zero DOM/Matter dependencies).

export const CHESTPLATE_MAX_DURABILITY = 60;
export const CHESTPLATE_REPAIR_COST = 30;
export const BUCKLER_MAX_DURABILITY = 50;
export const BUCKLER_REPAIR_COST = 35;
export const SHOP_PVP_DURATION = 10;

export const PVP_START_GOLD = 45;
export const PVP_WIN_GOLD = 55;
export const PVP_LOSS_GOLD = 50;
export const PVP_STREAK_LOSS_GOLD = 65;

export const SOLO_START_GOLD = 20;
export const SOLO_KILL_GOLD = 30;
export const SOLO_BOSS_GOLD = 65;

export const HEADSHOT_BOUNTY = 15;
export const GOLD_APPLE_BOUNTY = 10;

export const EQUIPMENT_ORDER = [
  'helmet',
  'chestplate',
  'boots',
  'bracers',
  'longbow',
  'buckler',
  'greaves',
  'cloak',
  'visor',
];

export const EQUIPMENT = {
  helmet: {
    id: 'helmet',
    name: 'Iron Helmet',
    zhName: '铁头盔',
    price: 40,
    color: '#cbd5e1',
    accent: '#94a3b8',
    statsText: '抵挡1次爆头(×0.25)并弹飞',
    desc: '防普通箭爆头秒杀；战斧/流星锤一击打碎',
  },
  chestplate: {
    id: 'chestplate',
    name: 'Knight Chestplate',
    zhName: '骑士胸甲',
    price: 65,
    repairPrice: CHESTPLATE_REPAIR_COST,
    maxDurability: CHESTPLATE_MAX_DURABILITY,
    color: '#94a3b8',
    accent: '#e2e8f0',
    statsText: '躯干-40%伤 · 击退-45% · 60耐久',
    desc: '吸收60伤或受战斧/流星锤2次躯干直击碎裂，受损可30G修复',
  },
  boots: {
    id: 'boots',
    name: 'Heavy Boots',
    zhName: '防滑重靴',
    price: 55,
    color: '#64748b',
    accent: '#cbd5e1',
    statsText: '全击退/爆炸-45% · 气球浮力-50%',
    desc: '稳如磐石抗击飞，代价是跳跃高度-15%',
  },
  bracers: {
    id: 'bracers',
    name: 'Agile Bracers',
    zhName: '轻灵护腕',
    price: 60,
    color: '#38bdf8',
    accent: '#7dd3fc',
    statsText: '回蓝速度+25% · 持弓与放箭耗蓝-15%',
    desc: '轻盈能量护腕，显著拉长拉弓博弈续航',
  },
  longbow: {
    id: 'longbow',
    name: 'Reinforced Longbow',
    zhName: '强化长弓',
    price: 70,
    color: '#facc15',
    accent: '#fef08a',
    statsText: '格挡面积+35% · 全箭初速+8%',
    desc: '金色镶边反曲长弓，攻防两端全面强化',
  },
  buckler: {
    id: 'buckler',
    name: 'Arm Buckler',
    zhName: '臂甲护盾',
    price: 80,
    repairPrice: BUCKLER_REPAIR_COST,
    maxDurability: BUCKLER_MAX_DURABILITY,
    color: '#e2e8f0',
    accent: '#94a3b8',
    statsText: '正面弹开常规/战术箭 · 50耐久',
    desc: '斜置小盾弹开射向正面躯干/上臂的箭矢；战斧/流星锤一击破盾，受损35G修复',
  },
  greaves: {
    id: 'greaves',
    name: 'Iron Greaves',
    zhName: '铁胫护腿',
    price: 50,
    color: '#94a3b8',
    accent: '#cbd5e1',
    statsText: '四肢/下肢受击-45%伤 · 防腿部失衡',
    desc: '流线铁灰护胫，大幅减轻腿部中箭旋转失衡且不降低跳跃高度',
  },
  cloak: {
    id: 'cloak',
    name: 'Blast Cloak',
    zhName: '防爆斗篷',
    price: 75,
    color: '#475569',
    accent: '#94a3b8',
    statsText: '爆炸与元素持续伤-40% · 炸飞-35%',
    desc: '阻隔TNT/炸弹/爆竹冲击与毒/激光/电锯持续伤害的深岩灰短斗篷',
  },
  visor: {
    id: 'visor',
    name: 'Tactical Visor',
    zhName: '瞄准目镜',
    price: 85,
    color: '#22d3ee',
    accent: '#a5f3fc',
    statsText: '抛物线预览+70% · 爆头倍率2.85×',
    desc: '亮青光学横条目镜，拉长弹道虚线并将爆头暴击从2.5×提至2.85×',
  },
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function createEmptyEquip() {
  return {
    helmet: false,
    chestplate: false,
    chestplateHp: 0,
    boots: false,
    bracers: false,
    longbow: false,
    buckler: false,
    bucklerHp: 0,
    greaves: false,
    cloak: false,
    visor: false,
  };
}

export function cloneEquip(eq) {
  if (!eq || typeof eq !== 'object') return createEmptyEquip();
  const hasChest = Boolean(eq.chestplate);
  const rawHp = Number(eq.chestplateHp);
  const chestplateHp = hasChest
    ? clamp(Number.isFinite(rawHp) ? Math.round(rawHp) : CHESTPLATE_MAX_DURABILITY, 0, CHESTPLATE_MAX_DURABILITY)
    : 0;
  const hasBuckler = Boolean(eq.buckler);
  const rawBucklerHp = Number(eq.bucklerHp);
  const bucklerHp = hasBuckler
    ? clamp(Number.isFinite(rawBucklerHp) ? Math.round(rawBucklerHp) : BUCKLER_MAX_DURABILITY, 0, BUCKLER_MAX_DURABILITY)
    : 0;
  return {
    helmet: Boolean(eq.helmet),
    chestplate: hasChest && chestplateHp > 0,
    chestplateHp: hasChest && chestplateHp > 0 ? chestplateHp : 0,
    boots: Boolean(eq.boots),
    bracers: Boolean(eq.bracers),
    longbow: Boolean(eq.longbow),
    buckler: hasBuckler && bucklerHp > 0,
    bucklerHp: hasBuckler && bucklerHp > 0 ? bucklerHp : 0,
    greaves: Boolean(eq.greaves),
    cloak: Boolean(eq.cloak),
    visor: Boolean(eq.visor),
  };
}

export function createEconomyState(mode = 'solo') {
  const normalized = mode === 'pvp' ? 'pvp' : 'solo';
  return {
    mode: normalized,
    gold: normalized === 'pvp' ? [PVP_START_GOLD, PVP_START_GOLD] : [SOLO_START_GOLD, 0],
    lossStreak: [0, 0],
    equip: [createEmptyEquip(), createEmptyEquip()],
    incomeNote: ['', ''],
  };
}

export function canBuyEquip(gold, eq, itemId) {
  const item = EQUIPMENT[itemId];
  if (!item || !eq) return false;
  if (eq[itemId] === true) return false;
  return (Number(gold) || 0) >= item.price;
}

export function canRepairChestplate(gold, eq) {
  if (!eq) return false;
  return Boolean(
    eq.chestplate &&
      eq.chestplateHp > 0 &&
      eq.chestplateHp < CHESTPLATE_MAX_DURABILITY &&
      (Number(gold) || 0) >= CHESTPLATE_REPAIR_COST
  );
}

export function canRepairBuckler(gold, eq) {
  if (!eq) return false;
  return Boolean(
    eq.buckler &&
      eq.bucklerHp > 0 &&
      eq.bucklerHp < BUCKLER_MAX_DURABILITY &&
      (Number(gold) || 0) >= BUCKLER_REPAIR_COST
  );
}

export function canRepairEquip(gold, eq, itemId = 'chestplate') {
  if (itemId === 'buckler') return canRepairBuckler(gold, eq);
  return canRepairChestplate(gold, eq);
}

export function buyEquip(econ, pid, itemId) {
  if (!econ || (pid !== 0 && pid !== 1)) return { ok: false };
  const eq = econ.equip[pid];
  const gold = econ.gold[pid];
  if (!canBuyEquip(gold, eq, itemId)) return { ok: false };
  const item = EQUIPMENT[itemId];
  econ.gold[pid] = gold - item.price;
  eq[itemId] = true;
  if (itemId === 'chestplate') {
    eq.chestplateHp = CHESTPLATE_MAX_DURABILITY;
  } else if (itemId === 'buckler') {
    eq.bucklerHp = BUCKLER_MAX_DURABILITY;
  }
  return { ok: true, item };
}

export function repairChestplate(econ, pid) {
  if (!econ || (pid !== 0 && pid !== 1)) return { ok: false };
  const eq = econ.equip[pid];
  const gold = econ.gold[pid];
  if (!canRepairChestplate(gold, eq)) return { ok: false };
  econ.gold[pid] = gold - CHESTPLATE_REPAIR_COST;
  eq.chestplateHp = CHESTPLATE_MAX_DURABILITY;
  return { ok: true };
}

export function repairBuckler(econ, pid) {
  if (!econ || (pid !== 0 && pid !== 1)) return { ok: false };
  const eq = econ.equip[pid];
  const gold = econ.gold[pid];
  if (!canRepairBuckler(gold, eq)) return { ok: false };
  econ.gold[pid] = gold - BUCKLER_REPAIR_COST;
  eq.bucklerHp = BUCKLER_MAX_DURABILITY;
  return { ok: true };
}

export function repairEquip(econ, pid, itemId = 'chestplate') {
  if (itemId === 'buckler') return repairBuckler(econ, pid);
  return repairChestplate(econ, pid);
}

export function syncSurvivingEquipFromArcher(econ, pid, archer) {
  if (!econ || (pid !== 0 && pid !== 1)) return;
  if (!archer) {
    econ.equip[pid] = createEmptyEquip();
    return;
  }
  const hasChest = Boolean(archer.equipment?.chestplate && archer.chestplateHp > 0);
  const hasBuckler = Boolean(archer.equipment?.buckler && archer.bucklerHp > 0);
  econ.equip[pid] = {
    helmet: archer.helmet > 0,
    chestplate: hasChest,
    chestplateHp: hasChest ? clamp(Math.round(archer.chestplateHp), 0, CHESTPLATE_MAX_DURABILITY) : 0,
    boots: Boolean(archer.equipment?.boots),
    bracers: Boolean(archer.equipment?.bracers),
    longbow: Boolean(archer.equipment?.longbow),
    buckler: hasBuckler,
    bucklerHp: hasBuckler ? clamp(Math.round(archer.bucklerHp), 0, BUCKLER_MAX_DURABILITY) : 0,
    greaves: Boolean(archer.equipment?.greaves),
    cloak: Boolean(archer.equipment?.cloak),
    visor: Boolean(archer.equipment?.visor),
  };
}

export function settleRoundEconomy(econ, mode, { winnerId, winReason = '', wasBossWave = false, waveGoldEarned, soloPreset = 'standard', archers = [] } = {}) {
  if (!econ || (winnerId !== 0 && winnerId !== 1 && winnerId !== 2)) return;
  const isHeadshot = winReason === '爆头绝杀';

  if (mode === 'pvp') {
    if (winnerId === 2) {
      econ.equip[0] = createEmptyEquip();
      econ.equip[1] = createEmptyEquip();
      econ.gold[0] += PVP_LOSS_GOLD;
      econ.gold[1] += PVP_LOSS_GOLD;
      econ.incomeNote[0] = `平局补贴 +${PVP_LOSS_GOLD}G · 装备已重置`;
      econ.incomeNote[1] = `平局补贴 +${PVP_LOSS_GOLD}G · 装备已重置`;
      return;
    }
    const loserId = winnerId === 0 ? 1 : 0;
    syncSurvivingEquipFromArcher(econ, winnerId, archers[winnerId]);
    econ.equip[loserId] = createEmptyEquip();

    econ.lossStreak[winnerId] = 0;
    const winGain = PVP_WIN_GOLD + (isHeadshot ? HEADSHOT_BOUNTY : 0);
    econ.gold[winnerId] += winGain;
    econ.incomeNote[winnerId] = isHeadshot
      ? `胜者 +${PVP_WIN_GOLD}G · 爆头 +${HEADSHOT_BOUNTY}G · 未损装备已保留`
      : `胜者 +${PVP_WIN_GOLD}G · 未损装备已保留`;

    econ.lossStreak[loserId] += 1;
    const isStreak = econ.lossStreak[loserId] >= 2;
    const lossGain = isStreak ? PVP_STREAK_LOSS_GOLD : PVP_LOSS_GOLD;
    econ.gold[loserId] += lossGain;
    econ.incomeNote[loserId] = isStreak
      ? `连败补贴 +${PVP_STREAK_LOSS_GOLD}G · 阵亡装备已清空`
      : `败者 +${PVP_LOSS_GOLD}G · 阵亡装备已清空`;
    return;
  }

  // Solo Endless mode: settle only on player victory
  if (winnerId === 0) {
    syncSurvivingEquipFromArcher(econ, 0, archers[0]);
    if (typeof waveGoldEarned === 'number') {
      econ.incomeNote[0] = soloPreset === 'baby'
        ? `本波击杀赏金 +${Math.floor(waveGoldEarned)}G (×2) · 血量与体力已自动回满`
        : `本波击杀赏金 +${Math.floor(waveGoldEarned)}G · 装备与血量跨波保留`;
      return;
    }
    const base = wasBossWave ? SOLO_BOSS_GOLD : SOLO_KILL_GOLD;
    const bonus = isHeadshot ? HEADSHOT_BOUNTY : 0;
    econ.gold[0] += base + bonus;
    const label = wasBossWave ? '击杀BOSS' : '击杀敌人';
    econ.incomeNote[0] = isHeadshot
      ? `${label} +${base}G · 爆头 +${HEADSHOT_BOUNTY}G · 装备跨波保留`
      : `${label} +${base}G · 装备跨波保留`;
  }
}

export function drawEquipIconSVG(equipId) {
  const wrap = (inner) =>
    `<svg viewBox="0 0 36 36" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`;

  switch (equipId) {
    case 'helmet':
      return wrap(`
        <path d="M7 22C7 14 11.8 8 18 8C24.2 8 29 14 29 22L28 25.5C22 23.5 14 23.5 8 25.5L7 22Z" fill="#94a3b8" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M10 20C10.5 14.5 13.8 10.5 18 10.5C20 10.5 21.8 11.2 23 12.6" stroke="#f1f5f9" stroke-width="2" stroke-linecap="round" opacity="0.65"/>
        <path d="M6.5 22.5Q18 20.2 29.5 22.5" stroke="#e2e8f0" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="18" cy="17.5" r="1.4" fill="#1e293b"/>
      `);
    case 'chestplate':
      return wrap(`
        <path d="M11 8L14.5 6.5L18 10L21.5 6.5L25 8L28 13L24 15.5V22.5L22.5 28.5L18 30.5L13.5 28.5L12 22.5V15.5L8 13L11 8Z" fill="#64748b" stroke="#0f172a" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M13.5 12L18 14.5L22.5 12L21.5 21.5H14.5L13.5 12Z" fill="#cbd5e1" opacity="0.72"/>
        <line x1="13" y1="23.5" x2="23" y2="23.5" stroke="#1e293b" stroke-width="1.6"/>
        <line x1="14" y1="26.8" x2="22" y2="26.8" stroke="#1e293b" stroke-width="1.5"/>
        <circle cx="13" cy="12" r="1.2" fill="#f8fafc"/>
        <circle cx="23" cy="12" r="1.2" fill="#f8fafc"/>
      `);
    case 'boots':
      return wrap(`
        <path d="M12 7H21V20L27.5 22.5C29 23.1 29.8 24.8 29.2 26.5L28.5 28.5H9.5V22L12 7Z" fill="#475569" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
        <rect x="9" y="25.5" width="20.5" height="3.2" rx="1.2" fill="#1e293b"/>
        <path d="M12.5 13H21" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
        <path d="M11.5 19.5H22" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
        <rect x="19" y="18" width="4" height="3" rx="0.8" fill="#e2e8f0"/>
      `);
    case 'bracers':
      return wrap(`
        <g transform="translate(18 18) rotate(-32)">
          <rect x="-12" y="-6.5" width="24" height="13" rx="4" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
          <line x1="-8" y1="-2.5" x2="8" y2="-2.5" stroke="#7dd3fc" stroke-width="2" stroke-linecap="round"/>
          <line x1="-6" y1="2.5" x2="6" y2="2.5" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round"/>
          <circle cx="0" cy="0" r="2.2" fill="#e0f2fe"/>
        </g>
      `);
    case 'buckler':
      return wrap(`
        <g transform="translate(18 18) rotate(-18)">
          <path d="M-9 -12H6L10 -6V7L3 13H-9V-12Z" fill="#94a3b8" stroke="#0f172a" stroke-width="1.9" stroke-linejoin="round"/>
          <path d="M-6 -9H4.5L7.2 -5V5.5L2 9.8H-6V-9Z" fill="#cbd5e1" opacity="0.72"/>
          <line x1="-4" y1="-9" x2="-4" y2="9.8" stroke="#475569" stroke-width="1.8"/>
          <circle cx="2" cy="0.5" r="2.3" fill="#e2e8f0" stroke="#334155" stroke-width="1.2"/>
        </g>
      `);
    case 'greaves':
      return wrap(`
        <path d="M9 7H15.5L16.5 22L14 29H9.5L8.2 22L9 7Z" fill="#64748b" stroke="#0f172a" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M20.5 7H27L27.8 22L26.5 29H22L19.5 22L20.5 7Z" fill="#94a3b8" stroke="#0f172a" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M11.2 10V24M23.8 10V24" stroke="#e2e8f0" stroke-width="1.7" stroke-linecap="round" opacity="0.8"/>
        <rect x="8.8" y="13" width="7" height="2.4" rx="1" fill="#334155"/>
        <rect x="20.2" y="13" width="7" height="2.4" rx="1" fill="#334155"/>
      `);
    case 'cloak':
      return wrap(`
        <path d="M12 7H24L29 29L22.5 26L18 30L13.5 26L7 29L12 7Z" fill="#334155" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M14.5 9L13.5 25.5M18 9V29.2M21.5 9L22.5 25.5" stroke="#64748b" stroke-width="1.4" opacity="0.7"/>
        <path d="M11 8Q18 11.5 25 8" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>
      `);
    case 'visor':
      return wrap(`
        <path d="M5 14L10 12H26L31 14L30 22L24 23.5L18 20.5L12 23.5L6 22L5 14Z" fill="#1e293b" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M8 15.5H28L27.2 19.8H8.8L8 15.5Z" fill="#22d3ee" opacity="0.9"/>
        <line x1="10" y1="16.9" x2="21" y2="16.9" stroke="#ecfeff" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>
        <circle cx="24.5" cy="17.6" r="1.4" fill="#cffafe"/>
      `);
    case 'longbow':
    default:
      return wrap(`
        <path d="M11 6C24 10 24 26 11 30" stroke="#0f172a" stroke-width="6.2" stroke-linecap="round"/>
        <path d="M11 6C24 10 24 26 11 30" stroke="#facc15" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M11 6L9 4M11 30L9 32" stroke="#fef08a" stroke-width="2.4" stroke-linecap="round"/>
        <line x1="11" y1="6" x2="11" y2="30" stroke="#e2e8f0" stroke-width="1.4"/>
        <line x1="6" y1="18" x2="29" y2="18" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
        <polygon points="32,18 25,14.5 26.5,18 25,21.5" fill="#fef08a"/>
      `);
  }
}
