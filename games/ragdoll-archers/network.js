// PeerJS WebRTC room-code networking for host-authoritative 2P sync.

const PEER_PREFIX = 'tb-ragdoll-archer-';
const MAX_HOST_ATTEMPTS = 5;
const JOIN_TIMEOUT_MS = 10000;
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
    this._sessionId = 0;
    this._cancelPending = null;
    this._clearConnTimer = null;
    this.onMessage = null;
    this.onConnected = null;
    this.onDisconnect = null;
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
          if (settled || sessionId !== this._sessionId) return;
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
        };

        peer.on('open', () => {
          if (settled || sessionId !== this._sessionId) return;
          settled = true;
          this.roomCode = code;
          if (onStatus) onStatus('等待对手加入...');
          finish(null, code);
        });

        peer.on('connection', (conn) => {
          if (sessionId !== this._sessionId || this.peer !== peer) {
            try { conn.close(); } catch {}
            return;
          }
          if (this.conn) {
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
    this.conn = conn;
    this.connected = false;
    let disconnectFired = false;
    let timer = null;
    const clearTimer = () => {
      clearTimeout(timer);
      if (this._clearConnTimer === clearTimer) this._clearConnTimer = null;
    };
    this._clearConnTimer = clearTimer;

    const markOpen = () => {
      if (sessionId !== this._sessionId || this.conn !== conn || this.connected) return;
      clearTimer();
      this.connected = true;
      if (this.onConnected) this.onConnected();
    };

    const handleDisconnect = () => {
      if (disconnectFired || sessionId !== this._sessionId || this.conn !== conn) return;
      disconnectFired = true;
      clearTimer();
      const wasConnected = this.connected;
      this.connected = false;
      this.conn = null;
      if (wasConnected && this.onDisconnect) this.onDisconnect();
    };

    // Install all listeners before onConnected can synchronously send a message.
    conn.on('data', (data) => {
      if (sessionId !== this._sessionId || this.conn !== conn || !this.connected) return;
      if (this.onMessage) this.onMessage(data);
    });
    conn.on('close', handleDisconnect);
    conn.on('error', () => {
      handleDisconnect();
      try { conn.close(); } catch {}
    });
    if (alreadyOpen) {
      markOpen();
    } else {
      conn.on('open', markOpen);
      timer = setTimeout(() => {
        handleDisconnect();
        try { conn.close(); } catch {}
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
    const cancelPending = this._cancelPending;
    this._cancelPending = null;
    if (cancelPending) cancelPending();
    if (this._clearConnTimer) this._clearConnTimer();
    this.connected = false;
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
