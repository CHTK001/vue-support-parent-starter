import type { LoggerEvent } from "../api/logger";

/**
 * 已加载链路事件的模块级缓存（traceId → 事件 + 截断标记）。
 * 宿主壳会按 fullPath 重挂载页面组件（路由跳转 / 带参直进等场景）：组件实例内的
 * traceEvents 随旧实例销毁——而 /events 是分钟级全量扫描，重挂载就要重付一次，
 * 表现为「切个视图白等几分钟」。缓存放模块作用域跨重挂载存活：同 traceId 复用，重挂载后即时还原。
 */
export const traceEventsCache = new Map<string, { items: LoggerEvent[]; truncated: boolean }>();

/** 缓存条数上限：单链路最多 500 条事件，超限淘汰最早缓存的链路 */
const TRACE_CACHE_MAX = 30;

/** 点根行（联动详情区）与展开根节点（树懒加载）同刻触发时的在途请求去重表，同样跨重挂载存活 */
export const inflightEvents = new Map<string, Promise<{ items: LoggerEvent[]; truncated: boolean }>>();

/** 写入缓存。空结果不缓存：KV 写入有可见性延迟，过早发起的扫描会返回 0 条——缓存它会毒化后续重挂载（一直显示空），空链路宁可重扫，也不缓存假空 */
export function cacheTraceEvents(traceId: string, items: LoggerEvent[], truncated: boolean): void {
  if (!traceId || !items.length) return;
  if (!traceEventsCache.has(traceId) && traceEventsCache.size >= TRACE_CACHE_MAX) {
    const oldest = traceEventsCache.keys().next().value;
    if (oldest !== undefined) traceEventsCache.delete(oldest);
  }
  traceEventsCache.set(traceId, { items, truncated });
}
