<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from "vue";
import { ElAlert, ElButton, ElEmpty, ElTag } from "element-plus";
import { getConfig } from "@repo/config";
import { useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import DlFlowGraph from "../components/DlFlowGraph.vue";
import type { FlowGraphData } from "@repo/ui/re-flow-graph";
import ReTime from "@repo/ui/re-time";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { createSseService } from "@repo/core";
import { buildServiceGraph, dlNodeTypes } from "../utils/serviceGraph";
import type { DatalakePipeline, DatalakeSink, DlService, DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeOverview" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();

const services = ref<DlService[]>([]);
const pipelines = ref<DatalakePipeline[]>([]);
const sinks = ref<DatalakeSink[]>([]);
const subscriptions = ref<DlSubscription[]>([]);
const liveServices = ref<DlService[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const updatedAt = ref("");
const streamLive = ref(false);
let stream: EventSource | undefined;
/** socket SSE 通道（datalake/services 命名帧，与上方 /stream 同快照双投） */
let socketStream: ReturnType<typeof createSseService> | undefined;
let socketUnsubscribe: (() => void) | undefined;
let active = true;
let fallbackPoll: ReturnType<typeof setInterval> | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let reconnectAttempts = 0;

/** 上一帧各服务的计数快照：只有计数真增长时连线才点亮，不会无数据时假装活着 */
const prevTotals = new Map<string, number>();
const flowPulse = ref<Record<string, boolean>>({});

watch(liveServices, (next) => {
  const liveIds = new Set(next.map((row) => row.id));
  for (const id of [...prevTotals.keys()]) {
    if (!liveIds.has(id)) prevTotals.delete(id);
  }
  const nextPulse: Record<string, boolean> = {};
  for (const row of next) {
    // eventTotal 已包含已投递事件时不能与 received/delivered 重复相加；
    // 用去重后的最大值口径，脚本采集器只有 eventTotal、被动采集有 received/delivered 都能增长。
    const total = Math.max(
      row.runtime?.eventTotal ?? 0,
      (row.runtime?.received ?? 0) + (row.runtime?.delivered ?? 0),
    );
    const prev = prevTotals.get(row.id);
    nextPulse[row.id] = prev !== undefined && total > prev;
    prevTotals.set(row.id, total);
  }
  flowPulse.value = nextPulse;
});

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
const dslOf = (pipelineId: string): string | undefined => pipelines.value.find((row) => row.id === pipelineId)?.dsl;

/** 优先使用 SSE 帧里的服务快照（含最新计数），否则用列表快照 */
const merged = computed<DlService[]>(() => {
  const live = new Map(liveServices.value.map((row) => [row.id, row]));
  return services.value.map((row) => {
    const latest = live.get(row.id);
    return latest ? { ...row, runtime: latest.runtime ?? row.runtime } : row;
  });
});

const graphs = computed<Array<{ service: DlService; graph: FlowGraphData; activeEdges: string[] }>>(() =>
  merged.value.map((service) => {
    const graph = buildServiceGraph(service, dslOf(service.pipelineId), subscriptions.value.length, sinks.value);
    const activeEdges = flowPulse.value[service.id]
      ? graph.edges.filter((edge) => edge.kind === "normal").map((edge) => edge.id)
      : [];
    return { service, graph, activeEdges };
  }));

/** KPI 带：与卡片同源（合并快照），降级/队列异常一眼可见，不另算一套 */
const kpis = computed(() => {
  const list = merged.value;
  const running = list.filter((row) => row.runtime?.running).length;
  const degraded = list.filter((row) => row.runtime?.degraded).length;
  const sum = (pick: (row: DlService) => number | undefined) => list.reduce((acc, row) => acc + (pick(row) ?? 0), 0);
  return [
    { label: "服务", value: `${list.length}` },
    { label: "运行中", value: `${running}` },
    { label: "降级", value: `${degraded}`, warn: degraded > 0 },
    { label: "收", value: `${sum((row) => row.runtime?.received)}` },
    { label: "投递", value: `${sum((row) => row.runtime?.delivered)}` },
    { label: "失败", value: `${sum((row) => row.runtime?.failed)}`, warn: sum((row) => row.runtime?.failed) > 0 },
    { label: "队列深度", value: `${sum((row) => row.runtime?.queueDepth)}`, warn: sum((row) => row.runtime?.queueDepth) > 0 },
    { label: "订阅", value: `${subscriptions.value.length}` },
  ];
});

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    const results = await Promise.allSettled([
      api.listServices(),
      api.listPipelines(),
      api.listSinks(),
      api.listSubscriptions(),
      api.getMetrics(),
    ]);
    if (!active) return;
    const [serviceResult, pipelineResult, sinkResult, subResult, metricResult] = results;
    notEnabled.value = serviceResult.status === "rejected"
      && serviceResult.reason instanceof DatalakeError
      && serviceResult.reason.status === 404;
    loadError.value = notEnabled.value ? "" : results
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => errorText(result.reason))
      .filter((text, index, list) => list.indexOf(text) === index)
      .join("；");
    if (serviceResult.status === "fulfilled") services.value = Array.isArray(serviceResult.value) ? serviceResult.value : [];
    if (pipelineResult.status === "fulfilled") pipelines.value = Array.isArray(pipelineResult.value) ? pipelineResult.value : [];
    if (sinkResult.status === "fulfilled") sinks.value = Array.isArray(sinkResult.value) ? sinkResult.value : [];
    if (subResult.status === "fulfilled") subscriptions.value = Array.isArray(subResult.value) ? subResult.value : [];
    if (metricResult.status === "fulfilled") {
      liveServices.value = Array.isArray(metricResult.value.services) ? metricResult.value.services : [];
    }
    updatedAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

/** 两路共用：解析快照帧（SSE 原样 JSON / socket 信封 data）后刷新实时服务与更新时刻 */
function applyServicesFrame(raw: unknown): void {
  try {
    const payload = (typeof raw === "string" ? JSON.parse(raw) : raw) as {
      services?: DlService[];
      data?: { services?: DlService[] };
    };
    const list = Array.isArray(payload?.services)
      ? payload.services
      : Array.isArray(payload?.data?.services)
        ? payload.data.services
        : [];
    liveServices.value = list;
    updatedAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  } catch {
    // 单帧解析失败不影响下一条
  }
}

/** 连接失败/断开：5 秒轮询兜底 + 指数退避重连 SSE（退避 2s→32s 封顶） */
function scheduleReconnect(): void {
  if (!active || reconnectTimer) return;
  reconnectAttempts += 1;
  const delay = Math.min(2000 * 2 ** (reconnectAttempts - 1), 32000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    connectStream();
  }, delay);
}

function connectStream(): void {
  closeStream();
  if (!active) return;
  const base = (props.apiBase ?? getConfig().http?.baseUrl ?? "").replace(/\/+$/, "");
  try {
    stream = new EventSource(base + "/v2/datalake/stream");
    stream.addEventListener("services", (event) => {
      reconnectAttempts = 0;
      streamLive.value = true;
      stopFallback();
      applyServicesFrame((event as MessageEvent).data);
    });
    stream.onerror = () => {
      streamLive.value = false;
      closeStream();
      startFallback();
      scheduleReconnect();
    };
  } catch {
    streamLive.value = false;
    startFallback();
    scheduleReconnect();
  }
}
function closeStream(): void { if (stream) { stream.close(); stream = undefined; streamLive.value = false; } }

/**
 * socket SSE 通道：与账号页同口径，POST /sse/connect（token 走请求头），
 * 订阅 ("datalake","services") 命名帧。连接失败不打断页面——/stream 与轮询仍在。
 */
function connectSocket(): void {
  closeSocket();
  if (!active) return;
  const base = (props.apiBase ?? getConfig().http?.baseUrl ?? "").replace(/\/+$/, "");
  try {
    socketStream = createSseService({ urls: [base || location.origin], path: "/sse/connect", reconnectionAttempts: 5 });
    socketUnsubscribe = socketStream.subscribe("datalake", "services", (msg) => {
      reconnectAttempts = 0;
      streamLive.value = true;
      stopFallback();
      applyServicesFrame(msg.data);
    });
  } catch {
    socketStream = undefined;
    socketUnsubscribe = undefined;
  }
}
function closeSocket(): void {
  try { socketUnsubscribe?.(); } catch { /* 已断开的退订无副作用 */ }
  socketUnsubscribe = undefined;
  try { socketStream?.close(); } catch { /* 关闭失败不影响页面 */ }
  socketStream = undefined;
}
function stopReconnect(): void {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = undefined; }
  reconnectAttempts = 0;
}
function startFallback(): void {
  if (fallbackPoll) return;
  fallbackPoll = setInterval(() => { void load(); }, 5000);
}
function stopFallback(): void { if (fallbackPoll) { clearInterval(fallbackPoll); fallbackPoll = undefined; } }

