/**
 * Socket.IO 协议实现
 * 基于 socket.io-client，支持自动连接/重连与统一消息解析
 *
 * 用法：
 *   const io = createSocketIOService({ urls: [...], context: "/socket.io" });
 *   io.on("message", (data) => ...);
 */
import { ref } from "vue";
import type { Socket } from "socket.io-client";
import { log } from "@repo/utils";
import {
  getSocketToken,
  matchesSocketListenOptions,
  parseSocketMessage,
} from "./socketUtils";
import { createUrlSelector } from "./urlSelector";
import type {
  SocketTemplate,
  SocketTemplateListenOptions,
  WsMessage,
} from "./socketTemplate";

/** Socket.IO 配置 */
export interface SocketIOConfig {
  urls: string[];
  context?: string;
  query?: Record<string, string>;
  transports?: string[];
  autoConnect?: boolean;
  reconnection?: boolean;
  reconnectionAttempts?: number;
  reconnectionDelay?: number;
  /** 是否携带同源/跨源 Cookie（用于服务端 Cookie 鉴权），默认 true */
  withCredentials?: boolean;
  /** 失败地址黑名单缓存时长（毫秒），默认 60_000 */
  blacklistTtlMs?: number;
}

/**
 * 清除服务端握手响应（Set-Cookie）种下的陈旧会话 cookie。
 *
 * netty-socketio 的 AuthorizeHandler 在 randomSession=false（默认）时会直接取
 * 请求里的 io cookie 值作为新会话 id。浏览器把上一次握手的 io=<sid> 存在源上，
 * 之后任何新建的 socket.io 客户端握手都会带着它「复用」该会话。旧实例被
 * disconnect 后，netty 侧会话与通道仍是僵尸态（releasePollingChannel 只解绑
 * channel、不删 ClientHead，pingTimeout 到期前会话一直可查），新实例复用僵尸
 * 会话后 CONNECT_ACK 永远投递不到，表现为 connect 事件永不触发、全部订阅静默
 * ——监控页数值冻结的根因。每次新建连接前清掉该 cookie，强制服务端签发全新会话。
 */
function clearSocketSessionCookie(): void {
  if (typeof document === "undefined") {
    return;
  }
  const expired = "expires=Thu, 01 Jan 1970 00:00:00 GMT";
  // Set-Cookie 未带 Path 时默认路径为请求 URI 目录（/socket.io），多写几个路径兜底
  for (const path of ["/socket.io", "/socket.io/", "/"]) {
    document.cookie = `io=; path=${path}; ${expired}`;
  }
}

/**
 * socket.io-client 按需动态加载。
 *
 * 该包体积大，而并非每个宿主都启用 socket（socket.enable=false 或协议配成
 * sse / websocket 的应用完全用不到）。静态 import 会把它无条件打进每个宿主入口；
 * 改为首次真正建连时才 import()，未启用 socket 的宿主首包不再携带该包。
 * 加载失败时清空缓存 promise，由看门狗下一轮 connect() 重新拉取。
 */
type IoFactory = typeof import("socket.io-client").io;
let ioFactoryPromise: Promise<IoFactory> | null = null;

function loadSocketIOClient(): Promise<IoFactory> {
  if (!ioFactoryPromise) {
    ioFactoryPromise = import("socket.io-client")
      .then((mod) => mod.io)
      .catch((error: unknown) => {
        ioFactoryPromise = null;
        throw error;
      });
  }
  return ioFactoryPromise;
}

/**
 * 创建 Socket.IO 服务
 *
 * @param config 配置
 * @returns SocketTemplate 实例
 */
