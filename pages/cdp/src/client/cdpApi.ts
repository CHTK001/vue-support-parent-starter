/**
 * CDP 客户端 API（@pages/cdp）
 *
 * <p>对接 {@code spring-support-cdp-starter} 的两个通道：</p>
 * <ul>
 *   <li>REST {@code /ms/cdp/**}：浏览器生命周期 / 目标 / 页面操作（状态、启动、停止、
 *     页面列表、截屏、求值…）；</li>
 *   <li>WebSocket {@code /ws/cdp}：音视频级的 CDP JSON-RPC 透传 + 事件推送
 *     （Console / Network / Page / Target 事件），是 DevTools 面板的实时通道。</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { http, unwrapResult } from "@repo/utils";

/* ==================== 类型 ==================== */

/** 浏览器状态（REST /ms/cdp/status 返回） */
export interface CdpStatus {
  /** 端口 */
  port: number;
  /** 状态 NOT_STARTED / STARTING / STARTED / STOPPED / FAILED */
  state: string;
  /** DevTools WS 端点 */
  endpoint?: string;
  /** 浏览器版本 */
  version?: string;
  targetCount?: number;
  /** 启动时间（ms） */
  startedAt?: number;
}

/** 目标（CDP Target） */
export interface CdpTarget {
  id: string;
  type: string;
  title?: string;
  url?: string;
  /** 如 "service_worker" 等 */
  category?: string;
}

/** 页面级目标 */
export interface CdpTargetPage extends CdpTarget {}

/** 控制台消息（CDP Console.messageAdded） */
export interface CdpConsoleMessage {
  /** 方法名，CdpEngineService 统一回传 */
  method?: string;
  /** 控制台行为 */
  type?: string;
  /** 参数（DOM/Console） */
  args?: Record<string, unknown>[];
  /** 页面目标标识 */
  targetId?: string;
  /** 原生时间 */
  timestamp?: number;
}

/** 网络请求（CDP Network.requestWillBeSent） */
export interface CdpNetworkRequest {
  method?: string;
  url?: string;
  /** 当前站点的帧 */
  frameId?: string;
  /** 请求标识 */
  requestId?: string;
  /** 页面目标标识 */
  targetId?: string;
  /** 时间 */
  timestamp?: number;
}

/* ==================== 常量 ==================== */

/** REST 路径前缀 */
export const CDP_PREFIX = "/ms/cdp";

/** WebSocket 路径前缀（后端 {@code spring.cdp.ws-path}） */
export const CDP_WS_PATH = "/ws/cdp";

/** 事件推送帧的标志 */
export const PUSH_EVENT = "Push";

/** 连接成功帧的标志 */
export const CONNECTED_EVENT = "connected";

/** 页面级目标（就是 type === "page" 的目标） */
export interface CdpTargetPage extends CdpTarget {}

/* ==================== REST ==================== */

/**
 * 浏览器状态
 */
export const cdpStatus = () =>
  http().get(`${CDP_PREFIX}/status`).then((r) => unwrapResult<CdpStatus>(r));

/**
 * 所有目标（浏览器级 /json）
 */
export const cdpTargets = () =>
  http().get(`${CDP_PREFIX}/targets`).then((r) => unwrapResult<CdpTarget[]>(r));

/**
 * 页面列表（type=page 的目标）
 */
export const cdpPages = () =>
  http().get(`${CDP_PREFIX}/pages`).then((r) => unwrapResult<CdpTargetPage[]>(r));

/**
 * 打开页面（{url} 默认 about:blank）
 */
export const cdpCreateTarget = (url?: string) => {
  const body: Record<string, unknown> = {};
  if (url) body.url = url;
  return http()
    .post(`${CDP_PREFIX}/targets`)
    .data(body)
    .then((r) => unwrapResult<Record<string, unknown>>(r));
};

/**
 * 关闭页面（targetId）
 */
export const cdpCloseTarget = (targetId: string) =>
  http().delete(`${CDP_PREFIX}/targets/${encodeURIComponent(targetId)}`).then((r) => unwrapResult<boolean>(r));

