/**
 * 远程脚本存储加载器（@repo/utils，主线程入口）
 *
 * <p>把可复用的 JS 脚本（wasm 胶水、第三方 vendor chunk 等）按 URL 缓存在
 * IndexedDB，下次直接用缓存文本经 Blob URL 动态 import，省掉重复下载与解析；
 * 浏览器 HTTP 缓存之外的第二层。核心逻辑在 {@link ./scriptCacheCore}，
 * 本文件只负责按 `systemCode` 定库名与日志接线。</p>
 *
 * <h3>安全边界</h3>
 * <ul>
 *   <li>默认只允许同源 http/https 地址；跨域脚本必须显式传 {@code allowCrossOrigin:true}。</li>
 *   <li>可选 {@code integrity}（SHA-256 hex）：不匹配时拒绝执行且不落盘；
 *       刷新失败回落 stale 时同样先过完整性校验，校验不过不执行旧代码。</li>
 *   <li>执行仍走浏览器模块加载（Blob URL）：CSP 需放行 script-src 的 blob:（与
 *       core 的 wasm 加载同一要求）。本模块不使用 eval。</li>
 * </ul>
 *
 * <h3>性能口径</h3>
 * <ul>
 *   <li>同 URL 并发加载合并为一次请求（single-flight）。</li>
 *   <li>默认 TTL 7 天；过期后优先刷新，刷新失败且允许 stale 时回落旧缓存。</li>
 *   <li>IndexedDB 不可用时只走同进程内存缓存，不写 localStorage 存代码。</li>
 * </ul>
 *
 * @author CH
 * @since 2026/12
 */
import { getConfig } from "@repo/config";
import { log } from "../log";
import {
  clearScriptCache as clearScriptCacheCore,
  createScriptCacheStore,
  getScriptCacheStats as getScriptCacheStatsCore,
  getScriptCode as getScriptCodeCore,
  listScriptCache as listScriptCacheCore,
  removeScriptCache as removeScriptCacheCore,
  DEFAULT_SCRIPT_MAX_BYTES,
  DEFAULT_SCRIPT_MAX_ENTRIES,
  ScriptCacheIntegrityError,
  type CachedScript,
  type ScriptCacheHooks,
  type ScriptCacheOptions,
  type ScriptCacheStats,
  type ScriptCacheStore,
} from "./scriptCacheCore";

export {
  DEFAULT_SCRIPT_MAX_BYTES,
  DEFAULT_SCRIPT_MAX_ENTRIES,
  ScriptCacheIntegrityError,
};
export type { CachedScript, ScriptCacheOptions, ScriptCacheStats, ScriptCacheStore };

/** 默认 TTL：7 天 */
export const DEFAULT_SCRIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let initializedDbName = "";

/** 按应用 systemCode 隔离的库名（同源多应用共用时互不串脚本；已初始化时返回实际库名） */
export function scriptCacheDbName(): string {
  if (initializedDbName) return initializedDbName;
  const systemCode = getConfig().app?.systemCode;
  return `koi-script-cache-${systemCode || "system"}`;
}

let migrationTask: Promise<void> | null = null;

/**
 * 配置就绪后固定脚本缓存库名。
 *
 * <p>首次取脚本若发生在配置合并前，只能落到默认库；此时本函数把旧库条目
 * 迁到真实库并切换后续读写，未取过脚本则直接初始化真实库。
 * 迁移失败时保留已生效库名，避免同一启动周期内的脚本落到两个库。</p>
 */
export function initScriptCache(systemCode?: string): string {
  const code = (systemCode ?? getConfig().app?.systemCode ?? "").trim();
  const dbName = `koi-script-cache-${code || "system"}`;
  if (holder.initialized) {
    if (!initializedDbName || initializedDbName === dbName) return initializedDbName || dbName;
    migrationTask = migrateScriptCacheDb(initializedDbName, dbName);
    return initializedDbName;
  }
  initializedDbName = dbName;
  holder.store = createScriptCacheStore(dbName);
  holder.initialized = true;
  return dbName;
}

