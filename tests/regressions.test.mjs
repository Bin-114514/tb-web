import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { NetworkManager } from '../games/ragdoll-archers/network.js';
import { PhysicsWorld } from '../games/ragdoll-archers/physics.js';
import { GameRenderer } from '../games/ragdoll-archers/renderer.js';
import { SoundFX } from '../games/ragdoll-archers/audio.js';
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

test('broken tower shield removes attached arrows and prevents sticking on the breaking hit', () => {
  const w = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
  w.jumpToWave(10);
  const p0 = w.archers[0];
  const boss = w.archers.find((a) => a.isBoss);
  const oldShieldBody = boss.shieldBody;
  assert.ok(oldShieldBody);

  // Stick TNT and chainsaw arrows onto the tower shield, and a default arrow onto boss torso
  w._spawnArrow(p0, oldShieldBody.position.x - 16, oldShieldBody.position.y - 8, 0, 14, 'tnt', false, { draw: 1, baseDamage: 8 });
  w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], oldShieldBody);
  w._spawnArrow(p0, oldShieldBody.position.x - 16, oldShieldBody.position.y + 8, 0, 14, 'chainsaw', false, { draw: 1, baseDamage: 12 });
  w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], oldShieldBody);
  w._stickArrow({ id: 9001, type: 'default', ownerId: 0, visualScale: 1 }, boss.parts.torso, boss.parts.torso.position.x, boss.parts.torso.position.y, 0, boss.id, 'torso');

  assert.equal(w.stuckArrows.filter((s) => s.targetPart === 'tower_shield').length, 2);

  // Break the shield and verify shield arrows are purged while torso arrow remains
  w._damageBossShield(boss, 999, oldShieldBody.position.x, oldShieldBody.position.y);
  assert.equal(boss.shieldBody, null);
  assert.equal(boss.shieldHp, 0);
  assert.equal(w.stuckArrows.filter((s) => s.targetBody === oldShieldBody || s.targetPart === 'tower_shield').length, 0);
  assert.equal(w.stuckArrows.filter((s) => s.id === 9001 && s.targetPart === 'torso').length, 1);

  // Step past TNT fuse to confirm no phantom explosion occurs
  let sawExplode = false;
  for (let i = 0; i < 120; i++) {
    w.step(false);
    if (w.drainEvents().some((e) => e.e === 'explode')) sawExplode = true;
  }
  assert.equal(sawExplode, false);

  // Breaking hit itself with a stick-heavy arrow (chainsaw) must not leave a stuck shield arrow
  w.jumpToWave(10);
  const boss2 = w.archers.find((a) => a.isBoss);
  boss2.shieldHp = 10;
  w._spawnArrow(w.archers[0], boss2.shieldBody.position.x - 16, boss2.shieldBody.position.y, 0, 14, 'chainsaw', false, { draw: 1, baseDamage: 12 });
  w._onArrowHit(w.flyingArrows[w.flyingArrows.length - 1], boss2.shieldBody);
  assert.equal(boss2.shieldBody, null);
  assert.equal(boss2.shieldHp, 0);
  assert.equal(w.stuckArrows.filter((s) => s.targetPart === 'tower_shield').length, 0);
});

test('renderer tracks scarves and limb decals by stable archer ID and cleans up removed archers', () => {
  const canvasStub = {
    width: 1280,
    height: 720,
    getContext: () => ({}),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  };
  const makeArcherSnap = (id, x, y) => ({
    id,
    al: 1,
    sc: 1,
    f: -1,
    b: Array.from({ length: 10 }, () => [x, y, 0]),
  });

  const renderer = new GameRenderer(canvasStub);
  const snap1 = {
    md: 'solo',
    ai: 0,
    ar: [],
    p: [
      makeArcherSnap(0, 220, 420),
      makeArcherSnap(10, 760, 420),
      makeArcherSnap(11, 980, 420),
    ],
  };
  renderer.update(1 / 60, snap1);
  assert.equal(renderer.scarves.has(0), true);
  assert.equal(renderer.scarves.has(10), true);
  assert.equal(renderer.scarves.has(11), true);

  renderer.applyEvents([
    { e: 'hit', p: 10, x: 760, y: 420, dmg: 20 },
    { e: 'hit', p: 11, x: 980, y: 420, dmg: 20 },
  ]);
  assert.equal(renderer.limbDecals.has(10), true);
  assert.equal(renderer.limbDecals.has(11), true);

  const scarf11 = renderer.scarves.get(11);
  const decals11 = renderer.limbDecals.get(11);

  // Remove archer 10, shift archer 11 from index 2 -> 1, add new archer 12 at index 2
  const snap2 = {
    md: 'solo',
    ai: 0,
    ar: [],
    p: [
      makeArcherSnap(0, 220, 420),
      makeArcherSnap(11, 980, 420),
      makeArcherSnap(12, 840, 420),
    ],
  };
  renderer.update(1 / 60, snap2);
  assert.equal(renderer.scarves.has(10), false);
  assert.equal(renderer.limbDecals.has(10), false);
  assert.equal(renderer.scarves.get(11), scarf11);
  assert.equal(renderer.limbDecals.get(11), decals11);
  assert.equal(renderer.scarves.has(12), true);
  assert.equal(renderer.limbDecals.has(12), false);
});

