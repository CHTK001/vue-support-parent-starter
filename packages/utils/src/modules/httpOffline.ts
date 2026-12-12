/**
 * HTTP 离线缓冲与断网队列（@repo/utils）
 *
 * <p>落盘与加密全部在独立 Web Worker（{@link HttpOfflineWorkerClient}）中完成：
 * 主线程只负责网络请求与重放编排，IndexedDB 和 wasm AES 都不占用页面主线程。</p>
 *
 * <ol>
 *   <li><b>查询缓冲</b>：GET/HEAD 的成功响应交给 Worker 加密后写入 IndexedDB；
 *       再次请求网络不可用（断网、连接被拒、超时）就回读最近一次成功结果。</li>
 *   <li><b>断网队列</b>：写请求（POST/PUT/PATCH/DELETE）在<b>确定断开</b>时入队，
 *       浏览器恢复网络后由主线程按创建时间串行重放；服务端 4xx/5xx 与超时都不入队。</li>
 * </ol>
 *
 * <h3>开关层级</h3>
 * <ul>
 *   <li>总开关：app.yaml {@code httpConfig.offline.enable}（或 {@code createHttp({ offline }) }）</li>
 *   <li>能力默认值：{@code offline.buffer} / {@code offline.queue} / {@code offline.encrypt}</li>
 *   <li>单请求覆盖：{@code http.get(url).buffer(false)} / {@code http.post(url).offlineQueue(true)}</li>
 * </ul>
 *
 * <h3>边界（刻意不做的事）</h3>
 * <ul>
 *   <li>不缓存二进制 / 流式响应；不缓存超过 {@link MAX_CACHE_BYTES} 的 JSON。</li>
 *   <li>FormData / Blob / ArrayBuffer 等不可结构化的请求体不入队（保持原错误）。</li>
 *   <li>缓存按登录用户隔离（key 带 userId，加密开启时再取 SHA-256）。</li>
 *   <li>重放只按 HTTP 结果判定成功，业务层的 {@code success:false} 无法在这里感知。</li>
 *   <li>落盘加密依赖 wasm 加密桥与 {@code storageConfig.key}；任一缺失时拒绝落盘，
 *       不会退回明文。</li>
 * </ul>
 *
 * @author CH
 * @since 2026/12
 */
import type {
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  InternalAxiosRequestConfig,
  Method,
  ResponseType,
} from "axios";
import { getConfig, getCurrentUserId } from "@repo/config";
import { tryOnScopeDispose } from "@vueuse/core";
import { ref, type Ref } from "vue";
import { getWasmCryptoBridge } from "./cryptoBridge";
import { log } from "../log";
import type { HttpMetaConfig, HttpOfflineOptions } from "../types";
import {
  createHttpOfflineWorker,
  type HttpOfflineWorkerClient,
} from "./httpOffline.workerClient";
import { scriptCacheDbName } from "./scriptLoader";
import type {
  DecryptedQueueItem,
  StoredRequestConfig,
} from "./httpOffline.worker.types";

/* ==================== 配置 ==================== */

