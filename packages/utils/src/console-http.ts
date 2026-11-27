/** 控制台 JSON 传输：共享信封解析、完整响应超时和请求错误语义。 */
export class ConsoleError extends Error {
  readonly code?: string;
  readonly httpStatus?: number;
  readonly unauthorized: boolean;

  constructor(message: string, options: { code?: string; httpStatus?: number; unauthorized?: boolean } = {}) {
    super(message);
    this.name = "ConsoleError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.unauthorized = options.unauthorized === true;
  }
}

interface Envelope {
  code?: string | number;
  msg?: string;
  data?: unknown;
  ok?: boolean;
  success?: boolean;
}

export interface ConsoleRequestOptions {
  /** 超时覆盖完整响应，包含响应体读取；长操作由调用方明确指定。 */
  timeoutMs?: number;
}

export interface ConsoleHttpConfig {
  baseUrl: () => string;
  accessToken: () => string | undefined | null;
  onUnauthorized: () => void;
  serviceName: string;
  timeoutMs?: number;
}

const SUCCESS_CODES: unknown[] = ["00000", "200", 0, "0"];

function peel(value: unknown, depth = 0): unknown {
  if (depth >= 3 || value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const env = value as Envelope;
  const wrapped = env.code !== undefined || (env.data !== undefined && (typeof env.ok === "boolean" || typeof env.success === "boolean"));
  if (!wrapped) return value;
  if (env.ok === false || env.success === false || (env.code !== undefined && !SUCCESS_CODES.includes(env.code))) {
    throw new ConsoleError(env.msg || "请求失败", { code: String(env.code ?? "") });
  }
  return peel(env.data, depth + 1);
}

/** 框架认证和基址由宿主注入，共享包不依赖路由或页面业务。 */
export function createConsoleHttp(config: ConsoleHttpConfig) {
  async function request<T>(method: string, path: string, body?: unknown, params?: Record<string, unknown>, options?: ConsoleRequestOptions): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    const token = config.accessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json;charset=UTF-8";
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
    }
    const url = config.baseUrl().replace(/\/+$/, "") + path;
    const target = query.size ? `${url}${url.includes("?") ? "&" : "?"}${query}` : url;
    const timeoutMs = options?.timeoutMs ?? config.timeoutMs ?? 15_000;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new ConsoleError("请求超时配置无效");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(target, {
        method, headers, credentials: "same-origin", signal: controller.signal,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.status === 401) {
        config.onUnauthorized();
        throw new ConsoleError("登录状态已失效，请重新登录", { code: "401", httpStatus: 401, unauthorized: true });
      }
      const text = await response.text();
      let payload: unknown;
      try {
        payload = text ? JSON.parse(text) : undefined;
      } catch {
        throw new ConsoleError(`服务返回了无法识别的响应（HTTP ${response.status}），请检查服务状态`, { httpStatus: response.status });
      }
      if (!response.ok) {
        const env = (payload ?? {}) as Envelope;
        throw new ConsoleError(env.msg || `请求失败（HTTP ${response.status}）`, {
          code: env.code === undefined ? undefined : String(env.code), httpStatus: response.status,
        });
      }
      if (!text && response.status !== 204) throw new ConsoleError("服务返回了空响应，请重试", { httpStatus: response.status });
      return peel(payload) as T;
    } catch (error) {
      if (error instanceof ConsoleError) throw error;
      throw new ConsoleError(controller.signal.aborted
        ? `请求超时（${timeoutMs / 1000} 秒），请确认${config.serviceName}状态`
        : `无法连接${config.serviceName}，请确认服务状态`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    get: <T>(path: string, params?: Record<string, unknown>, options?: ConsoleRequestOptions) => request<T>("GET", path, undefined, params, options),
    post: <T>(path: string, body?: unknown, params?: Record<string, unknown>, options?: ConsoleRequestOptions) => request<T>("POST", path, body, params, options),
    put: <T>(path: string, body?: unknown, params?: Record<string, unknown>, options?: ConsoleRequestOptions) => request<T>("PUT", path, body, params, options),
    del: <T>(path: string, params?: Record<string, unknown>, options?: ConsoleRequestOptions) => request<T>("DELETE", path, undefined, params, options),
  };
}
