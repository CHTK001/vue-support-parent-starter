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
  getScriptCode as getScriptCodeCore,
  type CachedScript,
  type ScriptCacheHooks,
  type ScriptCacheOptions,
  type ScriptCacheStore,
} from "./scriptCacheCore";

export type { CachedScript, ScriptCacheOptions, ScriptCacheStore };

/** 默认 TTL：7 天 */
export const DEFAULT_SCRIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let initializedDbName = "";

/** 按应用 systemCode 隔离的库名（同源多应用共用时互不串脚本；已初始化时返回实际库名） */
export function scriptCacheDbName(): string {
  if (initializedDbName) return initializedDbName;
  const systemCode = getConfig().app?.systemCode;
  return `koi-script-cache-${systemCode || "system"}`;
}

/**
 * 配置就绪后固定脚本缓存库名。
 *
 * <p>此时主线程的首次 wasm 取脚本已经完成，实际库名不能再切换；
 * 本函数只把当前已生效配置对应的库名记录下来，供离线 Worker 复用。
 * 若尚未取过脚本，则按传入的 `systemCode` 初始化对应库。</p>
 */
export function initScriptCache(systemCode?: string): string {
  const code = (systemCode ?? getConfig().app?.systemCode ?? "").trim();
  const dbName = `koi-script-cache-${code || "system"}`;
  if (holder.initialized) {
    // 首次取脚本时库名已经实际生效，后续只能沿用它，不能事后切换，
    // 否则同一启动周期内的脚本会落到两个库里。
    return initializedDbName || dbName;
  }
  initializedDbName = dbName;
  holder.store = createScriptCacheStore(dbName);
  holder.initialized = true;
  return dbName;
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
  return getScriptCodeCore(url, options, cacheStore(), hooks);
}

/**
 * 加载并执行远程脚本模块（同进程只对每个 key 动态 import 一次，返回模块命名空间）。
 *
 * @example
 * const crypto = await loadScriptModule<CryptoModule>("/wasm/crypto-wasm.js", { integrity });
 */
export async function loadScriptModule<T = Record<string, unknown>>(
  url: string,
  options: ScriptCacheOptions = {},
): Promise<T> {
  const code = await getScriptCode(url, options);
  const blobUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    return (await import(/* @vite-ignore */ blobUrl)) as T;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/** 仅预热缓存（拉取并落盘，不执行） */
export async function preloadScript(url: string, options: ScriptCacheOptions = {}): Promise<void> {
  await getScriptCode(url, options);
}

/** 清理脚本缓存：不传 prefix 清全部；传 url 前缀只清该前缀的条目 */
export async function clearScriptCache(prefix?: string): Promise<void> {
  await clearScriptCacheCore(cacheStore(), prefix, hooks);
}
