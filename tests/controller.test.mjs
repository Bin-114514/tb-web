import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from './controller-harness.mjs';
import { EventEmitter } from 'node:events';

class Peer extends EventEmitter {
  destroy() { this.destroyed = true; }
}

test('solo rematch restores touch controls after each defeat', async () => {
  const { run, element } = await loadGame();
  run('startSolo()');
  for (let i = 0; i < 2; i++) {
    run("world._applyDamage(world.archers[0], 999, 0, 0, 'arrow'); frame(lastFrameMs + 40)");
    assert.ok(element('touchControls').classList.contains('hidden'));
    element('btnRematch').listeners.get('click')();
    assert.equal(element('touchControls').classList.contains('hidden'), false);
  }
});

test('leaving after the final score retires the room and rejects late arrivals', async () => {
  const { run, element } = await loadGame();
  window.Peer = Peer;
  const ready = run('net.hostRoom()');
  const peer = run('net.peer');
  peer.emit('open');
  await ready;
  const join = () => {
    const conn = new EventEmitter();
    conn.send = () => {};
    conn.close = () => { conn.closed = true; };
    peer.emit('connection', conn);
    conn.open = true;
    conn.emit('open');
    return conn;
  };
  const opponent = join();
  run("closeShopAndStartRoundHost(); world.scores[0] = 2; world._finishRound(0, 'win'); frame(lastFrameMs + 40)");
  assert.equal(element('btnRematch').disabled, false);
  opponent.emit('close');
  assert.ok(join().closed);
  assert.ok(peer.destroyed);
  assert.equal(run('victoryShown && world.scores[0] === 3'), true);
  assert.ok(element('btnRematch').disabled);
});

for (const button of ['btnCreateRoom', 'btnJoinRoom']) {
  test(button + ' cancellation preserves lobby text and enables retry', async () => {
    const { element } = await loadGame();
    window.Peer = Peer;
    element('joinCodeInput').value = '1234';
    const pending = element(button).listeners.get('click')();
    element('btnCloseRoom').listeners.get('click')();
    await pending;
    assert.equal(element(button).disabled, false);
    assert.equal(element('hostStatus').textContent, '点击“生成房间码”等待好友加入。');
    assert.equal(element('joinStatus').textContent, '');
  });
}

test('each player keeps their blind-box preference across rematches', async () => {
  for (const host of [true, false]) {
    const game = await loadGame();
    game.run(`randomMode = ${host}; net.isHost = true; startHostMatch();
      net.onMessage({ t: 'hello', randomMode: !randomMode, loadout: DEFAULT_LOADOUT });`);
    for (const action of ['', 'resetMatchHost();']) {
      assert.deepEqual([...game.run(action + 'world.randomModes')], [host, !host]);
    }
  }
});

test('interpolation follows the short arc across multiple turns', async () => {
  const game = await loadGame();
  assert.ok(Math.abs(game.run('Math.sin(lerpAngle(6, -6, 0.5))')) < 1e-8);
  assert.ok(game.run('Math.cos(lerpAngle(6, -6, 0.5))') > 0);
});

test('built-in gameplay invariants', async () => {
  const game = await loadGame();
  assert.equal(game.run('window.__runSelfCheck()').ok, true);
});

test('disconnect result stops host simulation and round transitions', async () => {
  const game = await loadGame();
  game.run('startHostMatch(); closeShopAndStartRoundHost(); net.onDisconnect();');
  const tick = game.run('world.tick');
  game.run('frame(lastFrameMs + 40);');
  assert.equal(game.run('world.tick'), tick);
  assert.equal(game.timers.size, 0);
});

test('online shop countdown updates timer only without rebuilding buttons (Host & Client)', async () => {
  const watchInnerHTML = (el) => {
    let html = '';
    let writes = 0;
    Object.defineProperty(el, 'innerHTML', {
      configurable: true,
      get() { return html; },
      set(val) { html = val; writes += 1; },
    });
    return { get writes() { return writes; }, get html() { return html; } };
  };

  // Host
  const host = await loadGame();
  const hostGrid = watchInnerHTML(host.element('shopGrid'));
  host.run('startHostMatch()');
  assert.equal(hostGrid.writes, 1);
  assert.equal(host.element('shopTimer').textContent, '10s');
  // Step ~2.1s of countdown ticks without changing gold/ready/equip
  host.run('for (let i = 0; i < 42; i++) frame(lastFrameMs + 50)');
  assert.equal(host.element('shopTimer').textContent, '8s');
  assert.equal(hostGrid.writes, 1);
  // Purchasing updates shop grid and records ownership
  host.run("handleHostShopAction(0, 'buy', 'helmet')");
  assert.equal(host.run('econ.equip[0].helmet'), true);
  assert.equal(hostGrid.writes, 2);
  // Both ready closes shop into authoritative 3-2-1 countdown, then combat after 3s
  host.run("handleHostShopAction(0, 'ready'); handleHostShopAction(1, 'ready')");
  assert.equal(host.run('phase'), 'countdown');
  assert.ok(host.element('shopModal').classList.contains('hidden'));
  assert.equal(host.element('pvpCountdownOverlay').classList.contains('hidden'), false);
  host.run('for (let i = 0; i < 61; i++) frame(lastFrameMs + 50)');
  assert.equal(host.run('phase'), 'combat');
  assert.ok(host.element('pvpCountdownOverlay').classList.contains('hidden'));
  // Rematch resets cleanly and rebuilds shop
  host.run("world.scores[0] = 2; world._finishRound(0, 'win'); resetMatchHost()");
  assert.equal(host.run('phase'), 'shop');
  assert.equal(host.run('world.scores[0]'), 0);
  assert.equal(hostGrid.writes, 3);

  // Client
  const client = await loadGame();
  const clientGrid = watchInnerHTML(client.element('shopGrid'));
  client.run(`
    const initShop = {
      mode: 'pvp', round: 1, arenaIndex: 0, scores: [0, 0],
      gold: [45, 45], equip: [createEmptyEquip(), createEmptyEquip()],
      ready: [false, false], countdown: 10, incomeNote: ['', ''],
    };
    net.onMessage({ t: 'init', snap: { t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1, p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }] }, shop: initShop });
  `);
  assert.equal(clientGrid.writes, 1);
  assert.equal(client.element('shopTimer').textContent, '10s');
  // Countdown-only updates mutate timer text only
  client.run(`
    const tickShop = (cd) => ({
      mode: 'pvp', round: 1, arenaIndex: 0, scores: [0, 0],
      gold: [45, 45], equip: [createEmptyEquip(), createEmptyEquip()],
      ready: [false, false], countdown: cd, incomeNote: ['', ''],
    });
    net.onMessage({ t: 'shop_state', shop: tickShop(9) });
    net.onMessage({ t: 'shop_state', shop: tickShop(8) });
  `);
  assert.equal(client.element('shopTimer').textContent, '8s');
  assert.equal(clientGrid.writes, 1);
  // Opponent ready updates status without rebuilding local shop grid
  client.run(`
    net.onMessage({
      t: 'shop_state',
      shop: {
        mode: 'pvp', round: 1, arenaIndex: 0, scores: [0, 0],
        gold: [45, 45], equip: [createEmptyEquip(), createEmptyEquip()],
        ready: [true, false], countdown: 7, incomeNote: ['', ''],
      },
    });
  `);
  assert.equal(client.element('shopTimer').textContent, '7s');
  assert.equal(clientGrid.writes, 1);
  // Client purchase rebuilds shop grid
  client.run(`
    const bought = createEmptyEquip(); bought.helmet = true;
    net.onMessage({
      t: 'shop_state',
      shop: {
        mode: 'pvp', round: 1, arenaIndex: 0, scores: [0, 0],
        gold: [45, 5], equip: [createEmptyEquip(), bought],
        ready: [true, false], countdown: 6, incomeNote: ['', ''],
      },
    });
  `);
  assert.equal(clientGrid.writes, 2);
  // Reset rebuilds shop cleanly
  client.run(`
    net.onMessage({
      t: 'reset',
      shop: {
        mode: 'pvp', round: 1, arenaIndex: 0, scores: [0, 0],
        gold: [45, 45], equip: [createEmptyEquip(), createEmptyEquip()],
        ready: [false, false], countdown: 10, incomeNote: ['', ''],
      },
    });
  `);
  assert.equal(client.element('shopTimer').textContent, '10s');
  assert.equal(clientGrid.writes, 3);
});

