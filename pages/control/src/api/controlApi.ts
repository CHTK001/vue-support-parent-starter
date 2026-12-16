/**
 * 远程控制（WebRTC 远控）API
 *
 * <p>对于页面而言，远控后端（spring-support-control-starter）提供会话/屏幕管理，
 * 视频信令与数据通道走 Java WEBRTC 服务（`ws://<host>:<port>/webrtc`）。</p>
 *
 * <p>后端接口统一返回 {@code ReturnResult<T>}（{ code, data, msg }），
 * 本文件在 {@link request} 中自动解包 {@code data}。</p>
 *
 * @author CH
 * @since 4.0.0.50
 */
// 默认走同源相对路径，由 dev server 的 /control 代理转发到后端；
// 跨域部署时用 VITE_GATEWAY_HTTP 指定后端绝对地址。
const GATEWAY_HTTP = import.meta.env.VITE_GATEWAY_HTTP || "";
// 留空时按当前页面 host 推断：127.0.0.1 只在“浏览器与后端同机”时成立
const RTC_WS = import.meta.env.VITE_RTC_WS || "";

/**
 * 构建时显式指定的信令地址（`VITE_RTC_WS`）。
 *
 * <p>为空表示“以后端 `/control/config` 下发的 wsUrl 为准”；页面不得用浏览器本机地址兜底，
 * 否则远程打开时会去连自己的 127.0.0.1:10000，得到一条注定失败的连接。</p>
 */
export const SIGNALING_URL_OVERRIDE = RTC_WS;

/** 后端统一响应（com.chua.common.support.lang.code.ReturnResult） */
interface ReturnResult<T> {
  /** 状态码 */
  code?: string;
  /** 数据载荷 */
  data?: T;
  /** 提示信息 */
  msg?: string;
}

/** 会话状态（后端 SessionView 的回显） */
export interface ControlSession {
  /** 会话 ID */
  sessionId: string;
  /** 连接数（浏览器端 peer 数） */
  peerCount: number;
  /** 该会话是否已有连接端在采集 */
  capturing: boolean;
  /** 会话级短时令牌（仅已鉴权创建响应下发一次，列表恒空；禁止写日志与截图） */
  sessionToken?: string | null;
}

/** 远端屏幕信息（后端 ScreenView 的回显） */
export interface ControlScreen {
  /** 屏幕 ID */
  id: string;
  /** 屏幕名称 */
  name: string;
  /** 宽度 */
  width: number;
  /** 高度 */
  height: number;
}

/** 单台 ICE 服务器（后端 /control/config 的 iceServers 项） */
export interface ControlIceServer {
  urls: string[];
  username?: string | null;
  credential?: string | null;
}

/** 信令服务配置（后端 /control/config 的回显） */
export interface ControlConfig {
  /** 监听地址 */
  host: string;
  /** 信令端口 */
  port: number;
  /** 信令路径 */
  path: string;
  /** 完整 ws 地址 */
  wsUrl: string;
  /** 全局信令令牌是否已在服务端配置（原文不下发；连接只用会话级短时令牌） */
  tokenPresent?: boolean;
  /** 采集帧率 */
  frameRate: number;
  /** 采集最大宽度 */
  width: number;
  /** 采集最大高度 */
  height: number;
  /** 信令服务是否在运行 */
  running?: boolean;
  /** ICE 服务器列表（STUN/TURN） */
  iceServers?: ControlIceServer[];
  /** 当前已选屏幕 ID */
  selectedScreenId?: string | null;
  /** 后端枚举到的屏幕数量（采集失败时为 0） */
  screenCount?: number;
  /** 采集侧故障原因；为空表示枚举正常 */
  captureError?: string | null;
}

/** 鼠标控制事件（JSON 对接 ControlEvent.MouseEvent） */
export interface MouseEventPayload {
  type: "mouse";
  path: string;
  timestamp: number;
  x: number;
  y: number;
  button: "left" | "middle" | "right";
  action: "press" | "release" | "move" | "wheel";
  delta: number;
}