/**
 * 页面导航
 */
export const cdpNavigate = (targetId: string, url: string) =>
  http()
    .post(`${CDP_PREFIX}/targets/${encodeURIComponent(targetId)}/navigate`)
    .query({ url })
    .then((r) => unwrapResult<Record<string, unknown>>(r));

/**
 * 页面求值（JS 表达式）
 */
export const cdpEvaluate = (targetId: string, expression: string) =>
  http()
    .post(`${CDP_PREFIX}/targets/${encodeURIComponent(targetId)}/evaluate`)
    .query({ expression })
    .then((r) => unwrapResult<Record<string, unknown>>(r));

/**
 * 页面内容（HTML）
 */
export const cdpContent = (targetId: string) =>
  http().get(`${CDP_PREFIX}/targets/${encodeURIComponent(targetId)}/content`).then((r) => unwrapResult<string>(r));

/**
 * 页面 Cookies
 */
export const cdpCookies = (targetId: string) =>
  http().get(`${CDP_PREFIX}/targets/${encodeURIComponent(targetId)}/cookies`).then((r) => unwrapResult<Record<string, unknown>[]>(r));

/**
 * 页面截屏（base64 png）
 */
export const cdpScreenshot = (targetId: string, fullPage = false) =>
  http()
    .post(`${CDP_PREFIX}/targets/${encodeURIComponent(targetId)}/screenshot`)
    .query({ fullPage })
    .then((r) => unwrapResult<string>(r));

/** 启动浏览器 */
export const cdpStart = () => http().post(`${CDP_PREFIX}/start`).then((r) => unwrapResult<CdpStatus>(r));

/** 停止浏览器 */
export const cdpStop = () => http().post(`${CDP_PREFIX}/stop`).then((r) => unwrapResult<CdpStatus>(r));

/**
 * 控制台日志（一次性拉取，环形缓冲，按发生顺序旧 → 新；实时增量走 SSE /ms/cdp/events）
 */
export const cdpConsoleLogs = (targetId?: string, limit = 200) =>
  http()
    .get(`${CDP_PREFIX}/console`)
    .query({ ...(targetId ? { targetId } : {}), limit })
    .then((r) => unwrapResult<CdpConsoleMessage[]>(r));

/**
 * 网络日志（一次性拉取，环形缓冲，按发生顺序旧 → 新；实时增量走 SSE /ms/cdp/events）
 */
export const cdpNetworkLogs = (targetId?: string, limit = 200) =>
  http()
    .get(`${CDP_PREFIX}/network`)
    .query({ ...(targetId ? { targetId } : {}), limit })
    .then((r) => unwrapResult<CdpNetworkRequest[]>(r));

/* ==================== 实时页面代理会话 ==================== */

/** 实时页面代理会话（REST /ms/cdp/proxy-session 返回） */
export interface CdpProxySession {
  /** 会话标识（代理路径第一段） */
  sessionId: string;
  /** 当前上游地址 */
  url: string;
  /** 关联的无头浏览器页面目标（浏览器不可用时为空） */
  targetId?: string | null;
  /** 对外代理基地址，iframe 地址 = {proxyBase}/{sessionId}/ */
  proxyBase?: string;
  createdAt?: number;
  lastAccess?: number;
}

/**
 * 打开实时页面代理会话
 *
 * <p>后端在独立端口起反向代理，无头浏览器与 iframe 都经由它访问目标站点，
 * 共享服务端 Cookie 罐；返回的 {@code proxyBase}/{sessionId}/ 即 iframe 地址。</p>
 */
export const cdpOpenProxySession = (url: string) =>
  http()
    .post(`${CDP_PREFIX}/proxy-session`)
    .data({ url })
    .then((r) => unwrapResult<CdpProxySession>(r));

/** 实时页面代理会话列表 */
export const cdpProxySessions = () =>
  http().get(`${CDP_PREFIX}/proxy-session`).then((r) => unwrapResult<CdpProxySession[]>(r));

