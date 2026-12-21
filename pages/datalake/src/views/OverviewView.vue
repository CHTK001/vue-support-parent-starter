<script setup lang="ts">
/**
 * 数据湖驾驶舱（`/datalake/overview`）：全局实时脉搏 + 指标轨 + 吞吐趋势。
 *
 * 「每个服务一条独立脉搏」：每张服务卡渲染一个 ReFlowGraph 紧凑图（采集器 → 处理段
 * 逐处理器 → Sink → 订阅，每列最多 3 个最活跃节点），服务计数较上一帧增长时点亮最多
 * 3 条下游连线做流动动画；所有数据来自全局单例实时通道（SSE + Socket 双路，断线降级
 * 5 秒轮询），与服务管理 / 服务配置共用同一条连接。
 */
import { computed, onActivated, onMounted, onUnmounted, ref, watch } from "vue";
import { ElAlert } from "element-plus";
import { getConfig } from "@repo/config";
import { useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReTime from "@repo/ui/re-time";
import DlServicePulse from "../components/DlServicePulse.vue";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { mergeLiveRuntime, useDatalakeRealtime } from "../composables/useDatalakeRealtime";
import type { DatalakePipeline, DatalakeSink, DlMetricsPoint, DlService, DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeOverview" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();
const realtime = useDatalakeRealtime(props.apiBase);

const definitions = ref<DlService[]>([]);
const pipelines = ref<DatalakePipeline[]>([]);
const sinks = ref<DatalakeSink[]>([]);
const subscriptions = ref<DlSubscription[]>([]);
const trend = ref<DlMetricsPoint[]>([]);
const trendUnsupported = ref(false);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const updatedAt = ref("");
let trendTimer: ReturnType<typeof setInterval> | undefined;
let active = true;

/** 服务定义 + 全局实时 runtime 合并 */
const merged = computed<DlService[]>(() => mergeLiveRuntime(definitions.value, realtime.services.value));
const dslOf = (pipelineId: string): string | undefined => pipelines.value.find((row) => row.id === pipelineId)?.dsl;

/** 通道展示文案 */
const channelText = computed(() => {
  if (realtime.channel.value === "sse") return "SSE 实时中";
  if (realtime.channel.value === "socket") return "Socket 实时中";
  if (realtime.channel.value === "poll") return "轮询兜底中";
  return "等待连接…";
});

/** 计数增长检测：上一帧各服务计数快照 */
const prevTotals = new Map<string, number>();
const pulse = ref<Record<string, boolean>>({});
watch(merged, (next) => {
  const liveIds = new Set(next.map((row) => row.id));
  for (const id of [...prevTotals.keys()]) if (!liveIds.has(id)) prevTotals.delete(id);
  const nextPulse: Record<string, boolean> = {};
  for (const row of next) {
    const total = Math.max(
      row.runtime?.eventTotal ?? 0,
      (row.runtime?.received ?? 0) + (row.runtime?.delivered ?? 0),
      (row.runtime?.failed ?? 0) + (row.runtime?.dropped ?? 0),
    );
    const prev = prevTotals.get(row.id);
    nextPulse[row.id] = prev !== undefined && total > prev;
    prevTotals.set(row.id, total);
  }
  pulse.value = nextPulse;
});

type KpiFilter = "degraded" | "failed" | "queue";
type KpiTone = "ok" | "warn" | "brand" | "muted";
type Kpi = { label: string; value: string; hint: string; warn?: boolean; filter?: KpiFilter | ""; tone: KpiTone };

const kpis = computed<Kpi[]>(() => {
  const list = merged.value;
  const running = list.filter((row) => row.runtime?.running).length;
  const degraded = list.filter((row) => row.runtime?.degraded).length;
  const sum = (pick: (row: DlService) => number | undefined) => list.reduce((acc, row) => acc + (pick(row) ?? 0), 0);
  const eventTotal = list.reduce(
    (acc, row) => acc + Math.max(row.runtime?.eventTotal ?? 0, (row.runtime?.received ?? 0) + (row.runtime?.delivered ?? 0)),
    0,
  );
  const failed = sum((row) => row.runtime?.failed);
  const queue = sum((row) => row.runtime?.queueDepth);
  return [
    { label: "服务", value: `${list.length}`, hint: "采集器实例", tone: "muted" },
    { label: "运行中", value: `${running}`, hint: `${list.length ? Math.round((running / list.length) * 100) : 0}% 在线`, tone: "ok" },
    { label: "降级", value: `${degraded}`, hint: degraded > 0 ? "点击只看降级" : "运行健康", warn: degraded > 0, filter: degraded > 0 ? "degraded" : "", tone: degraded > 0 ? "warn" : "muted" },
    { label: "收", value: `${sum((row) => row.runtime?.received)}`, hint: "采集接收累计", tone: "muted" },
    { label: "投递", value: `${sum((row) => row.runtime?.delivered)}`, hint: "成功投递累计", tone: "brand" },
    { label: "事件总数", value: `${eventTotal}`, hint: "去重聚合口径", tone: "brand" },
    { label: "失败", value: `${failed}`, hint: failed > 0 ? "点击只看失败" : "无失败", warn: failed > 0, filter: failed > 0 ? "failed" : "", tone: failed > 0 ? "warn" : "muted" },
    { label: "队列深度", value: `${queue}`, hint: queue > 0 ? "点击只看积压" : "无积压", warn: queue > 0, filter: queue > 0 ? "queue" : "", tone: queue > 0 ? "warn" : "muted" },
    { label: "订阅", value: `${subscriptions.value.length}`, hint: "SPI 注册客户端", tone: "muted" },
  ];
});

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

/* ---------- 吞吐趋势（悬停十字线 + 浮层） ---------- */
const TREND_W = 760;
const TREND_H = 176;
const TREND_PAD = { l: 44, r: 14, t: 14, b: 26 };

function niceCeil(value: number): number {
  if (value <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(value));
  const norm = value / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return nice * mag;
}
function formatClock(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const trendChart = computed(() => {
  const points = trend.value;
  const W = TREND_W;
  const H = TREND_H;
  const { l: PAD_L, r: PAD_R, t: PAD_T, b: PAD_B } = TREND_PAD;
  if (points.length < 2) {
    return {
      ready: false, delivered: "", eventTotal: "", received: "", area: "", max: 0, span: points.length,
      yTicks: [] as Array<{ y: number; label: string }>,
      xTicks: [] as Array<{ x: number; label: string; anchor: string }>,
      points: [] as Array<{ x: number; yD: number; yE: number; at: number; delivered: number; eventTotal: number; received: number; failed: number }>,
    };
  }
  const peak = Math.max(1, ...points.map((p) => Math.max(p.delivered, p.eventTotal, p.received)));
  const yMax = niceCeil(peak);
  const x = (index: number) => PAD_L + (index / (points.length - 1)) * (W - PAD_L - PAD_R);
  const y = (value: number) => H - PAD_B - (Math.max(0, value) / yMax) * (H - PAD_T - PAD_B);
  const line = (pick: (p: DlMetricsPoint) => number) =>
    points.map((p, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(pick(p)).toFixed(1)}`).join(" ");
  const deliveredPath = line((p) => p.delivered);
  const baseY = (H - PAD_B).toFixed(1);
  const areaPath = `${deliveredPath} L${x(points.length - 1).toFixed(1)},${baseY} L${x(0).toFixed(1)},${baseY} Z`;
  const mid = Math.floor((points.length - 1) / 2);
  return {
    ready: true,
    delivered: deliveredPath,
    eventTotal: line((p) => p.eventTotal),
    received: line((p) => p.received),
    area: areaPath,
    max: peak,
    span: points.length,
    yTicks: [{ y: y(yMax), label: `${yMax}` }, { y: y(yMax / 2), label: `${yMax / 2}` }, { y: y(0), label: "0" }],
    xTicks: [
      { x: x(0), label: formatClock(points[0].at), anchor: "start" },
      { x: x(mid), label: formatClock(points[mid].at), anchor: "middle" },
      { x: x(points.length - 1), label: formatClock(points[points.length - 1].at), anchor: "end" },
    ],
    points: points.map((p, index) => ({
      x: x(index), yD: y(p.delivered), yE: y(p.eventTotal), at: p.at,
      delivered: p.delivered, eventTotal: p.eventTotal, received: p.received, failed: p.failed,
    })),
  };
});

const trendHover = ref(-1);
const trendHoverPoint = computed(() => trendChart.value.points[trendHover.value] ?? null);
function onTrendMove(event: MouseEvent): void {
  const el = event.currentTarget as HTMLElement | null;
  const pts = trendChart.value.points;
  if (!el || !pts.length) return;
  const rect = el.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
  const x = TREND_PAD.l + ratio * (TREND_W - TREND_PAD.l - TREND_PAD.r);
  let best = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  pts.forEach((p, index) => {
    const dist = Math.abs(p.x - x);
    if (dist < bestDist) { bestDist = dist; best = index; }
  });
  trendHover.value = best;
}
function onTrendLeave(): void { trendHover.value = -1; }

const trendDelta = computed(() => {
  const points = trend.value;
  if (points.length < 2) return null;
  return points[points.length - 1].delivered - points[0].delivered;
});
const trendFailed = computed(() => (trend.value.length ? trend.value[trend.value.length - 1].failed : 0));

/* ---------- 指标轨下钻 ---------- */
const kpiFilter = ref<KpiFilter | "">("");
const KPI_FILTER_LABELS: Record<KpiFilter, string> = { degraded: "仅看降级服务", failed: "仅看有失败的服务", queue: "仅看队列积压的服务" };
const visibleServices = computed(() => {
  const filter = kpiFilter.value;
  if (!filter) return merged.value;
  return merged.value.filter((row) => {
    const runtime = row.runtime;
    if (filter === "degraded") return Boolean(runtime?.degraded);
    if (filter === "failed") return (runtime?.failed ?? 0) > 0;
    return (runtime?.queueDepth ?? 0) > 0;
  });
});
function toggleKpiFilter(next: KpiFilter): void { kpiFilter.value = kpiFilter.value === next ? "" : next; }
function clearKpiFilter(): void { kpiFilter.value = ""; }

function healthOf(service: DlService): number {
  const delivered = service.runtime?.delivered ?? 0;
  const failed = service.runtime?.failed ?? 0;
  if (delivered + failed <= 0) return 100;
  return Math.round((delivered / (delivered + failed)) * 100);
}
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
      trendUnsupported.value = false;
    }
  } catch (error) {
    if ((error as { status?: number })?.status === 404) trendUnsupported.value = true;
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
      api.metricsHistory(30).catch((error: unknown) => {
        if ((error as { status?: number })?.status === 404) trendUnsupported.value = true;
        return null;
      }),
    ]);
    if (!active) return;
    const [serviceResult, pipelineResult, sinkResult, subResult, metricResult, trendResult] = results;
    notEnabled.value = serviceResult.status === "rejected"
      && serviceResult.reason instanceof DatalakeError
      && serviceResult.reason.status === 404;
    loadError.value = notEnabled.value ? "" : results
      .slice(0, 5)
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => (result.reason instanceof Error ? result.reason.message : String(result.reason)))
      .filter((text, index, list) => list.indexOf(text) === index)
      .join("；");
    if (serviceResult.status === "fulfilled") definitions.value = Array.isArray(serviceResult.value) ? serviceResult.value : [];
    if (pipelineResult.status === "fulfilled") pipelines.value = Array.isArray(pipelineResult.value) ? pipelineResult.value : [];
    if (sinkResult.status === "fulfilled") sinks.value = Array.isArray(sinkResult.value) ? sinkResult.value : [];
    if (subResult.status === "fulfilled") subscriptions.value = Array.isArray(subResult.value) ? subResult.value : [];
    if (metricResult.status === "fulfilled" && Array.isArray(metricResult.value.services) && !realtime.connected.value) {
      // 全局通道尚未连上时先用快照渲染，不伪造连接态（连通后由实时帧接管）
      definitions.value = definitions.value.map((row) => {
        const latest = metricResult.value.services.find((item) => item.id === row.id);
        return latest ? { ...row, runtime: latest.runtime ?? row.runtime } : row;
      });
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

function openService(id: string): void { void router.push(`/datalake/services/${id}`); }
function openServices(): void { void router.push("/datalake/services"); }
function openData(): void { void router.push("/datalake/data"); }
function openSinks(): void { void router.push("/datalake/sinks"); }

onMounted(() => {
  void load();
  void loadTrend();
  trendTimer = setInterval(() => { if (active) void loadTrend(); }, 10000);
});
onActivated(() => { active = true; void load(); if (!trendTimer) trendTimer = setInterval(() => { if (active) void loadTrend(); }, 10000); });
onUnmounted(() => { active = false; if (trendTimer) { clearInterval(trendTimer); trendTimer = undefined; } });
</script>

<template>
  <div class="dl-cockpit dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="realtime.connected.value ? 'is-live' : (updatedAt ? 'is-warn' : 'is-idle')" />
          Datalake Cockpit · 全局实时 SSE + Socket 双通道
        </span>
        <h2 class="dl-hero__title">数据湖 <em>实时驾驶舱</em></h2>
        <p class="dl-hero__sub">
          每个服务一条独立脉搏（ReFlowGraph 实时动画）：采集器 → 处理段逐处理器 → Sink → 订阅客户端；只有计数真实增长时才点亮活动的前 3 条下游连线。服务管理与服务配置共用同一条全局实时通道。
        </p>
        <div class="dl-hero__meta">
          <span class="dl-pill" :class="realtime.connected.value ? 'dl-pill--ok is-live' : (updatedAt ? 'dl-pill--warn' : 'dl-pill--muted')">
            <i />{{ channelText }}
          </span>
          <span class="dl-pill dl-pill--muted">{{ realtime.updatedAt.value ? `实时帧 ${realtime.updatedAt.value}` : (updatedAt ? `快照 ${updatedAt}` : "等待数据") }}</span>
          <span class="dl-pill dl-pill--muted">{{ heroStats.total }} 个服务 · {{ subscriptions.length }} 个订阅客户端</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" icon="Refresh" tip="刷新驾驶舱" show-text :loading="loading" @click="load">刷新</ReButton>
          <ReButton size="small" icon="Coin" tip="全局数据" show-text @click="openData">全局数据</ReButton>
          <ReButton size="small" icon="Connection" tip="Sink 管理" show-text @click="openSinks">Sink 管理</ReButton>
          <ReButton size="small" type="primary" icon="SetUp" tip="服务管理" show-text @click="openServices">服务管理</ReButton>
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

    <!-- 指标轨（单卡发丝九宫格，可下钻） -->
    <section v-if="bootstrapped && merged.length" class="dl-ov-rail dl-enter" role="status" aria-label="驾驶舱指标">
      <template v-for="kpi in kpis" :key="kpi.label">
        <button
          v-if="kpi.filter"
          type="button"
          class="dl-ov-cell is-clickable"
          :class="[`is-${kpi.tone}`, { 'is-warn': kpi.warn, 'is-active': kpiFilter === kpi.filter }]"
          :aria-pressed="kpiFilter === kpi.filter"
          :aria-label="`${kpi.label} ${kpi.value}，点击${KPI_FILTER_LABELS[kpi.filter]}`"
          :title="KPI_FILTER_LABELS[kpi.filter]"
          @click="toggleKpiFilter(kpi.filter)"
        >
          <span class="dl-ov-cell__top"><span class="dl-ov-cell__label">{{ kpi.label }}</span><i class="dl-ov-cell__dot" /></span>
          <strong class="dl-ov-cell__value">{{ kpi.value }}</strong>
          <span class="dl-ov-cell__hint">{{ kpi.hint }}</span>
        </button>
        <div v-else class="dl-ov-cell" :class="[`is-${kpi.tone}`, { 'is-warn': kpi.warn }]">
          <span class="dl-ov-cell__top"><span class="dl-ov-cell__label">{{ kpi.label }}</span><i class="dl-ov-cell__dot" /></span>
          <strong class="dl-ov-cell__value">{{ kpi.value }}</strong>
          <span class="dl-ov-cell__hint">{{ kpi.hint }}</span>
        </div>
      </template>
    </section>

    <!-- 吞吐趋势 -->
    <section v-if="bootstrapped && merged.length" class="dl-card dl-ov-trend dl-enter">
      <div class="dl-card__head">
        <h3 class="dl-card__title">近 30 分钟吞吐趋势 <small>每 2 秒采样一次全域聚合值 · 悬停查看采样点</small></h3>
        <span class="dl-card__spacer" />
        <span class="dl-ov-legend"><i class="is-delivered" />投递</span>
        <span class="dl-ov-legend"><i class="is-event" />事件总数</span>
        <span class="dl-ov-legend"><i class="is-received" />接收</span>
        <span class="dl-ov-legend"><i class="is-failed" />失败 {{ trendFailed }}</span>
      </div>
      <div v-if="trendChart.ready" class="dl-ov-trend__body">
        <div class="dl-ov-trend__plot" @mousemove="onTrendMove" @mouseleave="onTrendLeave">
          <svg class="dl-ov-trend__svg" :viewBox="`0 0 ${TREND_W} ${TREND_H}`" preserveAspectRatio="none" role="img" aria-label="近 30 分钟投递与事件总数趋势">
            <defs>
              <linearGradient id="dlOvAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" class="dl-ov-stop-a" />
                <stop offset="100%" class="dl-ov-stop-b" />
              </linearGradient>
            </defs>
            <template v-for="(tick, index) in trendChart.yTicks" :key="`y-${index}`">
              <line :x1="TREND_PAD.l" :x2="TREND_W - TREND_PAD.r" :y1="tick.y" :y2="tick.y" class="dl-ov-trend__grid" :class="{ 'is-base': index === trendChart.yTicks.length - 1 }" />
              <text :x="TREND_PAD.l - 8" :y="tick.y + 3.5" text-anchor="end" class="dl-ov-trend__tick">{{ tick.label }}</text>
            </template>
            <path :d="trendChart.area" fill="url(#dlOvAreaGrad)" class="dl-ov-trend__area" />
            <path :d="trendChart.eventTotal" class="dl-ov-trend__line is-event" />
            <path :d="trendChart.received" class="dl-ov-trend__line is-received" />
            <path :d="trendChart.delivered" class="dl-ov-trend__line is-delivered" />
            <line v-if="trendHoverPoint" :x1="trendHoverPoint.x" :x2="trendHoverPoint.x" :y1="TREND_PAD.t" :y2="TREND_H - TREND_PAD.b" class="dl-ov-trend__cursor" />
            <circle v-if="trendHoverPoint" :cx="trendHoverPoint.x" :cy="trendHoverPoint.yD" r="4.5" class="dl-ov-trend__dot" />
            <circle v-else-if="trendChart.points.length" :cx="trendChart.points[trendChart.points.length - 1].x" :cy="trendChart.points[trendChart.points.length - 1].yD" r="3.5" class="dl-ov-trend__dot" />
            <template v-for="(tick, index) in trendChart.xTicks" :key="`x-${index}`">
              <text :x="tick.x" :y="TREND_H - 7" :text-anchor="tick.anchor" class="dl-ov-trend__tick">{{ tick.label }}</text>
            </template>
          </svg>
          <div v-if="trendHoverPoint" class="dl-ov-trend__tip" role="status" :style="{ left: `clamp(84px, ${(trendHoverPoint.x / TREND_W) * 100}%, calc(100% - 84px))` }">
            <span class="dl-ov-trend__tip-time">{{ formatClock(trendHoverPoint.at) }}</span>
            <span><i class="is-delivered" />投递 <b>{{ trendHoverPoint.delivered }}</b></span>
            <span><i class="is-event" />事件总数 <b>{{ trendHoverPoint.eventTotal }}</b></span>
            <span><i class="is-received" />接收 <b>{{ trendHoverPoint.received }}</b></span>
            <span><i class="is-failed" />失败 <b>{{ trendHoverPoint.failed }}</b></span>
          </div>
        </div>
        <div class="dl-ov-trend__side">
          <div class="dl-ov-trend__stat"><span>当前投递</span><b class="dl-num">{{ trend[trend.length - 1]?.delivered ?? 0 }}</b></div>
          <div class="dl-ov-trend__stat"><span>当前事件总数</span><b class="dl-num">{{ trend[trend.length - 1]?.eventTotal ?? 0 }}</b></div>
          <div class="dl-ov-trend__stat"><span>采样峰值</span><b class="dl-num">{{ trendChart.max }}</b></div>
          <div class="dl-ov-trend__meta">采样 {{ trendChart.span }} 点 · 每 2 秒</div>
        </div>
      </div>
      <div v-else class="dl-ov-trend__empty">
        <span class="dl-ov-trend__pulse" aria-hidden="true"></span>
        <span v-if="trendUnsupported">当前后端尚未提供趋势端点 <code>/v2/datalake/metrics/history</code>（404）；部署新版数据湖服务后此处会自动绘制趋势图。</span>
        <span v-else>{{ trend.length === 1 ? "已收到首个采样点，约 2 秒后绘制趋势…" : "正在收集趋势采样（后端 /metrics/history 每 2 秒记一点）…" }}</span>
      </div>
    </section>

    <div v-if="kpiFilter" class="dl-ov-filter" role="status">
      <span class="dl-pill dl-pill--warn"><i />{{ KPI_FILTER_LABELS[kpiFilter] }}</span>
      <span>当前显示 {{ visibleServices.length }} / {{ merged.length }} 个服务</span>
      <ReButton size="small" icon="RefreshLeft" tip="清除筛选" show-text @click="clearKpiFilter">清除筛选</ReButton>
    </div>

    <!-- 骨架 -->
    <div v-if="!bootstrapped" class="dl-ov-skeleton" role="status" aria-busy="true" aria-label="驾驶舱加载中">
      <div class="dl-skel dl-ov-skel dl-ov-skel--head"></div>
      <div class="dl-ov-skel-grid"><div class="dl-skel dl-ov-skel"></div><div class="dl-skel dl-ov-skel"></div></div>
    </div>

    <!-- 未启用 -->
    <section v-else-if="notEnabled" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">!</span>
      <h3 class="dl-empty__title">数据湖服务未启用</h3>
      <p class="dl-empty__desc">当前宿主没有装配数据湖端口层（<code>/v2/datalake</code> 返回 404）。请确认已引入 <code>spring-support-datalake-starter</code> 并开启 <code>datalake.enabled=true</code>。</p>
    </section>

    <!-- 空态 -->
    <section v-else-if="!merged.length && !loading" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">∅</span>
      <h3 class="dl-empty__title">还没有数据湖服务</h3>
      <p class="dl-empty__desc">先在服务管理里创建一个「采集器 + 管线」的服务，启动后这里会为每个服务显示一条独立的实时脉搏。</p>
      <div class="dl-empty__actions"><ReButton size="small" type="primary" icon="Plus" show-text @click="openServices">去创建服务</ReButton></div>
    </section>

    <section v-else-if="kpiFilter && !visibleServices.length" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">∅</span>
      <h3 class="dl-empty__title">没有符合「{{ KPI_FILTER_LABELS[kpiFilter] }}」的服务</h3>
      <p class="dl-empty__desc">当前筛选条件下没有匹配项，可以清除筛选查看全部服务。</p>
      <div class="dl-empty__actions"><ReButton size="small" icon="RefreshLeft" show-text @click="clearKpiFilter">清除筛选</ReButton></div>
    </section>

    <!-- 每服务一条脉搏 -->
    <div v-else class="dl-ov-grid">
      <section v-for="(service, index) in visibleServices" :key="service.id" class="dl-card dl-ov-card dl-enter">
        <header class="dl-ov-card__head">
          <span class="dl-ov-card__index" aria-hidden="true">{{ String(index + 1).padStart(2, "0") }}</span>
          <div class="dl-ov-card__title">
            <strong>{{ service.name || service.id }}</strong>
            <span class="dl-mono">{{ service.id }} → {{ service.pipelineId }}</span>
          </div>
          <div class="dl-ov-card__meta">
            <span class="dl-pill" :class="service.runtime?.degraded ? 'dl-pill--warn' : (service.runtime?.running ? 'dl-pill--ok is-live' : 'dl-pill--muted')">
              <i />{{ service.runtime?.degraded ? "部分失败" : service.runtime?.running ? "运行中" : "已停止" }}
            </span>
            <ReButton size="small" icon="Setting" tip="打开服务配置" show-text @click="openService(service.id)">配置</ReButton>
          </div>
        </header>
        <div class="dl-ov-card__health">
          <div class="dl-bar" :class="healthClass(service)"><i :style="{ width: `${healthOf(service)}%` }" /></div>
          <span class="dl-num">健康度 {{ healthOf(service) }}%</span>
          <span v-if="pulse[service.id]" class="dl-ov-card__live"><i />活动脉搏</span>
          <span v-if="service.runtime?.lastTraceId" class="dl-ov-trace">trace {{ service.runtime.lastTraceId }}</span>
        </div>
        <div class="dl-ov-card__pulse">
          <DlServicePulse
            :service="service"
            :dsl="dslOf(service.pipelineId)"
            :subscribers="subscriptions"
            :sinks="sinks"
            :active="Boolean(pulse[service.id])"
            height="196px"
            compact
            fit
            @node-click="openService(service.id)"
          />
        </div>
        <footer class="dl-ov-stats">
          <div class="dl-ov-stat"><span>收</span><b class="dl-num">{{ service.runtime?.received ?? 0 }}</b></div>
          <div class="dl-ov-stat"><span>投递</span><b class="dl-num">{{ service.runtime?.delivered ?? 0 }}</b></div>
          <div class="dl-ov-stat" :class="{ 'is-err': (service.runtime?.failed ?? 0) > 0 }"><span>失败</span><b class="dl-num">{{ service.runtime?.failed ?? 0 }}</b></div>
          <div class="dl-ov-stat"><span>丢弃</span><b class="dl-num">{{ service.runtime?.dropped ?? 0 }}</b></div>
          <div class="dl-ov-stat" :class="{ 'is-warn': (service.runtime?.queueDepth ?? 0) > 0 }"><span>队列</span><b class="dl-num">{{ service.runtime?.queueDepth ?? 0 }}</b></div>
          <div class="dl-ov-stat"><span>事件总数</span><b class="dl-num">{{ service.runtime?.eventTotal ?? 0 }}</b></div>
          <div class="dl-ov-stat is-time">
            <span>最近事件</span>
            <b v-if="service.runtime?.lastEventAt"><ReTime :value="service.runtime.lastEventAt" relative /></b>
            <b v-else>—</b>
          </div>
        </footer>
      </section>
    </div>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-cockpit { height: 100%; min-height: 0; overflow: auto; }
.dl-ov-warn { color: var(--status-warning) !important; font-weight: 650; }

/* 指标轨：单卡发丝九宫格 */
.dl-ov-rail { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: var(--dl-space-1); border: 1px solid var(--border-subtle); border-radius: var(--radius-xl); background: var(--border-subtle); box-shadow: var(--shadow-sm); overflow: hidden; }
.dl-ov-cell { position: relative; display: flex; flex-direction: column; gap: var(--dl-space-1); min-width: 0; padding: var(--dl-space-3) var(--dl-space-3) var(--dl-space-2); border: none; background: var(--bg-container); text-align: left; font: inherit; color: inherit; transition: background var(--duration-fast) var(--ease-out); }
.dl-ov-cell.is-clickable { cursor: pointer; }
.dl-ov-cell.is-clickable:hover { background: var(--brand-50); }
.dl-ov-cell.is-clickable:focus-visible { outline: none; box-shadow: var(--focus-ring); z-index: 1; }
.dl-ov-cell.is-active { background: var(--brand-50); box-shadow: inset 0 -2px 0 var(--brand-500); }
.dl-ov-cell__top { display: flex; align-items: center; justify-content: space-between; gap: var(--dl-space-1); }
.dl-ov-cell__label { font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dl-ov-cell__dot { width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto; background: var(--border-default); }
.dl-ov-cell.is-brand .dl-ov-cell__dot { background: var(--brand-500); }
.dl-ov-cell.is-ok .dl-ov-cell__dot { background: var(--status-success); }
.dl-ov-cell.is-warn .dl-ov-cell__dot { background: var(--status-warning); }
.dl-ov-cell__value { font-size: 23px; font-weight: 760; letter-spacing: -0.02em; line-height: 1.1; color: var(--text-primary); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dl-ov-cell.is-brand .dl-ov-cell__value { background: var(--brand-gradient); -webkit-background-clip: text; background-clip: text; color: transparent; }
.dl-ov-cell.is-warn .dl-ov-cell__value { color: var(--status-warning); }
.dl-ov-cell__hint { font-size: 10.5px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-ov-cell.is-active .dl-ov-cell__hint { color: var(--brand-600); font-weight: 600; }
@media (max-width: 1280px) { .dl-ov-rail { grid-template-columns: repeat(5, minmax(0, 1fr)); } }
@media (max-width: 760px) { .dl-ov-rail { grid-template-columns: repeat(3, minmax(0, 1fr)); } }

/* 趋势卡 */
.dl-ov-trend__body { display: grid; grid-template-columns: minmax(0, 1fr) 178px; gap: 16px; padding: 14px 16px 14px; align-items: stretch; }
.dl-ov-trend__plot { position: relative; min-width: 0; }
.dl-ov-trend__svg { width: 100%; height: 176px; display: block; }
.dl-ov-trend__grid { stroke: var(--border-subtle); stroke-width: 1; stroke-dasharray: 3 5; }
.dl-ov-trend__grid.is-base { stroke: var(--border-default); stroke-dasharray: none; }
.dl-ov-trend__tick { fill: var(--text-tertiary); font-size: 10px; font-family: var(--font-family-mono); }
.dl-ov-stop-a { stop-color: var(--brand-500); stop-opacity: 0.28; }
.dl-ov-stop-b { stop-color: var(--brand-500); stop-opacity: 0; }
.dl-ov-trend__area { stroke: none; }
.dl-ov-trend__line { fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.dl-ov-trend__line.is-delivered { stroke: var(--brand-500); }
.dl-ov-trend__line.is-event { stroke: var(--status-success); stroke-dasharray: 5 4; opacity: 0.9; }
.dl-ov-trend__line.is-received { stroke: var(--brand-300); stroke-width: 1.5; opacity: 0.85; }
.dl-ov-trend__cursor { stroke: var(--brand-400); stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
.dl-ov-trend__dot { fill: var(--brand-500); stroke: var(--bg-container); stroke-width: 2; }
.dl-ov-trend__tip { position: absolute; top: 8px; transform: translateX(-50%); display: flex; flex-direction: column; gap: 3px; min-width: 148px; padding: 8px 10px; border-radius: var(--radius-md); border: 1px solid var(--border-default); background: var(--bg-elevated); box-shadow: var(--shadow-md); font-size: 11px; color: var(--text-secondary); pointer-events: none; z-index: 2; white-space: nowrap; }
.dl-ov-trend__tip-time { font-family: var(--font-family-mono); font-size: 10.5px; color: var(--text-tertiary); padding-bottom: 3px; margin-bottom: 1px; border-bottom: 1px solid var(--border-subtle); }
.dl-ov-trend__tip span:not(.dl-ov-trend__tip-time) { display: flex; align-items: center; gap: 6px; }
.dl-ov-trend__tip b { margin-left: auto; color: var(--text-primary); font-weight: 700; font-variant-numeric: tabular-nums; }
.dl-ov-trend__tip i { width: 8px; height: 3px; border-radius: 2px; display: inline-block; flex: 0 0 auto; }
.dl-ov-trend__tip i.is-delivered { background: var(--brand-500); }
.dl-ov-trend__tip i.is-event { background: var(--status-success); }
.dl-ov-trend__tip i.is-received { background: var(--brand-300); }
.dl-ov-trend__tip i.is-failed { background: var(--status-error); }
.dl-ov-trend__meta { font-size: 10.5px; color: var(--text-tertiary); padding-top: 8px; border-top: 1px dashed var(--border-subtle); font-variant-numeric: tabular-nums; }
.dl-ov-trend__side { display: flex; flex-direction: column; justify-content: center; gap: 10px; padding-left: 16px; border-left: 1px solid var(--border-subtle); }
.dl-ov-trend__stat { display: flex; flex-direction: column; gap: 1px; }
.dl-ov-trend__stat span { font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 600; }
.dl-ov-trend__stat b { font-size: 20px; font-weight: 750; letter-spacing: -0.01em; color: var(--text-primary); }
.dl-ov-trend__empty { display: flex; align-items: center; gap: 10px; min-height: 64px; margin: 12px 16px 14px; padding: 16px 18px; border: 1px dashed var(--border-default); border-radius: var(--radius-lg); background: var(--bg-fill); font-size: 12px; line-height: 1.6; color: var(--text-tertiary); }
.dl-ov-trend__empty code { font-family: var(--font-family-mono); color: var(--text-secondary); }
.dl-ov-trend__pulse { width: 9px; height: 9px; border-radius: 50%; background: var(--brand-500); box-shadow: 0 0 0 4px var(--brand-50); animation: dl-ov-pulse 1.4s ease-out infinite; }
.dl-ov-legend { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.dl-ov-legend i { width: 10px; height: 3px; border-radius: 2px; display: inline-block; }
.dl-ov-legend i.is-delivered { background: var(--brand-500); }
.dl-ov-legend i.is-event { background: var(--status-success); }
.dl-ov-legend i.is-received { background: var(--brand-300); }
.dl-ov-legend i.is-failed { background: var(--status-error); }
.dl-ov-filter { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; color: var(--text-secondary); font-size: 12px; }

/* 每服务一条脉搏的卡片 */
.dl-ov-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(560px, 100%), 1fr)); gap: var(--dl-space-3); }
.dl-ov-card { display: flex; flex-direction: column; overflow: hidden; }
.dl-ov-card__head { display: flex; align-items: center; gap: var(--dl-space-2); padding: var(--dl-space-3) var(--dl-space-4); border-bottom: 1px solid var(--border-subtle); }
.dl-ov-card__index { flex: 0 0 auto; width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; font-size: 12px; font-weight: 760; letter-spacing: 0.02em; color: var(--brand-600); background: var(--brand-50); border: 1px solid var(--brand-300); font-variant-numeric: tabular-nums; }
.dl-ov-card__title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dl-ov-card__title strong { font-size: 14px; font-weight: 680; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-ov-card__title span { color: var(--text-tertiary); font-size: 11px; overflow-wrap: anywhere; }
.dl-ov-card__meta { margin-left: auto; display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.dl-ov-card__health { display: flex; align-items: center; gap: 10px; padding: 9px 16px; font-size: 11px; color: var(--text-tertiary); }
.dl-ov-card__health .dl-bar { flex: 1 1 auto; max-width: 260px; }
.dl-ov-card__health > span { white-space: nowrap; }
.dl-ov-card__live { display: inline-flex; align-items: center; gap: 5px; color: var(--status-success); font-weight: 650; }
.dl-ov-card__live i { width: 7px; height: 7px; border-radius: 50%; background: var(--pulse-online); animation: dl-ov-pulse 1.4s ease-out infinite; }
.dl-ov-trace { color: var(--text-tertiary); font-size: 11px; font-family: var(--font-family-mono); margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 46%; }
.dl-ov-card__pulse { background: var(--bg-container); border-top: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle); overflow: hidden; }
.dl-ov-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)) minmax(110px, 1.3fr); gap: 0; background: var(--bg-container); }
.dl-ov-stat { display: flex; flex-direction: column; gap: 2px; padding: 9px 12px; border-right: 1px solid var(--border-subtle); min-width: 0; }
.dl-ov-stat:last-child { border-right: none; }
.dl-ov-stat span { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 600; white-space: nowrap; }
.dl-ov-stat b { font-size: 14px; font-weight: 700; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-ov-stat.is-err b { color: var(--status-error); }
.dl-ov-stat.is-warn b { color: var(--status-warning); }
.dl-ov-stat.is-time b { font-size: 12px; font-weight: 600; color: var(--text-secondary); }

/* 骨架 */
.dl-ov-skeleton { display: flex; flex-direction: column; gap: 12px; }
.dl-ov-skel { height: 280px; border-radius: var(--radius-lg); }
.dl-ov-skel--head { height: 92px; opacity: 0.8; }
.dl-ov-skel-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(560px, 100%), 1fr)); gap: 16px; }

@keyframes dl-ov-pulse { 0% { box-shadow: 0 0 0 0 var(--brand-300); } 70% { box-shadow: 0 0 0 8px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
@media (max-width: 900px) {
  .dl-ov-trend__body { grid-template-columns: 1fr; }
  .dl-ov-trend__side { flex-direction: row; flex-wrap: wrap; padding-left: 0; border-left: none; border-top: 1px solid var(--border-subtle); padding-top: 10px; }
  .dl-ov-stats { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .dl-ov-stat { border-bottom: 1px solid var(--border-subtle); }
}
@media (prefers-reduced-motion: reduce) {
  .dl-ov-trend__pulse, .dl-ov-card__live i { animation: none; }
  .dl-ov-cell.is-clickable { transition: none; }
}
</style>
