/**
 * 日志控制台轻量 HTTP 客户端（自包含，不依赖 @repo/core 鉴权框架）。
 *
 * - 统一 base：/v2/logger（dev 由 vite 代理转发到 LOGGER_API_TARGET）；
 * - 响应信封：{ code, message, data }，code === 0 / "0" / "00000"（后端统一返回值信封）视为成功，直接返回 data；
 * - 失败统一 ElMessage 轻提示（同文案 2 秒节流，避免并发失败刷屏），保留后端错误信封；
 *   异常继续抛给调用方（调用方无需重复弹错，静默 catch 即可）。
 */
import { ElMessage } from "element-plus";
import {
  SNIFF_CHALLENGE_STATUS,
  SNIFF_SOLVED_HEADER,
  SNIFF_TICKET_HEADER,
  encodeSolvedHeader,
  getSniffTicket,
  runChallengeScript,
  setSniffTicket,
} from "@repo/core";

const BASE = "/v2/logger";

export interface LoggerTransportRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  hc: { codec: boolean; showLoading: boolean; retry: boolean; noToast: boolean };
}

export interface LoggerTransportResponse {
  status: number;
  data: unknown;
}

export type LoggerTransportAdapter = (request: LoggerTransportRequest) => Promise<LoggerTransportResponse>;

/** 可供页面按 status / data 读取的日志接口错误；取消请求不包装为业务错误。 */
export class LoggerHttpError extends Error {
  readonly status: number;
  readonly data: unknown;
  readonly cause?: unknown;

  constructor(message: string, status: number, data?: unknown, cause?: unknown) {
    super(message);
    this.name = "LoggerHttpError";
    this.status = status;
    this.data = data;
    this.cause = cause;
  }
}

let hostTransport: LoggerTransportAdapter | null = null;

declare global {
  interface Window {
    __LOGGER_SDK_TRANSPORT__?: LoggerTransportAdapter;
  }
}

/** 安装宿主 Axios/codec 传输桥；SDK 脚本与管理 API 共用同一请求管线。 */
export function setLoggerTransportAdapter(adapter: LoggerTransportAdapter | null): void {
  hostTransport = adapter;
  if (typeof window !== "undefined") {
    if (adapter) window.__LOGGER_SDK_TRANSPORT__ = adapter;
    else delete window.__LOGGER_SDK_TRANSPORT__;
  }
}

/**
 * 宿主注入的令牌提供器。
 *
 * 独立运行（pages/logger 自起）时不注入 → 请求不带凭据，行为与旧版一致；
 * 被宿主应用（monitor 等，后端开了 OAuth）嵌挂时由宿主在入口注入
 * （如 monitor 壳传 @repo/utils 的 getAccessToken）：REST 走 Authorization 头，
 * SSE（EventSource 无法自定义请求头）走 withLoggerToken 的查询参数。
 */
let tokenProvider: (() => string | null | undefined) | null = null;

/** 注入 / 清除（传 null）令牌提供器，由宿主应用入口调用 */
export function setLoggerTokenProvider(provider: (() => string | null | undefined) | null): void {
  tokenProvider = provider;
}

/** 后端 OAuthServerFilter 的查询参数令牌名（取 token 顺序：自定义头 → Bearer → 查询参数 → Cookie） */
export const LOGGER_TOKEN_PARAM = "x-oauth-token";

/** 为 EventSource 等「带不了请求头」的场景拼接查询参数令牌；无令牌时原样返回 */
export function withLoggerToken(url: string): string {
  const token = tokenProvider?.();
  if (!token) return url;
  return `${url}${url.includes("?") ? "&" : "?"}${LOGGER_TOKEN_PARAM}=${encodeURIComponent(token)}`;
}

interface Envelope<T> {
  code?: number | string;
  message?: string;
  data?: T;
  success?: boolean;
}

let lastToastText = "";
let lastToastAt = 0;
function toastError(text: string): void {
  const now = Date.now();
  if (text === lastToastText && now - lastToastAt < 2000) return;
  lastToastText = text;
  lastToastAt = now;
  ElMessage.error(text);
}

function isCanceled(cause: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!cause || typeof cause !== "object") return false;
  const value = cause as { code?: string; name?: string; message?: string };
  return value.code === "ERR_CANCELED" || value.name === "CanceledError"
    || value.name === "AbortError" || value.message === "canceled" || value.message === "aborted";
}

function responseMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const value = data as { message?: unknown; msg?: unknown; error?: unknown; data?: unknown };
  for (const candidate of [value.message, value.msg, value.error]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate;
  }
  if (value.data && typeof value.data === "object") {
    const nested = value.data as { message?: unknown; msg?: unknown };
    for (const candidate of [nested.message, nested.msg]) {
      if (typeof candidate === "string" && candidate.trim()) return candidate;
    }
  }
  return fallback;
}

function makeHttpError(status: number, data: unknown, cause?: unknown): LoggerHttpError {
  return new LoggerHttpError(responseMessage(data, `日志服务请求失败（HTTP ${status}）`), status, data, cause);
}

