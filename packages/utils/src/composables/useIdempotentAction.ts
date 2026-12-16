/**
 * useIdempotentAction —— 前端幂等动作组合式（配合 {@code modules/idempotent}）。
 *
 * <p>给页面里「点一次就算数」的动作（签到、盖章、打卡……）套一层幂等：</p>
 * <ul>
 *   <li><b>先前端、后后端</b>：重复点击 / 路由重挂载（{@code store: "session"}）在浏览器侧就被
 *       拦下，不再发出第二次写请求；后端 {@code IdempotentFlow} 仍是权威的最后一道防线。</li>
 *   <li><b>重放要明说</b>：{@code run} 返回结果带 {@code replayed}，调用方据此提示
 *       「请勿重复签到」而不是再弹一次「签到成功」。</li>
 *   <li><b>失败放行</b>：任务抛错不写完成态，点第二次立刻重试，不会被 TTL 卡住。</li>
 * </ul>
 *
 * <p>用法：</p>
 * <pre>
 * const { run, pending } = useIdempotentAction&lt;Result&gt;({
 *   key: () =&gt; idempotentKey("signin", userId),
 *   ttl: 5_000,
 *   store: "session",
 *   action: () =&gt; doSignIn(userId),
 * });
 * const { value, replayed } = await run();
 * </pre>
 */
import { computed, ref, type Ref } from "vue";
import { createIdempotent, type IdempotentOptions, type IdempotentResult } from "../modules/idempotent";

export interface UseIdempotentActionOptions<R> {
  /** 业务键（每次调用时现算，支持按用户/日期/窗口动态拼） */
  key: () => string;
  /** 真正的执行逻辑（只在未被拦截时调用一次） */
  action: (key: string) => Promise<R> | R;
  /** 完成态 TTL（毫秒），默认 3000 */
  ttl?: number;
  /** 完成态存放：memory（默认）/ session（同标签页跨重挂载）/ local（跨标签页） */
  store?: IdempotentOptions["store"];
  /** 存储键前缀 */
  prefix?: string;
}

/** useIdempotentAction 的返回值 */
export interface UseIdempotentActionReturn<R> {
  /** 执行动作（幂等）：同 key 并发共享一次执行，TTL 内重复返回上次结果 */
  run: () => Promise<IdempotentResult<R>>;
  /** 正在执行中（按钮 loading / 禁用用这个，别自己再维护一份标记） */
  pending: Ref<boolean>;
  /** 是否可再次执行（pending 为 false) */
  idle: Ref<boolean>;
}

/**
 * 创建一个幂等动作。
 *
 * @param options 键生成、执行逻辑与幂等选项
 * @returns {@code run} / {@code pending} / {@code idle}
 */
export function useIdempotentAction<R>(options: UseIdempotentActionOptions<R>): UseIdempotentActionReturn<R> {
  const idempotent = createIdempotent<string, R>((key) => Promise.resolve(options.action(key)), {
    ttl: options.ttl,
    store: options.store,
    prefix: options.prefix,
  });
  const pending = ref(false);

  async function run(): Promise<IdempotentResult<R>> {
    const key = options.key();
    if (!key) {
      throw new Error("幂等键不能为空");
    }
    pending.value = true;
    try {
      return await idempotent(key);
    } finally {
      pending.value = false;
    }
  }

  return { run, pending, idle: computed(() => !pending.value) };
}