/** 归一化后的离线配置（全部字段有值） */
export interface ResolvedHttpOfflineOptions {
  enable: boolean;
  buffer: boolean;
  queue: boolean;
  encrypt: boolean;
  bufferTtl: number;
  maxBufferEntries: number;
  maxQueueSize: number;
  maxRetries: number;
  drainDelay: number;
  dbName: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** 单条查询缓存的最大 JSON 长度（约 2MB），超过不落库 */
const MAX_CACHE_BYTES = 2 * 1024 * 1024;
/** 请求体结构化深度上限，防止深对象扫描 */
const MAX_BODY_DEPTH = 8;

/** 默认离线配置（与 app.example.yaml httpConfig.offline 保持一致） */
const DEFAULT_OFFLINE_OPTIONS: Omit<ResolvedHttpOfflineOptions, "dbName"> = {
  enable: false,
  buffer: true,
  queue: true,
  encrypt: true,
  bufferTtl: DAY_MS,
  maxBufferEntries: 200,
  maxQueueSize: 100,
  maxRetries: 3,
  drainDelay: 1000,
};

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickNumber(value: unknown, fallback: number, min: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= min ? value : fallback;
}

/** 缺省库名：按应用 systemCode 隔离（同源部署多个前端应用时互不串库） */
function defaultDbName(): string {
  const systemCode = getConfig().app?.systemCode;
  return `koi-http-offline-${systemCode || "system"}`;
}

/**
 * 归一化离线配置。
 *
 * <p>任何字段缺失 / 类型不对都回落到默认值；`enable` 缺省 false，
 * 保证未显式开启的应用行为与改动前逐字节一致。</p>
 */
export function resolveHttpOfflineOptions(
  raw?: HttpOfflineOptions | null,
): ResolvedHttpOfflineOptions {
  return {
    enable: pickBoolean(raw?.enable, DEFAULT_OFFLINE_OPTIONS.enable),
    buffer: pickBoolean(raw?.buffer, DEFAULT_OFFLINE_OPTIONS.buffer),
    queue: pickBoolean(raw?.queue, DEFAULT_OFFLINE_OPTIONS.queue),
    encrypt: pickBoolean(raw?.encrypt, DEFAULT_OFFLINE_OPTIONS.encrypt),
    bufferTtl: pickNumber(raw?.bufferTtl, DEFAULT_OFFLINE_OPTIONS.bufferTtl, 0),
    maxBufferEntries: Math.max(
      1,
      Math.floor(pickNumber(raw?.maxBufferEntries, DEFAULT_OFFLINE_OPTIONS.maxBufferEntries, 1)),
    ),
    maxQueueSize: Math.max(
      1,
      Math.floor(pickNumber(raw?.maxQueueSize, DEFAULT_OFFLINE_OPTIONS.maxQueueSize, 1)),
    ),
    maxRetries: Math.max(1, Math.floor(pickNumber(raw?.maxRetries, DEFAULT_OFFLINE_OPTIONS.maxRetries, 1))),
    drainDelay: pickNumber(raw?.drainDelay, DEFAULT_OFFLINE_OPTIONS.drainDelay, 0),
    dbName: typeof raw?.dbName === "string" && raw.dbName.trim() ? raw.dbName.trim() : defaultDbName(),
  };
}

/** 重放 / 记录时使用的请求配置（带上业务 hc 标记） */
type OfflineRequestConfig = AxiosRequestConfig & { hc?: HttpMetaConfig };

/* ==================== 状态与事件 ==================== */

/** 离线缓冲状态 */
export interface HttpOfflineStatus {
  /** 总开关是否开启 */
  enabled: boolean;
  /** 当前是否认为网络可用 */
  online: boolean;
  /** 队列中待重放的请求数 */
  pending: number;
  /** 本地查询缓存条数（诊断用，未开启时缺省） */
  cached?: number;
  /** 最近一次动作 */
  lastAction?: "queued" | "replayed" | "dropped" | "cache-hit" | "online" | "offline" | "count";
  /** 相关请求 ID（队列动作时） */
  queueId?: string;
  /** 可读说明（失败原因等） */
  message?: string;
}

type StatusListener = (status: HttpOfflineStatus) => void;

const statusListeners = new Set<StatusListener>();

/** 订阅离线状态变化；返回取消订阅函数 */
export function onHttpOfflineStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

function emitStatus(status: HttpOfflineStatus): void {
  for (const listener of Array.from(statusListeners)) {
    try {
      listener(status);
    } catch {
      // 订阅者异常隔离：不能让 UI 回调影响请求主链路
    }
  }
}

/* ==================== 分类判定 ==================== */

/** 是否为「没有拿到任何 HTTP 响应」的网络失败（断网 / 连接被拒 / 超时） */
export function isNetworkFailure(error: unknown): boolean {
  const e = error as {
    code?: string;
    response?: unknown;
    message?: string;
    isAxiosError?: boolean;
  } | null;
  // 调用方主动取消（组件卸载、快速切换）不能回读缓存，也不能入队
  if (e?.code === "ERR_CANCELED") return false;
  // 服务端已经应答（4xx/5xx 由 axios 抛出）→ 不是网络问题
  if (e?.response) return false;
  if (e?.code === "ECONNABORTED" || e?.code === "ETIMEDOUT" || e?.code === "ERR_NETWORK") {
    return true;
  }
  const message = typeof e?.message === "string" ? e.message : "";
  return /Network Error|fetch failed|ECONNREFUSED|ECONNRESET|ERR_NETWORK|Failed to fetch|timeout/i.test(
    message,
  );
}

/**
 * 是否为「确定断开」的网络失败（排除超时）。
 *
 * <p>写请求只有在确定断开时才入队：超时意味着请求可能已经被后端处理，
 * 重放会造成重复创建。读请求超时回读缓存则没有这个风险。</p>
 */
export function isDisconnectedFailure(error: unknown): boolean {
  if (!isNetworkFailure(error)) return false;
  const e = error as { code?: string; message?: string } | null;
  if (e?.code === "ECONNABORTED" || e?.code === "ETIMEDOUT") return false;
  const message = typeof e?.message === "string" ? e.message : "";
  if (/timeout/i.test(message)) return false;
  return true;
}

/** 是否为主动取消（不回读缓存、不重试） */
export function isRequestCanceled(error: unknown): boolean {
  const e = error as { code?: string; name?: string } | null;
  return e?.code === "ERR_CANCELED" || e?.name === "CanceledError" || e?.name === "AbortError";
}

/** 取 HTTP 状态码（无响应时返回 0） */
function httpStatusOf(error: unknown): number {
  const e = error as { response?: { status?: number } } | null;
  return typeof e?.response?.status === "number" ? e.response.status : 0;
}

function errorMessage(error: unknown): string {
  const e = error as { message?: string } | null;
  return typeof e?.message === "string" && e.message ? e.message : String(error);
}

/* ==================== 序列化工具 ==================== */

/** 递归排序对象键，保证同一组参数生成稳定 key */
function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) out[key] = sortValue(source[key]);
    return out;
  }
  return value;
}

