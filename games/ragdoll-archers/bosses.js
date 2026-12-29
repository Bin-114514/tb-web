// 5 Minimalist Geometric Bosses for Solo Endless mode:
// specs, exclusive projectiles (siege_bolt, cracker), custom platforms, and Canvas 2D render helpers.

import { BUCKLER_MAX_DURABILITY, CHESTPLATE_MAX_DURABILITY } from './equipment.js';
import { getBossKillGold, getWaveConfig } from './progression.js';

export const BOSS_ORDER = ['colossus', 'bulwark', 'sniper', 'siege', 'pyro'];

export const BOSS_ARROWS = {
  siege_bolt: {
    id: 'siege_bolt',
    name: 'Siege Bolt',
    zhName: '攻城巨弩箭',
    color: '#fb923c',
    accent: '#fef08a',
    trailColor: 'rgba(251,146,60,0.72)',
    baseDamage: 38,
    shotCost: 22,
    holdMult: 1.0,
    weight: 1.9,
    speedMult: 1.30,
    stick: true,
    pierceBowBlock: true,
    interruptsDraw: true,
  },
  cracker: {
    id: 'cracker',
    name: 'Cracker',
    zhName: '连锁爆竹箭',
    color: '#f59e0b',
    accent: '#ef4444',
    trailColor: 'rgba(245,158,11,0.7)',
    baseDamage: 18,
    shotCost: 16,
    holdMult: 1.0,
    weight: 1.15,
    speedMult: 1.02,
    stick: true,
  },
};

export const BOSS_DEFS = {
  colossus: {
    key: 'colossus',
    zhName: '巨像重弓王',
    enName: 'COLOSSUS KING',
    subtitle: '重甲巨像 · 每3箭切换特种箭',
    scale: 1.35,
    massMult: 2.8,
    accent: '#f59e0b',
    arrowVisualScale: 1.25,
    reloadMin: 0.72,
    reloadMax: 1.08,
    pullRate: 1.15,
  },
  bulwark: {
    key: 'bulwark',
    zhName: '壁垒盾卫',
    enName: 'AEGIS BULWARK',
    subtitle: '塔盾格挡 · 破盾触发1.2s硬直',
    scale: 1.20,
    massMult: 2.7,
    accent: '#38bdf8',
    arrowVisualScale: 1.15,
    shieldHp: 120,
    reloadMin: 0.92,
    reloadMax: 1.28,
    pullRate: 1.08,
  },
  sniper: {
    key: 'sniper',
    zhName: '高塔狙神',
    enName: 'HIGHTOWER SNIPER',
    subtitle: '红线预警0.7s · 居高狙击',
    scale: 1.12,
    massMult: 2.2,
    accent: '#ff2a55',
    arrowVisualScale: 1.05,
    lockDuration: 0.70,
    lockFreezeTime: 0.48,
    reloadMin: 0.85,
    reloadMax: 1.25,
    pullRate: 1.32,
  },
  siege: {
    key: 'siege',
    zhName: '巨弩破城者',
    enName: 'SIEGE BREAKER',
    subtitle: '巨弩无视格挡 · 强力平直击退',
    scale: 1.28,
    massMult: 3.0,
    accent: '#fb923c',
    arrowVisualScale: 1.32,
    reloadMin: 1.18,
    reloadMax: 1.32,
    pullRate: 0.74, // ~1.35s draw + ~1.25s reload = ~2.6s cycle
  },
  pyro: {
    key: 'pyro',
    zhName: '爆裂焰魔',
    enName: 'PYRO FIEND',
    subtitle: '连锁爆竹弹射 · 每6秒召唤炸弹',
    scale: 1.22,
    massMult: 2.5,
    accent: '#f59e0b',
    arrowVisualScale: 1.12,
    bombSummonInterval: 6.0,
    reloadMin: 0.80,
    reloadMax: 1.15,
    pullRate: 1.18,
  },
};

export function getBossTowerPlatforms() {
  return [
    { x: 1045, y: 445, w: 116, h: 230, kind: 'pillar', seed: 311, isBossTower: true },
    { x: 996, y: 309, w: 22, h: 42, kind: 'stone', seed: 317, isParapet: true },
  ];
}

