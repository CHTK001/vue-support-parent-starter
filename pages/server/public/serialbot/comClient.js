/**
 * Serial service client (ComClient).
 *
 * <p>Thin front-end entry for the serial data plane. It owns no serial rules:
 * the server/proxy owns the port, session, log cursor, signals and approval.
 * This class only opens the WebSocket, sends bytes/control frames and emits
 * server events.</p>
 *
 * <p>Frame contract (same as /ws/ms/server/terminal/serial):</p>
 * <ul>
 *   <li>binary frame = raw serial bytes, both directions;</li>
 *   <li>text frame = JSON control (<code>c</code> is the command/event name).</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0
 */
export class ComClient {
  /**
   * @param {string} url WebSocket endpoint, e.g. ws://host:8082/ws/ms/server/com-proxy?nodeId=3
   * @param {{ protocols?: string | string[], WebSocketImpl?: typeof WebSocket, connectTimeoutMs?: number }} [options]
   */
  constructor(url, options = {}) {
    this.url = url;
    this.protocols = options.protocols;
    this.WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 5000;
    this.ws = null;
    this.state = 'closed';
    this.handlers = new Map();
  }

  /**
   * Opens the socket. Resolves after the WS handshake; rejects on error/close
   * before open or after the connect timeout.
   *
   * <p>状态语义（2026-12-12）：WS onopen 只代表传输建链，不代表串口已开。
   * {@code state} 只由服务端 {@code c:"state"} 帧驱动，onopen 不再伪造
   * {@code state:'open'}——否则 Obscura 的本地 WebSocket shim 会让上层假 Open。
   * 上层需要串口可用时必须等服务端 state=open，而不是等 connect() resolve。</p>
   *
   * @returns {Promise<void>}
   */
  connect() {
    if (!this.WebSocketImpl) {
      return Promise.reject(new Error('WebSocket is not available in this environment'));
    }
    if (this.ws && this.ws.readyState <= 1) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new this.WebSocketImpl(this.url, this.protocols);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* already closed */ }
        reject(new Error('websocket connect timeout'));
      }, this.connectTimeoutMs);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.state = 'connecting';
        this.emit('open', {});
        resolve();
      };
      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('websocket error'));
        }
        this.emit('error', { message: 'websocket error' });
      };
      ws.onclose = event => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`websocket closed (${event.code})`));
        }
        this.state = 'closed';
        this.emit('close', { code: event.code, reason: event.reason ?? '' });
        this.emit('state', { state: 'closed' });
      };
      ws.onmessage = event => {
        void this.onMessage(event);
      };
    });
  }

  /**
   * Handles one server frame.
   *
   * @param {MessageEvent} event
   */
  async onMessage(event) {
    const data = event.data;
    if (typeof data !== 'string') {
      const bytes = data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(await data.arrayBuffer());
      this.emit('data', bytes);
      return;
    }
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      // A plain text frame is still data from a non-conforming peer.
      this.emit('data', new TextEncoder().encode(data));
      return;
    }
    switch (message.c) {
      case 'state':
        this.state = message.state ?? this.state;
        this.emit('state', message);
        break;
      case 'signals':
        this.emit('signals', message);
        break;
      case 'error':
        this.emit('error', { code: message.code, message: message.msg ?? 'server error' });
        break;
      case 'log':
        this.emit('log', message);
        break;
      case 'approval':
        this.emit('approval', message);
        break;
      case 'approved':
        this.emit('approved', message);
        break;
      case 'ports':
        this.emit('ports', message);
        break;
      default:
        this.emit('control', message);
    }
  }

  /**
   * Subscribes to a client event.
   *
   * @param {'open'|'state'|'data'|'signals'|'error'|'log'|'approval'|'approved'|'control'|'close'} type
   * @param {(payload: any) => void} handler
   * @returns {() => void} unsubscribe
   */
  on(type, handler) {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  /**
   * Emits one event to its subscribers.
   *
   * @param {string} type
   * @param {any} payload
   */
  emit(type, payload) {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const handler of [...set]) {
      try { handler(payload); } catch (error) { console.error(error); }
    }
  }

  /**
   * Sends raw serial bytes.
   *
   * @param {Uint8Array|ArrayBuffer} bytes
   */
  write(bytes) {
    this.send(bytes);
  }

  // 连接回调组（与 Java ConnectorListener/DataListener 对齐）：
  // connect/disconnect/reconnect/connectError + data/state/signals/error/log/approval/approved/control/ports。
  onConnector(listener) {
    const map = {
      connected: 'open',
      connectFailed: 'error',
      disconnected: 'close',
      reconnecting: 'reconnecting',
    };
    const offs = Object.entries(map)
      .filter(([name]) => typeof listener?.[name] === 'function')
      .map(([name, type]) => this.on(type, listener[name]));
    return () => { for (const off of offs) off(); };
  }

  onData(listener) {
    const offs = [];
    const bind = (name, type) => {
      if (typeof listener?.[name] === 'function') offs.push(this.on(type, listener[name]));
    };
    bind('onData', 'data');
    bind('onState', 'state');
    bind('onSignals', 'signals');
    bind('onError', 'error');
    bind('onLog', 'log');
    bind('onApproval', 'approval');
    bind('onApproved', 'approved');
    bind('onControl', 'control');
    bind('onParams', 'params');
    bind('onPorts', 'ports');
    return () => { for (const off of offs) off(); };
  }

  /** @param {number} cols @param {number} rows */
  resize(cols, rows) {
    this.sendJson({ c: 'resize', cols, rows });
  }

  /** @param {{dtr?: boolean, rts?: boolean}} levels */
  setSignals(levels) {
    this.sendJson({ c: 'signals', ...levels });
  }

  /** @param {number} ms */
  sendBreak(ms = 250) {
    this.sendJson({ c: 'break', ms });
  }

  reopen() {
    this.sendJson({ c: 'reopen' });
  }

  /** @param {string} device 新设备名（如 COM5） */
  switchPort(device) {
    if (!device || !String(device).trim()) throw new Error('switchPort: device is required');
    this.sendJson({ c: 'switchPort', device: String(device).trim() });
  }

  /** @param {{baud?: number, dataBits?: number, stopBits?: number, parity?: number, flowControl?: number}} params */
  setParams(params = {}) {
    const payload = { c: 'setParams' };
    if (params.baud != null && params.baud > 0) payload.baud = params.baud;
    if (params.dataBits != null && params.dataBits > 0) payload.dataBits = params.dataBits;
    if (params.stopBits != null && params.stopBits >= 0) payload.stopBits = params.stopBits;
    if (params.parity != null && params.parity >= 0) payload.parity = params.parity;
    if (params.flowControl != null && params.flowControl >= 0) payload.flowControl = params.flowControl;
    this.sendJson(payload);
  }

  listPorts() {
    this.sendJson({ c: 'listPorts' });
  }

  release() {
    this.sendJson({ c: 'release' });
  }

  /** @param {number} id @param {'once'|'session'|'deny'} decision */
  approve(id, decision) {
    this.sendJson({ c: 'approve', id, decision });
  }

  /** @param {any} data */
  send(data) {
    if (!this.ws || this.ws.readyState !== 1) {
      throw new Error('serial socket is not open');
    }
    this.ws.send(data);
  }

  /** @param {object} message */
  sendJson(message) {
    this.send(JSON.stringify(message));
  }

  /** @param {number} [code] @param {string} [reason] */
  close(code = 1000, reason = '') {
    this.ws?.close(code, reason);
  }
}