function stableStringify(value: unknown): string {
  if (value === undefined || value === null) return "";
  try {
    return JSON.stringify(sortValue(value));
  } catch {
    return "";
  }
}

/**
 * 请求体是否可安全写入 IndexedDB。
 *
 * <p>只接受 JSON 可表达的纯数据；FormData / Blob / ArrayBuffer / URLSearchParams
 * 等不可结构化（或会丢内容）的类型一律拒绝，让调用方拿到原始网络错误而不是
 * 一条重放时才失败的脏队列。</p>
 */
export function isStructurableBody(value: unknown, depth = 0): boolean {
  if (depth > MAX_BODY_DEPTH) return false;
  if (value === null || value === undefined) return true;
  const type = typeof value;
  if (type === "string" || type === "number" || type === "boolean") return true;
  if (type !== "object") return false;
  if (value instanceof Date) return true;
  if (typeof FormData !== "undefined" && value instanceof FormData) return false;
  if (typeof Blob !== "undefined" && value instanceof Blob) return false;
  if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) return false;
  if (ArrayBuffer.isView(value)) return false;
  if (Array.isArray(value)) {
    return value.every((item) => isStructurableBody(item, depth + 1));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value as Record<string, unknown>).every((item) =>
    isStructurableBody(item, depth + 1),
  );
}

/** 会被请求拦截器/鉴权链路重新生成的请求头，入队前剔除避免携带过期凭据 */
const REGENERATED_HEADERS = new Set([
  "authorization",
  "cookie",
  "x-oauth-token",
  "x-csrf-token",
  "x-xsrf-token",
  "x-sign",
  "x-timestamp",
  "x-nonce",
  "x-req-fingerprint",
]);

function extractHeaders(config: AxiosRequestConfig): Record<string, string> | undefined {
  const raw = config.headers as
    | { toJSON?: () => Record<string, unknown> }
    | Record<string, unknown>
    | undefined;
  if (!raw) return undefined;
  const plain = typeof raw.toJSON === "function" ? raw.toJSON() : raw;
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(plain)) {
    if (typeof value !== "string") continue;
    if (REGENERATED_HEADERS.has(key.toLowerCase())) continue;
    headers[key] = value;
  }
  return Object.keys(headers).length ? headers : undefined;
}

