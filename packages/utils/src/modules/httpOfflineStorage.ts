/**
 * HTTP 离线存储（仅 IndexedDB 读写，不含加密）
 *
 * <p>同一份实现同时供两种宿主使用：</p>
 * <ul>
 *   <li>{@code httpOffline.worker.ts} —— 默认宿主，异步独立线程；</li>
 *   <li>{@code DirectOfflineStore} —— Worker 不可用时的主线程兜底。</li>
 * </ul>
 *
 * <p>加密在主线程经 wasm 加密桥完成，本模块只接触密文/明文条目，不引入第二套加密。</p>
 */
import { createDexieStore, type DexieStore } from "./dexie";
import type { HttpMetaConfig } from "../types";

/** 查询缓存记录（主键 = 用户 + 方法 + 地址 + 参数的哈希） */
export interface CachedQuery {
  id: string;
  method: string;
  /** 未加密时的展示地址；加密落盘时不写（避免明文 URL） */
  url?: string;
  status: number;
  /** 未加密时的原始响应体（含 {code,data,msg} 信封） */
  payload?: unknown;
  /** 加密后的响应体（base64） */
  cipher?: string;
  savedAt: number;
  ttl: number;
}

/** 断网队列记录 */
export interface QueuedRequest {
  id: string;
  uid: string;
  method: string;
  /** 未加密时的展示地址；加密落盘时只在 label 留路径 */
  url?: string;
  headers?: Record<string, string>;
  params?: unknown;
  data?: unknown;
  hc?: HttpMetaConfig;
  timeout?: number;
  responseType?: string;
  /** 加密后的完整请求描述（url/headers/params/data/hc...） */
  secret?: string;
  /** 明文展示标签（不含查询串），用于日志/状态，不含业务载荷 */
  label?: string;
  createdAt: number;
  retries: number;
}

/** Worker RPC 请求 */
/* 协议定义见 httpOffline.worker.types.ts（主线程与 Worker 共用） */

/**
 * 离线存储实现（Dexie）。
 *
 * <p>所有方法在 IndexedDB 不可用 / 表初始化失败时返回空结果而不是抛错，
 * 让业务侧表现为「没有缓存」而不是整条请求失败。</p>
 */
export class HttpOfflineStorage {
  private readonly dbName: string;
  private queryStore: DexieStore<CachedQuery> | null = null;
  private requestStore: DexieStore<QueuedRequest> | null = null;
  private initialized = false;

  constructor(dbName: string) {
    this.dbName = dbName;
  }

  /** 建表（同库多表必须一次声明完，Dexie 按库名+版本缓存连接） */
  private ensure(): boolean {
    if (this.initialized) return this.queryStore !== null && this.requestStore !== null;
    this.initialized = true;
    if (typeof indexedDB === "undefined") return false;
    try {
      const common = {
        dbName: this.dbName,
        version: 1,
        stores: { queries: "id,savedAt", requests: "id,createdAt" },
      };
      this.queryStore = createDexieStore<CachedQuery>({ ...common, tableName: "queries" });
      this.requestStore = createDexieStore<QueuedRequest>({ ...common, tableName: "requests" });
      return true;
    } catch {
      this.queryStore = null;
      this.requestStore = null;
      return false;
    }
  }

  /* ---------- 查询缓存 ---------- */

  async cachePut(entry: CachedQuery): Promise<void> {
    if (!this.ensure() || !this.queryStore) return;
    await this.queryStore.put(entry);
  }

  async cacheGet(id: string): Promise<CachedQuery | null> {
    if (!this.ensure() || !this.queryStore) return null;
    return (await this.queryStore.get(id)) ?? null;
  }

  async cacheCount(): Promise<number> {
    if (!this.ensure() || !this.queryStore) return 0;
    return this.queryStore.count();
  }

  async cacheRemove(id: string): Promise<void> {
    if (!this.ensure() || !this.queryStore) return;
    await this.queryStore.remove(id);
  }

  async cacheRemoveMany(ids: string[]): Promise<void> {
    if (!ids.length || !this.ensure() || !this.queryStore) return;
    await this.queryStore.removeAll(ids);
  }

  /** 超过上限时按最旧淘汰，返回实际删除条数 */
  async cachePrune(max: number): Promise<number> {
    if (!this.ensure() || !this.queryStore) return 0;
    const total = await this.queryStore.count();
    if (total <= max) return 0;
    const all = await this.queryStore.getAll();
    all.sort((a, b) => a.savedAt - b.savedAt);
    const excess = total - max;
    const ids = all.slice(0, excess).map((item) => item.id);
    await this.queryStore.removeAll(ids);
    return ids.length;
  }

  /* ---------- 断网队列 ---------- */

  async queuePut(entry: QueuedRequest): Promise<void> {
    if (!this.ensure() || !this.requestStore) return;
    await this.requestStore.put(entry);
  }

  async queueAll(): Promise<QueuedRequest[]> {
    if (!this.ensure() || !this.requestStore) return [];
    return this.requestStore.getAll();
  }

  async queueRemove(id: string): Promise<void> {
    if (!this.ensure() || !this.requestStore) return;
    await this.requestStore.remove(id);
  }

  async queueRemoveMany(ids: string[]): Promise<void> {
    if (!ids.length || !this.ensure() || !this.requestStore) return;
    await this.requestStore.removeAll(ids);
  }

  /** 只更新重试次数（不清掉已加密的载荷） */
  async queueUpdateRetry(id: string, retries: number): Promise<number> {
    if (!this.ensure() || !this.requestStore) return 0;
    return this.requestStore.update(id, { retries });
  }

  /** 超过上限时丢弃最旧，返回实际删除条数 */
  async queueTrim(max: number): Promise<number> {
    if (!this.ensure() || !this.requestStore) return 0;
    const total = await this.requestStore.count();
    if (total <= max) return 0;
    const all = await this.requestStore.getAll();
    all.sort((a, b) => a.createdAt - b.createdAt);
    const excess = total - max;
    const ids = all.slice(0, excess).map((item) => item.id);
    await this.requestStore.removeAll(ids);
    return ids.length;
  }

  /* ---------- 整体清理 ---------- */

  async clearAll(): Promise<void> {
    if (!this.ensure()) return;
    await this.queryStore?.clear();
    await this.requestStore?.clear();
  }
}
