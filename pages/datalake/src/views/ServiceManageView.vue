<script setup lang="ts">
/**
 * 服务管理（`/datalake/services`）：一行一个服务（ReTable view 布局）。
 *
 * 实时数据来自全局单例通道（SSE + Socket 双路，断线 5 秒轮询兜底），与驾驶舱 / 服务配置
 * 共用同一条连接；列表逐行展示启停状态、采集器、运行读数与操作入口。
 */
import { computed, onActivated, onMounted, ref, watch } from "vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { mergeLiveRuntime, useDatalakeRealtime } from "../composables/useDatalakeRealtime";
import type { DlService } from "../types/datalake";

defineOptions({ name: "DatalakeServiceManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();
const route = useRoute();
const realtime = useDatalakeRealtime(props.apiBase);

const definitions = ref<DlService[]>([]);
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

const serviceColumns: ReTableColumn[] = [
  { prop: "name", label: "服务" },
  { prop: "pipelineId", label: "管线" },
  { prop: "runtime", label: "运行状态" },
];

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
/** ReTable 的 data 约定是 Record 行，服务对象在 #view 插槽内按 DlService 读回 */
const serviceRows = computed<Array<Record<string, unknown>>>(() =>
  filteredServices.value.map((row) => ({ ...row } as Record<string, unknown>)),
);
function svcOf(row: Record<string, unknown>): DlService {
  return row as unknown as DlService;
}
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
    try {
      const list = await api.listServices();
      definitions.value = Array.isArray(list) ? list : [];
      notEnabled.value = false;
      loadError.value = "";
    } catch (error) {
      if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
      else loadError.value = errorText(error);
    }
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
          Service Fleet · 每个服务一行运行读数
        </span>
        <h2 class="dl-hero__title">服务 <em>管理</em></h2>
        <p class="dl-hero__sub">一个服务 = 采集器 + 一条编排 + 订阅客户端。列表按行展示启停状态、采集器与运行读数；实时数据与驾驶舱共用全局 SSE + Socket 通道。</p>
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

    <!-- 过滤栏：分段状态 + 搜索（吃满剩余宽度） + 排序 -->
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
      <div class="dl-skel dl-sm-skel"></div>
      <div class="dl-skel dl-sm-skel"></div>
    </div>
    <section v-else-if="!filteredServices.length && !loading" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">∅</span>
      <h3 class="dl-empty__title">{{ searchActive ? "没有匹配的服务" : "还没有服务，先创建一个" }}</h3>
      <p class="dl-empty__desc">{{ searchActive ? "当前关键字或运行态筛选下没有匹配项。" : "创建「采集器 + 管线 + Sink」的服务后即可在此启停、查看每个服务的实时读数。" }}</p>
      <div class="dl-empty__actions">
        <ReButton v-if="!searchActive" size="small" type="primary" icon="Plus" show-text @click="create">新建服务</ReButton>
        <ReButton v-else size="small" icon="RefreshLeft" show-text @click="clearSearch">清空筛选条件</ReButton>
      </div>
    </section>

    <!-- ReTable view：一行一个服务 -->
    <ReTable
      v-else
      class="dl-sm-table dl-enter"
      layout="view"
      :data="serviceRows"
      :columns="serviceColumns"
      :pagination="false"
      :toolbar="false"
      :search="false"
      :layout-switch="false"
      row-key="id"
      table-id="datalake-services"
      :layout-table="{ fill: false, minHeight: 0 }"
      :layout-view="{ minHeight: 64, gap: 8, radius: 12, showIndex: true }"
      :config="{ selection: { enable: false } }"
    >
      <template #view="{ row }">
        <div class="dl-sm-row" :class="{ 'is-running': svcOf(row).runtime?.running && !svcOf(row).runtime?.degraded, 'is-warn': svcOf(row).runtime?.degraded }">
          <div class="dl-sm-row__identity">
            <span class="dl-sm-row__badge" aria-hidden="true">{{ (svcOf(row).name || svcOf(row).id).slice(0, 1).toUpperCase() }}</span>
            <div class="dl-sm-row__namewrap">
              <button type="button" class="dl-sm-row__name" :title="`打开 ${svcOf(row).name || svcOf(row).id} 的配置`" @click="openConfig(svcOf(row).id)">{{ svcOf(row).name || svcOf(row).id }}</button>
              <span class="dl-mono dl-sm-row__id">{{ svcOf(row).id }} · 管线 {{ svcOf(row).pipelineId }}</span>
            </div>
          </div>

          <div class="dl-sm-row__collectors">
            <span v-for="(pill, index) in collectorPills(svcOf(row))" :key="`${svcOf(row).id}-col-${index}`" class="dl-sm-col">
              <i :class="{ off: !pill.running }" />{{ pill.kind }} · {{ pill.label }}
            </span>
            <span v-if="!collectorPills(svcOf(row)).length" class="dl-dim">未配置采集器</span>
          </div>

          <div class="dl-sm-row__metrics">
            <span class="dl-sm-metric"><span>收</span><b class="dl-num">{{ svcOf(row).runtime?.received ?? 0 }}</b></span>
            <span class="dl-sm-metric"><span>投递</span><b class="dl-num">{{ svcOf(row).runtime?.delivered ?? 0 }}</b></span>
            <span class="dl-sm-metric"><span>事件总数</span><b class="dl-num">{{ svcOf(row).runtime?.eventTotal ?? 0 }}</b></span>
            <span class="dl-sm-metric" :class="{ 'is-err': (svcOf(row).runtime?.failed ?? 0) > 0 }"><span>失败</span><b class="dl-num">{{ svcOf(row).runtime?.failed ?? 0 }}</b></span>
            <span class="dl-sm-metric"><span>丢弃</span><b class="dl-num">{{ svcOf(row).runtime?.dropped ?? 0 }}</b></span>
            <span class="dl-sm-metric" :class="{ 'is-warn': (svcOf(row).runtime?.queueDepth ?? 0) > 0 }"><span>队列深度</span><b class="dl-num">{{ svcOf(row).runtime?.queueDepth ?? 0 }}</b></span>
          </div>

          <div class="dl-sm-row__state">
            <span class="dl-pill" :class="stateClass(svcOf(row))"><i />{{ stateLabel(svcOf(row)) }}</span>
            <span class="dl-sm-row__health dl-num">健康度 {{ healthOf(svcOf(row)) }}%</span>
            <span v-if="svcOf(row).runtime?.lastTraceId" class="dl-sm-trace dl-mono" :title="`最近 trace：${svcOf(row).runtime?.lastTraceId}`">trace {{ svcOf(row).runtime?.lastTraceId }}</span>
          </div>

          <div class="dl-sm-row__ops">
            <ReButton layout="square" size="small" icon="Clock" tip="查看该服务的历史数据" aria-label="查看该服务的历史数据" @click="openHistory(svcOf(row).id)" />
            <ReButton layout="square" size="small" icon="Setting" tip="打开服务配置" aria-label="打开服务配置" @click="openConfig(svcOf(row).id)" />
            <ReButton
              layout="square"
              size="small"
              :type="svcOf(row).runtime?.running ? 'default' : 'primary'"
              :icon="svcOf(row).runtime?.running ? 'VideoPause' : 'VideoPlay'"
              :tip="svcOf(row).runtime?.running ? '停止服务' : '启动服务'"
              :aria-label="svcOf(row).runtime?.running ? '停止服务' : '启动服务'"
              :loading="mutating === svcOf(row).id"
              @click="toggle(svcOf(row))"
            />
            <ReButton layout="square" size="small" type="danger" icon="Delete" tip="删除服务" aria-label="删除服务" :loading="mutating === svcOf(row).id" @click="remove(svcOf(row))" />
          </div>
        </div>
      </template>
    </ReTable>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-sm { height: 100%; min-height: 0; overflow: auto; }
.dl-sm-warn { color: var(--status-warning) !important; font-weight: 650; }
.dl-sm-tilemeter { height: 5px; margin: 1px 0 2px; }

/* 过滤栏：搜索框吃满剩余宽度 */
.dl-sm-bar { display: flex; align-items: center; gap: var(--dl-space-2) var(--dl-space-3); flex-wrap: wrap; width: 100%; min-width: 0; }
.dl-sm-search2 { flex: 1 1 240px; min-width: 180px; height: 34px; }
.dl-sm-sort { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-tertiary); white-space: nowrap; }
.dl-sm-sort select { height: 34px; }
.dl-sm-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }

