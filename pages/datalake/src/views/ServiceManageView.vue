<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from "vue";
import { ElButton, ElEmpty, ElInput, ElOption, ElSelect, ElTag } from "element-plus";
import { Plus } from "@element-plus/icons-vue";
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
const runningFilter = ref("");
const sortKey = ref("name");
const batchMutating = ref(false);

const SORT_OPTIONS = [
  { label: "名称", value: "name" },
  { label: "运行态优先", value: "running" },
  { label: "投递量", value: "delivered" },
  { label: "失败数", value: "failed" },
];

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

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

/** 采集器数量摘要（模板里不做推断性过滤，避免 DefaultRow 退化为 any） */
function collectorSummary(service: DlService): string {
  const activeCount = service.collectors.filter((item) => item.kind === "active").length;
  return `${service.collectors.length} 个（${activeCount} 主动 / ${service.collectors.length - activeCount} 被动）`;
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
  <div class="dl-service-manage data-workspace data-console" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">服务管理<small>一个服务 = 采集器 + 一条管线 + 订阅；启停即采集器实例生命周期</small></span>
      <span v-if="streamFailed" class="dl-sm-live dl-sm-live--off" role="status">实时推送已断开</span>
      <span v-else-if="liveAt" class="dl-sm-live" role="status">实时 · {{ liveAt }}</span>
      <span v-else class="dl-sm-live" role="status">正在连接实时推送…</span>
      <ElInput v-model="keyword" class="dl-sm-keyword" clearable placeholder="搜服务名 / ID / 管线" aria-label="搜索服务" />
      <ElSelect v-model="runningFilter" class="dl-sm-state" clearable placeholder="运行态" aria-label="运行态筛选">
        <ElOption label="运行中" value="running" />
        <ElOption label="已停止" value="stopped" />
      </ElSelect>
      <ElSelect v-model="sortKey" class="dl-sm-state" placeholder="排序" aria-label="服务排序">
        <ElOption v-for="option in SORT_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
      </ElSelect>
      <div class="workspace-tools__actions">
        <span class="dl-sm-hint" role="status">命中 {{ filteredServices.length }} / {{ services.length }}</span>
        <ReButton size="small" icon="VideoPlay" tip="批量启动当前筛选" show-text :loading="batchMutating" @click="batchToggle(true)">批量启动</ReButton>
        <ReButton size="small" icon="VideoPause" tip="批量停止当前筛选" show-text :loading="batchMutating" @click="batchToggle(false)">批量停止</ReButton>
        <ReButton size="small" icon="Refresh" tip="刷新服务" show-text :loading="loading" @click="load">刷新</ReButton>
        <ReButton size="small" type="primary" icon="Plus" tip="新建服务" show-text @click="create">新建服务</ReButton>
      </div>
    </div>

    <div class="dl-sm-body">
      <ElEmpty v-if="notEnabled" description="数据湖服务未启用" :image-size="100" />
      <div v-else-if="bootstrapped && loadError" class="dl-sm-empty">
        <ElEmpty :description="loadError" :image-size="80"><ElButton @click="load">重试</ElButton></ElEmpty>
      </div>
      <div v-else-if="!bootstrapped" class="dl-sm-skeleton" role="status" aria-busy="true" aria-label="服务加载中">
        <div class="dl-sm-skel dl-sm-skel--head"></div>
        <div class="dl-sm-skel"></div><div class="dl-sm-skel"></div><div class="dl-sm-skel"></div>
      </div>
      <ElEmpty v-else-if="!filteredServices.length && !loading" :description="searchActive ? '没有匹配的服务' : '还没有服务，先创建一个'" :image-size="100">
        <ElButton v-if="!searchActive" type="primary" :icon="Plus" @click="create">新建服务</ElButton>
        <ElButton v-else @click="clearSearch">清空筛选条件</ElButton>
      </ElEmpty>

      <div v-else class="dl-sm-grid">
      <article v-for="service in filteredServices" :key="service.id" class="dl-sm-card">
        <header>
          <div class="dl-sm-name">
            <strong>{{ service.name || service.id }}</strong>
            <span>{{ service.id }}</span>
          </div>
          <ElTag
            :type="service.runtime?.degraded ? 'warning' : service.runtime?.running ? 'success' : 'info'"
            size="small"
          >
            {{ service.runtime?.degraded ? "部分失败" : service.runtime?.running ? "运行中" : "已停止" }}
          </ElTag>
        </header>
        <dl class="dl-sm-facts">
          <div><dt>管线</dt><dd>{{ service.pipelineId }}</dd></div>
          <div><dt>采集器</dt><dd>{{ collectorSummary(service as DlService) }}</dd></div>
          <div><dt>收 / 投</dt><dd>{{ service.runtime?.received ?? 0 }} / {{ service.runtime?.delivered ?? 0 }}</dd></div>
          <div><dt>事件总数</dt><dd>{{ service.runtime?.eventTotal ?? 0 }}</dd></div>
          <div><dt>失败 / 丢弃</dt><dd>{{ service.runtime?.failed ?? 0 }} / {{ service.runtime?.dropped ?? 0 }}</dd></div>
          <div v-if="(service.runtime?.queueDepth ?? 0) > 0"><dt>队列深度</dt><dd>{{ service.runtime?.queueDepth }}</dd></div>
          <div v-if="service.runtime?.lastTraceId"><dt>最近 trace</dt><dd class="dl-sm-mono">{{ service.runtime.lastTraceId }}</dd></div>
        </dl>
        <footer class="dl-sm-actions">
          <ReButton layout="square" icon="Setting" tip="打开服务配置" aria-label="打开服务配置" @click="openConfig(service.id)" />
          <ReButton
            layout="square"
            :icon="service.runtime?.running ? 'VideoPause' : 'VideoPlay'"
            :tip="service.runtime?.running ? '停止服务' : '启动服务'"
            :aria-label="service.runtime?.running ? '停止服务' : '启动服务'"
            :loading="mutating === service.id"
            @click="toggle(service)"
          />
          <ReButton layout="square" type="danger" icon="Delete" tip="删除服务" aria-label="删除服务" :loading="mutating === service.id" @click="remove(service)" />
        </footer>
      </article>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dl-service-manage { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; color: var(--text-primary); }
.dl-sm-live { color: var(--text-tertiary); font-size: var(--font-size-small); font-variant-numeric: tabular-nums; }
.dl-sm-live--off { color: var(--status-warning); }
.dl-sm-hint { color: var(--text-tertiary); font-size: var(--font-size-small); font-variant-numeric: tabular-nums; }
.dl-sm-keyword { width: 200px; }
.dl-sm-state { width: 120px; }
.dl-sm-body { flex: 1; min-height: 0; overflow: auto; padding: var(--space-4); display: flex; flex-direction: column; }
.dl-sm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: var(--space-4); }
.dl-sm-card { border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
.dl-sm-card header { display: flex; align-items: flex-start; gap: var(--space-2); }
.dl-sm-name { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dl-sm-name strong { font-size: var(--font-size-body); }
.dl-sm-name span { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-sm-card header :deep(.el-tag) { margin-left: auto; }
.dl-sm-facts { margin: 0; display: flex; flex-direction: column; gap: var(--space-2); font-size: var(--font-size-small); }
.dl-sm-facts > div { display: flex; justify-content: space-between; gap: var(--space-3); }
.dl-sm-facts dt { color: var(--text-tertiary); }
.dl-sm-facts dd { margin: 0; color: var(--text-secondary); text-align: right; overflow-wrap: anywhere; }
.dl-sm-mono { font-family: var(--font-family-mono); }
.dl-sm-card footer { margin-top: auto; display: flex; justify-content: flex-end; gap: var(--space-2); }
.dl-sm-empty { flex: 1; display: grid; place-items: center; }
.dl-sm-skeleton { display: flex; flex-direction: column; gap: var(--space-2); }
.dl-sm-skel { height: 120px; border-radius: var(--radius-lg); background: var(--bg-fill); animation: dl-sm-pulse 1.1s ease-in-out infinite; }
.dl-sm-skel--head { height: 28px; border-radius: var(--radius-md); opacity: .72; }
@keyframes dl-sm-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dl-sm-skel { animation: none; } }
</style>
