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

test('deflected arrows reset Matter collision group to hit original shooter while undeflected stay self-immune', () => {
  // Undeflected arrow cannot self-hit its shooter
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const p0 = w.archers[0];
    w._spawnArrow(p0, p0.parts.torso.position.x, p0.parts.torso.position.y, Math.PI, 12, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    assert.equal(ar.body.collisionFilter.group, p0.group);
    w.step(false);
    assert.equal(p0.hp, 100);
  }

  // Bow deflection resets group to 0 and lets deflected arrow hit original shooter via Matter.js collision
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0, p1] = w.archers;
    const bow = w._bowSegment(p1);
    w._spawnArrow(p0, bow.cx - 20, bow.cy, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    ar.life = 0.1;
    ar.prevX = bow.cx - 20;
    ar.prevY = bow.cy;
    globalThis.Matter.Body.setPosition(ar.body, { x: bow.cx + 20, y: bow.cy });
    w._updateSpecialFlyingArrows(1 / 60);
    assert.equal(ar.deflected, true);
    assert.equal(ar.body.collisionFilter.group, 0);

    ar.deflectCooldown = 0;
    ar.hitCooldown = 0;
    ar.life = 0.2;
    globalThis.Matter.Body.setPosition(ar.body, { x: p0.parts.torso.position.x, y: p0.parts.torso.position.y });
    globalThis.Matter.Body.setVelocity(ar.body, { x: -10, y: 0 });
    w.step(false);
    assert.ok(p0.hp < 100);
  }

  // Buckler deflection via both _onArrowHit and segment sweep resets group to 0
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0, p1] = w.archers;
    w.setEquipment(1, { buckler: true, bucklerHp: 50 });
    w._spawnArrow(p0, p1.parts.torso.position.x - 20, p1.parts.torso.position.y, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar1 = w.flyingArrows[0];
    w._onArrowHit(ar1, p1.parts.torso);
    assert.equal(ar1.deflected, true);
    assert.equal(ar1.body.collisionFilter.group, 0);

    const bk = w._bucklerSegment(p1);
    w._spawnArrow(p0, bk.cx - 20, bk.cy, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar2 = w.flyingArrows[1];
    ar2.life = 0.1;
    ar2.prevX = bk.cx - 20;
    ar2.prevY = bk.cy;
    globalThis.Matter.Body.setPosition(ar2.body, { x: bk.cx + 20, y: bk.cy });
    w._updateSpecialFlyingArrows(1 / 60);
    assert.equal(ar2.deflected, true);
    assert.equal(ar2.body.collisionFilter.group, 0);
  }

  // Boss Tower Shield deflection resets group to 0
  {
    const w = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
    w.jumpToWave(10);
    const p0 = w.archers[0];
    const boss = w.archers.find((a) => a.isBoss);
    w._spawnArrow(p0, boss.shieldBody.position.x - 20, boss.shieldBody.position.y, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    w._onArrowHit(ar, boss.shieldBody);
    assert.equal(ar.deflected, true);
    assert.equal(ar.body.collisionFilter.group, 0);
  }

  // Solo revive shockwave deflection resets group to 0
  {
    const w = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
    w.setPlayerExtraLives(1);
    const enemy = w.archers.find((a) => a.id !== 0);
    const spawn = w.arena.spawns[0];
    w._spawnArrow(enemy, spawn.x + 60, spawn.y, Math.PI, 12, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    w._triggerRevive(w.archers[0]);
    assert.equal(ar.deflected, true);
    assert.equal(ar.body.collisionFilter.group, 0);
  }
});

test('settled PvP round and cleared Solo wave prevent further damage and armor loss while preserving cleanup', () => {
  // PvP settled round
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0, p1] = w.archers;
    w.setEquipment(0, { helmet: true, chestplate: true, chestplateHp: 60, buckler: true, bucklerHp: 50 });
    w._finishRound(0, '击倒获胜');
    p0.poisonTimer = 1;
    p0.poisonTick = 0.49;
    p0.electroTimer = 1;
    w.stuckArrows.push(
      {
        id: 201, type: 'tnt', ownerId: 1, targetBody: p0.parts.torso, targetArcherId: 0, targetPart: 'torso',
        localX: 0, localY: 0, localAngle: 0, visualScale: 1, fuseElapsed: 1.599, fuseRatio: 0.99, tntTickAcc: 0, activeTimer: 0, grindAcc: 0,
      },
      {
        id: 202, type: 'chainsaw', ownerId: 1, targetBody: p0.parts.torso, targetArcherId: 0, targetPart: 'torso',
        localX: 0, localY: 0, localAngle: 0, visualScale: 1, fuseElapsed: 0, fuseRatio: 0, tntTickAcc: 0, activeTimer: 0.5, grindAcc: 0.199,
      }
    );
    w._spawnArrow(p1, p0.parts.head.position.x, p0.parts.head.position.y, Math.PI, 16, 'axe', false, { draw: 1, baseDamage: 35 });
    w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], p0.parts.head);
    w._spawnArrow(p1, p0.parts.torso.position.x, p0.parts.torso.position.y, Math.PI, 16, 'default', false, { draw: 1, baseDamage: 26 });
    w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], p0.parts.torso);
    w._spawnArrow(p1, p0.parts.torso.position.x, p0.parts.torso.position.y, Math.PI, 16, 'laser', false, { draw: 1, baseDamage: 17 });
    w.step(false);
    assert.equal(p0.hp, 100);
    assert.equal(p0.alive, true);
    assert.equal(p0.helmet, 1);
    assert.equal(p0.equipment.helmet, true);
    assert.equal(p0.chestplateHp, 60);
    assert.equal(p0.equipment.chestplate, true);
    assert.equal(p0.bucklerHp, 50);
    assert.equal(p0.equipment.buckler, true);
  }

  // Solo cleared wave: no HP/armor loss, dead enemy corpse cleanup still runs
  {
    const w = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
    const p0 = w.archers[0];
    const enemy = w.archers.find((a) => a.id !== 0);
    const enemyId = enemy.id;
    w.setEquipment(0, { helmet: true, chestplate: true, chestplateHp: 60, buckler: true, bucklerHp: 50 });
    w._applyDamage(enemy, 9999, 800, 400, 'arrow');
    assert.equal(w.winner, 0);
    p0.poisonTimer = 1;
    p0.poisonTick = 0.49;
    w.stuckArrows.push(
      {
        id: 203, type: 'tnt', ownerId: enemyId, targetBody: p0.parts.torso, targetArcherId: 0, targetPart: 'torso',
        localX: 0, localY: 0, localAngle: 0, visualScale: 1, fuseElapsed: 1.599, fuseRatio: 0.99, tntTickAcc: 0, activeTimer: 0, grindAcc: 0,
      },
      {
        id: 204, type: 'chainsaw', ownerId: enemyId, targetBody: p0.parts.torso, targetArcherId: 0, targetPart: 'torso',
        localX: 0, localY: 0, localAngle: 0, visualScale: 1, fuseElapsed: 0, fuseRatio: 0, tntTickAcc: 0, activeTimer: 0.5, grindAcc: 0.199,
      }
    );
    w._spawnArrow(enemy, p0.parts.head.position.x, p0.parts.head.position.y, Math.PI, 16, 'axe', false, { draw: 1, baseDamage: 35 });
    w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], p0.parts.head);
    // Allow extra ticks for killing-blow hitstop/slow-mo before 2.5s corpse purge
    for (let i = 0; i < 200; i++) w.step(false);
    assert.equal(p0.hp, 100);
    assert.equal(p0.helmet, 1);
    assert.equal(p0.chestplateHp, 60);
    assert.equal(p0.bucklerHp, 50);
    assert.equal(w._getArcherById(enemyId), null);
  }
});

test('snapshot bc reports attached balloons while preserving bo boss flag', () => {
  const solo = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
  solo.jumpToWave(5);
  const boss = solo.archers.find((a) => a.isBoss);
  let snapBoss = solo.getSnapshot([]).p.find((p) => p.id === boss.id);
  assert.equal(snapBoss.bo, 1);
  assert.equal(snapBoss.bc, 0);

  solo._attachBalloon(boss.parts.torso, boss.id, boss.parts.torso.position.x, boss.parts.torso.position.y);
  snapBoss = solo.getSnapshot([]).p.find((p) => p.id === boss.id);
  assert.equal(snapBoss.bo, 1);
  assert.equal(snapBoss.bc, 1);

  solo.balloons = [];
  snapBoss = solo.getSnapshot([]).p.find((p) => p.id === boss.id);
  assert.equal(snapBoss.bo, 1);
  assert.equal(snapBoss.bc, 0);

  const pvp = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
  const p0 = pvp.archers[0];
  pvp._attachBalloon(p0.parts.torso, 0, p0.parts.torso.position.x, p0.parts.torso.position.y);
  const snapP0 = pvp.getSnapshot([]).p[0];
  assert.equal(snapP0.bo, 0);
  assert.equal(snapP0.bc, 1);
});
