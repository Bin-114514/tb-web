// PeerJS WebRTC room-code networking for host-authoritative 2P sync.

const PEER_PREFIX = 'tb-ragdoll-archer-';
const MAX_HOST_ATTEMPTS = 5;
const JOIN_TIMEOUT_MS = 10000;
const PING_INTERVAL_MS = 1000;
const STALL_THRESHOLD_MS = 3000;
const LIVENESS_TIMEOUT_MS = 12000;
const WAKE_GRACE_MS = 2800;
const HEARTBEAT_TICK_MS = 500;
const MAX_PENDING_PINGS = 8;
const PEER_OPTIONS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      {
        urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
        username: 'peerjs',
        credential: 'peerjsp',
      },
      { urls: 'stun:stun.miwifi.com:3478' },
      { urls: 'stun:stun.qq.com:3478' },
    ],
    sdpSemantics: 'unified-plan',
  },
};

function randomRoomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export class NetworkManager {
  constructor() {
    this.peer = null;
    this.conn = null;
    this.roomCode = '';
    this.isHost = false;
    this.connected = false;
    this.signalingState = 'idle';
    this.linkState = 'idle';
    this.rttMs = null;
    this.pingIntervalMs = PING_INTERVAL_MS;
    this.stallThresholdMs = STALL_THRESHOLD_MS;
    this.livenessTimeoutMs = LIVENESS_TIMEOUT_MS;
    this.wakeGraceMs = WAKE_GRACE_MS;
    this._sessionId = 0;
    this._sessionStarted = false;
    this._cancelPending = null;
    this._clearConnTimer = null;
    this._detachPc = null;
    this._terminateConn = null;
    this._heartbeatTimer = null;
    this._signalingReconnectTimer = null;
    this._pendingPings = new Map();
    this._pingSeq = 0;
    this._lastPingSentAt = -Infinity;
    this._lastHeardAt = 0;
    this._wasHidden = false;
    this._wakeGraceUntil = 0;
    this._wakeGraceUsed = false;
    this._now = () => (
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
    );
    this.onMessage = null;
    this.onConnected = null;
    this.onDisconnect = null;
    this.onSignalingStatus = null;
    this.onLinkStatus = null;
  }

  _emitSignaling(state, message = '', extra = {}) {
    this.signalingState = state;
    if (this.onSignalingStatus) {
      this.onSignalingStatus({ state, roomCode: this.roomCode, message, ...extra });
    }
  }

  _emitLinkStatus(extra = {}) {
    if (this.onLinkStatus) {
      this.onLinkStatus({
        state: this.linkState,
        rttMs: this.rttMs,
        connected: this.connected,
        ...extra,
      });
    }
  }

  _clearHeartbeat() {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
    this._pendingPings.clear();
    this._pingSeq = 0;
    this._lastPingSentAt = -Infinity;
    this._lastHeardAt = 0;
    this._wasHidden = false;
    this._wakeGraceUntil = 0;
    this._wakeGraceUsed = false;
  }

  _clearSignalingReconnect() {
    if (this._signalingReconnectTimer) {
      clearTimeout(this._signalingReconnectTimer);
      this._signalingReconnectTimer = null;
    }
  }

  _clearPcListeners() {
    if (this._detachPc) {
      const detach = this._detachPc;
      this._detachPc = null;
      detach();
    }
  }

  sendPingNow(now = this._now()) {
    if (!this.connected || !this.conn || !this.conn.open) return false;
    while (this._pendingPings.size >= MAX_PENDING_PINGS) {
      const oldestKey = this._pendingPings.keys().next().value;
      if (oldestKey === undefined) break;
      this._pendingPings.delete(oldestKey);
    }
    const seq = ++this._pingSeq;
    this._pendingPings.set(seq, now);
    this._lastPingSentAt = now;
    const ok = this.send({ t: 'ping', sid: this._sessionId, seq });
    if (!ok) {
      this._pendingPings.delete(seq);
    }
    return ok;
  }

  handleVisibilityChange(
    hidden = (typeof document !== 'undefined' && Boolean(document.hidden || document.visibilityState === 'hidden')),
    now = this._now(),
  ) {
    if (hidden) {
      if (this.connected && this.conn && this.conn.open) {
        this._wasHidden = true;
      }
      return false;
    }
    if (!this.connected || !this.conn || !this.conn.open) {
      this._wasHidden = false;
      this._wakeGraceUntil = 0;
      return false;
    }
    if (this._wasHidden && !this._wakeGraceUsed) {
      this._wasHidden = false;
      this._wakeGraceUsed = true;
      this._wakeGraceUntil = now + this.wakeGraceMs;
    } else {
      this._wasHidden = false;
    }
    return this.sendPingNow(now);
  }

  tickLiveness(now = this._now()) {
    if (!this.connected || !this.conn) return;
    if (!this.conn.open) {
      if (this._terminateConn) this._terminateConn('close');
      return;
    }
    for (const [seq, sentAt] of this._pendingPings) {
      if (now - sentAt > this.livenessTimeoutMs) {
        this._pendingPings.delete(seq);
      }
    }
    const inWakeGrace = this._wakeGraceUntil > 0 && now < this._wakeGraceUntil;
    if (this._wakeGraceUntil > 0 && now >= this._wakeGraceUntil) {
      this._wakeGraceUntil = 0;
    }
    if (now - this._lastHeardAt >= this.livenessTimeoutMs && !inWakeGrace) {
      if (this._terminateConn) this._terminateConn('timeout');
      return;
    }
    if (now - this._lastHeardAt >= this.stallThresholdMs && this.linkState !== 'stalled') {
      this.linkState = 'stalled';
      this.rttMs = null;
      this._emitLinkStatus();
    }
    if (now - this._lastPingSentAt >= this.pingIntervalMs) {
      this.sendPingNow(now);
    }
  }

  _requirePeer() {
    if (!window.Peer) {
      throw new Error('PeerJS 库未加载，请刷新页面重试。');
    }
  }

  hostRoom(onStatus) {
    this.destroy();
    this._requirePeer();
    const sessionId = ++this._sessionId;
    this.isHost = true;
    this._sessionStarted = false;
    this._emitSignaling('connecting', '正在创建房间...');

    return new Promise((resolve, reject) => {
      let attempts = 0;
      const timer = setTimeout(() => {
        finish(new Error('创建房间超时，请重试'));
        this.destroy();
      }, JOIN_TIMEOUT_MS);
      const finish = (err, code) => {
        clearTimeout(timer);
        this._cancelPending = null;
        if (err) reject(err);
        else resolve(code);
      };
      this._cancelPending = () => finish(new DOMException('已取消创建房间', 'AbortError'));

      const tryCreate = () => {
        if (sessionId !== this._sessionId) {
          finish(new DOMException('已取消创建房间', 'AbortError'));
          return;
        }
        attempts += 1;
        const code = randomRoomCode();
        const peer = new window.Peer(PEER_PREFIX + code, PEER_OPTIONS);
        this.peer = peer;
        let settled = false;

        const onError = (err) => {
          if (sessionId !== this._sessionId || this.peer !== peer) return;
          if (!settled) {
            if (err?.type === 'unavailable-id' && attempts < MAX_HOST_ATTEMPTS) {
              settled = true;
              try { peer.destroy(); } catch {}
              if (this.peer === peer) this.peer = null;
              if (onStatus) onStatus(`房间码冲突，正在重试 (${attempts}/${MAX_HOST_ATTEMPTS})...`);
              tryCreate();
              return;
            }
            settled = true;
            finish(err || new Error('创建房间失败'));
            this.destroy();
            return;
          }
          if (!this._sessionStarted) {
            const msg = '信令连接异常，请等待恢复或重新创建房间';
            if (onStatus) onStatus(msg);
            this._emitSignaling('offline', msg, { errorType: err?.type || '' });
          }
        };

        peer.on('open', () => {
          if (sessionId !== this._sessionId || this.peer !== peer) return;
          if (!settled) {
            settled = true;
            this.roomCode = code;
            this._clearSignalingReconnect();
            if (onStatus) onStatus('等待对手加入...');
            this._emitSignaling('online', '等待对手加入...', { recovered: false });
            finish(null, code);
          } else if (!this._sessionStarted) {
            this._clearSignalingReconnect();
            const msg = '信令连接已恢复，继续等待对手加入...';
            if (onStatus) onStatus(msg);
            this._emitSignaling('online', msg, { recovered: true });
          }
        });

        peer.on('disconnected', () => {
          if (!settled || sessionId !== this._sessionId || this.peer !== peer || this._sessionStarted) return;
          const msg = '信令服务暂时离线，对手暂无法加入（等待重连或可重新创建房间）';
          if (onStatus) onStatus(msg);
          this._emitSignaling('offline', msg);
          if (typeof peer.reconnect === 'function' && !peer.destroyed && !this._signalingReconnectTimer) {
            this._signalingReconnectTimer = setTimeout(() => {
              this._signalingReconnectTimer = null;
              if (
                sessionId !== this._sessionId
                || this.peer !== peer
                || this._sessionStarted
                || peer.destroyed
                || this.signalingState !== 'offline'
              ) {
                return;
              }
              try { peer.reconnect(); } catch {}
            }, 2000);
            this._signalingReconnectTimer?.unref?.();
          }
        });

        peer.on('close', () => {
          if (!settled || sessionId !== this._sessionId || this.peer !== peer || this._sessionStarted) return;
          this._clearSignalingReconnect();
          this.roomCode = '';
          const msg = '信令通道已关闭，请重新创建房间或取消返回';
          if (onStatus) onStatus(msg);
          this._emitSignaling('closed', msg);
        });

        peer.on('connection', (conn) => {
          if (sessionId !== this._sessionId || this.peer !== peer) {
            try { conn.close(); } catch {}
            return;
          }
          if (this.conn || this._sessionStarted) {
            try { conn.close(); } catch {}
            return;
          }
          this._bindConn(conn, sessionId, false);
        });

        peer.on('error', onError);
      };

      try {
        tryCreate();
      } catch (err) {
        finish(err);
        this.destroy();
      }
    });
  }

  joinRoom(rawCode) {
    this.destroy();
    this._requirePeer();
    const code = String(rawCode || '').trim();
    if (!/^\d{4}$/.test(code)) {
      return Promise.reject(new Error('请输入 4 位数字房间码'));
    }

    const sessionId = ++this._sessionId;
    this.isHost = false;
    this.roomCode = code;

    return new Promise((resolve, reject) => {
      const peer = new window.Peer(PEER_OPTIONS);
      this.peer = peer;
      let settled = false;

      const timer = setTimeout(() => {
        if (settled || sessionId !== this._sessionId) return;
        settled = true;
        this._cancelPending = null;
        this.destroy();
        reject(new Error('连接超时，请确认房主已开房且房间码正确'));
      }, JOIN_TIMEOUT_MS);

      this._cancelPending = () => {
        settled = true;
        clearTimeout(timer);
        reject(new DOMException('已取消加入房间', 'AbortError'));
      };

      const finishErr = (err) => {
        if (settled || sessionId !== this._sessionId) return;
        settled = true;
        clearTimeout(timer);
        this._cancelPending = null;
        this.destroy();
        const msg = err?.type === 'peer-unavailable'
          ? '未找到该房间，请核对 4 位房间码'
          : err?.message || '连接失败';
        reject(new Error(msg));
      };

      peer.on('open', () => {
        if (settled || sessionId !== this._sessionId) return;
        const conn = peer.connect(PEER_PREFIX + code, {
          serialization: 'json',
          reliable: true,
        });
        this.conn = conn;

        conn.on('open', () => {
          if (settled || sessionId !== this._sessionId) return;
          settled = true;
          clearTimeout(timer);
          this._cancelPending = null;
          this._bindConn(conn, sessionId, true);
          resolve(code);
        });

        conn.on('error', finishErr);
        conn.on('close', () => finishErr(new Error('连接已关闭')));
      });

      peer.on('error', finishErr);
    });
  }

  _bindConn(conn, sessionId, alreadyOpen = false) {
    if (this._clearConnTimer) this._clearConnTimer();
    this._clearPcListeners();
    this._clearHeartbeat();
    this.conn = conn;
    this.connected = false;
    this.rttMs = null;
    let disconnectFired = false;
    let timer = null;
    const pc = conn?.peerConnection;
    const onPcState = () => {
      const state = pc?.connectionState;
      const iceState = pc?.iceConnectionState;
      if (state === 'failed' || state === 'closed' || iceState === 'failed' || iceState === 'closed') {
        terminate('close');
      }
    };
    const detachPc = () => {
      if (pc && typeof pc.removeEventListener === 'function') {
        pc.removeEventListener('connectionstatechange', onPcState);
        pc.removeEventListener('iceconnectionstatechange', onPcState);
      }
    };
    const clearTimer = () => {
      clearTimeout(timer);
      if (this._clearConnTimer === clearTimer) this._clearConnTimer = null;
    };
    this._clearConnTimer = clearTimer;

    const markOpen = () => {
      if (sessionId !== this._sessionId || this.conn !== conn || this.connected) return;
      clearTimer();
      this._sessionStarted = true;
      this._clearSignalingReconnect();
      const now = this._now();
      this._clearHeartbeat();
      this._wasHidden = typeof document !== 'undefined' && Boolean(document.hidden || document.visibilityState === 'hidden');
      this._lastHeardAt = now;
      this.rttMs = null;
      this.connected = true;
      this.linkState = 'healthy';
      if (pc && typeof pc.addEventListener === 'function') {
        pc.addEventListener('connectionstatechange', onPcState);
        pc.addEventListener('iceconnectionstatechange', onPcState);
        this._detachPc = detachPc;
      }
      this._heartbeatTimer = setInterval(() => this.tickLiveness(), HEARTBEAT_TICK_MS);
      this._heartbeatTimer?.unref?.();
      this.sendPingNow(now);
      this._emitLinkStatus();
      if (this.onConnected) this.onConnected();
    };

    const handleDisconnect = (reason = 'close') => {
      if (disconnectFired || sessionId !== this._sessionId || this.conn !== conn) return;
      disconnectFired = true;
      clearTimer();
      this._clearPcListeners();
      this._clearHeartbeat();
      if (this._terminateConn === terminate) this._terminateConn = null;
      const wasConnected = this.connected;
      this.connected = false;
      this.conn = null;
      this.rttMs = null;
      if (wasConnected) {
        this.linkState = 'disconnected';
        this._emitLinkStatus({ reason });
        if (this.onDisconnect) this.onDisconnect({ reason });
      }
    };

    const terminate = (reason = 'close') => {
      handleDisconnect(reason);
      try { conn.close(); } catch {}
    };
    this._terminateConn = terminate;

    // Install all listeners before onConnected can synchronously send a message.
    conn.on('data', (data) => {
      if (sessionId !== this._sessionId || this.conn !== conn || !this.connected) return;
      const now = this._now();
      if (data && typeof data === 'object' && data.t === 'ping') {
        if (!Number.isInteger(data.seq) || (typeof data.sid !== 'number' && typeof data.sid !== 'string')) {
          return;
        }
        this.send({ t: 'pong', sid: data.sid, seq: data.seq });
        return;
      }
      if (data && typeof data === 'object' && data.t === 'pong') {
        if (data.sid !== sessionId || !Number.isInteger(data.seq) || !this._pendingPings.has(data.seq)) {
          return;
        }
        const sentAt = this._pendingPings.get(data.seq);
        for (const pendingSeq of this._pendingPings.keys()) {
          if (pendingSeq <= data.seq) this._pendingPings.delete(pendingSeq);
        }
        const elapsed = now - sentAt;
        if (!Number.isFinite(elapsed) || elapsed < 0) return;
        this.rttMs = Math.round(elapsed);
        this._lastHeardAt = now;
        this._wakeGraceUntil = 0;
        this._wakeGraceUsed = false;
        this.linkState = 'healthy';
        this._emitLinkStatus();
        return;
      }
      if (this.onMessage) this.onMessage(data);
    });
    conn.on('close', () => handleDisconnect('close'));
    conn.on('error', () => {
      terminate('close');
    });
    if (alreadyOpen) {
      markOpen();
    } else {
      conn.on('open', markOpen);
      timer = setTimeout(() => {
        terminate('timeout');
      }, JOIN_TIMEOUT_MS);
    }
  }

  sendInput({ crouch = false, aim = false, ang = 0, pwr = 0, slot = 0 } = {}) {
    return this.send({
      t: 'in',
      crouch: Boolean(crouch),
      aim: Boolean(aim),
      ang,
      pwr,
      slot,
    });
  }

  sendShopBuy(item) {
    return this.send({ t: 'shop_buy', item });
  }

  sendShopRepair(item = 'chestplate') {
    return this.send({ t: 'shop_repair', item });
  }

  sendShopReady() {
    return this.send({ t: 'shop_ready' });
  }

  send(payload) {
    if (!this.conn || !this.conn.open) return false;
    try {
      this.conn.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  destroy() {
    this._sessionId += 1;
    this._sessionStarted = false;
    this._clearSignalingReconnect();
    this._clearPcListeners();
    this._clearHeartbeat();
    this._terminateConn = null;
    const cancelPending = this._cancelPending;
    this._cancelPending = null;
    if (cancelPending) cancelPending();
    if (this._clearConnTimer) this._clearConnTimer();
    this.connected = false;
    this.rttMs = null;
    this.linkState = 'idle';
    this.signalingState = 'idle';
    this.roomCode = '';
    if (this.conn) {
      try { this.conn.close(); } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
  }
}