onMounted(() => {
  void load();
  connectStream();
  connectSocket();
});
onActivated(() => { active = true; void load(); connectStream(); connectSocket(); });
onDeactivated(() => { active = false; closeStream(); closeSocket(); stopFallback(); stopReconnect(); });
onUnmounted(() => { active = false; closeStream(); closeSocket(); stopFallback(); stopReconnect(); });

function openService(id: string): void { void router.push(`/datalake/services/${id}`); }
function openManage(): void { void router.push("/datalake/services"); }

/** 断开时手动重连：清退避并立刻重建 SSE/socket 两路，先拉一帧 */
function reconnectStream(): void {
  reconnectAttempts = 0;
  stopFallback();
  connectStream();
  connectSocket();
  void load();
}
</script>

<template>
  <div class="dl-overview data-workspace data-console" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">数据湖总览<small>{{ merged.length }} 个服务 · {{ subscriptions.length }} 个订阅 · 指标每 2 秒推送</small></span>
      <div class="workspace-tools__actions">
        <span class="dl-ov-updated" :class="{ 'is-off': updatedAt && !streamLive }">
          <ElTag :type="streamLive ? 'success' : (updatedAt ? 'warning' : 'info')" size="small" effect="plain">
            {{ streamLive ? "实时" : updatedAt ? "轮询中" : "待连接" }}
          </ElTag>
          {{ loading ? "更新中…" : updatedAt ? `更新于 ${updatedAt}` : "等待数据" }}<span v-if="updatedAt && !streamLive" class="dl-ov-offline">实时推送已断开，轮询中</span>
        </span>
        <ReButton v-if="updatedAt && !streamLive" size="small" icon="Refresh" tip="重新连接实时推送" show-text @click="reconnectStream">重连</ReButton>
        <ReButton v-else size="small" icon="Refresh" tip="刷新总览" show-text :loading="loading" @click="load">刷新</ReButton>
        <ReButton size="small" type="primary" icon="SetUp" tip="服务管理" show-text @click="openManage">服务管理</ReButton>
      </div>
    </div>

    <div class="dl-ov-body">
      <ElAlert v-if="loadError" :title="loadError" description="读取失败时保留上次快照" type="error" :closable="false" show-icon />
      <div v-if="bootstrapped && merged.length" class="dl-ov-kpis" role="status" aria-label="总览指标">
        <div v-for="kpi in kpis" :key="kpi.label" class="dl-ov-kpi" :class="{ 'is-warn': kpi.warn }">
          <span class="dl-ov-kpi__label">{{ kpi.label }}</span>
          <strong class="dl-ov-kpi__value">{{ kpi.value }}</strong>
        </div>
      </div>
      <div v-if="!bootstrapped" class="dl-ov-skeleton" role="status" aria-busy="true" aria-label="总览加载中">
        <div class="dl-ov-skel dl-ov-skel--head"></div>
        <div class="dl-ov-skel"></div><div class="dl-ov-skel"></div>
      </div>
      <div v-else-if="notEnabled" class="dl-ov-empty">
        <ElEmpty description="数据湖服务未启用（/v2/datalake 404）" :image-size="100" />
      </div>
      <div v-else-if="!merged.length && !loading" class="dl-ov-empty">
        <ElEmpty description="还没有服务；先在服务管理里创建一个「采集器 + 管线」的服务" :image-size="100">
          <ElButton type="primary" @click="openManage">去创建服务</ElButton>
        </ElEmpty>
      </div>

      <div v-else class="dl-ov-grid">
      <section v-for="item in graphs" :key="item.service.id" class="dl-ov-card">
        <header class="dl-ov-card-head">
          <div class="dl-ov-card-title">
            <strong>{{ item.service.name || item.service.id }}</strong>
            <span>{{ item.service.id }} → {{ item.service.pipelineId }}</span>
          </div>
          <div class="dl-ov-card-meta">
            <ElTag :type="item.service.runtime?.degraded ? 'warning' : item.service.runtime?.running ? 'success' : 'info'" size="small">
              {{ item.service.runtime?.degraded ? "部分失败" : item.service.runtime?.running ? "运行中" : "已停止" }}
            </ElTag>
            <span v-if="item.service.runtime?.lastTraceId" class="dl-ov-trace">trace {{ item.service.runtime.lastTraceId }}</span>
            <ElButton link type="primary" @click="openService(item.service.id)">配置</ElButton>
          </div>
        </header>
        <DlFlowGraph
          class="dl-ov-graph"
          :data="item.graph"
          :node-types="dlNodeTypes"
          :active-edge-ids="item.activeEdges"
          height="230px"
        />
        <footer class="dl-ov-stats">
          <span>收 <b>{{ item.service.runtime?.received ?? 0 }}</b></span>
          <span>投 <b>{{ item.service.runtime?.delivered ?? 0 }}</b></span>
          <span>失败 <b>{{ item.service.runtime?.failed ?? 0 }}</b></span>
          <span>丢弃 <b>{{ item.service.runtime?.dropped ?? 0 }}</b></span>
          <span v-if="(item.service.runtime?.queueDepth ?? 0) > 0">队列 <b>{{ item.service.runtime?.queueDepth }}</b></span>
          <span>事件总数 <b>{{ item.service.runtime?.eventTotal ?? 0 }}</b></span>
          <span v-if="item.service.runtime?.lastEventAt">最近 <ReTime :value="item.service.runtime.lastEventAt" relative /></span>
        </footer>
      </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dl-overview { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; color: var(--text-primary); }