test('SoundFX.unlock resumes both suspended and interrupted AudioContext states', async () => {
  const prevAudioContext = globalThis.window.AudioContext;
  const prevWebkitAudioContext = globalThis.window.webkitAudioContext;
  let resumeCalls = 0;
  let nextResumeBehavior = 'resolve';

  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.sampleRate = 48000;
      this.currentTime = 0;
      this.destination = {};
    }
    createDynamicsCompressor() {
      const param = { setValueAtTime() {} };
      return {
        threshold: param, knee: param, ratio: param, attack: param, release: param,
        connect(dest) { return dest; },
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, cancelScheduledValues() {} },
        connect(dest) { return dest; },
      };
    }
    createBuffer(channels, length) {
      const buf = new Float32Array(length);
      return { getChannelData: () => buf };
    }
    resume() {
      resumeCalls += 1;
      if (nextResumeBehavior === 'reject') {
        return Promise.reject(new Error('blocked'));
      }
      this.state = 'running';
      return Promise.resolve();
    }
  }

  globalThis.window.AudioContext = FakeAudioContext;
  globalThis.window.webkitAudioContext = undefined;
  try {
    const sfx = new SoundFX();
    sfx.unlock();
    assert.equal(resumeCalls, 1);
    assert.equal(sfx.ctx.state, 'running');

    // Already running: should not call resume again
    sfx.unlock();
    assert.equal(resumeCalls, 1);

    // Interrupted state: resumes back to running
    sfx.ctx.state = 'interrupted';
    sfx.unlock();
    assert.equal(resumeCalls, 2);
    assert.equal(sfx.ctx.state, 'running');

    // Rejected resume on interrupted state: swallowed cleanly
    sfx.ctx.state = 'interrupted';
    nextResumeBehavior = 'reject';
    assert.doesNotThrow(() => sfx.unlock());
    assert.equal(resumeCalls, 3);
    await Promise.resolve();

    // Disabled SFX: does not attempt resume
    sfx.setEnabled(false);
    sfx.ctx.state = 'interrupted';
    nextResumeBehavior = 'resolve';
    sfx.unlock();
    assert.equal(resumeCalls, 3);
  } finally {
    globalThis.window.AudioContext = prevAudioContext;
    globalThis.window.webkitAudioContext = prevWebkitAudioContext;
  }
});

test('NetworkManager ping/pong validates session and seq, rejects unmatched replies, clears stale RTT, and recovers before timeout', () => {
  const net = new NetworkManager();
  let now = 1000;
  net._now = () => now;
  const sent = [];
  const conn = new Connection();
  conn.send = (msg) => sent.push(msg);
  conn.open = true;
  const statuses = [];
  net.onLinkStatus = (s) => statuses.push(s);

  net._bindConn(conn, net._sessionId, true);
  // Initial ping sent on open
  const firstPing = sent.find((m) => m.t === 'ping');
  assert.ok(firstPing);
  assert.equal(firstPing.sid, net._sessionId);
  assert.equal(net.rttMs, null);

  // Unmatched session or unknown seq must be rejected and must not update RTT or liveness
  now = 1045;
  conn.emit('data', { t: 'pong', sid: firstPing.sid + 99, seq: firstPing.seq });
  conn.emit('data', { t: 'pong', sid: firstPing.sid, seq: 999 });
  assert.equal(net.rttMs, null);
  assert.equal(net._lastHeardAt, 1000);

  // Valid pong sets exact monotonic RTT
  now = 1062;
  conn.emit('data', { t: 'pong', sid: firstPing.sid, seq: firstPing.seq });
  assert.equal(net.rttMs, 62);
  assert.equal(net.linkState, 'healthy');

  // Duplicate pong for already-consumed seq is ignored
  now = 1200;
  conn.emit('data', { t: 'pong', sid: firstPing.sid, seq: firstPing.seq });
  assert.equal(net.rttMs, 62);

  // Incoming ping replies with matching pong without leaking into onMessage
  let leaked = 0;
  net.onMessage = () => { leaked += 1; };
  conn.emit('data', { t: 'ping', sid: 'peer-s', seq: 7 });
  assert.equal(leaked, 0);
  assert.deepEqual(sent.at(-1), { t: 'pong', sid: 'peer-s', seq: 7 });

  // Stall clears stale RTT without disconnecting; subsequent pong recovers
  now = 4300;
  net.tickLiveness(now);
  assert.equal(net.linkState, 'stalled');
  assert.equal(net.rttMs, null);
  assert.equal(net.connected, true);
  const recoveryPing = sent.filter((m) => m.t === 'ping').at(-1);
  now = 4340;
  conn.emit('data', { t: 'pong', sid: recoveryPing.sid, seq: recoveryPing.seq });
  assert.equal(net.linkState, 'healthy');
  assert.equal(net.rttMs, 40);

  net.destroy();
});

