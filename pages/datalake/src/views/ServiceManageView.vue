<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from "vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { createSseService } from "@repo/core";
import type { DlService } from "../types/datalake";

defineOptions({ name: "DatalakeServiceManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();
const route = useRoute();

const services = ref<DlService[]>([]);
const bootstrapped = ref(false);
const liveRuntime = ref<Map<string, DlService["runtime"]>>(new Map());
const liveAt = ref("");
const streamFailed = ref(false);
let stream: EventSource | undefined;
/** socket SSE 通道（datalake/services 命名帧，与上方 /stream 同快照双投） */
let socketStream: ReturnType<typeof createSseService> | undefined;
let socketUnsubscribe: (() => void) | undefined;
let streamActive = true;
let streamReconnectTimer: ReturnType<typeof setTimeout> | undefined;
let streamReconnectAttempts = 0;
const loading = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const mutating = ref("");
const keyword = ref("");
const runningFilter = ref<"" | "running" | "stopped">("");
const sortKey = ref("name");
const batchMutating = ref(false);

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

/** 筛选入 URL（仅挂载恢复一次 + 应用时回写）：刷新/深链可恢复，与订阅页同口径；
 *  查询本身不改写路由，避免宿主按 fullPath 重挂载洗状态。 */
function restoreFiltersFromUrl(): void {
  keyword.value = queryText(route.query.keyword);
  const state = queryText(route.query.state);
  if (state === "running" || state === "stopped") runningFilter.value = state;
  const sort = queryText(route.query.sort);
  if (SORT_OPTIONS.some((item) => item.value === sort)) sortKey.value = sort;
}
function syncFiltersToUrl(): void {
  const query: Record<string, string> = { ...(route.query as Record<string, string>) };
  if (keyword.value.trim()) query.keyword = keyword.value.trim();
  else delete query.keyword;
  if (runningFilter.value) query.state = runningFilter.value;
  else delete query.state;
  if (sortKey.value && sortKey.value !== "name") query.sort = sortKey.value;
  else delete query.sort;
  void router.replace({ query }).catch(() => {});
}
watch([keyword, runningFilter, sortKey], () => syncFiltersToUrl());

/** 展示用服务列表：SSE 帧的 runtime 覆盖加载快照（计数/运行态），结构仍取服务定义 */
const displayServices = computed(() =>
  services.value.map((row) => {
    const live = liveRuntime.value.get(row.id);
    return live ? { ...row, runtime: live } : row;
  }),
);
const filteredServices = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  const rows = displayServices.value.filter((row) => {
    if (runningFilter.value === "running" && !row.runtime?.running) return false;
    if (runningFilter.value === "stopped" && row.runtime?.running) return false;
    if (!kw) return true;
    return [row.id, row.name, row.pipelineId].some((text) => String(text ?? "").toLowerCase().includes(kw));
  });
  const byName = (a: DlService, b: DlService) => String(a.name || a.id).localeCompare(String(b.name || b.id), "zh-CN");
  if (sortKey.value === "running") {
    return [...rows].sort((a, b) => Number(b.runtime?.running ?? false) - Number(a.runtime?.running ?? false) || byName(a, b));
  }
  if (sortKey.value === "delivered") {
    return [...rows].sort((a, b) => (b.runtime?.delivered ?? 0) - (a.runtime?.delivered ?? 0) || byName(a, b));
  }
  if (sortKey.value === "failed") {
    return [...rows].sort((a, b) => (b.runtime?.failed ?? 0) - (a.runtime?.failed ?? 0) || byName(a, b));
  }
  return [...rows].sort(byName);
});
const searchActive = computed(() => Boolean(keyword.value.trim() || runningFilter.value));

/** 顶部摘要：总数 / 运行中 / 已停止 / 降级 / 失败 / 事件 */
const summary = computed(() => {
  const list = displayServices.value;
  const running = list.filter((row) => row.runtime?.running).length;
  const degraded = list.filter((row) => row.runtime?.running && row.runtime?.degraded).length;
  const failed = list.reduce((acc, row) => acc + (row.runtime?.failed ?? 0), 0);
  const eventTotal = list.reduce(
    (acc, row) => acc + Math.max(row.runtime?.eventTotal ?? 0, (row.runtime?.received ?? 0) + (row.runtime?.delivered ?? 0)),
    0,
  );
  return { total: list.length, running, stopped: list.length - running, degraded, failed, eventTotal };
});

