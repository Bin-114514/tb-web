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
