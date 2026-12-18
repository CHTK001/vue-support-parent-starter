/**
 * 策略工作区的事件总线（页面内 pub/sub）。
 *
 * <p>「日志管理」要看到的是**各实现真实跑出来的东西**，所以每个实现（访问名单、消息头、
 * 模块配置、命中统计）在动作成功后把事件推到这里，日志页只订阅、不自己去猜：</p>
 * <ul>
 *   <li>命中类：`usePolicyHit` 拉到 `/v2/policy/hit/counts` 的增量（后端 {@code PolicyHitCollector} 的真实计数）；</li>
 *   <li>动作类：保存 / 启停 / 重载 / 导入 / 回滚 / 删除等调用返回成功后推一条。</li>
 * </ul>
 *
 * <p>只保留最近 {@link MAX_EVENTS} 条，环形丢弃；不落库、不跨页面，属于页面级工作台日志。
 * 订阅返回退订函数，调用方 `onBeforeUnmount` 里必须解除。</p>
 */
export type PolicyLogSource = "access" | "header" | "center" | "hit" | "system";

export interface PolicyLogEvent {
  /** 自增序号，用于列表 key 与「新事件」高亮 */
  id: number;
  /** ISO 时间戳 */
  at: string;
  source: PolicyLogSource;
  /** 事件名（保存 / 启停 / 命中 / 重载 …） */
  event: string;
  /** 明细（键、值、规则名、命中数等），面向人读 */
  detail: string;
}

const MAX_EVENTS = 300;
let seq = 0;
const listeners = new Set<(e: PolicyLogEvent) => void>();
/** 最近事件（新在前）：晚订阅的页面（如切走再切回日志管理）也能看到已发生的事 */
const history: PolicyLogEvent[] = [];

/** 读最近事件（新在前，最多 300 条） */
export function getPolicyLogHistory(): PolicyLogEvent[] {
  return history.slice();
}

/** 推一条事件（各实现在成功路径上调用） */
export function emitPolicyLog(source: PolicyLogSource, event: string, detail: unknown): PolicyLogEvent {
  const entry: PolicyLogEvent = {
    id: ++seq,
    at: new Date().toISOString(),
    source,
    event,
    detail: typeof detail === "string" ? detail : JSON.stringify(detail ?? {}),
  };
  if (entry.detail.length > 500) entry.detail = entry.detail.slice(0, 500) + "…";
  history.unshift(entry);
  if (history.length > MAX_EVENTS) history.length = MAX_EVENTS;
  listeners.forEach((fn) => {
    try {
      fn(entry);
    } catch {
      // 订阅方异常不影响业务动作
    }
  });
  return entry;
}

/** 订阅事件，返回退订函数 */
export function onPolicyLog(fn: (e: PolicyLogEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const POLICY_LOG_MAX = MAX_EVENTS;