.dl-ov-body { flex: 1; min-height: 0; overflow: auto; padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
.dl-ov-updated { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-ov-updated.is-off { color: var(--status-warning); }
.dl-ov-offline { margin-left: var(--space-2); }
.dl-ov-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(900px, 100%), 1fr)); gap: var(--space-4); }
.dl-ov-card { border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); display: flex; flex-direction: column; overflow: hidden; }
.dl-ov-card-head { display: flex; align-items: flex-start; gap: var(--space-3); padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--border-subtle); }
.dl-ov-card-title { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
.dl-ov-card-title strong { font-size: var(--font-size-body); }
.dl-ov-card-title span { color: var(--text-tertiary); font-size: var(--font-size-small); overflow-wrap: anywhere; }
.dl-ov-card-meta { margin-left: auto; display: flex; align-items: center; gap: var(--space-2); flex: 0 0 auto; }
.dl-ov-trace { color: var(--text-tertiary); font-size: var(--font-size-small); font-family: var(--font-family-mono); }
.dl-ov-graph { min-height: 230px; overflow-x: auto; overflow-y: hidden; }
.dl-ov-stats { display: flex; gap: var(--space-4); flex-wrap: wrap; padding: var(--space-2) var(--space-4); border-top: 1px solid var(--border-subtle); font-size: var(--font-size-small); color: var(--text-secondary); }
.dl-ov-stats b { color: var(--text-primary); font-variant-numeric: tabular-nums; }
.dl-ov-kpis { display: flex; flex-wrap: wrap; gap: var(--space-3); }
.dl-ov-kpi { display: flex; flex-direction: column; gap: 2px; min-width: 76px; padding: var(--space-2) var(--space-3); border: 1px solid var(--border-default); border-radius: var(--radius-md); background: var(--bg-container); }
.dl-ov-kpi__label { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-ov-kpi__value { color: var(--text-primary); font-size: var(--font-size-body); font-variant-numeric: tabular-nums; }
.dl-ov-kpi.is-warn .dl-ov-kpi__value { color: var(--status-warning); }
.dl-ov-empty { flex: 1; min-height: 320px; display: grid; place-items: center; }
.dl-ov-skeleton { display: flex; flex-direction: column; gap: var(--space-3); }
.dl-ov-skel { height: 280px; border-radius: var(--radius-lg); background: var(--bg-fill); animation: dl-ov-pulse 1.1s ease-in-out infinite; }
.dl-ov-skel--head { height: 28px; border-radius: var(--radius-md); opacity: .72; }
@keyframes dl-ov-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dl-ov-skel { animation: none; } }
</style>