/** 查询参数序列化：数组转逗号分隔（对应后端 level 多值口径），空值跳过 */
function buildQuery(params?: Record<string, unknown>): string {
  if (!params) return "";
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

/** 默认请求超时：检索/统计类慢接口由调用方显式传更长超时，避免无限等待。 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

async function request<T>(
  path: string,
  options: {
    method?: string;
    params?: Record<string, unknown>;
    body?: unknown;
    signal?: AbortSignal;
    headers?: Record<string, string>;
    /** 调用方自行承载错误状态时不再额外弹全局提示（如可选 SPI 目录探测）。 */
    silent?: boolean;
    /** 请求超时（毫秒）；超时后按 AbortError 归一为可读超时错误，<=0 表示不超时。 */
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const { method = "GET", params, body, signal: callerSignal, headers: extraHeaders, silent = false, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = options;
  const timeoutController = timeoutMs > 0 ? new AbortController() : null;
  const timeoutTimer = timeoutController
    ? setTimeout(() => timeoutController.abort(new DOMException("timeout", "TimeoutError")), timeoutMs)
    : null;
  const signal = timeoutController
    ? (typeof AbortSignal !== "undefined" && "any" in AbortSignal && callerSignal
        ? (AbortSignal as { any: (signals: AbortSignal[]) => AbortSignal }).any([callerSignal, timeoutController.signal])
        : callerSignal ?? timeoutController.signal)
    : callerSignal;
  const headers: Record<string, string> = { ...extraHeaders };
  const token = tokenProvider?.();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const url = `${BASE}${path}${buildQuery(params)}`;
  let payload: Envelope<T>;
  try {
  if (hostTransport) {
    let response: LoggerTransportResponse;
    const sendViaHost = (nextHeaders: Record<string, string>): Promise<LoggerTransportResponse> => hostTransport!({
      url,
      method,
      headers: nextHeaders,
      body,
      signal,
      hc: { codec: true, showLoading: false, retry: false, noToast: true },
    });
    try {
      // 挑战票据：解答过一次后带票据复用，避免每次业务请求都被 428 拦一道
      const ticket = getSniffTicket();
      if (ticket) headers[SNIFF_TICKET_HEADER] = ticket;
      response = await sendViaHost(headers);
      if (response.status === SNIFF_CHALLENGE_STATUS) {
        // 宿主传输层不认识挑战协议：在这里解答并重放同一条请求（只解一次）
        const probe = runChallengeScript(response.data);
        const solved = probe ? encodeSolvedHeader(probe) : "";
        if (solved) {
          response = await sendViaHost({ ...headers, [SNIFF_SOLVED_HEADER]: solved });
          const issued = (response as { ticket?: string }).ticket;
          if (issued) setSniffTicket(issued);
        }
      }
    } catch (cause) {
      if (isCanceled(cause, signal)) throw cause;
      const source = cause as {
        response?: { status?: number; data?: unknown };
        status?: number;
        data?: unknown;
        message?: string;
      };
      const response = source.response;
      const status = source.status ?? response?.status ?? 0;
      const data = source.data ?? response?.data;
      const error = cause instanceof LoggerHttpError
        ? cause
        : makeHttpError(status, data, cause);
      if (!silent) toastError(error.message || source.message || "日志服务请求失败");
      throw error;
    }
    if (response.status < 200 || response.status >= 300) {
      const error = makeHttpError(response.status, response.data);
      if (!silent) toastError(error.message);
      throw error;
    }
    payload = response.data as Envelope<T>;
  } else {
    let response: Response;
    try {
      // 浏览器挑战票据：解答过一次后，后续业务请求带上票据即可免挑战（与全局 http 同口径）
      const ticket = getSniffTicket();
      if (ticket) headers[SNIFF_TICKET_HEADER] = ticket;
      const send = (nextHeaders: Record<string, string>): Promise<Response> => fetch(url, {
        method,
        headers: nextHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        credentials: "same-origin",
      });
      response = await send(headers);
      if (response.status === SNIFF_CHALLENGE_STATUS) {
        // 428 + 挑战 JS：在页面内求值并用 WASM 加密解答，然后重放同一条请求（只解一次，避免死循环）
        const challenge = await response.text().catch(() => "");
        const probe = runChallengeScript(challenge);
        const solved = probe ? encodeSolvedHeader(probe) : "";
        if (solved) {
          const retryHeaders = { ...headers, [SNIFF_SOLVED_HEADER]: solved };
          response = await send(retryHeaders);
          const issued = response.headers.get(SNIFF_TICKET_HEADER);
          if (issued) setSniffTicket(issued);
        }
      }
    } catch (cause) {
      if (!silent && !isCanceled(cause, signal)) toastError("网络异常：日志服务不可达");
      throw cause;
    }
    let data: unknown;
    try {
      data = await response.json();
    } catch (cause) {
      if (isCanceled(cause, signal)) throw cause;
      if (!response.ok) {
        const error = makeHttpError(response.status, undefined, cause);
        if (!silent) toastError(error.message);
        throw error;
      }
      if (!silent) toastError("日志服务返回了无法解析的数据");
      throw cause;
    }
    if (!response.ok) {
      const error = makeHttpError(response.status, data);
      if (!silent) toastError(error.message);
      throw error;
    }
    payload = data as Envelope<T>;
  }
  const ok =
    payload?.code === 0 || payload?.code === "0" || payload?.code === "00000" || payload?.success === true;
  if (!ok) {
    const error = makeHttpError(200, payload, undefined);
    if (!silent) toastError(error.message);
    throw error;
  }
  return payload.data as T;
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
  }
}

export const loggerHttp = {
  get<T>(path: string, params?: Record<string, unknown>, signal?: AbortSignal, silent = false, timeoutMs?: number): Promise<T> {
    return request<T>(path, { params, signal, silent, timeoutMs });
  },
  post<T>(path: string, body?: unknown, signal?: AbortSignal, headers?: Record<string, string>, silent = false): Promise<T> {
    return request<T>(path, { method: "POST", body, signal, headers, silent });
  },
  del<T>(path: string, params?: Record<string, unknown>, signal?: AbortSignal, silent = false): Promise<T> {
    return request<T>(path, { method: "DELETE", params, signal, silent });
  },
};
