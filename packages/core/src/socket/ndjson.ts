/**
 * NDJSON（Newline-Delimited JSON，别名 jsonl）协议实现
 *
 * 基于 fetch + ReadableStream：POST 建立长连接，服务端以
 * {@code application/x-ndjson} 推送「每行一个 JSON 帧」：
 * {@code {"event":"..","data":..}}，帧间以换行分隔；空行与
 * {@code {"event":"ping"}} 为心跳，不分发给业务监听器。
 *
 * 注意：与 SSE 一样为单向通信（服务端→客户端），emit 仅打印警告。
 *
 * 用法：
 *   const ndjson = createNdjsonService({ urls: [...], path: "/ndjson/connect" });
 *   ndjson.on("message", (data) => ...);
 */
import { ref } from "vue";
import { firstPartyHeaders, log } from "@repo/utils";
import {
  buildAuthUrl,
  computeReconnectDelay,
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

/** NDJSON 帧结构（每行一个 JSON） */
interface NdjsonFrame {
  event?: string;
  data?: unknown;
  [key: string]: unknown;
}

/** NDJSON 配置接口 */
export interface NdjsonConfig {
  /** NDJSON 服务器地址列表 */
  urls: string[];
  /** NDJSON 连接路径，默认 /ndjson/connect */
  path?: string;
  /** 查询参数 */
  query?: Record<string, string>;
  /** 客户端ID（可选） */
  clientId?: string;
  /**
   * 连接方法，默认 POST。
   *
   * <p>POST 可把 token 放请求头（`x-oauth-token` / `Authorization`），
   * 不把令牌写进 URL；仅在对接只认 GET 的旧服务时才显式改回 GET。</p>
   */
  method?: "GET" | "POST";
  /**
   * 自动连接，默认 true。
   *
   * <p>与 SSE 对齐：只有拿到 token 时才自动连，避免登录页在未登录状态
   * 先打一条 401；没有 token 的公开 NDJSON 仍可通过
   * {@link SocketTemplate.subscribe} 懒连接。</p>
   */
  autoConnect?: boolean;
  /** 自动重连，默认 true */
  reconnection?: boolean;
  /** 重连基础延迟（毫秒），默认 3000；第 n 次重连按指数退避 ×2^(n-1) */
  reconnectionDelay?: number;
  /** 重连延迟上限（毫秒），指数退避封顶值，默认 30_000 */
  reconnectionDelayMax?: number;
  /** 重连抖动系数 0~1，默认 0.5；实际延迟在退避值 ×[1-j, 1+j] 内随机，避免惊群 */
  reconnectionJitter?: number;
  /** 最大重连次数，默认 5 */
  reconnectionAttempts?: number;
  /** 失败地址黑名单缓存时长（毫秒），默认 60_000 */
  blacklistTtlMs?: number;
  /**
   * 无入站帧看门狗超时（毫秒），默认 0 = 关闭。
   *
   * <p>NDJSON 为服务端单向推送：当 TCP 半开（如网关/代理未把对端断连传播给
   * 浏览器）时，客户端会永久阻塞在 read() 上，isConnected 不翻转也不会重连。
   * 开启后，超过该时长未收到任何入站帧（含心跳 ping）即判定连接已死亡，
   * 主动取消当前流，走既有 close → 重连调度恢复。服务端 NDJSON 心跳默认
   * 15s 一帧，该值必须大于服务端心跳间隔（建议 ≥ 2 倍）。</p>
   */
  heartbeatTimeout?: number;
}

/**
 * 创建 NDJSON 服务
 *
 * @param config NDJSON 配置
 * @returns SocketTemplate 实例
 */
export function createNdjsonService(config: NdjsonConfig): SocketTemplate {
  let abortController: AbortController | null = null;
  const isConnected = ref(false);
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  let reconnectAttempts = 0;
  /** 待执行的重连定时器（手动断开时清除，避免悬挂回调） */
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  /** 入站帧看门狗定时器（heartbeatTimeout 开启时随流启停） */
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  /** 当前流的读取器（看门狗判死时 cancel 之，使挂起的 read() 以 done 返回） */
  let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  /** 最近一次收到入站数据的时间戳（毫秒） */
  let lastActivityAt = 0;
  const maxReconnectAttempts = config.reconnectionAttempts ?? 5;
  /** 连接方法：默认 POST，token 走请求头而不是 URL */
  const method = config.method ?? "POST";
  /** 多地址负载均衡 / 失败降级选择器 */
  const selector = createUrlSelector({
    urls: config.urls,
    blacklistTtlMs: config.blacklistTtlMs,
  });

  const buildUrl = (): { url: string; baseUrlRaw: string } => {
    const token = getSocketToken();
    const baseUrlRaw = selector.next();
    if (!baseUrlRaw) return { url: "", baseUrlRaw: "" };
    let baseUrl = baseUrlRaw;

    baseUrl = baseUrl.replace(/\/$/, "") + (config.path || "/ndjson/connect");

    const queryParams: Record<string, string> = { ...config.query };
    if (config.clientId) {
      queryParams.clientId = config.clientId;
    }

    // GET 只能把令牌放 query（兼容只认 query 的旧服务）；
    // POST 放请求头，URL 里不出现令牌。
    return {
      url: buildAuthUrl(baseUrl, method === "GET" ? token : undefined, queryParams),
      baseUrlRaw,
    };
  };

  const connect = () => {
    if (abortController) {
      log.warn("[NDJSON] 已连接，请先断开连接");
      return;
    }

    reconnectAttempts = 0;
    abortController = new AbortController();
    void runStream();
  };

  /** 停止入站帧看门狗 */
  const stopHeartbeatWatch = (): void => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    activeReader = null;
  };

  /**
   * 启动入站帧看门狗：超过 heartbeatTimeout 未收到任何帧（含 ping）即判定
   * 连接死亡，cancel 当前流使挂起的 read() 以 done 结束 → 走 close → 自动重连。
   */
  const startHeartbeatWatch = (): void => {
    // 仅重置定时器；activeReader 由 runStream 刚赋值，不能在此清除
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    const timeout = config.heartbeatTimeout ?? 0;
    if (timeout <= 0) {
      return;
    }
    lastActivityAt = Date.now();
    heartbeatTimer = setInterval(() => {
      if (!abortController || !activeReader) {
        return;
      }
      if (Date.now() - lastActivityAt < timeout) {
        return;
      }
      log.warn(`[NDJSON] ${timeout}ms 未收到任何数据帧，判定连接已死亡，主动断开以触发重连`);
      const reader = activeReader;
      stopHeartbeatWatch();
      void reader.cancel().catch(() => {});
    }, Math.min(2000, timeout));
  };

  /**
   * 建立并消费一条 NDJSON 流：fetch → ReadableStream → 按行切分解析。
   * 流自然结束或出错时按配置自动重连（手动 abort 除外）。
   */
  const runStream = async (): Promise<void> => {
    const controller = abortController;
    if (!controller) {
      return;
    }
    try {
      const { url, baseUrlRaw } = buildUrl();
      if (!url) {
        log.warn("[NDJSON] 无可用的连接地址");
        abortController = null;
        return;
      }
      const token = getSocketToken();
      const headers: Record<string, string> = { Accept: "application/x-ndjson" };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers["x-oauth-token"] = token;
      }
      // 第一方标识：NDJSON 走裸 fetch，不经 axios 拦截器；
      // 缺少 X-Trace-Id / X-Requested-With 双头会被服务端「消息头拦截」
      // 判为爬虫/自动化客户端而 403，故与 axios 请求携带同一组标识。
      Object.assign(headers, firstPartyHeaders());

      const response = await fetch(url, {
        method,
        headers,
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        // 连接失败：降级该地址
        selector.markFailure(baseUrlRaw);
        throw new Error(
          `[NDJSON] 连接失败: ${response.status} ${response.statusText}`,
        );
      }
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("ndjson")) {
        selector.markFailure(baseUrlRaw);
        throw new Error(`[NDJSON] 响应不是 NDJSON 流: ${contentType}`);
      }

      isConnected.value = true;
      reconnectAttempts = 0;
      // 连接成功：恢复该地址健康状态
      selector.markSuccess(baseUrlRaw);
      triggerListeners("connect", { connected: true });

      const reader = response.body.getReader();
      activeReader = reader;
      startHeartbeatWatch();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      const processLine = (line: string) => {
        try {
          const frame = JSON.parse(line) as NdjsonFrame;
          const eventName = frame?.event || "message";
          // 心跳帧：仅保活，不分发
          if (eventName === "ping") {
            return;
          }
          const data = parseSocketMessage(frame?.data ?? frame);
          triggerListeners(eventName, data);
          // 命名帧也要按 module+event 分发给 subscribe 订阅者：
          // 后端按 event 写帧，module/event 同时在载荷里；
          // 若分发器只挂在 "message" 上，命名事件永远到不了订阅者。
          if (eventName !== "message") {
            dispatchSubscribeHandlers(data);
          }
        } catch {
          log.warn(`[NDJSON] 无法解析的帧: ${line.slice(0, 200)}`);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        lastActivityAt = Date.now();
        buffer += decoder.decode(value, { stream: true });
        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex >= 0) {
          const line = buffer.slice(0, newlineIndex).trim();
          buffer = buffer.slice(newlineIndex + 1);
          if (line) {
            processLine(line);
          }
          newlineIndex = buffer.indexOf("\n");
        }
      }
      // 流结束后的残余缓冲（无换行结尾的最后一帧）
      const tail = buffer.trim();
      if (tail) {
        processLine(tail);
      }

      // 流结束（含看门狗判死取消）：停看门狗后按服务端关闭处理
      stopHeartbeatWatch();
      isConnected.value = false;
      triggerListeners("close", { closed: true });
      scheduleReconnect();
    } catch (error) {
      stopHeartbeatWatch();
      if ((error as Error)?.name === "AbortError") {
        // 主动断开，不重连
        return;
      }
      log.error(`[NDJSON] 连接错误`, error);
      isConnected.value = false;
      triggerListeners("error", error);
      scheduleReconnect();
    }
  };

  /** 按配置安排一次重连（指数退避 + 抖动；手动断开或超过上限后不再重连） */
  const scheduleReconnect = (): void => {
    if (config.reconnection === false) {
      return;
    }
    if (reconnectAttempts >= maxReconnectAttempts) {
      abortController = null;
      return;
    }
    reconnectAttempts++;
    const delay = computeReconnectDelay(
      config.reconnectionDelay ?? 3000,
      config.reconnectionDelayMax ?? 30_000,
      config.reconnectionJitter ?? 0.5,
      reconnectAttempts,
    );
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      // 期间被手动断开（abortController 置空）则放弃重连
      if (abortController) {
        void runStream();
      }
    }, delay);
  };

  const disconnect = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    stopHeartbeatWatch();
    if (abortController) {
      abortController.abort();
      abortController = null;
      isConnected.value = false;
      reconnectAttempts = maxReconnectAttempts; // 阻止自动重连
    }
  };

  const triggerListeners = (event: string, data: unknown) => {
    const eventListeners = listeners.get(event);
    if (eventListeners) {
      eventListeners.forEach((callback) => {
        try {
          callback(data);
        } catch (e) {
          log.error(`[NDJSON] 事件处理错误: ${event}`, e);
        }
      });
    }
  };

  const on = (
    event: string,
    callback: (data: unknown) => void,
    options?: SocketTemplateListenOptions,
  ) => {
    if (!listeners.has(event)) {
      listeners.set(event, new Set());
    }

    const wrappedCallback = (data: unknown) => {
      if (!matchesSocketListenOptions(data, options)) {
        return;
      }
      callback(data);
    };

    listeners.get(event)?.add(wrappedCallback);
  };

  const off = (event: string) => {
    listeners.delete(event);
  };

  const emit = (_event: string, _data?: unknown) => {
    log.warn(
        "[NDJSON] NDJSON 是单向通信协议，不支持客户端发送消息。如需双向通信，请使用 WebSocket 或 Socket.IO。",
    );
  };

  const close = () => {
    disconnect();
    listeners.clear();
  };

  const subscribeHandlers = new Map<string, Set<(msg: WsMessage) => void>>();

  const subscribe = (
    module: string,
    event: string,
    handler: (msg: WsMessage) => void,
  ): (() => void) => {
    // 懒连接：首次订阅时再建连，避免登录页/无订阅页面空占一条 NDJSON。
    if (!abortController) {
      connect();
    }
    const key = `${module}_${event}`;
    if (!subscribeHandlers.has(key)) subscribeHandlers.set(key, new Set());
    subscribeHandlers.get(key)!.add(handler);
    return () => subscribeHandlers.get(key)?.delete(handler);
  };

  /**
   * 按 module+event 把载荷分发给 subscribe 订阅者。
   *
   * <p>{@link subscribe} 的订阅键就是 {@code module_event}。</p>
   *
   * @param raw 载荷（对象或 JSON 字符串）
   */
  const dispatchSubscribeHandlers = (raw: unknown): void => {
    try {
      const msg = (
        typeof raw === "string" ? JSON.parse(raw) : raw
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
  };

  // 兼容 event 名缺省为 message 的帧：按 data 内的 module/event 分发
  on("message", dispatchSubscribeHandlers);

  // 自动连接：有 token 才自动建连（登录页不先打 401）；无 token 的公开 NDJSON
  // 会在首次 subscribe 时懒连接。
  if (config.autoConnect !== false && getSocketToken()) {
    connect();
  }

  return {
    protocol: "ndjson",
    get socket() {
      return abortController;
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