test('NetworkManager distinguishes bounded liveness timeout from RTC close and locks started sessions', async () => {
  const net = new NetworkManager();
  let now = 100;
  net._now = () => now;
  const disconnects = [];
  net.onDisconnect = (info) => disconnects.push(info);

  const ready = net.hostRoom();
  const peer = net.peer;
  peer.emit('open');
  await ready;

  const conn1 = new Connection();
  conn1.send = () => {};
  conn1.open = true;
  peer.emit('connection', conn1);
  conn1.emit('open');

  // Second connection rejected while session is live
  const conn2 = new Connection();
  conn2.send = () => {};
  peer.emit('connection', conn2);
  assert.equal(conn2.closed, true);

  // Advance past liveness timeout -> terminal disconnect with reason 'timeout'
  now = 100 + net.livenessTimeoutMs + 1;
  net.tickLiveness(now);
  assert.equal(net.connected, false);
  assert.equal(disconnects.length, 1);
  assert.equal(disconnects[0].reason, 'timeout');

  // Late arrival after session ended must still be rejected (no inheritance)
  const conn3 = new Connection();
  conn3.send = () => {};
  peer.emit('connection', conn3);
  assert.equal(conn3.closed, true);

  // Fresh session: normal RTC close reports reason 'close'
  const net2 = new NetworkManager();
  const d2 = [];
  net2.onDisconnect = (info) => d2.push(info);
  const c = new Connection();
  c.send = () => {};
  c.open = true;
  net2._bindConn(c, net2._sessionId, true);
  c.close();
  assert.equal(d2.length, 1);
  assert.equal(d2[0].reason, 'close');

  net.destroy();
  net2.destroy();
});

test('NetworkManager host signaling emits offline/recovered/closed before match and ignores after session starts', async () => {
  const net = new NetworkManager();
  const events = [];
  net.onSignalingStatus = (e) => events.push(e);

  const ready = net.hostRoom();
  const peer = net.peer;
  peer.emit('open');
  await ready;

  peer.emit('disconnected');
  assert.equal(net.signalingState, 'offline');

  peer.emit('open');
  assert.equal(net.signalingState, 'online');
  assert.equal(events.at(-1).recovered, true);

  // Once a match starts, peer signaling disconnect must not disturb live match status
  const conn = new Connection();
  conn.send = () => {};
  conn.open = true;
  peer.emit('connection', conn);
  conn.emit('open');
  const countBefore = events.length;
  peer.emit('disconnected');
  peer.emit('close');
  assert.equal(events.length, countBefore);
  assert.equal(net.connected, true);

  net.destroy();
});

test('NetworkManager bidirectional liveness ignores incoming pings and data without matching pong, then recovers on matching pong', () => {
  const net = new NetworkManager();
  let now = 1000;
  net._now = () => now;
  const sent = [];
  const delivered = [];
  const conn = new Connection();
  conn.send = (msg) => sent.push(msg);
  conn.open = true;
  net.onMessage = (msg) => delivered.push(msg);

  net._bindConn(conn, net._sessionId, true);
  const initialPing = sent.find((m) => m.t === 'ping');
  now = 1025;
  conn.emit('data', { t: 'pong', sid: initialPing.sid, seq: initialPing.seq });
  assert.equal(net.linkState, 'healthy');
  assert.equal(net.rttMs, 25);

  // Regular incoming pings and snapshots arrive, but NO matching pong returns
  now = 2500;
  conn.emit('data', { t: 'ping', sid: 'peer-1', seq: 1 });
  conn.emit('data', { t: 'st', tick: 1 });
  now = 4100;
  net.tickLiveness(now);
  assert.equal(net.linkState, 'stalled');
  assert.equal(net.rttMs, null);
  assert.equal(delivered.length, 1);
  assert.deepEqual(sent.find((m) => m.t === 'pong' && m.sid === 'peer-1' && m.seq === 1), { t: 'pong', sid: 'peer-1', seq: 1 });

  // While stalled, incoming pings are still answered and data is still delivered WITHOUT clearing stall
  now = 5500;
  conn.emit('data', { t: 'ping', sid: 'peer-1', seq: 2 });
  conn.emit('data', { t: 'st', tick: 2 });
  net.tickLiveness(now);
  assert.equal(net.linkState, 'stalled');
  assert.equal(net.rttMs, null);
  assert.equal(delivered.length, 2);
  assert.deepEqual(sent.find((m) => m.t === 'pong' && m.sid === 'peer-1' && m.seq === 2), { t: 'pong', sid: 'peer-1', seq: 2 });

  // Matching pong for current session restores healthy link and RTT
  const recoveryPing = sent.filter((m) => m.t === 'ping').at(-1);
  now = 5535;
  conn.emit('data', { t: 'pong', sid: recoveryPing.sid, seq: recoveryPing.seq });
  assert.equal(net.linkState, 'healthy');
  assert.equal(net.rttMs, 35);

  // Continuing incoming pings and data with no matching pong still hits bounded liveness timeout
  const disconnects = [];
  net.onDisconnect = (info) => disconnects.push(info);
  now = 5535 + 4000;
  conn.emit('data', { t: 'ping', sid: 'peer-1', seq: 3 });
  conn.emit('data', { t: 'st', tick: 3 });
  net.tickLiveness(now);
  assert.equal(net.linkState, 'stalled');
  now = 5535 + net.livenessTimeoutMs + 1;
  conn.emit('data', { t: 'ping', sid: 'peer-1', seq: 4 });
  conn.emit('data', { t: 'st', tick: 4 });
  net.tickLiveness(now);
  assert.equal(net.connected, false);
  assert.equal(disconnects.length, 1);
  assert.equal(disconnects[0].reason, 'timeout');

  net.destroy();
});