test('shop ignores Escape pause and clears residual pause on shop open and combat entry', async () => {
  const pressEsc = (game) => game.run("handleKeyDown({ code: 'Escape', preventDefault() {} })");

  // Host
  const host = await loadGame();
  host.run('startHostMatch()');
  pressEsc(host);
  assert.equal(host.run('paused'), false);
  assert.ok(host.element('pauseModal').classList.contains('hidden'));

  host.run('setPaused(true)');
  assert.equal(host.run('paused'), true);
  host.run('closeShopAndStartRoundHost()');
  assert.equal(host.run('paused'), false);
  assert.ok(host.element('pauseModal').classList.contains('hidden'));

  host.run('setPaused(true)');
  assert.equal(host.run('paused'), true);
  host.run('openShopHost(false)');
  assert.equal(host.run('paused'), false);
  assert.ok(host.element('pauseModal').classList.contains('hidden'));

  // Client
  const client = await loadGame();
  client.run(`
    const shop = {
      mode: 'pvp', round: 1, arenaIndex: 0, scores: [0, 0],
      gold: [45, 45], equip: [createEmptyEquip(), createEmptyEquip()],
      ready: [false, false], countdown: 10, incomeNote: ['', ''],
    };
    net.onMessage({ t: 'init', snap: { t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1, p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }] }, shop });
  `);
  pressEsc(client);
  assert.equal(client.run('paused'), false);
  assert.ok(client.element('pauseModal').classList.contains('hidden'));

  client.run('setPaused(true)');
  assert.equal(client.run('paused'), true);
  client.run(`
    net.onMessage({
      t: 'shop_state',
      shop: {
        mode: 'pvp', round: 1, arenaIndex: 0, scores: [0, 0],
        gold: [45, 45], equip: [createEmptyEquip(), createEmptyEquip()],
        ready: [false, false], countdown: 9, incomeNote: ['', ''],
      },
    });
  `);
  assert.equal(client.run('paused'), false);
  assert.ok(client.element('pauseModal').classList.contains('hidden'));

  client.run('setPaused(true)');
  assert.equal(client.run('paused'), true);
  client.run("net.onMessage({ t: 'shop_end' })");
  assert.equal(client.run('paused'), false);
  assert.ok(client.element('pauseModal').classList.contains('hidden'));
});

test('solo blind-box hides quiver unlock/replace controls and rejects slot actions without spending gold', async () => {
  const blind = await loadGame();
  blind.run("randomMode = true; soloPreset = 'standard'; startSolo(); econ.gold[0] = 500; world.archers[0].hp = 50; openShopHost(false);");
  const blindHtml = blind.element('shopSoloSupplies').innerHTML;
  assert.ok(blindHtml.includes('buy_bandage'));
  assert.ok(blindHtml.includes('buy_life'));
  assert.ok(!blindHtml.includes('unlock_slot'));
  assert.ok(!blindHtml.includes('edit_slot'));
  assert.ok(!blindHtml.includes('quiver-shop-wrap'));

  const beforeLoadout = [...blind.run('soloLoadout')];
  blind.run("handleHostShopAction(0, 'unlock_slot'); handleHostShopAction(0, 'edit_slot', null, 1); handleHostShopAction(0, 'pick_arrow', 'tnt');");
  assert.equal(blind.run('econ.gold[0]'), 500);
  assert.equal(blind.run('soloProg.unlockedSlots'), 3);
  assert.equal(blind.run('shopEditSlot'), -1);
  assert.deepEqual([...blind.run('soloLoadout')], beforeLoadout);

  // Other solo supplies, equipment, and permanent upgrades still work
  blind.run("handleHostShopAction(0, 'buy_bandage')");
  assert.ok(blind.run('world.archers[0].hp > 50'));
  assert.ok(blind.run('econ.gold[0] < 500'));
  blind.run("handleHostShopAction(0, 'buy_life')");
  assert.equal(blind.run('soloProg.extraLives'), 1);
  blind.run("handleHostShopAction(0, 'buy', 'helmet')");
  assert.equal(blind.run('econ.equip[0].helmet'), true);
  blind.run("handleHostShopAction(0, 'buy_upgrade', 'maxHp')");
  assert.equal(blind.run('soloProg.upgrades.maxHp'), 1);

  // Normal solo keeps slot unlock UI and behavior
  const normal = await loadGame();
  normal.run("randomMode = false; soloPreset = 'standard'; startSolo(); econ.gold[0] = 500; openShopHost(false);");
  assert.ok(normal.element('shopSoloSupplies').innerHTML.includes('unlock_slot'));
  normal.run("handleHostShopAction(0, 'unlock_slot')");
  assert.equal(normal.run('soloProg.unlockedSlots'), 4);
  assert.equal(normal.run('econ.gold[0]'), 400);
});

test('HUD balloon status pill reads bc instead of boss flag bo', async () => {
  const game = await loadGame();
  const p1Status = game.element('p1Status');
  const p2Status = game.element('p2Status');

  game.run('renderStatusPills(ui.p2Status, { bo: 1, bc: 0, ps: 0, el: 0, bn: 0, rs: 0, ex: 0 })');
  assert.ok(!p2Status.innerHTML.includes('浮空'));

  game.run('renderStatusPills(ui.p1Status, { bo: 0, bc: 1, ps: 0, el: 0, bn: 0, rs: 0, ex: 0 })');
  assert.ok(p1Status.innerHTML.includes('浮空'));

  game.run('renderStatusPills(ui.p2Status, { bo: 1, bc: 2, ps: 0, el: 0, bn: 0, rs: 0, ex: 0 })');
  assert.ok(p2Status.innerHTML.includes('浮空'));
});

test('visible portraitOverlay freezes solo simulation and clears held aim/crouch without changing manual pause, and never pauses PvP', async () => {
  // matchMedia path: portrait freeze, rotate resume, dismiss resume, and PvP unaffected
  const solo = await loadGame();
  let matchesPortrait = false;
  const mqListeners = [];
  solo.run('window').matchMedia = () => ({
    get matches() { return matchesPortrait; },
    addEventListener(type, fn) { if (type === 'change') mqListeners.push(fn); },
  });
  solo.run('startSolo()');
  solo.run('drag.active = true; drag.pointerId = 1; drag.power = 0.7; keyCrouchHeld = true; touchCrouchPointers.add(2); syncCrouch();');
  const tickBefore = solo.run('world.tick');
  solo.run('frame(lastFrameMs + 40)');
  assert.ok(solo.run('world.tick') > tickBefore);

  // Portrait active (not dismissed): clears held aim/crouch & freezes solo without touching paused
  matchesPortrait = true;
  solo.run('handleViewportResize()');
  assert.equal(solo.run('drag.active'), false);
  assert.equal(solo.run('drag.power'), 0);
  assert.equal(solo.run('keys.crouch'), false);
  assert.equal(solo.run('keyCrouchHeld'), false);
  assert.equal(solo.run('touchCrouchPointers.size'), 0);
  assert.equal(solo.run('world.inputs[0].aim'), false);
  assert.equal(solo.run('world.inputs[0].crouch'), false);
  assert.equal(solo.run('paused'), false);
  assert.ok(solo.element('pauseModal').classList.contains('hidden'));

  const tickFrozen = solo.run('world.tick');
  solo.run('frame(lastFrameMs + 40)');
  assert.equal(solo.run('world.tick'), tickFrozen);

  // Rotate to landscape: resumes without changing manual pause
  matchesPortrait = false;
  solo.run('frame(lastFrameMs + 40)');
  assert.ok(solo.run('world.tick') > tickFrozen);
  assert.equal(solo.run('paused'), false);

  // Return to portrait: freezes again; dismiss overlay: resumes without changing manual pause
  matchesPortrait = true;
  const tickFrozenAgain = solo.run('world.tick');
  solo.run('frame(lastFrameMs + 40)');
  assert.equal(solo.run('world.tick'), tickFrozenAgain);
  solo.element('btnDismissPortrait').listeners.get('click')();
  assert.ok(solo.element('portraitOverlay').classList.contains('dismissed'));
  solo.run('frame(lastFrameMs + 40)');
  assert.ok(solo.run('world.tick') > tickFrozenAgain);
  assert.equal(solo.run('paused'), false);

  // innerWidth/innerHeight fallback: 899 vs 900 boundary & manual pause preserved across dismiss/rotate
  const manual = await loadGame();
  manual.run('startSolo()');
  manual.run('window.innerWidth = 900; window.innerHeight = 1200;');
  const tick900 = manual.run('world.tick');
  manual.run('frame(lastFrameMs + 40)');
  assert.ok(manual.run('world.tick') > tick900);

  manual.run('setPaused(true)');
  assert.equal(manual.run('paused'), true);
  manual.run('window.innerWidth = 899; window.innerHeight = 1200; handleViewportResize();');
  assert.equal(manual.run('paused'), true);
  const tickPaused = manual.run('world.tick');
  manual.element('btnDismissPortrait').listeners.get('click')();
  manual.run('window.innerWidth = 900; window.innerHeight = 1200; handleViewportResize(); frame(lastFrameMs + 40);');
  assert.equal(manual.run('paused'), true);
  assert.equal(manual.element('pauseModal').classList.contains('hidden'), false);
  assert.equal(manual.run('world.tick'), tickPaused);
  manual.run('setPaused(false); frame(lastFrameMs + 40);');
  assert.ok(manual.run('world.tick') > tickPaused);

  // PvP never pauses or clears held aim/crouch when portrait overlay is visible
  const pvp = await loadGame();
  pvp.run('window').matchMedia = () => ({ matches: true });
  pvp.run('startHostMatch(); closeShopAndStartRoundHost();');
  pvp.run('drag.active = true; drag.pointerId = 1; drag.power = 0.7; keyCrouchHeld = true; syncCrouch();');
  const pvpTickBefore = pvp.run('world.tick');
  pvp.run('handleViewportResize(); frame(lastFrameMs + 40);');
  assert.equal(pvp.run('paused'), false);
  assert.equal(pvp.run('drag.active'), true);
  assert.equal(pvp.run('keys.crouch'), true);
  assert.ok(pvp.run('world.tick') > pvpTickBefore);
});

