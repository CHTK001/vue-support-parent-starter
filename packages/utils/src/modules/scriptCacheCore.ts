/**
 * 远程脚本缓存核心（@repo/utils，无主线程依赖版）
 *
 * <p>把「按 URL 拉 JS 文本 → 存 IndexedDB → 下次直接复用」抽成不依赖
 * `@repo/config` / log / Vue 的底座，保证它既能在主线程用、
 * 也能被 `httpOffline.worker.ts` 引用而不把主线程单例拖进 Worker 包
 * （AGENTS.md「Worker 独立运行」口径）。直接用 `dexie` 本体开表，
 * 不经 `modules/dexie.ts` 的 Vue 封装层。</p>
 *
 * <p>调用方只负责注入 store（决定库名）与可选日志钩子；主线程入口
 * 见 `scriptLoader.ts`，Worker 入口见 `httpOffline.worker.ts` 的
 * `loadWorkerCrypto`。同一份 wasm 胶水在主线与 Worker 读同一个库，
 * 不会存两份。</p>
 *
 * @author CH
 * @since 2026/12
 */
import Dexie from "dexie";

/** 脚本缓存记录 */
export interface CachedScript {
  id: string;
  url: string;
  code: string;
  /** 内容的 SHA-256(hex)，用于完整性兜底 */
  hash?: string;
  savedAt: number;
  ttl: number;
  version?: string;
}

/** 脚本缓存加载选项 */
export interface ScriptCacheOptions {
  /** 缓存有效期（毫秒，0 = 不过期，默认 7 天） */
  ttl?: number;
  /** 缓存版本戳：脚本地址不变但内容更新时改版本即可失效旧缓存 */
  version?: string;
  /** SHA-256(hex) 完整性校验；不匹配时拒绝执行 */
  integrity?: string;
  /** 强制绕过缓存重新拉取 */
  forceRefresh?: boolean;
  /** 刷新失败时是否回落过期缓存（默认 true）；传了 integrity 时回落前仍校验完整性，校验不过不回落 */
  allowStale?: boolean;
  /** fetch 超时（毫秒，默认 15000） */
  timeout?: number;
  /** 是否允许跨域脚本（默认 false，只允许同源） */
  allowCrossOrigin?: boolean;
  /** 条目数上限（0 = 不限制）；写入后按最旧条目淘汰，默认 200 */
  maxEntries?: number;
  /** 总字节上限（0 = 不限制，按 UTF-8 字节计）；写入后按最旧条目淘汰，默认 50MB */
  maxBytes?: number;
}

/** 脚本缓存表句柄（最小够用面，避免把 Dexie 的 Table 泛型大表泄漏给调用方） */
export interface ScriptCacheStore {
  /** 所属数据库名（失效广播与诊断用） */
  dbName: string;
  get(key: string): Promise<CachedScript | undefined>;
  put(entry: CachedScript): Promise<unknown>;
  clear(): Promise<void>;
  getAll(): Promise<CachedScript[]>;
  removeAll(keys: string[]): Promise<void>;
}

/** 日志钩子（Worker 内没有 log 单例时静默即可） */
export interface ScriptCacheHooks {
  warn?: (message: string) => void;
  debug?: (message: string) => void;
}

/** 脚本缓存统计（状态面板 / 设置页只读展示用） */
export interface ScriptCacheStats {
  /** 条目总数 */
  entries: number;
  /** 过期条目数 */
  expired: number;
  /** 代码总字节数（按 UTF-8 字节计） */
  bytes: number;
  /** 最旧一条的保存时间（无条目时为 0） */
  oldestSavedAt: number;
  /** 最新一条的保存时间（无条目时为 0） */
  newestSavedAt: number;
  /** 是否持有 hash 的条目数 */
  withHash: number;
}

/** 默认 TTL：7 天（主入口 `scriptLoader.ts` 还会再导出同名常量供调用方引用） */
export const DEFAULT_SCRIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 默认条目上限：超过后按最旧条目淘汰 */
export const DEFAULT_SCRIPT_MAX_ENTRIES = 200;

/** 默认总字节上限：50MB（按 UTF-8 字节计） */
export const DEFAULT_SCRIPT_MAX_BYTES = 50 * 1024 * 1024;