test('NetworkManager removes RTCPeerConnection listeners on explicit destroy and on close', () => {
  const makePcConn = () => {
    const listeners = new Map();
    const pc = {
      connectionState: 'connected',
      iceConnectionState: 'connected',
      addEventListener(name, fn) {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name).add(fn);
      },
      removeEventListener(name, fn) {
        listeners.get(name)?.delete(fn);
      },
      count(name) {
        return listeners.get(name)?.size || 0;
      },
    };
    const conn = new Connection();
    conn.send = () => {};
    conn.open = true;
    conn.peerConnection = pc;
    return { conn, pc };
  };

  // Explicit destroy path
  const net1 = new NetworkManager();
  const a = makePcConn();
  net1._bindConn(a.conn, net1._sessionId, true);
  assert.equal(a.pc.count('connectionstatechange'), 1);
  assert.equal(a.pc.count('iceconnectionstatechange'), 1);
  net1.destroy();
  assert.equal(a.pc.count('connectionstatechange'), 0);
  assert.equal(a.pc.count('iceconnectionstatechange'), 0);

  // Close path
  const net2 = new NetworkManager();
  const b = makePcConn();
  net2._bindConn(b.conn, net2._sessionId, true);
  assert.equal(b.pc.count('connectionstatechange'), 1);
  assert.equal(b.pc.count('iceconnectionstatechange'), 1);
  b.conn.close();
  assert.equal(b.pc.count('connectionstatechange'), 0);
  assert.equal(b.pc.count('iceconnectionstatechange'), 0);
  net2.destroy();
});

test('both stuck arrow caps evict oldest inactive first, protect active TNT/cracker/chainsaw, and fallback FIFO', () => {
  const makeArrow = (id, type, overrides = {}) => ({
    id,
    type,
    ownerId: 0,
    targetBody: w.staticBodies[0],
    targetArcherId: -1,
    targetPart: '',
    localX: 0,
    localY: 0,
    localAngle: 0,
    visualScale: 1,
    fuseElapsed: 0,
    fuseRatio: 0,
    tntTickAcc: 0,
    activeTimer: type === 'chainsaw' ? 1.0 : type === 'cracker' ? 0.6 : 0,
    grindAcc: 0,
    ...overrides,
  });

  // 1) _stickArrow cap evicts oldest inactive (default and finished chainsaw) while keeping active TNT, cracker, running chainsaw
  const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
  w.stuckArrows.push(
    makeArrow(1, 'tnt'),
    makeArrow(2, 'default'),
    makeArrow(3, 'chainsaw', { activeTimer: 0 }), // inactive finished chainsaw
    makeArrow(4, 'cracker'),
    makeArrow(5, 'chainsaw', { activeTimer: 0.5 }), // active running chainsaw
  );
  for (let id = 6; id <= 25; id++) {
    w.stuckArrows.push(makeArrow(id, 'default'));
  }
  assert.equal(w.stuckArrows.length, 25);

  w._stickArrow({ id: 26, type: 'default', ownerId: 0, visualScale: 1 }, w.staticBodies[0], 300, 500, 0, -1, '');
  assert.equal(w.stuckArrows.length, 25);
  assert.equal(w.stuckArrows.some((s) => s.id === 2), false); // oldest inactive evicted
  assert.equal(w.stuckArrows.some((s) => s.id === 1), true);
  assert.equal(w.stuckArrows.some((s) => s.id === 3), true);
  assert.equal(w.stuckArrows.some((s) => s.id === 4), true);
  assert.equal(w.stuckArrows.some((s) => s.id === 5), true);

  w._stickArrow({ id: 27, type: 'default', ownerId: 0, visualScale: 1 }, w.staticBodies[0], 300, 500, 0, -1, '');
  assert.equal(w.stuckArrows.length, 25);
  assert.equal(w.stuckArrows.some((s) => s.id === 3), false); // finished chainsaw evicted next
  assert.equal(w.stuckArrows.some((s) => s.id === 1), true);
  assert.equal(w.stuckArrows.some((s) => s.id === 4), true);
  assert.equal(w.stuckArrows.some((s) => s.id === 5), true);

  // 2) cleanupWorld cap uses the same inactive-first policy
  w.stuckArrows.push(makeArrow(28, 'default'), makeArrow(29, 'default'));
  w.cleanupWorld(0);
  assert.equal(w.stuckArrows.length, 25);
  assert.equal(w.stuckArrows.some((s) => s.id === 6), false);
  assert.equal(w.stuckArrows.some((s) => s.id === 7), false);
  assert.equal(w.stuckArrows.some((s) => s.id === 1), true);
  assert.equal(w.stuckArrows.some((s) => s.id === 4), true);
  assert.equal(w.stuckArrows.some((s) => s.id === 5), true);

  // 3) FIFO fallback when all remaining arrows are active
  w.stuckArrows = [];
  for (let id = 1; id <= 25; id++) {
    const type = id % 3 === 0 ? 'cracker' : id % 2 === 0 ? 'chainsaw' : 'tnt';
    w.stuckArrows.push(makeArrow(id, type));
  }
  w._stickArrow({ id: 26, type: 'tnt', ownerId: 0, visualScale: 1 }, w.staticBodies[0], 300, 500, 0, -1, '');
  assert.equal(w.stuckArrows.length, 25);
  assert.equal(w.stuckArrows.some((s) => s.id === 1), false); // oldest active evicted FIFO
  assert.equal(w.stuckArrows.some((s) => s.id === 26), true);

  w.stuckArrows.push(makeArrow(27, 'cracker'));
  w.cleanupWorld(0);
  assert.equal(w.stuckArrows.length, 25);
  assert.equal(w.stuckArrows.some((s) => s.id === 2), false); // next oldest active evicted FIFO
  assert.equal(w.stuckArrows.some((s) => s.id === 27), true);
});

