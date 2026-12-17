/**
 * 任务派发实时订阅（@pages/task）。
 *
 * <p>优先用全局 socket（`useSocketService`，宿主开了 socket 时直接复用）；
 * 没有全局 socket 时回落到全局 SSE（`createSseService`，路径
 * `/v2/taskdistribution/stream`）。后端在任务状态变化时推
 * `task-changed` / `task-completed`，页面收到后静默重查列表（防抖 300ms）。</p>
 *
 * <p>未连上时页面应保持轮询兜底（现有 5s），不要显示「实时」。</p>
 */
import { onScopeDispose, ref, type Ref } from "vue";
import { createSseService, useSocketService, type SocketTemplate, type WsMessage } from "@repo/core";

const TASK_MODULE = "taskdistribution";

let fallbackSse: SocketTemplate | null = null;

function resolveService(): SocketTemplate | null {
  const global = useSocketService();
  if (global) {
    return global;
  }
  if (fallbackSse) {
    return fallbackSse;
  }
  if (typeof window === "undefined") {
    return null;
  }
  fallbackSse = createSseService({
    urls: [window.location.origin],
    path: "/v2/taskdistribution/stream",
    autoConnect: true,
    reconnection: true,
  });
  return fallbackSse;
}

/**
 * 订阅任务变化并触发刷新（防抖 300ms）。
 *
 * @param refresh 刷新回调（通常是静默重查列表）
 */
export function useTaskRealtimeRefresh(refresh: () => void): void {
  const service = resolveService();
  if (!service) {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = (_msg: WsMessage) => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, 300);
  };
  const offChanged = service.subscribe(TASK_MODULE, "task-changed", schedule);
  const offCompleted = service.subscribe(TASK_MODULE, "task-completed", schedule);
  onScopeDispose(() => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    offChanged();
    offCompleted();
  });
}

/**
 * 实时连接状态（只读 ref）；未连上时页面走轮询兜底。
 *
 * @returns 连接状态
 */
export function useTaskRealtimeConnected(): Ref<boolean> {
  const service = resolveService();
  if (!service) {
    return ref(false);
  }
  return service.connected as Ref<boolean>;
}
