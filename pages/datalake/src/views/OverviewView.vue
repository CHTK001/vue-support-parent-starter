<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from "vue";
import { ElAlert } from "element-plus";
import { getConfig } from "@repo/config";
import { useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import DlFlowGraph from "../components/DlFlowGraph.vue";
import type { FlowGraphData } from "@repo/ui/re-flow-graph";
import ReTime from "@repo/ui/re-time";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { createSseService } from "@repo/core";
import { buildServiceGraph, dlNodeTypes } from "../utils/serviceGraph";
import type { DatalakePipeline, DatalakeSink, DlMetricsPoint, DlService, DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeOverview" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();

const services = ref<DlService[]>([]);
const pipelines = ref<DatalakePipeline[]>([]);
const sinks = ref<DatalakeSink[]>([]);
const subscriptions = ref<DlSubscription[]>([]);
const liveServices = ref<DlService[]>([]);
const trend = ref<DlMetricsPoint[]>([]);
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
let trendTimer: ReturnType<typeof setInterval> | undefined;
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
  }),
);

type KpiFilter = "degraded" | "failed" | "queue";
type Kpi = { label: string; value: string; warn?: boolean; filter?: KpiFilter | "" };
type KpiTone = "ok" | "warn" | "brand" | "muted";

/** KPI 带：与卡片同源（合并快照），降级/队列异常一眼可见，不另算一套 */
const kpis = computed<Kpi[]>(() => {
  const list = merged.value;
  const running = list.filter((row) => row.runtime?.running).length;
  const degraded = list.filter((row) => row.runtime?.degraded).length;
  const sum = (pick: (row: DlService) => number | undefined) => list.reduce((acc, row) => acc + (pick(row) ?? 0), 0);
  // 脚本采集器只有 eventTotal、被动采集有 received/delivered：用去重最大值汇总，
  // 避免 KPI 带「收/投 0/0」与卡片脚事件总数自相矛盾（与卡片 flowPulse 同口径）
  const eventTotal = list.reduce(
    (acc, row) => acc + Math.max(row.runtime?.eventTotal ?? 0, (row.runtime?.received ?? 0) + (row.runtime?.delivered ?? 0)),
    0,
  );
  return [
    { label: "服务", value: `${list.length}` },
    { label: "运行中", value: `${running}` },
    { label: "降级", value: `${degraded}`, warn: degraded > 0, filter: degraded > 0 ? "degraded" : "" },
    { label: "收", value: `${sum((row) => row.runtime?.received)}` },
    { label: "投递", value: `${sum((row) => row.runtime?.delivered)}` },
    { label: "事件总数", value: `${eventTotal}` },
    { label: "失败", value: `${sum((row) => row.runtime?.failed)}`, warn: sum((row) => row.runtime?.failed) > 0, filter: sum((row) => row.runtime?.failed) > 0 ? "failed" : "" },
    { label: "队列深度", value: `${sum((row) => row.runtime?.queueDepth)}`, warn: sum((row) => row.runtime?.queueDepth) > 0, filter: sum((row) => row.runtime?.queueDepth) > 0 ? "queue" : "" },
    { label: "订阅", value: `${subscriptions.value.length}` },
  ];
});

/** KPI 色调：可下钻且异常的块用 warn，其余用中性。 */
function kpiTone(kpi: Kpi): KpiTone {
  if (kpi.warn) return "warn";
  if (kpi.label === "运行中") return "ok";
  if (kpi.label === "事件总数" || kpi.label === "投递") return "brand";
  return "muted";
}

/** 总览头部聚合：运行中 / 降级 / 累计事件 / 吞吐。 */
const heroStats = computed(() => {
  const list = merged.value;
  const running = list.filter((row) => row.runtime?.running).length;
  const degraded = list.filter((row) => row.runtime?.degraded).length;
  const eventTotal = list.reduce(
    (acc, row) => acc + Math.max(row.runtime?.eventTotal ?? 0, (row.runtime?.received ?? 0) + (row.runtime?.delivered ?? 0)),
    0,
  );
  const delivered = list.reduce((acc, row) => acc + (row.runtime?.delivered ?? 0), 0);
  return { total: list.length, running, degraded, eventTotal, delivered };
});