function stateCount(state: "" | "running" | "stopped"): string {
  if (state === "running") return `${summary.value.running}`;
  if (state === "stopped") return `${summary.value.stopped}`;
  return `${summary.value.total}`;
}

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

/** 采集器数量摘要（模板里不做推断性过滤，避免 DefaultRow 退化为 any） */
function collectorSummary(service: DlService): string {
  const activeCount = service.collectors.filter((item) => item.kind === "active").length;
  return `${service.collectors.length} 个（${activeCount} 主动 / ${service.collectors.length - activeCount} 被动）`;
}

/** 采集器胶囊：协议 / 类型 + 运行态（按顺序对齐 runtime.collectors）。 */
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

/** 单服务健康度（0~100）：投递 / (投递 + 失败)，无流量时按 100 处理。 */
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

/** 点击摘要块切换运行态筛选（再次点击取消）。 */
function toggleStateFilter(state: "" | "running" | "stopped"): void {
  runningFilter.value = runningFilter.value === state ? "" : state;
}

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    services.value = await api.listServices();
    notEnabled.value = false;
    loadError.value = "";
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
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
  } catch (error) {
    msgError(errorText(error));
  } finally {
    mutating.value = "";
  }
}

async function remove(service: DlService): Promise<void> {
  try {
    await message.confirm(`删除服务「${service.name || service.id}」？运行中的采集器会先停止。`, "删除服务", "删除");
  } catch {
    return;
  }
  mutating.value = service.id;
  try {
    await api.deleteService(service.id);
    msgSuccess("服务已删除");
    await load();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    mutating.value = "";
  }
}

async function batchToggle(run: boolean): Promise<void> {
  if (batchMutating.value || mutating.value) return;
  const rows = filteredServices.value.filter((row) => Boolean(row.runtime?.running) !== run);
  if (!rows.length) {
    msgError(run ? "当前筛选下没有已停止的服务" : "当前筛选下没有运行中的服务");
    return;
  }
  try {
    await message.confirm(`将${run ? "启动" : "停止"}当前筛选下 ${rows.length} 个服务？`, run ? "批量启动" : "批量停止", run ? "启动" : "停止");
  } catch {
    return;
  }
  batchMutating.value = true;
  let ok = 0;
  const failures: string[] = [];
  for (const row of rows) {
    try {
      if (run) await api.startService(row.id);
      else await api.stopService(row.id);
      ok += 1;
    } catch (error) {
      failures.push(`${row.name || row.id}：${errorText(error)}`);
    }
  }
  batchMutating.value = false;
  await load();
  if (failures.length) msgError(`成功 ${ok} 个，失败 ${failures.length} 个：${failures.slice(0, 2).join("；")}`);
  else msgSuccess(`${run ? "启动" : "停止"}完成，共 ${ok} 个服务`);
}

function openConfig(id: string): void { void router.push(`/datalake/services/${id}`); }
function create(): void { void router.push("/datalake/services/new"); }
function clearSearch(): void { keyword.value = ""; runningFilter.value = ""; }

/** SSE：与总览同源，2 秒一帧 services 快照；断开后指数退避重连（2s→32s 封顶），成功帧重置退避 */
function scheduleStreamReconnect(): void {
  if (!streamActive || streamReconnectTimer) return;
  streamReconnectAttempts += 1;
  const delay = Math.min(2000 * 2 ** (streamReconnectAttempts - 1), 32000);
  streamReconnectTimer = setTimeout(() => {
    streamReconnectTimer = undefined;
    openStream();
  }, delay);
}

function stopStreamReconnect(): void {
  if (streamReconnectTimer) { clearTimeout(streamReconnectTimer); streamReconnectTimer = undefined; }
  streamReconnectAttempts = 0;
}

function openStream(): void {
  closeStream();
  if (!streamActive || typeof EventSource === "undefined") return;
  const base = (props.apiBase ?? getConfig().http?.baseUrl ?? "").replace(/\/+$/, "");
  stream = new EventSource(`${base}/v2/datalake/stream`);
  stream.addEventListener("services", (event) => {
    streamReconnectAttempts = 0;
    applyServicesFrame((event as MessageEvent).data);
  });
  stream.onerror = () => {
    streamFailed.value = true;
    liveAt.value = "";
    closeStream();
    scheduleStreamReconnect();
  };
}

function closeStream(): void {
  if (stream) {
    stream.close();
    stream = undefined;
  }
}

