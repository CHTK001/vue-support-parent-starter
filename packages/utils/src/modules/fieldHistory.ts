/**
 * 字段历史存储（localStorage 同步读写）
 *
 * <p>供 ReSelect 的「最近」与 ReInput 的历史记忆/自动补全共用的一份实现：
 * 按业务 key 分组保存最近用过的取值（ReSelect 存选项 id，ReInput 存文本），
 * MRU 置顶、去重、条数上限，读取同步返回便于组件首帧渲染。</p>
 *
 * <p>命名口径：每个业务 key 独立一份
 * {@code createStorage(browserLocalStorage, { prefix: getStorageKey("field-history:<key>") })}
 * 实例（与 ReSelect 远程缓存同一套命名），自动带应用前缀；key 原样拼接不转义，
 * key 里带冒号是既定约定（field-history:xxx）。</p>
 *
 * <p>隔离口径：默认同应用同浏览器共享一份历史（getStorageKey 只带应用前缀）。
 * 需要**按账号隔离**时，在应用配置的 `storage.userScopeKeys` 里加前缀条目 `field-history`
 * 即可命中 `field-history:<key>` 这类动态子 key（见 {@code matchesUserScopeKey}），
 * 变成 `${prefix}:${userId}:field-history:<key>`；不加则维持共享，行为不变。</p>
 *
 * <p>降级口径：隐私模式/配额满/非浏览器环境时读写走内存镜像，本次页面
 * 生命周期内仍可用，刷新后失效（与 messageHistory 的内存兜底同口径）。
 * 存储加密开启但桥/key 不可用时 StorageWrapper 读写都会失败，此时
 * 内存镜像保证功能不中断。</p>
 */
import { getStorageKey } from "@repo/config";
import { browserLocalStorage, createStorage, type StorageWrapper } from "../storage";

/** 默认每个字段保留的条数 */
export const DEFAULT_FIELD_HISTORY_LIMIT = 8;

/** 条数上限：防止单个字段把本机存储写爆 */
export const MAX_FIELD_HISTORY_LIMIT = 50;

/** 单条文本最多保留的字符数（超长粘贴只留开头） */
const MAX_TEXT_LENGTH = 4000;

/** 按业务 key 缓存的存储实例，避免每次读写都新建 */
const stores = new Map<string, StorageWrapper>();

/** localStorage 不可用时的内存镜像：业务 key -> 历史（最新在前） */
const memoryFallback = new Map<string, unknown[]>();

function storeFor(key: string): StorageWrapper {
  let store = stores.get(key);
  if (!store) {
    store = createStorage(browserLocalStorage, { prefix: getStorageKey(`field-history:${key}`) });
    stores.set(key, store);
  }
  return store;
}

/** 把任意来源的条数收敛到合法范围 */
function normalizeLimit(limit?: number): number {
  const n = Math.floor(Number(limit));
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_FIELD_HISTORY_LIMIT;
  return Math.min(MAX_FIELD_HISTORY_LIMIT, n);
}

/** 取值是否可入历史：空串 / null / undefined / 纯空白不记 */
function isRecordable(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  return true;
}

/** 归一化历史成员：字符串裁到上限长度，其余标量原样 */
function normalizeValue<T>(value: T): T {
  if (typeof value === "string" && value.length > MAX_TEXT_LENGTH) {
    return value.slice(0, MAX_TEXT_LENGTH) as T;
  }
  return value;
}

/**
 * 读取某个字段的历史（最新在前）。
 *
 * @param key 业务 key（调用方解析：historyKey > name > id）
 * @param limit 最多返回条数，缺省默认 8
 * @returns 历史数组；无记录、存储不可用时返回空数组
 */
export function loadFieldHistory<T = string | number>(key: string, limit?: number): T[] {
  const name = String(key ?? "").trim();
  if (!name) return [];
  const max = normalizeLimit(limit);
  try {
    const raw = storeFor(name).get<unknown>("items");
    if (Array.isArray(raw)) {
      return raw.filter((item) => isRecordable(item)).slice(0, max) as T[];
    }
  } catch {
    /* 落到内存镜像 */
  }
  return ((memoryFallback.get(name) ?? []).slice(0, max) as T[]);
}

/**
 * 记住一个取值（去重后置顶，超额裁掉最旧的）。
 *
 * @param key 业务 key
 * @param value 待记住的取值（id 或文本）
 * @param limit 保留条数，缺省默认 8
 * @returns 写入后的历史（便于组件直接刷新界面）
 */
export function rememberFieldHistory<T = string | number>(key: string, value: T, limit?: number): T[] {
  const name = String(key ?? "").trim();
  if (!name || !isRecordable(value)) return loadFieldHistory(key);
  const max = normalizeLimit(limit);
  const next = normalizeValue(value);
  const rest = loadFieldHistory<T>(name, MAX_FIELD_HISTORY_LIMIT).filter((item) => item !== next);
  const merged = [next, ...rest].slice(0, max) as T[];
  memoryFallback.set(name, merged as unknown[]);
  try {
    storeFor(name).set("items", merged as unknown[]);
  } catch {
    /* 隐私模式/配额满/加密桥不可用：已落内存镜像，本页内仍可用 */
  }
  return merged;
}

/**
 * 删除一条历史记录。
 *
 * @param key 业务 key
 * @param value 待删取值（按严格相等匹配）
 * @returns 删除后的历史
 */
export function removeFieldHistory<T = string | number>(key: string, value: T): T[] {
  const name = String(key ?? "").trim();
  if (!name) return [];
  const merged = loadFieldHistory<T>(name, MAX_FIELD_HISTORY_LIMIT).filter((item) => item !== value);
  memoryFallback.set(name, merged as unknown[]);
  try {
    storeFor(name).set("items", merged as unknown[]);
  } catch {
    /* 同上：内存镜像已更新 */
  }
  return merged;
}

/** 清空某个字段的全部历史 */
export function clearFieldHistory(key: string): void {
  const name = String(key ?? "").trim();
  if (!name) return;
  memoryFallback.delete(name);
  try {
    storeFor(name).remove("items");
  } catch {
    /* 内存镜像已清 */
  }
}
