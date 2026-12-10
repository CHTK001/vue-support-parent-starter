<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from "vue";
import { ElAlert, ElButton, ElDialog, ElDropdown, ElDropdownItem, ElDropdownMenu, ElEmpty, ElInput, ElOption, ElPagination, ElSelect, ElTable, ElTableColumn, ElTag } from "element-plus";
import { ArrowRight, Coin, CopyDocument, Delete, Download, Edit, MoreFilled, Plus, Refresh, Search, Upload } from "@element-plus/icons-vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReTime from "@repo/ui/re-time";
import PipelineEditor from "../components/PipelineEditor.vue";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { readPipelineSinks, readPipelineStages, PIPELINE_STAGES, STAGE_LABELS } from "../utils/pipelineForm";
import type { DatalakeCollector, DatalakePipeline, DatalakePipelineDetail, DatalakeSink, DatalakeStage, DatalakeStats, DatalakeSubscriber } from "../types/datalake";
import "../styles/controls.css";

defineOptions({ name: "DatalakeConsole" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
// 路由与嵌入面板都使用采集宿主的真实接口前缀，不再默认请求 monitor 的 /v2。
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const loading = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const lastRefreshedAt = ref("");
const pipelines = ref<DatalakePipeline[]>([]);
const stats = ref<DatalakeStats | null>(null);
const sinks = ref<DatalakeSink[]>([]);
const subscribers = ref<DatalakeSubscriber[]>([]);
const stages = ref<DatalakeStage[]>([]);
const collectors = ref<DatalakeCollector[]>([]);
const collectorError = ref("");
const binding = ref(false);
const bindingForm = ref({ source: "", pipelineId: "" });
const tab = ref<"pipelines" | "sinks" | "subscribers" | "collectors">("pipelines");
const detailTab = ref<"overview" | "json">("overview");
const keyword = ref("");
const sinkFilter = ref("");
const sort = ref<"modified" | "count" | "id">("modified");
const page = ref(1);
const pageSize = ref(20);
const selectedRows = ref<DatalakePipeline[]>([]);
const table = ref<{ clearSelection: () => void } | null>(null);
const selectedId = ref("");
const detail = ref<DatalakePipelineDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref("");
const mobileDetail = ref(false);
const saving = ref(false);
const mutating = ref(false);
const importing = ref(false);
const importInput = ref<HTMLInputElement | null>(null);
const editor = ref<InstanceType<typeof PipelineEditor> | null>(null);
const refreshInterval = ref(0);
let refreshTimer: ReturnType<typeof setInterval> | undefined;
let active = true;
let inFlight: Promise<void> | undefined;
let detailSequence = 0;

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function targets(dsl?: string) {
  try { return readPipelineSinks(JSON.parse(dsl ?? "")); } catch { return []; }
}
// 同一份 DSL 在筛选、列表和反查中复用解析结果，避免每次渲染重复解析全部配置。
const pipelineTypes = computed(() => new Map(pipelines.value.map(row => [row.dsl, [...new Set(targets(row.dsl).map(target => target.type).filter(Boolean))]])));
function sinkTypes(dsl?: string): string[] { return dsl ? pipelineTypes.value.get(dsl) ?? [] : []; }
function registered(type: string): boolean { return sinks.value.some(sink => sink.type === type); }
function bound(type: string): boolean { return sinks.value.some(sink => sink.type === type && sink.hasDataSource); }
function count(value?: number): string { return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("zh-CN") : "0"; }
function timestamp(value?: number | string | null): number {
  if (!value) return 0;
  const result = typeof value === "number" ? value : new Date(value.replace(" ", "T")).getTime();
  return Number.isFinite(result) ? result : 0;
}
const availableTypes = computed(() => [...new Set([...sinks.value.map(sink => sink.type), ...pipelines.value.flatMap(row => sinkTypes(row.dsl))])].sort());
const filtered = computed(() => {
  const search = keyword.value.trim().toLowerCase();
  const rows = pipelines.value.filter(row => (!search || row.id.toLowerCase().includes(search)) && (!sinkFilter.value || sinkTypes(row.dsl).includes(sinkFilter.value)));
  return rows.sort((a, b) => sort.value === "count" ? (b.count ?? 0) - (a.count ?? 0) : sort.value === "modified" ? timestamp(b.gmtModified) - timestamp(a.gmtModified) : a.id.localeCompare(b.id));
});
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));
const selectedRow = computed(() => pipelines.value.find(row => row.id === selectedId.value));
const selected = computed(() => selectedRow.value ? { ...selectedRow.value, ...(detail.value?.id === selectedId.value ? detail.value : {}) } : null);
const selectedTargets = computed(() => targets(selected.value?.dsl));
const prettyDsl = computed(() => {
  const raw = selected.value?.dsl ?? "";
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
});
const registryKeyword = ref("");
const filteredSinks = computed(() => sinks.value.filter(sink => sink.type.toLowerCase().includes(registryKeyword.value.trim().toLowerCase())));
const filteredSubscribers = computed(() => subscribers.value.filter(sub => `${sub.subscriberId} ${(sub.topics ?? []).join(" ")}`.toLowerCase().includes(registryKeyword.value.trim().toLowerCase())));
const boundSinks = computed(() => sinks.value.filter(sink => sink.hasDataSource).length);
const connectionCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const row of pipelines.value) for (const type of sinkTypes(row.dsl)) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
});
watch([keyword, sinkFilter, sort, pageSize], () => { page.value = 1; });
watch(filtered, rows => { page.value = Math.min(page.value, Math.max(1, Math.ceil(rows.length / pageSize.value))); });
watch(tab, () => { registryKeyword.value = ""; });

async function selectPipeline(row: DatalakePipeline, reveal = true): Promise<void> {
  selectedId.value = row.id;
  if (reveal) mobileDetail.value = true;
  detail.value = null;
  detailError.value = "";
  detailLoading.value = true;
  const sequence = ++detailSequence;
  try {
    const result = await api.getPipeline(row.id);
    if (sequence === detailSequence && active) detail.value = result;
  } catch (error) {
    if (sequence === detailSequence && active) detailError.value = `详情读取失败，当前显示清单快照：${errorText(error)}`;
  } finally { if (sequence === detailSequence) detailLoading.value = false; }
}

