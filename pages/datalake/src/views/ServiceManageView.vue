<script setup lang="ts">
/**
 * 服务管理（`/datalake/services`）：每个服务一张脉搏卡（ReFlowGraph 实时动画）+ 启停 / 配置入口。
 *
 * 实时数据来自全局单例通道（SSE + Socket 双路，断线 5 秒轮询兜底），与驾驶舱 / 服务配置
 * 共用同一条连接；服务卡展示紧凑脉搏（采集器 → 处理段 → Sink → 订阅，每列最多 3 个节点，
 * 计数增长才点亮活动的前 3 条连线）与 6 项运行读数。
 */
import { computed, onActivated, onMounted, ref, watch } from "vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { mergeLiveRuntime, useDatalakeRealtime } from "../composables/useDatalakeRealtime";
import DlServicePulse from "../components/DlServicePulse.vue";
import type { DatalakePipeline, DatalakeSink, DlService, DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeServiceManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();
const route = useRoute();
const realtime = useDatalakeRealtime(props.apiBase);

const definitions = ref<DlService[]>([]);
const pipelines = ref<DatalakePipeline[]>([]);
const sinks = ref<DatalakeSink[]>([]);
const subscriptions = ref<DlSubscription[]>([]);
const bootstrapped = ref(false);
const loading = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const mutating = ref("");
const batchMutating = ref(false);
const keyword = ref("");
const runningFilter = ref<"" | "running" | "stopped">("");
const sortKey = ref("name");

const SORT_OPTIONS = [
  { label: "名称", value: "name" },
  { label: "运行态优先", value: "running" },
  { label: "投递量", value: "delivered" },
  { label: "失败数", value: "failed" },
];
const STATE_OPTIONS = [
  { label: "全部", value: "" },
  { label: "运行中", value: "running" },
  { label: "已停止", value: "stopped" },
] as const;

function queryText(value: unknown): string {
  return Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
}
function restoreFiltersFromUrl(): void {
  keyword.value = queryText(route.query.keyword);
  const state = queryText(route.query.state);
  if (state === "running" || state === "stopped") runningFilter.value = state;
  const sort = queryText(route.query.sort);
  if (SORT_OPTIONS.some((item) => item.value === sort)) sortKey.value = sort;
}
function syncFiltersToUrl(): void {
  const query: Record<string, string> = { ...(route.query as Record<string, string>) };
  if (keyword.value.trim()) query.keyword = keyword.value.trim(); else delete query.keyword;
  if (runningFilter.value) query.state = runningFilter.value; else delete query.state;
  if (sortKey.value && sortKey.value !== "name") query.sort = sortKey.value; else delete query.sort;
  void router.replace({ query }).catch(() => {});
}
watch([keyword, runningFilter, sortKey], () => syncFiltersToUrl());

/** 服务定义 + 全局实时 runtime */
const displayServices = computed(() => mergeLiveRuntime(definitions.value, realtime.services.value));
const dslOf = (pipelineId: string): string | undefined => pipelines.value.find((row) => row.id === pipelineId)?.dsl;

/** 计数增长检测：每服务一个脉搏开关 */
const prevTotals = new Map<string, number>();
const pulse = ref<Record<string, boolean>>({});
watch(displayServices, (next) => {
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

const filteredServices = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  const rows = displayServices.value.filter((row) => {
    if (runningFilter.value === "running" && !row.runtime?.running) return false;
    if (runningFilter.value === "stopped" && row.runtime?.running) return false;
    if (!kw) return true;
    return [row.id, row.name, row.pipelineId].some((text) => String(text ?? "").toLowerCase().includes(kw));
  });
  const byName = (a: DlService, b: DlService) => String(a.name || a.id).localeCompare(String(b.name || b.id), "zh-CN");
  if (sortKey.value === "running") return [...rows].sort((a, b) => Number(b.runtime?.running ?? false) - Number(a.runtime?.running ?? false) || byName(a, b));
  if (sortKey.value === "delivered") return [...rows].sort((a, b) => (b.runtime?.delivered ?? 0) - (a.runtime?.delivered ?? 0) || byName(a, b));
  if (sortKey.value === "failed") return [...rows].sort((a, b) => (b.runtime?.failed ?? 0) - (a.runtime?.failed ?? 0) || byName(a, b));
  return [...rows].sort(byName);
});
const searchActive = computed(() => Boolean(keyword.value.trim() || runningFilter.value));

const summary = computed(() => {
  const list = displayServices.value;
  const running = list.filter((row) => row.runtime?.running).length;
  const degraded = list.filter((row) => row.runtime?.running && row.runtime?.degraded).length;
  const failed = list.reduce((acc, row) => acc + (row.runtime?.failed ?? 0), 0);
  const eventTotal = list.reduce((acc, row) => acc + Math.max(row.runtime?.eventTotal ?? 0, (row.runtime?.received ?? 0) + (row.runtime?.delivered ?? 0)), 0);
  return { total: list.length, running, stopped: list.length - running, degraded, failed, eventTotal };
});
function stateCount(state: "" | "running" | "stopped"): string {
  if (state === "running") return `${summary.value.running}`;
  if (state === "stopped") return `${summary.value.stopped}`;
  return `${summary.value.total}`;
}
function toggleStateFilter(state: "" | "running" | "stopped"): void {
  runningFilter.value = runningFilter.value === state ? "" : state;
}

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function collectorPills(service: DlService): Array<{ label: string; kind: string; running: boolean }> {
  const runtime = service.runtime?.collectors ?? [];
  return service.collectors.map((spec, index) => {
    const live = runtime[index];
    return {
      label: String(spec.type || live?.protocol || live?.type || "collector"),
      kind: spec.kind === "active" ? "主动" : "被动",
      running: live ? live.running !== false : Boolean(service.runtime?.running),
    };
  });
}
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
function stateClass(service: DlService): string {
  if (service.runtime?.degraded) return "dl-pill--warn";
  if (service.runtime?.running) return "dl-pill--ok is-live";
  return "dl-pill--muted";
}
function stateLabel(service: DlService): string {
  if (service.runtime?.degraded) return "部分失败";
  if (service.runtime?.running) return "运行中";
  return "已停止";
}

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    const results = await Promise.allSettled([api.listServices(), api.listPipelines(), api.listSinks(), api.listSubscriptions()]);
    const [serviceResult, pipelineResult, sinkResult, subResult] = results;
    if (serviceResult.status === "rejected") {
      if (serviceResult.reason instanceof DatalakeError && serviceResult.reason.status === 404) notEnabled.value = true;
      else loadError.value = errorText(serviceResult.reason);
    } else {
      definitions.value = Array.isArray(serviceResult.value) ? serviceResult.value : [];
      notEnabled.value = false;
      loadError.value = "";
    }
    if (pipelineResult.status === "fulfilled") pipelines.value = Array.isArray(pipelineResult.value) ? pipelineResult.value : [];
    if (sinkResult.status === "fulfilled") sinks.value = Array.isArray(sinkResult.value) ? sinkResult.value : [];
    if (subResult.status === "fulfilled") subscriptions.value = Array.isArray(subResult.value) ? subResult.value : [];
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

async function toggle(service: DlService): Promise<void> {
  if (mutating.value) return;
  mutating.value = service.id;
  try {
    if (service.runtime?.running) await api.stopService(service.id);
    else await api.startService(service.id);
    msgSuccess(service.runtime?.running ? `已停止「${service.name || service.id}」` : `已启动「${service.name || service.id}」`);
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { mutating.value = ""; }
}

async function remove(service: DlService): Promise<void> {
  try { await message.confirm(`删除服务「${service.name || service.id}」？运行中的采集器会先停止。`, "删除服务", "删除"); } catch { return; }
  mutating.value = service.id;
  try {
    await api.deleteService(service.id);
    msgSuccess("服务已删除");
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { mutating.value = ""; }
}

async function batchToggle(run: boolean): Promise<void> {
  if (batchMutating.value || mutating.value) return;
  const rows = filteredServices.value.filter((row) => Boolean(row.runtime?.running) !== run);
  if (!rows.length) { msgError(run ? "当前筛选下没有已停止的服务" : "当前筛选下没有运行中的服务"); return; }
  try { await message.confirm(`将${run ? "启动" : "停止"}当前筛选下 ${rows.length} 个服务？`, run ? "批量启动" : "批量停止", run ? "启动" : "停止"); } catch { return; }
  batchMutating.value = true;
  let ok = 0;
  const failures: string[] = [];
  for (const row of rows) {
    try {
      if (run) await api.startService(row.id);
      else await api.stopService(row.id);
      ok += 1;
    } catch (error) { failures.push(`${row.name || row.id}：${errorText(error)}`); }
  }
  batchMutating.value = false;
  await load();
  if (failures.length) msgError(`成功 ${ok} 个，失败 ${failures.length} 个：${failures.slice(0, 2).join("；")}`);
  else msgSuccess(`${run ? "启动" : "停止"}完成，共 ${ok} 个服务`);
}

function openConfig(id: string): void { void router.push(`/datalake/services/${id}`); }
function openHistory(id: string): void { void router.push({ path: "/datalake/history", query: { serviceId: id } }); }
function create(): void { void router.push("/datalake/services/new"); }
function clearSearch(): void { keyword.value = ""; runningFilter.value = ""; }

onMounted(() => { restoreFiltersFromUrl(); void load(); });
onActivated(() => { void load(); });
</script>

<template>
  <div class="dl-sm data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="realtime.connected.value ? 'is-live' : (bootstrapped ? 'is-warn' : 'is-idle')" />
          Service Fleet · 每个服务一条实时脉搏
        </span>
        <h2 class="dl-hero__title">服务 <em>管理</em></h2>
        <p class="dl-hero__sub">一个服务 = 采集器 + 一条编排 + 订阅客户端。卡片内置 ReFlowGraph 实时脉搏（采集器 → 处理段逐处理器 → Sink → 订阅），点击节点直达配置；实时数据与驾驶舱共用全局 SSE + Socket 通道。</p>
        <div class="dl-hero__meta">
          <span class="dl-pill" :class="realtime.connected.value ? 'dl-pill--ok is-live' : 'dl-pill--muted'">
            <i />{{ realtime.connected.value ? `实时 · ${realtime.updatedAt.value}` : "等待实时帧" }}
          </span>
          <span class="dl-pill dl-pill--muted">命中 {{ filteredServices.length }} / {{ definitions.length }}</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" icon="Refresh" tip="刷新服务" show-text :loading="loading" @click="load">刷新</ReButton>
          <ReButton size="small" icon="VideoPlay" tip="批量启动当前筛选" show-text :loading="batchMutating" @click="batchToggle(true)">批量启动</ReButton>
          <ReButton size="small" icon="VideoPause" tip="批量停止当前筛选" show-text :loading="batchMutating" @click="batchToggle(false)">批量停止</ReButton>
          <ReButton size="small" type="primary" icon="Plus" tip="新建服务" show-text @click="create">新建服务</ReButton>
        </div>
        <div class="dl-hero__metrics">
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">运行中</span>
            <span class="dl-hero-stat__value">{{ summary.running }}<small>/ {{ summary.total }}</small></span>
            <span class="dl-hero-stat__hint" :class="{ 'dl-sm-warn': summary.degraded > 0 }">{{ summary.degraded > 0 ? `${summary.degraded} 个部分失败` : "全部健康" }}</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">事件总数</span>
            <span class="dl-hero-stat__value is-brand">{{ summary.eventTotal }}</span>
            <span class="dl-hero-stat__hint">失败 {{ summary.failed }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 摘要块：点击按运行态下钻 -->
    <section v-if="bootstrapped && definitions.length" class="dl-tile-grid dl-enter" aria-label="服务摘要">
      <button type="button" class="dl-tile is-clickable" :class="{ 'is-active': runningFilter === '' }" :aria-pressed="runningFilter === ''" @click="toggleStateFilter('')">
        <div class="dl-tile__top">
          <span class="dl-tile__label">服务总数</span>
          <span class="dl-tile__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="14" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 17.5h.01" /></svg>
          </span>
        </div>
        <div class="dl-tile__value">{{ summary.total }}</div>
        <div class="dl-tile__sub"><span>采集器实例 <b>{{ summary.total }}</b> 组</span></div>
      </button>
      <button type="button" class="dl-tile dl-tile--ok is-clickable" :class="{ 'is-active': runningFilter === 'running' }" :aria-pressed="runningFilter === 'running'" @click="toggleStateFilter('running')">
        <div class="dl-tile__top">
          <span class="dl-tile__label">运行中</span>
          <span class="dl-tile__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M10 8.5l6 3.5-6 3.5z" /></svg>
          </span>
        </div>
        <div class="dl-tile__value">{{ summary.running }}<small>个</small></div>
        <div class="dl-bar is-ok dl-sm-tilemeter"><i :style="{ width: `${summary.total ? (summary.running / summary.total) * 100 : 0}%` }" /></div>
        <div class="dl-tile__sub"><span>占比 <b class="is-ok">{{ summary.total ? Math.round((summary.running / summary.total) * 100) : 0 }}%</b> · 采集器运行中</span></div>
      </button>
      <button type="button" class="dl-tile is-clickable" :class="{ 'is-active': runningFilter === 'stopped' }" :aria-pressed="runningFilter === 'stopped'" @click="toggleStateFilter('stopped')">
        <div class="dl-tile__top">
          <span class="dl-tile__label">已停止</span>
          <span class="dl-tile__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M9 9v6M15 9v6" /></svg>
          </span>
        </div>
        <div class="dl-tile__value">{{ summary.stopped }}<small>个</small></div>
        <div class="dl-bar dl-sm-tilemeter"><i :style="{ width: `${summary.total ? (summary.stopped / summary.total) * 100 : 0}%` }" /></div>
        <div class="dl-tile__sub"><span>可批量启动 · 占比 {{ summary.total ? Math.round((summary.stopped / summary.total) * 100) : 0 }}%</span></div>
      </button>
      <div class="dl-tile" :class="summary.failed > 0 || summary.degraded > 0 ? 'dl-tile--warn' : 'dl-tile--info'">
        <div class="dl-tile__top">
          <span class="dl-tile__label">失败 / 部分失败</span>
          <span class="dl-tile__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17h.01" /></svg>
          </span>
        </div>
        <div class="dl-tile__value">{{ summary.failed }}<small>次失败 · {{ summary.degraded }} 个降级</small></div>
        <div class="dl-tile__sub"><span>事件总数 <b>{{ summary.eventTotal }}</b></span></div>
      </div>
    </section>

    <!-- 工具条：分段状态 + 搜索 + 排序 -->
    <section class="dl-sm-bar dl-enter" aria-label="服务筛选">
      <div class="dl-seg" role="group" aria-label="运行态筛选">
        <button v-for="option in STATE_OPTIONS" :key="`state-${option.value}`" type="button" class="dl-seg__item" :class="{ on: runningFilter === option.value }" :aria-pressed="runningFilter === option.value" @click="toggleStateFilter(option.value)">
          {{ option.label }} <i>{{ stateCount(option.value) }}</i>
        </button>
      </div>
      <label class="dl-input dl-sm-search2">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg>
        <input v-model="keyword" placeholder="搜服务名 / ID / 管线" aria-label="搜索服务" />
      </label>
      <label class="dl-sm-sort">排序
        <span class="dl-select-wrap">
          <select v-model="sortKey" aria-label="服务排序">
            <option v-for="option in SORT_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </span>
      </label>
      <span class="dl-card__spacer" />
      <span class="dl-sm-hint" role="status">命中 {{ filteredServices.length }} / {{ definitions.length }} 个服务</span>
    </section>

    <!-- 内容 -->
    <section v-if="notEnabled" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">!</span>
      <h3 class="dl-empty__title">数据湖服务未启用</h3>
      <p class="dl-empty__desc">当前宿主没有装配数据湖端口层（<code>/v2/datalake</code> 返回 404）。</p>
    </section>
    <section v-else-if="bootstrapped && loadError" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">!</span>
      <h3 class="dl-empty__title">服务列表暂时不可用</h3>
      <p class="dl-empty__desc">{{ loadError }}</p>
      <div class="dl-empty__actions"><ReButton size="small" type="primary" icon="Refresh" show-text @click="load">重试</ReButton></div>
    </section>
    <div v-else-if="!bootstrapped" class="dl-sm-skeleton" role="status" aria-busy="true" aria-label="服务加载中">
      <div class="dl-skel dl-sm-skel dl-sm-skel--head"></div>
      <div class="dl-sm-skel-grid"><div class="dl-skel dl-sm-skel"></div><div class="dl-skel dl-sm-skel"></div></div>
    </div>
    <section v-else-if="!filteredServices.length && !loading" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">∅</span>
      <h3 class="dl-empty__title">{{ searchActive ? "没有匹配的服务" : "还没有服务，先创建一个" }}</h3>
      <p class="dl-empty__desc">{{ searchActive ? "当前关键字或运行态筛选下没有匹配项。" : "创建「采集器 + 管线 + Sink」的服务后即可在此启停、查看每个服务的实时脉搏。" }}</p>
      <div class="dl-empty__actions">
        <ReButton v-if="!searchActive" size="small" type="primary" icon="Plus" show-text @click="create">新建服务</ReButton>
        <ReButton v-else size="small" icon="RefreshLeft" show-text @click="clearSearch">清空筛选条件</ReButton>
      </div>
    </section>

    <div v-else class="dl-sm-grid">
      <article v-for="service in filteredServices" :key="service.id" class="dl-card dl-sm-card dl-enter" :class="{ 'is-running': service.runtime?.running && !service.runtime?.degraded, 'is-warn': service.runtime?.degraded }">
        <header class="dl-sm-card__head">
          <span class="dl-sm-card__badge" aria-hidden="true">{{ (service.name || service.id).slice(0, 1).toUpperCase() }}</span>
          <div class="dl-sm-card__name">
            <button type="button" class="dl-sm-card__title" :title="`打开 ${service.name || service.id} 的配置`" @click="openConfig(service.id)">{{ service.name || service.id }}</button>
            <span class="dl-mono">{{ service.id }} · 管线 {{ service.pipelineId }}</span>
          </div>
          <span class="dl-pill" :class="stateClass(service)"><i />{{ stateLabel(service) }}</span>
        </header>

        <div class="dl-sm-card__pulse">
          <div class="dl-sm-card__pulse-bar">
            <span class="dl-sm-card__pulse-label"><i :class="{ live: pulse[service.id] }" />实时脉搏</span>
            <div class="dl-bar" :class="healthClass(service)"><i :style="{ width: `${healthOf(service)}%` }" /></div>
            <span class="dl-num">健康度 {{ healthOf(service) }}%</span>
            <span v-if="service.runtime?.lastTraceId" class="dl-sm-trace dl-mono" :title="`最近 trace：${service.runtime.lastTraceId}`">trace {{ service.runtime.lastTraceId }}</span>
          </div>
          <DlServicePulse
            :service="service"
            :dsl="dslOf(service.pipelineId)"
            :subscribers="subscriptions"
            :sinks="sinks"
            :active="Boolean(pulse[service.id])"
            height="172px"
            compact
            fit
            @node-click="openConfig(service.id)"
          />
        </div>

        <div class="dl-sm-metrics">
          <div class="dl-sm-metric"><span>收</span><b class="dl-num">{{ service.runtime?.received ?? 0 }}</b></div>
          <div class="dl-sm-metric"><span>投递</span><b class="dl-num">{{ service.runtime?.delivered ?? 0 }}</b></div>
          <div class="dl-sm-metric"><span>事件总数</span><b class="dl-num">{{ service.runtime?.eventTotal ?? 0 }}</b></div>
          <div class="dl-sm-metric" :class="{ 'is-err': (service.runtime?.failed ?? 0) > 0 }"><span>失败</span><b class="dl-num">{{ service.runtime?.failed ?? 0 }}</b></div>
          <div class="dl-sm-metric"><span>丢弃</span><b class="dl-num">{{ service.runtime?.dropped ?? 0 }}</b></div>
          <div class="dl-sm-metric" :class="{ 'is-warn': (service.runtime?.queueDepth ?? 0) > 0 }"><span>队列深度</span><b class="dl-num">{{ service.runtime?.queueDepth ?? 0 }}</b></div>
        </div>

        <div class="dl-sm-card__section">
          <div class="dl-sm-card__section-head">
            <span>采集器</span>
            <small>{{ collectorPills(service).length }} 个</small>
          </div>
          <div class="dl-sm-cols">
            <span v-for="(pill, index) in collectorPills(service)" :key="`${service.id}-col-${index}`" class="dl-sm-col">
              <i :class="{ off: !pill.running }" />{{ pill.kind }} · {{ pill.label }}
            </span>
            <span v-if="!collectorPills(service).length" class="dl-dim">未配置采集器</span>
          </div>
        </div>

        <footer class="dl-sm-card__foot">
          <span v-if="service.runtime?.lastEventAt" class="dl-sm-trace">最近事件 {{ new Date(service.runtime.lastEventAt).toLocaleTimeString("zh-CN", { hour12: false }) }}</span>
          <span v-else class="dl-sm-trace">{{ service.gmtModified ? `更新于 ${new Date(service.gmtModified).toLocaleString("zh-CN", { hour12: false })}` : "尚无运行记录" }}</span>
          <span class="dl-card__spacer" />
          <div class="dl-sm-card__actions">
            <ReButton layout="square" icon="Clock" tip="查看该服务的历史数据" aria-label="查看该服务的历史数据" @click="openHistory(service.id)" />
            <ReButton layout="square" icon="Setting" tip="打开服务配置" aria-label="打开服务配置" @click="openConfig(service.id)" />
            <ReButton
              layout="square"
              :type="service.runtime?.running ? 'default' : 'primary'"
              :icon="service.runtime?.running ? 'VideoPause' : 'VideoPlay'"
              :tip="service.runtime?.running ? '停止服务' : '启动服务'"
              :aria-label="service.runtime?.running ? '停止服务' : '启动服务'"
              :loading="mutating === service.id"
              @click="toggle(service)"
            />
            <ReButton layout="square" type="danger" icon="Delete" tip="删除服务" aria-label="删除服务" :loading="mutating === service.id" @click="remove(service)" />
          </div>
        </footer>
      </article>
    </div>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-sm { height: 100%; min-height: 0; overflow: auto; }
.dl-sm-warn { color: var(--status-warning) !important; font-weight: 650; }
.dl-sm-tilemeter { height: 5px; margin: 1px 0 2px; }

/* 工具条 */
.dl-sm-bar { display: flex; align-items: center; gap: var(--dl-space-2) var(--dl-space-3); flex-wrap: wrap; }
.dl-sm-search2 { flex: 1 1 210px; max-width: 320px; height: 34px; }
.dl-sm-sort { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-tertiary); white-space: nowrap; }
.dl-sm-sort select { height: 34px; }
.dl-sm-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }

/* 服务卡片 */
.dl-sm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(440px, 1fr)); gap: var(--dl-space-3); }
.dl-sm-card { display: flex; flex-direction: column; overflow: hidden; transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out); }
.dl-sm-card:hover { border-color: var(--brand-300); box-shadow: var(--shadow-md); }
.dl-sm-card::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--border-default); z-index: 1; }
.dl-sm-card.is-running::before { background: var(--status-success); }
.dl-sm-card.is-warn::before { background: var(--status-warning); }
.dl-sm-card__head { display: flex; align-items: center; gap: var(--dl-space-2); padding: var(--dl-space-3) var(--dl-space-4); }
.dl-sm-card__badge {
  width: 40px; height: 40px; flex: 0 0 auto; border-radius: 12px; display: grid; place-items: center;
  font-size: 16px; font-weight: 760; color: var(--brand-600); background: var(--brand-50); border: 1px solid var(--brand-300);
}
.dl-sm-card__name { display: flex; flex-direction: column; gap: var(--dl-space-xxs); min-width: 0; flex: 1 1 auto; }
.dl-sm-card__title { border: none; background: none; padding: 0; font: inherit; font-size: 14.5px; font-weight: 700; letter-spacing: -0.01em; color: var(--text-primary); text-align: left; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sm-card__title:hover { color: var(--brand-600); text-decoration: underline dotted; text-underline-offset: 3px; }
.dl-sm-card__name span { color: var(--text-tertiary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 脉搏区 */
.dl-sm-card__pulse { border-top: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle); background: var(--bg-container); }
.dl-sm-card__pulse-bar { display: flex; align-items: center; gap: var(--dl-space-2); padding: var(--dl-space-2) var(--dl-space-4) var(--dl-space-1); font-size: 11px; color: var(--text-tertiary); }
.dl-sm-card__pulse-label { display: inline-flex; align-items: center; gap: var(--dl-space-sm); font-weight: 650; color: var(--text-secondary); white-space: nowrap; }
.dl-sm-card__pulse-label i { width: 7px; height: 7px; border-radius: 50%; background: var(--pulse-offline); }
.dl-sm-card__pulse-label i.live { background: var(--pulse-online); animation: dl-sm-pulse 1.4s ease-out infinite; }
.dl-sm-card__pulse-bar .dl-bar { flex: 1 1 auto; max-width: 180px; }
.dl-sm-card__pulse-bar > span { white-space: nowrap; }
.dl-sm-trace { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sm-card__pulse-bar .dl-sm-trace { margin-left: auto; max-width: 44%; }

/* 读数 */
.dl-sm-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-bottom: 1px solid var(--border-subtle); }
.dl-sm-metric { display: flex; flex-direction: column; gap: var(--dl-space-xxs); padding: var(--dl-space-2) var(--dl-space-3); border-right: 1px solid var(--border-subtle); min-width: 0; }
.dl-sm-metric:nth-child(3n) { border-right: none; }
.dl-sm-metric:nth-child(-n + 3) { border-bottom: 1px solid var(--border-subtle); }
.dl-sm-metric span { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 600; white-space: nowrap; }
.dl-sm-metric b { font-size: 18px; font-weight: 750; letter-spacing: -0.01em; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dl-sm-metric.is-err b { color: var(--status-error); }
.dl-sm-metric.is-warn b { color: var(--status-warning); }

.dl-sm-card__section { padding: var(--dl-space-2) var(--dl-space-4) var(--dl-space-1); }
.dl-sm-card__section-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--dl-space-2); margin-bottom: var(--dl-space-2); }
.dl-sm-card__section-head span { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 650; }
.dl-sm-card__section-head small { font-size: 11px; color: var(--text-tertiary); }
.dl-sm-cols { display: flex; flex-wrap: wrap; gap: var(--dl-space-sm); }
.dl-sm-col { display: inline-flex; align-items: center; gap: var(--dl-space-sm); height: 24px; padding: 0 var(--dl-space-2); border-radius: 999px; border: 1px solid var(--border-default); background: var(--bg-container); font-size: 11px; color: var(--text-secondary); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.dl-sm-col i { width: 6px; height: 6px; border-radius: 50%; background: var(--pulse-online); flex: 0 0 auto; }
.dl-sm-col i.off { background: var(--pulse-offline); }

.dl-sm-card__foot { display: flex; align-items: center; gap: var(--dl-space-2); padding: var(--dl-space-3) var(--dl-space-4); margin-top: auto; border-top: 1px dashed var(--border-subtle); }
.dl-sm-card__foot > .dl-sm-trace { max-width: 46%; }
.dl-sm-card__actions { display: flex; align-items: center; gap: var(--dl-space-sm); flex: 0 0 auto; }

/* 骨架 */
.dl-sm-skeleton { display: flex; flex-direction: column; gap: var(--dl-space-3); }
.dl-sm-skel { height: 320px; border-radius: var(--radius-xl); }
.dl-sm-skel--head { height: 84px; opacity: 0.8; }
.dl-sm-skel-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(440px, 1fr)); gap: var(--dl-space-4); }

@keyframes dl-sm-pulse { 0% { box-shadow: 0 0 0 0 var(--brand-300); } 70% { box-shadow: 0 0 0 7px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
@media (max-width: 720px) {
  .dl-sm-grid, .dl-sm-skel-grid { grid-template-columns: 1fr; }
  .dl-sm-search2 { max-width: none; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-sm-card, .dl-sm-card__pulse-label i.live { transition: none; animation: none; }
}
</style>