test('local draw_interrupt cancels local drag (including client notify host) without cancelling opponent', async () => {
  // Solo (local id 0)
  const solo = await loadGame();
  solo.run('startSolo()');
  solo.run('drag.active = true; drag.pointerId = 1; drag.power = 0.8;');
  solo.run("handleEventsForAudioAndVFX([{ e: 'draw_interrupt', p: 1 }])");
  assert.equal(solo.run('drag.active'), true);
  assert.equal(solo.run('drag.power'), 0.8);
  solo.run("handleEventsForAudioAndVFX([{ e: 'draw_interrupt', p: 0 }])");
  assert.equal(solo.run('drag.active'), false);
  assert.equal(solo.run('drag.pointerId'), null);
  assert.equal(solo.run('drag.power'), 0);

  // Host (local id 0)
  const host = await loadGame();
  host.run('startHostMatch(); closeShopAndStartRoundHost();');
  host.run('drag.active = true; drag.pointerId = 2; drag.power = 0.65;');
  host.run("handleEventsForAudioAndVFX([{ e: 'draw_interrupt', p: 1 }])");
  assert.equal(host.run('drag.active'), true);
  assert.equal(host.run('drag.power'), 0.65);
  host.run("handleEventsForAudioAndVFX([{ e: 'draw_interrupt', p: 0 }])");
  assert.equal(host.run('drag.active'), false);
  assert.equal(host.run('drag.pointerId'), null);
  assert.equal(host.run('drag.power'), 0);

  // Client (local id 1): notifies host when local drag is cancelled, ignores opponent
  const client = await loadGame();
  client.run(`
    const sent = [];
    net.send = (msg) => { sent.push(msg); return true; };
    net.onMessage({
      t: 'init',
      snap: {
        t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
        p: [
          { hp: 100, st: 100, al: 1, gd: 45, eq: [] },
          { hp: 100, st: 100, al: 1, gd: 45, eq: [] },
        ],
      },
    });
    sent.length = 0;
    drag.active = true;
    drag.pointerId = 3;
    drag.power = 0.75;
    lastSentAim = true;
  `);

  client.run(`
    net.onMessage({
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [
        { hp: 100, st: 100, al: 1, gd: 45, eq: [] },
        { hp: 100, st: 100, al: 1, gd: 45, eq: [] },
      ],
      ev: [{ e: 'draw_interrupt', p: 0 }],
    });
  `);
  assert.equal(client.run('drag.active'), true);
  assert.equal(client.run('drag.power'), 0.75);
  assert.equal(client.run("sent.some((m) => m.t === 'in' && m.aim === false)"), false);

  client.run(`
    net.onMessage({
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [
        { hp: 100, st: 100, al: 1, gd: 45, eq: [] },
        { hp: 100, st: 100, al: 1, gd: 45, eq: [] },
      ],
      ev: [{ e: 'draw_interrupt', p: 1 }],
    });
  `);
  assert.equal(client.run('drag.active'), false);
  assert.equal(client.run('drag.pointerId'), null);
  assert.equal(client.run('drag.power'), 0);
  assert.equal(client.run("sent.some((m) => m.t === 'in' && m.aim === false && m.pwr === 0)"), true);
});

test('PvP authoritative 3-2-1 countdown blocks local and remote inputs across ready, expiry, next round, and rematch; solo unchanged', async () => {
  const host = await loadGame();
  const sent = [];
  host.run('startHostMatch()');
  host.run('net.send = (m) => { globalThis.__sent.push(m); return true; }');
  host.run('globalThis.__sent = []');

  // 1) Shop timer expiry enters countdown (not direct combat)
  host.run('shopCountdown = 0.04; frame(lastFrameMs + 50)');
  assert.equal(host.run('phase'), 'countdown');
  assert.ok(host.element('shopModal').classList.contains('hidden'));
  assert.equal(host.element('pvpCountdownOverlay').classList.contains('hidden'), false);
  assert.equal(host.element('pvpCountdownNumber').textContent, '3');
  assert.ok(host.run("globalThis.__sent.some((m) => m.t === 'round_countdown' && m.step === 3)"));

  // Local and remote inputs blocked during countdown
  const tickBefore = host.run('world.tick');
  host.run(`
    world.archers[0].draw = 1;
    world.archers[1].draw = 1;
    net.onMessage({ t: 'in', crouch: true, aim: true, ang: 2.5, pwr: 0.9, slot: 1 });
    net.onMessage({ t: 'act', kind: 'shoot', ang: 2.5, slot: 1 });
    net.onMessage({ t: 'act', kind: 'jump' });
    handleKeyDown({ code: 'KeyW', preventDefault() {} });
    handleKeyDown({ code: 'KeyS', preventDefault() {} });
    ui.canvas.listeners.get('pointerdown')({ button: 0, pointerType: 'mouse', pointerId: 1, clientX: 400, clientY: 300 });
    frame(lastFrameMs + 50);
  `);
  assert.equal(host.run('world.tick'), tickBefore);
  assert.equal(host.run('world.flyingArrows.length'), 0);
  assert.equal(host.run('world.inputs[0].aim'), false);
  assert.equal(host.run('world.inputs[1].aim'), false);
  assert.equal(host.run('world.inputs[0].crouch'), false);
  assert.equal(host.run('world.inputs[1].crouch'), false);
  assert.equal(host.run('drag.active'), false);
  assert.equal(host.run('keys.crouch'), false);

  // Advance remaining countdown to authoritative combat start
  host.run('for (let i = 0; i < 65; i++) frame(lastFrameMs + 50)');
  assert.equal(host.run('phase'), 'combat');
  assert.ok(host.element('pvpCountdownOverlay').classList.contains('hidden'));
  assert.ok(host.run("globalThis.__sent.some((m) => m.t === 'shop_end')"));

  // 2) Next round -> shop -> both ready -> countdown -> combat
  host.run("world._finishRound(0, 'win'); openShopHost(true); handleHostShopAction(0, 'ready'); handleHostShopAction(1, 'ready');");
  assert.equal(host.run('phase'), 'countdown');
  host.run('for (let i = 0; i < 61; i++) frame(lastFrameMs + 50)');
  assert.equal(host.run('phase'), 'combat');

  // 3) Rematch -> shop -> both ready -> countdown
  host.run("world.scores[0] = 2; world._finishRound(0, 'win'); resetMatchHost(); handleHostShopAction(0, 'ready'); handleHostShopAction(1, 'ready');");
  assert.equal(host.run('phase'), 'countdown');
  assert.equal(host.run('world.scores[0]'), 0);

  // Client awaits authoritative shop_end and applies half-RTT skew compensation
  const client = await loadGame();
  client.run(`
    net.rttMs = 120;
    net.onMessage({
      t: 'init',
      snap: { t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1, p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }] },
    });
    net.onMessage({ t: 'round_countdown', remMs: 1050, step: 2, paused: false, round: 1 });
  `);
  assert.equal(client.run('phase'), 'countdown');
  // 1050ms - 60ms half-RTT = 990ms -> displays 1
  assert.equal(client.element('pvpCountdownNumber').textContent, '1');
  // Client inputs blocked during countdown
  client.run(`
    ui.canvas.listeners.get('pointerdown')({ button: 0, pointerType: 'mouse', pointerId: 1, clientX: 400, clientY: 300 });
    handleKeyDown({ code: 'KeyW', preventDefault() {} });
    frame(lastFrameMs + 2000);
  `);
  assert.equal(client.run('drag.active'), false);
  // Even after waiting past local estimate, client stays in countdown until host sends shop_end
  assert.equal(client.run('phase'), 'countdown');
  client.run(`
    net.onMessage({ t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1, p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }] });
  `);
  assert.equal(client.run('phase'), 'countdown');
  client.run("net.onMessage({ t: 'shop_end' })");
  assert.equal(client.run('phase'), 'combat');
  assert.ok(client.element('pvpCountdownOverlay').classList.contains('hidden'));

  // Solo shop remains unchanged (direct to combat, no countdown overlay)
  const solo = await loadGame();
  solo.run("startSolo(); openShopHost(false); handleHostShopAction(0, 'ready');");
  assert.equal(solo.run('phase'), 'combat');
  assert.ok(solo.element('pvpCountdownOverlay').classList.contains('hidden'));
  assert.ok(sent.length === 0);
});

