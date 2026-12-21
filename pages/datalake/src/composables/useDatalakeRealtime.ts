/**
 * 数据湖全局实时通道（单例复用）：整个页面包只维护一条 SSE + 一条 Socket 订阅。
 *
 * 后端 `DlServiceController` 每 2 秒广播一次 services 快照：
 *  - SSE：GET `/v2/datalake/stream`，事件名 `services`；
 *  - Socket：`/sse/connect` 命名帧 `("datalake", "services")`，信封 `{data:{services}}`。
 * 任一通道可用即视为在线（SSE 优先，断开可由 Socket 接续；都断开时降级 5 秒轮询 `/metrics`
 * 并按 2s→32s 指数退避重连）。多个页面（驾驶舱 / 服务管理 / 服务配置）引用计数共享
 * 同一条连接与同一份 `services` 状态，不各自 new EventSource。
 */
import { onActivated, onDeactivated, onMounted, onUnmounted, ref, type Ref } from "vue";
import { getConfig } from "@repo/config";
import { createSseService } from "@repo/core";
import { getAccessToken } from "@repo/utils";
import type { DlService } from "../types/datalake";

export type DatalakeRealtimeChannel = "idle" | "sse" | "socket" | "poll";

const liveServices = ref<DlService[]>([]);
const connected = ref(false);
const channel = ref<DatalakeRealtimeChannel>("idle");
const updatedAt = ref("");
const generation = ref(0);

let users = 0;
let baseUrl = "";
let eventSource: EventSource | null = null;
let socketStream: ReturnType<typeof createSseService> | null = null;
let socketUnsubscribe: (() => void) | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let attempts = 0;

function resolveBase(apiBase?: string): string {
  return (apiBase ?? getConfig().http?.baseUrl ?? "").replace(/\/+$/, "");
}

function stamp(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

function applyServices(list: unknown, source: DatalakeRealtimeChannel): void {
  if (!Array.isArray(list)) return;
  liveServices.value = list as DlService[];
  connected.value = true;
  channel.value = source;
  updatedAt.value = stamp();
  generation.value += 1;
}

/** 解析两路帧：SSE 原样 `{services}` 或 Socket 信封 `{data:{services}}`。 */
function applyFrame(raw: unknown, source: DatalakeRealtimeChannel): void {
  try {
    const payload = (typeof raw === "string" ? JSON.parse(raw) : raw) as { services?: unknown; data?: { services?: unknown } } | null;
    const list = Array.isArray(payload?.services) ? payload.services : payload?.data?.services;
    applyServices(list, source);
  } catch {
    /* 单帧解析失败忽略 */
  }
}

function stopPoll(): void {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

async function pollOnce(): Promise<void> {
  if (users <= 0) return;
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${baseUrl}/v2/datalake/metrics`, { headers, credentials: "same-origin" });
    if (!response.ok) return;
    const body = (await response.json()) as { data?: { services?: unknown }; services?: unknown };
    const data = body?.data ?? body;
    const list = (data as { services?: unknown } | null)?.services;
    if (Array.isArray(list)) applyServices(list, "poll");
  } catch {
    /* 轮询失败保持上一帧，不伪造连接态 */
  }
}

function startPoll(): void {
  if (pollTimer || users <= 0) return;
  void pollOnce();
  pollTimer = setInterval(() => { void pollOnce(); }, 5000);
}

function closeEventSource(): void {
  if (eventSource) { eventSource.close(); eventSource = null; }
}

function closeSocket(): void {
  try { socketUnsubscribe?.(); } catch { /* 已断开 */ }
  socketUnsubscribe = null;
  try { socketStream?.close(); } catch { /* 忽略 */ }
  socketStream = null;
}

function scheduleReconnect(): void {
  if (users <= 0 || reconnectTimer) return;
  attempts += 1;
  const delay = Math.min(2000 * 2 ** (attempts - 1), 32000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    openEventSource();
    openSocket();
  }, delay);
}

function openEventSource(): void {
  closeEventSource();
  if (users <= 0) return;
  try {
    eventSource = new EventSource(`${baseUrl}/v2/datalake/stream`);
    eventSource.addEventListener("services", (event) => {
      attempts = 0;
      stopPoll();
      applyFrame((event as MessageEvent).data, "sse");
    });
    eventSource.onerror = () => {
      closeEventSource();
      if (users <= 0) return;
      startPoll();
      channel.value = channel.value === "socket" ? "socket" : "poll";
      scheduleReconnect();
    };
  } catch {
    startPoll();
    scheduleReconnect();
  }
}

function openSocket(): void {
  closeSocket();
  if (users <= 0) return;
  try {
    socketStream = createSseService({ urls: [baseUrl || location.origin], path: "/sse/connect", reconnectionAttempts: 5 });
    socketUnsubscribe = socketStream.subscribe("datalake", "services", (msg) => {
      attempts = 0;
      stopPoll();
      applyFrame(msg.data, "socket");
    });
  } catch {
    socketStream = null;
    socketUnsubscribe = null;
  }
}

function acquire(apiBase?: string): void {
  users += 1;
  if (users > 1) return;
  baseUrl = resolveBase(apiBase);
  attempts = 0;
  openEventSource();
  openSocket();
  startPoll();
}

function release(): void {
  users = Math.max(0, users - 1);
  if (users > 0) return;
  closeEventSource();
  closeSocket();
  stopPoll();
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  connected.value = false;
  channel.value = "idle";
}

/** 把服务定义清单与最新实时 runtime 合并（按 id 覆盖 runtime）。 */
export function mergeLiveRuntime(definitions: DlService[], live: DlService[]): DlService[] {
  if (!live.length) return definitions;
  const map = new Map(live.map((row) => [row.id, row]));
  return definitions.map((row) => {
    const latest = map.get(row.id);
    return latest ? { ...row, runtime: latest.runtime ?? row.runtime } : row;
  });
}

/**
 * 页面级订阅入口：引用计数共享全局 SSE + Socket。
 *
 * @param apiBase 可选后端前缀（默认取宿主 http.baseUrl）
 * @returns 共享实时状态（只读使用；不要直接改写）
 */
export function useDatalakeRealtime(apiBase?: string): {
  services: Ref<DlService[]>;
  connected: Ref<boolean>;
  channel: Ref<DatalakeRealtimeChannel>;
  updatedAt: Ref<string>;
  generation: Ref<number>;
} {
  let held = false;
  const hold = () => { if (!held) { held = true; acquire(apiBase); } };
  const drop = () => { if (held) { held = false; release(); } };
  onMounted(hold);
  onActivated(hold);
  onDeactivated(drop);
  onUnmounted(drop);
  return { services: liveServices, connected, channel, updatedAt, generation };
}