/* ==================== 响应构造 ==================== */

/** 用缓存内容构造 axios 响应（保持与真实响应同形，unwrapResult 可继续解包） */
export function cachedQueryResponse(
  cached: { payload?: unknown; status: number },
  config: AxiosRequestConfig,
): AxiosResponse {
  return {
    data: cached.payload,
    status: cached.status || 200,
    statusText: "OK (offline-cache)",
    // 让页面能识别「这不是实时数据」：按需读取该头提示「离线缓存」或自行禁用操作
    headers: { "x-http-offline": "cache" },
    config: config as InternalAxiosRequestConfig,
  };
}

/** 用入队记录构造成功响应，让调用方像普通成功一样继续（data 内带 queueId） */
export function queuedRequestResponse(
  queued: { id: string; method: string; url?: string; label?: string },
  config: AxiosRequestConfig,
): AxiosResponse {
  return {
    data: {
      code: "00000",
      success: true,
      msg: "网络不可用，请求已加入离线队列，恢复网络后自动提交",
      data: {
        queued: true,
        queueId: queued.id,
        method: queued.method,
        url: queued.url ?? queued.label ?? "",
      },
    },
    status: 202,
    statusText: "Accepted (offline-queue)",
    headers: { "x-http-offline": "queue" },
    config: config as InternalAxiosRequestConfig,
  };
}

/* ==================== 运行时 ==================== */

function browserOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

function uidOf(): string {
  try {
    return getCurrentUserId() || "anonymous";
  } catch {
    return "anonymous";
  }
}