test('PvP temporary stall and host tab hidden freeze all phases without resetting score, and forfeit stays immediate', async () => {
  const host = await loadGame();
  host.run(`
    globalThis.__sent = [];
    net.connected = true;
    net.rttMs = 42;
    net.linkState = 'healthy';
    net.send = (m) => { globalThis.__sent.push(m); return true; };
    startHostMatch();
    world.scores[0] = 1;
    world.scores[1] = 2;
  `);

  // Shop freezes on link stall
  const shopBefore = host.run('shopCountdown');
  host.run("net.linkState = 'stalled'; net.rttMs = null; net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });");
  assert.equal(host.element('pvpWaitOverlay').classList.contains('hidden'), false);
  assert.equal(host.element('pvpNetText').textContent, '等待响应 · RTT --');
  host.run("handleHostShopAction(0, 'buy', 'helmet'); frame(lastFrameMs + 50); frame(lastFrameMs + 50);");
  assert.equal(host.run('econ.equip[0].helmet'), false);
  assert.equal(host.run('shopCountdown'), shopBefore);

  // Resume shop on healthy link
  host.run("net.linkState = 'healthy'; net.rttMs = 55; net.onLinkStatus({ state: 'healthy', rttMs: 55, connected: true });");
  assert.ok(host.element('pvpWaitOverlay').classList.contains('hidden'));
  assert.equal(host.element('pvpNetText').textContent, 'RTT 55ms');

  // Countdown freezes when host tab is hidden
  host.run("handleHostShopAction(0, 'ready'); handleHostShopAction(1, 'ready');");
  assert.equal(host.run('phase'), 'countdown');
  const cdBefore = host.run('roundCountdownRemaining');
  host.document.hidden = true;
  host.document.visibilityState = 'hidden';
  host.document.dispatch('visibilitychange');
  assert.equal(host.element('pvpWaitOverlay').classList.contains('hidden'), false);
  host.run('for (let i = 0; i < 20; i++) frame(lastFrameMs + 50)');
  assert.equal(host.run('roundCountdownRemaining'), cdBefore);

  // Also stall link while hidden -> becoming visible alone must NOT resume!
  host.run("net.linkState = 'stalled'; net.rttMs = null; net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });");
  host.document.hidden = false;
  host.document.visibilityState = 'visible';
  host.document.dispatch('visibilitychange');
  assert.equal(host.element('pvpWaitOverlay').classList.contains('hidden'), false);
  host.run('for (let i = 0; i < 10; i++) frame(lastFrameMs + 50)');
  assert.equal(host.run('roundCountdownRemaining'), cdBefore);

  // Both visible and responsive -> resumes without resetting score or countdown
  host.run("net.linkState = 'healthy'; net.rttMs = 38; net.onLinkStatus({ state: 'healthy', rttMs: 38, connected: true });");
  assert.ok(host.element('pvpWaitOverlay').classList.contains('hidden'));
  assert.equal(host.run('world.scores[0]'), 1);
  assert.equal(host.run('world.scores[1]'), 2);

  // Advance to combat, hold aim/crouch, then stall -> cleared & blocked, no queued shot on resume
  host.run('for (let i = 0; i < 65; i++) frame(lastFrameMs + 50)');
  assert.equal(host.run('phase'), 'combat');
  host.run(`
    drag.active = true; drag.pointerId = 1; drag.power = 0.8; drag.startX = 200; drag.startY = 200; drag.curX = 100; drag.curY = 200;
    keyCrouchHeld = true; syncCrouch();
    world.setInput(1, { crouch: true, aim: true, ang: 3.1, pwr: 0.7 });
    world.archers[0].aiming = true; world.archers[0].draw = 0.8;
    world.archers[1].aiming = true; world.archers[1].draw = 0.8;
  `);
  const tickBefore = host.run('world.tick');
  host.run("net.linkState = 'stalled'; net.rttMs = null; net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });");
  assert.equal(host.run('drag.active'), false);
  assert.equal(host.run('keys.crouch'), false);
  assert.equal(host.run('world.inputs[0].aim'), false);
  assert.equal(host.run('world.inputs[1].aim'), false);
  assert.equal(host.run('world.archers[0].draw'), 0);
  assert.equal(host.run('world.archers[1].draw'), 0);
  host.run("net.onMessage({ t: 'act', kind: 'shoot', ang: 3.1 }); frame(lastFrameMs + 50);");
  assert.equal(host.run('world.tick'), tickBefore);
  assert.equal(host.run('world.flyingArrows.length'), 0);

  // Resume combat: world score preserved, no queued shot
  host.run("net.linkState = 'healthy'; net.rttMs = 31; net.onLinkStatus({ state: 'healthy', rttMs: 31, connected: true }); frame(lastFrameMs + 40);");
  assert.ok(host.run('world.tick') > tickBefore);
  assert.equal(host.run('world.flyingArrows.length'), 0);
  assert.equal(host.run('world.scores[0]'), 1);
  assert.equal(host.run('world.scores[1]'), 2);

  // Inter-round transition timer freezes while hidden/stalled and resumes afterward
  host.run("world._finishRound(0, 'win'); frame(lastFrameMs + 40);");
  assert.equal(host.run('Boolean(roundTimer)'), true);
  host.document.hidden = true;
  host.document.visibilityState = 'hidden';
  host.document.dispatch('visibilitychange');
  assert.equal(host.run('roundTimer'), null);
  assert.ok(host.run('pvpTransitionRemainingMs > 0'));
  host.document.hidden = false;
  host.document.visibilityState = 'visible';
  host.document.dispatch('visibilitychange');
  assert.equal(host.run('Boolean(roundTimer)'), true);

  // Explicit forfeit while frozen completes immediately
  host.run("net.linkState = 'stalled'; net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });");
  host.run("net.onMessage({ t: 'forfeit', loserSide: 'p2', p1Score: 2, p2Score: 2 });");
  assert.equal(host.run('victoryShown'), true);
  assert.equal(host.element('victoryReason').textContent, '对手已投降');
  assert.ok(host.element('pvpWaitOverlay').classList.contains('hidden'));
  assert.equal(host.timers.size, 0);
});

test('RTT pill updates live in shop/pause without snapshots and distinguishes timeout vs close disconnect', async () => {
  const host = await loadGame();
  host.run("startHostMatch(); net.connected = true; net.linkState = 'healthy'; net.rttMs = 24; net.onLinkStatus({ state: 'healthy', rttMs: 24, connected: true });");
  assert.equal(host.element('pvpNetPill').classList.contains('hidden'), false);
  assert.equal(host.element('pvpNetText').textContent, 'RTT 24ms');

  // Update RTT inside shop with no frame() or snapshots
  host.run("net.rttMs = 210; net.onLinkStatus({ state: 'healthy', rttMs: 210, connected: true });");
  assert.equal(host.element('pvpNetText').textContent, 'RTT 210ms');
  assert.ok(host.element('pvpNetDot').classList.contains('state-warn'));

  // Stale RTT clears immediately
  host.run("net.rttMs = null; net.linkState = 'stalled'; net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });");
  assert.equal(host.element('pvpNetText').textContent, '等待响应 · RTT --');

  // Terminal liveness timeout shows timeout reason and clears timers
  host.run("net.onDisconnect({ reason: 'timeout' });");
  assert.equal(host.run('victoryShown'), true);
  assert.equal(host.element('victoryReason').textContent, '对手响应超时');
  assert.equal(host.timers.size, 0);
  assert.equal(host.element('pvpNetText').textContent, '连接已断开 · RTT --');
});

test('host lobby signaling status reflects offline/recovered/closed and cancel/recreate path', async () => {
  const host = await loadGame();
  window.Peer = Peer;
  const ready = host.element('btnCreateRoom').listeners.get('click')();
  const peer = host.run('net.peer');
  peer.emit('open');
  await ready;

  assert.equal(host.element('btnCancelHostRoom').classList.contains('hidden'), false);
  assert.equal(host.element('btnCreateRoom').textContent, '重新创建');
  assert.equal(host.element('btnCopyCode').disabled, false);

  peer.emit('disconnected');
  assert.ok(host.element('hostStatus').classList.contains('is-offline'));
  assert.equal(host.element('btnCopyCode').disabled, true);

  peer.emit('open');
  assert.ok(host.element('hostStatus').classList.contains('is-recovered'));
  assert.equal(host.element('btnCopyCode').disabled, false);

  peer.emit('close');
  assert.ok(host.element('hostStatus').classList.contains('is-offline'));
  assert.equal(host.element('hostRoomCode').textContent, '----');

  host.element('btnCancelHostRoom').listeners.get('click')();
  assert.equal(host.element('hostStatus').textContent, '点击“生成房间码”等待好友加入。');
  assert.ok(host.element('btnCancelHostRoom').classList.contains('hidden'));
  assert.equal(host.element('btnCreateRoom').textContent, '生成房间码');
});

test('PvP net pill and countdown DOM do not rewrite on unchanged frames', async () => {
  const watchText = (el) => {
    let val = el.textContent ?? '';
    let writes = 0;
    Object.defineProperty(el, 'textContent', {
      configurable: true,
      get() { return val; },
      set(next) { val = next; writes += 1; },
    });
    return { get writes() { return writes; }, get value() { return val; } };
  };

  const host = await loadGame();
  const netText = watchText(host.element('pvpNetText'));
  const cdNum = watchText(host.element('pvpCountdownNumber'));
  const cdSub = watchText(host.element('pvpCountdownSub'));

  host.run("startHostMatch(); net.connected = true; net.linkState = 'healthy'; net.rttMs = 30; net.onLinkStatus({ state: 'healthy', rttMs: 30, connected: true });");
  const netWritesAfterStart = netText.writes;
  host.run('for (let i = 0; i < 10; i++) frame(lastFrameMs + 50)');
  assert.equal(netText.writes, netWritesAfterStart);

  // Enter 3-2-1 countdown: number rewrites only on 3 -> 2 -> 1 transitions, subtitle only once
  host.run("handleHostShopAction(0, 'ready'); handleHostShopAction(1, 'ready');");
  const cdNumAfterEnter = cdNum.writes;
  const cdSubAfterEnter = cdSub.writes;
  // ~0.75s stays on step 3
  host.run('for (let i = 0; i < 15; i++) frame(lastFrameMs + 50)');
  assert.equal(cdNum.writes, cdNumAfterEnter);
  assert.equal(cdSub.writes, cdSubAfterEnter);
  assert.equal(netText.writes, netWritesAfterStart);

  // Advance across step 2 and step 1 without stalling
  host.run('for (let i = 0; i < 20; i++) frame(lastFrameMs + 50)');
  assert.equal(cdNum.value, '2');
  assert.equal(cdNum.writes, cdNumAfterEnter + 1);
  assert.equal(cdSub.writes, cdSubAfterEnter);

  // Stall updates net pill and countdown subtitle exactly once across repeated frozen frames
  host.run("net.linkState = 'stalled'; net.rttMs = null; net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });");
  const netWritesStalled = netText.writes;
  const cdSubStalled = cdSub.writes;
  host.run('for (let i = 0; i < 10; i++) frame(lastFrameMs + 50)');
  assert.equal(netText.writes, netWritesStalled);
  assert.equal(cdSub.writes, cdSubStalled);
});

