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

/**
 * 字段条数上限（不同业务 key 的历史条目数）。
 *
 * <p>单个字段有 `MAX_FIELD_HISTORY_LIMIT` 兜底，但「字段数」本身此前无界——一个表单
 * 每个输入框一条 localStorage 条目，长期使用会持续增长。超过本上限时按「最久未写入」
 * 淘汰整条字段历史（同一份 LRU 索引记录在 `<应用前缀>field-history:__index`）。</p>
 */
export const MAX_FIELD_HISTORY_FIELDS = 40;

/** 单个条目的文本上限（超长粘贴只留开头） */
const MAX_TEXT_LENGTH = 4000;

/** LRU 索引：业务 key -> 最近一次写入的毫秒时间戳 */
type FieldIndex = Record<string, number>;

/** 索引里的存储条目名（与各字段的 `items` 区分开） */
const INDEX_ENTRY = "__index";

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

/* ===================== 字段数配额（最久未用淘汰） ===================== */

/** LRU 索引的存储实例（与应用前缀同一层，条目名 `__index`） */
let indexStoreCache: StorageWrapper | null = null;

function indexStore(): StorageWrapper {
  if (!indexStoreCache) {
    indexStoreCache = createStorage(browserLocalStorage, { prefix: getStorageKey("field-history") });
  }
  return indexStoreCache;
}

function readIndex(): FieldIndex {
  try {
    const raw = indexStore().get<FieldIndex>(INDEX_ENTRY);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: FieldIndex = {};
    for (const [key, value] of Object.entries(raw)) {
      const at = Number(value);
      if (key && Number.isFinite(at)) out[key] = at;
    }
    return out;
  } catch {
    return {};
  }
}

function writeIndex(index: FieldIndex): void {
  try {
    indexStore().set(INDEX_ENTRY, index);
  } catch {
    /* 索引写不进去只影响淘汰精度，不影响历史本身 */
  }
}

/**
 * 记录/刷新某字段的最近写入时刻，并在超配额时淘汰最久未写的字段。
 *
 * <p>淘汰只删「整条字段历史」：`storeFor(name).remove("items")` 与内存镜像一起清，
 * 保证读路径不会因为残留镜像把已淘汰的字段又顶回来。</p>
 */
function touchIndex(name: string): void {
  const index = readIndex();
  index[name] = Date.now();
  const names = Object.keys(index);
  if (names.length > MAX_FIELD_HISTORY_FIELDS) {
    const byAge = names.sort((a, b) => (index[a] ?? 0) - (index[b] ?? 0));
    const drop = byAge.slice(0, names.length - MAX_FIELD_HISTORY_FIELDS);
    for (const victim of drop) {
      delete index[victim];
      try {
        storeFor(victim).remove("items");
      } catch {
        /* 删不掉也不影响配额判断，下次写入继续尝试 */
      }
      memoryFallback.delete(victim);
      stores.delete(victim);
    }
  }
  writeIndex(index);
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
    touchIndex(name);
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
    touchIndex(name);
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
  /* 索引里也要摘掉，否则这条已空的字段仍占配额、还会把更新的字段挤出去 */
  const index = readIndex();
  if (name in index) {
    delete index[name];
    writeIndex(index);
  }
}

/* ===================== 跨标签页变更通知 ===================== */

/** 存储键里用于识别「字段历史」的片段（其余部分是应用前缀与 StorageWrapper 的条目名） */
const HISTORY_KEY_MARK = "field-history:";

/** 变更监听器集合；不带 key——监听方按自身 key 重读一次成本极低，避免前缀解析出错 */
const historyListeners = new Set<() => void>();

/** storage 事件只绑定一次（模块级），多组件共用 */
let storageBound = false;

function emitHistoryChange(): void {
  /* 能收到 storage 事件说明本机 localStorage 本身可用，镜像里的旧值（写入方早已落盘）
     不再可信——不清掉会让「别的标签页已清空」在本页被镜像顶回旧候选。 */
  memoryFallback.clear();
  for (const fn of historyListeners) {
    try {
      fn();
    } catch {
      /* 单个监听器异常不影响其它订阅方，也不影响存储写入 */
    }
  }
}

/**
 * 订阅字段历史变更（**跨标签页**）。
 *
 * <p>口径：只看 `window` 的 `storage` 事件，也就是「别的标签页写了历史」。本页写入不回灌
 * （调用方本来就拿到了新数组），避免一次写入触发全页重读；写入方在自身页面已经同步过状态。</p>
 *
 * <p>为什么不做 key 过滤：存储键形如 `<应用前缀>field-history:<业务 key>:items`，
 * 前缀由宿主配置决定、条目名由 StorageWrapper 决定，靠字符串切片还原业务 key 会在
 * 配置变化时静默失配。监听方重读一次只是一次 localStorage 读取，代价远低于错判。</p>
 *
 * @param listener 变更回调（无参）
 * @returns 取消订阅函数
 */
export function onFieldHistoryChange(listener: () => void): () => void {
  if (!storageBound && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    storageBound = true;
    window.addEventListener("storage", (event: StorageEvent) => {
      if (!event.key || !event.key.includes(HISTORY_KEY_MARK)) return;
      emitHistoryChange();
    });
  }
  historyListeners.add(listener);
  return () => {
    historyListeners.delete(listener);
  };
}
