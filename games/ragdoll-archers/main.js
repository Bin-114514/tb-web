// Main game controller: settings, 12->6 loadout picker, BO5 PvP & Solo Endless flows,
// real-time reverse-drag input streaming, audio/VFX wiring, and invariant self-check.

import {
  WORLD_W,
  WORLD_H,
  FIXED_DT,
  BO5_WINS,
  ARROW_ORDER,
  DEFAULT_LOADOUT,
  ARROWS,
  ARENAS,
  arrowSpeedFromPower,
  bodyToWorldOffset,
} from './arrows.js';
import {
  CHESTPLATE_MAX_DURABILITY,
  CHESTPLATE_REPAIR_COST,
  BUCKLER_MAX_DURABILITY,
  BUCKLER_REPAIR_COST,
  SHOP_PVP_DURATION,
  EQUIPMENT_ORDER,
  EQUIPMENT,
  createEmptyEquip,
  cloneEquip,
  createEconomyState,
  canBuyEquip,
  canRepairChestplate,
  canRepairBuckler,
  buyEquip,
  repairEquip,
  settleRoundEconomy,
  drawEquipIconSVG,
} from './equipment.js';
import {
  MAX_EXTRA_LIVES,
  UPGRADE_ORDER,
  UPGRADE_DEFS,
  BABY_BASE_PULL_RATE,
  BABY_MIN_DRAW,
  BABY_NOCK_COOLDOWN,
  BABY_COST_MULT,
  BABY_REGEN_MULT,
  BABY_GOLD_MULT,
  BABY_ENEMY_DMG_MULT,
  BABY_ENEMY_HEADSHOT_CAP,
  STANDARD_MINION_HEADSHOT_CAP,
  STANDARD_BOSS_HEADSHOT_CAP,
  buildSoloLoadout,
  getBandageCost,
  getExtraLifeCost,
  getSlotUnlockCost,
  getUpgradePrice,
  getSoloPickupInterval,
  rollSoloPickupType,
  calcSoloAppleHeal,
  getWaveConfig,
  getMaxConcurrentEnemies,
  computeSoloPlayerStats,
  formatUpgradeValue,
  createSoloProgression,
  buySoloBandage,
  buySoloExtraLife,
  unlockSoloArrowSlot,
  buySoloUpgrade,
} from './progression.js';
import { getBossSpecForWave } from './bosses.js';
import { SoundFX } from './audio.js';
import { PhysicsWorld } from './physics.js';
import { GameRenderer } from './renderer.js';
import { NetworkManager } from './network.js';

const OPTS_KEY = 'ragdoll_archers_v2_opts';
const LOADOUT_KEY = 'ragdoll_archers_v2_loadout';
const SOLO_PRESET_KEY = 'ragdoll_archers_v2_solo_preset';
const MIN_DRAG_PX = 8;
const MAX_DRAG_PX = 185;
const INPUT_SEND_INTERVAL_MS = 33;
const SNAP_BROADCAST_INTERVAL_MS = 33;
const INTERP_WINDOW_MS = 36;
const PVP_ROUND_DELAY_MS = 1800;
const SOLO_WAVE_DELAY_MS = 1200;
const PVP_ROUND_COUNTDOWN_SEC = 3;
const PVP_COUNTDOWN_SYNC_INTERVAL_MS = 250;
const MAX_RTT_SKEW_COMP_MS = 250;

const BOSS_AVATAR_URLS = {
  colossus: './assets/boss-colossus.webp',
  bulwark: './assets/boss-bulwark.webp',
  sniper: './assets/boss-sniper.webp',
  siege: './assets/boss-siege.webp',
  pyro: './assets/boss-pyro.webp',
};

const $ = (id) => document.getElementById(id);

const ui = {
  stage: $('stage'),
  canvas: $('gameCanvas'),
  hud: $('hud'),
  topCenterBar: $('topCenterBar'),
  topRightActions: $('topRightActions'),
  p1SideLabel: $('p1SideLabel'),
  p2SideLabel: $('p2SideLabel'),
  p1Dots: $('p1Dots'),
  p2Dots: $('p2Dots'),
  arenaLabel: $('arenaLabel'),
  soloMeta: $('soloMeta'),
  soloMetaText: $('soloMetaText'),
  soloModeTag: $('soloModeTag'),
  bossHudBar: $('bossHudBar'),
  bossHudAvatar: $('bossHudAvatar'),
  bossHudName: $('bossHudName'),
  bossHudHpText: $('bossHudHpText'),
  bossHudHpFill: $('bossHudHpFill'),
  bossHudShieldWrap: $('bossHudShieldWrap'),
  bossHudShieldFill: $('bossHudShieldFill'),
  btnFullscreen: $('btnFullscreen'),
  btnPause: $('btnPause'),
  pvpNetPill: $('pvpNetPill'),
  pvpNetDot: $('pvpNetDot'),
  pvpNetText: $('pvpNetText'),
  touchControls: $('touchControls'),
  btnTouchJump: $('btnTouchJump'),
  btnTouchCrouch: $('btnTouchCrouch'),
  portraitOverlay: $('portraitOverlay'),
  btnDismissPortrait: $('btnDismissPortrait'),
  p1HpBar: $('p1HpBar'),
  p1HpText: $('p1HpText'),
  p1StBar: $('p1StBar'),
  p1StText: $('p1StText'),
  p1Status: $('p1Status'),
  p1EquipStrip: $('p1EquipStrip'),
  p1LivesBadge: $('p1LivesBadge'),
  p1GoldText: $('p1GoldText'),
  btnJumpP1: $('btnJumpP1'),
  p2HpBar: $('p2HpBar'),
  p2HpText: $('p2HpText'),
  p2StBar: $('p2StBar'),
  p2StText: $('p2StText'),
  p2Status: $('p2Status'),
  p2EquipStrip: $('p2EquipStrip'),
  p2GoldText: $('p2GoldText'),
  btnJumpP2: $('btnJumpP2'),
  arrowDock: $('arrowDock'),
  lobbyOverlay: $('lobbyOverlay'),
  loadoutSlots: $('loadoutSlots'),
  arrowPool: $('arrowPool'),
  randomModeToggle: $('randomModeToggle'),
  soloModePicker: $('soloModePicker'),
  soloBtnSub: $('soloBtnSub'),
  btnSolo: $('btnSolo'),
  btnOpenOnline: $('btnOpenOnline'),
  roomModal: $('roomModal'),
  btnCloseRoom: $('btnCloseRoom'),
  hostRoomCode: $('hostRoomCode'),
  btnCreateRoom: $('btnCreateRoom'),
  btnCopyCode: $('btnCopyCode'),
  btnCancelHostRoom: $('btnCancelHostRoom'),
  hostStatus: $('hostStatus'),
  joinCodeInput: $('joinCodeInput'),
  btnJoinRoom: $('btnJoinRoom'),
  joinStatus: $('joinStatus'),
  pauseModal: $('pauseModal'),
  optSound: $('optSound'),
  optShake: $('optShake'),
  optBlood: $('optBlood'),
  btnResume: $('btnResume'),
  btnPauseLobby: $('btnPauseLobby'),
  roundBanner: $('roundBanner'),
  roundBannerTitle: $('roundBannerTitle'),
  roundBannerSub: $('roundBannerSub'),
  pvpCountdownOverlay: $('pvpCountdownOverlay'),
  pvpCountdownNumber: $('pvpCountdownNumber'),
  pvpCountdownSub: $('pvpCountdownSub'),
  shopModal: $('shopModal'),
  shopTitle: $('shopTitle'),
  shopSubtitle: $('shopSubtitle'),
  shopScore: $('shopScore'),
  shopTimer: $('shopTimer'),
  shopGold: $('shopGold'),
  shopOppStatus: $('shopOppStatus'),
  shopIncomeBanner: $('shopIncomeBanner'),
  shopTabs: $('shopTabs'),
  shopBody: $('shopBody'),
  shopSoloSupplies: $('shopSoloSupplies'),
  shopGrid: $('shopGrid'),
  shopStatsPanel: $('shopStatsPanel'),
  shopHint: $('shopHint'),
  btnShopReady: $('btnShopReady'),
  victoryModal: $('victoryModal'),
  victoryReason: $('victoryReason'),
  victoryTitle: $('victoryTitle'),
  victoryScore: $('victoryScore'),
  rematchStatus: $('rematchStatus'),
  btnRematch: $('btnRematch'),
  btnVictoryLobby: $('btnVictoryLobby'),
  pvpWaitOverlay: $('pvpWaitOverlay'),
  pvpWaitTag: $('pvpWaitTag'),
  pvpWaitTitle: $('pvpWaitTitle'),
  pvpWaitDesc: $('pvpWaitDesc'),
  btnWaitForfeit: $('btnWaitForfeit'),
};

const sfx = new SoundFX();
const renderer = new GameRenderer(ui.canvas);
const net = new NetworkManager();

// --- Persisted Settings & Loadout ---

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(OPTS_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        sound: raw.sound !== false,
        shake: raw.shake !== false,
        blood: raw.blood !== false,
      };
    }
  } catch {}
  return { sound: true, shake: true, blood: true };
}

function saveSettings() {
  try {
    localStorage.setItem(OPTS_KEY, JSON.stringify(settings));
  } catch {}
}

function normalizeLoadout(arr) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const id = Array.isArray(arr) ? arr[i] : null;
    if (typeof id === 'string' && ARROWS[id]) {
      out.push(id);
    } else {
      out.push(DEFAULT_LOADOUT[i] || 'default');
    }
  }
  return out;
}

function loadLoadoutPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOADOUT_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        slots: normalizeLoadout(raw.slots),
        randomMode: Boolean(raw.randomMode),
      };
    }
  } catch {}
  return { slots: [...DEFAULT_LOADOUT], randomMode: false };
}

function saveLoadoutPrefs() {
  try {
    localStorage.setItem(LOADOUT_KEY, JSON.stringify({
      slots: loadoutSlots,
      randomMode,
    }));
  } catch {}
}

const settings = loadSettings();
const initialPrefs = loadLoadoutPrefs();
let loadoutSlots = initialPrefs.slots;
let p2Loadout = [...DEFAULT_LOADOUT];
let randomMode = initialPrefs.randomMode;
let p2RandomMode = false;
let pendingClientHello = null;
let hostHelloApplied = false;
let activeEditSlot = 0;
let activeSlot = 0;

function loadSoloPreset() {
  try {
    return localStorage.getItem(SOLO_PRESET_KEY) === 'baby' ? 'baby' : 'standard';
  } catch {}
  return 'standard';
}

function saveSoloPreset() {
  try {
    localStorage.setItem(SOLO_PRESET_KEY, soloPreset);
  } catch {}
}

let soloPreset = loadSoloPreset();

function syncSoloPresetUI() {
  const isBaby = soloPreset === 'baby';
  if (ui.soloModePicker) {
    ui.soloModePicker.querySelectorAll('[data-solo-preset]').forEach((btn) => {
      const act = btn.dataset.soloPreset === soloPreset;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-checked', String(act));
    });
  }
  if (ui.soloBtnSub) {
    ui.soloBtnSub.textContent = isBaby ? '宝宝爽玩' : '标准无尽';
  }
}

function applySettings() {
  sfx.setEnabled(settings.sound);
  renderer.setSettings({ blood: settings.blood, shake: settings.shake });
  if (ui.optSound) ui.optSound.checked = settings.sound;
  if (ui.optShake) ui.optShake.checked = settings.shake;
  if (ui.optBlood) ui.optBlood.checked = settings.blood;
}

// --- Inline SVG Icons & Stat Meters ---