export function createSocketIOService(config: SocketIOConfig): SocketTemplate {
  const isConnected = ref(false);
  let socketInstance: Socket | null = null;
  const eventListeners = new Map<string, Set<(data: unknown) => void>>();
  /** socket.io-client 动态加载 / 建连在途标记：看门狗与多个订阅方同时触发时只走一次 */
  let connecting = false;
  /** 使断开/重建前启动的动态加载回调失效，避免旧地址抢先复活。 */
  let connectionGeneration = 0;
  /** 主动断开后置位：阻止在途的异步加载回调复活连接 */
  let closed = false;
  const autoConnect = config.autoConnect ?? true;
  /** 多地址负载均衡 / 失败降级选择器 */
  const selector = createUrlSelector({
    urls: config.urls,
    blacklistTtlMs: config.blacklistTtlMs,
  });
  // 默认先 polling 建连再升级 websocket：纯 websocket 在代理/停机场景下可能一直握手失败，
  // polling 能保证连接建立（socket.io 会在可用时自动升级到 websocket），兼顾可靠与实时性。
  const transports =
    config.transports && config.transports.length > 0
      ? config.transports
      : ["polling", "websocket"];

  /** 看门狗定时器：长时间未连接时强制重建，避免库自身重连卡死导致永久失联 */
  let watchdog: ReturnType<typeof setInterval> | null = null;
  /** 连续未连接起始时间戳，0 表示当前已连 */
  let downSince = 0;

  const connect = () => {
    closed = false;
    if (socketInstance?.connected) {
      return;
    }

    if (socketInstance) {
      if (refreshCredentials(socketInstance)) {
        socketInstance.connect();
      }
      return;
    }

    // 动态加载 / 建连已在途中：不重复触发（加载完成后由 openConnection 接手）
    if (connecting) {
      return;
    }

    // 未登录时不要创建连接：此时 token 为空，服务端会拒绝握手，
    // 并产生持续 xhr poll error。登录后 token provider 已有值，
    // 看门狗会再次调用 connect()，用新 token 建立连接。
    startWatchdog();
    const token = getSocketToken();
    if (!token) {
      if (!downSince) {
        downSince = Date.now();
      }
      return;
    }
    const url = selector.next();
    if (!url) {
      log.warn("[Socket.IO] 无可用的连接地址");
      return;
    }

    // 新建连接前清掉陈旧会话 cookie：netty 会用 io cookie 复用上一个已被
    // disconnect 的僵尸会话，导致新实例永远收不到 CONNECT_ACK（详见
    // clearSocketSessionCookie 注释）
    clearSocketSessionCookie();
    const generation = ++connectionGeneration;
    connecting = true;

    // socket.io-client 动态加载：首次真正建连时才拉取（见 loadSocketIOClient 注释）。
    // on() 登记的监听由 eventListeners 保存；实例就绪或强制重建后统一补挂。
    void loadSocketIOClient()
      .then((io) => {
        if (generation === connectionGeneration) {
          connecting = false;
        }
        // 加载期间可能已被 disconnect / forceRebuild 处理：不要用旧地址复活连接
        if (generation !== connectionGeneration || closed || socketInstance) {
          return;
        }
        const latestToken = getSocketToken();
        if (!latestToken) {
          return;
        }
        openConnection(io, url, latestToken, generation);
      })
      .catch((error: unknown) => {
        if (generation !== connectionGeneration) {
          return;
        }
        connecting = false;
        // 加载失败：降级该地址，交给看门狗下一轮重试（loadSocketIOClient 已清缓存）
        selector.markFailure(url);
        log.error(`[Socket.IO] 客户端加载失败 ${url}:`, error);
      });
  };

  /**
   * 用已加载的 io 工厂在指定地址上建连并挂接内部事件。
   *
   * @param io socket.io-client 的 io 工厂（动态加载产物）
   * @param url 本次连接的目标地址
   * @param token 握手鉴权令牌（通过消息头与查询参数传递）
   * @param generation 本次连接代次
   */
  function openConnection(
    io: IoFactory,
    url: string,
    token: string,
    generation: number,
  ): void {
    const socket = io(url, {
      path: config.context || "/socket.io",
      // 每个服务实例独占 Manager，避免 Socket.IO 的全局 multiplex 缓存复用旧 query/header
      // （其中可能含上一个登录用户的令牌）发起首次握手。
      forceNew: true,
      transports,
      autoConnect,
      reconnection: config.reconnection ?? true,
      reconnectionAttempts: config.reconnectionAttempts ?? Infinity,
      reconnectionDelay: config.reconnectionDelay ?? 1000,
      reconnectionDelayMax: 5000,
      timeout: 8000,
      // extraHeaders 只在 polling 传输的 HTTP 握手里发送；浏览器的纯 WebSocket
      // 握手不能自定义头，因此同时把令牌放进握手 query。服务端在握手阶段同时
      // 接受 x-oauth-token / token / access_token，保证 transports=["websocket"]
      // 时也能完成鉴权。
      extraHeaders: {
        "x-oauth-token": token,
      },
      withCredentials: config.withCredentials ?? true,
      query: {
        ...config.query,
        "x-oauth-token": token,
      },
    });
    socketInstance = socket;
    const isCurrentConnection = () =>
      generation === connectionGeneration && socketInstance === socket && !closed;

    socket.on("connect", () => {
      if (!isCurrentConnection()) return;
      isConnected.value = true;
      downSince = 0;
      // 连接成功：恢复该地址健康状态
      selector.markSuccess(url);
    });

    socket.on("disconnect", () => {
      if (!isCurrentConnection()) return;
      isConnected.value = false;
      if (!downSince) downSince = Date.now();
    });

    // 重连次数耗尽（理论上 Infinity 不触发，兜底）：强制整体重建
    socket.io.on("reconnect_failed", () => {
      if (!isCurrentConnection()) return;
      forceRebuild("reconnect_failed");
    });

    // 令牌可能在首次连接后刷新；socket.io 的重连默认复用旧 options，
    // 这里在每次重连尝试前同步 header/query，避免旧令牌导致握手持续失败。
    socket.io.on("reconnect_attempt", () => {
      if (!isCurrentConnection()) return;
      if (!refreshCredentials(socket)) {
        socket.disconnect();
      }
    });

    socket.on("connect_error", (error) => {
      if (!isCurrentConnection()) return;
      log.error(`[Socket.IO] 连接错误 ${url}:`, error);
      // 连接失败：降级该地址（进入黑名单）
      selector.markFailure(url);
      if (selector.availableCount() > 0) {
        // 多地址且仍有健康地址：销毁当前连接，重建到下一地址
        if (socketInstance === socket) {
          socketInstance = null;
          isConnected.value = false;
          socket.removeAllListeners();
          socket.disconnect();
        }
        connect();
      }
      // 单地址（或全部地址都在黑名单）：不销毁，交给 socket.io 自身 reconnection
      // 持续重试，后端恢复 / 黑名单到期后自动连上，避免永久失联。
    });

    // message 事件分发（必须在 socketInstance 创建后注册）
    socket.on("message", (raw: unknown) => {
      if (!isCurrentConnection()) return;
      try {
        const parsed = parseSocketMessage(raw);
        const msg = (
          typeof parsed === "string" ? JSON.parse(parsed) : parsed
        ) as WsMessage;
        if (!msg?.module || !msg?.event) return;
        const key = `${msg.module}_${msg.event}`;
        subscribeHandlers.get(key)?.forEach((h) => {
          try {
            h(msg);
          } catch {
            /* 忽略单个订阅者异常 */
          }
        });
      } catch {
        /* 忽略解析异常 */
      }
    });

    // 补挂所有 on() 监听；强制重建/重新登录创建新 socket 后业务监听仍有效。
    for (const [event, callbacks] of eventListeners) {
      for (const callback of callbacks) {
        socket.on(event, callback);
      }
    }

    if (!autoConnect) {
      socket.connect();
    }
    startWatchdog();
  }

  /** 手动与自动重连共用当前登录凭据；令牌已清除时不再发送旧凭据。 */
  function refreshCredentials(socket: Socket): boolean {
    const token = getSocketToken();
    if (!token) {
      return false;
    }
    const options = socket.io.opts as {
      extraHeaders?: Record<string, string>;
      query?: Record<string, string>;
    };
    options.extraHeaders = {
      ...options.extraHeaders,
      "x-oauth-token": token,
    };
    options.query = {
      ...config.query,
      "x-oauth-token": token,
    };
    return true;
  }

  /**
   * 彻底拆除当前连接并整体重建（看门狗 / 重连失败兜底）。
   *
   * @param reason 触发原因，用于日志
   */
  function forceRebuild(reason: string): void {
    log.warn(`[Socket.IO] 强制重建连接（${reason}）`);
    connectionGeneration += 1;
    connecting = false;
    try {
      socketInstance?.removeAllListeners();
      socketInstance?.disconnect();
    } catch {
      /* 忽略拆除异常 */
    }
    socketInstance = null;
    isConnected.value = false;
    downSince = Date.now();
    connect();
  }

  /**
   * 启动连接看门狗：未连接超过 20s 则强制重建，从未建连时主动发起。
   */
  function startWatchdog(): void {
    if (watchdog) {
      return;
    }
    watchdog = setInterval(() => {
      if (isConnected.value) {
        downSince = 0;
        return;
      }
      if (!socketInstance) {
        if (!downSince) downSince = Date.now();
        connect();
      }
      if (!downSince) downSince = Date.now();
      if (Date.now() - downSince > 20000) {
        forceRebuild("watchdog-timeout");
      }
    }, 5000);
  }

  /** 停止看门狗（主动关闭时） */
  function stopWatchdog(): void {
    if (watchdog) {
      clearInterval(watchdog);
      watchdog = null;
    }
  }

  const disconnect = () => {
    closed = true;
    connectionGeneration += 1;
    connecting = false;
    stopWatchdog();
    if (socketInstance) {
      const socket = socketInstance;
      socketInstance = null;
      isConnected.value = false;
      downSince = 0;
      socket.removeAllListeners();
      socket.disconnect();
    }
    // eventListeners 保留至 close()，供后续显式 connect() 或看门狗重建时恢复。
    // 主动拆除时同步清掉会话 cookie，避免后续新建连接复用僵尸会话
    clearSocketSessionCookie();
  };

  const on = (
    event: string,
    callback: (data: unknown) => void,
    options?: SocketTemplateListenOptions,
  ) => {
    if (!socketInstance) {
      connect();
    }

    const wrappedCallback = (rawData: unknown) => {
      const data = parseSocketMessage(rawData);
      if (!matchesSocketListenOptions(data, options, rawData)) {
        return;
      }
      callback(data);
    };

    if (!eventListeners.has(event)) {
      eventListeners.set(event, new Set());
    }
    eventListeners.get(event)!.add(wrappedCallback);

    if (socketInstance) {
      socketInstance.on(event, wrappedCallback);
    }
  };

  const off = (event: string) => {
    const callbacks = eventListeners.get(event);
    if (socketInstance && callbacks) {
      // 仅移除本服务登记的 on() 回调，保留 message 的内部分发器供 subscribe() 使用。
      for (const callback of callbacks) {
        socketInstance.off(event, callback);
      }
    }
    eventListeners.delete(event);
  };

  const emit = (event: string, data?: unknown) => {
    if (!socketInstance) {
      connect();
    }

    if (socketInstance?.connected) {
      socketInstance.emit(event, data);
      return;
    }

    log.warn("[Socket.IO] 未连接，无法发送消息");
  };

  const close = () => {
    stopWatchdog();
    disconnect();
    eventListeners.clear();
    subscribeHandlers.clear();
  };

  const subscribeHandlers = new Map<string, Set<(msg: WsMessage) => void>>();

  const subscribe = (
    module: string,
    event: string,
    handler: (msg: WsMessage) => void,
  ): (() => void) => {
    if (!socketInstance) {
      connect();
    }
    const key = `${module}_${event}`;
    if (!subscribeHandlers.has(key)) subscribeHandlers.set(key, new Set());
    subscribeHandlers.get(key)!.add(handler);
    return () => subscribeHandlers.get(key)?.delete(handler);
  };

  // autoConnect=true：创建服务即发起首次连接（io 实例在 connect() 内才创建，
  // 不主动调用则只能等 on/subscribe 懒触发，导致页面加载后长时间未连接）
  if (autoConnect) {
    connect();
  }

  return {
    protocol: "socketio",
    get socket() {
      return socketInstance;
    },
    get isConnected() {
      return isConnected.value;
    },
    get connected() {
      return isConnected;
    },
    connect,
    disconnect,
    on,
    off,
    emit,
    close,
    subscribe,
  };
}