export function getBossSpecForWave(wave = 5) {
  const w = Math.max(5, Math.floor(Number(wave) || 5));
  const tier = Math.max(1, Math.floor(w / 5));
  const bossKey = BOSS_ORDER[(tier - 1) % BOSS_ORDER.length];
  const def = BOSS_DEFS[bossKey];
  const cfg = getWaveConfig(w);
  const isElite = w >= 30;
  const maxHp = 220 + 70 * tier; // W5=290, W10=360, W15=430, W20=500, W25=570, W30=640...
  const bounty = getBossKillGold(w); // 195, 250, 305, 360, 415, 470...
  const reloadMult = isElite ? 0.72 : 1.0;
  const pullMult = isElite ? 1.28 : 1.0;
  const armorMult = isElite ? 2 : 1;

  const baseEquip = {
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
  let helmet = 0;

  if (bossKey === 'colossus') {
    helmet = 2 * armorMult;
    baseEquip.helmet = true;
    baseEquip.chestplate = true;
    baseEquip.chestplateHp = CHESTPLATE_MAX_DURABILITY * armorMult;
  } else if (bossKey === 'bulwark') {
    helmet = 1 * armorMult;
    baseEquip.helmet = true;
    baseEquip.chestplate = true;
    baseEquip.chestplateHp = CHESTPLATE_MAX_DURABILITY * armorMult;
  } else if (bossKey === 'sniper') {
    helmet = 1 * armorMult;
    baseEquip.helmet = true;
    baseEquip.cloak = true;
    baseEquip.visor = true;
  } else if (bossKey === 'siege') {
    helmet = 2 * armorMult;
    baseEquip.helmet = true;
    baseEquip.chestplate = true;
    baseEquip.chestplateHp = 90 * armorMult;
    baseEquip.boots = true;
  } else if (bossKey === 'pyro') {
    helmet = isElite ? 2 : 0;
    baseEquip.helmet = helmet > 0;
    baseEquip.cloak = true;
  }

  return {
    isBoss: true,
    bossKey,
    tier,
    isElite,
    zhName: isElite ? `精英·${def.zhName}` : def.zhName,
    enName: isElite ? `ELITE ${def.enName}` : def.enName,
    subtitle: def.subtitle,
    accent: def.accent,
    scale: def.scale,
    massMult: def.massMult,
    maxHp,
    bounty,
    damageMult: cfg.damageMult,
    aimErrorRad: cfg.aimErrorRad,
    kbMult: 0.30, // -70% regular arrow knockback
    heavyKbMult: 0.45,
    balloonLiftMult: 0.20, // -80% balloon buoyancy
    arrowVisualScale: def.arrowVisualScale,
    helmet,
    equipment: baseEquip,
    shieldMaxHp: bossKey === 'bulwark' ? def.shieldHp * armorMult : 0,
    lockDuration: def.lockDuration || 0,
    lockFreezeTime: def.lockFreezeTime || 0,
    bombSummonInterval: def.bombSummonInterval || 0,
    reloadMin: def.reloadMin * reloadMult,
    reloadMax: def.reloadMax * reloadMult,
    pullRate: def.pullRate * pullMult,
    bucklerMax: BUCKLER_MAX_DURABILITY * armorMult,
    startArrow: bossKey === 'siege' ? 'siege_bolt' : bossKey === 'pyro' ? 'cracker' : bossKey === 'sniper' ? 'laser' : 'default',
  };
}

export function pickBossArrow(bossKey, shotCount = 0, rand = Math.random) {
  if (bossKey === 'colossus') {
    if (shotCount % 3 === 2) {
      const pool = ['poison', 'electro', 'axe'];
      return pool[Math.floor(rand() * pool.length)] || 'axe';
    }
    return 'default';
  }
  if (bossKey === 'bulwark') {
    return shotCount % 4 === 3 ? 'mace' : 'default';
  }
  if (bossKey === 'sniper') {
    return rand() < 0.65 ? 'laser' : 'shot';
  }
  if (bossKey === 'siege') {
    return 'siege_bolt';
  }
  if (bossKey === 'pyro') {
    return 'cracker';
  }
  return 'default';
}

// --- Canvas 2D Render Helpers ---

export function drawBossHeadDecor(ctx, bossKey, r, facing = 1) {
  ctx.save();
  ctx.scale(facing, 1);

  if (bossKey === 'colossus') {
    // Deep iron horned crown
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, -r * 0.25);
    ctx.lineTo(-r * 0.72, -r * 1.15);
    ctx.lineTo(-r * 0.22, -r * 0.62);
    ctx.lineTo(0, -r * 1.25);
    ctx.lineTo(r * 0.22, -r * 0.62);
    ctx.lineTo(r * 0.72, -r * 1.15);
    ctx.lineTo(r * 0.9, -r * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Amber crest gem
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(0, -r * 0.56, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
  } else if (bossKey === 'sniper') {
    // Sleek crimson-trimmed hood & monocle reticle
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -r * 0.1, r * 1.08, Math.PI * 0.78, Math.PI * 2.02);
    ctx.lineTo(-r * 1.18, r * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#ff2a55';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r * 0.38, r * 0.03, r * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ff2a55';
    ctx.beginPath();
    ctx.arc(r * 0.38, r * 0.03, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else if (bossKey === 'pyro') {
    // Dark ash hooded mantle
    ctx.fillStyle = '#1f2937';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-r * 1.05, r * 0.55);
    ctx.quadraticCurveTo(-r * 1.15, -r * 1.0, -r * 0.15, -r * 1.25);
    ctx.quadraticCurveTo(r * 0.95, -r * 1.05, r * 0.92, -r * 0.15);
    ctx.lineTo(r * 0.25, -r * 0.35);
    ctx.quadraticCurveTo(-r * 0.35, -r * 0.15, -r * 0.6, r * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing amber ember eye
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(r * 0.38, r * 0.02, r * 0.15, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawBossTorsoDecor(ctx, bossKey, tx, ty, ta, scale = 1, time = 0) {
  if (bossKey !== 'pyro') return;
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(ta);

  const pulse = 0.78 + Math.sin(time * 7) * 0.22;
  const dw = 9 * scale;
  const dh = 13 * scale;

  ctx.fillStyle = `rgba(245, 158, 11, ${0.28 * pulse})`;
  ctx.beginPath();
  ctx.arc(0, -2 * scale, 15 * scale * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f59e0b';
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 1.6 * scale;
  ctx.beginPath();
  ctx.moveTo(0, -2 * scale - dh);
  ctx.lineTo(dw, -2 * scale);
  ctx.lineTo(0, -2 * scale + dh);
  ctx.lineTo(-dw, -2 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff7ed';
  ctx.beginPath();
  ctx.moveTo(0, -2 * scale - dh * 0.45);
  ctx.lineTo(dw * 0.45, -2 * scale);
  ctx.lineTo(0, -2 * scale + dh * 0.45);
  ctx.lineTo(-dw * 0.45, -2 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawTowerShield(ctx, x, y, angle, w, h, ratio = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const hw = w * 0.5;
  const hh = h * 0.5;

  const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
  grad.addColorStop(0, '#475569');
  grad.addColorStop(0.5, '#64748b');
  grad.addColorStop(1, '#1e293b');

  ctx.fillStyle = grad;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, w, h, 3);
  ctx.fill();
  ctx.stroke();

  // Steel-blue tactical vertical stripe
  ctx.fillStyle = '#38bdf8';
  ctx.globalAlpha = 0.65;
  ctx.fillRect(-hw + 2, -hh + 6, 3, h - 12);
  ctx.globalAlpha = 1;

  // Rivets
  ctx.fillStyle = '#e2e8f0';
  for (const ry of [-hh + 9, 0, hh - 9]) {
    ctx.beginPath();
    ctx.arc(hw - 4, ry, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cracks as shield takes damage
  if (ratio < 0.7) {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-hw, -hh * 0.2);
    ctx.lineTo(0, 0);
    ctx.lineTo(hw, -hh * 0.35);
    if (ratio < 0.4) {
      ctx.moveTo(0, 0);
      ctx.lineTo(-hw + 2, hh * 0.45);
      ctx.moveTo(0, 0);
      ctx.lineTo(hw - 1, hh * 0.3);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawSiegeCrossbow(ctx, sx, sy, angle, drawPower, chargeGlow = 0, scale = 1, showBolt = true) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);

  // Heavy iron horizontal stock
  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2 * scale;
  ctx.beginPath();
  ctx.roundRect(6 * scale, -5.5 * scale, 46 * scale, 11 * scale, 3 * scale);
  ctx.fill();
  ctx.stroke();

  // Horizontal steel prod limbs
  const limbFlex = drawPower * 6 * scale;
  ctx.strokeStyle = chargeGlow > 0.3 ? '#fb923c' : '#94a3b8';
  ctx.lineWidth = 5 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(42 * scale - limbFlex, -22 * scale);
  ctx.lineTo(48 * scale, 0);
  ctx.lineTo(42 * scale - limbFlex, 22 * scale);
  ctx.stroke();

  // Bowstring
  const nockX = (36 - drawPower * 22) * scale;
  ctx.strokeStyle = chargeGlow > 0.45 ? '#fde047' : '#cbd5e1';
  ctx.lineWidth = 2 * scale;
  ctx.beginPath();
  ctx.moveTo(42 * scale - limbFlex, -22 * scale);
  ctx.lineTo(nockX, 0);
  ctx.lineTo(42 * scale - limbFlex, 22 * scale);
  ctx.stroke();

  if (chargeGlow > 0.05) {
    ctx.fillStyle = `rgba(251, 146, 60, ${0.42 * chargeGlow})`;
    ctx.beginPath();
    ctx.arc(48 * scale, 0, (12 + 10 * chargeGlow) * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  if (showBolt) {
    ctx.save();
    ctx.translate(nockX + 24 * scale, 0);
    drawBossProjectile(ctx, 'siege_bolt', { scale: scale * 1.05 }, 0);
    ctx.restore();
  }
  ctx.restore();
}

export function drawBossProjectile(ctx, type, opts = {}, time = 0) {
  const { scale = 1, fuseRatio = 0 } = opts;
  ctx.save();
  if (scale !== 1) ctx.scale(scale, scale);

  if (type === 'siege_bolt') {
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-24, -4, 42, 8, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(31, 0);
    ctx.lineTo(14, -7.5);
    ctx.lineTo(18, 0);
    ctx.lineTo(14, 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(27, 0);
    ctx.lineTo(17, -3.5);
    ctx.lineTo(17, 3.5);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'cracker') {
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(16, 0);
    ctx.stroke();

    // Cluster of 3 amber/crimson firecracker sticks
    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    for (const oy of [-4.5, 0, 4.5]) {
      ctx.beginPath();
      ctx.roundRect(-2, oy - 2.6, 16, 5.2, 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(3, -7.2, 3, 14.4);
    ctx.fillRect(9, -7.2, 3, 14.4);

    if (fuseRatio > 0) {
      const pulse = (Math.sin(time * (16 + fuseRatio * 28)) + 1) * 0.5;
      ctx.fillStyle = `rgba(251, 191, 36, ${0.45 + pulse * 0.5})`;
      ctx.beginPath();
      ctx.arc(16, 0, 4 + pulse * 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawMiniCracker(ctx, x, y, fuseRatio = 0, time = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * 8 + x * 0.05);

  const pulse = (Math.sin(time * (18 + fuseRatio * 34)) + 1) * 0.5;
  ctx.fillStyle = `rgba(245, 158, 11, ${0.28 + pulse * 0.35})`;
  ctx.beginPath();
  ctx.arc(0, 0, 12 + pulse * 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ef4444';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-7, -4.5, 14, 9, 2.5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  ctx.fillRect(-1.5, -4.5, 3, 9);

  ctx.fillStyle = pulse > 0.5 ? '#ffffff' : '#fbbf24';
  ctx.beginPath();
  ctx.arc(9, -2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawSniperLaserSight(ctx, x1, y1, x2, y2, progress = 0, time = 0) {
  ctx.save();
  const urgent = progress > 0.65;
  const pulse = urgent ? 0.65 + Math.sin(time * 38) * 0.35 : 0.45 + progress * 0.35;

  ctx.strokeStyle = `rgba(255, 42, 85, ${0.22 * pulse})`;
  ctx.lineWidth = urgent ? 8 : 5;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 42, 85, ${0.85 * pulse})`;
  ctx.lineWidth = urgent ? 2.6 : 1.6;
  ctx.setLineDash(urgent ? [] : [10, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);

  if (urgent) {
    ctx.strokeStyle = `rgba(255, 228, 230, ${0.8 * pulse})`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}