test('vampire heal feedback uses actual 0.1-precision HP delta with no phantom heals', () => {
  const makeRenderer = () => new GameRenderer({
    width: 1280,
    height: 720,
    getContext: () => ({}),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  });
  const hitVampire = (ownerStartHp, targetStartHp, baseDamage = 19) => {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0, p1] = w.archers;
    p0.hp = ownerStartHp;
    p1.hp = targetStartHp;
    w._spawnArrow(p0, p1.parts.torso.position.x, p1.parts.torso.position.y, 0, 14, 'vampire', false, { draw: 1, baseDamage });
    const ar = w.flyingArrows[w.flyingArrows.length - 1];
    w._onArrowHit(ar, p1.parts.torso);
    return { events: w.drainEvents(), ownerHp: p0.hp, targetHp: p1.hp };
  };

  // Full HP: deals damage and emits hit/blood_splat, NO vampire_drain
  {
    const { events, ownerHp, targetHp } = hitVampire(100, 100);
    assert.equal(ownerHp, 100);
    assert.ok(targetHp < 100);
    assert.ok(events.some((e) => e.e === 'hit'));
    assert.ok(events.some((e) => e.e === 'blood_splat'));
    assert.equal(events.filter((e) => e.e === 'vampire_drain').length, 0);
  }

  // Near cap (99.6/100): emits amt 0.4 and renderer displays '+0.4 HP' + 4 orbs
  {
    const { events, ownerHp } = hitVampire(99.6, 100);
    assert.equal(ownerHp, 100);
    const drains = events.filter((e) => e.e === 'vampire_drain');
    assert.equal(drains.length, 1);
    assert.equal(drains[0].amt, 0.4);
    const r = makeRenderer();
    r.applyEvents(drains);
    assert.equal(r.vampOrbs.length, 4);
    assert.equal(r.texts.length, 1);
    assert.equal(r.texts[0].text, '+0.4 HP');
  }

  // Sub-0.1 near cap (99.96/100): rounds to 100 with 0.0 actual delta -> NO vampire_drain
  {
    const { events, ownerHp } = hitVampire(99.96, 100);
    assert.equal(ownerHp, 100);
    assert.equal(events.filter((e) => e.e === 'vampire_drain').length, 0);
  }

  // Injured fractional heal: matches exact 0.1-precision HP delta
  {
    const { events, ownerHp } = hitVampire(50, 100, 19);
    const actual = Math.round((ownerHp - 50) * 10) / 10;
    const drains = events.filter((e) => e.e === 'vampire_drain');
    assert.equal(drains.length, 1);
    assert.equal(drains[0].amt, actual);
    assert.ok(!Number.isInteger(actual));
    const r = makeRenderer();
    r.applyEvents(drains);
    assert.equal(r.vampOrbs.length, 4);
    assert.equal(r.texts[0].text, `+${actual.toFixed(1)} HP`);
  }

  // Injured capped heal (integer 25): formats without trailing .0
  {
    const { events, ownerHp } = hitVampire(50, 100, 60);
    assert.equal(ownerHp, 75);
    const drains = events.filter((e) => e.e === 'vampire_drain');
    assert.equal(drains.length, 1);
    assert.equal(drains[0].amt, 25);
    const r = makeRenderer();
    r.applyEvents(drains);
    assert.equal(r.texts[0].text, '+25 HP');
  }

  // Direct renderer guard against zero or sub-0.1 drain events
  {
    const r = makeRenderer();
    r.applyEvents([
      { e: 'vampire_drain', p: 0, amt: 0, sx: 100, sy: 100, tx: 200, ty: 200 },
      { e: 'vampire_drain', p: 0, amt: 0.04, sx: 100, sy: 100, tx: 200, ty: 200 },
    ]);
    assert.equal(r.vampOrbs.length, 0);
    assert.equal(r.texts.length, 0);
  }
});