/** 两路共用：解析快照帧（SSE 原样 JSON / socket 信封 data）后刷新实时 runtime */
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
    const next = new Map<string, DlService["runtime"]>();
    for (const item of list) {
      if (item?.id) next.set(item.id, item.runtime);
    }
    liveRuntime.value = next;
    streamFailed.value = false;
    liveAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  } catch {
    // 单帧解析失败不影响后续帧
  }
}

/**
 * socket SSE 通道：与总览同源，订阅 ("datalake","services") 命名帧。
 * 连接失败不打断页面——/stream 仍在，失败态只在该通道断开时提示。
 */
function openSocket(): void {
  closeSocket();
  if (!streamActive) return;
  const base = (props.apiBase ?? getConfig().http?.baseUrl ?? "").replace(/\/+$/, "");
  try {
    socketStream = createSseService({ urls: [base || location.origin], path: "/sse/connect", reconnectionAttempts: 5 });
    socketUnsubscribe = socketStream.subscribe("datalake", "services", (msg) => {
      streamReconnectAttempts = 0;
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

/** 断开时手动重连：清退避并立刻重建 SSE/socket 两路，先刷新一帧列表（与总览同口径） */
function reconnectStream(): void {
  stopStreamReconnect();
  streamFailed.value = false;
  openStream();
  openSocket();
  void load();
}

onMounted(() => { streamActive = true; restoreFiltersFromUrl(); void load(); openStream(); openSocket(); });
onActivated(() => { streamActive = true; void load(); openStream(); openSocket(); });
onDeactivated(() => { streamActive = false; closeStream(); closeSocket(); stopStreamReconnect(); });
onUnmounted(() => { streamActive = false; closeStream(); closeSocket(); stopStreamReconnect(); });
</script>

<template>
  <div class="dl-sm data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="streamFailed ? 'is-warn' : (liveAt ? 'is-live' : 'is-idle')" />
          Service Fleet · 启停即采集器实例生命周期
        </span>
        <h2 class="dl-hero__title">服务 <em>管理</em></h2>
        <p class="dl-hero__sub">一个服务 = 采集器 + 一条管线 + 订阅。实时运行态、吞吐与失败计数每 2 秒随快照刷新，支持批量启停与按运行态下钻。</p>
        <div class="dl-hero__meta">
          <span class="dl-pill" :class="streamFailed ? 'dl-pill--warn' : (liveAt ? 'dl-pill--ok is-live' : 'dl-pill--muted')">
            <i />{{ streamFailed ? "实时推送已断开" : liveAt ? `实时 · ${liveAt}` : "正在连接实时推送…" }}
          </span>
          <span class="dl-pill dl-pill--muted">命中 {{ filteredServices.length }} / {{ services.length }}</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton v-if="streamFailed" size="small" icon="Refresh" tip="重新连接实时推送" show-text @click="reconnectStream">重连</ReButton>
          <ReButton v-else size="small" icon="Refresh" tip="刷新服务" show-text :loading="loading" @click="load">刷新</ReButton>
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
    <section v-if="bootstrapped && services.length" class="dl-tile-grid dl-enter" aria-label="服务摘要">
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
        <div class="dl-tile__value">{{ summary.running }}</div>
        <div class="dl-tile__sub"><span>占比 <b class="is-ok">{{ summary.total ? Math.round((summary.running / summary.total) * 100) : 0 }}%</b></span></div>
      </button>
      <button type="button" class="dl-tile is-clickable" :class="{ 'is-active': runningFilter === 'stopped' }" :aria-pressed="runningFilter === 'stopped'" @click="toggleStateFilter('stopped')">
        <div class="dl-tile__top">
          <span class="dl-tile__label">已停止</span>
          <span class="dl-tile__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M9 9v6M15 9v6" /></svg>
          </span>
        </div>
        <div class="dl-tile__value">{{ summary.stopped }}</div>
        <div class="dl-tile__sub"><span>可批量启动</span></div>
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

    <!-- 工具条 -->
    <section class="dl-card dl-sm-bar dl-enter">
      <div class="dl-sm-bar__row">
        <div class="dl-sm-states" role="group" aria-label="运行态筛选">
          <button
            v-for="option in STATE_OPTIONS"
            :key="`state-${option.value}`"
            type="button"
            class="dl-chip"
            :class="{ on: runningFilter === option.value }"
            :aria-pressed="runningFilter === option.value"
            @click="toggleStateFilter(option.value)"
          >
            {{ option.label }} <i>{{ stateCount(option.value) }}</i>
          </button>
        </div>
        <label class="dl-sm-search">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg>
          <input v-model="keyword" placeholder="搜服务名 / ID / 管线" aria-label="搜索服务" />
        </label>
        <label class="dl-sm-sort">排序
          <select v-model="sortKey" aria-label="服务排序">
            <option v-for="option in SORT_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>
        <span class="dl-card__spacer" />
        <span class="dl-sm-hint" role="status">命中 {{ filteredServices.length }} / {{ services.length }}</span>
      </div>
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
      <div class="dl-empty__actions">
        <ReButton size="small" type="primary" icon="Refresh" show-text @click="load">重试</ReButton>
      </div>
    </section>
    <div v-else-if="!bootstrapped" class="dl-sm-skeleton" role="status" aria-busy="true" aria-label="服务加载中">
      <div class="dl-skel dl-sm-skel dl-sm-skel--head"></div>
      <div class="dl-sm-skel-grid">
        <div class="dl-skel dl-sm-skel"></div>
        <div class="dl-skel dl-sm-skel"></div>
        <div class="dl-skel dl-sm-skel"></div>
      </div>
    </div>
    <section v-else-if="!filteredServices.length && !loading" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">∅</span>
      <h3 class="dl-empty__title">{{ searchActive ? "没有匹配的服务" : "还没有服务，先创建一个" }}</h3>
      <p class="dl-empty__desc">{{ searchActive ? "当前关键字或运行态筛选下没有匹配项。" : "创建「采集器 + 管线」的服务后即可在此启停与查看实时吞吐。" }}</p>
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

        <div class="dl-sm-card__health">
          <div class="dl-bar" :class="healthClass(service)"><i :style="{ width: `${healthOf(service)}%` }" /></div>
          <span class="dl-num">健康度 {{ healthOf(service) }}%</span>
        </div>

        <div class="dl-sm-metrics">
          <div class="dl-sm-metric">
            <span>收</span>
            <b class="dl-num">{{ service.runtime?.received ?? 0 }}</b>
          </div>
          <div class="dl-sm-metric">
            <span>投递</span>
            <b class="dl-num">{{ service.runtime?.delivered ?? 0 }}</b>
          </div>
          <div class="dl-sm-metric">
            <span>事件总数</span>
            <b class="dl-num">{{ service.runtime?.eventTotal ?? 0 }}</b>
          </div>
          <div class="dl-sm-metric" :class="{ 'is-err': (service.runtime?.failed ?? 0) > 0 }">
            <span>失败</span>
            <b class="dl-num">{{ service.runtime?.failed ?? 0 }}</b>
          </div>
          <div class="dl-sm-metric">
            <span>丢弃</span>
            <b class="dl-num">{{ service.runtime?.dropped ?? 0 }}</b>
          </div>
          <div class="dl-sm-metric" :class="{ 'is-warn': (service.runtime?.queueDepth ?? 0) > 0 }">
            <span>队列深度</span>
            <b class="dl-num">{{ service.runtime?.queueDepth ?? 0 }}</b>
          </div>
        </div>

        <div class="dl-sm-card__section">
          <div class="dl-sm-card__section-head">
            <span>采集器</span>
            <small>{{ collectorSummary(service) }}</small>
          </div>
          <div class="dl-sm-cols">
            <span v-for="(pill, index) in collectorPills(service)" :key="`${service.id}-col-${index}`" class="dl-sm-col">
              <i :class="{ off: !pill.running }" />{{ pill.kind }} · {{ pill.label }}
            </span>
            <span v-if="!collectorPills(service).length" class="dl-dim">未配置采集器</span>
          </div>
        </div>

        <footer class="dl-sm-card__foot">
          <span v-if="service.runtime?.lastTraceId" class="dl-sm-trace dl-mono" :title="`最近 trace：${service.runtime.lastTraceId}`">trace {{ service.runtime.lastTraceId }}</span>
          <span v-else-if="service.runtime?.lastEventAt" class="dl-sm-trace">最近事件 {{ new Date(service.runtime.lastEventAt).toLocaleTimeString("zh-CN", { hour12: false }) }}</span>
          <span v-else class="dl-sm-trace">{{ service.gmtModified ? `更新于 ${new Date(service.gmtModified).toLocaleString("zh-CN", { hour12: false })}` : "尚无运行记录" }}</span>
          <span class="dl-card__spacer" />
          <div class="dl-sm-card__actions">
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

/* 工具条 */
.dl-sm-bar { padding: 10px 16px; }
.dl-sm-bar__row { display: flex; align-items: center; gap: 10px 12px; flex-wrap: wrap; }
.dl-sm-states { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dl-sm-search {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 220px;
  max-width: 340px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-tertiary);
}
.dl-sm-search:focus-within { box-shadow: var(--focus-ring); }
.dl-sm-search input { flex: 1 1 auto; min-width: 0; border: none; outline: none; background: transparent; font: inherit; font-size: 12px; color: var(--text-primary); }
.dl-sm-sort { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-tertiary); white-space: nowrap; }
.dl-sm-sort select {
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  font: inherit;
  font-size: 12px;
  color: var(--text-primary);
}
.dl-sm-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }

/* 卡片网格 */
.dl-sm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 16px; }
.dl-sm-card { display: flex; flex-direction: column; gap: 0; overflow: hidden; transition: border-color 150ms var(--ease-out), transform 150ms var(--ease-out); }
.dl-sm-card:hover { border-color: var(--brand-300); transform: translateY(-1px); }
.dl-sm-card::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--border-default); z-index: 1; }
.dl-sm-card.is-running::before { background: var(--status-success); }
.dl-sm-card.is-warn::before { background: var(--status-warning); }
.dl-sm-card__head { display: flex; align-items: center; gap: 12px; padding: 14px 16px 12px 18px; }
.dl-sm-card__badge {
  width: 38px;
  height: 38px;
  flex: 0 0 auto;
  border-radius: 12px;
  display: grid;
  place-items: center;
  font-size: 16px;
  font-weight: 760;
  color: var(--brand-600);
  background: var(--brand-50);
  border: 1px solid var(--brand-300);
}
.dl-sm-card__name { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.dl-sm-card__title {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  font-size: 14px;
  font-weight: 680;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dl-sm-card__title:hover { color: var(--brand-600); text-decoration: underline dotted; text-underline-offset: 3px; }
.dl-sm-card__name span { color: var(--text-tertiary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sm-card__health { display: flex; align-items: center; gap: 10px; padding: 0 16px 12px 18px; font-size: 11px; color: var(--text-tertiary); }
.dl-sm-card__health .dl-bar { flex: 1 1 auto; }
.dl-sm-card__health span { white-space: nowrap; font-variant-numeric: tabular-nums; }

.dl-sm-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle); background: var(--bg-container); }
.dl-sm-metric { display: flex; flex-direction: column; gap: 2px; padding: 9px 12px 9px 18px; border-right: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle); min-width: 0; }
.dl-sm-metric:nth-child(3n) { border-right: none; }
.dl-sm-metric:nth-last-child(-n + 3) { border-bottom: none; }
.dl-sm-metric span { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 600; white-space: nowrap; }
.dl-sm-metric b { font-size: 17px; font-weight: 750; letter-spacing: -0.01em; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sm-metric.is-err b { color: var(--status-error); }
.dl-sm-metric.is-warn b { color: var(--status-warning); }

.dl-sm-card__section { padding: 11px 16px 4px 18px; }
.dl-sm-card__section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
.dl-sm-card__section-head span { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 650; }
.dl-sm-card__section-head small { font-size: 11px; color: var(--text-tertiary); }
.dl-sm-cols { display: flex; flex-wrap: wrap; gap: 6px; }
.dl-sm-col {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--border-default);
  background: var(--bg-container);
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dl-sm-col i { width: 6px; height: 6px; border-radius: 50%; background: var(--pulse-online); flex: 0 0 auto; }
.dl-sm-col i.off { background: var(--pulse-offline); }

.dl-sm-card__foot { display: flex; align-items: center; gap: 8px; padding: 12px 14px 12px 18px; margin-top: auto; border-top: 1px dashed var(--border-subtle); }
.dl-sm-trace { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 58%; }
.dl-sm-card__actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }

/* 骨架 */
.dl-sm-skeleton { display: flex; flex-direction: column; gap: 12px; }
.dl-sm-skel { height: 250px; border-radius: var(--radius-lg); }
.dl-sm-skel--head { height: 84px; opacity: 0.8; }
.dl-sm-skel-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 16px; }

@media (max-width: 720px) {
  .dl-sm-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dl-sm-metric:nth-child(3n) { border-right: 1px solid var(--border-subtle); }
  .dl-sm-metric:nth-child(2n) { border-right: none; }
  .dl-sm-metric:nth-last-child(-n + 3) { border-bottom: 1px solid var(--border-subtle); }
  .dl-sm-metric:nth-last-child(-n + 2) { border-bottom: none; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-sm-card { transition: none; }
}
</style>
