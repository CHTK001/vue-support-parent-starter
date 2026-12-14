/**
 * 支付实时订阅：复用 @repo/core 的 SocketTemplate（SSE / Socket.IO / NDJSON），
 * 不重复实现传输。后端每 5 秒广播业务表签名，页面据此静默刷新。
 */
import { onScopeDispose, ref, type Ref } from "vue";
import { createSseService, useSocketService, type SocketTemplate, type WsMessage } from "@repo/core";

let fallbackSse: SocketTemplate | null = null;
function resolveService(): SocketTemplate | null {
  const global = useSocketService();
  if (global) return global;
  if (fallbackSse) return fallbackSse;
  if (typeof window === "undefined") return null;
  fallbackSse = createSseService({
    urls: [window.location.origin],
    path: "/sse/connect",
    autoConnect: true,
    reconnection: true,
  });
  return fallbackSse;
}

export type PaymentRealtimeModule =
  | "orders" | "orderStates" | "transactions" | "refunds"
  | "walletAccounts" | "walletOrders" | "withdrawals" | "coupons" | "stocks";

export const STAT_MENU_MODULES: Record<string, PaymentRealtimeModule[]> = {
  "payment-orders": ["orders", "orderStates"],
  transactions: ["transactions"],
  refunds: ["refunds"],
  "wallet-accounts": ["walletAccounts", "walletOrders"],
  withdrawals: ["withdrawals"],
  coupons: ["coupons"],
  products: ["stocks", "orders"],
  stock: ["stocks"],
  stats: ["orders", "orderStates", "refunds", "walletOrders", "stocks"],
};

export function usePaymentRealtime(handler: (changed: Set<PaymentRealtimeModule>) => void): void {
  const service = resolveService();
  if (!service) return;
  const off = service.subscribe("payment", "realtime", (msg: WsMessage) => {
    const payload = (msg ?? {}) as { data?: Record<string, unknown> };
    const snapshot = (payload.data ?? {}) as Record<string, unknown>;
    const changed = new Set<PaymentRealtimeModule>();
    for (const key of Object.keys(snapshot)) changed.add(key as PaymentRealtimeModule);
    if (changed.size) handler(changed);
  });
  onScopeDispose(off);
}

/** 实时连接是否就绪；未连接时页面应显示降级提示而不是假装实时。 */
export function usePaymentRealtimeConnected(): Ref<boolean> {
  const service = resolveService();
  const connected = service?.connected ?? ref(false);
  return connected as Ref<boolean>;
}

export function usePaymentRealtimeRefresh(
  modules: PaymentRealtimeModule[],
  refresh: () => void,
): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  usePaymentRealtime((changed) => {
    if (!modules.some((module) => changed.has(module))) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; refresh(); }, 400);
  });
  onScopeDispose(() => {
    if (timer) { clearTimeout(timer); timer = null; }
  });
}