interface ScriptsTable {
  get(key: string): Promise<CachedScript | undefined>;
  put(value: CachedScript): Promise<string>;
  clear(): Promise<void>;
  toArray(): Promise<CachedScript[]>;
  bulkDelete(keys: string[]): Promise<void>;
}

/** 连接缓存：同库只开一个 Dexie 实例 */
const dbCache = new Map<string, Dexie>();

/** 显式库名的脚本缓存 store；IndexedDB 不可用时返回 null（调用方走内存兜底） */
export function createScriptCacheStore(dbName: string): ScriptCacheStore | null {
  if (typeof indexedDB === "undefined" || !indexedDB) return null;
  try {
    let db = dbCache.get(dbName);
    if (!db) {
      db = new Dexie(dbName);
      db.version(1).stores({ scripts: "id,savedAt,url" });
      dbCache.set(dbName, db);
    }
    const table = db.table("scripts") as unknown as ScriptsTable;
    listenInvalidation(dbName);
    return {
      dbName,
      get: (key) => table.get(key),
      put: (entry) => table.put(entry),
      clear: () => table.clear(),
      getAll: () => table.toArray(),
      removeAll: (keys) => table.bulkDelete(keys),
    };
  } catch {
    return null;
  }
}

/** 进程内存兜底（无 IndexedDB 时） */
const memoryCache = new Map<string, CachedScript>();

/** 同 URL 并发合并 */
const inFlight = new Map<string, Promise<string>>();

/** 跨上下文失效通道名（主线程与 Worker 共用同一库时，清理后通知彼此丢弃内存副本） */
const INVALIDATE_CHANNEL = "koi-script-cache-invalidate";

type ScriptCacheInvalidation = { dbName: string; key?: string };

function broadcastInvalidation(dbName: string, key?: string): void {
  try {
    const channel = new BroadcastChannel(INVALIDATE_CHANNEL);
    channel.postMessage({ dbName, key } satisfies ScriptCacheInvalidation);
    channel.close();
  } catch {
    // BroadcastChannel 不可用时忽略：IndexedDB 仍是权威存储
  }
}

const listeningDbs = new Set<string>();

function listenInvalidation(dbName: string): void {
  if (listeningDbs.has(dbName)) return;
  listeningDbs.add(dbName);
  try {
    const channel = new BroadcastChannel(INVALIDATE_CHANNEL);
    channel.onmessage = (event: MessageEvent<ScriptCacheInvalidation>) => {
      if (event.data?.dbName !== dbName) return;
      if (event.data.key) memoryCache.delete(event.data.key);
      else memoryCache.clear();
    };
  } catch {
    // 同上：不可用时静默降级
  }
}

function cacheKey(url: string, version?: string): string {
  return `${version ?? ""}|${url}`;
}

function assertLoadableUrl(url: string, allowCrossOrigin: boolean): URL {
  const base =
    typeof location !== "undefined"
      ? location.href
      : typeof self !== "undefined" && typeof self.location?.href === "string"
        ? self.location.href
        : undefined;
  const parsed = new URL(url, base);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`脚本地址协议不受支持：${parsed.protocol}`);
  }
  if (!allowCrossOrigin && typeof location !== "undefined" && parsed.origin !== location.origin) {
    throw new Error(`跨域脚本默认拒绝，请显式 allowCrossOrigin：${url}`);
  }
  return parsed;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readCache(
  key: string,
  store: ScriptCacheStore | null,
): Promise<CachedScript | null> {
  const fromMemory = memoryCache.get(key);
  if (fromMemory) return fromMemory;
  if (!store) return null;
  try {
    return (await store.get(key)) ?? null;
  } catch {
    return null;
  }
}

async function readAllCache(store: ScriptCacheStore | null): Promise<CachedScript[]> {
  if (!store) return [...memoryCache.values()];
  try {
    const persisted = await store.getAll();
    const merged = new Map<string, CachedScript>();
    for (const entry of persisted) merged.set(entry.id, entry);
    for (const entry of memoryCache.values()) merged.set(entry.id, entry);
    return [...merged.values()];
  } catch {
    return [...memoryCache.values()];
  }
}