/** 实时页面代理会话内导航 */
export const cdpNavigateProxySession = (sessionId: string, url: string) =>
  http()
    .post(`${CDP_PREFIX}/proxy-session/${encodeURIComponent(sessionId)}/navigate`)
    .data({ url })
    .then((r) => unwrapResult<CdpProxySession>(r));

/** 关闭实时页面代理会话（含无头浏览器页面） */
export const cdpCloseProxySession = (sessionId: string) =>
  http().delete(`${CDP_PREFIX}/proxy-session/${encodeURIComponent(sessionId)}`).then((r) => unwrapResult<boolean>(r));

/* ==================== WebSocket（CDP JSON-RPC） ==================== */

/** WS 事件回调 */
export interface CdpWsHandlers {
  /** 收到事件推送（含 Console / Network / Page / Target） */
  onEvent?: (message: Record<string, unknown>) => void;
  /** 收到调用回复（{"id","result"/"error"}） */
  onResult?: (message: Record<string, unknown>) => void;
  /** 连接已建立 */
  onOpened?: () => void;
  /** 连接断开 */
  onClosed?: (code?: number, reason?: string) => void;
  /** 连接异常 */
  onError?: (error: unknown) => void;
}

/**
 * 构造调试 WS 地址（dev 下走 `ws://${host}/ws/cdp`，prod 下同源 wss）
 */
export function wsAddress(path = CDP_WS_PATH): string {
  const origin = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${origin}//${window.location.host}${path}`;
}

/**
 * 前端 -> 后端 WS 指令（JSON-RPC 风格）。
 *
 * <p>格式的完整约定见 {@code CdpWebSocketHandler}：</p>
 * <ul>
 *   <li>指令：{"method","params","targetId","id"}；</li>
 *   <li>回复：{"id","result"} 或 {"id","error":{"message"}}；</li>
 *   <li>事件推送：{"event":"Push","method","params","targetId"}。</li>
 * </ul>
 */
export class CdpClient {
  private ws?: WebSocket;
  private opened: boolean = false;
  private handlers: CdpWsHandlers = {};
  /** 各方法的事件监听器（method -> handler 列表） */
  private eventHandlers: Record<string, Array<(m: Record<string, unknown>) => void>> = {};
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  private sequence = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  /** 重连退避计数：指数退避 1s → 30s，握手成功后归零 */
  private reconnectAttempt = 0;
  /** 主动断开标记：disconnect() 不应触发自动重连 */
  private manualClose = false;
  /** 连接建立通知去重：onopen 与服务端 connected 帧可能都到达，同一连接只通知一次 */
  private openedNotified = false;
  /** 「连接建立」回调：每次（重）连成功都通知，含客户端内部自动重连 */
  private openHandlers: Array<() => void> = [];
  private url: string;

  constructor(url?: string) {
    this.url = wsAddress(url ?? CDP_WS_PATH);
  }

