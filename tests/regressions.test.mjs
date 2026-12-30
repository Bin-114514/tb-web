import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { NetworkManager } from '../games/ragdoll-archers/network.js';
import { PhysicsWorld } from '../games/ragdoll-archers/physics.js';
import { ARENAS, WORLD_W } from '../games/ragdoll-archers/arrows.js';

const require = createRequire(import.meta.url);
globalThis.Matter = require('../games/ragdoll-archers/vendor/matter.min.js');
const main = readFileSync(new URL('../games/ragdoll-archers/main.js', import.meta.url), 'utf8');
class Connection extends EventEmitter {
  open = false;
  close() { this.closed = true; this.open = false; this.emit('close'); }
  send() {}
}
class Peer extends EventEmitter {
  destroy() { this.destroyed = true; }
  connect() { return this.connection = new Connection(); }
}
globalThis.window = { Peer };

for (const method of ['hostRoom', 'joinRoom']) {
  test(`${method}: cancel settles promise and permits retry`, async () => {
    const net = new NetworkManager();
    const pending = net[method]('1234');
    let settled = false;
    const rejection = pending.catch(() => { settled = true; });
    net.destroy();
    await Promise.resolve();
    assert.equal(settled, true);
    await rejection;
    const ready = net.hostRoom();
    net.peer.emit('open');
    assert.match(await ready, /^\d{4}$/);
    net.destroy();
  });
}

test('obsolete connection cannot deliver data or disconnect the active peer', () => {
  const net = new NetworkManager();
  const a = new Connection(), b = new Connection();
  const messages = [];
  let disconnects = 0;
  net.onMessage = data => messages.push(data);
  net.onDisconnect = () => disconnects++;
  net._bindConn(a, net._sessionId);
  net._bindConn(b, net._sessionId);
  b.open = true; b.emit('open');
  a.emit('data', 'obsolete'); a.emit('close');
  assert.equal(net.connected, true);
  assert.deepEqual(messages, []);
  assert.equal(disconnects, 0);
  b.emit('data', 'active'); b.close();
  assert.deepEqual(messages, ['active']);
  assert.equal(disconnects, 1);
  net.destroy();
});

test('huge finite aim angles do not stall physics', () => {
  for (const ang of [Math.PI, 1e20, -1e20, Number.MAX_VALUE]) {
    const w = new PhysicsWorld({ mode: 'pvp' });
    w.setInput(1, { aim: true, ang, pwr: 1 });
    vm.runInNewContext('w.step(false)', { w }, { timeout: 500 });
    assert.ok(Number.isFinite(w.archers[1].parts.torso.position.x));
  }
});

test('network shoot preserves zero angle', () => {
  const world = new PhysicsWorld({ mode: 'pvp' });
  world.archers[1].draw = 1;
  const context = { net: {}, mode: 'host', phase: 'combat', world };
  vm.runInNewContext(main.slice(main.indexOf('net.onMessage ='), main.indexOf('// --- Pointer Controls')), context);
  context.net.onMessage({ t: 'act', kind: 'shoot', ang: 0 });
  assert.equal(world.archers[1].aimAngle, 0);
  assert.ok(world.flyingArrows[0].body.velocity.x > 0);
});

test('PvP rotates only through mirror-symmetric 3-platform arenas while Solo keeps all 5', () => {
  const assertMirror3 = (world, snap) => {
    const arena = ARENAS[snap.ai];
    assert.ok(arena);
    assert.equal(snap.m, arena.id);
    assert.equal(arena.platforms.length, 3);
    assert.deepEqual(world.wavePlatforms, arena.platforms);
    assert.equal(arena.spawns.length, 2);
    assert.equal(arena.spawns[0].x + arena.spawns[1].x, WORLD_W);
    assert.equal(arena.spawns[0].y, arena.spawns[1].y);

    const sorted = [...arena.platforms].sort((a, b) => a.x - b.x);
    assert.equal(sorted[0].x + sorted[2].x, WORLD_W);
    assert.equal(sorted[0].y, sorted[2].y);
    assert.equal(sorted[0].w, sorted[2].w);
    assert.equal(sorted[0].h, sorted[2].h);
    assert.equal(sorted[1].x, WORLD_W / 2);
  };

  const pvp = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
  const visited = new Set();
  for (let i = 0; i < 6; i++) {
    const snap = pvp.getSnapshot([]);
    assertMirror3(pvp, snap);
    visited.add(snap.ai);
    pvp.nextRound();
  }
  assert.deepEqual([...visited].sort((a, b) => a - b), [0, 4]);

  const normalized = new PhysicsWorld({ mode: 'pvp', arenaIndex: 1 });
  assertMirror3(normalized, normalized.getSnapshot([]));
  const narrow = new PhysicsWorld({ mode: 'pvp', arenaIndex: 4 });
  assert.equal(narrow.getSnapshot([]).m, 'narrow_peaks');
  assertMirror3(narrow, narrow.getSnapshot([]));

  const solo = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
  const soloVisited = new Set();
  for (let i = 0; i < 5; i++) {
    soloVisited.add(solo.getSnapshot([]).ai);
    solo.nextRound();
  }
  assert.deepEqual([...soloVisited].sort((a, b) => a - b), [0, 1, 2, 3, 4]);
});