/** 键盘控制事件（JSON 对接 ControlEvent.KeyboardEvent） */
export interface KeyboardEventPayload {
  type: "keyboard";
  path: string;
  timestamp: number;
  keyCode: number;
  action: "down" | "up";
  control: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

/** 后端成功状态码（ReturnCode.SUCCESS = "00000"） */
const SUCCESS_CODES = new Set(["0", "200", "00000"]);

/**
 * oauth-server CSRF double-submit 契约（与 `@repo/core` httpCrypto 同源）：
 * 后端 `OauthCsrfFilter` 在响应里下发 {@code XSRF-TOKEN} cookie，
 * 写请求必须把它回填到 {@code X-CSRF-TOKEN} 头，否则 POST/DELETE 一律 403。
 */
const CSRF_COOKIE_NAME = "XSRF-TOKEN";
const CSRF_HEADER_NAME = "X-CSRF-TOKEN";

/** 读取 CSRF cookie；缺失时返回空串（由后端拒绝，不伪造） */
function readCsrfToken(): string {
  if (typeof document === "undefined") return "";
  const matched = document.cookie.match(
    new RegExp("(?:^|;\\s*)" + CSRF_COOKIE_NAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)")
  );
  return matched ? decodeURIComponent(matched[1]) : "";
}

/**
 * 发起请求并解包后端统一响应。
 *
 * @param path 接口路径（以 / 开头）
 * @param init fetch 配置
 * @returns 解包后的数据
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const headers = new Headers(init?.headers || undefined);
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCsrfToken();
    if (csrf && !headers.has(CSRF_HEADER_NAME)) {
      headers.set(CSRF_HEADER_NAME, csrf);
    }
  }
  const resp = await fetch(`${GATEWAY_HTTP}${path}`, {
    credentials: "include",
    ...init,
    headers,
  });
  // 先解析业务信封再判状态：后端业务错误（如 409 会话已存在）也带 {code,msg}，
  // 直接抛 HTTP 状态码会把可执行的业务提示吞掉。
  const text = await resp.text();
  let body: ReturnResult<T> | T | null = null;
  try {
    body = (text ? JSON.parse(text) : null) as ReturnResult<T> | T | null;
  } catch {
    body = null;
  }
  if (body && typeof body === "object" && "data" in (body as ReturnResult<T>)) {
    const result = body as ReturnResult<T>;
    if (result.code && !SUCCESS_CODES.has(result.code)) {
      throw new Error(`${resp.status} ${result.msg || `请求失败(${result.code})`}`);
    }
    if (!resp.ok) {
      throw new Error(`${resp.status} ${result.msg || resp.statusText}`);
    }
    return result.data as T;
  }
  if (!resp.ok) {
    throw new Error(`${resp.status} ${resp.statusText}`);
  }
  return body as T;
}

/**
 * 创建远控会话
 *
 * @param params 会话参数
 */
export async function createControlSession(params: { sessionId: string; peerId?: string }): Promise<ControlSession> {
  const query = new URLSearchParams({ sessionId: params.sessionId });
  if (params.peerId) {
    query.set("peerId", params.peerId);
  }
  return request<ControlSession>(`/control/session/create?${query.toString()}`, { method: "POST" });
}

/**
 * 销毁远控会话
 *
 * @param sessionId 会话 ID
 */
export async function destroyControlSession(sessionId: string): Promise<void> {
  await request<void>(`/control/session/destroy/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
}

/**
 * 拉取活跃会话列表
 */
export async function listControlSessions(): Promise<ControlSession[]> {
  return request<ControlSession[]>("/control/sessions");
}

/**
 * 列出远端屏幕（桌面采集源）
 */
export async function listControlScreens(): Promise<ControlScreen[]> {
  return request<ControlScreen[]>("/control/screens");
}

/**
 * 拉取信令服务配置
 */
export async function getControlConfig(): Promise<ControlConfig> {
  return request<ControlConfig>("/control/config");
}

/**
 * 组装信令 WebSocket 地址。
 *
 * <p>没有显式配置 VITE_RTC_WS 时用当前页面的 hostname，而不是写死 127.0.0.1：
 * 从另一台电脑打开页面时，127.0.0.1 指向的是浏览器所在的机器。</p>
 */
export function signalingUrl(): string {
  if (RTC_WS) {
    return RTC_WS;
  }
  const scheme = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss" : "ws";
  const host = typeof window !== "undefined" && window.location.hostname
    ? window.location.hostname
    : "127.0.0.1";
  return `${scheme}://${host}:10000/webrtc`;
}

/** 选择要采集的屏幕（全局生效） */
export async function selectControlScreen(screenId: string): Promise<void> {
  await request<void>(`/control/screens/${encodeURIComponent(screenId)}/select`, { method: "POST" });
}

/**
 * 给信令地址附加会话作用域与访问令牌。
 *
 * <p>新协议同时带 {@code sessionId}、{@code peerId} 与会话级短时令牌；
 * 后端按 sessionId 校验短时令牌，缺省 peerId 时服务端按会话兜底。</p>
 *
 * @param url 信令地址
 * @param token 会话级短时令牌（优先）或全局令牌（兼容回退）
 * @param sessionId 会话 ID
 * @param peerId Peer 标识
 */
export function withSignalingToken(url: string, token?: string, sessionId?: string, peerId?: string): string {
  const params = new URLSearchParams();
  if (sessionId) params.set("sessionId", sessionId);
  if (peerId) params.set("peerId", peerId);
  if (token) params.set("token", token);
  const query = params.toString();
  if (!query) {
    return url;
  }
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}${query}`;
}

/**
 * 将鼠标控制事件转为 Java 端反序列化的 JSON 文本（事件字段平铺到根节点）
 *
 * @see ControlEvent.MouseEvent
 */
export function mouseEventJson(e: MouseEventPayload): string {
  return JSON.stringify({
    type: e.type,
    path: e.path,
    timestamp: e.timestamp,
    x: e.x,
    y: e.y,
    button: e.button,
    action: e.action,
    delta: e.delta,
  });
}

/**
 * 将键盘控制事件转为 Java 端反序列化的 JSON 文本
 *
 * @see ControlEvent.KeyboardEvent
 */
export function keyboardEventJson(e: KeyboardEventPayload): string {
  return JSON.stringify({
    type: e.type,
    path: e.path,
    timestamp: e.timestamp,
    keyCode: e.keyCode,
    action: e.action,
    control: e.control,
    alt: e.alt,
    shift: e.shift,
    meta: e.meta,
  });
}