function queueId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${Date.now().toString(36)}-${random}`;
}

/** 落盘加密密钥：复用 app.yaml storageConfig.key（与 localStorage 加密同一把） */
function storageKeyValue(): string {
  const key = getConfig().storage?.key;
  return typeof key === "string" ? key.trim() : "";
}

/** 队列展示标签：只留路径，去掉可能含敏感值的查询串 */
function plainLabel(url: string): string {
  const index = url.indexOf("?");
  return index >= 0 ? url.slice(0, index) : url;
}

/**
 * 离线运行时：持有 axios 实例、Worker 客户端、在线状态与重放锁。
 *
 * <p>全局只保留一个（见 {@link configureHttpOffline}）。IndexedDB 与加密在 Worker 内；
 * 主线程只做网络与编排。</p>
 */
export class HttpOfflineRuntime {
  private instance: AxiosInstance;
  readonly options: ResolvedHttpOfflineOptions;

  private workerClient: HttpOfflineWorkerClient | null = null;
  private workerFailed = false;
  private cryptoWarned = false;

  private networkDown = false;
  private pendingCount = 0;
  private draining = false;
  private disposed = false;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly onlineHandler = (): void => {
    this.networkDown = false;
    emitStatus(this.statusWith("online"));
    this.scheduleDrain();
  };

  private readonly offlineHandler = (): void => {
    this.networkDown = true;
    if (this.drainTimer) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    emitStatus(this.statusWith("offline", undefined, "浏览器已离线"));
  };

  constructor(instance: AxiosInstance, options: ResolvedHttpOfflineOptions) {
    this.instance = instance;
    this.options = options;
    this.networkDown = !browserOnline();
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onlineHandler);
      window.addEventListener("offline", this.offlineHandler);
    }
    // 刷新页面后队列里可能还有上次未提交的写请求：等应用装配完成后自动补交
    void this.refreshPending(true).then(() => this.scheduleDrain());
  }

  /** 同一份配置换了 axios 实例（多入口共用一个管线）时只更新引用，保留队列与缓存 */
  useInstance(instance: AxiosInstance): void {
    this.instance = instance;
  }

  /** 配置是否与当前运行时的归一化结果一致（不含 dbName 之外的实例差异） */
  matches(options: ResolvedHttpOfflineOptions): boolean {
    return (
      options.dbName === this.options.dbName &&
      options.buffer === this.options.buffer &&
      options.queue === this.options.queue &&
      options.encrypt === this.options.encrypt &&
      options.bufferTtl === this.options.bufferTtl &&
      options.maxBufferEntries === this.options.maxBufferEntries &&
      options.maxQueueSize === this.options.maxQueueSize &&
      options.maxRetries === this.options.maxRetries &&
      options.drainDelay === this.options.drainDelay
    );
  }

  dispose(): void {
    this.disposed = true;
    if (this.drainTimer) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    this.workerClient?.dispose();
    this.workerClient = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onlineHandler);
      window.removeEventListener("offline", this.offlineHandler);
    }
  }

  /** 当前是否认为网络可用（浏览器状态 + 最近一次请求失败） */
  isOnline(): boolean {
    return !this.networkDown && browserOnline();
  }

  markOnline(): void {
    if (this.networkDown) {
      this.networkDown = false;
      emitStatus(this.statusWith("online"));
    }
    if (this.pendingCount > 0) this.scheduleDrain();
  }

  markOffline(): void {
    if (!this.networkDown) {
      this.networkDown = true;
      emitStatus(this.statusWith("offline"));
    }
  }

  /* ---------- Worker 生命周期 ---------- */

  /**
   * 按需创建 Worker。
   *
   * <p>加密开启时要求：wasm 加密桥已安装（提供 wasm 脚本 URL）、`storageConfig.key`
   * 非空、浏览器支持 Worker。任一不满足就不创建，**不会退回主线程明文落盘**。</p>
   */
  private ensureWorker(): HttpOfflineWorkerClient | null {
    if (this.workerClient) {
      return this.workerClient.available ? this.workerClient : null;
    }
    if (this.workerFailed || this.disposed) return null;

    const bridge = getWasmCryptoBridge();
    const key = storageKeyValue();
    const wasmScriptUrl = bridge?.wasmScriptUrl ?? "";
    // Worker 内没有页面 location；主线先把相对地址按当前页面解析成绝对地址，
    // 保证它与主线程 scriptLoader 使用同一缓存键。
    const wasmUrl = wasmScriptUrl
      ? new URL(wasmScriptUrl, typeof location !== "undefined" ? location.href : undefined).href
      : "";

    if (this.options.encrypt && (!bridge || !key || !wasmUrl)) {
      this.workerFailed = true;
      if (!this.cryptoWarned) {
        this.cryptoWarned = true;
        log.warn(
          "httpOffline",
          "落盘加密已开启，但 wasm 加密桥/storageConfig.key/wasm 脚本地址缺失，离线缓存与队列暂不启用（不会退回明文）",
        );
      }
      return null;
    }

    const client = createHttpOfflineWorker({
      dbName: this.options.dbName,
      key,
      encrypt: this.options.encrypt,
      wasmUrl,
      maxQueueSize: this.options.maxQueueSize,
      scriptCacheDbName: scriptCacheDbName(),
    });
    if (!client) {
      this.workerFailed = true;
      log.warn("httpOffline", "浏览器不支持 Web Worker，离线缓存与队列暂不启用");
      return null;
    }
    this.workerClient = client;
    return client;
  }

  /** 取已就绪的 Worker；未初始化完成或已失败返回 null */
  private async readyWorker(): Promise<HttpOfflineWorkerClient | null> {
    const client = this.ensureWorker();
    if (!client) return null;
    if (!(await client.whenReady())) {
      this.workerFailed = true;
      return null;
    }
    return client;
  }

  /* ---------- 查询缓冲 ---------- */

  /** 生成查询缓存 key：用户 + 方法 + 地址 + 参数；加密开启时取 SHA-256，避免查询串明文落盘 */
  queryKey(config: AxiosRequestConfig): string {
    const method = String(config.method ?? "GET").toUpperCase();
    const url = config.url ?? "";
    const params = stableStringify(config.params);
    const raw = `${uidOf()}|${method} ${url}${params ? `?${params}` : ""}`;
    if (!this.options.encrypt) return raw;
    const bridge = getWasmCryptoBridge();
    const key = storageKeyValue();
    if (!bridge || !key) return raw;
    try {
      return bridge.sha256Hex(`${key}|${raw}`);
    } catch {
      return raw;
    }
  }

  async saveQuery(
    key: string,
    config: AxiosRequestConfig,
    response: AxiosResponse,
  ): Promise<void> {
    if (!key || this.disposed) return;
    try {
      const responseType = String(config.responseType ?? "");
      if (responseType && responseType !== "json" && responseType !== "text") return;
      if (!isStructurableBody(response.data)) return;
      const serialized = JSON.stringify(response.data);
      // 204 / undefined 响应体序列化结果是 undefined，取 length 会抛错
      if (typeof serialized !== "string" || serialized.length > MAX_CACHE_BYTES) return;
      const client = await this.readyWorker();
      if (!client) return;
      await client.saveQuery({
        key,
        method: String(config.method ?? "GET").toUpperCase(),
        status: typeof response.status === "number" ? response.status : 200,
        payload: serialized,
        ttl: this.options.bufferTtl,
      });
      await client.pruneQueries(this.options.maxBufferEntries);
    } catch (error) {
      log.debug("httpOffline", `写入查询缓存失败：${errorMessage(error)}`);
    }
  }

  /** 读取查询缓存；命中即返回服务端原始响应体，过期/缺失返回 null */
  async loadQuery(key: string): Promise<{ status: number; payload: unknown } | null> {
    if (!key || this.disposed) return null;
    try {
      const client = await this.readyWorker();
      if (!client) return null;
      return await client.loadQuery(key);
    } catch (error) {
      log.debug("httpOffline", `读取查询缓存失败：${errorMessage(error)}`);
      return null;
    }
  }

  /** 查询缓存条数（诊断 / 设置页展示用） */
  async cachedCount(): Promise<number> {
    try {
      const client = await this.readyWorker();
      return client ? await client.countQueries() : 0;
    } catch {
      return 0;
    }
  }

  /* ---------- 断网队列 ---------- */

  /**
   * 把一次写请求放入队列。
   *
   * @returns 入队记录；请求体不可序列化 / Worker 不可用 / 写入失败时返回 null
   */
  async enqueue(
    config: AxiosRequestConfig,
  ): Promise<{ id: string; method: string; label: string } | null> {
    if (this.disposed) return null;
    if (!isStructurableBody(config.data)) {
      emitStatus(
        this.statusWith("dropped", undefined, "请求体无法结构化存储（FormData/Blob 等），未加入离线队列"),
      );
      return null;
    }
    try {
      const client = await this.readyWorker();
      if (!client) return null;
      const method = String(config.method ?? "POST").toUpperCase();
      const url = config.url ?? "";
      const stored: StoredRequestConfig = {
        url,
        headers: extractHeaders(config),
        params: isStructurableBody(config.params) ? config.params : undefined,
        data: config.data ?? undefined,
        hc: (config as OfflineRequestConfig).hc,
        timeout: config.timeout,
        responseType: typeof config.responseType === "string" ? config.responseType : undefined,
      };
      const entry = {
        id: queueId(),
        uid: uidOf(),
        method,
        label: plainLabel(url),
        createdAt: Date.now(),
        retries: 0,
      };
      await client.enqueue({ ...entry, config: JSON.stringify(stored) });
      await this.refreshPending();
      emitStatus(this.statusWith("queued", entry.id, `已加入离线队列：${method} ${entry.label}`));
      return entry;
    } catch (error) {
      log.warn("httpOffline", `请求入队失败：${errorMessage(error)}`);
      return null;
    }
  }

  /**
   * 重放队列（同一时刻只跑一轮）。
   *
   * <p>逐条发送；遇到网络不通立即停止并保留剩余条目，等下一次 online 事件再试。
   * 4xx / 鉴权失败视为终态丢弃，5xx 计入重试次数，超过上限丢弃。</p>
   *
   * @returns 本轮成功重放的条数
   */
  async drain(): Promise<number> {
    if (this.draining || this.disposed) return 0;
    if (!this.isOnline()) return 0;
    try {
      const client = await this.readyWorker();
      if (!client) return 0;
      this.draining = true;
      const { items, broken } = await client.listQueue(uidOf());
      for (const brokenId of broken) {
        await client.removeQueue(brokenId);
      }
      let replayed = 0;
      for (const item of items) {
        if (this.disposed || !this.isOnline()) break;
        const outcome = await this.replay(item);
        if (outcome === "replayed") {
          await client.removeQueue(item.id);
          replayed += 1;
          emitStatus(this.statusWith("replayed", item.id, `已补交：${item.method} ${item.label}`));
          continue;
        }
        if (outcome === "offline") {
          this.markOffline();
          break;
        }
        if (outcome === "retry") {
          const retries = item.retries + 1;
          if (retries >= this.options.maxRetries) {
            await client.removeQueue(item.id);
            emitStatus(
              this.statusWith(
                "dropped",
                item.id,
                `重放失败已达 ${retries} 次，移出队列：${item.label}`,
              ),
            );
          } else {
            await client.updateRetry(item.id, retries);
          }
          continue;
        }
        // drop：服务端拒绝或无法解密，保留重放只会反复失败
        await client.removeQueue(item.id);
        emitStatus(this.statusWith("dropped", item.id, `服务端拒绝补交：${item.method} ${item.label}`));
      }
      return replayed;
    } catch (error) {
      log.warn("httpOffline", `重放离线队列失败：${errorMessage(error)}`);
      return 0;
    } finally {
      this.draining = false;
      await this.refreshPending();
    }
  }

  private async replay(
    item: DecryptedQueueItem,
  ): Promise<"replayed" | "drop" | "retry" | "offline"> {
    const config = item.config;
    try {
      await this.instance.request({
        method: item.method as Method,
        url: config.url,
        headers: config.headers,
        params: config.params,
        data: config.data,
        hc: config.hc,
        timeout: config.timeout,
        responseType: config.responseType as ResponseType | undefined,
      } as OfflineRequestConfig);
      return "replayed";
    } catch (error) {
      if (isRequestCanceled(error)) return "retry";
      if (isDisconnectedFailure(error)) return "offline";
      if (isNetworkFailure(error)) return "retry";
      const status = httpStatusOf(error);
      log.warn(
        "httpOffline",
        `补交失败（${item.method} ${item.label}）：HTTP ${status || "-"} ${errorMessage(error)}`,
      );
      // 鉴权过期 / 限流 / 超时 / 5xx 都可能稍后恢复，计入重试；
      // 其余 4xx（参数或业务规则拒绝）重放只会反复失败，直接丢弃。
      if (status === 401 || status === 403 || status === 408 || status === 429 || status >= 500) {
        return "retry";
      }
      return "drop";
    }
  }

  /**
   * 安排一次延迟重放。
   *
   * <p>不立即发：恢复网络的瞬间鉴权 / 加密 / 配置链路可能还没就绪，
   * 延迟 {@code drainDelay} 毫秒可显著降低「刚联网就把队列打成 401」的概率。</p>
   */
  scheduleDrain(): void {
    if (
      this.disposed ||
      this.drainTimer ||
      !this.isOnline() ||
      this.pendingCount <= 0
    ) {
      return;
    }
    this.drainTimer = setTimeout(() => {
      this.drainTimer = null;
      void this.drain();
    }, this.options.drainDelay);
  }

  /** 队列条数（force=true 时强制回源计数） */
  async pending(force = false): Promise<number> {
    if (force || !this.pendingCount) await this.refreshPending(false);
    return this.pendingCount;
  }

  private async refreshPending(emit = false): Promise<void> {
    try {
      const client = await this.readyWorker();
      this.pendingCount = client ? await client.countQueue(uidOf()) : 0;
    } catch {
      this.pendingCount = 0;
    }
    if (emit) emitStatus(this.statusWith("count"));
  }

  /** 当前状态快照 */
  status(): HttpOfflineStatus {
    return {
      enabled: true,
      online: this.isOnline(),
      pending: this.pendingCount,
    };
  }

  private statusWith(
    lastAction: HttpOfflineStatus["lastAction"],
    queueId?: string,
    message?: string,
  ): HttpOfflineStatus {
    return {
      enabled: true,
      online: this.isOnline(),
      pending: this.pendingCount,
      lastAction,
      queueId,
      message,
    };
  }

  /** 清空查询缓存与待重放队列（登出 / 测试数据清理用） */
  async clearAll(): Promise<void> {
    try {
      const client = await this.readyWorker();
      await client?.clearAll();
      await this.refreshPending();
    } catch (error) {
      log.warn("httpOffline", `清空离线数据失败：${errorMessage(error)}`);
    }
  }
}

/* ==================== 单例与入口 ==================== */

let activeRuntime: HttpOfflineRuntime | null = null;

/**
 * 装配（或复用）全局离线运行时。
 *
 * @param instance 用于重放的 axios 实例（须带鉴权/加密拦截器）
 * @param raw 原始配置；`enable !== true` 时返回 null 并卸载现有运行时
 */
export function configureHttpOffline(
  instance: AxiosInstance,
  raw?: HttpOfflineOptions | null,
): HttpOfflineRuntime | null {
  const options = resolveHttpOfflineOptions(raw);
  // 总开关关闭只影响当前调用方：不拆除已经启用的全局运行时。
  if (!options.enable) return null;
  if (activeRuntime && activeRuntime.options.dbName === options.dbName && activeRuntime.matches(options)) {
    activeRuntime.useInstance(instance);
    return activeRuntime;
  }
  disposeHttpOffline();
  activeRuntime = new HttpOfflineRuntime(instance, options);
  return activeRuntime;
}

/** 当前运行时（未开启时为 null） */
export function getHttpOfflineRuntime(): HttpOfflineRuntime | null {
  return activeRuntime;
}

/** 卸载运行时并移除 online/offline 监听（总开关关闭 / 应用销毁时调用） */
export function disposeHttpOffline(): void {
  activeRuntime?.dispose();
  activeRuntime = null;
}

/** 读取状态（未开启时返回 enabled=false 的空态） */
export async function getHttpOfflineStatus(): Promise<HttpOfflineStatus> {
  if (!activeRuntime) {
    return { enabled: false, online: browserOnline(), pending: 0 };
  }
  return {
    ...activeRuntime.status(),
    pending: await activeRuntime.pending(),
    cached: await activeRuntime.cachedCount(),
  };
}

/** 手动触发一次重放，返回成功补交条数 */
export async function flushHttpOfflineQueue(): Promise<number> {
  return activeRuntime ? activeRuntime.drain() : 0;
}

/** 清空离线缓存与队列 */
export async function clearHttpOfflineData(): Promise<void> {
  await activeRuntime?.clearAll();
}

/**
 * Vue 侧状态封装（设置页 / 顶栏「待补交 N 条」等场景直接消费）。
 *
 * <p>只读状态 + 手动刷新/补交/清空；写入仍由 http() 自动完成。</p>
 */
export function useHttpOffline(): {
  enabled: Ref<boolean>;
  online: Ref<boolean>;
  pending: Ref<number>;
  last: Ref<HttpOfflineStatus | null>;
  refresh: () => Promise<void>;
  flush: () => Promise<number>;
  clear: () => Promise<void>;
} {
  const enabled = ref(false);
  const online = ref(browserOnline());
  const pending = ref(0);
  const last = ref<HttpOfflineStatus | null>(null) as Ref<HttpOfflineStatus | null>;

  const refresh = async (): Promise<void> => {
    const status = await getHttpOfflineStatus();
    enabled.value = status.enabled;
    online.value = status.online;
    pending.value = status.pending;
    last.value = status;
  };

  const unsubscribe = onHttpOfflineStatus((status) => {
    enabled.value = status.enabled;
    online.value = status.online;
    pending.value = status.pending;
    last.value = status;
  });
  tryOnScopeDispose(unsubscribe);
  void refresh();

  return {
    enabled,
    online,
    pending,
    last,
    refresh,
    flush: flushHttpOfflineQueue,
    clear: clearHttpOfflineData,
  };
}
