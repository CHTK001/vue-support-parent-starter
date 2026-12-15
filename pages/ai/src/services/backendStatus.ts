/**
 * 后端「繁忙窗口」降级状态（进程内共享的响应式单例）。
 *
 * <p>背景：8787 后端在模型目录全量扫描（ModelCatalogChecker 持 synchronized 锁做
 * 类路径扫描）期间，部分读接口会挂起数秒~数分钟。前端对策（2026-11-24 定版）：</p>
 * <ol>
 *   <li>易挂起的请求加超时，不再无限等待；</li>
 *   <li>命中超时/失败时若已有缓存数据，先回缓存并置「降级」状态；</li>
 *   <li>页面挂「服务繁忙」提示条，提供手动重试入口；同时后台静默刷新缓存。</li>
 * </ol>
 *
 * <p>只做前端降级展示，不改后端（繁忙窗口会自愈，禁止重启后端）。</p>
 */
import { ref } from 'vue';

/** 是否处于降级态（后端无响应、但已有缓存数据可展示） */
export const backendDegraded = ref(false);

/** 降级原因：timeout=请求超时；error=请求失败 */
export const backendDegradedReason = ref<'timeout' | 'error' | ''>('');

/** 后台刷新进行中（后台静默补数的单飞闸；不阻塞用户操作） */
export const backendRefreshing = ref(false);

/** 手动重试进行中（仅提示条「重试」按钮的 loading；与后台刷新互不阻塞） */
export const backendRetrying = ref(false);

type RetryHandler = () => Promise<void>;

let retryHandler: RetryHandler | null = null;

/**
 * 注册手动重试入口（由具体降级源调用，如模型目录的重新拉取）。
 * 传 null 可注销。多次注册以后一次为准。
 */
export function registerBackendRetryHandler(handler: RetryHandler | null): void {
  retryHandler = handler;
}

/** 提示条「重试」按钮：执行注册的重试动作（无注册者时为空操作） */
export async function retryBackendRequest(): Promise<void> {
  if (!retryHandler) return;
  backendRetrying.value = true;
  try {
    await retryHandler();
  } finally {
    backendRetrying.value = false;
  }
}

/** 进入降级态：提示条挂出 */
export function markBackendDegraded(reason: 'timeout' | 'error'): void {
  backendDegradedReason.value = reason;
  backendDegraded.value = true;
}

/** 最近一次成功同步到数据的时刻（毫秒）：降级条据此显示「数据更新于 …」，从不伪造 */
export const backendUpdatedAt = ref<number>(0);

/** 记录一次成功数据同步（由数据源在拿到真实数据时调用） */
export function markBackendSynced(at: number = Date.now()): void {
  if (at > 0) backendUpdatedAt.value = at;
}

/** 恢复健康：提示条收起 */
export function markBackendHealthy(): void {
  backendDegraded.value = false;
  backendDegradedReason.value = '';
  markBackendSynced();
}