test('buildInterpolatedState skips JSON cloning, isolates ingested snapshots, and preserves fields & wraparound interpolation', async () => {
  const game = await loadGame();
  const res = game.run(`
    const src1 = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1,
      sc: [1, 0], xp: [[10, 20]],
      p: [
        { hp: 90, st: 80, al: 1, ag: Math.PI - 0.1, pw: 0.2, eq: [1, 0, 0], b: [[100, 200, Math.PI - 0.1, 'extra-a']] },
        { hp: 85, st: 75, al: 1, ag: 0.2, pw: 0.4, eq: [0, 1, 50], b: [[500, 210, 0.2, 'extra-b']] },
      ],
      ar: [[10, 100, 50, Math.PI - 0.1, 'axe', 0, Math.PI - 0.2, 1]],
      sa: [[20, 200, 60, -Math.PI + 0.1, 'default', 0, 0, 1]],
      hl: [[30, 300, 70, Math.PI - 0.1, 1, 0]],
      bl: [[40, 400, 80, 410, 120, 2, 17]],
      ap: [[50, 500, 90, 'red_apple', 0.5]],
    };
    applyClientSnapshot(src1);
    // Mutating caller-owned snapshot after ingestion must not mutate stored snapshots
    src1.sc[0] = 99;
    src1.p[0].b[0][0] = 9999;

    const src2 = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1,
      sc: [1, 0], xp: [[10, 20]],
      p: [
        { hp: 88, st: 76, al: 1, ag: -Math.PI + 0.1, pw: 0.6, eq: [1, 0, 0], b: [[120, 220, -Math.PI + 0.1, 'extra-a2']] },
        { hp: 85, st: 75, al: 1, ag: 0.6, pw: 0.8, eq: [0, 1, 50], b: [[520, 230, 0.6, 'extra-b2']] },
      ],
      ar: [[10, 140, 70, -Math.PI + 0.1, 'axe', 0, -Math.PI + 0.2, 1]],
      sa: [[20, 240, 80, Math.PI - 0.1, 'default', 0, 0, 1]],
      hl: [[30, 340, 90, -Math.PI + 0.1, 1, 0]],
      bl: [[40, 440, 100, 430, 140, 2, 17]],
      ap: [[50, 540, 110, 'red_apple', 0.4]],
    };
    applyClientSnapshot(src2);
    const prevRef = prevSnap;
    const currRef = currSnap;
    const prevBodyX = prevRef.p[0].b[0][0];
    const currBodyX = currRef.p[0].b[0][0];

    let parseCalls = 0;
    let stringifyCalls = 0;
    const origParse = JSON.parse;
    const origStringify = JSON.stringify;
    JSON.parse = (...args) => { parseCalls += 1; return origParse(...args); };
    JSON.stringify = (...args) => { stringifyCalls += 1; return origStringify(...args); };
    let out;
    try {
      out = buildInterpolatedState(snapTime + INTERP_WINDOW_MS * 0.5);
    } finally {
      JSON.parse = origParse;
      JSON.stringify = origStringify;
    }

    // Empty arrays skip cloning and remain shared references
    const emptySrc = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0],
      p: [{ hp: 100, st: 100, al: 1, ag: 0, pw: 0, eq: [0], b: [[10, 20, 0]] }],
      ar: [], sa: [], hl: [], bl: [], ap: [],
    };
    applyClientSnapshot(emptySrc);
    applyClientSnapshot(emptySrc);
    const emptyOut = buildInterpolatedState(snapTime + INTERP_WINDOW_MS * 0.5);

    ({
      parseCalls,
      stringifyCalls,
      isolatedAtIngest: prevRef.sc[0] === 1 && prevBodyX === 100,
      uninterpShared: out.sc === currRef.sc && out.xp === currRef.xp && out.p[0].eq === currRef.p[0].eq,
      emptyShared: emptyOut.ar === currSnap.ar && emptyOut.sa === currSnap.sa && emptyOut.hl === currSnap.hl && emptyOut.bl === currSnap.bl && emptyOut.ap === currSnap.ap,
      noMutatePrevCurr: prevRef.p[0].b[0][0] === prevBodyX && currRef.p[0].b[0][0] === currBodyX && currRef.ar[0][1] === 140,
      p0Body: out.p[0].b[0],
      p0Ag: out.p[0].ag,
      p0Pw: out.p[0].pw,
      ar0: out.ar[0],
      sa0: out.sa[0],
      hl0: out.hl[0],
      bl0: out.bl[0],
      ap0: out.ap[0],
    });
  `);

  assert.equal(res.parseCalls, 0);
  assert.equal(res.stringifyCalls, 0);
  assert.equal(res.isolatedAtIngest, true);
  assert.equal(res.uninterpShared, true);
  assert.equal(res.emptyShared, true);
  assert.equal(res.noMutatePrevCurr, true);

  // Body part interpolated + extra field preserved
  assert.equal(res.p0Body[0], 110);
  assert.equal(res.p0Body[1], 210);
  assert.ok(Math.abs(Math.sin(res.p0Body[2])) < 1e-8 && Math.cos(res.p0Body[2]) < 0);
  assert.equal(res.p0Body[3], 'extra-a2');
  assert.ok(Math.abs(Math.sin(res.p0Ag)) < 1e-8 && Math.cos(res.p0Ag) < 0);
  assert.ok(Math.abs(res.p0Pw - 0.4) < 1e-8);

  // Flying arrow pos, angle wraparound, spin wraparound
  assert.equal(res.ar0[1], 120);
  assert.equal(res.ar0[2], 60);
  assert.ok(Math.abs(Math.sin(res.ar0[3])) < 1e-8 && Math.cos(res.ar0[3]) < 0);
  assert.ok(Math.abs(Math.sin(res.ar0[6])) < 1e-8 && Math.cos(res.ar0[6]) < 0);

  // Stuck arrow, helmet, balloon, apple
  assert.equal(res.sa0[1], 220);
  assert.equal(res.sa0[2], 70);
  assert.ok(Math.abs(Math.sin(res.sa0[3])) < 1e-8 && Math.cos(res.sa0[3]) < 0);
  assert.equal(res.hl0[1], 320);
  assert.equal(res.hl0[2], 80);
  assert.ok(Math.abs(Math.sin(res.hl0[3])) < 1e-8 && Math.cos(res.hl0[3]) < 0);
  assert.deepEqual([...res.bl0.slice(1, 5)], [420, 90, 420, 130]);
  assert.deepEqual([...res.ap0.slice(1, 3)], [520, 100]);
});

