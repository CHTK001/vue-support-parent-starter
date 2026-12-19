<script setup lang="ts">
import { computed, onActivated, onMounted, ref } from "vue";
import { Delete, Edit, Plus } from "@element-plus/icons-vue";
import { ElEmpty } from "element-plus";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import DlFlowGraph from "../components/DlFlowGraph.vue";
import ReEmpty from "@repo/ui/re-empty";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableSearchConfig } from "@repo/ui/re-table";
import ReTime from "@repo/ui/re-time";
import { createDatalakeApi } from "../api/datalakeApi";
import { buildPipelineGraph, dlNodeTypes } from "../utils/serviceGraph";
import { readPipelineSinks, readPipelineStages, PIPELINE_STAGES, STAGE_LABELS } from "../utils/pipelineForm";
import PipelineEditor from "../components/PipelineEditor.vue";
import type { DatalakePipeline, DatalakeSink, DatalakeStage, DeltaConfigRow, DlService } from "../types/datalake";

defineOptions({ name: "DatalakePipelineManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");

const pipelines = ref<DatalakePipeline[]>([]);
const sinks = ref<DatalakeSink[]>([]);
const stages = ref<DatalakeStage[]>([]);
const services = ref<DlService[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const saving = ref(false);
const deletingId = ref("");
const loadError = ref("");
/** 展开行缓存的配置版本（行打开时按需拉一次，不预拉全部管线） */
const versionsByPipeline = ref<Record<string, DeltaConfigRow[]>>({});
const versionOpen = ref<Record<string, boolean>>({});
const editor = ref<InstanceType<typeof PipelineEditor> | null>(null);
const importInput = ref<HTMLInputElement | null>(null);
const importing = ref(false);

const servicesByPipeline = computed(() => {
  const map = new Map<string, DlService[]>();
  for (const row of services.value) {
    const list = map.get(row.pipelineId) ?? [];
    list.push(row);
    map.set(row.pipelineId, list);
  }
  return map;
});
function boundServices(pipelineId: string): DlService[] {
  return servicesByPipeline.value.get(pipelineId) ?? [];
}

const searchModel = ref({ keyword: "", sinkType: "" });
const applied = ref({ keyword: "", sinkType: "" });
const SEARCH: ReTableSearchConfig = {
  title: "搜索编排",
  showRefreshBtn: false,
  filters: [
    { key: "keyword", label: "关键字", type: "input", placeholder: "编排标识" },
    { key: "sinkType", label: "Sink", type: "input", placeholder: "Sink 类型，如 jdbc" },
  ],
};
const visibleRows = computed(() => pipelines.value.filter((row) => {
  const kw = applied.value.keyword.trim().toLowerCase();
  const sinkKw = applied.value.sinkType.trim().toLowerCase();
  if (kw && !row.id.toLowerCase().includes(kw)) return false;
  if (sinkKw && !sinkText(row.dsl).toLowerCase().includes(sinkKw)) return false;
  return true;
}));
function applySearch(): void {
  applied.value = {
    keyword: String(searchModel.value.keyword ?? ""),
    sinkType: String(searchModel.value.sinkType ?? ""),
  };
}
function resetSearch(): void {
  searchModel.value = { keyword: "", sinkType: "" };
  applied.value = { keyword: "", sinkType: "" };
}
const searchActive = computed(() => Boolean(applied.value.keyword.trim() || applied.value.sinkType.trim()));

/** 顶部摘要：编排数 / Sink 类型 / 可用处理段 / 绑定服务 / 累计投递 */
const summary = computed(() => {
  const sinkTypes = new Set<string>();
  pipelines.value.forEach((row) => {
    sinkText(row.dsl).split(" / ").forEach((type) => {
      const text = type.trim();
      if (text && text !== "—") sinkTypes.add(text);
    });
  });
  return {
    total: pipelines.value.length,
    sinkTypes: sinkTypes.size,
    stages: stages.value.length,
    stageAvailable: stages.value.filter((stage) => stage.available !== false).length,
    bound: pipelines.value.filter((row) => boundServices(row.id).length > 0).length,
    delivered: pipelines.value.reduce((acc, row) => acc + (row.count ?? 0), 0),
  };
});
const columns: ReTableColumn[] = [
  { prop: "id", label: "编排", minWidth: 180, showOverflowTooltip: true },
  { prop: "stages", label: "处理段", minWidth: 300, slot: "stages" },
  { prop: "dsl", label: "Sink", minWidth: 180, slot: "sinks" },
  { prop: "count", label: "累计投递", width: 110, align: "right", sortable: true },
  { prop: "gmtModified", label: "修改时间（可排序）", width: 170, slot: "gmtModified", sortable: true },
  { prop: "action", label: "操作", width: 180, slot: "action", fixed: "right" },
];

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

function stageText(dsl?: string): string {
  try {
    const parsed = readPipelineStages(JSON.parse(dsl ?? ""));
    return PIPELINE_STAGES
      .filter((stage) => (parsed[stage] ?? []).length)
      .map((stage) => `${STAGE_LABELS[stage]} ${(parsed[stage] ?? []).map((item) => item.type).join("/")}`)
      .join(" · ");
  } catch { return "—"; }
}
function sinkText(dsl?: string): string {
  try { return readPipelineSinks(JSON.parse(dsl ?? "")).map((sink) => sink.type).filter(Boolean).join(" / "); } catch { return "—"; }
}

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    const results = await Promise.allSettled([api.listPipelines(), api.listSinks(), api.listStages(), api.listServices()]);
    if (results[0].status === "fulfilled") pipelines.value = results[0].value;
    if (results[1].status === "fulfilled") sinks.value = results[1].value;
    if (results[2].status === "fulfilled") stages.value = results[2].value;
    if (results[3].status === "fulfilled") services.value = results[3].value;
    const failed = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
    loadError.value = failed.length
      ? `管线/数据源读取失败：${failed.map((result) => errorText(result.reason)).filter((text, index, list) => list.indexOf(text) === index).join("；")}`
      : "";
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

async function savePipeline(id: string, dsl: string, overwrite: boolean): Promise<void> {
  if (saving.value) return;
  if (overwrite) {
    try { await message.confirm(`平台配置「${id}」已存在，是否覆盖？`, "覆盖配置", "覆盖保存"); } catch { return; }
  }
  saving.value = true;
  try {
    await api.savePipeline(id, dsl);
    editor.value?.close();
    msgSuccess(`编排「${id}」已保存`);
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { saving.value = false; }
}

async function remove(row: DatalakePipeline): Promise<void> {
  if (deletingId.value || saving.value) return;
  const usedBy = services.value.filter((service) => service.pipelineId === row.id);
  const usedText = usedBy.length
    ? `当前被 ${usedBy.length} 个服务引用（${usedBy.slice(0, 3).map((service) => service.name || service.id).join("、")}${usedBy.length > 3 ? " 等" : ""}），删除后这些服务将失去投递目标。`
    : "当前没有服务引用这条管线。";
  try { await message.confirm(`删除编排「${row.id}」？${usedText}`, "删除编排", "删除"); } catch { return; }
  deletingId.value = row.id;
  try {
    await api.deletePipeline(row.id);
    msgSuccess("编排已删除");
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { deletingId.value = ""; }
}

function exportPipelines(): void {
  const rows = visibleRows.value.length ? visibleRows.value : pipelines.value;
  if (!rows.length) { msgError("暂无可导出的编排"); return; }
  const payload = { exportedAt: new Date().toISOString(), source: "/v2/datalake/pipelines", count: rows.length, pipelines: rows.map((row) => ({ id: row.id, dsl: row.dsl })) };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `datalake-pipelines-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  msgSuccess(`已导出 ${rows.length} 条编排`);
}

function importEntry(value: unknown): value is { id: string; dsl: string } {
  if (!value || typeof value !== "object") return false;
  const item = value as { id?: unknown; dsl?: unknown };
  return typeof item.id === "string" && !!item.id.trim() && typeof item.dsl === "string" && !!item.dsl.trim();
}

async function importFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || importing.value) return;
  let entries: Array<{ id: string; dsl: string }>;
  try {
    const parsed: unknown = JSON.parse(await file.text());
    const list: unknown = Array.isArray(parsed) ? parsed : (parsed as { pipelines?: unknown } | null)?.pipelines;
    if (!Array.isArray(list) || !list.length || !list.every(importEntry)) throw new Error("文件需包含编排数组，每条必须有非空 id、dsl；请使用导出文件的结构。");
    entries = list;
  } catch (error) { msgError(errorText(error)); return; }
  const overlap = entries.filter((entry) => pipelines.value.some((row) => row.id === entry.id.trim())).length;
  try { await message.confirm(`将导入 ${entries.length} 条编排${overlap ? `，其中 ${overlap} 条同名会被覆盖` : ""}。是否继续？`, "导入编排", "导入"); } catch { return; }
  importing.value = true;
  let success = 0;
  const failures: string[] = [];
  for (const item of entries) {
    try { await api.savePipeline(item.id.trim(), item.dsl); success += 1; }
    catch (error) { failures.push(`${item.id}：${errorText(error)}`); }
  }
  importing.value = false;
  await load();
  if (failures.length) msgError(`导入成功 ${success} 条，失败 ${failures.length} 条：${failures.slice(0, 2).join("；")}`);
  else msgSuccess(`已导入 ${success} 条编排`);
}

async function loadVersions(pipelineId: string): Promise<void> {
  if (versionsByPipeline.value[pipelineId]) return;
  try {
    versionsByPipeline.value = { ...versionsByPipeline.value, [pipelineId]: await api.deltaConfigVersions(pipelineId) };
  } catch {
    versionsByPipeline.value = { ...versionsByPipeline.value, [pipelineId]: [] };
  }
}
function toggleVersions(pipelineId: string): void {
  const next = !versionOpen.value[pipelineId];
  versionOpen.value = { ...versionOpen.value, [pipelineId]: next };
  if (next) void loadVersions(pipelineId);
}

async function rollbackPipeline(row: DatalakePipeline, version: DeltaConfigRow): Promise<void> {
  if (saving.value) return;
  const content = version.content ?? "";
  if (!content.trim()) { msgError("该版本无配置内容，无法回滚"); return; }
  try { await message.confirm(`回滚编排「${row.id}」到 v${version.version}？当前配置会先另存一版（新版本在上）。`, "回滚编排", "回滚"); } catch { return; }
  saving.value = true;
  try {
    await api.savePipeline(row.id, content);
    msgSuccess(`已回滚编排「${row.id}」到 v${version.version}（当前为新版本）`);
    versionsByPipeline.value = { ...versionsByPipeline.value, [row.id]: [] } as Record<string, DeltaConfigRow[]>;
    delete versionsByPipeline.value[row.id];
    await load();
    void loadVersions(row.id);
  } catch (error) { msgError(errorText(error)); }
  finally { saving.value = false; }
}

onMounted(() => { void load(); });
onActivated(() => { void load(); });
</script>

<template>
  <div class="dl-pipe data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot is-live" />
          Pipeline Studio · 处理段 + Sink 编排
        </span>
        <h2 class="dl-hero__title">编排 <em>管理</em></h2>
        <p class="dl-hero__sub">每条编排 = 处理段（过滤 / 解析 / 清洗 / 标准化）+ Sink。展开行可查看编排图与配置版本并一键回滚，支持 JSON 导入导出。</p>
        <div class="dl-hero__meta">
          <span class="dl-pill dl-pill--brand"><i />{{ summary.total }} 条编排</span>
          <span class="dl-pill dl-pill--muted">{{ summary.sinkTypes }} 种 Sink · {{ summary.bound }} 条已绑定服务</span>
          <span class="dl-pill dl-pill--muted">命中 {{ visibleRows.length }} 条</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" icon="Refresh" tip="刷新编排" show-text :loading="loading" @click="load">刷新</ReButton>
          <ReButton size="small" icon="Upload" tip="导入编排文件" show-text :loading="importing" @click="importInput?.click()">导入</ReButton>
          <ReButton size="small" icon="Download" tip="导出当前筛选编排" show-text @click="exportPipelines">导出</ReButton>
          <input ref="importInput" type="file" accept=".json,application/json" aria-label="选择编排导入文件" style="display: none" @change="importFile" />
          <ReButton size="small" type="primary" icon="Plus" tip="新建编排" show-text @click="editor?.open()">新建编排</ReButton>
        </div>
        <div class="dl-hero__metrics">
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">累计投递</span>
            <span class="dl-hero-stat__value is-brand">{{ summary.delivered }}</span>
            <span class="dl-hero-stat__hint">StatisticSink 计数</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">可用处理段</span>
            <span class="dl-hero-stat__value">{{ summary.stageAvailable }}<small>/ {{ summary.stages }}</small></span>
            <span class="dl-hero-stat__hint">未装配实现的段置灰</span>
          </div>
        </div>
      </div>
    </section>

    <div class="dl-pipe-body">
      <div class="dl-card dl-pipe-card">
        <div v-if="bootstrapped && loadError" class="dl-empty dl-pipe-inline-empty">
          <span class="dl-empty__icon" aria-hidden="true">!</span>
          <h3 class="dl-empty__title">编排列表暂时不可用</h3>
          <p class="dl-empty__desc">{{ loadError }}</p>
          <ReButton size="small" type="primary" icon="Refresh" show-text @click="load">重试</ReButton>
        </div>
        <div v-else-if="!bootstrapped" class="dl-pipe-skeleton" role="status" aria-busy="true" aria-label="编排加载中">
          <div class="dl-skel dl-pipe-skel-row dl-pipe-skel-row--head"></div>
          <div class="dl-skel dl-pipe-skel-row"></div><div class="dl-skel dl-pipe-skel-row"></div><div class="dl-skel dl-pipe-skel-row"></div><div class="dl-skel dl-pipe-skel-row"></div>
        </div>
        <ReTable
          v-if="bootstrapped && !loadError"
          class="dl-pipe-table"
          table-id="datalake-pipelines"
          :loading="loading"
          :layout-table="{ fill: true }"
          :data="visibleRows"
          :columns="columns"
          :pagination="false"
          :search="SEARCH"
          v-model:search-model="searchModel"
          row-key="id"
          expandable
          stripe
          @search="applySearch"
          @search-reset="resetSearch"
          @refresh="load"
        >
          <template #toolbar>
            <ReButton icon="Plus" type="primary" layout="square" tip="新建编排" @click="editor?.open()" />
            <span class="dl-pipe-hint">命中 {{ visibleRows.length }} / {{ pipelines.length }} 条编排</span>
          </template>
          <template #expand="{ row }">
            <div class="dl-pipe-graph">
              <DlFlowGraph :data="buildPipelineGraph((row as unknown as DatalakePipeline).dsl)" :node-types="dlNodeTypes" height="220px" />
            </div>
            <div class="dl-pipe-meta">
              <span>绑定服务 {{ boundServices((row as unknown as DatalakePipeline).id).length }} 个<span v-if="boundServices((row as unknown as DatalakePipeline).id).length">：{{ boundServices((row as unknown as DatalakePipeline).id).slice(0, 3).map((s: DlService) => s.name || s.id).join("、") }}{{ boundServices((row as unknown as DatalakePipeline).id).length > 3 ? " 等" : "" }}</span></span>
              <ReButton size="small" icon="Clock" tip="配置版本与回滚" show-text @click="toggleVersions((row as unknown as DatalakePipeline).id)">{{ versionOpen[(row as unknown as DatalakePipeline).id] ? "收起版本" : "查看版本" }}</ReButton>
            </div>
            <div v-if="versionOpen[(row as unknown as DatalakePipeline).id]" class="dl-pipe-versions">
              <ElEmpty v-if="!(versionsByPipeline[(row as unknown as DatalakePipeline).id]?.length)" description="暂无配置版本（保存后自动追加一版）" :image-size="56" />
              <div v-for="version in [...(versionsByPipeline[(row as unknown as DatalakePipeline).id] ?? [])].reverse()" :key="version.version" class="dl-pipe-version">
                <span>v{{ version.version }}<ReTime v-if="version.createdAt" :value="version.createdAt" relative /></span>
                <span class="dl-pipe-version-op">{{ version.operator || "—" }}</span>
                <ReButton size="small" icon="RefreshLeft" tip="回滚到此版本" show-text :loading="saving" @click="rollbackPipeline(row as unknown as DatalakePipeline, version)">回滚</ReButton>
              </div>
            </div>
          </template>
          <template #stages="{ row }"><span>{{ stageText((row as unknown as DatalakePipeline).dsl) }}</span></template>
          <template #sinks="{ row }"><span>{{ sinkText((row as unknown as DatalakePipeline).dsl) }}</span></template>
          <template #gmtModified="{ row }">
            <ReTime v-if="(row as unknown as DatalakePipeline).gmtModified" :value="(row as unknown as DatalakePipeline).gmtModified" relative />
            <span v-else>—</span>
          </template>
          <template #action="{ row }">
            <span class="dl-pipe-ops">
              <ReButton layout="square" icon="Edit" tip="编辑编排" aria-label="编辑编排" :loading="saving" :disabled="!!deletingId" @click="editor?.open(row as unknown as DatalakePipeline)" />
              <ReButton layout="square" icon="CopyDocument" tip="克隆编排" aria-label="克隆编排" :disabled="saving || !!deletingId" @click="editor?.open(row as unknown as DatalakePipeline, true)" />
              <ReButton layout="square" type="danger" icon="Delete" tip="删除编排" aria-label="删除编排" :loading="deletingId === (row as unknown as DatalakePipeline).id" :disabled="saving || (!!deletingId && deletingId !== (row as unknown as DatalakePipeline).id)" @click="remove(row as unknown as DatalakePipeline)" />
            </span>
          </template>
          <template #empty>
            <ReEmpty v-if="!loading" layout="modern" :description="searchActive ? '没有匹配的编排' : '还没有编排'">
              <ReButton v-if="!searchActive" show-text icon="Plus" type="primary" @click="editor?.open()">新建编排</ReButton>
              <ReButton v-else show-text icon="RefreshLeft" @click="resetSearch">清空筛选条件</ReButton>
            </ReEmpty>
          </template>
        </ReTable>
      </div>
    </div>

    <PipelineEditor ref="editor" :sinks="sinks" :stages="stages" :pipelines="pipelines" :saving="saving" @save="savePipeline" />
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-pipe { height: 100%; min-height: 0; overflow: auto; }
.dl-pipe-body { flex: 1 1 auto; min-height: 400px; display: flex; flex-direction: column; }
.dl-pipe-card { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dl-pipe-inline-empty { border: none; margin: 16px; }
.dl-pipe-table { flex: 1 1 auto; min-height: 0; }
.dl-pipe-skeleton { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.dl-pipe-skel-row { height: 38px; border-radius: var(--radius-md); }
.dl-pipe-skel-row--head { height: 28px; opacity: 0.75; }
.dl-pipe-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dl-pipe-graph { padding: var(--space-3); background: var(--bg-fill); overflow-x: auto; border-bottom: 1px solid var(--border-subtle); }
.dl-pipe-ops { display: flex; gap: var(--space-2); justify-content: flex-end; flex-wrap: nowrap; }
.dl-pipe-ops :deep(.el-button + .el-button) { margin-left: 0; }
.dl-pipe-meta { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) var(--space-3); font-size: var(--font-size-small); color: var(--text-secondary); }
.dl-pipe-versions { display: flex; flex-direction: column; gap: var(--space-2); padding: 0 var(--space-3) var(--space-3); }
.dl-pipe-version { display: flex; align-items: center; gap: var(--space-3); padding: 7px 10px; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); background: var(--bg-container); font-size: var(--font-size-small); }
.dl-pipe-version-op { color: var(--text-tertiary); margin-right: auto; }
</style>