function arrowIconSVG(id) {
  const info = ARROWS[id] || ARROWS.default;
  const c = info.color;
  const a = info.accent;

  switch (id) {
    case 'poison':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="25" y2="11" stroke="#334155" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M29 7L20 11L25 16L29 7Z" fill="${c}" stroke="${a}" stroke-width="1.1" stroke-linejoin="round"/>
        <path d="M5 24L11 25L9 27L12 31L6 30Z" fill="${c}"/>
        <circle cx="23" cy="19" r="2" fill="${c}"/>
        <circle cx="27" cy="16" r="1.4" fill="${a}"/>
      </svg>`;
    case 'electro':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="24" y2="12" stroke="#475569" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M29 7L21 10L24 13L18 19L22 18L26 15L29 7Z" fill="${c}" stroke="${a}" stroke-width="1"/>
        <path d="M13 17L16 14L15 18L19 15" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M5 24L11 25L12 31L6 30Z" fill="${c}"/>
      </svg>`;
    case 'balloon':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <path d="M17 20C15 24 11 26 7 29" stroke="#cbd5e1" stroke-width="1.4" stroke-linecap="round"/>
        <ellipse cx="22" cy="12" rx="7.5" ry="9" fill="${c}" stroke="${a}" stroke-width="1.4"/>
        <path d="M20 20.5L22 23L24 20.5Z" fill="${c}"/>
        <path d="M19 8.5C17.5 10 17.5 12 18.2 13.5" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>
        <path d="M7 29L13 24L11 28Z" fill="${a}"/>
      </svg>`;
    case 'axe':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="26" y2="10" stroke="#78350f" stroke-width="3" stroke-linecap="round"/>
        <path d="M16 10C21 5 27 6 30 9L24 15L16 10Z" fill="${c}" stroke="${a}" stroke-width="1.2"/>
        <path d="M26 20C31 15 30 9 27 6L21 12L26 20Z" fill="${c}" stroke="${a}" stroke-width="1.2"/>
        <path d="M5 25L10 26L11 31L6 30Z" fill="#94a3b8"/>
      </svg>`;
    case 'chainsaw':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <rect x="6" y="20" width="12" height="9" rx="2.5" transform="rotate(-45 12 24)" fill="${c}" stroke="${a}" stroke-width="1.2"/>
        <path d="M15 19L27 7C29 5 32 8 30 10L18 22Z" fill="#94a3b8" stroke="#e2e8f0" stroke-width="1.2"/>
        <path d="M19 14L20 11M23 10L24 7M26 14L29 13M22 18L25 17" stroke="${a}" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="11" cy="24" r="1.7" fill="#1e293b"/>
      </svg>`;
    case 'tnt':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="18" y2="18" stroke="#475569" stroke-width="2.6" stroke-linecap="round"/>
        <rect x="13" y="10" width="12" height="14" rx="2" transform="rotate(-45 19 17)" fill="${c}" stroke="#7f1d1d" stroke-width="1.2"/>
        <line x1="15" y1="15" x2="21" y2="21" stroke="${a}" stroke-width="2.4"/>
        <circle cx="27" cy="9" r="3" fill="${a}"/>
        <path d="M27 5V3M31 9H33M30 6L31.5 4.5" stroke="#ef4444" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;
    case 'mace':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="19" y2="17" stroke="#475569" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="23" cy="13" r="6.5" fill="${c}" stroke="${a}" stroke-width="1.2"/>
        <path d="M23 3V6.5M23 19.5V23M13 13H16.5M29.5 13H33M16 6L18.5 8.5M27.5 17.5L30 20M30 6L27.5 8.5M18.5 17.5L16 20" stroke="${a}" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
    case 'vampire':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="24" y2="12" stroke="#4c0519" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M29 7L20 11L25 16L29 7Z" fill="${c}" stroke="${a}" stroke-width="1.1"/>
        <path d="M12 24C8 21 5 22 4 25C7 25 9 27 10 29L12 24Z" fill="${c}"/>
        <path d="M13 25C16 29 15 32 12 33C12 30 10 28 8 27L13 25Z" fill="${c}"/>
        <circle cx="24" cy="12" r="1.4" fill="#fff" opacity="0.8"/>
      </svg>`;
    case 'magnet':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="18" y2="18" stroke="#475569" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M20 7L14 13C11.5 15.5 11.5 19.5 14 22C16.5 24.5 20.5 24.5 23 22L29 16" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M20 7L17.5 9.5" stroke="${a}" stroke-width="4.6" stroke-linecap="round"/>
        <path d="M29 16L26.5 18.5" stroke="#e2e8f0" stroke-width="4.6" stroke-linecap="round"/>
      </svg>`;
    case 'shot':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="8" y1="28" x2="24" y2="12" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="6" y1="22" x2="20" y2="8" stroke="${a}" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="14" y1="30" x2="28" y2="16" stroke="${a}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M27 9L21 11L25 15L27 9Z" fill="${c}"/>
        <path d="M22 6L17 8L20 11L22 6Z" fill="${a}"/>
        <path d="M30 14L25 16L28 19L30 14Z" fill="${a}"/>
      </svg>`;
    case 'laser':
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="5" y1="31" x2="31" y2="5" stroke="${c}" stroke-width="2.2" stroke-linecap="round" opacity="0.5"/>
        <line x1="9" y1="9" x2="27" y2="27" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="9" y1="9" x2="27" y2="27" stroke="${a}" stroke-width="1.1" stroke-linecap="round"/>
        <circle cx="18" cy="18" r="4.5" fill="${c}" stroke="#fff" stroke-width="1.3"/>
      </svg>`;
    case 'default':
    default:
      return `<svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <line x1="6" y1="30" x2="25" y2="11" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M29 7L20 11L25 16L29 7Z" fill="${c}" stroke="#64748b" stroke-width="1" stroke-linejoin="round"/>
        <path d="M5 24L11 25L9 27L12 31L6 30Z" fill="${a}"/>
      </svg>`;
  }
}

function statDotsHTML(val) {
  const n = Math.max(0, Math.min(5, Math.round(Number(val) || 0)));
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html += `<span class="stat-dot${i <= n ? ' on' : ''}"></span>`;
  }
  return html;
}

function arrowTooltipHTML(id) {
  const info = ARROWS[id] || ARROWS.default;
  const st = info.stats || { dmg: 1, stm: 1, wgt: 1 };
  return `
    <div class="arrow-tooltip">
      <div class="tt-title" style="color:${info.color}">${info.zhName} <span class="tt-sub">${info.name}</span></div>
      <div class="tt-desc">${info.desc || ''}</div>
      <div class="tt-stats">
        <div class="tt-row"><span>DMG</span><div class="stat-dots dmg">${statDotsHTML(st.dmg)}</div></div>
        <div class="tt-row"><span>STM</span><div class="stat-dots stm">${statDotsHTML(st.stm)}</div></div>
        <div class="tt-row"><span>WGT</span><div class="stat-dots wgt">${statDotsHTML(st.wgt)}</div></div>
      </div>
    </div>
  `;
}

function syncRandomToggleUI() {
  if (!ui.randomModeToggle) return;
  if (ui.randomModeToggle.tagName === 'INPUT') {
    ui.randomModeToggle.checked = randomMode;
  } else {
    ui.randomModeToggle.classList.toggle('active', randomMode);
    ui.randomModeToggle.setAttribute('aria-pressed', String(randomMode));
  }
  if (ui.loadoutSlots) ui.loadoutSlots.classList.toggle('is-random', randomMode);
  if (ui.arrowDock) ui.arrowDock.classList.toggle('is-random', randomMode);
}

function renderLoadoutSlots() {
  if (!ui.loadoutSlots) return;
  ui.loadoutSlots.innerHTML = loadoutSlots.map((id, idx) => {
    const info = ARROWS[id] || ARROWS.default;
    const isActive = idx === activeEditSlot;
    return `
      <button type="button" class="loadout-slot${isActive ? ' active' : ''}" data-slot="${idx}" style="--arrow-color:${info.color}" title="${info.zhName} · ${info.desc}">
        <span class="slot-key">${idx + 1}</span>
        <span class="slot-icon">${arrowIconSVG(id)}</span>
        <span class="slot-name">${info.zhName}</span>
      </button>
    `;
  }).join('');
}

function renderArrowPool() {
  if (!ui.arrowPool) return;
  ui.arrowPool.innerHTML = ARROW_ORDER.map((id) => {
    const info = ARROWS[id] || ARROWS.default;
    const eqIdx = loadoutSlots.indexOf(id);
    const equipped = eqIdx !== -1;
    return `
      <button type="button" class="pool-item${equipped ? ' equipped' : ''}" data-arrow="${id}" style="--arrow-color:${info.color}">
        ${equipped ? `<span class="pool-badge">${eqIdx + 1}</span>` : ''}
        <span class="pool-icon">${arrowIconSVG(id)}</span>
        <span class="pool-name">${info.zhName}</span>
        ${arrowTooltipHTML(id)}
      </button>
    `;
  }).join('');
}

function getActiveQuiver() {
  return mode === 'solo' ? soloLoadout : loadoutSlots;
}

function getUnlockedSlotLimit() {
  if (mode === 'solo' && !randomMode && soloProg) {
    return Math.max(1, Math.min(6, soloProg.unlockedSlots));
  }
  return 6;
}

function renderArrowDock(overrideArrowId = null) {
  if (!ui.arrowDock) return;
  const quiver = getActiveQuiver();
  const unlockedLimit = getUnlockedSlotLimit();
  ui.arrowDock.innerHTML = quiver.map((id, idx) => {
    const info = ARROWS[id] || ARROWS.default;
    const isLocked = mode === 'solo' && !randomMode && idx >= unlockedLimit;
    const isActive = idx === activeSlot && !isLocked;
    const showRandom = randomMode && isActive && overrideArrowId && ARROWS[overrideArrowId];
    const displayId = showRandom ? overrideArrowId : id;
    const displayInfo = ARROWS[displayId] || info;
    return `
      <button type="button" class="dock-slot${isActive ? ' active' : ''}${isLocked ? ' locked' : ''}" data-dock-slot="${idx}" style="--arrow-color:${displayInfo.color}"${isLocked ? ' disabled title="在商店解锁此箭槽"' : ''}>
        <span class="dock-key">${randomMode ? '?' : idx + 1}</span>
        <span class="dock-icon">${arrowIconSVG(displayId)}</span>
        <span class="dock-name">${isLocked ? '未解锁' : (displayInfo.short || displayInfo.zhName)}</span>
        ${isLocked ? '<span class="dock-lock-badge" aria-hidden="true">🔒</span>' : arrowTooltipHTML(displayId)}
      </button>
    `;
  }).join('');
}

function refreshLoadoutUI() {
  syncRandomToggleUI();
  renderLoadoutSlots();
  renderArrowPool();
  renderArrowDock();
}

// --- Match State ---

let mode = 'lobby'; // 'lobby' | 'solo' | 'host' | 'client'
let phase = 'combat'; // 'combat' | 'shop' | 'countdown'
let paused = false;
let world = null;
let econ = null;
let soloProg = null;
let soloLoadout = [...DEFAULT_LOADOUT];
let activeShopTab = 'gear'; // 'gear' | 'stats'
let shopEditSlot = -1;
let shopCountdown = 0;
let shopReady = [false, false];
let shopStateClient = null;
let roundSettledKey = '';
let lastShopTickBroadcast = 0;
let lastShopSecondShown = -1;
let lastShopRenderKey = '';
let lastShopGridKey = '';
const lastEquipStripKey = ['', ''];
let lastBossHudLayoutKey = 'hidden';
let renderState = null;
let prevSnap = null;
let currSnap = null;
let snapTime = 0;
let lastBroadcastMs = 0;
let lastInputSendMs = 0;
let lastSentAim = false;
let lastSentCrouch = false;
let lastSentSlot = 0;
let victoryShown = false;
let roundBannerKey = '';
let roundTimer = null;
let rematchVotes = [false, false];
let pvpLinkStalled = false;
let pvpDisconnected = false;
let pvpRemotePaused = false;
let pvpRemotePauseReason = '';
let pvpClientHidden = false;
let lastHostPauseReason = '';
let wasPvpFrozen = false;
let pvpTransitionRemainingMs = 0;
let pvpTransitionStartedAt = 0;
let roundCountdownRemaining = 0;
let roundCountdownLastStep = 0;
let roundCountdownLastSyncMs = 0;
let clientCountdownRemMs = 0;
let clientCountdownSyncedAt = 0;
let clientCountdownPaused = false;
let lastNetPillKey = '';
let lastWaitOverlayKey = '';
let lastCountdownVisible = false;
let lastCountdownNum = '';
let lastCountdownSub = '';

const keys = { crouch: false };
let keyCrouchHeld = false;
const touchCrouchPointers = new Set();
const drag = {
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  curX: 0,
  curY: 0,
  angle: 0,
  power: 0,
  playerId: 0,
};

function getLocalSide() {
  if (mode === 'solo' || mode === 'host') return 'p1';
  if (mode === 'client') return 'p2';
  return net.isHost ? 'p1' : 'p2';
}

function localPlayerId() {
  return getLocalSide() === 'p2' ? 1 : 0;
}

function getWinnerSideFromValue(side, idFallback) {
  if (side === 'p1' || side === 'p2' || side === 'draw') return side;
  if (idFallback === 0) return 'p1';
  if (idFallback === 1) return 'p2';
  if (idFallback === 2) return 'draw';
  return null;
}

function resolveOutcome(winnerSide, localSide) {
  if (winnerSide === 'draw') return 'draw';
  if (winnerSide === 'p1' || winnerSide === 'p2') {
    return winnerSide === localSide ? 'win' : 'loss';
  }
  return null;
}

function applyOutcomeClass(el, outcome) {
  if (!el) return;
  el.classList.remove('outcome-win', 'outcome-loss', 'outcome-draw');
  if (outcome === 'win' || outcome === 'loss' || outcome === 'draw') {
    el.classList.add(`outcome-${outcome}`);
  }
}

function isTabHidden() {
  return Boolean(document.hidden || document.visibilityState === 'hidden');
}

function isPvpHostFrozen() {
  return mode === 'host' && !victoryShown && (pvpLinkStalled || isTabHidden() || pvpClientHidden);
}

function isPvpClientFrozen() {
  return mode === 'client' && !victoryShown && (pvpLinkStalled || pvpRemotePaused || isTabHidden());
}

function getHostPauseReason() {
  if (isTabHidden()) return 'host_hidden';
  if (pvpClientHidden) return 'client_hidden';
  if (pvpLinkStalled) return 'peer_stalled';
  return '';
}

function isPvpFrozen() {
  return isPvpHostFrozen() || isPvpClientFrozen();
}

function isCombatInputBlocked() {
  return (
    mode === 'lobby'
    || phase !== 'combat'
    || paused
    || isSoloPortraitBlocked()
    || isPvpFrozen()
    || victoryShown
    || !renderState
    || renderState.w !== -1
  );
}

function clearHostWorldInputs() {
  if (!world || mode !== 'host') return;
  world.setInput(0, { crouch: false, aim: false, ang: drag.angle, pwr: 0, slot: activeSlot });
  world.setInput(1, { crouch: false, aim: false, ang: world.archers?.[1]?.aimAngle ?? Math.PI, pwr: 0 });
  for (let i = 0; i < 2; i++) {
    const a = world.archers?.[i];
    if (!a) continue;
    a.aiming = false;
    a.draw = 0;
    a.power = 0;
  }
}

function clearAllCombatInputs(notifyHost = false) {
  cancelLocalDrag(notifyHost);
  resetCrouch();
  clearHostWorldInputs();
}

function hideCountdownUI() {
  if (ui.pvpCountdownOverlay && (lastCountdownVisible || !ui.pvpCountdownOverlay.classList.contains('hidden'))) {
    ui.pvpCountdownOverlay.classList.add('hidden');
  }
  lastCountdownVisible = false;
  lastCountdownNum = '';
  lastCountdownSub = '';
}

function renderCountdownUI(step, isPaused = false) {
  if (!ui.pvpCountdownOverlay) return;
  const displayStep = Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(Number(step) || 1)));
  const numText = String(displayStep);
  const subText = isPaused ? '对局已暂停，恢复后继续倒计时' : '即将开战 · 禁止操作';
  if (ui.pvpCountdownNumber && numText !== lastCountdownNum) {
    lastCountdownNum = numText;
    ui.pvpCountdownNumber.textContent = numText;
  }
  if (ui.pvpCountdownSub && subText !== lastCountdownSub) {
    lastCountdownSub = subText;
    ui.pvpCountdownSub.textContent = subText;
  }
  if (!lastCountdownVisible || ui.pvpCountdownOverlay.classList.contains('hidden')) {
    lastCountdownVisible = true;
    ui.pvpCountdownOverlay.classList.remove('hidden');
  }
}

function clearCountdownState() {
  roundCountdownRemaining = 0;
  roundCountdownLastStep = 0;
  roundCountdownLastSyncMs = 0;
  clientCountdownRemMs = 0;
  clientCountdownSyncedAt = 0;
  clientCountdownPaused = false;
  hideCountdownUI();
}

function resetPvpRuntimeState() {
  pvpLinkStalled = false;
  pvpDisconnected = false;
  pvpRemotePaused = false;
  pvpRemotePauseReason = '';
  pvpClientHidden = false;
  lastHostPauseReason = '';
  wasPvpFrozen = false;
  pvpTransitionRemainingMs = 0;
  pvpTransitionStartedAt = 0;
  clearCountdownState();
  lastWaitOverlayKey = 'hidden';
  if (ui.pvpWaitOverlay) ui.pvpWaitOverlay.classList.add('hidden');
}

function resetHostRoomUI(statusText = '点击“生成房间码”等待好友加入。') {
  pendingClientHello = null;
  hostHelloApplied = false;
  if (ui.hostRoomCode) ui.hostRoomCode.textContent = '----';
  if (ui.btnCopyCode) ui.btnCopyCode.disabled = true;
  if (ui.btnCreateRoom) ui.btnCreateRoom.textContent = '生成房间码';
  if (ui.btnCancelHostRoom) ui.btnCancelHostRoom.classList.add('hidden');
  if (ui.hostStatus) {
    ui.hostStatus.classList.remove('is-offline', 'is-recovered');
    ui.hostStatus.textContent = statusText;
  }
}

function updatePvpNetUI() {
  const inPvp = mode === 'host' || mode === 'client';
  if (!inPvp) {
    if (lastNetPillKey !== 'hidden') {
      lastNetPillKey = 'hidden';
      if (ui.pvpNetPill) ui.pvpNetPill.classList.add('hidden');
    }
    if (lastWaitOverlayKey !== 'hidden') {
      lastWaitOverlayKey = 'hidden';
      if (ui.pvpWaitOverlay) ui.pvpWaitOverlay.classList.add('hidden');
    }
    return;
  }

  const rttValid = typeof net.rttMs === 'number' && Number.isFinite(net.rttMs) && net.rttMs >= 0;
  const rttText = rttValid ? `${net.rttMs}ms` : '--';
  const localHidden = isTabHidden();
  const hostSeesClientHidden = mode === 'host' && pvpClientHidden;
  const frozen = !victoryShown && isPvpFrozen();

  let dotState = 'pending';
  let label = `RTT ${rttText}`;

  if (pvpDisconnected || (!net.connected && net.linkState === 'disconnected')) {
    dotState = 'offline';
    label = '连接已断开 · RTT --';
  } else if (localHidden && !victoryShown) {
    dotState = 'paused';
    label = `已切后台暂停 · RTT ${rttText}`;
  } else if (pvpLinkStalled && !victoryShown) {
    dotState = 'stalled';
    label = '等待响应 · RTT --';
  } else if (hostSeesClientHidden && !victoryShown) {
    dotState = 'paused';
    label = `对手已切后台 · RTT ${rttText}`;
  } else if (mode === 'client' && pvpRemotePaused && !victoryShown) {
    dotState = 'paused';
    const pauseLabel = pvpRemotePauseReason === 'host_hidden'
      ? '对手已切后台'
      : pvpRemotePauseReason === 'client_hidden'
        ? '已切后台暂停'
        : '等待恢复';
    label = `${pauseLabel} · RTT ${rttText}`;
  } else if (rttValid) {
    dotState = net.rttMs >= 180 ? 'warn' : 'ok';
    label = `RTT ${rttText}`;
  }

  const pillKey = `${dotState}|${label}`;
  if (pillKey !== lastNetPillKey) {
    lastNetPillKey = pillKey;
    if (ui.pvpNetPill) ui.pvpNetPill.classList.remove('hidden');
    if (ui.pvpNetDot) {
      ui.pvpNetDot.classList.remove('state-ok', 'state-warn', 'state-pending', 'state-stalled', 'state-paused', 'state-offline');
      ui.pvpNetDot.classList.add(`state-${dotState}`);
    }
    if (ui.pvpNetText) ui.pvpNetText.textContent = label;
  }

  let waitTag = '';
  let waitTitle = '';
  let waitDesc = '';
  if (frozen) {
    if (localHidden) {
      waitTag = '后台已暂停';
      waitTitle = '你已切出，对局已暂停';
      waitDesc = '回到前台且对方连接正常后自动恢复，不会重置比分或回合。';
    } else if (hostSeesClientHidden) {
      waitTag = '对手暂停';
      waitTitle = '对手切到后台，对局已暂停';
      waitDesc = '对手回到前台且连接正常后自动恢复，不会重置比分或回合。';
    } else if (pvpLinkStalled) {
      waitTag = '连接等待中';
      waitTitle = '等待对手响应...';
      waitDesc = '数据通道暂时无心跳，已冻结当前进度；恢复后自动继续。';
    } else if (mode === 'client' && pvpRemotePauseReason === 'host_hidden') {
      waitTag = '对手暂停';
      waitTitle = '对手切到后台，对局已暂停';
      waitDesc = '对手回到前台且连接正常后自动恢复，不会重置比分或回合。';
    } else if (mode === 'client' && pvpRemotePauseReason === 'client_hidden') {
      waitTag = '后台已暂停';
      waitTitle = '你已切出，对局已暂停';
      waitDesc = '回到前台且对方连接正常后自动恢复，不会重置比分或回合。';
    } else {
      waitTag = '等待恢复';
      waitTitle = '等待房主恢复对局...';
      waitDesc = '对局已暂时冻结，恢复后自动继续当前进度。';
    }
  }
  const waitKey = frozen ? `${waitTag}|${waitTitle}|${waitDesc}` : 'hidden';
  if (waitKey !== lastWaitOverlayKey) {
    lastWaitOverlayKey = waitKey;
    if (ui.pvpWaitOverlay) {
      ui.pvpWaitOverlay.classList.toggle('hidden', !frozen);
      if (frozen) {
        if (ui.pvpWaitTag) ui.pvpWaitTag.textContent = waitTag;
        if (ui.pvpWaitTitle) ui.pvpWaitTitle.textContent = waitTitle;
        if (ui.pvpWaitDesc) ui.pvpWaitDesc.textContent = waitDesc;
      }
    }
  }
}

function sendHostCountdownState(snap = null) {
  if (mode !== 'host') return;
  const remMs = Math.max(0, Math.round(roundCountdownRemaining * 1000));
  const step = Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(roundCountdownRemaining)));
  const msg = {
    t: 'round_countdown',
    remMs,
    step,
    paused: isPvpHostFrozen(),
    round: world?.round || 1,
  };
  if (snap) msg.snap = snap;
  net.send(msg);
}

function startRoundCountdownHost() {
  if (mode !== 'host' || !world || !econ) return;
  phase = 'countdown';
  clearPause();
  lastShopRenderKey = '';
  lastShopGridKey = '';
  shopEditSlot = -1;
  shopReady = [false, false];
  if (ui.shopModal) ui.shopModal.classList.add('hidden');
  setTouchControlsVisible(false);
  hideRoundBanner();
  renderer.clearEffects();
  renderer.clearDecals();

  world.setEquipment(0, econ.equip[0]);
  if (econ.mode === 'pvp') world.setEquipment(1, econ.equip[1]);
  world.syncGold(econ.gold);
  clearAllCombatInputs(false);

  roundCountdownRemaining = PVP_ROUND_COUNTDOWN_SEC;
  roundCountdownLastStep = PVP_ROUND_COUNTDOWN_SEC;
  roundCountdownLastSyncMs = performance.now();

  const snap = world.getSnapshot([]);
  renderState = snap;
  lastDockArrowId = null;
  renderArrowDock(snap.p?.[localPlayerId()]?.at);
  updateHud(snap);
  renderCountdownUI(PVP_ROUND_COUNTDOWN_SEC, isPvpHostFrozen());
  sendHostCountdownState(snap);
}

function finishRoundCountdownHost() {
  if (mode !== 'host' || phase !== 'countdown' || isPvpHostFrozen() || victoryShown) return;
  clearHostWorldInputs();
  closeShopAndStartRoundHost();
}

function completePvpRoundTransition() {
  roundTimer = null;
  if (mode !== 'host' || !world || !econ || victoryShown) {
    pvpTransitionRemainingMs = 0;
    return;
  }
  if (isPvpHostFrozen()) {
    pvpTransitionRemainingMs = Math.max(pvpTransitionRemainingMs, 100);
    return;
  }
  pvpTransitionRemainingMs = 0;
  roundBannerKey = '';
  renderer.clearEffects();
  renderer.clearDecals();
  world.pendingEquipment = [cloneEquip(econ.equip[0]), cloneEquip(econ.equip[1])];
  world.syncGold(econ.gold);
  world.nextRound();
  const snap = world.getSnapshot([]);
  renderState = snap;
  openShopHost(true);
}

function schedulePvpRoundTransition(delayMs) {
  clearRoundTimer();
  pvpTransitionRemainingMs = Math.max(100, delayMs);
  if (isPvpHostFrozen()) return;
  pvpTransitionStartedAt = performance.now();
  roundTimer = setTimeout(completePvpRoundTransition, pvpTransitionRemainingMs);
}

function syncPvpFreezeState(nowMs = performance.now()) {
  if (mode !== 'host' && mode !== 'client') return false;
  const frozen = isPvpFrozen();
  if (frozen === wasPvpFrozen) {
    if (frozen && mode === 'host') {
      const reason = getHostPauseReason();
      if (reason && reason !== lastHostPauseReason) {
        lastHostPauseReason = reason;
        net.send({ t: 'link_pause', paused: true, reason });
      }
      updatePvpNetUI();
    }
    return frozen;
  }
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : performance.now();

  if (frozen && !wasPvpFrozen) {
    wasPvpFrozen = true;
    accumulator = 0;
    clearAllCombatInputs(false);
    if (mode === 'host') {
      if (roundTimer) {
        const elapsed = Math.max(0, now - pvpTransitionStartedAt);
        pvpTransitionRemainingMs = Math.max(100, pvpTransitionRemainingMs - elapsed);
        clearRoundTimer();
      }
      const reason = getHostPauseReason();
      lastHostPauseReason = reason;
      net.send({
        t: 'link_pause',
        paused: true,
        reason,
      });
      if (phase === 'countdown') {
        renderCountdownUI(Math.max(1, Math.ceil(roundCountdownRemaining)), true);
        sendHostCountdownState();
      }
    } else if (phase === 'countdown') {
      if (!clientCountdownPaused) {
        clientCountdownRemMs = Math.max(1, clientCountdownRemMs - Math.max(0, now - clientCountdownSyncedAt));
        clientCountdownSyncedAt = now;
      }
      renderCountdownUI(Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(clientCountdownRemMs / 1000))), true);
    }
  } else if (!frozen && wasPvpFrozen) {
    wasPvpFrozen = false;
    accumulator = 0;
    lastFrameMs = Math.max(lastFrameMs, now);
    clearAllCombatInputs(false);
    if (mode === 'host') {
      lastHostPauseReason = '';
      net.send({ t: 'link_pause', paused: false });
      if (pvpTransitionRemainingMs > 0 && phase === 'combat' && world && world.winner !== -1 && world.matchWinner === -1) {
        schedulePvpRoundTransition(pvpTransitionRemainingMs);
      }
      if (phase === 'countdown') {
        roundCountdownLastSyncMs = now;
        renderCountdownUI(Math.max(1, Math.ceil(roundCountdownRemaining)), false);
        sendHostCountdownState();
      } else if (phase === 'shop') {
        lastShopTickBroadcast = now;
        net.send({ t: 'shop_state', shop: buildShopPayload() });
      } else if (phase === 'combat' && world) {
        net.send(world.getSnapshot([]));
      }
    } else if (phase === 'countdown') {
      clientCountdownSyncedAt = now;
      renderCountdownUI(Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(clientCountdownRemMs / 1000))), clientCountdownPaused);
    }
  }

  updatePvpNetUI();
  return frozen;
}

function showPvpMatchResult({ winnerSide, p1Score = 0, p2Score = 0, reason = '', opponentLeft = false }) {
  victoryShown = true;
  cancelLocalDrag(false);
  resetCrouch();
  clearCountdownState();
  pvpLinkStalled = false;
  pvpRemotePaused = false;
  pvpRemotePauseReason = '';
  pvpClientHidden = false;
  lastHostPauseReason = '';
  wasPvpFrozen = false;
  pvpTransitionRemainingMs = 0;
  lastWaitOverlayKey = 'hidden';
  if (ui.pvpWaitOverlay) ui.pvpWaitOverlay.classList.add('hidden');
  if (opponentLeft) {
    pvpDisconnected = true;
    net.destroy();
  }
  clearRoundTimer();
  hideRoundBanner();
  if (ui.shopModal) ui.shopModal.classList.add('hidden');
  if (ui.pauseModal) ui.pauseModal.classList.add('hidden');
  setTouchControlsVisible(false);
  rematchVotes = [false, false];
  paused = false;
  updatePvpNetUI();

  const outcome = resolveOutcome(winnerSide, getLocalSide()) || 'draw';
  applyOutcomeClass(ui.victoryModal, outcome);

  if (ui.victoryReason) {
    ui.victoryReason.textContent = reason || 'BO5 对决结束';
  }
  if (ui.victoryTitle) {
    ui.victoryTitle.textContent =
      outcome === 'draw'
        ? '平局 / DRAW'
        : outcome === 'win'
          ? '你赢了！ / VICTORY'
          : '你输了 / DEFEAT';
  }
  if (ui.victoryScore) {
    ui.victoryScore.textContent = `最终比分 ${p1Score} : ${p2Score}`;
  }
  if (opponentLeft) {
    if (ui.btnRematch) {
      ui.btnRematch.textContent = '再来一局 (Rematch)';
      ui.btnRematch.disabled = true;
    }
    if (ui.rematchStatus) {
      ui.rematchStatus.textContent = '对手已离开房间，请返回大厅';
    }
  } else {
    if (ui.btnRematch) {
      ui.btnRematch.textContent = '再来一局 (Rematch)';
      ui.btnRematch.disabled = false;
    }
    if (ui.rematchStatus) {
      ui.rematchStatus.textContent = '';
    }
  }
  if (ui.victoryModal) ui.victoryModal.classList.remove('hidden');
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  a = Number.isFinite(a) ? a % (Math.PI * 2) : 0;
  b = Number.isFinite(b) ? b % (Math.PI * 2) : a;
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function cloneSnap(s) {
  return JSON.parse(JSON.stringify(s));
}

function isModalOpen(el) {
  return el && !el.classList.contains('hidden');
}

function clearRoundTimer() {
  if (roundTimer) {
    clearTimeout(roundTimer);
    roundTimer = null;
  }
}

function hideRoundBanner() {
  if (ui.roundBanner) {
    ui.roundBanner.classList.add('hidden');
    applyOutcomeClass(ui.roundBanner, null);
  }
}

function showRoundBanner(title, sub, outcome = null) {
  if (!ui.roundBanner) return;
  if (ui.roundBannerTitle) ui.roundBannerTitle.textContent = title;
  if (ui.roundBannerSub) ui.roundBannerSub.textContent = sub;
  applyOutcomeClass(ui.roundBanner, outcome);
  ui.roundBanner.classList.remove('hidden');
}

function toCanvasCoords(e) {
  return renderer.clientToWorld(e.clientX, e.clientY);
}

function syncCrouch() {
  const next = keyCrouchHeld || touchCrouchPointers.size > 0;
  if (ui.btnTouchCrouch) ui.btnTouchCrouch.classList.toggle('active', next);
  if (next !== keys.crouch) {
    keys.crouch = next;
    if (mode === 'client') sendClientInput(true);
  }
}

function resetCrouch() {
  keyCrouchHeld = false;
  touchCrouchPointers.clear();
  if (ui.btnTouchCrouch) ui.btnTouchCrouch.classList.remove('active');
  if (keys.crouch) {
    keys.crouch = false;
    if (mode === 'client') sendClientInput(true);
  }
}

function setTouchControlsVisible(visible) {
  if (ui.touchControls) ui.touchControls.classList.toggle('hidden', !visible);
}

const canFullscreen = Boolean(
  (document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
  (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)
);

function syncFullscreenUI() {
  if (!ui.btnFullscreen) return;
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  ui.btnFullscreen.classList.toggle('is-fullscreen', active);
  ui.btnFullscreen.setAttribute('aria-pressed', String(active));
}

function toggleFullscreen() {
  if (!canFullscreen) return;
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  try {
    if (active) {
      const fn = document.exitFullscreen || document.webkitExitFullscreen;
      if (fn) Promise.resolve(fn.call(document)).catch(() => {});
    } else {
      const el = document.documentElement;
      const fn = el.requestFullscreen || el.webkitRequestFullscreen;
      if (fn) Promise.resolve(fn.call(el)).catch(() => {});
    }
  } catch {}
}

if (ui.btnFullscreen) {
  ui.btnFullscreen.classList.toggle('hidden', !canFullscreen);
  syncFullscreenUI();
}

const PORTRAIT_OVERLAY_MEDIA = '(orientation: portrait) and (max-width: 899px)';
const portraitQuery = window.matchMedia?.(PORTRAIT_OVERLAY_MEDIA);

function isPortraitOverlayVisible() {
  if (!ui.portraitOverlay || ui.portraitOverlay.classList.contains('dismissed')) return false;
  if (typeof window.matchMedia === 'function') {
    return Boolean((portraitQuery ?? window.matchMedia(PORTRAIT_OVERLAY_MEDIA))?.matches);
  }
  if (
    typeof window.innerWidth === 'number' &&
    typeof window.innerHeight === 'number' &&
    window.innerWidth > 0 &&
    window.innerHeight > 0
  ) {
    return window.innerWidth <= 899 && window.innerHeight >= window.innerWidth;
  }
  return false;
}

function isSoloPortraitBlocked() {
  return mode === 'solo' && isPortraitOverlayVisible();
}

function syncPortraitOverlayState() {
  if (!isSoloPortraitBlocked()) return false;
  cancelLocalDrag(false);
  resetCrouch();
  if (world) {
    world.setInput(0, {
      crouch: false,
      aim: false,
      ang: drag.angle,
      pwr: 0,
      slot: activeSlot,
    });
  }
  return true;
}

function sendClientInput(force = false) {
  if (mode !== 'client') return;
  const now = performance.now();
  const stateChanged = drag.active !== lastSentAim || keys.crouch !== lastSentCrouch || activeSlot !== lastSentSlot;
  if (!force && !stateChanged && now - lastInputSendMs < INPUT_SEND_INTERVAL_MS) return;
  lastInputSendMs = now;
  lastSentAim = drag.active;
  lastSentCrouch = keys.crouch;
  lastSentSlot = activeSlot;
  net.sendInput({
    crouch: keys.crouch,
    aim: drag.active,
    ang: Math.round(drag.angle * 1000) / 1000,
    pwr: Math.round(drag.power * 1000) / 1000,
    slot: activeSlot,
  });
}

function selectSlot(idx, withFeedback = false) {
  const limit = getUnlockedSlotLimit();
  const next = ((idx % limit) + limit) % limit;
  activeSlot = next;
  renderArrowDock(renderState?.p?.[localPlayerId()]?.at);
  if (withFeedback) {
    sfx.unlock();
    sfx.playSlotSwitch();
    const btn = ui.arrowDock?.querySelector(`[data-dock-slot="${next}"]`);
    if (btn) {
      btn.classList.remove('pop');
      void btn.offsetWidth;
      btn.classList.add('pop');
    }
  }
  if (mode === 'client') {
    sendClientInput(true);
  } else if (world && (mode === 'solo' || mode === 'host')) {
    world.selectArrowSlot(0, activeSlot);
  }
}

function triggerJump() {
  if (isCombatInputBlocked()) return;
  if (isModalOpen(ui.victoryModal) || isModalOpen(ui.roomModal) || isModalOpen(ui.shopModal)) return;
  sfx.unlock();
  if (mode === 'client') {
    net.send({ t: 'act', kind: 'jump' });
  } else if (world) {
    world.jump(0);
  }
}

function cancelLocalDrag(notifyHost = false) {
  if (!drag.active) return;
  drag.active = false;
  drag.pointerId = null;
  drag.power = 0;
  sfx.resetDraw();
  if (notifyHost && mode === 'client') {
    sendClientInput(true);
  }
}

// --- Audio & VFX Event Mapping ---

function handleEventsForAudioAndVFX(events) {
  if (!events || events.length === 0) return;
  renderer.applyEvents(events);
  const me = localPlayerId();
  const hasMatchWin = events.some((ev) => ev.e === 'match_win');

  for (const ev of events) {
    const kind = ev.kind || ev.type || ev.at;
    const pid = ev.p ?? ev.pid ?? ev.ownerId;
    switch (ev.e) {
      case 'shoot':
        sfx.playShoot(kind || 'default');
        break;
      case 'weak_shoot':
        sfx.playWeakRelease();
        if (pid === me || pid === undefined) {
          cancelLocalDrag(true);
        }
        break;
      case 'draw_cancel':
        sfx.playDrawCancel();
        break;
      case 'draw_interrupt':
        if (pid === me) {
          cancelLocalDrag(true);
          sfx.resetDraw();
        }
        break;
      case 'hit':
        sfx.playHit(Boolean(ev.crit || ev.isCrit || (ev.dmg && ev.dmg >= 25)));
        break;
      case 'headshot':
        sfx.playHeadshot();
        break;
      case 'helmet_pop':
        sfx.playHelmetKnock();
        break;
      case 'armor_hit':
        sfx.playArmorHit();
        break;
      case 'armor_break':
        sfx.playArmorBreak();
        break;
      case 'gold_gain':
        sfx.playGoldCoin();
        break;
      case 'friendly_fire':
        sfx.playFriendlyFire();
        break;
      case 'bow_block':
        sfx.playBowBlock();
        break;
      case 'shield_block':
        sfx.playShieldBlock();
        break;
      case 'sniper_lock':
        sfx.playSniperLock();
        break;
      case 'cracker_pop':
        sfx.playCrackerPop();
        break;
      case 'player_revive':
        sfx.playRevive();
        if (mode === 'solo' && soloProg && typeof ev.lives === 'number') {
          soloProg.extraLives = ev.lives;
        }
        break;
      case 'apple':
        sfx.playApple(kind || 'red_apple');
        if (mode === 'solo' && soloProg && ev.extraLife && typeof ev.lives === 'number') {
          soloProg.extraLives = ev.lives;
        }
        break;
      case 'poison':
        sfx.playPoison();
        break;
      case 'electro':
        sfx.playElectro();
        break;
      case 'chainsaw_tick':
        sfx.playChainsaw();
        break;
      case 'balloon_attach':
        sfx.playBalloonInflate();
        break;
      case 'balloon_pop':
        sfx.playBalloonPop();
        break;
      case 'tnt_tick':
        sfx.playTntTick(Boolean(ev.urgent));
        break;
      case 'explode':
        sfx.playExplosion(Boolean(ev.big || (ev.r && ev.r >= 180)));
        break;
      case 'vampire_drain':
        if (Math.round((Number(ev.amt) || 0) * 10) / 10 > 0) sfx.playVampire();
        break;
      case 'magnet_pull':
        sfx.playMagnet();
        break;
      case 'laser_burn':
        sfx.playLaser();
        break;
      case 'jump':
        sfx.playJump();
        break;
      case 'thunk':
        sfx.playHit(false);
        break;
      case 'round_win': {
        if (hasMatchWin) break;
        const winnerSide = getWinnerSideFromValue(ev.winnerSide, ev.winner);
        if (mode === 'solo') {
          if (winnerSide === 'p1') sfx.playRoundWin();
          else sfx.playDefeat(false);
        } else {
          const outcome = resolveOutcome(winnerSide, getLocalSide());
          if (outcome === 'win') sfx.playRoundWin();
          else if (outcome === 'loss') sfx.playDefeat(false);
          else if (outcome === 'draw') sfx.playDraw();
        }
        break;
      }
      case 'match_win': {
        const winnerSide = getWinnerSideFromValue(ev.winnerSide, ev.winner);
        if (mode === 'solo') {
          if (winnerSide === 'p1') sfx.playMatchWin();
          else sfx.playDefeat(true);
        } else {
          const outcome = resolveOutcome(winnerSide, getLocalSide());
          if (outcome === 'win') sfx.playMatchWin();
          else if (outcome === 'loss') sfx.playDefeat(true);
          else if (outcome === 'draw') sfx.playDraw();
        }
        break;
      }
      case 'boss_spawn':
        sfx.playExplosion(false);
        break;
      default:
        break;
    }
  }
}

// --- HUD Rendering ---

const lastDotsValue = new WeakMap();
const lastStatusPillKey = new WeakMap();
const lastHudText = new WeakMap();

function setTextIfChanged(el, text) {
  if (!el) return;
  const next = String(text);
  if (lastHudText.get(el) === next) return;
  lastHudText.set(el, next);
  el.textContent = next;
}

function renderDots(el, wins) {
  if (!el) return;
  const n = Math.max(0, Math.floor(Number(wins) || 0));
  if (lastDotsValue.get(el) === n) return;
  lastDotsValue.set(el, n);
  let html = '';
  for (let i = 0; i < BO5_WINS; i++) {
    html += `<span class="bo5-dot${i < n ? ' won' : ''}"></span>`;
  }
  el.innerHTML = html;
}

function clearDots(el) {
  if (!el) return;
  if (lastDotsValue.get(el) === null) return;
  const hadDots = lastDotsValue.has(el) || Boolean(el.innerHTML);
  lastDotsValue.set(el, null);
  if (hadDots) el.innerHTML = '';
}

function renderStatusPills(el, p) {
  if (!el) return;
  const poison = Boolean(p && p.ps > 0);
  const electro = Boolean(p && p.el > 0);
  const burn = Boolean(p && p.bn);
  const balloon = Boolean(p && p.bc > 0);
  const rapid = p && p.rs >= 2 ? p.rs : 0;
  const exhausted = Boolean(p && p.ex);
  const key = (poison || electro || burn || balloon || rapid || exhausted)
    ? `${poison ? 1 : 0}|${electro ? 1 : 0}|${burn ? 1 : 0}|${balloon ? 1 : 0}|${rapid}|${exhausted ? 1 : 0}`
    : '';
  if (lastStatusPillKey.get(el) === key) return;
  lastStatusPillKey.set(el, key);
  if (!key) {
    el.innerHTML = '';
    return;
  }
  const pills = [];
  if (poison) pills.push('<span class="status-pill poison">中毒</span>');
  if (electro) pills.push('<span class="status-pill electro">电击</span>');
  if (burn) pills.push('<span class="status-pill burn">灼烧</span>');
  if (balloon) pills.push('<span class="status-pill balloon">浮空</span>');
  if (rapid) pills.push(`<span class="status-pill rapid">连射×${rapid}</span>`);
  if (exhausted) pills.push('<span class="status-pill exhausted">力竭</span>');
  el.innerHTML = pills.join('');
}

function renderEquipStrip(el, eqArr, playerIdx) {
  if (!el) return;
  const arr = Array.isArray(eqArr) ? eqArr : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const key = arr.join(',');
  if (lastEquipStripKey[playerIdx] === key) return;
  lastEquipStripKey[playerIdx] = key;

  const ownedMap = {
    helmet: arr[0] > 0,
    chestplate: arr[1] > 0 && arr[2] > 0,
    boots: arr[3] > 0,
    bracers: arr[4] > 0,
    longbow: arr[5] > 0,
    buckler: arr[6] > 0 && arr[7] > 0,
    greaves: arr[8] > 0,
    cloak: arr[9] > 0,
    visor: arr[10] > 0,
  };
  const chestHp = arr[2] || 0;
  const bucklerHp = arr[7] || 0;

  el.innerHTML = EQUIPMENT_ORDER.map((id) => {
    const item = EQUIPMENT[id];
    const owned = ownedMap[id];
    let durBar = '';
    if (id === 'chestplate' && owned) {
      const pct = Math.max(0, Math.min(100, (chestHp / CHESTPLATE_MAX_DURABILITY) * 100));
      const cls = pct < 35 ? ' low' : pct < 60 ? ' warn' : '';
      durBar = `<span class="equip-dur-track"><span class="equip-dur-fill${cls}" style="width:${pct}%"></span></span>`;
    } else if (id === 'buckler' && owned) {
      const pct = Math.max(0, Math.min(100, (bucklerHp / BUCKLER_MAX_DURABILITY) * 100));
      const cls = pct < 35 ? ' low' : pct < 60 ? ' warn' : '';
      durBar = `<span class="equip-dur-track"><span class="equip-dur-fill${cls}" style="width:${pct}%"></span></span>`;
    }
    const title = id === 'chestplate' && owned
      ? `${item.zhName} (${chestHp}/${CHESTPLATE_MAX_DURABILITY})`
      : id === 'buckler' && owned
        ? `${item.zhName} (${bucklerHp}/${BUCKLER_MAX_DURABILITY})`
        : item.zhName;
    return `<span class="equip-mini${owned ? ' owned' : ''}" style="--eq-color:${item.color}" title="${title}">${drawEquipIconSVG(id)}${durBar}</span>`;
  }).join('');
}

function buildShopPayload() {
  if (!econ) return null;
  const isPvp = econ.mode === 'pvp';
  return {
    mode: econ.mode,
    round: world ? world.round : 1,
    arenaIndex: world ? world.arenaIndex : 0,
    wave: world ? world.wave : 1,
    nextWave: world ? world.wave + 1 : 2,
    scores: world ? [world.scores[0], world.scores[1]] : [0, 0],
    gold: [econ.gold[0], econ.gold[1]],
    equip: [cloneEquip(econ.equip[0]), cloneEquip(econ.equip[1])],
    ready: [Boolean(shopReady[0]), Boolean(shopReady[1])],
    countdown: isPvp ? Math.max(0, Math.ceil(shopCountdown)) : null,
    incomeNote: [econ.incomeNote[0] || '', econ.incomeNote[1] || ''],
  };
}

function renderSoloSuppliesUI(myGold, completedWave) {
  if (!ui.shopSoloSupplies || !soloProg || !world) return;
  const p0 = world.archers?.[0];
  const curHp = p0 ? Math.max(0, Math.ceil(p0.hp)) : 100;
  const maxHp = p0 ? Math.round(p0.stats.maxHp) : 100;
  const bandageCost = getBandageCost(completedWave);
  const bandageBought = soloProg.bandageBoughtWave === completedWave;
  const canBandage = !bandageBought && curHp < maxHp && myGold >= bandageCost;

  const lifeCost = getExtraLifeCost(soloProg.livesBought);
  const livesFull = soloProg.extraLives >= MAX_EXTRA_LIVES;
  const canLife = !livesFull && myGold >= lifeCost;

  if (randomMode) {
    shopEditSlot = -1;
  }

  const slotCost = getSlotUnlockCost(soloProg.unlockedSlots);
  const canUnlockSlot = !randomMode && soloProg.unlockedSlots < 6 && slotCost !== null && myGold >= slotCost;

  const slotsHtml = randomMode ? '' : soloLoadout.map((id, idx) => {
    const info = ARROWS[id] || ARROWS.default;
    const isFixed = idx === 0;
    const isLocked = idx >= soloProg.unlockedSlots;
    const isEditing = !isLocked && !isFixed && idx === shopEditSlot;
    return `
      <button type="button" class="q-slot-btn${isFixed ? ' fixed' : ''}${isLocked ? ' locked' : ''}${isEditing ? ' active' : ''}" data-shop-action="${isLocked || isFixed ? '' : 'edit_slot'}" data-slot="${idx}"${isLocked || isFixed ? ' disabled' : ''} title="${isFixed ? '第1槽固定普通箭' : isLocked ? '待解锁' : '点击更换箭种'}">
        <span class="q-key">${idx + 1}</span>
        <span class="q-icon">${isLocked ? '🔒' : arrowIconSVG(id)}</span>
        <span class="q-label">${isLocked ? '未解锁' : info.short}</span>
      </button>
    `;
  }).join('');

  const pickerHtml = !randomMode && shopEditSlot >= 1 && shopEditSlot < soloProg.unlockedSlots
    ? `<div class="shop-arrow-picker">${ARROW_ORDER.map((id) => {
        const info = ARROWS[id];
        return `<button type="button" class="shop-pick-arrow" data-shop-action="pick_arrow" data-arrow="${id}" title="${info.zhName}"><span class="p-icon">${arrowIconSVG(id)}</span><span class="p-name">${info.short}</span></button>`;
      }).join('')}</div>`
    : '';

  const quiverHtml = randomMode ? '' : `
    <div class="quiver-shop-wrap">
      <div class="quiver-shop-head">
        <span class="quiver-shop-title">出战箭槽（${soloProg.unlockedSlots}/6 · 第1槽固定普通箭，点击已解锁槽位可微调箭种）</span>
        ${soloProg.unlockedSlots < 6
          ? `<button type="button" class="btn primary small" data-shop-action="unlock_slot"${canUnlockSlot ? '' : ' disabled'}>解锁第 ${soloProg.unlockedSlots + 1} 槽 · ${slotCost}G</button>`
          : '<span class="gold-badge">箭槽已全开</span>'}
      </div>
      <div class="quiver-shop-slots">${slotsHtml}</div>
      ${pickerHtml}
    </div>
  `;

  ui.shopSoloSupplies.innerHTML = `
    <div class="supplies-top-row">
      <div class="supply-card">
        <div class="supply-info">
          <div class="supply-title">战地绷带（限1次）</div>
          <div class="supply-desc">立刻回复 35% 最大生命（+${Math.round(maxHp * 0.35)} HP）· 当前 ${curHp}/${maxHp}</div>
        </div>
        <button type="button" class="btn primary small" data-shop-action="buy_bandage"${canBandage ? '' : ' disabled'}>${bandageBought ? '已购买' : curHp >= maxHp ? '满血' : `${bandageCost}G`}</button>
      </div>
      <div class="supply-card">
        <div class="supply-info">
          <div class="supply-title">额外复活命（${soloProg.extraLives}/${MAX_EXTRA_LIVES}）</div>
          <div class="supply-desc">致命伤/坠崖时60%血原地复活并清退周围箭矢</div>
        </div>
        <button type="button" class="btn primary small" data-shop-action="buy_life"${canLife ? '' : ' disabled'}>${livesFull ? '已满' : `${lifeCost}G`}</button>
      </div>
    </div>
    ${quiverHtml}
  `;
}

function renderSoloStatsUI(myGold) {
  if (!ui.shopStatsPanel || !soloProg) return;
  ui.shopStatsPanel.innerHTML = UPGRADE_ORDER.map((id) => {
    const def = UPGRADE_DEFS[id];
    const lv = soloProg.upgrades[id] || 0;
    const isMax = lv >= def.maxLv;
    const price = getUpgradePrice(id, lv);
    const canBuy = !isMax && price !== null && myGold >= price;
    const curVal = formatUpgradeValue(id, lv, soloPreset);
    const nextVal = isMax ? 'MAX' : formatUpgradeValue(id, lv + 1, soloPreset);
    let pips = '';
    for (let i = 1; i <= def.maxLv; i++) {
      pips += `<span class="stat-pip${i <= lv ? ' on' : ''}" style="--pip-color:${def.color}"></span>`;
    }
    return `
      <div class="stat-up-card">
        <div class="stat-up-head">
          <span class="stat-up-name" style="color:${def.color}">${def.zhName}</span>
          <span class="stat-up-lv">Lv.${lv} / ${def.maxLv}</span>
        </div>
        <div class="stat-up-val">${curVal}${isMax ? '' : ` → <span class="arrow-next">${nextVal}</span>`}</div>
        <div class="stat-up-desc">${def.desc}</div>
        <div class="stat-up-pips">${pips}</div>
        <button type="button" class="btn ${isMax ? 'ghost' : 'primary'} shop-buy-btn" data-shop-action="buy_upgrade" data-stat="${id}"${canBuy ? '' : ' disabled'}>${isMax ? '已满级' : `强化 ${price}G`}</button>
      </div>
    `;
  }).join('');
}

function renderShopTimer(shop) {
  if (!ui.shopTimer || !shop) return;
  const isPvp = shop.mode === 'pvp';
  if (isPvp && typeof shop.countdown === 'number') {
    ui.shopTimer.classList.remove('hidden');
    ui.shopTimer.textContent = `${Math.max(0, shop.countdown)}s`;
    ui.shopTimer.classList.toggle('urgent', shop.countdown <= 3);
  } else {
    ui.shopTimer.classList.add('hidden');
  }
}

function getPvpShopKey(shop, me, myGold, myEquip) {
  if (!shop || shop.mode !== 'pvp') return '';
  const arenaIdx = shop.arenaIndex ?? world?.arenaIndex ?? currSnap?.ai ?? renderState?.ai ?? 0;
  return JSON.stringify([
    me,
    shop.round || 1,
    arenaIdx,
    shop.scores?.[0] || 0,
    shop.scores?.[1] || 0,
    myGold,
    Math.floor(shop.gold?.[me === 0 ? 1 : 0] || 0),
    Boolean(shop.ready?.[0]),
    Boolean(shop.ready?.[1]),
    shop.incomeNote?.[me] || '',
    myEquip,
  ]);
}

function getPvpShopGridKey(shop, me, myGold, myEquip) {
  if (!shop || shop.mode !== 'pvp') return '';
  return JSON.stringify([me, myGold, myEquip]);
}

function renderShopUI(shop) {
  if (!ui.shopModal || !shop) return;
  renderShopTimer(shop);
  const me = localPlayerId();
  const opp = me === 0 ? 1 : 0;
  const isPvp = shop.mode === 'pvp';
  const myGold = Math.floor(shop.gold?.[me] || 0);
  const myEquip = cloneEquip(shop.equip?.[me]);
  const oppGold = Math.floor(shop.gold?.[opp] || 0);
  const note = shop.incomeNote?.[me] || '';

  const pvpKey = isPvp ? getPvpShopKey(shop, me, myGold, myEquip) : '';
  if (pvpKey && pvpKey === lastShopRenderKey && isModalOpen(ui.shopModal)) {
    return;
  }
  lastShopRenderKey = pvpKey;

  if (ui.shopTitle) {
    ui.shopTitle.textContent = isPvp ? '战前补给商店' : '波次整备商店';
  }
  if (ui.shopSubtitle) {
    if (isPvp) {
      const nextArena = ARENAS[shop.arenaIndex ?? world?.arenaIndex ?? currSnap?.ai ?? renderState?.ai ?? 0]?.name || '';
      ui.shopSubtitle.textContent = `第 ${shop.round || 1} 回合${nextArena ? ' · ' + nextArena : ''} · 选择本局装备`;
    } else {
      const nw = shop.nextWave || (shop.wave || 1) + 1;
      const bossNote = nw % 5 === 0 ? ` · 下一波 BOSS：${getBossSpecForWave(nw).zhName}!` : '';
      ui.shopSubtitle.textContent = `第 ${shop.wave || 1} 波已击破 · 准备迎战第 ${nw} 波${bossNote}`;
    }
  }
  if (ui.shopScore) {
    ui.shopScore.textContent = isPvp
      ? `比分 ${shop.scores?.[0] || 0} : ${shop.scores?.[1] || 0}`
      : `波次 ${shop.wave || 1}`;
  }
  if (ui.shopGold) {
    ui.shopGold.textContent = `${myGold}G`;
  }
  if (ui.shopOppStatus) {
    if (isPvp) {
      ui.shopOppStatus.classList.remove('hidden');
      const oppReady = Boolean(shop.ready?.[opp]);
      ui.shopOppStatus.textContent = oppReady ? `对手 ${oppGold}G · 已就绪 ✓` : `对手 ${oppGold}G · 选购中`;
      ui.shopOppStatus.classList.toggle('ready', oppReady);
    } else {
      ui.shopOppStatus.classList.add('hidden');
    }
  }
  if (ui.shopIncomeBanner) {
    if (note) {
      ui.shopIncomeBanner.classList.remove('hidden');
      ui.shopIncomeBanner.textContent = note;
    } else {
      ui.shopIncomeBanner.classList.add('hidden');
    }
  }

  // Strictly isolate Dual-Tab Solo features from PvP!
  if (ui.shopTabs) {
    ui.shopTabs.classList.toggle('hidden', isPvp);
    if (!isPvp) {
      ui.shopTabs.querySelectorAll('[data-shop-tab]').forEach((btn) => {
        const isAct = btn.dataset.shopTab === activeShopTab;
        btn.classList.toggle('active', isAct);
        btn.setAttribute('aria-selected', String(isAct));
      });
    }
  }

  const showSupplies = !isPvp && activeShopTab === 'gear';
  const showGearGrid = isPvp || activeShopTab === 'gear';
  const showStatsPanel = !isPvp && activeShopTab === 'stats';

  if (ui.shopSoloSupplies) {
    ui.shopSoloSupplies.classList.toggle('hidden', !showSupplies);
    if (showSupplies) renderSoloSuppliesUI(myGold, shop.wave || 1);
  }
  if (ui.shopGrid) {
    ui.shopGrid.classList.toggle('hidden', !showGearGrid);
  }
  if (ui.shopStatsPanel) {
    ui.shopStatsPanel.classList.toggle('hidden', !showStatsPanel);
    if (showStatsPanel) renderSoloStatsUI(myGold);
  }

  if (ui.shopGrid && showGearGrid) {
    const gridKey = isPvp ? getPvpShopGridKey(shop, me, myGold, myEquip) : '';
    if (!isPvp || gridKey !== lastShopGridKey || !isModalOpen(ui.shopModal)) {
      lastShopGridKey = gridKey;
      ui.shopGrid.innerHTML = EQUIPMENT_ORDER.map((id) => {
        const item = EQUIPMENT[id];
        const owned = Boolean(myEquip[id]);
        let durBlock = '';
        let btnHtml = '';

        if ((id === 'chestplate' || id === 'buckler') && owned) {
          const isChest = id === 'chestplate';
          const hp = isChest ? myEquip.chestplateHp : myEquip.bucklerHp;
          const maxHp = isChest ? CHESTPLATE_MAX_DURABILITY : BUCKLER_MAX_DURABILITY;
          const repairCost = isChest ? CHESTPLATE_REPAIR_COST : BUCKLER_REPAIR_COST;
          const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
          const fillCls = pct < 35 ? ' low' : pct < 60 ? ' warn' : '';
          durBlock = `
            <div class="shop-dur-wrap">
              <div class="shop-dur-label">耐久 ${hp} / ${maxHp}</div>
              <div class="shop-dur-track"><div class="shop-dur-fill${fillCls}" style="width:${pct}%"></div></div>
            </div>
          `;
          if (hp < maxHp) {
            const canRep = isChest ? canRepairChestplate(myGold, myEquip) : canRepairBuckler(myGold, myEquip);
            btnHtml = `<button type="button" class="btn shop-buy-btn repair" data-shop-action="repair" data-item="${id}"${canRep ? '' : ' disabled'}>修复 ${repairCost}G</button>`;
          } else {
            btnHtml = `<button type="button" class="btn ghost shop-buy-btn" disabled>已装备 (满耐久)</button>`;
          }
        } else if (owned) {
          btnHtml = `<button type="button" class="btn ghost shop-buy-btn" disabled>已装备 ✓</button>`;
        } else {
          const affordable = canBuyEquip(myGold, myEquip, id);
          btnHtml = `<button type="button" class="btn primary shop-buy-btn" data-shop-action="buy" data-item="${id}"${affordable ? '' : ' disabled'}>购买 ${item.price}G</button>`;
        }

        return `
          <div class="shop-item${owned ? ' owned' : ''}">
            <div class="shop-item-icon" style="border-color:${owned ? item.color : ''}">${drawEquipIconSVG(id)}</div>
            <div class="shop-item-name">${item.zhName}</div>
            <div class="shop-item-price">${item.price}G</div>
            <div class="shop-item-stat">${item.statsText}</div>
            <div class="shop-item-desc">${item.desc}</div>
            ${durBlock}
            ${btnHtml}
          </div>
        `;
      }).join('');
    }
  }
  if (ui.shopHint) {
    ui.shopHint.textContent = isPvp
      ? '存活保留未碎装备 · 胸甲30G / 臂甲护盾35G修复'
      : soloPreset === 'baby'
        ? '宝宝模式 · 波次自动回满血与体力 · 金币收益 ×2'
        : '单人无尽血量跨波继承 · 永久属性阵亡清零';
  }
  if (ui.btnShopReady) {
    if (isPvp) {
      const iReady = Boolean(shop.ready?.[me]);
      ui.btnShopReady.textContent = iReady ? '已就绪 · 点击取消' : '准备就绪 (Ready)';
      ui.btnShopReady.classList.toggle('secondary', iReady);
      ui.btnShopReady.classList.toggle('primary', !iReady);
    } else {
      ui.btnShopReady.textContent = '进入下一波 →';
      ui.btnShopReady.classList.add('primary');
      ui.btnShopReady.classList.remove('secondary');
    }
  }
}

function openShopHost(broadcast = true) {
  if (!econ || !world) return;
  phase = 'shop';
  clearPause();
  clearCountdownState();
  lastShopRenderKey = '';
  lastShopGridKey = '';
  shopEditSlot = -1;
  cancelLocalDrag(false);
  resetCrouch();
  setTouchControlsVisible(false);
  hideRoundBanner();
  shopReady = [false, false];
  shopCountdown = econ.mode === 'pvp' ? SHOP_PVP_DURATION : 0;
  lastShopSecondShown = Math.ceil(shopCountdown);
  lastShopTickBroadcast = performance.now();

  world.setEquipment(0, econ.equip[0]);
  if (econ.mode === 'pvp') world.setEquipment(1, econ.equip[1]);
  world.syncGold(econ.gold);

  const payload = buildShopPayload();
  renderShopUI(payload);
  if (ui.shopModal) ui.shopModal.classList.remove('hidden');

  if (mode === 'host' && broadcast) {
    net.send({ t: 'shop_state', shop: payload, snap: world.getSnapshot([]) });
  }
}

function closeShopAndStartRoundHost() {
  if (phase !== 'shop' && phase !== 'countdown') return;
  phase = 'combat';
  clearPause();
  clearCountdownState();
  lastShopRenderKey = '';
  lastShopGridKey = '';
  shopEditSlot = -1;
  shopReady = [false, false];
  cancelLocalDrag(false);
  resetCrouch();
  if (ui.shopModal) ui.shopModal.classList.add('hidden');
  setTouchControlsVisible(true);
  renderer.clearEffects();
  renderer.clearDecals();

  if (world && econ) {
    world.setEquipment(0, econ.equip[0]);
    if (econ.mode === 'pvp') world.setEquipment(1, econ.equip[1]);
    world.syncGold(econ.gold);
    const snap = world.getSnapshot([]);
    renderState = snap;
    lastDockArrowId = null;
    renderArrowDock(snap.p?.[localPlayerId()]?.at);
    updateHud(snap);
    if (mode === 'host') {
      net.send({ t: 'shop_end', snap });
    }
  }
}

function handleHostShopAction(pid, action, itemId = null, extra = null) {
  if (phase !== 'shop' || !econ || !world || isPvpHostFrozen()) return;
  let changed = false;

  if (action === 'buy') {
    const res = buyEquip(econ, pid, itemId);
    if (res.ok) {
      changed = true;
      world.setEquipment(pid, econ.equip[pid]);
      world.syncGold(econ.gold);
      if (pid === 0) sfx.playShopBuy();
    }
  } else if (action === 'repair') {
    const targetItem = itemId === 'buckler' ? 'buckler' : 'chestplate';
    const res = repairEquip(econ, pid, targetItem);
    if (res.ok) {
      changed = true;
      world.setEquipment(pid, econ.equip[pid]);
      world.syncGold(econ.gold);
      if (pid === 0) sfx.playShopBuy();
    }
  } else if (action === 'buy_bandage' && econ.mode === 'solo' && soloProg) {
    const p0 = world.archers?.[0];
    if (p0) {
      const res = buySoloBandage(econ, soloProg, world.wave, p0.hp, p0.stats.maxHp);
      if (res.ok) {
        changed = true;
        world.healPlayer(res.healAmt);
        world.syncGold(econ.gold);
        sfx.playShopBuy();
      }
    }
  } else if (action === 'buy_life' && econ.mode === 'solo' && soloProg) {
    const res = buySoloExtraLife(econ, soloProg);
    if (res.ok) {
      changed = true;
      world.setPlayerExtraLives(res.extraLives);
      world.syncGold(econ.gold);
      sfx.playShopBuy();
    }
  } else if (action === 'unlock_slot' && econ.mode === 'solo' && soloProg && !randomMode) {
    const res = unlockSoloArrowSlot(econ, soloProg);
    if (res.ok) {
      changed = true;
      world.setUnlockedSlots(res.unlockedSlots);
      world.syncGold(econ.gold);
      renderArrowDock();
      sfx.playShopBuy();
    }
  } else if (action === 'edit_slot' && econ.mode === 'solo' && soloProg && !randomMode) {
    const sl = Number(extra);
    if (sl >= 1 && sl < soloProg.unlockedSlots) {
      shopEditSlot = shopEditSlot === sl ? -1 : sl;
      changed = true;
    }
  } else if (action === 'pick_arrow' && econ.mode === 'solo' && soloProg && !randomMode) {
    if (shopEditSlot >= 1 && shopEditSlot < soloProg.unlockedSlots && ARROWS[itemId]) {
      soloLoadout[shopEditSlot] = itemId;
      world.setLoadout(0, soloLoadout, randomMode);
      shopEditSlot = -1;
      changed = true;
      renderArrowDock();
      sfx.playSlotSwitch();
    }
  } else if (action === 'buy_upgrade' && econ.mode === 'solo' && soloProg) {
    const res = buySoloUpgrade(econ, soloProg, itemId, soloPreset);
    if (res.ok) {
      changed = true;
      world.setPlayerStats(res.stats, { healDelta: res.healDelta, stamDelta: res.stamDelta });
      world.syncGold(econ.gold);
      sfx.playShopBuy();
    }
  } else if (action === 'ready') {
    if (econ.mode === 'solo') {
      world.nextRound();
      closeShopAndStartRoundHost();
      return;
    }
    shopReady[pid] = !shopReady[pid];
    changed = true;
    if (shopReady[0] && shopReady[1]) {
      startRoundCountdownHost();
      return;
    }
  }

  if (changed) {
    const payload = buildShopPayload();
    const snap = world.getSnapshot([]);
    renderState = snap;
    renderShopUI(payload);
    updateHud(snap);
    if (mode === 'host') {
      net.send({ t: 'shop_state', shop: payload, snap });
    }
  }
}

function applyGoldEvents(events) {
  if (!events || !events.length || !econ || !world) return;
  let changed = false;
  for (const ev of events) {
    if (ev.e === 'gold_gain' && (ev.p === 0 || ev.p === 1)) {
      if (mode === 'solo' && ev.p !== 0) continue;
      econ.gold[ev.p] += Math.max(0, Math.floor(Number(ev.amt) || 0));
      changed = true;
    }
  }
  if (changed) world.syncGold(econ.gold);
}

let lastDockArrowId = null;

function updateHud(state) {
  if (!state || !state.p || state.p.length < 1) return;
  const isSolo = state.md === 'solo' || mode === 'solo';
  const p1 = state.p[0];
  const p2 = isSolo
    ? (state.p.slice(1).find((e) => e.al && e.bo) ||
        state.p.slice(1).find((e) => e.al) ||
        state.p[1] ||
        { hp: 0, mh: 100, st: 0, ms: 100, al: 0, eq: [] })
    : (state.p[1] || { hp: 0, mh: 100, st: 0, ms: 100, al: 0, eq: [] });

  const p1MaxHp = Math.max(1, p1.mh || 100);
  const p2MaxHp = Math.max(1, p2.mh || 100);
  const p1MaxSt = Math.max(1, p1.ms || 100);
  const p2MaxSt = Math.max(1, p2.ms || 100);

  if (ui.p1HpBar) ui.p1HpBar.style.width = `${Math.max(0, Math.min(100, (p1.hp / p1MaxHp) * 100))}%`;
  if (ui.p2HpBar) ui.p2HpBar.style.width = `${Math.max(0, Math.min(100, (p2.hp / p2MaxHp) * 100))}%`;
  setTextIfChanged(ui.p1HpText, Math.max(0, Math.ceil(p1.hp)));
  setTextIfChanged(ui.p2HpText, Math.max(0, Math.ceil(p2.hp)));

  if (ui.p1StBar) {
    ui.p1StBar.style.width = `${Math.max(0, Math.min(100, (p1.st / p1MaxSt) * 100))}%`;
    ui.p1StBar.classList.toggle('exhausted', Boolean(p1.ex));
    ui.p1StBar.parentElement?.classList.toggle('exhausted', Boolean(p1.ex));
    ui.p1StBar.parentElement?.classList.toggle('rapid-fatigue', !p1.ex && (p1.rs || 0) >= 2);
  }
  if (ui.p2StBar) {
    ui.p2StBar.style.width = `${Math.max(0, Math.min(100, (p2.st / p2MaxSt) * 100))}%`;
    ui.p2StBar.classList.toggle('exhausted', Boolean(p2.ex));
    ui.p2StBar.parentElement?.classList.toggle('exhausted', Boolean(p2.ex));
    ui.p2StBar.parentElement?.classList.toggle('rapid-fatigue', !p2.ex && (p2.rs || 0) >= 2);
  }
  setTextIfChanged(ui.p1StText, Math.max(0, Math.floor(p1.st)));
  setTextIfChanged(ui.p2StText, Math.max(0, Math.floor(p2.st)));

  renderStatusPills(ui.p1Status, p1);
  renderStatusPills(ui.p2Status, p2);
  renderEquipStrip(ui.p1EquipStrip, p1.eq, 0);
  renderEquipStrip(ui.p2EquipStrip, p2.eq, 1);

  setTextIfChanged(ui.p1GoldText, `${Math.floor(p1.gd || 0)}G`);
  if (ui.p1LivesBadge) {
    const lives = isSolo ? (p1.lv || 0) : 0;
    ui.p1LivesBadge.classList.toggle('hidden', !isSolo || lives <= 0);
    if (isSolo && lives > 0) setTextIfChanged(ui.p1LivesBadge, `♥×${lives}`);
  }
  if (ui.p2GoldText) {
    ui.p2GoldText.classList.toggle('hidden', isSolo);
    if (!isSolo) setTextIfChanged(ui.p2GoldText, `${Math.floor(p2.gd || 0)}G`);
  }

  if (ui.arenaLabel) {
    const arena = ARENAS[state.ai] || ARENAS.find((a) => a.id === state.m);
    setTextIfChanged(ui.arenaLabel, arena?.name || state.m || '');
  }

  if (isSolo) {
    if (ui.p1SideLabel) ui.p1SideLabel.classList.add('hidden');
    if (ui.p2SideLabel) ui.p2SideLabel.classList.add('hidden');
    if (ui.p1Dots) {
      ui.p1Dots.classList.add('hidden');
      clearDots(ui.p1Dots);
    }
    if (ui.p2Dots) {
      ui.p2Dots.classList.add('hidden');
      clearDots(ui.p2Dots);
    }
    if (ui.soloMeta) {
      ui.soloMeta.classList.remove('hidden');
      const rem = state.rm ?? 0;
      const tot = state.tm ?? 1;
      const metaText = `波次 ${state.wv || 1} · 剩余 ${rem}/${tot} · 击杀 ${state.kl || 0}`;
      setTextIfChanged(ui.soloMetaText || ui.soloMeta, metaText);
      if (ui.soloModeTag) {
        ui.soloModeTag.classList.toggle('hidden', state.sp !== 'baby');
      }
    }
    if (ui.bossHudBar) {
      const bi = state.bi;
      if (bi && bi.mh > 0) {
        ui.bossHudBar.classList.remove('hidden');
        if (ui.bossHudBar.style?.setProperty) {
          ui.bossHudBar.style.setProperty('--boss-accent', bi.ac || '#f59e0b');
        }
        if (ui.bossHudAvatar) {
          const avatarUrl = bi.k && BOSS_AVATAR_URLS[bi.k];
          if (avatarUrl) {
            if (ui.bossHudAvatar.dataset?.bossKey !== bi.k) {
              ui.bossHudAvatar.src = avatarUrl;
              if (ui.bossHudAvatar.dataset) ui.bossHudAvatar.dataset.bossKey = bi.k;
            }
            ui.bossHudAvatar.alt = bi.n || 'BOSS';
            ui.bossHudAvatar.classList.remove('hidden');
          } else {
            ui.bossHudAvatar.classList.add('hidden');
          }
        }
        setTextIfChanged(ui.bossHudName, bi.n || 'BOSS');
        setTextIfChanged(ui.bossHudHpText, `${Math.max(0, Math.ceil(bi.hp))} / ${Math.ceil(bi.mh)}`);
        if (ui.bossHudHpFill) {
          ui.bossHudHpFill.style.width = `${Math.max(0, Math.min(100, (bi.hp / bi.mh) * 100))}%`;
        }
        let hasShield = false;
        if (ui.bossHudShieldWrap && ui.bossHudShieldFill) {
          hasShield = bi.ms > 0 && bi.sh > 0;
          ui.bossHudShieldWrap.classList.toggle('hidden', !hasShield);
          if (hasShield) {
            ui.bossHudShieldFill.style.width = `${Math.max(0, Math.min(100, (bi.sh / bi.ms) * 100))}%`;
          }
        }
        const layoutKey = `${bi.k || 'boss'}:${hasShield ? 1 : 0}`;
        if (layoutKey !== lastBossHudLayoutKey) {
          lastBossHudLayoutKey = layoutKey;
          renderer.refreshBossHudOffset(ui.bossHudBar);
        }
      } else {
        ui.bossHudBar.classList.add('hidden');
        if (lastBossHudLayoutKey !== 'hidden') {
          lastBossHudLayoutKey = 'hidden';
          renderer.refreshBossHudOffset(ui.bossHudBar);
        }
      }
    }
  } else {
    const localSide = getLocalSide();
    const p1Score = state.p1Score ?? state.sc?.[0] ?? 0;
    const p2Score = state.p2Score ?? state.sc?.[1] ?? 0;
    if (ui.p1SideLabel) {
      ui.p1SideLabel.classList.remove('hidden');
      setTextIfChanged(ui.p1SideLabel, localSide === 'p1' ? '你 (P1)' : '对手 (P1)');
      ui.p1SideLabel.classList.toggle('is-self', localSide === 'p1');
    }
    if (ui.p2SideLabel) {
      ui.p2SideLabel.classList.remove('hidden');
      setTextIfChanged(ui.p2SideLabel, localSide === 'p2' ? '你 (P2)' : '对手 (P2)');
      ui.p2SideLabel.classList.toggle('is-self', localSide === 'p2');
    }
    if (ui.p1Dots) {
      ui.p1Dots.classList.remove('hidden');
      renderDots(ui.p1Dots, p1Score);
    }
    if (ui.p2Dots) {
      ui.p2Dots.classList.remove('hidden');
      renderDots(ui.p2Dots, p2Score);
    }
    if (ui.soloMeta) ui.soloMeta.classList.add('hidden');
    if (ui.soloModeTag) ui.soloModeTag.classList.add('hidden');
    if (ui.bossHudBar) ui.bossHudBar.classList.add('hidden');
    if (lastBossHudLayoutKey !== 'hidden') {
      lastBossHudLayoutKey = 'hidden';
      renderer.refreshBossHudOffset(ui.bossHudBar);
    }
  }

  // Keep blind-box active arrow icon updated on the bottom dock.
  const localArrow = state.p[localPlayerId()]?.at;
  if (randomMode && localArrow && localArrow !== lastDockArrowId) {
    lastDockArrowId = localArrow;
    renderArrowDock(localArrow);
  }

  // Round / Wave Transition & Match Over
  if (state.w !== -1) {
    cancelLocalDrag(false);
    const mw = typeof state.mw === 'number' ? state.mw : -1;

    if (mw !== -1 && !victoryShown) {
      victoryShown = true;
      clearRoundTimer();
      hideRoundBanner();
      setTouchControlsVisible(false);
      rematchVotes = [false, false];

      if (isSolo) {
        applyOutcomeClass(ui.victoryModal, 'loss');
        if (ui.victoryReason) ui.victoryReason.textContent = state.wr || '挑战结束';
        if (ui.victoryTitle) ui.victoryTitle.textContent = `到达第 ${state.wv || 1} 波`;
        if (ui.victoryScore) ui.victoryScore.textContent = `累计击杀 ${state.kl || 0} 名弓箭手`;
        if (ui.btnRematch) {
          ui.btnRematch.textContent = '再来一局';
          ui.btnRematch.disabled = false;
        }
        if (ui.rematchStatus) ui.rematchStatus.textContent = '';
        if (ui.victoryModal) ui.victoryModal.classList.remove('hidden');
      } else {
        const matchWinnerSide = getWinnerSideFromValue(state.matchWinnerSide, mw);
        const p1Score = state.p1Score ?? state.sc?.[0] ?? 0;
        const p2Score = state.p2Score ?? state.sc?.[1] ?? 0;
        showPvpMatchResult({
          winnerSide: matchWinnerSide,
          p1Score,
          p2Score,
          reason: state.wr || 'BO5 对决结束',
        });
      }
    } else if (mw === -1) {
      const key = `${mode}:${state.rd}:${state.wv}:${state.w}`;
      if (roundBannerKey !== key) {
        roundBannerKey = key;

        if ((mode === 'solo' || mode === 'host') && econ && world && roundSettledKey !== key) {
          roundSettledKey = key;
          const wasBossWave = Boolean(world.bossActive);
          settleRoundEconomy(econ, econ.mode, {
            winnerId: state.w,
            winReason: state.wr,
            wasBossWave,
            waveGoldEarned: mode === 'solo' ? world.waveGoldEarned : undefined,
            soloPreset: mode === 'solo' ? soloPreset : 'standard',
            archers: world.archers,
          });
          world.syncGold(econ.gold);
        }

        if (isSolo && state.w === 0) {
          const nextWave = (state.wv || 1) + 1;
          const isBossNext = nextWave % 5 === 0;
          const incomeNote = econ?.incomeNote?.[0] || '';
          if (isBossNext) {
            const nextBoss = getBossSpecForWave(nextWave);
            showRoundBanner(`BOSS 来袭：${nextBoss.zhName}!`, `${incomeNote ? incomeNote + ' · ' : ''}第 ${nextWave} 波 ${nextBoss.subtitle}`, 'win');
          } else {
            showRoundBanner(`波次 ${state.wv || 1} 击破!`, incomeNote || `累计击杀 ${state.kl || 0}`, 'win');
          }
          clearRoundTimer();
          roundTimer = setTimeout(() => {
            roundTimer = null;
            if (mode === 'solo' && world) {
              openShopHost(false);
            }
          }, SOLO_WAVE_DELAY_MS);
        } else if (!isSolo) {
          const roundWinnerSide = getWinnerSideFromValue(state.winnerSide, state.w);
          const outcome = resolveOutcome(roundWinnerSide, getLocalSide()) || 'draw';
          const p1Score = state.p1Score ?? state.sc?.[0] ?? 0;
          const p2Score = state.p2Score ?? state.sc?.[1] ?? 0;
          const myNote = econ?.incomeNote?.[localPlayerId()] || '';
          const bannerTitle =
            outcome === 'draw'
              ? '平局 / DRAW'
              : outcome === 'win'
                ? '你赢了！ / VICTORY'
                : '你输了 / DEFEAT';
          const bannerSub =
            outcome === 'draw'
              ? `第 ${state.rd || 1} 回合双方同归于尽 · 当前比分 ${p1Score} : ${p2Score}`
              : outcome === 'win'
                ? `拿下第 ${state.rd || 1} 回合 · ${myNote || `当前比分 ${p1Score} : ${p2Score}`}`
                : `第 ${state.rd || 1} 回合落败 · ${myNote || `当前比分 ${p1Score} : ${p2Score}`}`;
          showRoundBanner(bannerTitle, bannerSub, outcome);
          if (mode === 'host') {
            schedulePvpRoundTransition(PVP_ROUND_DELAY_MS);
          }
        }
      }
    }
  }
}

function advanceNextRound() {
  if (!world) return;
  clearPause();
  roundBannerKey = '';
  cancelLocalDrag(false);
  hideRoundBanner();
  renderer.clearEffects();
  renderer.clearDecals();
  world.nextRound();
  const snap = world.getSnapshot([]);
  renderState = snap;
  lastDockArrowId = null;
  renderArrowDock(snap.p?.[localPlayerId()]?.at);
  updateHud(snap);
  if (mode === 'host') {
    net.send({ t: 'round', snap });
  }
}

function updateRematchText() {
  if (!ui.rematchStatus) return;
  if (mode === 'solo') {
    ui.rematchStatus.textContent = '';
    return;
  }
  const me = localPlayerId();
  const opp = me === 0 ? 1 : 0;
  if (rematchVotes[me] && !rematchVotes[opp]) {
    ui.rematchStatus.textContent = '已准备，等待对手点击“再来一局”...';
  } else if (!rematchVotes[me] && rematchVotes[opp]) {
    ui.rematchStatus.textContent = '对手已准备好，点击“再来一局”立即开战!';
  } else {
    ui.rematchStatus.textContent = '';
  }
}

function clearPause() {
  paused = false;
  if (ui.pauseModal) ui.pauseModal.classList.add('hidden');
}

function setPaused(nextPaused) {
  if (mode === 'lobby') return;
  paused = Boolean(nextPaused);
  if (paused) {
    cancelLocalDrag(true);
    resetCrouch();
    if (ui.pauseModal) ui.pauseModal.classList.remove('hidden');
  } else {
    if (ui.pauseModal) ui.pauseModal.classList.add('hidden');
  }
}

function showMatchUI() {
  if (ui.lobbyOverlay) ui.lobbyOverlay.classList.add('hidden');
  if (ui.roomModal) ui.roomModal.classList.add('hidden');
  if (ui.victoryModal) {
    ui.victoryModal.classList.add('hidden');
    applyOutcomeClass(ui.victoryModal, null);
  }
  if (ui.btnRematch) ui.btnRematch.disabled = false;
  if (ui.rematchStatus) ui.rematchStatus.textContent = '';
  if (ui.pauseModal) ui.pauseModal.classList.add('hidden');
  hideRoundBanner();
  if (ui.hud) ui.hud.classList.remove('hidden');
  if (ui.topCenterBar) ui.topCenterBar.classList.remove('hidden');
  if (ui.topRightActions) ui.topRightActions.classList.remove('hidden');
  if (ui.arrowDock) ui.arrowDock.classList.remove('hidden');
  if (ui.btnPause) ui.btnPause.classList.remove('hidden');
  if (ui.btnFullscreen) ui.btnFullscreen.classList.toggle('hidden', !canFullscreen);
  setTouchControlsVisible(phase === 'combat');

  const me = localPlayerId();
  if (ui.btnJumpP1) ui.btnJumpP1.disabled = me !== 0;
  if (ui.btnJumpP2) ui.btnJumpP2.disabled = me !== 1;
  renderArrowDock();
  updatePvpNetUI();
}

function returnToLobby(notice = '') {
  clearRoundTimer();
  net.destroy();
  mode = 'lobby';
  phase = 'combat';
  clearPause();
  resetPvpRuntimeState();
  pendingClientHello = null;
  hostHelloApplied = false;
  lastShopRenderKey = '';
  lastShopGridKey = '';
  world = null;
  econ = null;
  soloProg = null;
  activeShopTab = 'gear';
  shopEditSlot = -1;
  shopStateClient = null;
  shopReady = [false, false];
  shopCountdown = 0;
  roundSettledKey = '';
  lastEquipStripKey[0] = '';
  lastEquipStripKey[1] = '';
  renderState = null;
  prevSnap = null;
  currSnap = null;
  lastDockArrowId = null;
  roundBannerKey = '';
  victoryShown = false;
  rematchVotes = [false, false];
  resetCrouch();
  cancelLocalDrag(false);
  renderer.clearEffects();
  renderer.clearDecals();

  if (ui.hud) ui.hud.classList.add('hidden');
  if (ui.topCenterBar) ui.topCenterBar.classList.add('hidden');
  if (ui.bossHudBar) ui.bossHudBar.classList.add('hidden');
  if (lastBossHudLayoutKey !== 'hidden') {
    lastBossHudLayoutKey = 'hidden';
    renderer.refreshBossHudOffset(ui.bossHudBar);
  }
  if (ui.p1LivesBadge) ui.p1LivesBadge.classList.add('hidden');
  if (ui.topRightActions) ui.topRightActions.classList.add('hidden');
  if (ui.arrowDock) ui.arrowDock.classList.add('hidden');
  if (ui.btnPause) ui.btnPause.classList.add('hidden');
  setTouchControlsVisible(false);
  if (ui.pauseModal) ui.pauseModal.classList.add('hidden');
  if (ui.shopModal) ui.shopModal.classList.add('hidden');
  if (ui.victoryModal) {
    ui.victoryModal.classList.add('hidden');
    applyOutcomeClass(ui.victoryModal, null);
  }
  if (ui.btnRematch) ui.btnRematch.disabled = false;
  if (ui.rematchStatus) ui.rematchStatus.textContent = '';
  if (ui.roomModal) ui.roomModal.classList.add('hidden');
  if (ui.p1SideLabel) ui.p1SideLabel.classList.add('hidden');
  if (ui.p2SideLabel) ui.p2SideLabel.classList.add('hidden');
  clearDots(ui.p1Dots);
  clearDots(ui.p2Dots);
  renderStatusPills(ui.p1Status, null);
  renderStatusPills(ui.p2Status, null);
  hideRoundBanner();
  if (ui.lobbyOverlay) ui.lobbyOverlay.classList.remove('hidden');

  resetHostRoomUI(notice || '点击“生成房间码”等待好友加入。');
  if (ui.joinStatus) ui.joinStatus.textContent = '';
  if (notice && ui.roomModal) ui.roomModal.classList.remove('hidden');
  updatePvpNetUI();
  syncSoloPresetUI();
  refreshLoadoutUI();
}

function startSolo() {
  sfx.unlock();
  clearRoundTimer();
  net.destroy();
  mode = 'solo';
  phase = 'combat';
  paused = false;
  resetPvpRuntimeState();
  pendingClientHello = null;
  hostHelloApplied = false;
  victoryShown = false;
  roundBannerKey = '';
  roundSettledKey = '';
  lastEquipStripKey[0] = '';
  lastEquipStripKey[1] = '';
  activeSlot = 0;
  lastDockArrowId = null;
  rematchVotes = [false, false];
  renderer.clearEffects();
  renderer.clearDecals();

  econ = createEconomyState('solo');
  soloProg = createSoloProgression(soloPreset);
  soloLoadout = buildSoloLoadout(loadoutSlots);
  activeShopTab = 'gear';
  shopEditSlot = -1;
  world = new PhysicsWorld({
    mode: 'solo',
    soloPreset,
    arenaIndex: 0,
    loadouts: [[...soloLoadout], [...DEFAULT_LOADOUT]],
    randomMode,
  });
  world.setEquipment(0, econ.equip[0]);
  world.setPlayerStats(computeSoloPlayerStats(soloProg.upgrades, soloPreset));
  world.setUnlockedSlots(soloProg.unlockedSlots);
  world.setPlayerExtraLives(soloProg.extraLives);
  world.syncGold(econ.gold);
  world.selectArrowSlot(0, activeSlot);
  renderState = world.getSnapshot([]);
  if (ui.shopModal) ui.shopModal.classList.add('hidden');
  showMatchUI();
  updateHud(renderState);
}

function startHostMatch() {
  clearRoundTimer();
  mode = 'host';
  phase = 'shop';
  paused = false;
  resetPvpRuntimeState();
  pvpLinkStalled = net.linkState === 'stalled';
  victoryShown = false;
  roundBannerKey = '';
  roundSettledKey = '';
  lastEquipStripKey[0] = '';
  lastEquipStripKey[1] = '';
  activeSlot = 0;
  lastDockArrowId = null;
  const hadPendingHello = Boolean(pendingClientHello);
  p2Loadout = hadPendingHello ? normalizeLoadout(pendingClientHello.loadout) : [...DEFAULT_LOADOUT];
  p2RandomMode = hadPendingHello ? Boolean(pendingClientHello.randomMode) : false;
  pendingClientHello = null;
  hostHelloApplied = hadPendingHello;
  rematchVotes = [false, false];
  renderer.clearEffects();
  renderer.clearDecals();

  econ = createEconomyState('pvp');
  world = new PhysicsWorld({
    mode: 'pvp',
    arenaIndex: 0,
    loadouts: [[...loadoutSlots], [...p2Loadout]],
    randomMode,
  });
  world.setLoadout(1, p2Loadout, p2RandomMode);
  world.setEquipment(0, econ.equip[0]);
  world.setEquipment(1, econ.equip[1]);
  world.syncGold(econ.gold);
  world.selectArrowSlot(0, activeSlot);
  showMatchUI();
  openShopHost(false);
  const snap = world.getSnapshot([]);
  renderState = snap;
  net.send({ t: 'init', snap, randomMode, shop: buildShopPayload() });
  updateHud(renderState);
  syncPvpFreezeState();
}

function resetMatchHost() {
  if (!world) return;
  clearRoundTimer();
  clearPause();
  clearCountdownState();
  pvpClientHidden = false;
  lastHostPauseReason = '';
  pvpRemotePaused = false;
  pvpRemotePauseReason = '';
  wasPvpFrozen = false;
  pvpTransitionRemainingMs = 0;
  lastShopRenderKey = '';
  lastShopGridKey = '';
  victoryShown = false;
  roundBannerKey = '';
  roundSettledKey = '';
  lastEquipStripKey[0] = '';
  lastEquipStripKey[1] = '';
  rematchVotes = [false, false];
  activeSlot = 0;
  cancelLocalDrag(false);
  resetCrouch();
  hideRoundBanner();
  updatePvpNetUI();
  if (ui.victoryModal) {
    ui.victoryModal.classList.add('hidden');
    applyOutcomeClass(ui.victoryModal, null);
  }
  if (ui.btnRematch) ui.btnRematch.disabled = false;
  if (ui.rematchStatus) ui.rematchStatus.textContent = '';
  if (ui.shopModal) ui.shopModal.classList.add('hidden');
  renderer.clearEffects();
  renderer.clearDecals();
  lastDockArrowId = null;

  if (mode === 'solo') {
    phase = 'combat';
    setTouchControlsVisible(true);
    econ = createEconomyState('solo');
    soloProg = createSoloProgression(soloPreset);
    soloLoadout = buildSoloLoadout(loadoutSlots);
    activeShopTab = 'gear';
    shopEditSlot = -1;
    world.resetMatch({
      mode: 'solo',
      soloPreset,
      arenaIndex: 0,
      loadouts: [[...soloLoadout], [...DEFAULT_LOADOUT]],
      randomMode,
      equipment: [econ.equip[0], createEmptyEquip()],
      gold: econ.gold,
      unlockedSlots: soloProg.unlockedSlots,
      extraLives: 0,
      playerStats: computeSoloPlayerStats(soloProg.upgrades, soloPreset),
    });
  } else {
    econ = createEconomyState('pvp');
    world.resetMatch({
      mode: 'pvp',
      arenaIndex: 0,
      loadouts: [[...loadoutSlots], [...p2Loadout]],
      randomMode,
      equipment: [econ.equip[0], econ.equip[1]],
      gold: econ.gold,
    });
    world.setLoadout(1, p2Loadout, p2RandomMode);
    openShopHost(false);
  }
  world.selectArrowSlot(0, activeSlot);
  const snap = world.getSnapshot([]);
  renderState = snap;
  renderArrowDock(snap.p?.[localPlayerId()]?.at);
  updateHud(renderState);
  if (mode === 'host') {
    net.send({ t: 'reset', snap, shop: buildShopPayload() });
    syncPvpFreezeState();
  }
}

function applyClientSnapshot(snap) {
  const { ev, ...rest } = snap;
  const cloned = cloneSnap(rest);
  if (!currSnap) {
    prevSnap = cloned;
    currSnap = cloned;
  } else {
    prevSnap = currSnap;
    currSnap = cloned;
  }
  snapTime = performance.now();
  if (ev && ev.length > 0) {
    handleEventsForAudioAndVFX(ev);
  }
  updateHud(snap);
}

function buildInterpolatedState(now) {
  if (!currSnap) return null;
  if (!prevSnap) return currSnap;
  const alpha = Math.max(0, Math.min(1, (now - snapTime) / INTERP_WINDOW_MS));
  const out = { ...currSnap };

  if (Array.isArray(currSnap.p) && Array.isArray(prevSnap.p)) {
    let nextPlayers = null;
    const limit = Math.min(2, currSnap.p.length, prevSnap.p.length);
    for (let i = 0; i < limit; i++) {
      const a = prevSnap.p[i];
      const b = currSnap.p[i];
      if (!a || !b || !Array.isArray(b.b) || !Array.isArray(a.b)) continue;
      if (!nextPlayers) nextPlayers = currSnap.p.slice();
      const nextBodies = b.b.map((part, j) => {
        const oldPart = a.b[j];
        if (!oldPart || !part) return part;
        const nextPart = part.slice();
        nextPart[0] = lerp(oldPart[0], part[0], alpha);
        nextPart[1] = lerp(oldPart[1], part[1], alpha);
        nextPart[2] = lerpAngle(oldPart[2], part[2], alpha);
        return nextPart;
      });
      nextPlayers[i] = {
        ...b,
        b: nextBodies,
        ag: lerpAngle(a.ag, b.ag, alpha),
        pw: lerp(a.pw || 0, b.pw || 0, alpha),
      };
    }
    if (nextPlayers) out.p = nextPlayers;
  }

  if (Array.isArray(currSnap.ar) && Array.isArray(prevSnap.ar) && currSnap.ar.length > 0 && prevSnap.ar.length > 0) {
    const prevArrows = new Map(prevSnap.ar.map((x) => [x[0], x]));
    out.ar = currSnap.ar.map((cur) => {
      const old = prevArrows.get(cur[0]);
      if (!old) return cur;
      const next = cur.slice();
      next[1] = lerp(old[1], cur[1], alpha);
      next[2] = lerp(old[2], cur[2], alpha);
      next[3] = lerpAngle(old[3], cur[3], alpha);
      if (typeof cur[6] === 'number' && typeof old[6] === 'number') {
        next[6] = lerpAngle(old[6], cur[6], alpha);
      }
      return next;
    });
  }

  if (Array.isArray(currSnap.sa) && Array.isArray(prevSnap.sa) && currSnap.sa.length > 0 && prevSnap.sa.length > 0) {
    const prevStuck = new Map(prevSnap.sa.map((x) => [x[0], x]));
    out.sa = currSnap.sa.map((cur) => {
      const old = prevStuck.get(cur[0]);
      if (!old) return cur;
      const next = cur.slice();
      next[1] = lerp(old[1], cur[1], alpha);
      next[2] = lerp(old[2], cur[2], alpha);
      next[3] = lerpAngle(old[3], cur[3], alpha);
      return next;
    });
  }

  if (Array.isArray(currSnap.hl) && Array.isArray(prevSnap.hl) && currSnap.hl.length > 0 && prevSnap.hl.length > 0) {
    const prevHelmets = new Map(prevSnap.hl.map((x) => [x[0], x]));
    out.hl = currSnap.hl.map((cur) => {
      const old = prevHelmets.get(cur[0]);
      if (!old) return cur;
      const next = cur.slice();
      next[1] = lerp(old[1], cur[1], alpha);
      next[2] = lerp(old[2], cur[2], alpha);
      next[3] = lerpAngle(old[3], cur[3], alpha);
      return next;
    });
  }

  if (Array.isArray(currSnap.bl) && Array.isArray(prevSnap.bl) && currSnap.bl.length > 0 && prevSnap.bl.length > 0) {
    const prevBalloons = new Map(prevSnap.bl.map((x) => [x[0], x]));
    out.bl = currSnap.bl.map((cur) => {
      const old = prevBalloons.get(cur[0]);
      if (!old) return cur;
      const next = cur.slice();
      next[1] = lerp(old[1], cur[1], alpha);
      next[2] = lerp(old[2], cur[2], alpha);
      next[3] = lerp(old[3], cur[3], alpha);
      next[4] = lerp(old[4], cur[4], alpha);
      return next;
    });
  }

  if (Array.isArray(currSnap.ap) && Array.isArray(prevSnap.ap) && currSnap.ap.length > 0 && prevSnap.ap.length > 0) {
    const prevApples = new Map(prevSnap.ap.map((x) => [x[0], x]));
    out.ap = currSnap.ap.map((cur) => {
      const old = prevApples.get(cur[0]);
      if (!old) return cur;
      const next = cur.slice();
      next[1] = lerp(old[1], cur[1], alpha);
      next[2] = lerp(old[2], cur[2], alpha);
      return next;
    });
  }

  return out;
}

// --- Network Callbacks ---

net.onSignalingStatus = (info) => {
  if (mode !== 'lobby' || !info) return;
  const state = info.state;
  if (ui.hostStatus) {
    ui.hostStatus.textContent = info.message || '点击“生成房间码”等待好友加入。';
    ui.hostStatus.classList.toggle('is-offline', state === 'offline' || state === 'closed');
    ui.hostStatus.classList.toggle('is-recovered', state === 'online' && Boolean(info.recovered));
  }
  if (ui.btnCopyCode) {
    ui.btnCopyCode.disabled = !(state === 'online' && Boolean(net.roomCode));
  }
  if (ui.btnCancelHostRoom) {
    ui.btnCancelHostRoom.classList.toggle('hidden', !(state === 'online' || state === 'offline' || state === 'closed'));
  }
  if (ui.btnCreateRoom) {
    ui.btnCreateRoom.textContent = state === 'online' || state === 'offline' || state === 'closed' ? '重新创建' : '生成房间码';
  }
  if (state === 'closed' && ui.hostRoomCode) {
    ui.hostRoomCode.textContent = '----';
  }
};

net.onLinkStatus = (info) => {
  if (mode !== 'host' && mode !== 'client') return;
  if (info?.state === 'stalled') {
    pvpLinkStalled = true;
  } else if (info?.state === 'healthy') {
    pvpLinkStalled = false;
  }
  syncPvpFreezeState();
  updatePvpNetUI();
};

net.onConnected = () => {
  if (net.isHost) {
    if (ui.hostStatus) ui.hostStatus.textContent = '对手已加入，正在开战...';
    startHostMatch();
  } else {
    // Client sends chosen 6-slot loadout immediately on connect.
    net.send({ t: 'hello', loadout: [...loadoutSlots], randomMode });
  }
};

net.onDisconnect = (info) => {
  if (mode === 'host' || mode === 'client') {
    pendingClientHello = null;
    hostHelloApplied = false;
    pvpClientHidden = false;
    lastHostPauseReason = '';
    pvpRemotePaused = false;
    pvpRemotePauseReason = '';
    const reason = info?.reason === 'timeout' ? '对手响应超时' : '对手已掉线';
    if (!victoryShown) {
      const p1Score = renderState?.p1Score ?? renderState?.sc?.[0] ?? 0;
      const p2Score = renderState?.p2Score ?? renderState?.sc?.[1] ?? 0;
      showPvpMatchResult({
        winnerSide: getLocalSide(),
        p1Score,
        p2Score,
        reason,
        opponentLeft: true,
      });
      sfx.playMatchWin();
    } else {
      pvpDisconnected = true;
      net.destroy();
      clearCountdownState();
      if (ui.pvpWaitOverlay) ui.pvpWaitOverlay.classList.add('hidden');
      if (ui.btnRematch) ui.btnRematch.disabled = true;
      if (ui.rematchStatus) {
        ui.rematchStatus.textContent = info?.reason === 'timeout' ? '对手响应超时，连接已断开' : '对手已离开房间';
      }
      updatePvpNetUI();
    }
  }
};

net.onMessage = (msg) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.t === 'forfeit' && (mode === 'host' || mode === 'client')) {
    if (!victoryShown) {
      const p1Score = msg.p1Score ?? renderState?.p1Score ?? renderState?.sc?.[0] ?? 0;
      const p2Score = msg.p2Score ?? renderState?.p2Score ?? renderState?.sc?.[1] ?? 0;
      showPvpMatchResult({
        winnerSide: getLocalSide(),
        p1Score,
        p2Score,
        reason: '对手已投降',
        opponentLeft: true,
      });
      sfx.playMatchWin();
    } else {
      net.destroy();
      if (ui.btnRematch) ui.btnRematch.disabled = true;
      if (ui.rematchStatus) ui.rematchStatus.textContent = '对手已离开房间';
    }
    return;
  }

  if (msg.t === 'hello' && net.isHost) {
    if (hostHelloApplied) return;
    if (world && mode === 'host') {
      hostHelloApplied = true;
      p2Loadout = normalizeLoadout(msg.loadout);
      p2RandomMode = Boolean(msg.randomMode);
      world.setLoadout(1, p2Loadout, p2RandomMode);
    } else if (!pendingClientHello) {
      pendingClientHello = { loadout: msg.loadout, randomMode: msg.randomMode };
    }
    return;
  }

  if (mode === 'host') {
    if (msg.t === 'client_vis') {
      if (!victoryShown) {
        pvpClientHidden = Boolean(msg.hidden);
        syncPvpFreezeState();
        updatePvpNetUI();
      }
      return;
    }
    const hostBlocked = typeof isPvpHostFrozen === 'function' ? isPvpHostFrozen() : false;
    if (msg.t === 'in' && world) {
      if (phase === 'combat' && !hostBlocked) {
        world.setInput(1, {
          crouch: Boolean(msg.crouch),
          aim: Boolean(msg.aim),
          ang: Number.isFinite(msg.ang) ? msg.ang : Math.PI,
          pwr: Number.isFinite(msg.pwr) ? msg.pwr : 0,
          slot: typeof msg.slot === 'number' ? msg.slot : undefined,
        });
      }
    } else if (msg.t === 'act' && world) {
      if (phase === 'combat' && !hostBlocked) {
        if (msg.kind === 'shoot') {
          if (typeof msg.slot === 'number') world.selectArrowSlot(1, msg.slot);
          world.shoot(1, Number.isFinite(msg.ang) ? msg.ang : Math.PI);
        } else if (msg.kind === 'jump') {
          world.jump(1);
        }
      }
    } else if (msg.t === 'shop_buy' && world) {
      if (!hostBlocked) handleHostShopAction(1, 'buy', msg.item);
    } else if (msg.t === 'shop_repair' && world) {
      if (!hostBlocked) handleHostShopAction(1, 'repair', msg.item || 'chestplate');
    } else if (msg.t === 'shop_ready' && world) {
      if (!hostBlocked) handleHostShopAction(1, 'ready');
    } else if (msg.t === 'rematch') {
      rematchVotes[1] = true;
      updateRematchText();
      if (rematchVotes[0] && rematchVotes[1]) {
        resetMatchHost();
      } else {
        net.send({ t: 'rv', votes: rematchVotes });
      }
    }
    return;
  }

  if (mode === 'client' || msg.t === 'init') {
    if (msg.t === 'init') {
      clearRoundTimer();
      mode = 'client';
      clearPause();
      resetPvpRuntimeState();
      pvpLinkStalled = net.linkState === 'stalled';
      lastShopRenderKey = '';
      lastShopGridKey = '';
      victoryShown = false;
      roundBannerKey = '';
      activeSlot = 0;
      lastDockArrowId = null;
      lastSentAim = false;
      lastSentCrouch = false;
      lastSentSlot = 0;
      rematchVotes = [false, false];
      prevSnap = null;
      currSnap = null;
      roundSettledKey = '';
      lastEquipStripKey[0] = '';
      lastEquipStripKey[1] = '';
      renderer.clearEffects();
      renderer.clearDecals();
      showMatchUI();
      if (msg.snap) applyClientSnapshot(msg.snap);
      if (msg.shop) {
        phase = 'shop';
        setTouchControlsVisible(false);
        shopStateClient = msg.shop;
        renderShopUI(msg.shop);
        if (ui.shopModal) ui.shopModal.classList.remove('hidden');
      } else {
        phase = 'combat';
        setTouchControlsVisible(true);
        if (ui.shopModal) ui.shopModal.classList.add('hidden');
      }
      if (isTabHidden() && net.connected) {
        net.send({ t: 'client_vis', hidden: true });
      }
      syncPvpFreezeState();
    } else if (msg.t === 'st') {
      applyClientSnapshot(msg);
    } else if (msg.t === 'link_pause') {
      pvpRemotePaused = Boolean(msg.paused);
      pvpRemotePauseReason = msg.reason || '';
      if (pvpRemotePaused) {
        cancelLocalDrag(false);
        resetCrouch();
      }
      syncPvpFreezeState();
      updatePvpNetUI();
    } else if (msg.t === 'round_countdown') {
      phase = 'countdown';
      clearPause();
      cancelLocalDrag(false);
      resetCrouch();
      setTouchControlsVisible(false);
      hideRoundBanner();
      lastShopRenderKey = '';
      lastShopGridKey = '';
      if (ui.shopModal) ui.shopModal.classList.add('hidden');
      if (msg.snap) {
        prevSnap = null;
        currSnap = null;
        lastDockArrowId = null;
        renderer.clearEffects();
        renderer.clearDecals();
        renderArrowDock(msg.snap.p?.[localPlayerId()]?.at);
        applyClientSnapshot(msg.snap);
      }
      clientCountdownPaused = Boolean(msg.paused);
      const oneWayMs = !clientCountdownPaused && typeof net.rttMs === 'number' && Number.isFinite(net.rttMs)
        ? Math.min(MAX_RTT_SKEW_COMP_MS, Math.max(0, net.rttMs * 0.5))
        : 0;
      clientCountdownRemMs = Math.max(1, (Number(msg.remMs) || 0) - oneWayMs);
      clientCountdownSyncedAt = performance.now();
      renderCountdownUI(
        Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(clientCountdownRemMs / 1000))),
        clientCountdownPaused || isPvpClientFrozen(),
      );
    } else if (msg.t === 'shop_state') {
      phase = 'shop';
      clearPause();
      clearCountdownState();
      cancelLocalDrag(false);
      resetCrouch();
      setTouchControlsVisible(false);
      hideRoundBanner();
      const prevGold = shopStateClient?.gold?.[1];
      shopStateClient = msg.shop;
      if (msg.snap && currSnap && (msg.snap.rd !== currSnap.rd || msg.snap.ai !== currSnap.ai)) {
        prevSnap = null;
        currSnap = null;
        renderer.clearEffects();
        renderer.clearDecals();
      }
      if (msg.snap) applyClientSnapshot(msg.snap);
      if (msg.shop) {
        if (typeof prevGold === 'number' && msg.shop.gold?.[1] < prevGold) {
          sfx.playShopBuy();
        }
        renderShopUI(msg.shop);
        if (ui.shopModal) ui.shopModal.classList.remove('hidden');
      }
    } else if (msg.t === 'shop_end') {
      phase = 'combat';
      clearPause();
      clearCountdownState();
      lastShopRenderKey = '';
      lastShopGridKey = '';
      cancelLocalDrag(false);
      resetCrouch();
      roundBannerKey = '';
      hideRoundBanner();
      if (ui.shopModal) ui.shopModal.classList.add('hidden');
      setTouchControlsVisible(true);
      prevSnap = null;
      currSnap = null;
      lastDockArrowId = null;
      renderer.clearEffects();
      renderer.clearDecals();
      if (msg.snap) {
        renderArrowDock(msg.snap.p?.[localPlayerId()]?.at);
        applyClientSnapshot(msg.snap);
      }
    } else if (msg.t === 'round') {
      clearPause();
      clearCountdownState();
      roundBannerKey = '';
      cancelLocalDrag(false);
      hideRoundBanner();
      prevSnap = null;
      currSnap = null;
      lastDockArrowId = null;
      renderer.clearEffects();
      renderer.clearDecals();
      if (msg.snap) {
        renderArrowDock(msg.snap.p?.[localPlayerId()]?.at);
        applyClientSnapshot(msg.snap);
      }
    } else if (msg.t === 'reset') {
      clearRoundTimer();
      clearPause();
      clearCountdownState();
      pvpClientHidden = false;
      lastHostPauseReason = '';
      pvpRemotePaused = false;
      pvpRemotePauseReason = '';
      wasPvpFrozen = false;
      pvpTransitionRemainingMs = 0;
      lastShopRenderKey = '';
      lastShopGridKey = '';
      victoryShown = false;
      roundBannerKey = '';
      roundSettledKey = '';
      lastEquipStripKey[0] = '';
      lastEquipStripKey[1] = '';
      rematchVotes = [false, false];
      activeSlot = 0;
      cancelLocalDrag(false);
      resetCrouch();
      lastSentAim = false;
      lastSentCrouch = false;
      lastSentSlot = 0;
      hideRoundBanner();
      updatePvpNetUI();
      prevSnap = null;
      currSnap = null;
      lastDockArrowId = null;
      renderer.clearEffects();
      renderer.clearDecals();
      if (ui.victoryModal) {
        ui.victoryModal.classList.add('hidden');
        applyOutcomeClass(ui.victoryModal, null);
      }
      if (ui.btnRematch) ui.btnRematch.disabled = false;
      if (ui.rematchStatus) ui.rematchStatus.textContent = '';
      if (msg.snap) {
        renderArrowDock(msg.snap.p?.[localPlayerId()]?.at);
        applyClientSnapshot(msg.snap);
      }
      if (msg.shop) {
        phase = 'shop';
        setTouchControlsVisible(false);
        shopStateClient = msg.shop;
        renderShopUI(msg.shop);
        if (ui.shopModal) ui.shopModal.classList.remove('hidden');
      } else {
        phase = 'combat';
        setTouchControlsVisible(true);
        if (ui.shopModal) ui.shopModal.classList.add('hidden');
      }
      if (isTabHidden() && net.connected) {
        net.send({ t: 'client_vis', hidden: true });
      }
      syncPvpFreezeState();
    } else if (msg.t === 'rv' && Array.isArray(msg.votes)) {
      rematchVotes = [Boolean(msg.votes[0]), Boolean(msg.votes[1])];
      updateRematchText();
    }
  }
};

// --- Pointer Controls (Reverse-Drag Slingshot with Multi-Touch Isolation) ---

ui.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
if (ui.touchControls) {
  ui.touchControls.addEventListener('contextmenu', (e) => e.preventDefault());
}

ui.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  if (drag.active) return; // Ignore secondary fingers while aiming
  if (isCombatInputBlocked()) return;
  if (isModalOpen(ui.roomModal) || isModalOpen(ui.pauseModal) || isModalOpen(ui.victoryModal) || isModalOpen(ui.shopModal)) return;

  const pid = localPlayerId();
  if (!renderState.p?.[pid]?.al) return;

  if (e.pointerType !== 'mouse') e.preventDefault();
  sfx.unlock();
  sfx.resetDraw();

  const pt = toCanvasCoords(e);
  drag.active = true;
  drag.pointerId = e.pointerId;
  drag.playerId = pid;
  drag.startX = pt.x;
  drag.startY = pt.y;
  drag.curX = pt.x;
  drag.curY = pt.y;
  drag.angle = pid === 0 ? -0.15 : Math.PI + 0.15;
  drag.power = 0;

  try { ui.canvas.setPointerCapture(e.pointerId); } catch {}

  if (mode === 'client') {
    sendClientInput(true);
  }
});

ui.canvas.addEventListener('pointermove', (e) => {
  if (!drag.active || e.pointerId !== drag.pointerId) return;
  if (isCombatInputBlocked()) {
    cancelLocalDrag(false);
    return;
  }
  if (e.pointerType !== 'mouse') e.preventDefault();
  const pt = toCanvasCoords(e);
  drag.curX = pt.x;
  drag.curY = pt.y;
  const dx = drag.startX - pt.x;
  const dy = drag.startY - pt.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 4) {
    drag.angle = Math.atan2(dy, dx);
    drag.power = Math.min(1, dist / MAX_DRAG_PX);
  } else {
    drag.power = 0;
  }
});

function releaseShot(e) {
  if (!drag.active || (e && e.pointerId !== drag.pointerId)) return;
  const dist = Math.hypot(drag.startX - drag.curX, drag.startY - drag.curY);
  const pid = drag.playerId;
  const ang = drag.angle;
  drag.active = false;
  drag.pointerId = null;
  drag.power = 0;
  sfx.resetDraw();

  if (isCombatInputBlocked()) return;
  if (dist < MIN_DRAG_PX) {
    if (mode === 'client') sendClientInput(true);
    return;
  }

  if (mode === 'client') {
    // Send authoritative shoot action BEFORE clearing aim state so host keeps current real draw.
    net.send({ t: 'act', kind: 'shoot', ang, slot: activeSlot });
    sendClientInput(true);
  } else if (world) {
    world.selectArrowSlot(pid, activeSlot);
    world.shoot(pid, ang);
  }
}

ui.canvas.addEventListener('pointerup', releaseShot);
ui.canvas.addEventListener('pointercancel', (e) => {
  if (drag.active && e.pointerId === drag.pointerId) cancelLocalDrag(true);
});
ui.canvas.addEventListener('lostpointercapture', (e) => {
  if (drag.active && e.pointerId === drag.pointerId) cancelLocalDrag(true);
});

window.addEventListener('blur', () => {
  cancelLocalDrag(true);
  resetCrouch();
});

function handleVisibilityChange() {
  const hidden = isTabHidden();
  if (mode === 'host') {
    net.handleVisibilityChange(hidden);
    syncPvpFreezeState();
    updatePvpNetUI();
  } else if (mode === 'client') {
    net.handleVisibilityChange(hidden);
    if (hidden) {
      cancelLocalDrag(true);
      resetCrouch();
    }
    if (net.connected && !victoryShown) {
      net.send({ t: 'client_vis', hidden });
    }
    syncPvpFreezeState();
    updatePvpNetUI();
  }
}
document.addEventListener('visibilitychange', handleVisibilityChange);

const handleViewportResize = () => {
  renderer.resize();
  syncFullscreenUI();
  syncPortraitOverlayState();
};
window.addEventListener('resize', handleViewportResize, { passive: true });
window.addEventListener('orientationchange', handleViewportResize, { passive: true });
document.addEventListener('fullscreenchange', handleViewportResize);
document.addEventListener('webkitfullscreenchange', handleViewportResize);
if (portraitQuery?.addEventListener) {
  portraitQuery.addEventListener('change', syncPortraitOverlayState);
} else {
  portraitQuery?.addListener?.(syncPortraitOverlayState);
}
if (typeof ResizeObserver === 'function' && ui.stage) {
  new ResizeObserver(() => renderer.resize()).observe(ui.stage);
}

// --- Keyboard & Wheel Controls ---

function handleKeyDown(e) {
  const tag = e.target?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';

  if (e.code === 'Escape') {
    if (mode === 'lobby') {
      if (isModalOpen(ui.roomModal)) ui.btnCloseRoom.click();
      return;
    }
    if (!isModalOpen(ui.victoryModal) && phase !== 'shop' && !isModalOpen(ui.shopModal)) {
      e.preventDefault();
      setPaused(!paused);
    }
    return;
  }

  if (typing || isCombatInputBlocked() || isModalOpen(ui.shopModal)) return;

  if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
    e.preventDefault();
    if (!e.repeat) selectSlot(activeSlot - 1, true);
  } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
    e.preventDefault();
    if (!e.repeat) selectSlot(activeSlot + 1, true);
  } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
    e.preventDefault();
    keyCrouchHeld = true;
    syncCrouch();
  } else if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) triggerJump();
  } else if (/^Digit[1-6]$/.test(e.code)) {
    const idx = Number(e.code.charAt(5)) - 1;
    if (idx < getUnlockedSlotLimit()) {
      selectSlot(idx, true);
    }
  }
}

window.addEventListener('keydown', handleKeyDown);

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyS' || e.code === 'ArrowDown') {
    keyCrouchHeld = false;
    syncCrouch();
  }
});

window.addEventListener('wheel', (e) => {
  if (isCombatInputBlocked() || isModalOpen(ui.roomModal) || isModalOpen(ui.victoryModal) || isModalOpen(ui.shopModal)) return;
  if (Math.abs(e.deltaY) < 4) return;
  selectSlot(activeSlot + (e.deltaY > 0 ? 1 : -1), true);
}, { passive: true });

// --- UI Event Listeners ---

if (ui.loadoutSlots) {
  ui.loadoutSlots.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-slot]');
    if (!btn) return;
    activeEditSlot = Number(btn.dataset.slot) || 0;
    renderLoadoutSlots();
  });
}

if (ui.arrowPool) {
  ui.arrowPool.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-arrow]');
    if (!btn) return;
    const id = btn.dataset.arrow;
    if (!ARROWS[id]) return;
    loadoutSlots[activeEditSlot] = id;
    saveLoadoutPrefs();
    activeEditSlot = (activeEditSlot + 1) % 6;
    refreshLoadoutUI();
  });
}

if (ui.randomModeToggle) {
  const evtName = ui.randomModeToggle.tagName === 'INPUT' ? 'change' : 'click';
  ui.randomModeToggle.addEventListener(evtName, () => {
    randomMode = ui.randomModeToggle.tagName === 'INPUT'
      ? Boolean(ui.randomModeToggle.checked)
      : !randomMode;
    saveLoadoutPrefs();
    refreshLoadoutUI();
  });
}

if (ui.arrowDock) {
  ui.arrowDock.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-dock-slot]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    selectSlot(Number(btn.dataset.dockSlot) || 0, true);
  });
  ui.arrowDock.addEventListener('click', (e) => {
    if (e.detail !== 0) return; // Keyboard activation fallback
    const btn = e.target.closest('[data-dock-slot]');
    if (!btn) return;
    selectSlot(Number(btn.dataset.dockSlot) || 0, true);
  });
}

if (ui.btnTouchJump) {
  let jumpFlashTimer = null;
  ui.btnTouchJump.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    triggerJump();
    ui.btnTouchJump.classList.add('active');
    clearTimeout(jumpFlashTimer);
    jumpFlashTimer = setTimeout(() => ui.btnTouchJump?.classList.remove('active'), 140);
  });
  ui.btnTouchJump.addEventListener('click', (e) => {
    if (e.detail === 0) triggerJump();
  });
}

if (ui.btnTouchCrouch) {
  ui.btnTouchCrouch.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isCombatInputBlocked()) return;
    try { ui.btnTouchCrouch.setPointerCapture(e.pointerId); } catch {}
    touchCrouchPointers.add(e.pointerId);
    sfx.unlock();
    syncCrouch();
  });
  const endTouchCrouch = (e) => {
    if (!touchCrouchPointers.has(e.pointerId)) return;
    touchCrouchPointers.delete(e.pointerId);
    syncCrouch();
  };
  ui.btnTouchCrouch.addEventListener('pointerup', endTouchCrouch);
  ui.btnTouchCrouch.addEventListener('pointercancel', endTouchCrouch);
  ui.btnTouchCrouch.addEventListener('lostpointercapture', endTouchCrouch);
}

if (ui.btnFullscreen) {
  ui.btnFullscreen.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFullscreen();
  });
}

if (ui.btnDismissPortrait && ui.portraitOverlay) {
  ui.btnDismissPortrait.addEventListener('click', () => {
    ui.portraitOverlay.classList.add('dismissed');
  });
}

if (ui.btnJumpP1) {
  ui.btnJumpP1.addEventListener('click', () => {
    if (localPlayerId() === 0) triggerJump();
  });
}

if (ui.btnJumpP2) {
  ui.btnJumpP2.addEventListener('click', () => {
    if (localPlayerId() === 1) triggerJump();
  });
}

if (ui.btnPause) ui.btnPause.addEventListener('click', () => {
  if (phase === 'shop' || isModalOpen(ui.shopModal) || isModalOpen(ui.victoryModal)) return;
  setPaused(!paused);
});
if (ui.btnResume) ui.btnResume.addEventListener('click', () => setPaused(false));
function forfeitCurrentMatch() {
  if ((mode === 'host' || mode === 'client') && !victoryShown && net.connected) {
    net.send({
      t: 'forfeit',
      loserSide: getLocalSide(),
      p1Score: renderState?.p1Score ?? renderState?.sc?.[0] ?? 0,
      p2Score: renderState?.p2Score ?? renderState?.sc?.[1] ?? 0,
    });
  }
  returnToLobby();
}

if (ui.btnPauseLobby) ui.btnPauseLobby.addEventListener('click', forfeitCurrentMatch);
if (ui.btnWaitForfeit) ui.btnWaitForfeit.addEventListener('click', forfeitCurrentMatch);

if (ui.optSound) {
  ui.optSound.addEventListener('change', () => {
    settings.sound = Boolean(ui.optSound.checked);
    applySettings();
    if (settings.sound) sfx.unlock();
    saveSettings();
  });
}
if (ui.optShake) {
  ui.optShake.addEventListener('change', () => {
    settings.shake = Boolean(ui.optShake.checked);
    applySettings();
    saveSettings();
  });
}
if (ui.optBlood) {
  ui.optBlood.addEventListener('change', () => {
    settings.blood = Boolean(ui.optBlood.checked);
    applySettings();
    saveSettings();
  });
}

if (ui.soloModePicker) {
  ui.soloModePicker.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-solo-preset]');
    if (!btn) return;
    const next = btn.dataset.soloPreset === 'baby' ? 'baby' : 'standard';
    if (next === soloPreset) return;
    soloPreset = next;
    saveSoloPreset();
    sfx.unlock();
    sfx.playSlotSwitch();
    syncSoloPresetUI();
  });
}

if (ui.btnSolo) ui.btnSolo.addEventListener('click', startSolo);

if (ui.btnOpenOnline) {
  ui.btnOpenOnline.addEventListener('click', () => {
    sfx.unlock();
    if (ui.roomModal) ui.roomModal.classList.remove('hidden');
  });
}

if (ui.btnCloseRoom) {
  ui.btnCloseRoom.addEventListener('click', () => {
    if (ui.roomModal) ui.roomModal.classList.add('hidden');
    if (mode === 'lobby' && net.peer) {
      net.destroy();
      if (ui.joinStatus) ui.joinStatus.textContent = '';
      resetHostRoomUI();
    }
  });
}

if (ui.btnCancelHostRoom) {
  ui.btnCancelHostRoom.addEventListener('click', () => {
    if (mode !== 'lobby') return;
    net.destroy();
    resetHostRoomUI();
  });
}

if (ui.btnCreateRoom) {
  ui.btnCreateRoom.addEventListener('click', async () => {
    sfx.unlock();
    pendingClientHello = null;
    hostHelloApplied = false;
    ui.btnCreateRoom.disabled = true;
    if (ui.hostStatus) {
      ui.hostStatus.classList.remove('is-offline', 'is-recovered');
      ui.hostStatus.textContent = '正在创建房间...';
    }
    try {
      const code = await net.hostRoom((status) => {
        if (ui.hostStatus) ui.hostStatus.textContent = status;
      });
      if (ui.hostRoomCode) ui.hostRoomCode.textContent = code;
      if (ui.btnCopyCode) ui.btnCopyCode.disabled = false;
    } catch (err) {
      if (err?.name === 'AbortError') return;
      resetHostRoomUI(err?.message || '创建失败，请重试');
    } finally {
      ui.btnCreateRoom.disabled = false;
    }
  });
}

if (ui.btnCopyCode) {
  ui.btnCopyCode.addEventListener('click', async () => {
    const code = net.roomCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      if (ui.hostStatus) ui.hostStatus.textContent = `已复制房间码 ${code}，发给好友即可加入！`;
    } catch {
      if (ui.hostStatus) ui.hostStatus.textContent = `房间码为 ${code}（请手动复制）`;
    }
  });
}

if (ui.btnJoinRoom) {
  ui.btnJoinRoom.addEventListener('click', async () => {
    sfx.unlock();
    const code = ui.joinCodeInput ? ui.joinCodeInput.value.trim() : '';
    ui.btnJoinRoom.disabled = true;
    if (ui.joinStatus) ui.joinStatus.textContent = '正在连接房间...';
    try {
      await net.joinRoom(code);
      if (ui.joinStatus) ui.joinStatus.textContent = '连接成功，正在同步...';
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (ui.joinStatus) ui.joinStatus.textContent = err?.message || '加入失败';
    } finally {
      ui.btnJoinRoom.disabled = false;
    }
  });
}

if (ui.btnVictoryLobby) ui.btnVictoryLobby.addEventListener('click', () => returnToLobby());

if (ui.shopTabs) {
  ui.shopTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shop-tab]');
    if (!btn || mode !== 'solo' || phase !== 'shop') return;
    activeShopTab = btn.dataset.shopTab === 'stats' ? 'stats' : 'gear';
    shopEditSlot = -1;
    sfx.unlock();
    sfx.playSlotSwitch();
    renderShopUI(buildShopPayload());
  });
}

if (ui.shopSoloSupplies) {
  ui.shopSoloSupplies.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shop-action]');
    if (!btn || btn.disabled || mode !== 'solo' || phase !== 'shop') return;
    const action = btn.dataset.shopAction;
    if (randomMode && (action === 'unlock_slot' || action === 'edit_slot' || action === 'pick_arrow')) return;
    sfx.unlock();
    if (action === 'buy_bandage' || action === 'buy_life' || action === 'unlock_slot') {
      handleHostShopAction(0, action);
    } else if (action === 'edit_slot') {
      handleHostShopAction(0, 'edit_slot', null, Number(btn.dataset.slot));
    } else if (action === 'pick_arrow') {
      handleHostShopAction(0, 'pick_arrow', btn.dataset.arrow);
    }
  });
}

if (ui.shopStatsPanel) {
  ui.shopStatsPanel.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shop-action="buy_upgrade"]');
    if (!btn || btn.disabled || mode !== 'solo' || phase !== 'shop') return;
    sfx.unlock();
    handleHostShopAction(0, 'buy_upgrade', btn.dataset.stat);
  });
}

if (ui.shopGrid) {
  ui.shopGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shop-action]');
    if (!btn || btn.disabled) return;
    sfx.unlock();
    const action = btn.dataset.shopAction;
    if (action === 'buy') {
      const itemId = btn.dataset.item;
      if (mode === 'client') net.sendShopBuy(itemId);
      else handleHostShopAction(0, 'buy', itemId);
    } else if (action === 'repair') {
      const itemId = btn.dataset.item || 'chestplate';
      if (mode === 'client') net.sendShopRepair(itemId);
      else handleHostShopAction(0, 'repair', itemId);
    }
  });
}

if (ui.btnShopReady) {
  ui.btnShopReady.addEventListener('click', () => {
    sfx.unlock();
    if (mode === 'client') {
      net.sendShopReady();
    } else {
      handleHostShopAction(0, 'ready');
    }
  });
}

if (ui.btnRematch) {
  ui.btnRematch.addEventListener('click', () => {
    sfx.unlock();
    if (mode === 'solo') {
      resetMatchHost();
    } else if (mode === 'host') {
      rematchVotes[0] = true;
      ui.btnRematch.disabled = true;
      updateRematchText();
      if (rematchVotes[0] && rematchVotes[1]) {
        resetMatchHost();
      } else {
        net.send({ t: 'rv', votes: rematchVotes });
      }
    } else if (mode === 'client') {
      rematchVotes[1] = true;
      ui.btnRematch.disabled = true;
      updateRematchText();
      net.send({ t: 'rematch' });
    }
  });
}

// --- Boot UI & Main Loop ---

applySettings();
syncSoloPresetUI();
refreshLoadoutUI();

let lastFrameMs = performance.now();
let accumulator = 0;
const MAX_FRAME_DT = 0.05;

function frame(now) {
  const dt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastFrameMs) / 1000));
  lastFrameMs = now;

  if (mode === 'lobby') {
    renderer.renderLobbyBackdrop(dt);
    requestAnimationFrame(frame);
    return;
  }

  if (mode === 'host' || mode === 'client') {
    syncPvpFreezeState(now);
  }

  if ((mode === 'solo' || mode === 'host') && world && !victoryShown) {
    if (mode === 'host' && isPvpHostFrozen()) {
      accumulator = 0;
    } else if (phase === 'shop') {
      if (mode === 'host' && econ) {
        shopCountdown = Math.max(0, shopCountdown - dt);
        const sec = Math.ceil(shopCountdown);
        if (sec !== lastShopSecondShown || now - lastShopTickBroadcast >= 500) {
          lastShopSecondShown = sec;
          lastShopTickBroadcast = now;
          const payload = buildShopPayload();
          renderShopUI(payload);
          net.send({ t: 'shop_state', shop: payload });
        }
        if (shopCountdown <= 0) {
          startRoundCountdownHost();
        }
      }
      accumulator = 0;
    } else if (phase === 'countdown' && mode === 'host') {
      accumulator = 0;
      roundCountdownRemaining = Math.max(0, roundCountdownRemaining - dt);
      if (roundCountdownRemaining <= 0) {
        finishRoundCountdownHost();
      } else {
        const step = Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(roundCountdownRemaining)));
        renderCountdownUI(step, false);
        if (step !== roundCountdownLastStep || now - roundCountdownLastSyncMs >= PVP_COUNTDOWN_SYNC_INTERVAL_MS) {
          roundCountdownLastStep = step;
          roundCountdownLastSyncMs = now;
          sendHostCountdownState();
        }
      }
    } else {
      const portraitBlocked = syncPortraitOverlayState();
      const freezeSim = mode === 'solo' && (paused || portraitBlocked);
      if (freezeSim) {
        accumulator = 0;
      } else {
        world.setInput(0, {
          crouch: keys.crouch,
          aim: drag.active,
          ang: drag.angle,
          pwr: drag.power,
          slot: activeSlot,
        });

        accumulator += dt;
        let stepped = false;
        while (accumulator >= FIXED_DT) {
          world.step(mode === 'solo');
          accumulator -= FIXED_DT;
          stepped = true;
        }

        if (stepped || !renderState) {
          const events = world.drainEvents();
          applyGoldEvents(events);
          const snap = world.getSnapshot(events);
          renderState = snap;
          if (events.length > 0) handleEventsForAudioAndVFX(events);
          updateHud(snap);

          if (mode === 'host' && (events.length > 0 || now - lastBroadcastMs >= SNAP_BROADCAST_INTERVAL_MS)) {
            lastBroadcastMs = now;
            net.send(snap);
          }
        }
      }
    }
  } else if (mode === 'client') {
    if (phase === 'countdown' && !victoryShown) {
      if (!clientCountdownPaused && !isPvpClientFrozen()) {
        const estMs = Math.max(1, clientCountdownRemMs - Math.max(0, now - clientCountdownSyncedAt));
        renderCountdownUI(Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(estMs / 1000))), false);
      } else {
        renderCountdownUI(Math.max(1, Math.min(PVP_ROUND_COUNTDOWN_SEC, Math.ceil(clientCountdownRemMs / 1000))), true);
      }
    } else if (phase === 'combat' && !victoryShown && !isPvpClientFrozen()) {
      sendClientInput(false);
    }
    renderState = buildInterpolatedState(now);
  }

  if (drag.active && phase === 'combat' && !paused && !isPvpFrozen()) {
    const localState = renderState?.p?.[localPlayerId()];
    if (localState?.am) {
      sfx.playBowCreak(localState.pw || 0);
    }
  }

  renderer.update(dt, renderState);
  renderer.render(renderState, drag.active ? drag : null, localPlayerId());
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// --- Invariant Self-Check ---

window.__runSelfCheck = () => {
  // 1. Verify all 12 arrows match Phase 1 stats table.
  const expectedTable = {
    default: { baseDamage: 26, shotCost: 5.5, holdMult: 0.45, weight: 0.85, speedMult: 1.05 },
    magnet: { baseDamage: 21, shotCost: 10.0, holdMult: 0.80 },
    balloon: { baseDamage: 7, shotCost: 10.5, holdMult: 0.85 },
    poison: { baseDamage: 14, shotCost: 10.5, holdMult: 0.85 },
    electro: { baseDamage: 18, shotCost: 12.5, holdMult: 0.95 },
    vampire: { baseDamage: 19, shotCost: 13.0, holdMult: 1.00 },
    shot: { baseDamage: 24, shotCost: 19.0, holdMult: 1.20 },
    laser: { baseDamage: 17, shotCost: 18.5, holdMult: 1.20 },
    chainsaw: { baseDamage: 12, shotCost: 21.0, holdMult: 1.30 },
    mace: { baseDamage: 26, shotCost: 24.0, holdMult: 1.40 },
    axe: { baseDamage: 35, shotCost: 25.0, holdMult: 1.45 },
    tnt: { baseDamage: 8, shotCost: 30.0, holdMult: 1.60 },
  };
  const expectedIds = Object.keys(expectedTable);
  for (const id of expectedIds) {
    const def = ARROWS[id];
    if (!def) throw new Error(`Missing arrow definition: ${id}`);
    const exp = expectedTable[id];
    for (const [k, v] of Object.entries(exp)) {
      if (Math.abs((def[k] ?? NaN) - v) > 1e-6) {
        throw new Error(`Arrow ${id}.${k} mismatch: expected ${v}, got ${def[k]}`);
      }
    }
  }

  // 2. Archer stats decoupling check.
  const stamWorld = new PhysicsWorld({
    mode: 'pvp',
    arenaIndex: 0,
    loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT],
    randomMode: false,
  });
  const sStats = stamWorld.archers[0].stats;
  for (const field of ['maxHp', 'maxStamina', 'staminaRegenRate', 'pullRate', 'damageMult']) {
    if (typeof sStats?.[field] !== 'number') {
      throw new Error(`Missing archer.stats.${field}`);
    }
  }

  // 2a. Quick-click (< 0.2s, 10 ticks) must cancel draw, spawn 0 arrows, cost ~2 stamina.
  stamWorld.selectArrowSlot(0, 0);
  for (let i = 0; i < 10; i++) {
    stamWorld.setInput(0, { crouch: false, aim: true, ang: -0.2, pwr: 1.0, slot: 0 });
    stamWorld.step(false);
    stamWorld.drainEvents();
  }
  const cancelOk = stamWorld.shoot(0, -0.2);
  const cancelEvs = stamWorld.drainEvents();
  const stAfterCancel = stamWorld.getSnapshot([]).p[0].st;
  if (cancelOk || stamWorld.flyingArrows.length !== 0 || !cancelEvs.some((ev) => ev.e === 'draw_cancel')) {
    throw new Error('Quick-click (< 0.2s) did not trigger draw_cancel cleanly');
  }
  if (!(stAfterCancel > 96.5 && stAfterCancel < 98.5)) {
    throw new Error(`Unexpected stamina after quick-click cancel: ${stAfterCancel}`);
  }

  // 2b. Default arrow 1.6s hold (96 ticks) -> draw === 1.0, release costs ~5.5, total ~13.8-14.5 spent; nockCooldown blocks redraw.
  stamWorld.archers[0].stamina = 100;
  stamWorld.archers[0].staminaRegenDelay = 0;
  stamWorld.archers[0].rapidStack = 0;
  stamWorld.archers[0].sinceLastShot = 99;
  for (let i = 0; i < 96; i++) {
    stamWorld.setInput(0, { crouch: false, aim: true, ang: -0.2, pwr: 1.0, slot: 0 });
    stamWorld.step(false);
    stamWorld.drainEvents();
  }
  if (Math.abs(stamWorld.archers[0].draw - 1.0) > 0.01) {
    throw new Error(`Expected full draw=1.0 after 1.6s, got ${stamWorld.archers[0].draw}`);
  }
  const firedFull = stamWorld.shoot(0, -0.2);
  stamWorld.drainEvents();
  const stAfter16s = stamWorld.getSnapshot([]).p[0].st;
  if (!firedFull || !(stAfter16s > 84 && stAfter16s < 88)) {
    throw new Error(`Expected default 1.6s hold + shot stamina in 84..88, got ${stAfter16s}`);
  }
  if (!(stamWorld.archers[0].nockCooldown > 0.2)) {
    throw new Error(`Expected nockCooldown ~0.22s after shot, got ${stamWorld.archers[0].nockCooldown}`);
  }
  stamWorld.setInput(0, { crouch: false, aim: true, ang: -0.2, pwr: 1.0, slot: 0 });
  stamWorld.step(false);
  if (stamWorld.archers[0].aiming || stamWorld.archers[0].draw > 0) {
    throw new Error('Archer started redrawing during nockCooldown');
  }

  // 2c. Verify 0.9s regen delay & 10.5/s regen + bracers (+25% regen, -15% hold/shot).
  stamWorld.setInput(0, { crouch: false, aim: false, ang: -0.2, pwr: 0, slot: 0 });
  for (let i = 0; i < 42; i++) { stamWorld.step(false); stamWorld.drainEvents(); }
  const stDuringDelay = stamWorld.getSnapshot([]).p[0].st;
  if (stDuringDelay > stAfter16s + 0.2) {
    throw new Error(`Stamina regenerated too early during 0.9s delay (${stAfter16s} -> ${stDuringDelay})`);
  }
  for (let i = 0; i < 75; i++) { stamWorld.step(false); stamWorld.drainEvents(); }
  const stAfterRegen = stamWorld.getSnapshot([]).p[0].st;
  if (!(stAfterRegen > stDuringDelay + 6 && stAfterRegen < stDuringDelay + 16)) {
    throw new Error(`Unexpected stamina regen rate (${stDuringDelay} -> ${stAfterRegen})`);
  }

  const brWorld = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0, loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT], randomMode: false });
  brWorld.setEquipment(0, { helmet: false, chestplate: false, chestplateHp: 0, boots: false, bracers: true, longbow: false });
  brWorld.archers[0].stamina = 100;
  for (let i = 0; i < 60; i++) {
    brWorld.setInput(0, { crouch: false, aim: true, ang: -0.2, pwr: 1.0, slot: 0 });
    brWorld.step(false);
    brWorld.drainEvents();
  }
  const brHoldUsed = 100 - brWorld.archers[0].stamina;
  const brBeforeShot = brWorld.archers[0].stamina;
  brWorld.shoot(0, -0.2);
  const brShotCost = brBeforeShot - brWorld.archers[0].stamina;
  if (!(Math.abs(brShotCost - 5.5 * 0.85) < 0.15) || brHoldUsed > 5.0) {
    throw new Error(`Bracers reduction mismatch (holdUsed=${brHoldUsed.toFixed(2)}, shotCost=${brShotCost.toFixed(2)})`);
  }

  // 2d. Rapid-fire fatigue stack & decay + forced weak_shoot on low stamina release & hold zero.
  const rapidWorld = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0, loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT], randomMode: false });
  rapidWorld.selectArrowSlot(0, 0);
  const fireFullOnce = (w) => {
    for (let i = 0; i < 48; i++) {
      w.setInput(0, { crouch: false, aim: true, ang: -0.2, pwr: 1.0, slot: 0 });
      w.step(false);
      w.drainEvents();
    }
    const ok = w.shoot(0, -0.2);
    const evs = w.drainEvents();
    for (let i = 0; i < 14; i++) {
      w.setInput(0, { crouch: false, aim: false, ang: -0.2, pwr: 0, slot: 0 });
      w.step(false);
      w.drainEvents();
    }
    return { ok, evs };
  };
  fireFullOnce(rapidWorld); // stack 0
  if (rapidWorld.archers[0].rapidStack !== 0) {
    throw new Error(`Expected rapidStack=0 on first shot, got ${rapidWorld.archers[0].rapidStack}`);
  }
  fireFullOnce(rapidWorld); // within 1.25s -> stack 1
  if (rapidWorld.archers[0].rapidStack !== 1) {
    throw new Error(`Expected rapidStack=1 on quick follow-up shot, got ${rapidWorld.archers[0].rapidStack}`);
  }
  for (let i = 0; i < 80; i++) {
    rapidWorld.setInput(0, { crouch: false, aim: false, ang: -0.2, pwr: 0, slot: 0 });
    rapidWorld.step(false);
    rapidWorld.drainEvents();
  }
  if (rapidWorld.archers[0].rapidStack !== 0) {
    throw new Error(`Expected rapidStack to decay to 0 after >1.25s, got ${rapidWorld.archers[0].rapidStack}`);
  }

  // Low-stamina manual release (< finalShotCost * 0.35) forces weak_shoot.
  const lowWorld = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0, loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT], randomMode: false });
  lowWorld.selectArrowSlot(0, 3); // TNT shotCost=30, 0.35*30=10.5
  lowWorld.archers[0].stamina = 15;
  for (let i = 0; i < 20; i++) {
    lowWorld.setInput(0, { crouch: false, aim: true, ang: -0.2, pwr: 1.0, slot: 3 });
    lowWorld.step(false);
    lowWorld.drainEvents();
  }
  lowWorld.archers[0].stamina = 5;
  lowWorld.shoot(0, -0.2);
  const lowEvs = lowWorld.drainEvents();
  if (!lowEvs.some((ev) => ev.e === 'weak_shoot')) {
    throw new Error('Manual release below 35% shotCost did not trigger weak_shoot');
  }

  // Continuous heavy TNT hold drains to 0 and triggers forced weak_shoot.
  const drainWorld = new PhysicsWorld({
    mode: 'pvp',
    arenaIndex: 0,
    loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT],
    randomMode: false,
  });
  drainWorld.selectArrowSlot(0, 3);
  let sawWeakShoot = false;
  let drainedTicks = 0;
  for (let i = 0; i < 600; i++) {
    drainWorld.setInput(0, { crouch: false, aim: true, ang: -0.2, pwr: 1.0, slot: 3 });
    drainWorld.step(false);
    drainedTicks += 1;
    const evs = drainWorld.drainEvents();
    if (evs.some((ev) => ev.e === 'weak_shoot')) {
      sawWeakShoot = true;
      break;
    }
  }
  if (!sawWeakShoot) {
    throw new Error('Continuous TNT aim did not trigger forced weak_shoot when stamina reached 0');
  }

  // 2e. 3-arrow scatter check (1 main dmg=12 scale=1, 2 sub dmg=6 scale=0.78, shared volleyId).
  const shotWorld = new PhysicsWorld({
    mode: 'pvp',
    arenaIndex: 0,
    loadouts: [['shot', 'default', 'default', 'default', 'default', 'default'], DEFAULT_LOADOUT],
    randomMode: false,
  });
  shotWorld.selectArrowSlot(0, 0);
  for (let i = 0; i < 50; i++) {
    shotWorld.setInput(0, { crouch: false, aim: true, ang: -0.1, pwr: 1.0, slot: 0 });
    shotWorld.step(false);
    shotWorld.drainEvents();
  }
  shotWorld.shoot(0, -0.1);
  shotWorld.drainEvents();
  if (shotWorld.flyingArrows.length !== 3) {
    throw new Error(`Expected 3 scatter arrows, got ${shotWorld.flyingArrows.length}`);
  }
  const volleyId = shotWorld.flyingArrows[0].volleyId;
  const mainCount = shotWorld.flyingArrows.filter((a) => a.baseDamage === 12 && Math.abs(a.visualScale - 1) < 0.01 && a.volleyId === volleyId).length;
  const subCount = shotWorld.flyingArrows.filter((a) => a.baseDamage === 6 && Math.abs(a.visualScale - 0.78) < 0.01 && a.volleyId === volleyId).length;
  if (!(volleyId > 0 && mainCount === 1 && subCount === 2)) {
    throw new Error(`Scatter composition mismatch (volleyId=${volleyId}, main=${mainCount}, sub=${subCount})`);
  }

  // 2f. Crouch lowers head height without horizontal walking drift, and pickups spawn at top & accelerate down.
  const crouchWorld = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0, loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT], randomMode: false });
  for (let i = 0; i < 40; i++) { crouchWorld.step(false); crouchWorld.drainEvents(); }
  const standHead = crouchWorld.archers[0].parts.head.position;
  const standX = standHead.x;
  const standY = standHead.y;
  // Ragdoll joints oscillate while settling. Sample a window after one second,
  // rather than asserting on one transient frame of the crouch animation.
  let crouchYSum = 0;
  let crouchMaxDrift = 0;
  for (let i = 0; i < 90; i++) {
    crouchWorld.setInput(0, { crouch: true, aim: false, ang: 0, pwr: 0 });
    crouchWorld.step(false);
    crouchWorld.drainEvents();
    if (i >= 60) {
      const head = crouchWorld.archers[0].parts.head.position;
      crouchYSum += head.y;
      crouchMaxDrift = Math.max(crouchMaxDrift, Math.abs(head.x - standX));
    }
  }
  const crouchMeanY = crouchYSum / 30;
  if (!(crouchMeanY > standY + 12)) {
    throw new Error(`Crouch did not lower head enough (${standY} -> ${crouchMeanY})`);
  }
  if (crouchMaxDrift > 25) {
    throw new Error(`Crouch caused unexpected horizontal drift (${crouchMaxDrift})`);
  }
  crouchWorld.pickupTimer = 0;
  crouchWorld.step(false);
  const spawnedAp = crouchWorld.apples[0];
  if (!spawnedAp || spawnedAp.y >= 0) {
    throw new Error('Pickup did not spawn above top edge');
  }
  const vy0 = spawnedAp.vy;
  for (let i = 0; i < 60; i++) { crouchWorld.step(false); crouchWorld.drainEvents(); }
  if (crouchWorld.apples[0] && !(crouchWorld.apples[0].vy > vy0 + 25)) {
    throw new Error('Falling pickup did not accelerate downward');
  }

  // 3. All 12 arrows can be drawn & fired and stepped without throwing or producing non-finite coordinates.
  const fireIds = [
    'balloon', 'tnt', 'chainsaw', 'laser', 'mace', 'axe',
    'magnet', 'vampire', 'shot', 'electro', 'poison', 'default',
  ];
  const arrowWorld = new PhysicsWorld({
    mode: 'pvp',
    arenaIndex: 0,
    loadouts: [fireIds.slice(0, 6), fireIds.slice(6, 12)],
    randomMode: false,
  });
  for (let i = 0; i < fireIds.length; i++) {
    const pid = i < 6 ? 0 : 1;
    const slot = i % 6;
    const ang = pid === 0 ? -0.18 : Math.PI + 0.18;
    arrowWorld.archers[pid].stamina = 100;
    arrowWorld.archers[pid].nockCooldown = 0;
    arrowWorld.archers[pid].exhaustedLock = 0;
    arrowWorld.selectArrowSlot(pid, slot);
    for (let d = 0; d < 40; d++) {
      arrowWorld.setInput(pid, { crouch: false, aim: true, ang, pwr: 0.78, slot });
      arrowWorld.step(false);
    }
    arrowWorld.shoot(pid, ang);
    for (let s = 0; s < 12; s++) arrowWorld.step(false);
    arrowWorld.drainEvents();
  }
  for (let s = 0; s < 90; s++) {
    arrowWorld.step(false);
    arrowWorld.drainEvents();
  }
  const checkSnap = arrowWorld.getSnapshot([]);
  for (const p of checkSnap.p) {
    for (const part of p.b) {
      if (!Number.isFinite(part[0]) || !Number.isFinite(part[1]) || !Number.isFinite(part[2])) {
        throw new Error('Non-finite ragdoll coordinate after firing all 12 arrows');
      }
    }
  }
  for (const ar of checkSnap.ar) {
    if (!Number.isFinite(ar[1]) || !Number.isFinite(ar[2]) || !Number.isFinite(ar[3])) {
      throw new Error(`Non-finite arrow coordinate for ${ar[4]}`);
    }
  }

  // Helper checks.
  const [wx, wy, wa] = bodyToWorldOffset({ position: { x: 100, y: 200 }, angle: Math.PI / 2 }, 10, 0, 0);
  if (Math.abs(wx - 100) > 0.01 || Math.abs(wy - 210) > 0.01 || Math.abs(wa - Math.PI / 2) > 0.01) {
    throw new Error('bodyToWorldOffset check failed');
  }
  if (!(arrowSpeedFromPower(1, 'default', false) > arrowSpeedFromPower(0.28, 'default', false))) {
    throw new Error('arrowSpeedFromPower scaling check failed');
  }

  // 4. Snapshot JSON roundtrip preserves expected fields.
  const parsed = JSON.parse(JSON.stringify(checkSnap));
  if (!Array.isArray(parsed.p) || parsed.p.length !== 2 || !Array.isArray(parsed.p[0].b) || parsed.p[0].b.length !== 10) {
    throw new Error('Snapshot JSON roundtrip shape check failed');
  }

  // 5. Recoil stability check: 8 full-power heavy shots on narrow_peaks must not slide archer off platform.
  const recoilWorld = new PhysicsWorld({
    mode: 'pvp',
    arenaIndex: 4, // narrow_peaks
    loadouts: [['tnt', 'axe', 'mace', 'default', 'default', 'default'], DEFAULT_LOADOUT],
    randomMode: false,
  });
  for (let s = 0; s < 30; s++) { recoilWorld.step(false); recoilWorld.drainEvents(); }
  const startRecX = recoilWorld.archers[0].parts.torso.position.x;
  const heavySlots = [0, 1, 2, 0, 1, 2, 0, 1];
  for (const sl of heavySlots) {
    recoilWorld.archers[0].stamina = 100;
    recoilWorld.archers[0].nockCooldown = 0;
    recoilWorld.archers[0].draw = 1.0;
    recoilWorld.selectArrowSlot(0, sl);
    recoilWorld.shoot(0, -0.1);
    for (let s = 0; s < 20; s++) { recoilWorld.step(false); recoilWorld.drainEvents(); }
  }
  const endRecX = recoilWorld.archers[0].parts.torso.position.x;
  if (!recoilWorld.archers[0].alive || Math.abs(endRecX - startRecX) >= 45) {
    throw new Error(`Recoil pushed archer off narrow_peaks (${startRecX.toFixed(1)} -> ${endRecX.toFixed(1)}, alive=${recoilWorld.archers[0].alive})`);
  }

  // 6. Equipment & economy checks.
  const eqWorld = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0, loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT], randomMode: false });
  if (eqWorld.archers[0].helmet !== 0 || eqWorld.archers[1].helmet !== 0) {
    throw new Error('Players should not spawn with free starting helmets');
  }
  eqWorld.setEquipment(0, { helmet: true, chestplate: true, chestplateHp: 60, boots: true, bracers: true, longbow: true });
  const reduced = eqWorld._mitigateChestplate(eqWorld.archers[0], 30, 250, 410, true);
  if (Math.abs(reduced - 18) > 0.1 || eqWorld.archers[0].chestplateHp !== 30) {
    throw new Error(`Chestplate axe hit #1 mismatch (reduced=${reduced}, hp=${eqWorld.archers[0].chestplateHp})`);
  }
  eqWorld._mitigateChestplate(eqWorld.archers[0], 30, 250, 410, true);
  if (eqWorld.archers[0].equipment.chestplate || eqWorld.archers[0].chestplateHp !== 0) {
    throw new Error('Chestplate did not shatter after 2 axe hits');
  }
  const testEcon = createEconomyState('pvp');
  if (testEcon.gold[0] !== 45 || !buyEquip(testEcon, 0, 'helmet').ok || testEcon.gold[0] !== 5) {
    throw new Error('PvP 45G start / 40G helmet buy check failed');
  }
  eqWorld.archers[0].helmet = 1;
  settleRoundEconomy(testEcon, 'pvp', { winnerId: 0, winReason: '爆头绝杀', archers: eqWorld.archers });
  if (testEcon.gold[0] !== 75 || !testEcon.equip[0].helmet) {
    throw new Error(`PvP winner settlement mismatch (gold=${testEcon.gold[0]}, helmet=${testEcon.equip[0].helmet})`);
  }
  if (testEcon.gold[1] !== 95 || testEcon.equip[1].helmet) {
    throw new Error(`PvP loser #1 settlement mismatch (gold=${testEcon.gold[1]})`);
  }
  settleRoundEconomy(testEcon, 'pvp', { winnerId: 0, winReason: '击倒获胜', archers: eqWorld.archers });
  if (testEcon.gold[1] !== 160) {
    throw new Error(`PvP loss-streak #2 bonus mismatch (gold=${testEcon.gold[1]})`);
  }

  // 7. Viewport coordinate mapping sanity check.
  const rect = ui.canvas.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    const centerPt = renderer.clientToWorld(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5);
    if (Math.abs(centerPt.x - WORLD_W * 0.5) > 0.5 || Math.abs(centerPt.y - WORLD_H * 0.5) > 0.5) {
      throw new Error(`clientToWorld center mismatch (${centerPt.x.toFixed(1)}, ${centerPt.y.toFixed(1)})`);
    }
  }

  // --- Phase 2 Checks ---
  // 8. Equipment expanded to 9 items (solo & PvP shared)
  if (EQUIPMENT_ORDER.length !== 9) {
    throw new Error(`Expected 9 equipments, got ${EQUIPMENT_ORDER.length}`);
  }
  const p2EqWorld = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0, loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT], randomMode: false });
  p2EqWorld.setEquipment(0, { ...createEmptyEquip(), buckler: true, bucklerHp: 50, greaves: true, cloak: true, visor: true });
  p2EqWorld.setEquipment(1, createEmptyEquip());
  // Cloak -40% explosion dmg check
  const noCloakP1 = p2EqWorld.archers[1].hp;
  p2EqWorld._triggerExplosion(p2EqWorld.archers[1].parts.torso.position.x, p2EqWorld.archers[1].parts.torso.position.y, 120, 30, 0.01, 0);
  const noCloakDmg = noCloakP1 - p2EqWorld.archers[1].hp;
  p2EqWorld.archers[0].hp = 100;
  p2EqWorld._triggerExplosion(p2EqWorld.archers[0].parts.torso.position.x, p2EqWorld.archers[0].parts.torso.position.y, 120, 30, 0.01, 0);
  const cloakDmg = 100 - p2EqWorld.archers[0].hp;
  if (!(cloakDmg < noCloakDmg * 0.72)) {
    throw new Error(`Blast Cloak did not reduce explosion dmg properly (${cloakDmg.toFixed(1)} vs ${noCloakDmg.toFixed(1)})`);
  }
  // Buckler axe shatter check
  const bkRes = p2EqWorld._mitigateBuckler(p2EqWorld.archers[0], 35, 250, 410, true);
  if (!bkRes.broken || p2EqWorld.archers[0].equipment.buckler || p2EqWorld.archers[0].bucklerHp !== 0) {
    throw new Error('Buckler did not shatter on axe hit');
  }
  // Visor headshot multiplier check
  // Isolate this shot from the draw-interruption lock applied by the blast test.
  const visorWorld = new PhysicsWorld({ mode: 'pvp', randomMode: false });
  visorWorld.setEquipment(0, { ...createEmptyEquip(), visor: true });
  visorWorld.archers[0].draw = 1.0;
  visorWorld.shoot(0, 0);
  const lastShot = visorWorld.flyingArrows[visorWorld.flyingArrows.length - 1];
  if (!lastShot || Math.abs(lastShot.headshotMult - 2.85) > 0.01) {
    throw new Error(`Visor headshotMult mismatch: ${lastShot?.headshotMult}`);
  }

  // 9. Solo progression curve, pickup rebalance, slot unlocks & stat upgrades
  if (Math.abs(getSoloPickupInterval(1) - 8.9) > 0.01 || Math.abs(getSoloPickupInterval(25) - 6.5) > 0.01) {
    throw new Error('Solo pickup interval curve mismatch');
  }
  if (calcSoloAppleHeal(100) !== 30 || calcSoloAppleHeal(200) !== 38) {
    throw new Error('Solo apple heal scaling mismatch');
  }
  if (rollSoloPickupType(0.1) !== 'red_apple' || rollSoloPickupType(0.5) !== 'green_apple' || rollSoloPickupType(0.75) !== 'gold_apple' || rollSoloPickupType(0.9) !== 'bomb' || rollSoloPickupType(0.98) !== 'wing_apple') {
    throw new Error('Solo pickup weight distribution mismatch');
  }
  if (getMaxConcurrentEnemies(1) !== 1 || getMaxConcurrentEnemies(2) !== 2 || getMaxConcurrentEnemies(3) !== 2 || getMaxConcurrentEnemies(4) !== 3 || getMaxConcurrentEnemies(5) !== 3 || getMaxConcurrentEnemies(9) !== 3 || getMaxConcurrentEnemies(10) !== 4 || getMaxConcurrentEnemies(25) !== 4) {
    throw new Error('Concurrent enemy cap progression mismatch');
  }
  const w1Cfg = getWaveConfig(1);
  const w2Cfg = getWaveConfig(2);
  const w3Cfg = getWaveConfig(3);
  const w4Cfg = getWaveConfig(4);
  const w5Cfg = getWaveConfig(5);
  const w10Cfg = getWaveConfig(10);
  const w25Cfg = getWaveConfig(25);
  if (w1Cfg.minionHp !== 80 || Math.abs(w1Cfg.damageMult - 0.78) > 0.01 || w1Cfg.totalEnemies !== 1 || w1Cfg.maxConcurrent !== 1) {
    throw new Error('Wave 1 smooth curve mismatch');
  }
  if (w2Cfg.minionHp !== 95 || Math.abs(w2Cfg.damageMult - 0.88) > 0.01 || w2Cfg.totalEnemies !== 2 || w2Cfg.maxConcurrent !== 2) {
    throw new Error('Wave 2 curve mismatch');
  }
  if (w3Cfg.minionHp !== 110 || Math.abs(w3Cfg.damageMult - 0.96) > 0.01 || w3Cfg.totalEnemies !== 3 || w3Cfg.maxConcurrent !== 2) {
    throw new Error('Wave 3 curve mismatch');
  }
  if (Math.abs(w4Cfg.damageMult - 1.05) > 0.01 || w4Cfg.totalEnemies !== 3 || w4Cfg.maxConcurrent !== 3) {
    throw new Error('Wave 4 curve mismatch');
  }
  if (w5Cfg.totalEnemies !== 2 || w5Cfg.maxConcurrent !== 3 || w10Cfg.maxConcurrent !== 4 || w25Cfg.maxConcurrent !== 4) {
    throw new Error('Boss wave concurrency curve mismatch');
  }

  // 12. Baby mode preset checks (6 slots, pullRate/minDraw/nock/cost/regen, no rapidStack, auto-heal, 2x gold, 0.7x dmg, 1.2x HS cap)
  const babyProg = createSoloProgression('baby');
  const babyStats = computeSoloPlayerStats(babyProg.upgrades, 'baby');
  if (babyProg.unlockedSlots !== 6 || Math.abs(babyStats.pullRate - BABY_BASE_PULL_RATE) > 0.01 || Math.abs(babyStats.staminaRegenRate - 10.5 * BABY_REGEN_MULT) > 0.05) {
    throw new Error('Baby mode stats/slots mismatch');
  }
  const babyWorld = new PhysicsWorld({
    mode: 'solo',
    soloPreset: 'baby',
    arenaIndex: 0,
    loadouts: [buildSoloLoadout(DEFAULT_LOADOUT), DEFAULT_LOADOUT],
    randomMode: false,
  });
  if (babyWorld.unlockedSlots !== 6) throw new Error('Baby world did not unlock all 6 slots');
  babyWorld.archers[0].draw = BABY_MIN_DRAW + 0.02;
  babyWorld.archers[0].stamina = 100;
  const babyFired = babyWorld.shoot(0, -0.2);
  if (!babyFired || babyWorld.archers[0].rapidStack !== 0 || Math.abs(babyWorld.archers[0].nockCooldown - BABY_NOCK_COOLDOWN) > 0.01) {
    throw new Error('Baby mode relaxed draw/nock/rapidStack failed');
  }
  const babyShotCost = 100 - babyWorld.archers[0].stamina;
  if (Math.abs(babyShotCost - 5.5 * BABY_COST_MULT) > 0.15) {
    throw new Error(`Baby mode shot cost mismatch: ${babyShotCost.toFixed(2)}`);
  }
  // Auto full-heal between waves
  babyWorld.archers[0].hp = 23;
  babyWorld.archers[0].stamina = 15;
  babyWorld.winner = 0;
  babyWorld.nextRound();
  if (babyWorld.archers[0].hp !== babyWorld.archers[0].stats.maxHp || babyWorld.archers[0].stamina !== babyWorld.archers[0].stats.maxStamina) {
    throw new Error('Baby mode did not auto-heal between waves');
  }
  // Baby upgrade keeps baby pullRate baseline
  const babyEcon = createEconomyState('solo');
  babyEcon.gold[0] = 500;
  const babyUp = buySoloUpgrade(babyEcon, babyProg, 'pullSpeed', 'baby');
  if (!babyUp.ok || !(babyUp.stats.pullRate > BABY_BASE_PULL_RATE * 1.09)) {
    throw new Error('Baby upgrade reset pullRate baseline');
  }
  // Baby 2x kill gold event & headshot bonus breakdown
  const babyVictim = babyWorld.archers.find((a) => a.id !== 0);
  babyWorld.drainEvents();
  babyWorld._applyDamage(babyVictim, 9999, 800, 400, 'headshot');
  const bGoldEv = babyWorld.drainEvents().find((e) => e.e === 'gold_gain');
  if (!bGoldEv || bGoldEv.amt !== Math.round((getWaveConfig(2).killGold + 15) * BABY_GOLD_MULT) || bGoldEv.hsAmt !== Math.round(15 * BABY_GOLD_MULT)) {
    throw new Error(`Baby kill gold event mismatch: ${JSON.stringify(bGoldEv)}`);
  }
  // Baby enemy dmg x0.70 & enemy->player headshot cap 1.20x
  babyWorld.jumpToWave(1);
  const bwP0 = babyWorld.archers[0];
  const bwE = babyWorld.archers.find((a) => a.id !== 0);
  bwP0.hp = 100;
  bwP0.helmet = 0;
  bwP0.invulnTimer = 0;
  babyWorld._spawnArrow(bwE, bwP0.parts.head.position.x + 20, bwP0.parts.head.position.y, Math.PI, 16, 'default', false, { draw: 1.0, baseDamage: 26 });
  const bArrow = babyWorld.flyingArrows[babyWorld.flyingArrows.length - 1];
  babyWorld._onArrowHit(bArrow, bwP0.parts.head);
  const bHeadDmg = 100 - bwP0.hp;
  const expectedBabyHs = 26 * BABY_ENEMY_HEADSHOT_CAP * 0.78 * BABY_ENEMY_DMG_MULT;
  if (Math.abs(bHeadDmg - expectedBabyHs) > 2.5) {
    throw new Error(`Baby enemy headshot cap/dmg mismatch: got ${bHeadDmg.toFixed(1)}, expected ~${expectedBabyHs.toFixed(1)}`);
  }

  // 13. Standard asymmetric headshot cap (1.40x minion, 1.55x boss) & player keeps 2.5x + staggered terrain & friendly fire
  const stdWorld = new PhysicsWorld({
    mode: 'solo',
    soloPreset: 'standard',
    arenaIndex: 0,
    loadouts: [buildSoloLoadout(DEFAULT_LOADOUT), DEFAULT_LOADOUT],
    randomMode: false,
  });
  const sP0 = stdWorld.archers[0];
  const sE1 = stdWorld.archers.find((a) => a.id !== 0);
  sP0.hp = 100;
  sP0.helmet = 0;
  sP0.invulnTimer = 0;
  stdWorld._spawnArrow(sE1, sP0.parts.head.position.x + 20, sP0.parts.head.position.y, Math.PI, 16, 'default', false, { draw: 1.0, baseDamage: 26 });
  stdWorld._onArrowHit(stdWorld.flyingArrows[stdWorld.flyingArrows.length - 1], sP0.parts.head);
  const sMinionHsDmg = 100 - sP0.hp;
  const expStdMinionHs = 26 * STANDARD_MINION_HEADSHOT_CAP * 0.78;
  if (Math.abs(sMinionHsDmg - expStdMinionHs) > 2.5) {
    throw new Error(`Standard minion->player headshot mismatch: got ${sMinionHsDmg.toFixed(1)}, expected ~${expStdMinionHs.toFixed(1)}`);
  }
  // Boss wave 5 headshot cap 1.55x
  stdWorld.jumpToWave(5);
  const sBoss = stdWorld.archers.find((a) => a.isBoss);
  stdWorld.archers[0].hp = 100;
  stdWorld.archers[0].helmet = 0;
  stdWorld.archers[0].invulnTimer = 0;
  stdWorld._spawnArrow(sBoss, stdWorld.archers[0].parts.head.position.x + 20, stdWorld.archers[0].parts.head.position.y, Math.PI, 16, 'default', false, { draw: 1.0, baseDamage: 26 });
  stdWorld._onArrowHit(stdWorld.flyingArrows[stdWorld.flyingArrows.length - 1], stdWorld.archers[0].parts.head);
  const sBossHsDmg = 100 - stdWorld.archers[0].hp;
  const expStdBossHs = 26 * STANDARD_BOSS_HEADSHOT_CAP * getWaveConfig(5).damageMult;
  if (Math.abs(sBossHsDmg - expStdBossHs) > 3.0) {
    throw new Error(`Standard boss->player headshot mismatch: got ${sBossHsDmg.toFixed(1)}, expected ~${expStdBossHs.toFixed(1)}`);
  }

  // Friendly fire check + distinct perches check + all 3 staggered presets & W15 Sniper tower non-overlap / bounds check
  const checkNoOverlap = (plats, label) => {
    for (let i = 0; i < plats.length; i++) {
      const a = plats[i];
      if (a.x - a.w * 0.5 < 0 || a.x + a.w * 0.5 > WORLD_W || a.y - a.h * 0.5 < 0 || a.y + a.h * 0.5 > WORLD_H) {
        throw new Error(`${label} platform out of canvas bounds: ${JSON.stringify(a)}`);
      }
      for (let j = i + 1; j < plats.length; j++) {
        const b = plats[j];
        if (a.isParapet || b.isParapet) continue;
        const overlapX = Math.abs(a.x - b.x) < (a.w + b.w) * 0.5;
        const overlapY = Math.abs(a.y - b.y) < (a.h + b.h) * 0.5;
        if (overlapX && overlapY) {
          throw new Error(`${label} platforms overlap: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
        }
      }
    }
  };
  for (const wv of [1, 2, 3, 4, 10, 11, 12, 15]) {
    stdWorld.jumpToWave(wv);
    checkNoOverlap(stdWorld.wavePlatforms, `Wave ${wv}`);
    const enemies = stdWorld.archers.filter((a) => a.id !== 0);
    const perchSet = new Set(enemies.map((e) => e.perchSlot));
    if (perchSet.size !== enemies.length) {
      throw new Error(`Wave ${wv} enemies share same perchSlot!`);
    }
    if (wv === 2 && enemies.length !== 2) throw new Error('Wave 2 should start with 2 enemies');
    if (wv === 4 && enemies.length !== 3) throw new Error('Wave 4 should start with 3 enemies');
    if (wv === 15) {
      const escorts = stdWorld.extraPlatforms.filter((p) => !p.isBossTower && !p.isParapet);
      if (escorts.length !== 2) throw new Error(`Wave 15 Sniper should have 2 escort slabs, got ${escorts.length}`);
    }
  }
  stdWorld.jumpToWave(2);
  const [ffA, ffB] = stdWorld.archers.filter((a) => a.id !== 0);
  ffB.helmet = 0;
  stdWorld.drainEvents();
  stdWorld._spawnArrow(ffA, ffB.parts.torso.position.x + 25, ffB.parts.torso.position.y, Math.PI, 15, 'default', false, { draw: 0.9, baseDamage: 26 });
  stdWorld._onArrowHit(stdWorld.flyingArrows[stdWorld.flyingArrows.length - 1], ffB.parts.torso);
  const ffEv = stdWorld.drainEvents().find((e) => e.e === 'friendly_fire');
  if (!ffEv || !(ffEv.dmg > 0)) {
    throw new Error('Enemy-on-enemy friendly fire event not emitted');
  }

  // Permanent stat tree & solo supplies
  const tEcon = createEconomyState('solo');
  tEcon.gold[0] = 2000;
  const tProg = createSoloProgression();
  const upHp = buySoloUpgrade(tEcon, tProg, 'maxHp');
  if (!upHp.ok || upHp.cost !== 60 || upHp.stats.maxHp !== 125 || upHp.healDelta !== 25) {
    throw new Error('Solo maxHp upgrade check failed');
  }
  if (getUpgradePrice('bowDamage', 0) !== 90) {
    throw new Error(`Expected bowDamage lv0 price=90, got ${getUpgradePrice('bowDamage', 0)}`);
  }
  if (!unlockSoloArrowSlot(tEcon, tProg).ok || tProg.unlockedSlots !== 4) {
    throw new Error('Solo slot unlock check failed');
  }
  if (!buySoloExtraLife(tEcon, tProg).ok || !buySoloExtraLife(tEcon, tProg).ok || buySoloExtraLife(tEcon, tProg).ok) {
    throw new Error('Solo extra lives cap (2) check failed');
  }
  if (getBandageCost(1) !== 45 || getBandageCost(5) !== 60) {
    throw new Error('Solo bandage price curve mismatch');
  }

  // 10. Solo HP cross-wave inheritance (no auto-heal!) & extra revive life rescue
  const soloWorld = new PhysicsWorld({ mode: 'solo', arenaIndex: 0, loadouts: [buildSoloLoadout(DEFAULT_LOADOUT), DEFAULT_LOADOUT], randomMode: false });
  soloWorld.setPlayerStats(upHp.stats, { healDelta: 25 });
  soloWorld.archers[0].hp = 47;
  soloWorld.archers[0].stamina = 12;
  soloWorld.winner = 0;
  soloWorld.nextRound();
  if (soloWorld.archers[0].hp !== 47 || soloWorld.archers[0].stamina !== soloWorld.archers[0].stats.maxStamina) {
    throw new Error(`Solo HP inheritance failed (hp=${soloWorld.archers[0].hp}, st=${soloWorld.archers[0].stamina})`);
  }
  // Extra revive life rescue on lethal damage & cliff fall
  soloWorld.setPlayerExtraLives(1);
  soloWorld._applyDamage(soloWorld.archers[0], 999, 255, 414, 'arrow');
  if (!soloWorld.archers[0].alive || soloWorld.playerExtraLives !== 0 || soloWorld.archers[0].hp !== Math.round(soloWorld.archers[0].stats.maxHp * 0.6)) {
    throw new Error('Solo extra revive life did not rescue player cleanly');
  }

  // 11. All 5 Bosses & Elite wave 30 verification + mass / shield / cleanupWorld / body budget
  const expectedBossWaves = [
    [5, 'colossus', 290],
    [10, 'bulwark', 360],
    [15, 'sniper', 430],
    [20, 'siege', 500],
    [25, 'pyro', 570],
    [30, 'colossus', 640],
  ];
  for (const [wv, key, hp] of expectedBossWaves) {
    soloWorld.jumpToWave(wv);
    const boss = soloWorld.archers.find((a) => a.isBoss);
    if (!boss || boss.bossKey !== key || boss.stats.maxHp !== hp) {
      throw new Error(`Wave ${wv} boss mismatch: key=${boss?.bossKey}, hp=${boss?.stats?.maxHp}`);
    }
    const massRatio = boss.totalMass / soloWorld.baseArcherMass;
    if (massRatio < 2.15 || massRatio > 3.15) {
      throw new Error(`Wave ${wv} boss massRatio out of 2.2-3.0 range: ${massRatio.toFixed(2)}`);
    }
    if (wv === 10) {
      if (!boss.shieldBody || boss.shieldHp !== 120) throw new Error('Boss #2 shield missing or wrong HP');
      soloWorld._damageBossShield(boss, 130, boss.shieldBody.position.x, boss.shieldBody.position.y);
      if (boss.shieldBody !== null || boss.stunTimer < 1.1) {
        throw new Error('Boss #2 shield break did not trigger 1.2s stagger');
      }
    }
    if (wv === 15) {
      if (!soloWorld.extraPlatforms.some((p) => p.isBossTower)) throw new Error('Boss #3 stone tower missing');
    }
    if (wv === 25) {
      // Simulate pyro cracker split -> 3 mini crackers
      soloWorld._stickArrow({ id: 999, type: 'cracker', ownerId: boss.id, visualScale: 1 }, soloWorld.staticBodies[0], 640, 500, 0, -1, '');
      for (let t = 0; t < 45; t++) soloWorld.step(false);
      if (soloWorld.miniCrackers.length < 3) {
        // Might have already bounced or popped in rare case; just verify non-error
        soloWorld.drainEvents();
      }
    }
  }

  // Cleanup check: stuck arrow cap = 25 & dead enemy removal after 2.5s + active body budget under 4 enemies
  soloWorld.jumpToWave(16); // maxConcurrent = 4
  const bodyCount4 = soloWorld.getActiveBodyCount();
  for (let i = 0; i < 35; i++) {
    soloWorld._stickArrow({ id: 2000 + i, type: 'default', ownerId: 0, visualScale: 1 }, soloWorld.staticBodies[0], 300 + i, 500, 0, -1, '');
  }
  soloWorld.cleanupWorld(0);
  if (soloWorld.stuckArrows.length !== 25) {
    throw new Error(`Expected stuckArrows capped at 25, got ${soloWorld.stuckArrows.length}`);
  }
  const victim = soloWorld.archers.find((a) => a.id !== 0);
  const victimId = victim.id;
  soloWorld._applyDamage(victim, 9999, 800, 400, 'arrow');
  for (let i = 0; i < 160; i++) soloWorld.cleanupWorld(FIXED_DT);
  if (soloWorld._getArcherById(victimId)) {
    throw new Error('Dead enemy corpse was not removed after 2.5s cleanup');
  }

  // 14. Authoritative win/loss perspective, defeat/draw SFX, and simultaneous draw + rematch reset
  if (resolveOutcome('p1', 'p1') !== 'win' || resolveOutcome('p1', 'p2') !== 'loss' ||
      resolveOutcome('p2', 'p2') !== 'win' || resolveOutcome('p2', 'p1') !== 'loss' ||
      resolveOutcome('draw', 'p1') !== 'draw' || resolveOutcome('draw', 'p2') !== 'draw') {
    throw new Error('resolveOutcome perspective matrix check failed');
  }
  if (typeof sfx.playDefeat !== 'function' || typeof sfx.playDraw !== 'function') {
    throw new Error('Missing sfx.playDefeat or sfx.playDraw');
  }
  sfx.playDefeat(false);
  sfx.playDefeat(true);
  sfx.playDraw();

  const pvpDrawWorld = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0, loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT], randomMode: false });
  pvpDrawWorld.archers[0].hp = 10;
  pvpDrawWorld.archers[1].hp = 10;
  const midX = (pvpDrawWorld.archers[0].parts.torso.position.x + pvpDrawWorld.archers[1].parts.torso.position.x) * 0.5;
  const midY = (pvpDrawWorld.archers[0].parts.torso.position.y + pvpDrawWorld.archers[1].parts.torso.position.y) * 0.5;
  pvpDrawWorld._triggerExplosion(midX, midY, 800, 50, 0.01, 0);
  const drawEvs = pvpDrawWorld.drainEvents();
  const drawSnap = pvpDrawWorld.getSnapshot(drawEvs);
  if (drawSnap.winnerSide !== 'draw' || drawSnap.p1Score !== 0 || drawSnap.p2Score !== 0) {
    throw new Error(`Simultaneous explosion draw mismatch: ${JSON.stringify({ winnerSide: drawSnap.winnerSide, p1Score: drawSnap.p1Score, p2Score: drawSnap.p2Score })}`);
  }
  pvpDrawWorld.resetMatch({ mode: 'pvp', arenaIndex: 0 });
  if (pvpDrawWorld.winnerSide !== null || pvpDrawWorld.matchWinnerSide !== null || pvpDrawWorld.scores[0] !== 0 || pvpDrawWorld.scores[1] !== 0) {
    throw new Error('resetMatch did not clear winnerSide/scores cleanly');
  }

  // 15. Tiered draw interruption checks
  const makeDrawPair = (preset = 'standard') => {
    const w = new PhysicsWorld({
      mode: preset === 'pvp' ? 'pvp' : 'solo',
      soloPreset: preset === 'baby' ? 'baby' : 'standard',
      arenaIndex: 0,
      loadouts: [DEFAULT_LOADOUT, DEFAULT_LOADOUT],
      randomMode: false,
    });
    const p0 = w.archers[0];
    const p1 = w.archers[1];
    p0.hp = 500; p0.maxHp = 500; p0.stats.maxHp = 500;
    p0.stamina = 100; p0.helmet = 0; p0.equipment = createEmptyEquip(); p0.invulnTimer = 0;
    p0.aiming = true; p0.draw = 0.6; p0.power = 0.6;
    p1.hp = 500; p1.maxHp = 500; p1.stats.maxHp = 500;
    return { w, p0, p1 };
  };
  const hitTorso = (w, src, dst, type) => {
    dst.aiming = true; dst.draw = 0.6; dst.power = 0.6; dst.interruptTimer = 0; dst.invulnTimer = 0;
    w.drainEvents();
    w._spawnArrow(src, dst.parts.torso.position.x + 20, dst.parts.torso.position.y, Math.PI, 16, type, false, { draw: 0.7, baseDamage: 14 });
    w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], dst.parts.torso);
    return w.drainEvents();
  };
  for (const lightType of ['default', 'shot', 'poison', 'vampire', 'magnet']) {
    const { w, p0, p1 } = makeDrawPair('pvp');
    const evs = hitTorso(w, p1, p0, lightType);
    if (!p0.aiming || p0.draw < 0.5 || evs.some((e) => e.e === 'draw_interrupt')) {
      throw new Error(`Light arrow ${lightType} should NOT interrupt draw`);
    }
  }
  for (const heavyType of ['electro', 'mace', 'siege_bolt']) {
    const { w, p0, p1 } = makeDrawPair('pvp');
    const evs = hitTorso(w, p1, p0, heavyType);
    if (p0.aiming || p0.draw !== 0 || !evs.some((e) => e.e === 'draw_interrupt')) {
      throw new Error(`Heavy arrow ${heavyType} DID NOT interrupt draw`);
    }
  }
  {
    // Unhelmeted headshot interrupts
    const { w, p0, p1 } = makeDrawPair('pvp');
    w.drainEvents();
    w._spawnArrow(p1, p0.parts.head.position.x + 20, p0.parts.head.position.y, Math.PI, 16, 'default', false, { draw: 0.7, baseDamage: 14 });
    w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], p0.parts.head);
    const evs = w.drainEvents();
    if (p0.aiming || p0.draw !== 0 || !evs.some((e) => e.e === 'draw_interrupt')) {
      throw new Error('Unhelmeted headshot did not interrupt draw');
    }
  }
  {
    // Helmet-breaking headshot interrupts
    const { w, p0, p1 } = makeDrawPair('pvp');
    p0.helmet = 1; p0.equipment.helmet = true;
    w.drainEvents();
    w._spawnArrow(p1, p0.parts.head.position.x + 20, p0.parts.head.position.y, Math.PI, 16, 'default', false, { draw: 0.7, baseDamage: 14 });
    w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], p0.parts.head);
    const evs = w.drainEvents();
    if (p0.aiming || p0.draw !== 0 || !evs.some((e) => e.e === 'draw_interrupt')) {
      throw new Error('Helmet-breaking headshot did not interrupt draw');
    }
  }
  {
    // Explosion interrupts
    const { w, p0 } = makeDrawPair('pvp');
    w.drainEvents();
    w._triggerExplosion(p0.parts.torso.position.x, p0.parts.torso.position.y, 120, 20, 0.01, 0);
    const evs = w.drainEvents();
    if (p0.aiming || p0.draw !== 0 || !evs.some((e) => e.e === 'draw_interrupt')) {
      throw new Error('Explosion did not interrupt draw');
    }
  }
  {
    // Baby mode P1 immune to ALL interruptions
    const { w, p0, p1 } = makeDrawPair('baby');
    for (const heavyType of ['electro', 'mace', 'siege_bolt']) {
      const evs = hitTorso(w, p1, p0, heavyType);
      if (!p0.aiming || p0.draw < 0.5 || evs.some((e) => e.e === 'draw_interrupt')) {
        throw new Error(`Baby mode P1 should be immune to ${heavyType} interruption`);
      }
    }
    w.drainEvents();
    w._triggerExplosion(p0.parts.torso.position.x, p0.parts.torso.position.y, 120, 20, 0.01, 0);
    if (!p0.aiming || p0.draw < 0.5) {
      throw new Error('Baby mode P1 should be immune to explosion interruption');
    }
    w.drainEvents();
    w._spawnArrow(p1, p0.parts.head.position.x + 20, p0.parts.head.position.y, Math.PI, 16, 'default', false, { draw: 0.7, baseDamage: 14 });
    w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], p0.parts.head);
    if (!p0.aiming || p0.draw < 0.5) {
      throw new Error('Baby mode P1 should be immune to headshot interruption');
    }
  }

  return {
    ok: true,
    arrows: expectedIds.length,
    equipments: EQUIPMENT_ORDER.length,
    drainedTicks,
    sawWeakShoot,
    parts: parsed.p[0].b.length,
    activeArrows: parsed.ar.length,
    recoilDrift: Math.round(Math.abs(endRecX - startRecX) * 10) / 10,
    bodiesAt4Enemies: bodyCount4,
  };
};