test('HUD skips unchanged dots/status/text DOM rewrites, handles rapid stacks, and clears cleanly across mode changes', async () => {
  const watchProp = (el, prop, initial = '') => {
    let val = el[prop] ?? initial;
    let writes = 0;
    Object.defineProperty(el, prop, {
      configurable: true,
      get() { return val; },
      set(next) { val = next; writes += 1; },
    });
    return { get writes() { return writes; }, get value() { return val; } };
  };

  const game = await loadGame();
  const w = {
    p1Dots: watchProp(game.element('p1Dots'), 'innerHTML'),
    p2Dots: watchProp(game.element('p2Dots'), 'innerHTML'),
    p1Status: watchProp(game.element('p1Status'), 'innerHTML'),
    p2Status: watchProp(game.element('p2Status'), 'innerHTML'),
    p1HpText: watchProp(game.element('p1HpText'), 'textContent'),
    p2HpText: watchProp(game.element('p2HpText'), 'textContent'),
    p1StText: watchProp(game.element('p1StText'), 'textContent'),
    p2StText: watchProp(game.element('p2StText'), 'textContent'),
    p1GoldText: watchProp(game.element('p1GoldText'), 'textContent'),
    p2GoldText: watchProp(game.element('p2GoldText'), 'textContent'),
  };

  const makeSnap = (overrides = {}) => ({
    t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1,
    sc: [1, 2], w: -1, mw: -1,
    p: [
      { hp: 80.2, mh: 100, st: 55.9, ms: 100, al: 1, gd: 45, eq: [], ps: 0, el: 0, bn: 0, bc: 0, rs: 0, ex: 0 },
      { hp: 90.0, mh: 100, st: 60.1, ms: 100, al: 1, gd: 30, eq: [], ps: 1, el: 0, bn: 0, bc: 0, rs: 0, ex: 0 },
    ],
    ...overrides,
  });
  game.run('globalThis.__makeSnap = ' + makeSnap.toString());

  // First PvP frame writes once
  game.run("mode = 'host'; updateHud(globalThis.__makeSnap())");
  assert.equal(w.p1Dots.writes, 1);
  assert.equal(w.p2Dots.writes, 1);
  assert.equal(w.p1Status.writes, 1);
  assert.equal(w.p1Status.value, '');
  assert.ok(w.p2Status.value.includes('中毒'));
  assert.equal(w.p1HpText.value, '81');
  assert.equal(w.p1StText.value, '55');
  assert.equal(w.p1GoldText.value, '45G');
  assert.equal(w.p2GoldText.value, '30G');

  const snapCounts = () => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v.writes]));
  const c1 = snapCounts();

  // Repeated unchanged frame + fractional HP/stamina rounding to same integer -> 0 writes
  game.run(`
    const s = globalThis.__makeSnap();
    updateHud(s);
    s.p[0].hp = 80.8; // ceil still 81
    s.p[0].st = 55.1; // floor still 55
    s.p[0].rs = 1;    // rapid < 2 does not render pill
    updateHud(s);
  `);
  assert.deepEqual(snapCounts(), c1);

  // Rapid stack transitions: 1 -> 2 writes, repeated 2 skips, 2 -> 3 writes, 3 -> 0 clears
  game.run('const s2 = globalThis.__makeSnap(); s2.p[0].rs = 2; updateHud(s2);');
  assert.equal(w.p1Status.writes, c1.p1Status + 1);
  assert.ok(w.p1Status.value.includes('连射×2'));
  game.run('const s2b = globalThis.__makeSnap(); s2b.p[0].rs = 2; updateHud(s2b);');
  assert.equal(w.p1Status.writes, c1.p1Status + 1);
  game.run('const s3 = globalThis.__makeSnap(); s3.p[0].rs = 3; updateHud(s3);');
  assert.equal(w.p1Status.writes, c1.p1Status + 2);
  assert.ok(w.p1Status.value.includes('连射×3'));
  game.run('const s0 = globalThis.__makeSnap(); s0.p[0].rs = 0; updateHud(s0);');
  assert.equal(w.p1Status.writes, c1.p1Status + 3);
  assert.equal(w.p1Status.value, '');

  // Score change updates only the changed player's BO5 dots
  game.run('const sc = globalThis.__makeSnap(); sc.sc = [2, 2]; updateHud(sc);');
  assert.equal(w.p1Dots.writes, c1.p1Dots + 1);
  assert.equal(w.p2Dots.writes, c1.p2Dots);

  // HP/stamina/gold change updates only the changed text node
  game.run('const g = globalThis.__makeSnap(); g.sc = [2, 2]; g.p[0].hp = 79.9; g.p[0].gd = 60; updateHud(g);');
  assert.equal(w.p1HpText.writes, c1.p1HpText + 1);
  assert.equal(w.p1HpText.value, '80');
  assert.equal(w.p1GoldText.writes, c1.p1GoldText + 1);
  assert.equal(w.p1GoldText.value, '60G');
  assert.equal(w.p2HpText.writes, c1.p2HpText);
  assert.equal(w.p2GoldText.writes, c1.p2GoldText);

  // PvP -> Solo clears BO5 dots and skips rewrites on subsequent Solo frames
  game.run("mode = 'solo'; const so = globalThis.__makeSnap({ md: 'solo' }); updateHud(so);");
  assert.equal(w.p1Dots.value, '');
  assert.equal(w.p2Dots.value, '');
  const cSolo = snapCounts();
  game.run("updateHud(globalThis.__makeSnap({ md: 'solo' }));");
  assert.equal(w.p1Dots.writes, cSolo.p1Dots);
  assert.equal(w.p2Dots.writes, cSolo.p2Dots);

  // Solo -> PvP re-renders 3 BO5 dots cleanly
  game.run("mode = 'host'; const pv = globalThis.__makeSnap({ sc: [1, 0] }); updateHud(pv);");
  assert.equal((w.p1Dots.value.match(/bo5-dot/g) || []).length, 3);
  assert.equal((w.p1Dots.value.match(/won/g) || []).length, 1);
  assert.equal((w.p2Dots.value.match(/bo5-dot/g) || []).length, 3);
  assert.equal((w.p2Dots.value.match(/won/g) || []).length, 0);

  // returnToLobby clears dots and status pills cleanly
  game.run('const ps = globalThis.__makeSnap({ sc: [1, 0] }); ps.p[0].ps = 1; ps.p[1].el = 1; updateHud(ps); returnToLobby();');
  assert.equal(w.p1Dots.value, '');
  assert.equal(w.p2Dots.value, '');
  assert.equal(w.p1Status.value, '');
  assert.equal(w.p2Status.value, '');
});

test('handleEventsForAudioAndVFX plays vampire SFX only for positive 0.1-precision heal', async () => {
  const game = await loadGame();
  const calls = game.run(`
    let n = 0;
    sfx.playVampire = () => { n += 1; };
    handleEventsForAudioAndVFX([
      { e: 'vampire_drain', p: 0, amt: 0, sx: 100, sy: 100, tx: 200, ty: 200 },
      { e: 'vampire_drain', p: 0, amt: 0.04, sx: 100, sy: 100, tx: 200, ty: 200 },
    ]);
    const zeroCalls = n;
    handleEventsForAudioAndVFX([
      { e: 'vampire_drain', p: 0, amt: 0.4, sx: 100, sy: 100, tx: 200, ty: 200 },
    ]);
    ({ zeroCalls, totalCalls: n });
  `);
  assert.equal(calls.zeroCalls, 0);
  assert.equal(calls.totalCalls, 1);
});

test('PvP rematch resets activeSlot, crouch, and client input diff baseline (#2)', async () => {
  // Host resetMatchHost clears activeSlot and crouch unconditionally
  const host = await loadGame();
  const hostRes = host.run(`
    startHostMatch();
    closeShopAndStartRoundHost();
    activeSlot = 4;
    world.selectArrowSlot(0, 4);
    keyCrouchHeld = true;
    touchCrouchPointers.add(7);
    syncCrouch();
    world.scores[0] = 2;
    world._finishRound(0, 'win');
    resetMatchHost();
    ({
      activeSlot,
      selectedSlot0: world.selectedSlots[0],
      crouch: keys.crouch,
      keyCrouchHeld,
      touchPtrs: touchCrouchPointers.size,
    });
  `);
  assert.deepEqual({ ...hostRes }, {
    activeSlot: 0,
    selectedSlot0: 0,
    crouch: false,
    keyCrouchHeld: false,
    touchPtrs: 0,
  });

  // Client reset clears activeSlot, crouch, lastSent* before any post-reset sendClientInput
  const client = await loadGame();
  const clientRes = client.run(`
    const sentInputs = [];
    net.sendInput = (msg) => sentInputs.push(msg);
    const snap = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [], at: 'default' }, { hp: 100, st: 100, al: 1, gd: 45, eq: [], at: 'default' }],
    };
    net.onMessage({ t: 'init', snap });
    activeSlot = 3;
    lastSentAim = true;
    lastSentCrouch = true;
    lastSentSlot = 3;
    keyCrouchHeld = true;
    touchCrouchPointers.add(9);
    syncCrouch();
    sentInputs.length = 0;
    net.onMessage({ t: 'reset', snap });
    const afterReset = {
      activeSlot,
      crouch: keys.crouch,
      keyCrouchHeld,
      touchPtrs: touchCrouchPointers.size,
      lastSentAim,
      lastSentCrouch,
      lastSentSlot,
      sentDuringReset: [...sentInputs],
    };
    sendClientInput(true);
    ({ afterReset, firstInput: sentInputs.at(-1) });
  `);
  assert.deepEqual(JSON.parse(JSON.stringify(clientRes.afterReset)), {
    activeSlot: 0,
    crouch: false,
    keyCrouchHeld: false,
    touchPtrs: 0,
    lastSentAim: false,
    lastSentCrouch: false,
    lastSentSlot: 0,
    sentDuringReset: [{ crouch: false, aim: false, ang: 0, pwr: 0, slot: 0 }],
  });
  assert.equal(clientRes.firstInput.crouch, false);
  assert.equal(clientRes.firstInput.aim, false);
  assert.equal(clientRes.firstInput.slot, 0);
});

test('client PvP countdown freeze deducts elapsed time without jumping back or double-deducting (#5)', async () => {
  const client = await loadGame();
  const res = client.run(`
    let fakeNow = 1000;
    performance.now = () => fakeNow;
    const snap = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }],
    };
    net.rttMs = 0;
    net.onMessage({ t: 'init', snap });
    net.onMessage({ t: 'round_countdown', remMs: 2600, paused: false, snap });
    const afterInitMs = clientCountdownRemMs;
    const afterInitNum = ui.pvpCountdownNumber.textContent;

    // 900ms elapse -> client freezes on link stall (1700ms left -> shows "2")
    fakeNow = 1900;
    net.linkState = 'stalled';
    net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });
    const frozenMs = clientCountdownRemMs;
    const frozenNum = ui.pvpCountdownNumber.textContent;

    // 5000ms pass while frozen -> remaining stays clamped at 1700ms ("2")
    fakeNow = 6900;
    const stillFrozenNum = (() => { frame(fakeNow); return ui.pvpCountdownNumber.textContent; })();
    const stillFrozenMs = clientCountdownRemMs;

    // Recover -> stays "2", syncedAt resets to 6900
    net.linkState = 'healthy';
    net.onLinkStatus({ state: 'healthy', rttMs: 0, connected: true });
    const resumeNum = ui.pvpCountdownNumber.textContent;
    const resumeMs = clientCountdownRemMs;

    // 800ms after resume -> est ~900ms -> shows "1"
    fakeNow = 7700;
    frame(fakeNow);
    const afterResumeTickNum = ui.pvpCountdownNumber.textContent;

    // Already host-paused countdown must NOT double-deduct on local stall
    net.onMessage({ t: 'round_countdown', remMs: 2400, paused: true, snap });
    fakeNow = 9000;
    net.linkState = 'stalled';
    net.onLinkStatus({ state: 'stalled', rttMs: null, connected: true });
    const pausedNoDoubleDeductMs = clientCountdownRemMs;

    ({
      afterInitMs, afterInitNum,
      frozenMs, frozenNum,
      stillFrozenNum, stillFrozenMs,
      resumeNum, resumeMs,
      afterResumeTickNum,
      pausedNoDoubleDeductMs,
    });
  `);

  assert.equal(res.afterInitMs, 2600);
  assert.equal(res.afterInitNum, '3');
  assert.equal(res.frozenMs, 1700);
  assert.equal(res.frozenNum, '2');
  assert.equal(res.stillFrozenMs, 1700);
  assert.equal(res.stillFrozenNum, '2');
  assert.equal(res.resumeMs, 1700);
  assert.equal(res.resumeNum, '2');
  assert.equal(res.afterResumeTickNum, '1');
  assert.equal(res.pausedNoDoubleDeductMs, 2400);
});

