import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { NetworkManager } from '../games/ragdoll-archers/network.js';
import { PhysicsWorld } from '../games/ragdoll-archers/physics.js';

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
