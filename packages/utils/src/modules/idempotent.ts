/**
 * 前端幂等（idempotent action）
 *
 * <p><b>解决什么问题。</b>「签到 / 打卡 / 盖章」这类<b>写一次就算数</b>的动作，
 * 用户连点、按钮动画期间重复触发、路由切走再切回来都可能再发一次请求。后端虽有
 * `IdempotentFlow` 兜底，但每次重复请求都要付一次网络往返，且提示会出现两次
 * 「签到成功」。这里在发出请求之前就拦掉重复提交，让后端幂等只做最后一道保险。</p>
 *
 * <p><b>与 core 的 `createSingleFlight` 的区别。</b>单飞只解决「并发在途」并共享结果，
 * 任务一 settle 就释放，紧接着的第二次点击仍会执行；本模块额外保留<b>完成态 TTL</b>：
 * 同 key 在 TTL 内的重复调用直接返回上次结果并标记 `replayed=true`。</p>
 *
 * <p><b>失败必须放行重试。</b>任务抛错时不写完成态、并立即释放在途槽位，否则一次网络
 * 抖动会让该 key 在 TTL 内永久「已完成」，用户再也签不了到。</p>
 *
 * <p><b>跨路由重挂载</b>：`store: "session"` 把完成态写进 sessionStorage（同一标签页内
 * 有效），页面重挂载后仍能拦住重复提交；`local` 用于跨标签页（谨慎：多标签页会互相压制）。</p>
 *
 * <p>本模块不依赖 vue / 网络，可在 Node 下直接执行验收脚本。</p>
 *
 * @since 4.0.0.51
 */

/** 一次幂等调用的结果 */
export interface IdempotentResult<R> {
  /** true = 命中了完成态（本次未真正执行任务） */
  replayed: boolean;
  /** 结果值（首次执行或复用完成态） */
  value: R;
  /** 完成时刻（毫秒时间戳） */
  completedAt: number;
}

/** 幂等选项 */
export interface IdempotentOptions {
  /** 完成态保留时长（毫秒），默认 3000；<=0 表示只拦并发、不保留完成态 */
  ttl?: number;
  /** 完成态存放位置：memory（默认）/ session（同标签页跨重挂载）/ local（跨标签页） */
  store?: "memory" | "session" | "local";
  /** 存储键前缀，默认 `koi:idempotent:` */
  prefix?: string;
}

/** 完成态条目 */
interface DoneEntry {
  /** 结果（需可 JSON 序列化才能跨会话存储；不可序列化时按「不复用」处理） */
  value: unknown;
  /** 完成时刻 */
  at: number;
}

const DEFAULT_TTL = 3000;
const DEFAULT_PREFIX = "koi:idempotent:";

/** 进程内完成态（store=memory 时使用，也作为 session/local 的读缓存） */
const memoryDone = new Map<string, DoneEntry>();