test('client sends hello once and host enforces hello idempotency across match and reconnect (#7)', async () => {
  // Client sends exactly one hello across onConnected + init
  const client = await loadGame();
  const sentHellos = client.run(`
    const hellos = [];
    net.isHost = false;
    net.send = (msg) => { if (msg?.t === 'hello') hellos.push(msg); };
    net.onConnected();
    const snap = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }],
    };
    net.onMessage({ t: 'init', snap });
    hellos.length;
  `);
  assert.equal(sentHellos, 1);

  // Host applies first hello after startHostMatch and ignores duplicate hello (no setLoadout re-roll)
  const host1 = await loadGame();
  const res1 = host1.run(`
    net.isHost = true;
    startHostMatch();
    let setCalls = 0;
    const orig = world.setLoadout.bind(world);
    world.setLoadout = (...args) => { setCalls += 1; return orig(...args); };
    net.onMessage({ t: 'hello', randomMode: true, loadout: ['axe', 'axe', 'axe', 'axe', 'axe', 'axe'] });
    const firstArrow = world.archers[1].arrowType;
    const firstRandom = world.randomModes[1];
    net.onMessage({ t: 'hello', randomMode: false, loadout: ['mace', 'mace', 'mace', 'mace', 'mace', 'mace'] });
    const afterDupArrow = world.archers[1].arrowType;
    const afterDupRandom = world.randomModes[1];
    const afterDupLoadout0 = world.loadouts[1][0];
    // returnToLobby resets idempotency so a new room accepts the next client's hello
    returnToLobby();
    net.isHost = true;
    startHostMatch();
    net.onMessage({ t: 'hello', randomMode: false, loadout: ['mace', 'mace', 'mace', 'mace', 'mace', 'mace'] });
    ({
      setCalls,
      firstArrow,
      firstRandom,
      afterDupArrow,
      afterDupRandom,
      afterDupLoadout0,
      newRoomLoadout0: world.loadouts[1][0],
      newRoomRandom: world.randomModes[1],
    });
  `);
  assert.equal(res1.setCalls, 1);
  assert.equal(res1.firstRandom, true);
  assert.equal(res1.afterDupRandom, true);
  assert.equal(res1.afterDupArrow, res1.firstArrow);
  assert.equal(res1.afterDupLoadout0, 'axe');
  assert.equal(res1.newRoomLoadout0, 'mace');
  assert.equal(res1.newRoomRandom, false);

  // Host receiving hello BEFORE startHostMatch ignores late duplicate hello after startHostMatch
  const host2 = await loadGame();
  const res2 = host2.run(`
    net.isHost = true;
    net.onMessage({ t: 'hello', randomMode: true, loadout: ['axe', 'axe', 'axe', 'axe', 'axe', 'axe'] });
    net.onMessage({ t: 'hello', randomMode: false, loadout: ['mace', 'mace', 'mace', 'mace', 'mace', 'mace'] });
    startHostMatch();
    let lateSetCalls = 0;
    const orig = world.setLoadout.bind(world);
    world.setLoadout = (...args) => { lateSetCalls += 1; return orig(...args); };
    net.onMessage({ t: 'hello', randomMode: false, loadout: ['mace', 'mace', 'mace', 'mace', 'mace', 'mace'] });
    ({
      lateSetCalls,
      loadout0: world.loadouts[1][0],
      random1: world.randomModes[1],
    });
  `);
  assert.equal(res2.lateSetCalls, 0);
  assert.equal(res2.loadout0, 'axe');
  assert.equal(res2.random1, true);
});

test('applyClientSnapshot clones first snapshot once and strips ev without mutating caller input (#10 lightweight)', async () => {
  const game = await loadGame();
  const res = game.run(`
    const handled = [];
    handleEventsForAudioAndVFX = (ev) => handled.push(ev);
    let parseCalls = 0;
    const origParse = JSON.parse;
    JSON.parse = (...args) => { parseCalls += 1; return origParse(...args); };
    const snap1 = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }],
      ev: [{ e: 'hit', p: 1, dmg: 12, x: 500, y: 300 }],
    };
    const snap2 = {
      ...snap1,
      ev: [{ e: 'hit', p: 0, dmg: 8, x: 200, y: 300 }],
    };
    let firstParseCalls = 0;
    try {
      applyClientSnapshot(snap1);
      firstParseCalls = parseCalls;
      applyClientSnapshot(snap2);
    } finally {
      JSON.parse = origParse;
    }
    ({
      firstParseCalls,
      totalParseCalls: parseCalls,
      prevHasEv: 'ev' in prevSnap,
      currHasEv: 'ev' in currSnap,
      callerStillHasEv: Array.isArray(snap1.ev) && snap1.ev.length === 1 && Array.isArray(snap2.ev) && snap2.ev.length === 1,
      handledCount: handled.length,
      handledFirstEvent: handled[0]?.[0]?.dmg,
      handledSecondEvent: handled[1]?.[0]?.dmg,
    });
  `);
  assert.equal(res.firstParseCalls, 1);
  assert.equal(res.totalParseCalls, 2);
  assert.equal(res.prevHasEv, false);
  assert.equal(res.currHasEv, false);
  assert.equal(res.callerStillHasEv, true);
  assert.equal(res.handledCount, 2);
  assert.equal(res.handledFirstEvent, 12);
  assert.equal(res.handledSecondEvent, 8);
});