/** 把早期默认库的条目迁到真实库；迁移完成后切换后续读写，失败时保留旧库继续可用。 */
async function migrateScriptCacheDb(fromDbName: string, toDbName: string): Promise<void> {
  if (!holder.store || fromDbName === toDbName) return;
  const fromStore = holder.store;
  const toStore = createScriptCacheStore(toDbName);
  if (!toStore) return;
  try {
    const entries = await fromStore.getAll();
    for (const entry of entries) await toStore.put(entry);
    initializedDbName = toDbName;
    holder.store = toStore;
    moduleCache.clear();
    log.info("scriptLoader", `脚本缓存已从 ${fromDbName} 迁移到 ${toDbName}（${entries.length} 条）`);
  } catch (error) {
    log.warn(
      "scriptLoader",
      `脚本缓存迁移失败，继续使用 ${fromDbName}：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

type StoreHolder = {
  store: ScriptCacheStore | null;
  initialized: boolean;
};

const holder: StoreHolder = { store: null, initialized: false };

function cacheStore(): ScriptCacheStore | null {
  if (holder.initialized) return holder.store;
  holder.initialized = true;
  initializedDbName = scriptCacheDbName();
  holder.store = createScriptCacheStore(initializedDbName);
  return holder.store;
}

async function readyStore(): Promise<ScriptCacheStore | null> {
  if (migrationTask) {
    try {
      await migrationTask;
    } catch {
      // 迁移失败时 migrateScriptCacheDb 已保留旧库，继续用当前 store
    } finally {
      migrationTask = null;
    }
  }
  return cacheStore();
}

const hooks: ScriptCacheHooks = {
  warn: (message) => log.warn("scriptLoader", message),
  debug: (message) => log.debug("scriptLoader", message),
};

/**
 * 取脚本代码（命中缓存优先，失败回落 stale）。
 *
 * @returns 脚本源码文本
 */
export async function getScriptCode(url: string, options: ScriptCacheOptions = {}): Promise<string> {
  return getScriptCodeCore(url, options, await readyStore(), hooks);
}

/**
 * 加载并执行远程脚本模块（同进程按规范化 URL + version 缓存模块 Promise，
 * 重复调用直接复用已导入模块，不再重复创建 Blob URL）。
 *
 * @example
 * const crypto = await loadScriptModule<CryptoModule>("/wasm/crypto-wasm.js", { integrity });
 */
const moduleCache = new Map<string, Promise<unknown>>();

/** 模块 Promise 缓存上限：超过后按插入顺序淘汰最旧条目 */
const MAX_MODULE_CACHE_ENTRIES = 32;

function rememberModule(key: string, work: Promise<unknown>): void {
  moduleCache.set(key, work);
  while (moduleCache.size > MAX_MODULE_CACHE_ENTRIES) {
    const oldest = moduleCache.keys().next().value;
    if (oldest === undefined) break;
    moduleCache.delete(oldest);
  }
}

function moduleCacheKey(url: string, options: ScriptCacheOptions): string {
  const href = new URL(url, typeof location !== "undefined" ? location.href : undefined).href;
  return `${options.version ?? ""}|${href}|${options.integrity ?? ""}`;
}

export async function loadScriptModule<T = Record<string, unknown>>(
  url: string,
  options: ScriptCacheOptions = {},
): Promise<T> {
  const key = moduleCacheKey(url, options);
  const cached = moduleCache.get(key);
  if (cached) return cached as Promise<T>;
  const work = (async (): Promise<T> => {
    const code = await getScriptCode(url, options);
    const blobUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    try {
      return (await import(/* @vite-ignore */ blobUrl)) as T;
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  })();
  rememberModule(key, work);
  try {
    return await work;
  } catch (error) {
    moduleCache.delete(key);
    throw error;
  }
}

/** 仅预热缓存（拉取并落盘，不执行） */
export async function preloadScript(url: string, options: ScriptCacheOptions = {}): Promise<void> {
  await getScriptCode(url, options);
}

/** 清理脚本缓存：不传 prefix 清全部；传 url 前缀只清该前缀的条目 */
export async function clearScriptCache(prefix?: string): Promise<void> {
  moduleCache.clear();
  await clearScriptCacheCore(await readyStore(), prefix, hooks);
}

/** 列出脚本缓存条目（不含代码正文，供设置页 / 状态面板展示） */
export async function listScriptCache(): Promise<Array<Omit<CachedScript, "code"> & { bytes: number }>> {
  return listScriptCacheCore(await readyStore());
}

/** 读取脚本缓存统计（条目数 / 过期数 / 总字节 / 时间范围 / hash 覆盖） */
export async function getScriptCacheStats(): Promise<ScriptCacheStats> {
  return getScriptCacheStatsCore(await readyStore());
}

/** 删除单条脚本缓存，并evict同键模块 Promise */
export async function removeScriptCache(url: string, options: ScriptCacheOptions = {}): Promise<boolean> {
  const removed = await removeScriptCacheCore(url, await readyStore(), options.version, options.allowCrossOrigin);
  moduleCache.delete(moduleCacheKey(url, options));
  return removed;
}

/** 强制重新拉取并覆盖单条脚本缓存，同时evict同键模块 Promise */
export async function refreshScriptCache(url: string, options: ScriptCacheOptions = {}): Promise<string> {
  moduleCache.delete(moduleCacheKey(url, options));
  return getScriptCode(url, { ...options, forceRefresh: true });
}
