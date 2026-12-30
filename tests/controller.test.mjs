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