/* ReTable view 一行一个服务 */
.dl-sm-table { background: transparent; padding: 0; overflow: visible; }
.dl-sm-table :deep(.re-table__main) { padding: 0; }
.dl-sm-table :deep(.re-table__view-list) { gap: 8px; padding-right: 0; }
.dl-sm-table :deep(.re-table__view-item) { padding: 10px 14px; }
.dl-sm-row { display: flex; align-items: center; gap: 12px 16px; flex-wrap: wrap; width: 100%; min-width: 0; }
.dl-sm-row__identity { display: flex; align-items: center; gap: var(--dl-space-2); min-width: 180px; flex: 0 1 220px; }
.dl-sm-row__badge {
  width: 34px; height: 34px; flex: 0 0 auto; border-radius: 10px; display: grid; place-items: center;
  font-size: 14px; font-weight: 760; color: var(--brand-600); background: var(--brand-50); border: 1px solid var(--brand-300);
}
.dl-sm-row.is-running .dl-sm-row__badge { border-color: var(--status-success); }
.dl-sm-row.is-warn .dl-sm-row__badge { border-color: var(--status-warning); }
.dl-sm-row__namewrap { display: flex; flex-direction: column; gap: var(--dl-space-xxs); min-width: 0; }
.dl-sm-row__name { border: none; background: none; padding: 0; font: inherit; font-size: 13.5px; font-weight: 700; color: var(--text-primary); text-align: left; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sm-row__name:hover { color: var(--brand-600); text-decoration: underline dotted; text-underline-offset: 3px; }
.dl-sm-row__id { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dl-sm-row__collectors { display: flex; align-items: center; flex-wrap: wrap; gap: var(--dl-space-sm); flex: 1 1 160px; min-width: 0; }
.dl-sm-col { display: inline-flex; align-items: center; gap: var(--dl-space-sm); height: 22px; padding: 0 var(--dl-space-2); border-radius: 999px; border: 1px solid var(--border-default); background: var(--bg-container); font-size: 11px; color: var(--text-secondary); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.dl-sm-col i { width: 6px; height: 6px; border-radius: 50%; background: var(--pulse-online); flex: 0 0 auto; }
.dl-sm-col i.off { background: var(--pulse-offline); }

.dl-sm-row__metrics { display: flex; align-items: center; gap: var(--dl-space-2) var(--dl-space-3); flex-wrap: wrap; flex: 0 1 auto; }
.dl-sm-metric { display: inline-flex; align-items: baseline; gap: 4px; white-space: nowrap; }
.dl-sm-metric span { font-size: 10px; letter-spacing: 0.06em; color: var(--text-tertiary); font-weight: 600; }
.dl-sm-metric b { font-size: 13px; font-weight: 700; color: var(--text-primary); }
.dl-sm-metric.is-err b { color: var(--status-error); }
.dl-sm-metric.is-warn b { color: var(--status-warning); }

.dl-sm-row__state { display: flex; align-items: center; gap: var(--dl-space-2); flex-wrap: wrap; flex: 0 0 auto; }
.dl-sm-row__health { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.dl-sm-trace { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }

.dl-sm-row__ops { display: flex; align-items: center; gap: var(--dl-space-sm); flex: 0 0 auto; margin-left: auto; }

/* 骨架 */
.dl-sm-skeleton { display: flex; flex-direction: column; gap: var(--dl-space-2); }
.dl-sm-skel { height: 66px; border-radius: var(--radius-xl); }
.dl-sm-skel--head { height: 34px; opacity: 0.75; }

@media (max-width: 1100px) {
  .dl-sm-row__identity { flex: 1 1 200px; }
  .dl-sm-row__metrics { flex: 1 1 260px; }
}
@media (max-width: 720px) {
  .dl-sm-search2 { flex-basis: 100%; }
  .dl-sm-row__ops { margin-left: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-sm-table :deep(.re-table__view-item) { transition: none; }
}
</style>