/** 趋势图折线（SVG path），数据来自 /v2/datalake/metrics/history。 */
const trendChart = computed(() => {
  const points = trend.value;
  const W = 660;
  const H = 136;
  const PAD_X = 8;
  const PAD_Y = 12;
  if (points.length < 2) {
    return { ready: false, delivered: "", eventTotal: "", area: "", received: "", max: 0, span: points.length, points: [] as Array<{ x: number; y: number; at: number; delivered: number; eventTotal: number }> };
  }
  const max = Math.max(1, ...points.map((p) => Math.max(p.delivered, p.eventTotal, p.received)));
  const x = (index: number) => PAD_X + (index / (points.length - 1)) * (W - PAD_X * 2);
  const y = (value: number) => H - PAD_Y - (Math.max(0, value) / max) * (H - PAD_Y * 2);
  const line = (pick: (p: DlMetricsPoint) => number) =>
    points.map((p, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(pick(p)).toFixed(1)}`).join(" ");
  const deliveredPath = line((p) => p.delivered);
  const areaPath = `${deliveredPath} L${x(points.length - 1).toFixed(1)},${(H - PAD_Y).toFixed(1)} L${x(0).toFixed(1)},${(H - PAD_Y).toFixed(1)} Z`;
  return {
    ready: true,
    delivered: deliveredPath,
    eventTotal: line((p) => p.eventTotal),
    received: line((p) => p.received),
    area: areaPath,
    max,
    span: points.length,
    points: points.map((p, index) => ({ x: x(index), y: y(p.delivered), at: p.at, delivered: p.delivered, eventTotal: p.eventTotal })),
  };
});

/** 趋势首尾对比（近 30 分钟投递增量） */
const trendDelta = computed(() => {
  const points = trend.value;
  if (points.length < 2) return null;
  return points[points.length - 1].delivered - points[0].delivered;
});

/** 趋势最新一帧的失败合计 */
const trendFailed = computed(() => {
  const points = trend.value;
  return points.length ? points[points.length - 1].failed : 0;
});

/** KPI 下钻：点「降级 / 失败 / 队列深度」只看对应服务，再点一次取消 */
const kpiFilter = ref<KpiFilter | "">("");
const KPI_FILTER_LABELS: Record<KpiFilter, string> = {
  degraded: "仅看降级服务",
  failed: "仅看有失败的服务",
  queue: "仅看队列积压的服务",
};
const visibleGraphs = computed(() => {
  const filter = kpiFilter.value;
  if (!filter) return graphs.value;
  return graphs.value.filter(({ service }) => {
    const runtime = service.runtime;
    if (filter === "degraded") return Boolean(runtime?.degraded);
    if (filter === "failed") return (runtime?.failed ?? 0) > 0;
    return (runtime?.queueDepth ?? 0) > 0;
  });
});
function toggleKpiFilter(next: KpiFilter): void {
  kpiFilter.value = kpiFilter.value === next ? "" : next;
}
function clearKpiFilter(): void { kpiFilter.value = ""; }

/** 单服务健康度（0~100）：投递 / (投递 + 失败)，无流量时按 100 处理。 */
function healthOf(service: DlService): number {
  const delivered = service.runtime?.delivered ?? 0;
  const failed = service.runtime?.failed ?? 0;
  if (delivered + failed <= 0) return 100;
  return Math.round((delivered / (delivered + failed)) * 100);
}

/** 单服务健康度色阶。 */
function healthClass(service: DlService): string {
  if (service.runtime?.degraded || (service.runtime?.failed ?? 0) > 0) return "is-warn";
  if (!service.runtime?.running) return "";
  return "is-ok";
}

async function loadTrend(): Promise<void> {
  try {
    const history = await api.metricsHistory(30);
    if (active && Array.isArray(history?.points)) {
      trend.value = history.points;
    }
  } catch {
    // 旧后端没有趋势端点时保持上次数据，不打断总览
  }
}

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
      api.metricsHistory(30).catch(() => null),
    ]);
    if (!active) return;
    const [serviceResult, pipelineResult, sinkResult, subResult, metricResult, trendResult] = results;
    notEnabled.value = serviceResult.status === "rejected"
      && serviceResult.reason instanceof DatalakeError
      && serviceResult.reason.status === 404;
    loadError.value = notEnabled.value ? "" : results
      .slice(0, 5)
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
    if (trendResult.status === "fulfilled" && trendResult.value && Array.isArray(trendResult.value.points)) {
      trend.value = trendResult.value.points;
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
function startTrendTimer(): void {
  if (trendTimer) return;
  trendTimer = setInterval(() => { if (active) void loadTrend(); }, 10000);
}
function stopTrendTimer(): void { if (trendTimer) { clearInterval(trendTimer); trendTimer = undefined; } }

onMounted(() => {
  void load();
  connectStream();
  connectSocket();
  startTrendTimer();
});
onActivated(() => { active = true; void load(); connectStream(); connectSocket(); startTrendTimer(); });
onDeactivated(() => { active = false; closeStream(); closeSocket(); stopFallback(); stopReconnect(); stopTrendTimer(); });
onUnmounted(() => { active = false; closeStream(); closeSocket(); stopFallback(); stopReconnect(); stopTrendTimer(); });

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
  <div class="dl-overview dl-page data-workspace data-console" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="streamLive ? 'is-live' : (updatedAt ? 'is-warn' : 'is-idle')" />
          Datalake Observatory · 每 2 秒推送
        </span>
        <h2 class="dl-hero__title">数据湖 <em>实时脉搏</em></h2>
        <p class="dl-hero__sub">
          采集器 → 处理段 → Sink → 订阅的全链路编排与运行态总览；计数增长时连线自动点亮，降级、失败与队列积压可一键下钻。
        </p>
        <div class="dl-hero__meta">
          <span class="dl-pill" :class="streamLive ? 'dl-pill--ok is-live' : (updatedAt ? 'dl-pill--warn' : 'dl-pill--muted')">
            <i />{{ streamLive ? "实时推送中" : updatedAt ? "实时推送已断开 · 轮询兜底中" : "等待连接" }}
          </span>
          <span class="dl-pill dl-pill--muted">{{ loading ? "更新中…" : updatedAt ? `更新于 ${updatedAt}` : "等待数据" }}</span>
          <span class="dl-pill dl-pill--muted">{{ heroStats.total }} 个服务 · {{ subscriptions.length }} 个订阅</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton v-if="updatedAt && !streamLive" size="small" type="primary" icon="Refresh" tip="重新连接实时推送" show-text @click="reconnectStream">重连</ReButton>
          <ReButton v-else size="small" icon="Refresh" tip="刷新总览" show-text :loading="loading" @click="load">刷新</ReButton>
          <ReButton size="small" type="primary" icon="SetUp" tip="服务管理" show-text @click="openManage">服务管理</ReButton>
        </div>
        <div class="dl-hero__metrics">
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">累计事件</span>
            <span class="dl-hero-stat__value is-brand">{{ heroStats.eventTotal }}<small>条</small></span>
            <span class="dl-hero-stat__hint">投递 {{ heroStats.delivered }}</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">运行中</span>
            <span class="dl-hero-stat__value">{{ heroStats.running }}<small>/ {{ heroStats.total }}</small></span>
            <span class="dl-hero-stat__hint" :class="{ 'dl-ov-warn': heroStats.degraded > 0 }">{{ heroStats.degraded > 0 ? `${heroStats.degraded} 个降级` : "全部健康" }}</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">30 分钟投递</span>
            <span class="dl-hero-stat__value">{{ trendDelta === null ? "—" : `${trendDelta >= 0 ? "+" : ""}${trendDelta}` }}</span>
            <span class="dl-hero-stat__hint">{{ trend.length ? `采样 ${trend.length} 点` : "采样中…" }}</span>
          </div>
        </div>
      </div>
    </section>

    <ElAlert v-if="loadError" :title="loadError" description="读取失败时保留上次快照" type="error" :closable="false" show-icon />

    <!-- KPI 带（可下钻） -->
    <section v-if="bootstrapped && merged.length" class="dl-ov-kpis dl-enter" role="status" aria-label="总览指标">
      <template v-for="kpi in kpis" :key="kpi.label">
        <button
          v-if="kpi.filter"
          type="button"
          class="dl-ov-kpi is-clickable"
          :class="[`is-${kpiTone(kpi)}`, { 'is-warn': kpi.warn, 'is-active': kpiFilter === kpi.filter }]"
          :aria-pressed="kpiFilter === kpi.filter"
          :aria-label="`${kpi.label} ${kpi.value}，点击${KPI_FILTER_LABELS[kpi.filter]}`"
          :title="KPI_FILTER_LABELS[kpi.filter]"
          @click="toggleKpiFilter(kpi.filter)"
        >
          <span class="dl-ov-kpi__label">{{ kpi.label }}</span>
          <strong class="dl-ov-kpi__value">{{ kpi.value }}</strong>
          <span class="dl-ov-kpi__hint">{{ KPI_FILTER_LABELS[kpi.filter] }}</span>
        </button>
        <div v-else class="dl-ov-kpi" :class="[`is-${kpiTone(kpi)}`, { 'is-warn': kpi.warn }]">
          <span class="dl-ov-kpi__label">{{ kpi.label }}</span>
          <strong class="dl-ov-kpi__value">{{ kpi.value }}</strong>
          <span class="dl-ov-kpi__hint">实时快照</span>
        </div>
      </template>
    </section>

    <!-- 趋势 + 下钻提示 -->
    <section v-if="bootstrapped && merged.length" class="dl-card dl-ov-trend dl-enter">
      <div class="dl-card__head">
        <h3 class="dl-card__title">近 30 分钟吞吐趋势 <small>每 2 秒采样一次全域聚合值</small></h3>
        <span class="dl-card__spacer" />
        <span class="dl-ov-legend"><i class="is-delivered" />投递</span>
        <span class="dl-ov-legend"><i class="is-event" />事件总数</span>
        <span class="dl-ov-legend"><i class="is-failed" />失败 {{ trendFailed }}</span>
      </div>
      <div v-if="trendChart.ready" class="dl-ov-trend__body">
        <svg class="dl-ov-trend__svg" :viewBox="`0 0 660 136`" preserveAspectRatio="none" role="img" aria-label="近 30 分钟投递与事件总数趋势">
          <line x1="8" y1="124" x2="652" y2="124" class="dl-ov-trend__axis" />
          <line x1="8" y1="68" x2="652" y2="68" class="dl-ov-trend__grid" />
          <path :d="trendChart.area" class="dl-ov-trend__area" />
          <path :d="trendChart.eventTotal" class="dl-ov-trend__line is-event" />
          <path :d="trendChart.delivered" class="dl-ov-trend__line is-delivered" />
          <circle
            v-if="trendChart.points.length"
            :cx="trendChart.points[trendChart.points.length - 1].x"
            :cy="trendChart.points[trendChart.points.length - 1].y"
            r="3.5"
            class="dl-ov-trend__dot"
          />
        </svg>
        <div class="dl-ov-trend__side">
          <div class="dl-ov-trend__stat">
            <span>当前投递</span>
            <b class="dl-num">{{ trend[trend.length - 1]?.delivered ?? 0 }}</b>
          </div>
          <div class="dl-ov-trend__stat">
            <span>当前事件总数</span>
            <b class="dl-num">{{ trend[trend.length - 1]?.eventTotal ?? 0 }}</b>
          </div>
          <div class="dl-ov-trend__stat">
            <span>采样峰值</span>
            <b class="dl-num">{{ trendChart.max }}</b>
          </div>
        </div>
      </div>
      <div v-else class="dl-ov-trend__empty">
        <span class="dl-ov-trend__pulse" aria-hidden="true"></span>
        <span>{{ trend.length === 1 ? "已收到首个采样点，约 2 秒后绘制趋势…" : "正在收集趋势采样（后端 /metrics/history 每 2 秒记一点）…" }}</span>
      </div>
    </section>

    <div v-if="kpiFilter" class="dl-ov-filter" role="status">
      <span class="dl-pill dl-pill--warn"><i />{{ KPI_FILTER_LABELS[kpiFilter] }}</span>
      <span>当前显示 {{ visibleGraphs.length }} / {{ merged.length }} 个服务</span>
      <ReButton size="small" icon="RefreshLeft" tip="清除筛选" show-text @click="clearKpiFilter">清除筛选</ReButton>
    </div>

    <!-- 骨架 -->
    <div v-if="!bootstrapped" class="dl-ov-skeleton" role="status" aria-busy="true" aria-label="总览加载中">
      <div class="dl-skel dl-ov-skel dl-ov-skel--head"></div>
      <div class="dl-ov-skel-grid">
        <div class="dl-skel dl-ov-skel"></div>
        <div class="dl-skel dl-ov-skel"></div>
      </div>
    </div>

    <!-- 未启用 -->
    <section v-else-if="notEnabled" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.66 3.13 3 7 3s7-1.34 7-3V6" /><path d="M5 12v6c0 1.66 3.13 3 7 3s7-1.34 7-3v-6" /></svg>
      </span>
      <h3 class="dl-empty__title">数据湖服务未启用</h3>
      <p class="dl-empty__desc">当前宿主没有装配数据湖端口层（<code>/v2/datalake</code> 返回 404）。请确认已引入 <code>spring-support-datalake-starter</code> 并开启 <code>datalake.enabled=true</code>。</p>
    </section>

    <!-- 空态 -->
    <section v-else-if="!merged.length && !loading" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7" height="6" rx="1.5" /><rect x="14" y="4" width="7" height="6" rx="1.5" /><rect x="3" y="14" width="7" height="6" rx="1.5" /><rect x="14" y="14" width="7" height="6" rx="1.5" /><path d="M10 7h4M10 17h4" /></svg>
      </span>
      <h3 class="dl-empty__title">还没有数据湖服务</h3>
      <p class="dl-empty__desc">先在服务管理里创建一个「采集器 + 管线」的服务，启动后这里会出现实时链路与吞吐趋势。</p>
      <div class="dl-empty__actions">
        <ReButton size="small" type="primary" icon="Plus" show-text @click="openManage">去创建服务</ReButton>
      </div>
    </section>

    <section v-else-if="kpiFilter && !visibleGraphs.length" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">∅</span>
      <h3 class="dl-empty__title">没有符合「{{ KPI_FILTER_LABELS[kpiFilter] }}」的服务</h3>
      <p class="dl-empty__desc">当前筛选条件下没有匹配项，可以清除筛选查看全部服务。</p>
      <div class="dl-empty__actions">
        <ReButton size="small" icon="RefreshLeft" show-text @click="clearKpiFilter">清除筛选</ReButton>
      </div>
    </section>

    <!-- 服务卡片 -->
    <div v-else class="dl-ov-grid">
      <section v-for="(item, index) in visibleGraphs" :key="item.service.id" class="dl-card dl-ov-card dl-enter">
        <header class="dl-ov-card__head">
          <span class="dl-ov-card__index" aria-hidden="true">{{ String(index + 1).padStart(2, "0") }}</span>
          <div class="dl-ov-card__title">
            <strong>{{ item.service.name || item.service.id }}</strong>
            <span class="dl-mono">{{ item.service.id }} → {{ item.service.pipelineId }}</span>
          </div>
          <div class="dl-ov-card__meta">
            <span class="dl-pill" :class="item.service.runtime?.degraded ? 'dl-pill--warn' : (item.service.runtime?.running ? 'dl-pill--ok is-live' : 'dl-pill--muted')">
              <i />{{ item.service.runtime?.degraded ? "部分失败" : item.service.runtime?.running ? "运行中" : "已停止" }}
            </span>
            <ReButton size="small" icon="Setting" tip="打开服务配置" show-text @click="openService(item.service.id)">配置</ReButton>
          </div>
        </header>
        <div class="dl-ov-card__health">
          <div class="dl-bar" :class="healthClass(item.service)"><i :style="{ width: `${healthOf(item.service)}%` }" /></div>
          <span class="dl-num">健康度 {{ healthOf(item.service) }}%</span>
          <span v-if="item.service.runtime?.lastTraceId" class="dl-ov-trace">trace {{ item.service.runtime.lastTraceId }}</span>
        </div>
        <DlFlowGraph
          class="dl-ov-graph"
          :data="item.graph"
          :node-types="dlNodeTypes"
          :active-edge-ids="item.activeEdges"
          height="230px"
        />
        <footer class="dl-ov-stats">
          <div class="dl-ov-stat"><span>收</span><b class="dl-num">{{ item.service.runtime?.received ?? 0 }}</b></div>
          <div class="dl-ov-stat"><span>投递</span><b class="dl-num">{{ item.service.runtime?.delivered ?? 0 }}</b></div>
          <div class="dl-ov-stat" :class="{ 'is-err': (item.service.runtime?.failed ?? 0) > 0 }"><span>失败</span><b class="dl-num">{{ item.service.runtime?.failed ?? 0 }}</b></div>
          <div class="dl-ov-stat"><span>丢弃</span><b class="dl-num">{{ item.service.runtime?.dropped ?? 0 }}</b></div>
          <div class="dl-ov-stat" :class="{ 'is-warn': (item.service.runtime?.queueDepth ?? 0) > 0 }"><span>队列</span><b class="dl-num">{{ item.service.runtime?.queueDepth ?? 0 }}</b></div>
          <div class="dl-ov-stat"><span>事件总数</span><b class="dl-num">{{ item.service.runtime?.eventTotal ?? 0 }}</b></div>
          <div class="dl-ov-stat is-time">
            <span>最近事件</span>
            <b v-if="item.service.runtime?.lastEventAt"><ReTime :value="item.service.runtime.lastEventAt" relative /></b>
            <b v-else>—</b>
          </div>
        </footer>
      </section>
    </div>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-overview { height: 100%; min-height: 0; overflow: auto; }
.dl-ov-warn { color: var(--status-warning) !important; font-weight: 650; }

/* KPI 带 */
.dl-ov-kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(108px, 1fr));
  gap: 10px;
}
.dl-ov-kpi {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 11px 12px 10px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  text-align: left;
  font: inherit;
  color: inherit;
}
.dl-ov-kpi::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--border-default);
}
.dl-ov-kpi.is-brand::before { background: var(--brand-gradient); }
.dl-ov-kpi.is-ok::before { background: var(--status-success); }
.dl-ov-kpi.is-warn::before { background: var(--status-warning); }
.dl-ov-kpi__label { font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 650; white-space: nowrap; }
.dl-ov-kpi__value { font-size: 22px; font-weight: 760; letter-spacing: -0.02em; line-height: 1.1; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.dl-ov-kpi.is-brand .dl-ov-kpi__value { background: var(--brand-gradient); -webkit-background-clip: text; background-clip: text; color: transparent; }
.dl-ov-kpi.is-warn .dl-ov-kpi__value { color: var(--status-warning); }
.dl-ov-kpi__hint { font-size: 10.5px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-ov-kpi.is-clickable { cursor: pointer; transition: border-color 140ms var(--ease-out), transform 140ms var(--ease-out); }
.dl-ov-kpi.is-clickable:hover { border-color: var(--brand-300); transform: translateY(-1px); }
.dl-ov-kpi.is-clickable:focus-visible { outline: none; box-shadow: var(--focus-ring); }
.dl-ov-kpi.is-active { border-color: var(--brand-500); background: var(--brand-50); }
.dl-ov-kpi.is-active .dl-ov-kpi__hint { color: var(--brand-600); }

/* 趋势卡 */
.dl-ov-trend__body { display: grid; grid-template-columns: minmax(0, 1fr) 176px; gap: 16px; padding: 14px 16px 12px; align-items: stretch; }
.dl-ov-trend__svg { width: 100%; height: 136px; display: block; }
.dl-ov-trend__axis { stroke: var(--border-default); stroke-width: 1; }
.dl-ov-trend__grid { stroke: var(--border-subtle); stroke-width: 1; stroke-dasharray: 4 5; }
.dl-ov-trend__area { fill: var(--brand-400); opacity: 0.14; }
.dl-ov-trend__line { fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.dl-ov-trend__line.is-delivered { stroke: var(--brand-500); }
.dl-ov-trend__line.is-event { stroke: var(--status-success); stroke-dasharray: 5 4; opacity: 0.9; }
.dl-ov-trend__dot { fill: var(--brand-500); stroke: var(--bg-container); stroke-width: 2; }
.dl-ov-trend__side { display: flex; flex-direction: column; justify-content: center; gap: 10px; padding-left: 16px; border-left: 1px solid var(--border-subtle); }
.dl-ov-trend__stat { display: flex; flex-direction: column; gap: 1px; }
.dl-ov-trend__stat span { font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 600; }
.dl-ov-trend__stat b { font-size: 20px; font-weight: 750; letter-spacing: -0.01em; color: var(--text-primary); }
.dl-ov-trend__empty { display: flex; align-items: center; gap: 10px; padding: 26px 18px; font-size: 12px; color: var(--text-tertiary); }
.dl-ov-trend__pulse { width: 9px; height: 9px; border-radius: 50%; background: var(--brand-500); box-shadow: 0 0 0 4px var(--brand-50); animation: dl-ov-pulse 1.4s ease-out infinite; }
.dl-ov-legend { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.dl-ov-legend i { width: 10px; height: 3px; border-radius: 2px; display: inline-block; }
.dl-ov-legend i.is-delivered { background: var(--brand-500); }
.dl-ov-legend i.is-event { background: var(--status-success); }
.dl-ov-legend i.is-failed { background: var(--status-error); }

.dl-ov-filter { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; color: var(--text-secondary); font-size: 12px; }

/* 服务卡片 */
.dl-ov-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(860px, 100%), 1fr)); gap: 16px; }
.dl-ov-card { display: flex; flex-direction: column; overflow: hidden; }
.dl-ov-card__head { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--border-subtle); }
.dl-ov-card__index {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 760;
  letter-spacing: 0.02em;
  color: var(--brand-600);
  background: var(--brand-50);
  border: 1px solid var(--brand-300);
  font-variant-numeric: tabular-nums;
}
.dl-ov-card__title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dl-ov-card__title strong { font-size: 14px; font-weight: 680; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-ov-card__title span { color: var(--text-tertiary); font-size: 11px; overflow-wrap: anywhere; }
.dl-ov-card__meta { margin-left: auto; display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.dl-ov-card__health { display: flex; align-items: center; gap: 10px; padding: 9px 16px; border-bottom: 1px solid var(--border-subtle); background: var(--bg-container); font-size: 11px; color: var(--text-tertiary); }
.dl-ov-card__health .dl-bar { flex: 1 1 auto; max-width: 260px; }
.dl-ov-card__health > span { white-space: nowrap; }
.dl-ov-trace { color: var(--text-tertiary); font-size: 11px; font-family: var(--font-family-mono); margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 46%; }
.dl-ov-graph { min-height: 230px; overflow-x: auto; overflow-y: hidden; background: var(--bg-container); }
.dl-ov-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)) minmax(110px, 1.3fr); gap: 0; border-top: 1px solid var(--border-subtle); background: var(--bg-container); }
.dl-ov-stat { display: flex; flex-direction: column; gap: 2px; padding: 9px 12px; border-right: 1px solid var(--border-subtle); min-width: 0; }
.dl-ov-stat:last-child { border-right: none; }
.dl-ov-stat span { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 600; white-space: nowrap; }
.dl-ov-stat b { font-size: 14px; font-weight: 700; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-ov-stat.is-err b { color: var(--status-error); }
.dl-ov-stat.is-warn b { color: var(--status-warning); }
.dl-ov-stat.is-time b { font-size: 12px; font-weight: 600; color: var(--text-secondary); }

/* 骨架 */
.dl-ov-skeleton { display: flex; flex-direction: column; gap: 12px; }
.dl-ov-skel { height: 260px; border-radius: var(--radius-lg); }
.dl-ov-skel--head { height: 92px; opacity: 0.8; }
.dl-ov-skel-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(860px, 100%), 1fr)); gap: 16px; }

@keyframes dl-ov-pulse { 0% { box-shadow: 0 0 0 0 var(--brand-300); } 70% { box-shadow: 0 0 0 8px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
@media (max-width: 900px) {
  .dl-ov-trend__body { grid-template-columns: 1fr; }
  .dl-ov-trend__side { flex-direction: row; flex-wrap: wrap; padding-left: 0; border-left: none; border-top: 1px solid var(--border-subtle); padding-top: 10px; }
  .dl-ov-stats { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .dl-ov-stat { border-bottom: 1px solid var(--border-subtle); }
}
@media (prefers-reduced-motion: reduce) {
  .dl-ov-trend__pulse { animation: none; }
  .dl-ov-kpi.is-clickable { transition: none; }
}
</style>