test('settled PvP round and cleared Solo wave block flying arrow pickups while keeping fall cleanup (#3)', () => {
  // Solo cleared wave: no heal, no gold_gain, no extra life, no apple event; falling + abyss prune still run
  {
    const w = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
    const p0 = w.archers[0];
    const enemy = w.archers.find((a) => a.id !== 0);
    p0.hp = 40;
    w._applyDamage(enemy, 9999, 800, 400, 'arrow');
    assert.equal(w.winner, 0);
    w.drainEvents();
    w.apples = [
      { id: 1, type: 'red_apple', x: 500, y: 300, vx: 0, vy: 20, ay: 100, lr: 1 },
      { id: 2, type: 'gold_apple', x: 500, y: 300, vx: 0, vy: 20, ay: 100, lr: 1 },
      { id: 3, type: 'wing_apple', x: 500, y: 300, vx: 0, vy: 20, ay: 100, lr: 1 },
      { id: 4, type: 'red_apple', x: 500, y: 1200, vx: 0, vy: 100, ay: 100, lr: 1 },
    ];
    w._spawnArrow(p0, 480, 300, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    ar.prevX = 480;
    ar.prevY = 300;
    globalThis.Matter.Body.setPosition(ar.body, { x: 520, y: 300 });
    w._updatePickups(0.1);
    const evs = w.drainEvents();
    assert.equal(p0.hp, 40);
    assert.equal(p0.extraLives || 0, 0);
    assert.equal(evs.filter((e) => e.e === 'apple' || e.e === 'gold_gain').length, 0);
    assert.equal(w.apples.some((a) => a.id === 4), false); // abyss pruned
    assert.equal(w.apples.filter((a) => a.id <= 3).length, 3);
    assert.ok(w.apples.find((a) => a.id === 1).y > 300); // still falls
  }

  // PvP settled round
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0] = w.archers;
    p0.hp = 50;
    w._finishRound(0, 'win');
    w.drainEvents();
    w.apples = [
      { id: 10, type: 'gold_apple', x: 500, y: 300, vx: 0, vy: 20, ay: 100, lr: 1 },
    ];
    w._spawnArrow(p0, 480, 300, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    ar.prevX = 480;
    ar.prevY = 300;
    globalThis.Matter.Body.setPosition(ar.body, { x: 520, y: 300 });
    w._updatePickups(0.1);
    const evs = w.drainEvents();
    assert.equal(p0.hp, 50);
    assert.equal(evs.filter((e) => e.e === 'apple' || e.e === 'gold_gain').length, 0);
    assert.equal(w.apples.length, 1);
  }
});