  /**
   * 连接
   */
  async connect(): Promise<void> {
    if (this.ws) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.manualClose = false;
      // 新连接重置去重标记：上一条连接可能已通知过，本条连接必须重新通知
      this.openedNotified = false;
      try {
        this.ws = new WebSocket(this.url);
      } catch (error) {
        reject(error);
        return;
      }
      this.ws.onopen = () => {
        this.opened = true;
        this.reconnectAttempt = 0;
        this.handlers.onOpened?.();
        this.notifyOpened();
        resolve();
      };
      this.ws.onmessage = (e: MessageEvent) => this.dispatch(e.data);
      this.ws.onclose = (e) => {
        this.opened = false;
        // 旧 socket 必须清掉：connect() 开头的「已在连」守卫靠它放行重连
        this.ws = undefined;
        this.handlers.onClosed?.(e.code, e.reason);
        this.rejectPending(e.reason);
        // 主动断开不重连；被动断线按指数退避重连（1s 起步，封顶 30s）
        if (this.manualClose) {
          return;
        }
        const delay = Math.min(30000, 1000 * 2 ** this.reconnectAttempt);
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => this.connect().catch(() => {}), delay);
      };
      this.ws.onerror = (e) => {
        this.handlers.onError?.(e);
        reject(e);
      };
    });
  }

  /** 断开 */
  disconnect(): void {
    // 先立标记再 close：onclose 是异步回调，事后 clearTimeout 拦不住它排的重连
    this.manualClose = true;
    if (this.ws) {
      this.ws.close();
      this.ws = undefined;
    }
    clearTimeout(this.reconnectTimer);
  }

  /** 是否开着 */
  isOpen(): boolean {
    return this.opened;
  }

  /**
   * 发送 CDP 指令并等待回复
   *
   * @param method 方法名（如 {@code Target.createTarget}）
   * @param params 参数
   * @param targetId 页面目标标识（None = 浏览器级）
   */
  call(method: string, params: Record<string, unknown> = {}, targetId?: string): Promise<unknown> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const message: Record<string, unknown> = { method, params, id };
      if (targetId) message.targetId = targetId;
      this.ws?.send(JSON.stringify(message));
    });
  }

  /**
   * 一次性调用（发完即收，不需要事件）
   */
  async callOnce(method: string, params: Record<string, unknown> = {}, targetId?: string): Promise<unknown> {
    try {
      return await this.call(method, params, targetId);
    } finally {
      // call 的回复可能由页面事件流带来（无 id），这里不主动等待；直接归还，
      // 算作一次性执行完成。
    }
  }

  /**
   * 注册事件（Browser 级，{@code method} 为 CDP 事件方法名）
   */
  on(method: string, handler: (m: Record<string, unknown>) => void): void {
    (this.eventHandlers[method] ??= []).push(handler);
  }

  /**
   * 注销事件
   */
  off(method: string, handler?: (m: Record<string, unknown>) => void): void {
    if (!handler) {
      delete this.eventHandlers[method];
      return;
    }
    const list = this.eventHandlers[method];
    if (list) this.eventHandlers[method] = list.filter((h) => h !== handler);
  }

  /**
   * 注册「连接建立」回调：每次连接成功（含断线后的内部自动重连）都会触发。
   *
   * <p>{@code connect()} 返回的 Promise 只在首次连接 resolve，内部重连产生的新
   * Promise 会被丢弃；「每次连上都要做」的逻辑（对账、重挂页面脚本等）必须挂这里。</p>
   */
  onOpen(handler: () => void): void {
    this.openHandlers.push(handler);
  }

  /** 通知「连接建立」：同一连接内 onopen 与服务端 connected 帧只通知一次 */
  private notifyOpened(): void {
    if (this.openedNotified) return;
    this.openedNotified = true;
    for (const handler of this.openHandlers) {
      try {
        handler();
      } catch (error) {
        console.error("[cdp] onOpen handler failed", error);
      }
    }
  }

  private dispatch(data: string): void {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    const event = message.event as string | undefined;
    const id = message.id as number | undefined;
    const method = message.method as string | undefined;
    // 调用回复
    if (id !== undefined && typeof id === "number") {
      const p = this.pending.get(id);
      if (p) {
        this.pending.delete(id);
        if (message.error) {
          const err = message.error as { message?: string } | undefined;
          p.reject(new Error(String(err?.message ?? "CDP error")));
        } else {
          p.resolve(message.result);
        }
        return;
      }
      // 没有找到待回答的交易：当作未知的事件推送
      const anyMessage = { ...message };
      this.handlers.onResult?.(anyMessage);
      return;
    }
    // 推送事件帧
    if (event === PUSH_EVENT) {
      const list = this.eventHandlers[method ?? ""];
      if (list) {
        for (const h of list) h(message);
      }
      return;
    }
    if (event === CONNECTED_EVENT) {
      this.handlers.onOpened?.();
      this.notifyOpened();
      return;
    }
    this.handlers.onEvent?.(message);
  }

  private rejectPending(reason: string): void {
    for (const [id, p] of this.pending) {
      p.reject(new Error(reason ?? "connection closed"));
      this.pending.delete(id);
    }
  }
}

export function createCdpClient(url?: string): CdpClient {
  return new CdpClient(url);
}
