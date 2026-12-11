/**
 * OAuth 凭据实时订阅（双全局通道）。
 *
 * <p>传输层完全复用 {@code @repo/core} 的 {@code SocketTemplate}，本文件不实现任何协议：</p>
 * <ol>
 *   <li><b>Socket</b>：宿主提供的全局 {@code useSocketService()}（socket-io / WS）</li>
 *   <li><b>SSE</b>：socket 不可用时回退到 {@code /api/accounts/events}
 *       （账号模块自建的 {@code SseEmitter} 端点，与 socket 同一份信封）</li>
 * </ol>
 *
 * <p>后端在 {@code AccountEventSseService.broadcast} 这一个广播点上同时投递两条通道，
 * 因此无论走哪条，订阅键都是 {@code ("account", event)}。</p>
 *
 * @author CH
 * @since 4.0.0.63
 */

import { onScopeDispose } from "vue";
import { createSseService, useSocketService, type SocketTemplate, type WsMessage } from "@repo/core";

/** 凭据实时事件类型（connected = 通道建连成功，后端在 SSE subscribe 时主动下发） */
export type OAuthRealtimeKind = "connected" | "changed" | "stats";

/** 凭据统计快照（后端 {@code CredentialRealtimeService#snapshot} 的数据事实，不含状态推导） */
export interface OAuthCredentialStats {
  total: number;
  appKeys: number;
  akSks: number;
  enabled: number;
  expired: number;
  quotaExhausted: number;
  callCountSum: number;
  owners: number;
  activeOwners: number;
  lastUpdatedAt: number;
  timestamp: number;
}

/**
 * SSE 回退实例（模块级单例，避免每次挂载都新建连接）。
 */
let fallbackSse: SocketTemplate | null = null;

/**
 * 解析全部可用通道。
 *
 * <p><b>双全局并存</b>：全局 socket 与账号模块 SSE 同时订阅，谁先可用就由谁投递。
 * 只挑一条会在「socket 地址不可达 / SSE 未部署」时整条链路静默失效——实测本机 dev 里
 * 全局 socket 连的是 {@code ws://<前端 origin>/}（vite 无该代理），必须靠 SSE 兜底。</p>
 *
 * @returns 通道列表（可能为两个）
 */
function resolveServices(): SocketTemplate[] {
  const services: SocketTemplate[] = [];
  const global = useSocketService();
  if (global) {
    services.push(global);
  }
  if (typeof window !== "undefined") {
    if (!fallbackSse) {
      fallbackSse = createSseService({
        urls: [window.location.origin],
        // 账号模块自建 SSE 端点（非通用 /sse/connect）：与 socket 发同一份信封
        path: "/api/accounts/events",
        autoConnect: true,
        reconnection: true,
      });
    }
    services.push(fallbackSse);
  }
  return services;
}

/**
 * 订阅凭据变更与统计。
 *
 * <p>变更事件只携带动作名（不携带凭据内容），调用方收到后静默重载列表即可；
 * 统计事件携带数据事实，用于数字带与「活跃用户」展示。两条通道会重复投递同一事件，
 * 调用方按事件内容幂等处理（刷新有节流）。</p>
 *
 * @param handler 事件回调：{@code kind} 区分两类，{@code data} 为后端载荷
 */
export function useOAuthRealtime(
  handler: (kind: OAuthRealtimeKind, data: Record<string, unknown>) => void,
): void {
  const services = resolveServices();
  if (!services.length) {
    console.warn("[oauth-rt] 无可用实时通道（socket 与 SSE 都不可用）");
    return;
  }
  console.info("[oauth-rt] 订阅通道数=" + services.length + " protocols=" + services.map((s) => (s as { protocol?: string }).protocol ?? "?").join(","));
  const offs: Array<() => void> = [];
  for (const service of services) {
    try {
      // 连接判据：后端 subscribe 时主动下发 connected 帧（stats 只在有变化时发，不能当连接判据）
      offs.push(
        service.subscribe("account", "connected", () => {
          handler("connected", {});
        }),
      );
      offs.push(
        service.subscribe("account", "credential-changed", (msg: WsMessage) => {
          const payload = (msg ?? {}) as { data?: Record<string, unknown> };
          handler("changed", payload.data ?? {});
        }),
      );
      offs.push(
        service.subscribe("account", "credential-stats", (msg: WsMessage) => {
          const payload = (msg ?? {}) as { data?: Record<string, unknown> };
          handler("stats", payload.data ?? {});
        }),
      );
      console.info("[oauth-rt] 已订阅 " + ((service as { protocol?: string }).protocol ?? "?"));
    } catch (e) {
      console.warn("[oauth-rt] 订阅失败: " + String(e).slice(0, 160));
    }
  }
  onScopeDispose(() => {
    for (const off of offs) {
      try {
        off();
      } catch {
        /* 忽略取消订阅异常 */
      }
    }
  });
}

/**
 * 把后端统计快照收敛成强类型对象（缺字段回落 0）。
 *
 * @param raw 后端载荷
 * @returns 统计快照
 */
export function toStats(raw: Record<string, unknown>): OAuthCredentialStats {
  const num = (key: string): number => {
    const value = raw[key];
    return typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0;
  };
  return {
    total: num("total"),
    appKeys: num("appKeys"),
    akSks: num("akSks"),
    enabled: num("enabled"),
    expired: num("expired"),
    quotaExhausted: num("quotaExhausted"),
    callCountSum: num("callCountSum"),
    owners: num("owners"),
    activeOwners: num("activeOwners"),
    lastUpdatedAt: num("lastUpdatedAt"),
    timestamp: num("timestamp"),
  };
}