test('Pyro Fiend summoned bombs propagate ownerId for Baby multiplier and friendly_fire across all 3 detonation paths (#8)', () => {
  const setupWave25 = () => {
    const w = new PhysicsWorld({ mode: 'solo', soloPreset: 'baby', arenaIndex: 0 });
    w.jumpToWave(25);
    const boss = w.archers.find((a) => a.bossKey === 'pyro');
    assert.ok(boss);
    return { w, p0: w.archers[0], boss };
  };

  // Summoned bombs carry boss.id while natural aerial bombs stay undefined
  {
    const { w, boss } = setupWave25();
    w.apples = [];
    const ai = w.aiById.get(boss.id);
    ai.bombSummonTimer = 0;
    w._updateAI(1 / 60);
    assert.equal(w.apples.length, 2);
    assert.ok(w.apples.every((ap) => ap.type === 'bomb' && ap.ownerId === boss.id));

    w.apples = [];
    w.pickupTimer = 0;
    const origRand = Math.random;
    Math.random = () => 0.99;
    try { w._updatePickups(1 / 60); } finally { Math.random = origRand; }
    assert.equal(w.apples[0].ownerId, undefined);
  }

  const measureExplosionOnP0 = (ownerId) => {
    const { w, p0 } = setupWave25();
    p0.hp = 200;
    p0.stats.maxHp = 200;
    w.apples = [{ id: 1, type: 'bomb', ownerId, x: p0.parts.torso.position.x, y: p0.parts.torso.position.y, vx: 0, vy: 50, ay: 0, lr: 1 }];
    w._spawnArrow(p0, p0.parts.torso.position.x - 10, p0.parts.torso.position.y, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    ar.prevX = p0.parts.torso.position.x - 10;
    ar.prevY = p0.parts.torso.position.y;
    globalThis.Matter.Body.setPosition(ar.body, { x: p0.parts.torso.position.x + 10, y: p0.parts.torso.position.y });
    w._updatePickups(1 / 60);
    return 200 - p0.hp;
  };

  // Baby mode 0.70x damage applies to Boss-summoned bombs vs neutral bombs
  const neutralDmg = measureExplosionOnP0(undefined);
  const bossDmg = measureExplosionOnP0(99);
  assert.ok(neutralDmg > 0);
  assert.ok(Math.abs(bossDmg / neutralDmg - 0.7) < 0.02, `expected ~0.70x ratio, got ${bossDmg}/${neutralDmg}`);

  // All 3 detonation paths propagate ownerId -> emit friendly_fire on co-present minion
  const addMinionAt = (w, x, y) => {
    const minion = w._createArcher(777, x, y, -1, { hp: 200, isBoss: false });
    w.archers.push(minion);
    return minion;
  };

  // Path 1: platform collision
  {
    const { w, boss } = setupWave25();
    const plat = (w.wavePlatforms || w.arena.platforms).find((p) => p.kind !== 'wall' && !p.isParapet);
    const minion = addMinionAt(w, plat.x, plat.y - 30);
    minion.hp = 200;
    w.apples = [{ id: 1, type: 'bomb', ownerId: boss.id, x: plat.x, y: plat.y, vx: 0, vy: 50, ay: 0, lr: 1 }];
    w.drainEvents();
    w._updatePickups(1 / 60);
    const ff = w.drainEvents().filter((e) => e.e === 'friendly_fire');
    assert.equal(ff.length, 1);
    assert.equal(ff[0].shooter, boss.id);
    assert.equal(ff[0].target, minion.id);
  }

  // Path 2: arrow detonation
  {
    const { w, p0, boss } = setupWave25();
    const minion = addMinionAt(w, 640, 260);
    minion.hp = 200;
    w.apples = [{ id: 2, type: 'bomb', ownerId: boss.id, x: 640, y: 260, vx: 0, vy: 0, ay: 0, lr: 1 }];
    w._spawnArrow(p0, 620, 260, 0, 14, 'default', false, { draw: 1, baseDamage: 26 });
    const ar = w.flyingArrows[0];
    ar.prevX = 620;
    ar.prevY = 260;
    globalThis.Matter.Body.setPosition(ar.body, { x: 660, y: 260 });
    w.drainEvents();
    w._updatePickups(1 / 60);
    const ff = w.drainEvents().filter((e) => e.e === 'friendly_fire');
    assert.equal(ff.length, 1);
    assert.equal(ff[0].shooter, boss.id);
    assert.equal(ff[0].target, minion.id);
  }

  // Path 3: laser beam detonation
  {
    const { w, p0, boss } = setupWave25();
    const minion = addMinionAt(w, 640, 260);
    minion.hp = 200;
    w.apples = [{ id: 3, type: 'bomb', ownerId: boss.id, x: 640, y: 260, vx: 0, vy: 0, ay: 0, lr: 1 }];
    w._spawnArrow(p0, 640, 260, 0, 10, 'laser', false, { draw: 1, baseDamage: 17 });
    const ar = w.flyingArrows[0];
    ar.spin = 0;
    ar.laserCooldown = 1; // focus on bomb detonation
    w.drainEvents();
    w._updateSpecialFlyingArrows(1 / 60);
    const ff = w.drainEvents().filter((e) => e.e === 'friendly_fire');
    assert.equal(ff.length, 1);
    assert.equal(ff[0].shooter, boss.id);
    assert.equal(ff[0].target, minion.id);
  }
});

test('deflected laser arrows burn original shooter and deflected arrows sweep into tower shield (#9)', () => {
  // Laser burn immunity before deflection, self-burn after deflection
  {
    const w = new PhysicsWorld({ mode: 'pvp', arenaIndex: 0 });
    const [p0] = w.archers;
    w._spawnArrow(p0, p0.parts.torso.position.x, p0.parts.torso.position.y, 0, 10, 'laser', false, { draw: 1, baseDamage: 17 });
    const ar = w.flyingArrows[0];
    ar.spin = 0;
    ar.laserCooldown = 0;
    w.drainEvents();
    w._updateSpecialFlyingArrows(1 / 60);
    assert.equal(p0.hp, 100);
    assert.equal(w.drainEvents().filter((e) => e.e === 'laser_burn').length, 0);

    w._markArrowDeflected(ar, 0, 0);
    ar.laserCooldown = 0;
    w._updateSpecialFlyingArrows(1 / 60);
    assert.ok(p0.hp < 100);
    assert.equal(w.drainEvents().filter((e) => e.e === 'laser_burn' && e.p === p0.id).length, 1);
  }

  // Deflected arrow sweeping back into Boss #2 Tower Shield after deflectCooldown <= 0 is intercepted
  {
    const w = new PhysicsWorld({ mode: 'solo', arenaIndex: 0 });
    w.jumpToWave(10);
    const boss = w.archers.find((a) => a.isBoss);
    const sh = w._shieldSegment(boss);
    const startHp = boss.shieldHp;
    w._spawnArrow(boss, sh.cx - 25, sh.cy, 0, 14, 'laser', false, { draw: 1, baseDamage: 17 });
    const ar = w.flyingArrows[0];
    w._markArrowDeflected(ar, 0, 0);
    ar.life = 0.2;
    ar.prevX = sh.cx - 25;
    ar.prevY = sh.cy;
    globalThis.Matter.Body.setPosition(ar.body, { x: sh.cx + 25, y: sh.cy });
    w._updateSpecialFlyingArrows(1 / 60);
    assert.ok(boss.shieldHp < startHp);
  }
});

test('GameRenderer caches bossHudBar offset and skips per-frame getBoundingClientRect during banner rendering (#11 lightweight)', () => {
  let hudRectCalls = 0;
  let canvasRectCalls = 0;
  let hudBottom = 160;
  let hudHidden = false;
  const hudEl = {
    classList: { contains: (c) => c === 'hidden' && hudHidden },
    getBoundingClientRect() { hudRectCalls += 1; return { bottom: hudBottom }; },
  };
  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === 'bossHudBar' ? hudEl : null) };
  try {
    const canvasStub = {
      width: 1280,
      height: 720,
      getContext: () => ({}),
      getBoundingClientRect() { canvasRectCalls += 1; return { left: 0, top: 10, width: 1280, height: 720 }; },
    };
    const r = new GameRenderer(canvasStub);
    r.applyEvents([{ e: 'boss_spawn', bossKey: 'pyro', name: '爆裂焰魔', sub: 'test', accent: '#f59e0b' }]);
    assert.equal(r.bossHudBottom, 150); // 160 - 10

    const callsAfterSpawn = hudRectCalls + canvasRectCalls;
    const translatedYs = [];
    const ctxStub = {
      save() {}, restore() {}, scale() {},
      translate(_x, y) { translatedYs.push(y); },
      getTransform: () => ({ d: 1, f: 0 }),
      beginPath() {}, arc() {}, fill() {}, clip() {}, stroke() {},
      drawImage() {}, strokeText() {}, fillText() {},
      set textAlign(_) {}, set globalAlpha(_) {}, set font(_) {},
      set strokeStyle(_) {}, set lineWidth(_) {}, set fillStyle(_) {},
      set shadowColor(_) {}, set shadowBlur(_) {},
    };
    r._drawTexts(ctxStub);
    r._drawTexts(ctxStub);
    r._drawTexts(ctxStub);
    assert.equal(hudRectCalls + canvasRectCalls, callsAfterSpawn);
    // Clamped below cached bossHudBottom (150 + 6 + 34 * pop >= 190 > 170)
    assert.ok(translatedYs.length === 3 && translatedYs.every((y) => y >= 190));

    // resize() refreshes cache when DOM bar height changes
    hudBottom = 180;
    r.resize();
    assert.equal(r.bossHudBottom, 170);
    hudHidden = true;
    r.refreshBossHudOffset(hudEl);
    assert.equal(r.bossHudBottom, null);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('NetworkManager grants a single wake-up grace window after background return without infinite renewal (#6)', () => {
  const setup = () => {
    const net = new NetworkManager();
    let now = 1000;
    net._now = () => now;
    const sent = [];
    const disconnects = [];
    const conn = new Connection();
    conn.send = (msg) => sent.push(msg);
    conn.open = true;
    net.onDisconnect = (info) => disconnects.push(info);
    net._bindConn(conn, net._sessionId, true);
    const setNow = (t) => { now = t; };
    return { net, conn, sent, disconnects, setNow };
  };

  // Scenario A: Wake at 14000 -> no immediate timeout at 14010; pong at 14200 clears grace & keeps alive
  {
    const a = setup();
    a.net._lastHeardAt = 1000;
    a.setNow(1000);
    assert.equal(a.net.handleVisibilityChange(true, 1000), false);
    a.sent.length = 0;

    a.setNow(14000);
    assert.equal(a.net.handleVisibilityChange(false, 14000), true);
    const wakePing = a.sent.find((m) => m.t === 'ping');
    assert.ok(wakePing);

    a.setNow(14010);
    a.net.tickLiveness(14010);
    assert.equal(a.net.connected, true);
    assert.equal(a.disconnects.length, 0);

    a.setNow(14200);
    a.conn.emit('data', { t: 'pong', sid: wakePing.sid, seq: wakePing.seq });
    assert.equal(a.net.connected, true);
    assert.equal(a.net.linkState, 'healthy');
    assert.equal(a.net.rttMs, 200);
    assert.equal(a.net._wakeGraceUntil, 0);
    assert.equal(a.net._wakeGraceUsed, false);

    a.setNow(16900);
    a.net.tickLiveness(16900);
    assert.equal(a.net.connected, true);
    a.net.destroy();
  }

  // Scenario B: No response after wake -> repeated visibility toggles cannot extend grace -> timeout at 16900
  {
    const b = setup();
    b.net._lastHeardAt = 1000;
    b.net.handleVisibilityChange(true, 1000);
    b.net.handleVisibilityChange(false, 14000);
    const graceUntil = b.net._wakeGraceUntil;
    assert.equal(graceUntil, 16800);

    b.net.tickLiveness(14010);
    assert.equal(b.net.connected, true);

    // Toggling hidden -> visible again without pong MUST NOT renew _wakeGraceUntil
    b.net.handleVisibilityChange(true, 15000);
    b.net.handleVisibilityChange(false, 15500);
    assert.equal(b.net._wakeGraceUntil, graceUntil);

    b.net.tickLiveness(16900);
    assert.equal(b.net.connected, false);
    assert.equal(b.disconnects.length, 1);
    assert.equal(b.disconnects[0].reason, 'timeout');
    assert.equal(b.net._wakeGraceUntil, 0);
    assert.equal(b.net._wasHidden, false);
    assert.equal(b.net._wakeGraceUsed, false);
    b.net.destroy();
  }

  // Scenario C: destroy() clears all wake-grace state cleanly
  {
    const c = setup();
    c.net._lastHeardAt = 1000;
    c.net.handleVisibilityChange(true, 1000);
    c.net.handleVisibilityChange(false, 14000);
    assert.ok(c.net._wakeGraceUntil > 0);
    c.net.destroy();
    assert.equal(c.net._wakeGraceUntil, 0);
    assert.equal(c.net._wasHidden, false);
    assert.equal(c.net._wakeGraceUsed, false);
  }
});
