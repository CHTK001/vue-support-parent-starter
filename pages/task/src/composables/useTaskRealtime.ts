/**
 * 任务派发实时订阅（@pages/task）。
 *
 * <p><b>双通道并存</b>：本模块后端以 SSE（`/v2/taskdistribution/stream`）广播
 * `task-changed` / `task-completed`；宿主若同时装了 socket，全局 socket 走的是
 * `/sse/connect` 或 ws 通道，不一定带本模块事件。因此这里**同时**订阅：</p>
 * <ul>
 *   <li>本模块 SSE（始终建立，断线自动重连）</li>
 *   <li>全局 socket（存在时一并订阅，事件到来同样触发刷新）</li>
 * </ul>
 *
 * <p>页面收到事件后 300ms 防抖静默重查列表；未连上时保持轮询兜底，不显示「实时」。</p>
 */
import { computed, onScopeDispose, type Ref } from "vue";
import {
  createSseService,
  useSocketService,
  type SocketTemplate,
  type WsMessage,
} from "@repo/core";

const TASK_MODULE = "taskdistribution";

/** 本模块 SSE 单例（跨组件复用，避免每页各开一条） */
let moduleSse: SocketTemplate | null = null;

/**
 * 建立本模块 SSE 连接（幂等）。
 *
 * @returns SSE 服务，服务端未部署或浏览器环境缺失时为 null
 */
function ensureModuleSse(): SocketTemplate | null {
  if (moduleSse) {
    return moduleSse;
  }
  if (typeof window === "undefined") {
    return null;
  }
  moduleSse = createSseService({
    urls: [window.location.origin],
    path: "/v2/taskdistribution/stream",
    autoConnect: true,
    reconnection: true,
  });
  return moduleSse;
}

/**
 * 订阅任务变化（本模块 SSE 优先建立，全局 socket 存在时一并订阅）。
 *
 * @param refresh 刷新回调（通常是静默重查列表）
 */
export function useTaskRealtimeRefresh(refresh: () => void): void {
  const target = refresh;
  if (typeof window === "undefined") {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = (_msg?: WsMessage) => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      target();
    }, 300);
  };

  const offs: Array<() => void> = [];
  const sse = ensureModuleSse();
  if (sse) {
    // 创建时刻鉴权 token 可能尚未注入，autoConnect 会静默跳过连接；
    // 这里在订阅时显式 connect（实现内部已做「已连接则跳过」守卫）。
    try {
      (sse as unknown as { connect?: () => void }).connect?.();
    } catch {
      /* 连接失败由 SSE 自身重连策略处理 */
    }
    offs.push(sse.subscribe(TASK_MODULE, "task-changed", schedule));
    offs.push(sse.subscribe(TASK_MODULE, "task-completed", schedule));
  }
  const globalSocket = useSocketService();
  if (globalSocket) {
    offs.push(globalSocket.subscribe(TASK_MODULE, "task-changed", schedule));
    offs.push(globalSocket.subscribe(TASK_MODULE, "task-completed", schedule));
  }

  onScopeDispose(() => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    offs.forEach((off) => {
      try {
        off();
      } catch {
        /* 忽略单个退订异常 */
      }
    });
  });
}

/**
 * 实时连接状态（本模块 SSE 或全局 socket 任一在线即为 true）。
 *
 * @returns 连接状态
 */
export function useTaskRealtimeConnected(): Ref<boolean> {
  const sse = ensureModuleSse();
  const globalSocket = useSocketService();
  return computed(() => {
    const a = Boolean(sse?.connected?.value);
    const b = Boolean(globalSocket?.connected?.value);
    return a || b;
  }) as unknown as Ref<boolean>;
}