function loadAll(): Promise<void> {
  // 手动刷新与定时刷新共用同一个请求批次，慢接口不会叠加轮询。
  if (inFlight) return inFlight;
  loading.value = true;
  inFlight = (async () => {
    const results = await Promise.allSettled([
      api.listPipelines(),
      api.getStats(),
      api.listSinks(),
      api.listSubscribers(),
      api.listStages(),
      api.listCollectors(),
    ]);
    if (!active) return;
    const [rowsResult, statsResult, sinksResult, subsResult, stagesResult, collectorsResult] = results;
    notEnabled.value = rowsResult.status === "rejected" && rowsResult.reason instanceof DatalakeError && rowsResult.reason.status === 404;
    loadError.value = notEnabled.value ? "" : results.filter((result): result is PromiseRejectedResult => result.status === "rejected").map(result => errorText(result.reason)).filter((text, index, list) => list.indexOf(text) === index).join("；");
    if (rowsResult.status === "fulfilled") {
      pipelines.value = Array.isArray(rowsResult.value) ? rowsResult.value : [];
      const ids = new Set(pipelines.value.map(row => row.id));
      selectedRows.value = selectedRows.value.filter(row => ids.has(row.id)).map(row => pipelines.value.find(item => item.id === row.id)!);
      const current = pipelines.value.find(row => row.id === selectedId.value) ?? pipelines.value[0];
      if (current) {
        if (selectedId.value !== current.id || (!detail.value && !detailLoading.value) || (detail.value && detail.value.dsl !== current.dsl)) void selectPipeline(current, false);
        else if (detail.value) detail.value = { ...detail.value, count: current.count };
      } else { selectedId.value = ""; detail.value = null; ++detailSequence; detailLoading.value = false; }
    }
    if (statsResult.status === "fulfilled") stats.value = statsResult.value;
    if (sinksResult.status === "fulfilled") sinks.value = Array.isArray(sinksResult.value) ? sinksResult.value : [];
    if (subsResult.status === "fulfilled") subscribers.value = Array.isArray(subsResult.value) ? subsResult.value : [];
    if (stagesResult.status === "fulfilled") stages.value = Array.isArray(stagesResult.value) ? stagesResult.value : [];
    if (collectorsResult.status === "fulfilled") {
      collectors.value = Array.isArray(collectorsResult.value) ? collectorsResult.value : [];
      collectorError.value = "";
    } else {
      collectorError.value = collectorsResult.status === "rejected" ? errorText(collectorsResult.reason) : "";
    }
    if (rowsResult.status === "fulfilled") lastRefreshedAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  })().finally(() => { loading.value = false; inFlight = undefined; });
  return inFlight;
}
function stopTimer(): void { if (refreshTimer) clearInterval(refreshTimer); refreshTimer = undefined; }
function startTimer(): void { stopTimer(); if (active && refreshInterval.value > 0) refreshTimer = setInterval(() => { void loadAll(); }, refreshInterval.value * 1000); }
watch(refreshInterval, startTimer);
onMounted(() => { void loadAll(); });
onActivated(() => { active = true; startTimer(); void loadAll(); });
onDeactivated(() => { active = false; stopTimer(); ++detailSequence; detailLoading.value = false; });
onUnmounted(() => { active = false; stopTimer(); ++detailSequence; });