function scriptCacheStatsOf(entries: CachedScript[]): ScriptCacheStats {
  let bytes = 0;
  let expired = 0;
  let oldestSavedAt = 0;
  let newestSavedAt = 0;
  let withHash = 0;
  const now = Date.now();
  const encoder = new TextEncoder();
  for (const entry of entries) {
    bytes += encoder.encode(entry.code ?? "").byteLength;
    if (entry.ttl > 0 && now - entry.savedAt > entry.ttl) expired += 1;
    if (entry.hash) withHash += 1;
    if (oldestSavedAt === 0 || entry.savedAt < oldestSavedAt) oldestSavedAt = entry.savedAt;
    if (entry.savedAt > newestSavedAt) newestSavedAt = entry.savedAt;
  }
  return { entries: entries.length, expired, bytes, oldestSavedAt, newestSavedAt, withHash };
}

async function writeCache(
  entry: CachedScript,
  store: ScriptCacheStore | null,
  hooks?: ScriptCacheHooks,
): Promise<void> {
  memoryCache.set(entry.id, entry);
  if (!store) return;
  try {
    await store.put(entry);
  } catch (error) {
    hooks?.debug?.(
      `写入脚本缓存失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function isExpired(entry: CachedScript): boolean {
  return entry.ttl > 0 && Date.now() - entry.savedAt > entry.ttl;
}

function entryBytes(entry: CachedScript): number {
  return new TextEncoder().encode(entry.code ?? "").byteLength;
}

async function pruneScriptCache(
  store: ScriptCacheStore | null,
  maxEntries: number,
  maxBytes: number,
  protectedKey?: string,
): Promise<void> {
  if (!store || (maxEntries <= 0 && maxBytes <= 0)) return;
  const entries = await readAllCache(store);
  if (!entries.length) return;
  const sorted = [...entries].sort((a, b) => a.savedAt - b.savedAt);
  const remove = new Set<string>();
  let totalBytes = 0;
  for (const entry of sorted) {
    if (entry.id === protectedKey) continue;
    if (isExpired(entry)) remove.add(entry.id);
  }
  const remaining = sorted.filter((entry) => !remove.has(entry.id));
  for (const entry of remaining) totalBytes += entryBytes(entry);
  for (const entry of remaining) {
    if (entry.id === protectedKey) continue;
    const overEntries = maxEntries > 0 && remaining.length - remove.size > maxEntries;
    const overBytes = maxBytes > 0 && totalBytes > maxBytes;
    if (!overEntries && !overBytes) break;
    remove.add(entry.id);
    totalBytes -= entryBytes(entry);
  }
  if (!remove.size) return;
  for (const id of remove) memoryCache.delete(id);
  await store.removeAll([...remove]);
}

/** 脚本缓存错误（完整性失败时带上下文，便于调用方区分离线与篡改） */
export class ScriptCacheIntegrityError extends Error {
  readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "ScriptCacheIntegrityError";
    this.cause = cause;
  }
}

async function verifyIntegrity(code: string, integrity?: string): Promise<void> {
  if (!integrity) return;
  const actual = await sha256Hex(code);
  const expected = integrity.trim().toLowerCase().replace(/^sha256-/i, "");
  if (actual !== expected) {
    throw new ScriptCacheIntegrityError(
      `脚本完整性校验失败（期望 ${expected.slice(0, 12)}…，实际 ${actual.slice(0, 12)}…）`,
    );
  }
}

async function fetchScriptText(url: string, timeout: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 取脚本代码（命中缓存优先，失败回落 stale）。
 *
 * @param url 脚本地址（相对地址按当前页面解析；相对/绝对写法共用一条缓存）
 * @param options 加载选项
 * @param store 注入的缓存表（决定库名）；null 时只走内存兜底
 * @param hooks 日志钩子（可选）
 * @returns 脚本源码文本
 */
export async function getScriptCode(
  url: string,
  options: ScriptCacheOptions,
  store: ScriptCacheStore | null,
  hooks?: ScriptCacheHooks,
): Promise<string> {
  const {
    ttl = DEFAULT_SCRIPT_TTL_MS,
    version,
    integrity,
    forceRefresh = false,
    allowStale = true,
    timeout = 15000,
    allowCrossOrigin = false,
    maxEntries = DEFAULT_SCRIPT_MAX_ENTRIES,
    maxBytes = DEFAULT_SCRIPT_MAX_BYTES,
  } = options;
  const parsed = assertLoadableUrl(url, allowCrossOrigin);
  const href = parsed.href;
  const key = cacheKey(href, version);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const work = (async (): Promise<string> => {
    const cached = await readCache(key, store);
    if (cached && !forceRefresh && !isExpired(cached)) {
      try {
        await verifyIntegrity(cached.code, integrity);
        return cached.code;
      } catch {
        hooks?.warn?.(`缓存脚本完整性校验失败，重新拉取：${url}`);
      }
    }

    try {
      const code = await fetchScriptText(href, timeout);
      await verifyIntegrity(code, integrity);
      const hash = await sha256Hex(code);
      await writeCache({ id: key, url: href, code, hash, savedAt: Date.now(), ttl, version }, store, hooks);
      await pruneScriptCache(store, maxEntries, maxBytes, key);
      return code;
    } catch (error) {
      if (cached && allowStale) {
        // 传了 integrity 时旧缓存也要先过校验：校验不过的旧代码宁可抛错也不能执行
        let staleOk = true;
        let staleError: unknown;
        if (integrity) {
          try {
            await verifyIntegrity(cached.code, integrity);
          } catch (e) {
            staleOk = false;
            staleError = e;
          }
        }
        if (staleOk) {
          hooks?.warn?.(
            `拉取脚本失败，回落缓存：${url}（${error instanceof Error ? error.message : String(error)}）`,
          );
          return cached.code;
        }
        throw new ScriptCacheIntegrityError(
          `脚本完整性校验失败且无法拉取新代码：${url}（拉取失败：${
            error instanceof Error ? error.message : String(error)
          }；缓存完整性：${staleError instanceof Error ? staleError.message : String(staleError ?? "")}）`,
          error,
        );
      }
      throw error;
    }
  })();

  inFlight.set(key, work);
  try {
    return await work;
  } finally {
    inFlight.delete(key);
  }
}

/** 清理脚本缓存：不传 prefix 清全部；传 url 前缀只清该前缀的条目 */
export async function clearScriptCache(
  store: ScriptCacheStore | null,
  prefix?: string,
  hooks?: ScriptCacheHooks,
): Promise<void> {
  memoryCache.clear();
  if (!store) return;
  try {
    if (!prefix) {
      await store.clear();
      broadcastInvalidation(store.dbName);
      return;
    }
    const all = await store.getAll();
    const keys = all.filter((entry) => entry.url.startsWith(prefix)).map((entry) => entry.id);
    if (keys.length) {
      await store.removeAll(keys);
      for (const key of keys) broadcastInvalidation(store.dbName, key);
    }
  } catch (error) {
    hooks?.debug?.(
      `清理脚本缓存失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 列出脚本缓存条目（不含代码正文，供状态面板展示） */
export async function listScriptCache(
  store: ScriptCacheStore | null,
): Promise<Array<Omit<CachedScript, "code"> & { bytes: number }>> {
  const entries = await readAllCache(store);
  const encoder = new TextEncoder();
  return entries
    .map((entry) => {
      const { code: _code, ...rest } = entry;
      return { ...rest, bytes: encoder.encode(entry.code ?? "").byteLength };
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** 读取脚本缓存统计（条目数 / 过期数 / 总字节 / 时间范围 / hash 覆盖） */
export async function getScriptCacheStats(store: ScriptCacheStore | null): Promise<ScriptCacheStats> {
  return scriptCacheStatsOf(await readAllCache(store));
}

/** 删除单条脚本缓存；相对地址与绝对地址按同一规范化键定位 */
export async function removeScriptCache(
  url: string,
  store: ScriptCacheStore | null,
  version?: string,
  allowCrossOrigin = false,
): Promise<boolean> {
  const href = assertLoadableUrl(url, allowCrossOrigin).href;
  const key = cacheKey(href, version);
  const inMemory = memoryCache.delete(key);
  if (!store) return inMemory;
  const persisted = await readCache(key, store);
  if (!persisted && !inMemory) return false;
  await store.removeAll([key]);
  broadcastInvalidation(store.dbName, key);
  return true;
}
