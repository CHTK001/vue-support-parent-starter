/**
 * HTTP 离线 Worker 的主线程客户端。
 *
 * <p>负责创建/销毁 Worker、把请求转成 RPC、处理超时与错误；IndexedDB 与加密
 * 全部在 Worker 内完成。Worker 不可用（CSP / 老浏览器 / 初始化失败）时返回 null，
 * 上层据此关闭离线落盘而不是退回明文。</p>
 */
import type {
  DecryptedQueueItem,
  OfflineWorkerRequest,
  OfflineWorkerResponse,
  StoredRequestConfig,
} from "./httpOffline.worker.types";

/** Worker RPC 超时（毫秒）；IndexedDB 首次打开可能较慢 */
const DEFAULT_TIMEOUT = 30000;

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface HttpOfflineWorkerOptions {
  dbName: string;
  key: string;
  encrypt: boolean;
  wasmUrl: string;
  maxQueueSize?: number;
  timeout?: number;
  /** 脚本缓存库名（与主线 `scriptLoader` 共用同一库同一条目） */
  scriptCacheDbName?: string;
}

/**
 * 创建离线 Worker；环境不支持或构造失败时返回 null。
 */
export function createHttpOfflineWorker(
  options: HttpOfflineWorkerOptions,
): HttpOfflineWorkerClient | null {
  if (typeof Worker === "undefined" || typeof URL === "undefined") return null;
  try {
    return new HttpOfflineWorkerClient(options);
  } catch {
    return null;
  }
}

export class HttpOfflineWorkerClient {
  private readonly worker: Worker;
  private readonly timeout: number;
  private readonly pending = new Map<number, PendingCall>();
  private sequence = 0;
  private disposed = false;
  private failed = false;
  private readonly ready: Promise<boolean>;

  constructor(options: HttpOfflineWorkerOptions) {
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT;
    this.worker = new Worker(new URL("./httpOffline.worker.ts", import.meta.url), {
      type: "module",
      name: "koi-http-offline",
    });
    this.worker.onmessage = (event: MessageEvent<OfflineWorkerResponse>) => {
      this.settle(event.data);
    };
    this.worker.onerror = () => {
      this.failAll(new Error("离线 Worker 运行失败"));
    };
    this.worker.onmessageerror = () => {
      this.failAll(new Error("离线 Worker 消息无法反序列化"));
    };
    this.ready = this.call<boolean>("init", {
      dbName: options.dbName,
      key: options.key,
      encrypt: options.encrypt,
      wasmUrl: options.wasmUrl,
      maxQueueSize: options.maxQueueSize,
      scriptCacheDbName: options.scriptCacheDbName,
    }).then(
      () => true,
      () => {
        this.failed = true;
        return false;
      },
    );
  }

  /** Worker 是否仍然可用（初始化失败 / 运行错误后为 false） */
  get available(): boolean {
    return !this.disposed && !this.failed;
  }

  /** 等初始化完成；返回 false 表示不可用 */
  async whenReady(): Promise<boolean> {
    return this.ready;
  }

  /** 保存查询缓存（payload 为明文 JSON，Worker 内加密） */
  async saveQuery(input: {
    key: string;
    method: string;
    status: number;
    payload: string;
    ttl: number;
  }): Promise<boolean> {
    await this.call<boolean>("saveQuery", input);
    return true;
  }

  /** 读取查询缓存；命中返回服务端原始响应体 */
  async loadQuery(
    key: string,
  ): Promise<{ status: number; payload: unknown } | null> {
    return this.call<{ status: number; payload: unknown } | null>("loadQuery", { key });
  }

  async deleteQuery(key: string): Promise<void> {
    await this.call("deleteQuery", { key });
  }

  async countQueries(): Promise<number> {
    return this.call<number>("countQueries", {});
  }

  async pruneQueries(max: number): Promise<void> {
    await this.call("pruneQueries", { max });
  }

  /** 入队（config 为明文 JSON，Worker 内加密） */
  async enqueue(entry: {
    id: string;
    uid: string;
    method: string;
    label: string;
    createdAt: number;
    retries: number;
    config: string;
  }): Promise<boolean> {
    await this.call<boolean>("enqueue", { entry });
    return true;
  }

  /** 列出当前用户的待重放条目；`broken` 为解不开、应由调用方删除的 ID */
  async listQueue(
    uid: string,
  ): Promise<{ items: DecryptedQueueItem[]; broken: string[] }> {
    return this.call<{ items: DecryptedQueueItem[]; broken: string[] }>("listQueue", { uid });
  }

  async updateRetry(id: string, retries: number): Promise<void> {
    await this.call("updateRetry", { id_value: id, retries });
  }

  async removeQueue(id: string): Promise<void> {
    await this.call("removeQueue", { id_value: id });
  }

  async countQueue(uid: string): Promise<number> {
    return this.call<number>("countQueue", { uid });
  }

  async clearAll(): Promise<void> {
    await this.call("clearAll", {});
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.failAll(new Error("离线 Worker 已关闭"));
    this.worker.terminate();
  }

  /** 发送 RPC 并等待响应 */
  private call<T = unknown>(
    op: OfflineWorkerRequest["op"],
    payload: Record<string, unknown>,
  ): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("离线 Worker 已关闭"));
    if (this.failed) return Promise.reject(new Error("离线 Worker 不可用"));
    const id = ++this.sequence;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`离线 Worker 超时：${op}`));
      }, this.timeout);
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      try {
        this.worker.postMessage({ id, op, ...payload } as OfflineWorkerRequest);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private settle(response: OfflineWorkerResponse): void {
    const pending = this.pending.get(response.id);
    if (!pending) return;
    this.pending.delete(response.id);
    clearTimeout(pending.timer);
    if (response.ok) {
      pending.resolve(response.result);
    } else {
      const failure = response as Extract<OfflineWorkerResponse, { ok: false }>;
      pending.reject(new Error(failure.error));
    }
  }

  private failAll(error: Error): void {
    this.failed = true;
    for (const [id, pending] of Array.from(this.pending.entries())) {
      this.pending.delete(id);
      clearTimeout(pending.timer);
      pending.reject(error);
    }
  }
}

/** 把主线程的 axios 配置裁剪成可发送给 Worker 的纯数据（url/headers/params/body/hc） */
export function toStoredRequestConfig(config: {
  url?: string;
  headers?: unknown;
  params?: unknown;
  data?: unknown;
  hc?: unknown;
  timeout?: number;
  responseType?: string;
}): StoredRequestConfig {
  return {
    url: config.url ?? "",
    headers: config.headers as Record<string, string> | undefined,
    params: config.params,
    data: config.data,
    hc: config.hc as StoredRequestConfig["hc"],
    timeout: config.timeout,
    responseType: config.responseType,
  };
}