test('symmetric PvP background pause handles client hide, dual hide, countdown freeze, and resets (#1)', async () => {
  // 1) Client reports visibility changes, clears drag/crouch, and preserves #5 countdown freeze deduction
  const client = await loadGame();
  const cRes = client.run(`
    let fakeNow = 1000;
    performance.now = () => fakeNow;
    const sent = [];
    net.connected = true;
    net.conn = { open: true };
    net.send = (msg) => sent.push(msg);
    const snap = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }],
    };
    net.onMessage({ t: 'init', snap });
    net.rttMs = 0;
    net.onMessage({ t: 'round_countdown', remMs: 2600, paused: false, snap });
    fakeNow = 1900;
    drag.active = true; drag.pointerId = 1; drag.power = 0.7;
    keyCrouchHeld = true; syncCrouch();
    document.hidden = true;
    document.visibilityState = 'hidden';
    document.dispatch('visibilitychange');
    const hiddenVis = sent.find((m) => m.t === 'client_vis' && m.hidden === true);
    const frozenOnHide = isPvpClientFrozen();
    const dragAfterHide = drag.active;
    const crouchAfterHide = keys.crouch;
    const remAfterHide = clientCountdownRemMs;
    const numAfterHide = ui.pvpCountdownNumber.textContent;
    const waitTitleHidden = ui.pvpWaitTitle.textContent;

    // Return to foreground after 13s while countdown stays deducted
    fakeNow = 14900;
    sent.length = 0;
    document.hidden = false;
    document.visibilityState = 'visible';
    document.dispatch('visibilitychange');
    const visibleVis = sent.find((m) => m.t === 'client_vis' && m.hidden === false);
    const frozenAfterReturn = isPvpClientFrozen();
    const remAfterReturn = clientCountdownRemMs;
    const numAfterReturn = ui.pvpCountdownNumber.textContent;

    // Remote client_hidden echo clears on reset
    net.onMessage({ t: 'link_pause', paused: true, reason: 'client_hidden' });
    const waitTitleRemoteEcho = ui.pvpWaitTitle.textContent;
    net.onMessage({ t: 'reset', snap });
    ({
      hasHiddenVis: Boolean(hiddenVis),
      frozenOnHide,
      dragAfterHide,
      crouchAfterHide,
      remAfterHide,
      numAfterHide,
      waitTitleHidden,
      hasVisibleVis: Boolean(visibleVis),
      frozenAfterReturn,
      remAfterReturn,
      numAfterReturn,
      waitTitleRemoteEcho,
      remotePausedAfterReset: pvpRemotePaused,
      remoteReasonAfterReset: pvpRemotePauseReason,
      overlayHiddenAfterReset: ui.pvpWaitOverlay.classList.contains('hidden'),
    });
  `);
  assert.deepEqual(JSON.parse(JSON.stringify(cRes)), {
    hasHiddenVis: true,
    frozenOnHide: true,
    dragAfterHide: false,
    crouchAfterHide: false,
    remAfterHide: 1700,
    numAfterHide: '2',
    waitTitleHidden: '你已切出，对局已暂停',
    hasVisibleVis: true,
    frozenAfterReturn: false,
    remAfterReturn: 1700,
    numAfterReturn: '2',
    waitTitleRemoteEcho: '你已切出，对局已暂停',
    remotePausedAfterReset: false,
    remoteReasonAfterReset: '',
    overlayHiddenAfterReset: true,
  });

  // 2) Host freezes on client_vis, merges dual-hide symmetrically, and clears on reset/disconnect/lobby
  const host = await loadGame();
  const hRes = host.run(`
    const sent = [];
    net.connected = true;
    net.conn = { open: true };
    net.send = (msg) => sent.push(msg);
    startHostMatch();
    closeShopAndStartRoundHost();
    const tickStart = world.tick;

    // Client hides -> host freezes and broadcasts link_pause(client_hidden)
    net.onMessage({ t: 'client_vis', hidden: true });
    const frozenOnClientHide = isPvpHostFrozen();
    const pauseMsg1 = sent.filter((m) => m.t === 'link_pause').at(-1);
    const waitTitleClientHide = ui.pvpWaitTitle.textContent;
    frame(lastFrameMs + 50);
    const tickWhileClientHidden = world.tick;

    // Host also hides -> reason becomes host_hidden, stays frozen
    document.hidden = true;
    document.visibilityState = 'hidden';
    document.dispatch('visibilitychange');
    const frozenBothHidden = isPvpHostFrozen();
    const pauseMsgBoth = sent.filter((m) => m.t === 'link_pause').at(-1);

    // Only host returns -> MUST stay frozen with reason updated back to client_hidden
    document.hidden = false;
    document.visibilityState = 'visible';
    document.dispatch('visibilitychange');
    const frozenOnlyHostBack = isPvpHostFrozen();
    const pauseMsgOnlyHostBack = sent.filter((m) => m.t === 'link_pause').at(-1);

    // Client returns -> unfreezes and broadcasts paused: false
    net.onMessage({ t: 'client_vis', hidden: false });
    const frozenBothBack = isPvpHostFrozen();
    const pauseMsgResume = sent.filter((m) => m.t === 'link_pause').at(-1);

    // Reverse order: both hide, only client returns -> stays frozen as host_hidden
    document.hidden = true;
    document.visibilityState = 'hidden';
    document.dispatch('visibilitychange');
    net.onMessage({ t: 'client_vis', hidden: true });
    net.onMessage({ t: 'client_vis', hidden: false });
    const frozenOnlyClientBack = isPvpHostFrozen();
    const pauseReasonOnlyClientBack = lastHostPauseReason;
    document.hidden = false;
    document.visibilityState = 'visible';
    document.dispatch('visibilitychange');

    // Reset clears pvpClientHidden
    net.onMessage({ t: 'client_vis', hidden: true });
    const beforeResetHidden = pvpClientHidden;
    resetMatchHost();
    const afterResetHidden = pvpClientHidden;

    // Disconnect clears pvpClientHidden
    net.onMessage({ t: 'client_vis', hidden: true });
    net.onDisconnect({ reason: 'close' });
    const afterDisconnectHidden = pvpClientHidden;

    // returnToLobby clears pvpClientHidden
    startHostMatch();
    net.onMessage({ t: 'client_vis', hidden: true });
    returnToLobby();
    const afterLobbyHidden = pvpClientHidden;

    ({
      frozenOnClientHide,
      pauseMsg1,
      waitTitleClientHide,
      tickFrozen: tickWhileClientHidden === tickStart,
      frozenBothHidden,
      pauseMsgBoth,
      frozenOnlyHostBack,
      pauseMsgOnlyHostBack,
      frozenBothBack,
      pauseMsgResume,
      frozenOnlyClientBack,
      pauseReasonOnlyClientBack,
      beforeResetHidden,
      afterResetHidden,
      afterDisconnectHidden,
      afterLobbyHidden,
    });
  `);
  assert.deepEqual(JSON.parse(JSON.stringify(hRes)), {
    frozenOnClientHide: true,
    pauseMsg1: { t: 'link_pause', paused: true, reason: 'client_hidden' },
    waitTitleClientHide: '对手切到后台，对局已暂停',
    tickFrozen: true,
    frozenBothHidden: true,
    pauseMsgBoth: { t: 'link_pause', paused: true, reason: 'host_hidden' },
    frozenOnlyHostBack: true,
    pauseMsgOnlyHostBack: { t: 'link_pause', paused: true, reason: 'client_hidden' },
    frozenBothBack: false,
    pauseMsgResume: { t: 'link_pause', paused: false },
    frozenOnlyClientBack: true,
    pauseReasonOnlyClientBack: 'host_hidden',
    beforeResetHidden: true,
    afterResetHidden: false,
    afterDisconnectHidden: false,
    afterLobbyHidden: false,
  });
});

test('symmetric PvP background pause syncs immediately when a peer is already hidden on match start or rematch', async () => {
  // 1) Host already hidden during startHostMatch() and resetMatchHost() without calling frame()
  const host = await loadGame();
  const hRes = host.run(`
    const sent = [];
    net.isHost = true;
    net.connected = true;
    net.conn = { open: true };
    net.send = (msg) => { sent.push(msg); return true; };
    document.hidden = true;
    document.visibilityState = 'hidden';

    startHostMatch();
    const startTypes = sent.map((m) => m.t);
    const startPause = sent[1];
    const startFrozen = isPvpHostFrozen();
    const startWasFrozen = wasPvpFrozen;
    const startOverlayVisible = !ui.pvpWaitOverlay.classList.contains('hidden');

    showPvpMatchResult({ winnerSide: 'p1', p1Score: 3, p2Score: 1 });
    sent.length = 0;
    rematchVotes[0] = true;
    net.onMessage({ t: 'rematch' });
    const rematchTypes = sent.map((m) => m.t);
    const rematchPause = sent[1];
    const rematchFrozen = isPvpHostFrozen();
    const rematchWasFrozen = wasPvpFrozen;
    const rematchOverlayVisible = !ui.pvpWaitOverlay.classList.contains('hidden');

    ({
      startTypes,
      startPause,
      startFrozen,
      startWasFrozen,
      startOverlayVisible,
      rematchTypes,
      rematchPause,
      rematchFrozen,
      rematchWasFrozen,
      rematchOverlayVisible,
    });
  `);
  assert.deepEqual(JSON.parse(JSON.stringify(hRes)), {
    startTypes: ['init', 'link_pause'],
    startPause: { t: 'link_pause', paused: true, reason: 'host_hidden' },
    startFrozen: true,
    startWasFrozen: true,
    startOverlayVisible: true,
    rematchTypes: ['reset', 'link_pause'],
    rematchPause: { t: 'link_pause', paused: true, reason: 'host_hidden' },
    rematchFrozen: true,
    rematchWasFrozen: true,
    rematchOverlayVisible: true,
  });

  // 2) Client already hidden when receiving init and reset
  const client = await loadGame();
  const cRes = client.run(`
    const sent = [];
    net.isHost = false;
    net.connected = true;
    net.conn = { open: true };
    net.send = (msg) => { sent.push(msg); return true; };
    const snap = {
      t: 'st', md: 'pvp', ai: 0, m: 'twin_pillars', rd: 1, sc: [0, 0], w: -1, mw: -1,
      p: [{ hp: 100, st: 100, al: 1, gd: 45, eq: [] }, { hp: 100, st: 100, al: 1, gd: 45, eq: [] }],
    };
    const shop = { mode: 'pvp', gold: [45, 45], equip: [{}, {}], ready: [false, false], timer: 25 };
    document.hidden = true;
    document.visibilityState = 'hidden';

    net.onMessage({ t: 'init', snap, shop });
    const initSent = sent.slice();
    const initFrozen = isPvpClientFrozen();
    const initWasFrozen = wasPvpFrozen;
    const initOverlayVisible = !ui.pvpWaitOverlay.classList.contains('hidden');
    const initWaitTitle = ui.pvpWaitTitle.textContent;

    showPvpMatchResult({ winnerSide: 'p1', p1Score: 3, p2Score: 1 });
    sent.length = 0;
    net.onMessage({ t: 'reset', snap, shop });
    const resetSent = sent.slice();
    const resetFrozen = isPvpClientFrozen();
    const resetWasFrozen = wasPvpFrozen;
    const resetOverlayVisible = !ui.pvpWaitOverlay.classList.contains('hidden');

    ({
      initSent,
      initFrozen,
      initWasFrozen,
      initOverlayVisible,
      initWaitTitle,
      resetSent,
      resetFrozen,
      resetWasFrozen,
      resetOverlayVisible,
    });
  `);
  assert.deepEqual(JSON.parse(JSON.stringify(cRes)), {
    initSent: [{ t: 'client_vis', hidden: true }],
    initFrozen: true,
    initWasFrozen: true,
    initOverlayVisible: true,
    initWaitTitle: '你已切出，对局已暂停',
    resetSent: [{ t: 'client_vis', hidden: true }],
    resetFrozen: true,
    resetWasFrozen: true,
    resetOverlayVisible: true,
  });
});