async function reloadAfterWrite(): Promise<void> { if (inFlight) await inFlight; await loadAll(); }
async function savePipeline(id: string, dsl: string, overwrite: boolean): Promise<void> {
  if (saving.value) return;
  if (overwrite) {
    try { await message.confirm(`投递配置「${id}」已存在，是否覆盖？`, "覆盖投递配置", "覆盖保存"); } catch { return; }
  }
  saving.value = true;
  try {
    await api.savePipeline(id, dsl);
    editor.value?.close();
    selectedId.value = id;
    detail.value = null;
    await reloadAfterWrite();
    const row = pipelines.value.find(item => item.id === id);
    if (row) void selectPipeline(row, false);
    msgSuccess(`投递配置「${id}」已保存`);
  } catch (error) { msgError(errorText(error)); }
  finally { saving.value = false; }
}
async function deletePipelines(rows: DatalakePipeline[]): Promise<void> {
  if (!rows.length || mutating.value) return;
  try { await message.confirm(`删除${rows.length === 1 ? `投递配置「${rows[0].id}」` : `选中的 ${rows.length} 条投递配置`}？配置与运行缓存会同步清除。`, "删除投递配置", "删除"); } catch { return; }
  mutating.value = true;
  const failures: string[] = [];
  let success = 0;
  try {
    for (const row of rows) {
      try { await api.deletePipeline(row.id); ++success; } catch (error) { failures.push(`${row.id}：${errorText(error)}`); }
    }
    table.value?.clearSelection();
    await reloadAfterWrite();
    if (failures.length) msgError(`成功删除 ${success} 条，失败 ${failures.length} 条：${failures.slice(0, 2).join("；")}`);
    else msgSuccess(`已删除 ${success} 条投递配置`);
  } finally { mutating.value = false; }
}
function exportPipelines(): void {
  const rows = selectedRows.value.length ? selectedRows.value : pipelines.value;
  if (!rows.length) { msgError("暂无可导出的投递配置"); return; }
  const payload = { exportedAt: new Date().toISOString(), source: "/v2/datalake/pipelines", scope: selectedRows.value.length ? "selected" : "all", count: rows.length, pipelines: rows };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = `datalake-pipelines-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  msgSuccess(`已导出 ${rows.length} 条投递配置`);
}
function importEntry(value: unknown): value is { id: string; dsl: string } {
  if (!value || typeof value !== "object") return false;
  const item = value as { id?: unknown; dsl?: unknown };
  return typeof item.id === "string" && !!item.id.trim() && typeof item.dsl === "string" && !!item.dsl.trim();
}
async function importFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0]; input.value = "";
  if (!file || importing.value) return;
  let entries: Array<{ id: string; dsl: string }>;
  try {
    const parsed: unknown = JSON.parse(await file.text());
    const list: unknown = Array.isArray(parsed) ? parsed : (parsed as { pipelines?: unknown } | null)?.pipelines;
    if (!Array.isArray(list) || !list.length || !list.every(importEntry)) throw new Error("文件需包含投递配置数组，每条必须有非空 id、dsl；请使用导出文件的结构。");
    entries = list;
  } catch (error) { msgError(errorText(error)); return; }
  const overlap = entries.filter(entry => pipelines.value.some(row => row.id === entry.id.trim())).length;
  try { await message.confirm(`将导入 ${entries.length} 条投递配置${overlap ? `，其中 ${overlap} 条同名配置会被覆盖` : ""}。是否继续？`, "导入投递配置", "导入"); } catch { return; }
  importing.value = true;
  let success = 0;
  const failures: string[] = [];
  try {
    for (const item of entries) {
      try { await api.savePipeline(item.id.trim(), item.dsl); ++success; } catch (error) { failures.push(`${item.id}：${errorText(error)}`); }
    }
    await reloadAfterWrite();
    if (failures.length) msgError(`导入成功 ${success} 条，失败 ${failures.length} 条：${failures.slice(0, 2).join("；")}`);
    else msgSuccess(`已导入 ${success} 条投递配置`);
  } finally { importing.value = false; }
}
function showConnections(type: string): void { sinkFilter.value = type; keyword.value = ""; tab.value = "pipelines"; mobileDetail.value = false; }
async function copyDsl(): Promise<void> { try { await navigator.clipboard.writeText(prettyDsl.value); msgSuccess("已复制配置"); } catch { msgError("复制失败，请从配置区手动复制"); } }
function rowClass({ row }: { row: DatalakePipeline }): string { return row.id === selectedId.value ? "dl-row-selected" : ""; }

/** 选中管线声明的处理段（用于详情页展示编排链） */
const selectedStageChains = computed(() => {
  const base = (() => { try { return JSON.parse(selected.value?.dsl ?? ""); } catch { return null; } })();
  if (!base || typeof base !== "object") return [] as Array<{ stage: string; types: string[] }>;
  const parsed = readPipelineStages(base as Record<string, unknown>);
  return PIPELINE_STAGES
    .filter(stage => (parsed[stage] ?? []).length)
    .map(stage => ({ stage, types: (parsed[stage] ?? []).map(item => item.type).filter(Boolean) }));
});

/** 采集器绑定的动作：绑定源到管线 */
async function bindCollector(protocol: string): Promise<void> {
  const source = bindingForm.value.source.trim();
  const pipelineId = bindingForm.value.pipelineId;
  if (!source || !pipelineId || binding.value) { if (!source || !pipelineId) msgError("请填写源标识并选择管线"); return; }
  binding.value = true;
  try {
    await api.bindCollector(protocol, source, pipelineId);
    bindingForm.value = { source: "", pipelineId: "" };
    msgSuccess(`已绑定 ${source} → ${pipelineId}`);
    await loadAll();
  } catch (error) { msgError(errorText(error)); }
  finally { binding.value = false; }
}

/** 采集器绑定的动作：解绑源 */
async function unbindCollector(protocol: string, source: string): Promise<void> {
  if (binding.value) return;
  try { await message.confirm(`解除「${source}」与管线的绑定？解绑后该源的数据将被丢弃。`, "解除绑定", "解绑"); } catch { return; }
  binding.value = true;
  try {
    await api.unbindCollector(protocol, source);
    msgSuccess(`已解绑 ${source}`);
    await loadAll();
  } catch (error) { msgError(errorText(error)); }
  finally { binding.value = false; }
}

/** 新建 webhook 订阅器 */
const subscriberForm = ref({ id: "", url: "", secret: "", topics: "" });
const subscriberVisible = ref(false);
async function createSubscriber(): Promise<void> {
  const id = subscriberForm.value.id.trim();
  const url = subscriberForm.value.url.trim();
  if (!id || !url) { msgError("请填写订阅器标识与推送地址"); return; }
  if (!(url.startsWith("http://") || url.startsWith("https://"))) { msgError("推送地址必须是 http:// 或 https://"); return; }
  const topics = subscriberForm.value.topics.split(/[,，\s]+/).map(topic => topic.trim()).filter(Boolean);
  creating.value = true;
  try {
    await api.createSubscriber({ id, url, topics, secret: subscriberForm.value.secret.trim() || undefined });
    msgSuccess(`订阅器「${id}」已创建`);
    subscriberForm.value = { id: "", url: "", secret: "", topics: "" };
    subscriberVisible.value = false;
    await loadAll();
  } catch (error) { msgError(errorText(error)); }
  finally { creating.value = false; }
}

/** 删除订阅器（先确认） */
async function removeSubscriber(row: DatalakeSubscriber): Promise<void> {
  try { await message.confirm(`删除订阅器「${row.subscriberId}」？删除后不再推送数据。`, "删除订阅器", "删除"); } catch { return; }
  deletingSubscriber.value = true;
  try {
    await api.deleteSubscriber(row.subscriberId);
    msgSuccess(`订阅器「${row.subscriberId}」已删除`);
    await loadAll();
  } catch (error) { msgError(errorText(error)); }
  finally { deletingSubscriber.value = false; }
}

const creating = ref(false);
const deletingSubscriber = ref(false);

/** 触发采集器重新发现 */
async function refreshCollectors(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    await api.refreshCollectors();
    await loadAll();
    msgSuccess("已重新发现采集器");
  } catch (error) { msgError(errorText(error)); }
  finally { loading.value = false; }
}
</script>

<template>
  <div class="datalake-workspace" :class="{ 'is-embedded': embedded, 'show-mobile-detail': mobileDetail }" :aria-busy="loading">
    <div class="dl-toolbar">
      <nav class="dl-tabs" aria-label="投递与订阅配置">
        <button type="button" :class="{ active: tab === 'pipelines' }" :aria-pressed="tab === 'pipelines'" @click="tab = 'pipelines'">投递配置 <span>{{ stats?.pipelines ?? '—' }}</span></button>
        <button type="button" :class="{ active: tab === 'sinks' }" :aria-pressed="tab === 'sinks'" @click="tab = 'sinks'">投递目标 <span>{{ stats?.sinks ?? '—' }}</span></button>
        <button type="button" :class="{ active: tab === 'collectors' }" :aria-pressed="tab === 'collectors'" @click="tab = 'collectors'">采集器 <span>{{ collectors.length || '—' }}</span></button>
        <button type="button" :class="{ active: tab === 'subscribers' }" :aria-pressed="tab === 'subscribers'" @click="tab = 'subscribers'">订阅器 <span>{{ stats?.subscribers ?? '—' }}</span></button>
      </nav>
      <div class="dl-toolbar-actions">
        <ElSelect v-model="refreshInterval" class="dl-refresh-select" aria-label="自动刷新频率"><ElOption label="手动刷新" :value="0" /><ElOption label="每 10 秒" :value="10" /><ElOption label="每 30 秒" :value="30" /><ElOption label="每 1 分钟" :value="60" /></ElSelect>
        <ElButton :icon="Refresh" :loading="loading" aria-label="刷新投递配置" @click="loadAll" />
        <ElDropdown trigger="click" :disabled="notEnabled || importing" aria-label="投递配置更多操作"><ElButton :icon="MoreFilled" :loading="importing" aria-label="投递配置更多操作" /><template #dropdown><ElDropdownMenu><ElDropdownItem :icon="Upload" @click="importInput?.click()">导入配置</ElDropdownItem><ElDropdownItem :icon="Download" :disabled="!pipelines.length" @click="exportPipelines">{{ selectedRows.length ? `导出选中 ${selectedRows.length} 条` : '导出全部配置' }}</ElDropdownItem></ElDropdownMenu></template></ElDropdown>
        <ElButton type="primary" :icon="Plus" :disabled="notEnabled" @click="editor?.open()">新建投递配置</ElButton>
      </div>
      <input ref="importInput" class="dl-file-input" type="file" accept=".json,application/json" aria-label="选择投递配置导入文件" @change="importFile" />
    </div>

    <ElAlert v-if="loadError" :title="loadError" description="读取失败时保留上次成功的快照，可点击刷新重试。" type="error" :closable="false" show-icon />
    <div v-if="notEnabled" class="dl-unavailable"><ElEmpty description="采集服务尚未启用数据湖投递" :image-size="100"><p>这里管理共享投递配置、目标和订阅器；采集处理流程在采集器内配置。</p><ElButton :icon="Refresh" :loading="loading" @click="loadAll">重新检查</ElButton></ElEmpty></div>
    <template v-else>
      <div class="dl-summary">
        <span>累计投递 <strong>{{ stats ? count(stats.total) : '—' }}</strong></span>
        <span>提供查询数据源 <strong>{{ stats ? boundSinks : '—' }}</strong></span>
        <span class="dl-stat-note">计数来自统计目标，未配置统计目标时不计数</span>
        <span class="dl-updated">{{ loading ? '正在更新…' : lastRefreshedAt ? `更新于 ${lastRefreshedAt}` : '等待数据' }}</span>
      </div>

      <div v-if="tab === 'pipelines'" class="dl-pipeline-layout">
        <section class="dl-list-pane" aria-label="投递配置清单">
          <div class="dl-filters">
            <ElInput v-model="keyword" clearable :prefix-icon="Search" placeholder="搜索配置标识" aria-label="搜索投递配置" />
            <ElSelect v-model="sinkFilter" clearable placeholder="全部目标" aria-label="按投递目标筛选"><ElOption v-for="type in availableTypes" :key="type" :label="type" :value="type" /></ElSelect>
            <ElSelect v-model="sort" aria-label="配置排序"><ElOption label="最近修改" value="modified" /><ElOption label="投递量优先" value="count" /><ElOption label="标识排序" value="id" /></ElSelect>
          </div>
          <div v-if="selectedRows.length" class="dl-batch"><span>已选 {{ selectedRows.length }} 条</span><ElButton link :icon="Download" @click="exportPipelines">导出</ElButton><ElButton link type="danger" :icon="Delete" :loading="mutating" @click="deletePipelines([...selectedRows])">删除</ElButton><ElButton link @click="table?.clearSelection()">取消选择</ElButton></div>
          <ElTable ref="table" :data="paged" row-key="id" height="100%" class="dl-pipeline-table" :row-class-name="rowClass" @row-click="(row: DatalakePipeline) => selectPipeline(row)" @selection-change="(rows: DatalakePipeline[]) => selectedRows = rows">
            <ElTableColumn type="selection" width="42" reserve-selection />
            <ElTableColumn label="配置 / 投递目标" min-width="200"><template #default="{ row }"><button type="button" class="dl-pipeline-link" :title="row.id" @click.stop="selectPipeline(row as DatalakePipeline)">{{ row.id }}</button><div class="dl-target-caption" :title="sinkTypes(row.dsl).join(' · ')">{{ sinkTypes(row.dsl).join(' · ') || '尚未配置投递目标' }}</div></template></ElTableColumn>
            <ElTableColumn label="累计投递" width="112" align="right"><template #default="{ row }"><span class="dl-number">{{ count(row.count) }}</span></template></ElTableColumn>
            <ElTableColumn label="修改时间" width="132"><template #default="{ row }"><ReTime :value="row.gmtModified" relative /></template></ElTableColumn>
            <template #empty><ElEmpty :description="loading ? '正在读取配置…' : pipelines.length ? '没有匹配的配置' : loadError ? '配置读取失败' : '还没有投递配置'" :image-size="64"><ElButton v-if="!pipelines.length && !loadError && !loading" type="primary" :icon="Plus" @click="editor?.open()">创建投递配置</ElButton><ElButton v-else-if="pipelines.length" @click="keyword = ''; sinkFilter = ''">清除筛选</ElButton><ElButton v-else-if="loadError" @click="loadAll">重新加载</ElButton></ElEmpty></template>
          </ElTable>
          <div class="dl-pagination"><ElPagination v-model:current-page="page" v-model:page-size="pageSize" :total="filtered.length" :page-sizes="[10, 20, 50]" layout="total, prev, pager, next, sizes" :pager-count="5" small /></div>
        </section>

        <section class="dl-detail-pane" aria-label="投递配置详情">
          <template v-if="selected">
            <div class="dl-detail-heading"><div class="dl-detail-title"><ElButton class="dl-mobile-back" link @click="mobileDetail = false">返回列表</ElButton><span class="dl-overline">当前配置</span><h2 :title="selected.id">{{ selected.id }}</h2></div><ElDropdown trigger="click"><ElButton :icon="MoreFilled" aria-label="当前配置更多操作" /><template #dropdown><ElDropdownMenu><ElDropdownItem :icon="CopyDocument" @click="editor?.open(selected, true)">克隆配置</ElDropdownItem><ElDropdownItem :icon="Delete" divided :disabled="mutating" @click="deletePipelines([selected])">删除配置</ElDropdownItem></ElDropdownMenu></template></ElDropdown><ElButton :icon="Edit" type="primary" plain @click="editor?.open(selected)">编辑</ElButton></div>
            <div class="dl-detail-tabs"><button type="button" :class="{ active: detailTab === 'overview' }" :aria-pressed="detailTab === 'overview'" @click="detailTab = 'overview'">投递关系</button><button type="button" :class="{ active: detailTab === 'json' }" :aria-pressed="detailTab === 'json'" @click="detailTab = 'json'">JSON 配置</button><span v-if="detailLoading">读取详情…</span></div>
            <ElAlert v-if="detailError" :title="detailError" type="warning" :closable="false" />
            <div v-if="detailTab === 'overview'" class="dl-detail-scroll">
              <div class="dl-detail-metrics"><div><span>累计投递</span><strong>{{ count(selected.count) }}</strong></div><div><span>投递目标</span><strong>{{ selectedTargets.length }}</strong></div></div>
              <div v-if="selectedStageChains.length" class="dl-stage-chain" aria-label="当前配置的编排链">
                <span class="dl-stage-chain-label">编排链</span>
                <div class="dl-stage-chain-items">
                  <div v-for="chain in selectedStageChains" :key="chain.stage" class="dl-stage-chip">
                    <span>{{ STAGE_LABELS[chain.stage] ?? chain.stage }}</span>
                    <ElTag v-for="type in chain.types" :key="type" size="small">{{ type }}</ElTag>
                  </div>
                </div>
              </div>
              <div v-else class="dl-stage-chain dl-stage-chain--empty">
                <span class="dl-stage-chain-label">编排链</span>
                <span class="dl-stage-chain-hint">未配置处理段，数据直接投递到目标。</span>
              </div>
              <div class="dl-flow" aria-label="当前配置的投递关系">
                <div class="dl-source-node"><span class="dl-node-icon"><Coin /></span><div><strong>上游处理结果</strong><span>{{ selected.id }}</span></div><ElTag size="small" type="info">source</ElTag></div>
                <div class="dl-targets">
                  <div v-for="(target, index) in selectedTargets" :key="index" class="dl-target-node"><span class="dl-node-index">{{ index + 1 }}</span><div class="dl-node-text"><strong>{{ target.type || '未选择类型' }}</strong><span v-if="typeof target.config.table === 'string'">{{ target.config.table }}</span><span v-else>{{ bound(target.type) ? '提供查询数据源' : '未提供查询数据源' }}</span></div><ElTag :type="registered(target.type) ? 'success' : 'warning'" size="small">{{ registered(target.type) ? '已注册' : '未注册' }}</ElTag></div>
                  <div v-if="!selectedTargets.length" class="dl-target-empty">尚未配置投递目标<ElButton link type="primary" @click="editor?.open(selected)">添加目标</ElButton></div>
                </div>
              </div>
              <p class="dl-flow-note">目标编号表示投递顺序，每个目标接收上游数据。类型已注册不代表存储连接已配置可用。</p>
              <dl class="dl-audit"><div><dt>创建时间</dt><dd><ReTime :value="selectedRow?.gmtCreate" /></dd></div><div><dt>最近修改</dt><dd><ReTime :value="selectedRow?.gmtModified" /></dd></div></dl>
              <details class="dl-engine-note"><summary>执行能力与计数说明</summary><p>数据湖按 过滤 → 解析 → 清洗 → 标准化 串行执行处理段，再按顺序写入每个投递目标；任一处理段丢弃该条数据时不再投递。累计投递来自 StatisticSink，未配置统计目标时为 0，不代表没有数据。</p></details>
            </div>
            <div v-else class="dl-json-pane"><div class="dl-json-tools"><span>完整投递配置</span><ElButton :icon="CopyDocument" link type="primary" @click="copyDsl">复制 JSON</ElButton></div><pre tabindex="0" aria-label="完整投递 JSON">{{ prettyDsl || '（空配置）' }}</pre></div>
          </template>
          <ElEmpty v-else class="dl-detail-empty" description="选择配置，查看投递关系" :image-size="80" />
        </section>
      </div>

      <section v-else-if="tab === 'collectors'" class="dl-registry-pane" aria-label="被动采集器">
        <div class="dl-registry-toolbar">
          <div><strong>被动采集器</strong><span>由外部系统按「源 → 管线」推送数据；未装对应实现时此处为空</span></div>
          <ElButton :icon="Refresh" :loading="loading" aria-label="重新发现采集器" @click="refreshCollectors">重新发现</ElButton>
        </div>
        <ElAlert v-if="collectorError" :title="collectorError" description="重新发现失败时保留上一次快照" type="error" :closable="false" show-icon />
        <ElEmpty v-if="!collectors.length && !collectorError" description="没有可用的被动采集器，可在宿主安装对应实现（如 HTTP / MQTT）" :image-size="80" />
        <div v-else class="dl-collector-list">
          <article v-for="collector in collectors" :key="collector.protocol" class="dl-collector">
            <header class="dl-collector-head">
              <ElTag :type="collector.running ? 'success' : 'info'" size="small">{{ collector.running ? '运行中' : '已停止' }}</ElTag>
              <strong>{{ collector.protocol }}</strong>
              <span class="dl-collector-meta">
                队列 {{ (collector.status?.queueDepth ?? 0) }} · 收 {{ (collector.status?.received ?? 0) }} · 投递 {{ (collector.status?.delivered ?? 0) }} · 丢弃 {{ (collector.status?.dropped ?? 0) }} · 失败 {{ (collector.status?.failed ?? 0) }}
              </span>
            </header>
            <div v-if="Object.keys(collector.mappings ?? {}).length" class="dl-collector-mappings">
              <div v-for="(pipelineId, source) in (collector.mappings ?? {})" :key="source" class="dl-mapping-row">
                <code class="dl-mapping-source">{{ source }}</code>
                <span class="dl-mapping-arrow">→</span>
                <ElTag size="small" type="primary">{{ pipelineId }}</ElTag>
                <ElButton class="dl-mapping-unbind" link type="danger" :aria-label="`解绑 ${source}`" @click="unbindCollector(collector.protocol, String(source))">解绑</ElButton>
              </div>
            </div>
            <p v-else class="pe-help">尚未绑定任何源，外部推送不会投递。</p>
            <div class="dl-collector-bind">
              <ElInput v-model="bindingForm.source" placeholder="源标识，如 device.events" aria-label="绑定源标识" :disabled="binding" />
              <ElSelect v-model="bindingForm.pipelineId" placeholder="选择管线" aria-label="绑定目标管线" :disabled="binding">
                <ElOption v-for="row in pipelines" :key="row.id" :value="row.id" :label="row.id" />
              </ElSelect>
              <ElButton type="primary" :loading="binding" :disabled="!pipelines.length" aria-label="绑定采集器" @click="bindCollector(collector.protocol)">绑定</ElButton>
            </div>
          </article>
        </div>
      </section>

      <section v-else-if="tab === 'subscribers'" class="dl-registry-pane" aria-label="已登记订阅器">
        <div class="dl-registry-toolbar"><div><strong>已登记订阅器</strong><span>管线投递到 realtime 目标时会推送给订阅器；未指定主题表示接收全部主题</span></div>
          <div class="dl-subscriber-actions">
            <ElInput v-model="registryKeyword" :prefix-icon="Search" clearable placeholder="搜索订阅器或主题" aria-label="搜索订阅器" />
            <ElButton type="primary" :icon="Plus" :disabled="notEnabled" @click="subscriberVisible = true">新建订阅</ElButton>
          </div>
        </div>
        <ElTable :data="filteredSubscribers" height="100%" class="dl-registry-table">
          <ElTableColumn prop="subscriberId" label="订阅器标识" min-width="240" show-overflow-tooltip />
          <ElTableColumn label="接收主题" min-width="300"><template #default="{ row }"><div class="dl-topic-list"><ElTag v-if="!row.topics?.length" type="info" size="small">全部主题</ElTag><ElTag v-for="topic in row.topics" :key="topic" size="small">{{ topic }}</ElTag></div></template></ElTableColumn>
          <ElTableColumn label="操作" width="120"><template #default="{ row }"><ElButton link type="danger" :icon="Delete" :loading="deletingSubscriber" :aria-label="`删除订阅器 ${row.subscriberId}`" @click="removeSubscriber(row as DatalakeSubscriber)">删除</ElButton></template></ElTableColumn>
          <template #empty><ElEmpty :description="loading ? '正在读取订阅器…' : '还没有订阅器'" :image-size="64" /></template>
        </ElTable>
        <div class="dl-registry-footer">共 {{ filteredSubscribers.length }} 个订阅器 · 新建后按 webhook 推送 JSON</div>
      </section>

      <section v-else class="dl-registry-pane" aria-label="已注册投递目标">
        <div class="dl-registry-toolbar"><div><strong>已注册目标类型</strong><span>类型注册信息；存储连接与写入规则在采集器的存储节点配置</span></div><ElInput v-model="registryKeyword" :prefix-icon="Search" clearable placeholder="搜索目标类型" aria-label="搜索注册信息" /></div>
        <ElTable :data="filteredSinks" height="100%" class="dl-registry-table"><ElTableColumn prop="type" label="目标类型" min-width="200"><template #default="{ row }"><div class="dl-sink-name"><span class="dl-node-icon"><Coin /></span><strong>{{ row.type }}</strong></div></template></ElTableColumn><ElTableColumn label="查询数据源" min-width="160"><template #default="{ row }"><ElTag :type="row.hasDataSource ? 'success' : 'info'" size="small">{{ row.hasDataSource ? '已提供' : '未提供' }}</ElTag></template></ElTableColumn><ElTableColumn label="关联投递配置" width="150"><template #default="{ row }">{{ connectionCounts.get(row.type) ?? 0 }} 条</template></ElTableColumn><ElTableColumn label="操作" width="150"><template #default="{ row }"><ElButton link type="primary" :icon="ArrowRight" @click="showConnections(row.type)">查看关联配置</ElButton></template></ElTableColumn><template #empty><ElEmpty description="暂无匹配的投递目标" :image-size="64" /></template></ElTable>
        <div class="dl-registry-footer">共 {{ filteredSinks.length }} 个目标 · 由服务端注册</div>
      </section>
    </template>

    <ElDialog v-model="subscriberVisible" title="新建 webhook 订阅器" width="520px" :close-on-click-modal="false">
      <div class="pe-field">
        <label for="subscriber-id">订阅器标识</label>
        <ElInput id="subscriber-id" v-model="subscriberForm.id" maxlength="128" placeholder="如 warehouse-events" :disabled="creating" />
      </div>
      <div class="pe-field">
        <label for="subscriber-url">推送地址</label>
        <ElInput id="subscriber-url" v-model="subscriberForm.url" placeholder="https://example.com/hook" :disabled="creating" />
      </div>
      <div class="pe-field">
        <label for="subscriber-topics">主题（可选）</label>
        <ElInput id="subscriber-topics" v-model="subscriberForm.topics" placeholder="留空接收全部主题，多个用逗号分隔" :disabled="creating" />
      </div>
      <div class="pe-field">
        <label for="subscriber-secret">验签密钥（可选）</label>
        <ElInput id="subscriber-secret" v-model="subscriberForm.secret" placeholder="填写后请求带 X-Datalake-Signature" :disabled="creating" />
      </div>
      <template #footer>
        <ElButton :disabled="creating" @click="subscriberVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="creating" :disabled="!subscriberForm.id.trim() || !subscriberForm.url.trim()" @click="createSubscriber">创建订阅器</ElButton>
      </template>
    </ElDialog>

    <PipelineEditor ref="editor" :sinks="sinks" :stages="stages" :pipelines="pipelines" :saving="saving" @save="savePipeline" />
  </div>
</template>

<style scoped>
.datalake-workspace { height: 100%; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: var(--space-3); color: var(--text-primary); overflow: hidden; }
.dl-toolbar, .dl-toolbar-actions, .dl-tabs, .dl-summary, .dl-filters, .dl-batch, .dl-detail-heading, .dl-detail-tabs, .dl-json-tools, .dl-registry-toolbar, .dl-sink-name, .dl-topic-list { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.dl-toolbar { justify-content: space-between; flex: 0 0 auto; flex-wrap: wrap; }
.dl-toolbar-actions { margin-left: auto; flex-wrap: wrap; }
.dl-toolbar-actions :deep(.el-button + .el-button), .dl-batch :deep(.el-button + .el-button) { margin-left: 0; }
.dl-tabs { gap: var(--space-1); }
.dl-tabs button, .dl-detail-tabs button { display: flex; align-items: center; gap: var(--space-2); border: 0; background: transparent; color: var(--text-secondary); font: inherit; font-size: var(--font-size-body); font-weight: 500; cursor: pointer; border-radius: var(--radius-md); padding: var(--space-2) var(--space-3); white-space: nowrap; }
.dl-tabs button.active { background: var(--brand-50); color: var(--brand-600); font-weight: 600; }
.dl-tabs button span { font-size: var(--font-size-small); font-variant-numeric: tabular-nums; color: var(--text-tertiary); }
.dl-tabs button.active span { color: var(--brand-600); }
.dl-tabs button:hover, .dl-detail-tabs button:hover { background: var(--bg-hover); }
.dl-refresh-select { width: 116px; flex: 0 0 116px; }
.dl-file-input { display: none; }
.dl-summary { flex-wrap: wrap; gap: var(--space-5); flex: 0 0 auto; color: var(--text-secondary); font-size: var(--font-size-small); }
.dl-summary > span { white-space: nowrap; }
.dl-summary strong { color: var(--text-primary); font-size: var(--font-size-body); font-weight: 650; margin-left: var(--space-2); font-variant-numeric: tabular-nums; }
.dl-stat-note, .dl-updated { color: var(--text-tertiary); }
.dl-updated { margin-left: auto; }
.dl-pipeline-layout { display: grid; grid-template-columns: minmax(420px, 1.25fr) minmax(320px, 1fr); gap: var(--space-3); flex: 1; min-height: 0; min-width: 0; }
.dl-list-pane, .dl-detail-pane, .dl-registry-pane { background: var(--bg-container); border: 1px solid var(--border-default); border-radius: var(--radius-lg); min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
.dl-filters { padding: var(--space-3); flex-wrap: wrap; gap: var(--space-2); border-bottom: 1px solid var(--border-subtle); }
.dl-filters > :first-child { flex: 1 1 150px; }
.dl-filters > :nth-child(2) { flex: 0 1 150px; }
.dl-filters > :nth-child(3) { flex: 0 1 126px; }
.dl-batch { background: var(--brand-50); padding: var(--space-2) var(--space-3); font-size: var(--font-size-small); color: var(--brand-600); }
.dl-batch > span { margin-right: auto; }
.dl-pipeline-table, .dl-registry-table { flex: 1; min-height: 0; }
.dl-pipeline-table :deep(.el-table__row) { cursor: pointer; }
.dl-pipeline-table :deep(.el-table__cell) { padding-block: var(--space-3); }
.dl-pipeline-table :deep(.dl-row-selected) { --el-table-tr-bg-color: var(--brand-50); }
.dl-pipeline-link { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border: 0; padding: 0; background: transparent; color: var(--text-primary); font: inherit; font-weight: 600; cursor: pointer; text-align: left; }
.dl-row-selected .dl-pipeline-link { color: var(--brand-600); }
.dl-target-caption { color: var(--text-tertiary); font-size: var(--font-size-small); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: var(--space-1); }
.dl-number { font-variant-numeric: tabular-nums; font-weight: 600; }
.dl-pagination { flex: 0 0 auto; display: flex; justify-content: flex-end; border-top: 1px solid var(--border-subtle); padding: var(--space-3); overflow: auto; }
.dl-detail-heading { padding: var(--space-4); flex: 0 0 auto; }
.dl-detail-title { flex: 1; min-width: 0; }
.dl-overline { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-detail-title h2 { margin: var(--space-1) 0 0; font-size: var(--font-size-title); line-height: 1.5; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-detail-tabs { border-bottom: 1px solid var(--border-subtle); padding-inline: var(--space-4); flex: 0 0 auto; }
.dl-detail-tabs button { padding: var(--space-3) 0; margin-right: var(--space-4); border-radius: 0; border-bottom: 2px solid transparent; }
.dl-detail-tabs button.active { color: var(--brand-600); border-bottom-color: var(--brand-500); }
.dl-detail-tabs > span { color: var(--text-tertiary); font-size: var(--font-size-small); margin-left: auto; }
.dl-detail-scroll { overflow: auto; flex: 1; min-height: 0; padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-5); }
.dl-detail-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); }
.dl-detail-metrics > div { display: flex; flex-direction: column; gap: var(--space-2); }
.dl-detail-metrics span { font-size: var(--font-size-small); color: var(--text-tertiary); }
.dl-detail-metrics strong { font-size: var(--font-size-heading); font-weight: 650; font-variant-numeric: tabular-nums; }
.dl-source-node, .dl-target-node { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3); border: 1px solid var(--border-default); border-radius: var(--radius-md); min-width: 0; background: var(--bg-container); }
.dl-source-node { background: var(--bg-elevated); }
.dl-node-icon { display: grid; place-items: center; width: 32px; height: 32px; flex: 0 0 32px; background: var(--brand-50); color: var(--brand-500); border-radius: var(--radius-md); }
.dl-node-icon svg { width: 18px; height: 18px; }
.dl-source-node > div, .dl-node-text { display: flex; flex-direction: column; gap: var(--space-1); flex: 1; min-width: 0; }
.dl-source-node strong, .dl-node-text strong { font-size: var(--font-size-body); font-weight: 600; }
.dl-source-node div > span, .dl-node-text > span { color: var(--text-tertiary); font-size: var(--font-size-small); overflow-wrap: anywhere; }
.dl-targets { display: flex; flex-direction: column; gap: var(--space-3); margin: 0 0 0 var(--space-4); padding: var(--space-4) 0 0 var(--space-5); border-left: 1px solid var(--border-default); }
.dl-target-node { position: relative; }
.dl-target-node::before { content: ''; position: absolute; width: var(--space-5); height: 1px; background: var(--border-default); right: 100%; }
.dl-node-index { display: grid; place-items: center; flex: 0 0 24px; width: 24px; height: 24px; border-radius: var(--radius-sm); background: var(--bg-fill); color: var(--text-secondary); font-size: var(--font-size-small); font-variant-numeric: tabular-nums; }
.dl-target-empty { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); font-size: var(--font-size-small); color: var(--text-tertiary); padding-block: var(--space-3); }
.dl-flow-note { color: var(--text-tertiary); font-size: var(--font-size-small); line-height: 1.6; margin: 0; }
.dl-audit { display: flex; flex-direction: column; gap: var(--space-3); border-top: 1px solid var(--border-subtle); padding-top: var(--space-4); margin: 0; font-size: var(--font-size-small); }
.dl-audit > div { display: flex; align-items: baseline; gap: var(--space-4); justify-content: space-between; }
.dl-audit dt { color: var(--text-tertiary); flex-shrink: 0; }
.dl-audit dd { margin: 0; color: var(--text-secondary); text-align: right; }
.dl-engine-note { color: var(--text-tertiary); font-size: var(--font-size-small); line-height: 1.8; margin-top: auto; }
.dl-engine-note summary { cursor: pointer; }
.dl-engine-note p { margin-bottom: 0; }
.dl-json-pane { display: flex; flex-direction: column; gap: var(--space-3); flex: 1; min-height: 0; padding: var(--space-4); }
.dl-json-tools { justify-content: space-between; font-size: var(--font-size-small); color: var(--text-tertiary); }
.dl-json-pane pre { margin: 0; overflow: auto; flex: 1; min-height: 0; padding: var(--space-3); background: var(--bg-fill); border-radius: var(--radius-md); color: var(--text-secondary); font-family: var(--font-family-mono); font-size: var(--font-size-small); line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere; }
.dl-detail-empty, .dl-unavailable { flex: 1; min-height: 0; display: grid; place-items: center; overflow: auto; }
.dl-unavailable { background: var(--bg-container); border: 1px solid var(--border-default); border-radius: var(--radius-lg); }
.dl-unavailable p { color: var(--text-tertiary); font-size: var(--font-size-body); margin: 0 0 var(--space-4); }
.dl-registry-pane { flex: 1; }
.dl-registry-toolbar { justify-content: space-between; gap: var(--space-4); padding: var(--space-4); }
.dl-registry-toolbar > div:first-child { display: flex; flex-direction: column; gap: var(--space-2); }
.dl-registry-toolbar strong { font-size: var(--font-size-body); }
.dl-registry-toolbar span { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-registry-toolbar > .el-input { width: 260px; }
.dl-registry-table :deep(.el-table__cell) { padding-block: var(--space-3); }
.dl-registry-footer { padding: var(--space-3) var(--space-4); border-top: 1px solid var(--border-subtle); color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-topic-list { flex-wrap: wrap; }
.dl-stage-chain { display: flex; align-items: flex-start; gap: var(--space-3); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: var(--space-3); flex-wrap: wrap; }
.dl-stage-chain-label { font-size: var(--font-size-small); color: var(--text-tertiary); flex: 0 0 auto; padding-top: 2px; }
.dl-stage-chain-items { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; flex: 1; min-width: 0; }
.dl-stage-chip { display: flex; align-items: center; gap: var(--space-1); padding: var(--space-1) var(--space-2); background: var(--bg-fill); border-radius: var(--radius-sm); font-size: var(--font-size-small); color: var(--text-secondary); }
.dl-stage-chain--empty { align-items: center; }
.dl-stage-chain-hint { font-size: var(--font-size-small); color: var(--text-tertiary); }
.dl-collector-list { flex: 1; min-height: 0; overflow: auto; padding: var(--space-3) var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
.dl-collector { border: 1px solid var(--border-default); border-radius: var(--radius-lg); padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
.dl-collector-head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.dl-collector-head strong { font-size: var(--font-size-body); }
.dl-collector-meta { color: var(--text-tertiary); font-size: var(--font-size-small); margin-left: auto; font-variant-numeric: tabular-nums; }
.dl-collector-mappings { display: flex; flex-direction: column; gap: var(--space-2); }
.dl-mapping-row { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2); background: var(--bg-fill); border-radius: var(--radius-sm); }
.dl-mapping-source { font-family: var(--font-family-mono); font-size: var(--font-size-small); color: var(--text-primary); }
.dl-mapping-arrow { color: var(--text-tertiary); }
.dl-mapping-unbind { margin-left: auto; }
.dl-collector-bind { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.dl-collector-bind > :first-child { flex: 1 1 200px; }
.dl-collector-bind > .el-select { flex: 0 1 200px; }
.dl-subscriber-actions { display: flex; align-items: center; gap: var(--space-2); flex: 0 0 auto; }
.dl-subscriber-actions > .el-input { width: 240px; }
.dl-mobile-back { display: none; }
button:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
@media (max-width: 1150px) { .dl-pipeline-layout { grid-template-columns: minmax(340px, 1.1fr) minmax(300px, 1fr); } .dl-stat-note { display: none; } .dl-filters > :first-child { flex-basis: 100%; } .dl-filters > :nth-child(2), .dl-filters > :nth-child(3) { flex: 1; } }
@media (max-width: 760px) { .dl-toolbar { gap: var(--space-3); } .dl-tabs { justify-content: space-between; width: 100%; } .dl-tabs button { padding-inline: var(--space-2); } .dl-toolbar-actions { width: 100%; justify-content: flex-end; } .dl-refresh-select { margin-right: auto; } .dl-summary { gap: var(--space-3); } .dl-updated { display: none; } .dl-pipeline-layout { display: flex; } .dl-list-pane { flex: 1; } .dl-detail-pane { display: none; } .show-mobile-detail .dl-list-pane { display: none; } .show-mobile-detail .dl-detail-pane { display: flex; flex: 1; } .dl-mobile-back { display: inline-flex; margin-right: var(--space-2); } .dl-filters > :first-child { flex-basis: 100%; } .dl-registry-toolbar { align-items: stretch; flex-direction: column; } .dl-registry-toolbar > .el-input { width: 100%; } .dl-pagination { justify-content: center; padding-inline: var(--space-1); } .dl-pagination :deep(.el-pagination__sizes) { display: none; } .dl-pagination :deep(.el-pagination) { gap: var(--space-1); } }
</style>