test('PvP resolves all same-step lethal damage uniformly while preserving out-of-step calls', () => {
  // Poison kills P0 and chainsaw kills P1 in the same fixed step -> draw, no score
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0, p1] = w.archers;
    p0.hp = 1;
    p0.poisonTimer = 1;
    p0.poisonTick = 0.49;
    p1.hp = 1;
    w.stuckArrows.push({
      id: 99,
      type: 'chainsaw',
      ownerId: 0,
      targetBody: p1.parts.torso,
      targetArcherId: 1,
      targetPart: 'torso',
      localX: 0,
      localY: 0,
      localAngle: 0,
      visualScale: 1,
      fuseElapsed: 0,
      fuseRatio: 0,
      tntTickAcc: 0,
      activeTimer: 0.5,
      grindAcc: 0.199,
    });
    w.step(false);
    assert.equal(w.winner, 2);
    assert.equal(w.winnerSide, 'draw');
    assert.equal(w.winReason, '同归于尽');
    assert.deepEqual(w.scores, [0, 0]);
  }

  // TNT explosion kills P0 and cliff fall kills P1 in the same fixed step -> draw, no score
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0, p1] = w.archers;
    p0.hp = 1;
    w.stuckArrows.push({
      id: 100,
      type: 'tnt',
      ownerId: 1,
      targetBody: p0.parts.torso,
      targetArcherId: 0,
      targetPart: 'torso',
      localX: 0,
      localY: 0,
      localAngle: 0,
      visualScale: 1,
      fuseElapsed: 1.599,
      fuseRatio: 0.99,
      tntTickAcc: 0,
      activeTimer: 0,
      grindAcc: 0,
    });
    const dy = 860 - p1.parts.torso.position.y;
    for (const b of p1.bodyList) {
      globalThis.Matter.Body.setPosition(b, { x: b.position.x, y: b.position.y + dy });
    }
    w.step(false);
    assert.equal(w.winner, 2);
    assert.equal(w.winnerSide, 'draw');
    assert.equal(w.winReason, '同归于尽');
    assert.deepEqual(w.scores, [0, 0]);
  }

  // Simultaneous cliff fall keeps the cliff draw reason
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    for (const a of w.archers) {
      const dy = 860 - a.parts.torso.position.y;
      for (const b of a.bodyList) {
        globalThis.Matter.Body.setPosition(b, { x: b.position.x, y: b.position.y + dy });
      }
    }
    w.step(false);
    assert.equal(w.winner, 2);
    assert.equal(w.winnerSide, 'draw');
    assert.equal(w.winReason, '同归于尽 · 坠渊');
    assert.deepEqual(w.scores, [0, 0]);
  }

  // Single cliff death inside step preserves the exact reason and awards 1 point
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const dy = 860 - w.archers[1].parts.torso.position.y;
    for (const b of w.archers[1].bodyList) {
      globalThis.Matter.Body.setPosition(b, { x: b.position.x, y: b.position.y + dy });
    }
    w.step(false);
    assert.equal(w.winner, 0);
    assert.equal(w.winnerSide, 'p1');
    assert.equal(w.winReason, '坠入深渊');
    assert.deepEqual(w.scores, [1, 0]);
  }

  // Out-of-step calls still resolve immediately with their original labels (PvP & Solo)
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    w._applyDamage(w.archers[1], 999, 0, 0, 'headshot');
    assert.equal(w.winner, 0);
    assert.equal(w.winnerSide, 'p1');
    assert.equal(w.winReason, '爆头绝杀');
    assert.deepEqual(w.scores, [1, 0]);

    const solo = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
    solo._applyDamage(solo.archers[0], 999, 0, 0, 'arrow');
    assert.equal(solo.winner, 1);
    assert.equal(solo.matchWinner, 1);
  }
});
