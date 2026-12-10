/**
 * 软件资源模块的全局事件流（@pages/software）。
 *
 * <p>后端只提供一条 SSE：`/ms/software/events`（GET/POST 均可订阅）。所有页面共用
 * 一条连接（引用计数），事件形如 `{ module:"software", event, data, timestamp }`，
 * 事件名：connected / job / catalog / directory / provider。</p>
 *
 * <p>连接失败不影响页面：各页首屏仍走真实分页接口，SSE 只用于增量刷新。</p>
 */
import { onBeforeUnmount } from "vue";
import { createSseClient } from "@repo/utils";
import type { SwDirectory, SwJob, SwProvider } from "../types/software";

/** 事件负载（后端 SoftwareEventService.payload） */
export interface SoftwareEventPayload<T = unknown> {
  module: "software";
  event: string;
  data: T;
  timestamp: number;
}

/** 订阅回调 */
export interface SoftwareEventHandlers {
  onConnected?: (data: { revision: number; online: number }) => void;
  onJob?: (job: SwJob) => void;
  onCatalog?: (data: { revision: number; reason: string }) => void;
  onDirectory?: (directory: SwDirectory) => void;
  onProvider?: (provider: SwProvider) => void;
}

/** 事件总线状态：模块级单例，跨页面共享一条连接 */
const subscribers = new Set<SoftwareEventHandlers>();
let client: { close: () => void } | null = null;
let online = 0;

/** 把事件分发给当前所有订阅者（单个订阅者抛错不影响其他人） */
function dispatch(event: string, data: unknown): void {
  for (const handlers of subscribers) {
    try {
      if (event === "connected") {
        handlers.onConnected?.(data as { revision: number; online: number });
      } else if (event === "job") {
        handlers.onJob?.(data as SwJob);
      } else if (event === "catalog") {
        handlers.onCatalog?.(data as { revision: number; reason: string });
      } else if (event === "directory") {
        handlers.onDirectory?.(data as SwDirectory);
      } else if (event === "provider") {
        handlers.onProvider?.(data as SwProvider);
      }
    } catch {
      // 单个消费方的渲染错误不阻断其余页面
    }
  }
}

/** 建立唯一的模块级连接 */
function connect(): void {
  if (client) return;
  client = createSseClient<SoftwareEventPayload>("/ms/software/events", {
    method: "GET",
    reconnect: true,
    maxReconnectAttempts: 8,
    reconnectInterval: 3000,
    onMessage: (event) => {
      const payload = event.data as SoftwareEventPayload | null;
      if (!payload || payload.module !== "software") return;
      dispatch(payload.event, payload.data);
    },
  });
}

/** 断开连接（仅当没有订阅者时） */
function disconnect(): void {
  if (online > 0) return;
  client?.close();
  client = null;
}

/**
 * 订阅软件资源事件流；组件销毁时自动退订。
 *
 * @param handlers 事件回调（可只关心其中几个）
 */
export function useSoftwareEvents(handlers: SoftwareEventHandlers): void {
  subscribers.add(handlers);
  online += 1;
  connect();
  onBeforeUnmount(() => {
    subscribers.delete(handlers);
    online = Math.max(0, online - 1);
    disconnect();
  });
}

/** 当前模块级连接是否存在（供页面展示连接态，未连接返回 false） */
export function isSoftwareEventConnected(): boolean {
  return client !== null;
}