/** 取持久化存储（隐私模式/SSR 下不可用则返回 null，静默降级为纯内存） */
function resolveStorage(store: "memory" | "session" | "local"): Storage | null {
  if (store === "memory" || typeof window === "undefined") {
    return null;
  }
  try {
    return store === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * 构造幂等键（统一分隔与空值处理，避免各处拼出不同形状的键）。
 *
 * @param parts 键片段（null/undefined 会被跳过）
 * @returns 以 `:` 连接的键
 */
export function idempotentKey(...parts: Array<string | number | null | undefined>): string {
  return parts
    .filter((p): p is string | number => p !== null && p !== undefined && `${p}`.trim() !== "")
    .map((p) => `${p}`.trim())
    .join(":");
}

/**
 * 创建一个幂等动作包装器。
 *
 * @typeParam K 业务键类型（建议用 {@link idempotentKey} 生成）
 * @typeParam R 结果类型
 * @param task    真正的执行逻辑（只在未被拦住时调用一次）
 * @param options 完成态 TTL / 存放位置 / 键前缀
 * @returns 包装后的调用函数：同 key 并发共享一次执行，TTL 内重复调用返回 `replayed=true`
 */
export function createIdempotent<K extends string, R>(
  task: (key: K) => Promise<R>,
  options: IdempotentOptions = {},
): (key: K) => Promise<IdempotentResult<R>> {
  const ttl = options.ttl === undefined ? DEFAULT_TTL : options.ttl;
  const store = options.store ?? "memory";
  const prefix = options.prefix ?? DEFAULT_PREFIX;
  const inflight = new Map<K, Promise<IdempotentResult<R>>>();

  function storageKey(key: string): string {
    return prefix + key;
  }

  /** 读完成态：TTL 内有效则返回，否则顺手清理 */
  function readDone(key: string): DoneEntry | null {
    if (ttl <= 0) {
      return null;
    }
    const sk = storageKey(key);
    const memoryHit = memoryDone.get(sk);
    if (memoryHit) {
      if (Date.now() - memoryHit.at <= ttl) {
        return memoryHit;
      }
      memoryDone.delete(sk);
    }
    const storage = resolveStorage(store);
    if (storage) {
      try {
        const raw = storage.getItem(sk);
        if (raw) {
          const parsed = JSON.parse(raw) as DoneEntry;
          if (parsed && typeof parsed.at === "number" && Date.now() - parsed.at <= ttl) {
            memoryDone.set(sk, parsed);
            return parsed;
          }
          storage.removeItem(sk);
        }
      } catch {
        /* 坏数据按未命中处理，不阻断业务 */
      }
    }
    return null;
  }

  /** 写完成态：不可序列化时只留内存（memory store 永远可用） */
  function writeDone(key: string, value: R): DoneEntry {
    const entry: DoneEntry = { value, at: Date.now() };
    const sk = storageKey(key);
    memoryDone.set(sk, entry);
    const storage = resolveStorage(store);
    if (storage) {
      try {
        storage.setItem(sk, JSON.stringify(entry));
      } catch {
        /* 配额/循环引用：降级为仅内存 */
      }
    }
    return entry;
  }

  return (key: K): Promise<IdempotentResult<R>> => {
    const done = readDone(key);
    if (done) {
      return Promise.resolve({ replayed: true, value: done.value as R, completedAt: done.at });
    }
    const existing = inflight.get(key);
    if (existing) {
      // 并发重复：共享同一次执行，但调用方仍按「重放」语义处理提示
      return existing.then((r) => ({ ...r, replayed: true }));
    }
    const promise = task(key).then((value) => {
      const entry = writeDone(key, value);
      return { replayed: false, value, completedAt: entry.at };
    });
    inflight.set(key, promise);
    const release = (): void => {
      if (inflight.get(key) === promise) {
        inflight.delete(key);
      }
    };
    // 成功/失败都要释放在途槽位；失败不写完成态，允许立刻重试
    promise.then(release, release);
    return promise;
  };
}

/**
 * 清除完成态：不传 key 清全部（含持久化存储里本前缀的键）。
 *
 * <p>用于「用户主动重试」「切换账号/租户」等必须放行的场景，以及测试复位。</p>
 *
 * @param key     业务键（不传则清全部）
 * @param options 与创建时一致的 store / prefix（否则清不到持久化层）
 */
export function resetIdempotent(key?: string, options: IdempotentOptions = {}): void {
  const store = options.store ?? "memory";
  const prefix = options.prefix ?? DEFAULT_PREFIX;
  const storage = resolveStorage(store);
  if (key === undefined) {
    memoryDone.clear();
    if (storage) {
      try {
        const keys: string[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const k = storage.key(i);
          if (k && k.startsWith(prefix)) keys.push(k);
        }
        keys.forEach((k) => storage.removeItem(k));
      } catch {
        /* 忽略 */
      }
    }
    return;
  }
  const sk = prefix + key;
  memoryDone.delete(sk);
  if (storage) {
    try {
      storage.removeItem(sk);
    } catch {
      /* 忽略 */
    }
  }
}
