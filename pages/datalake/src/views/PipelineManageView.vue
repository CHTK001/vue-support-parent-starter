<script setup lang="ts">
import { computed, onActivated, onMounted, ref } from "vue";
import { Delete, Edit, Plus } from "@element-plus/icons-vue";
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
import type { DatalakePipeline, DatalakeSink, DatalakeStage } from "../types/datalake";

defineOptions({ name: "DatalakePipelineManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");

const pipelines = ref<DatalakePipeline[]>([]);
const sinks = ref<DatalakeSink[]>([]);
const stages = ref<DatalakeStage[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const saving = ref(false);
const deletingId = ref("");
const loadError = ref("");
const editor = ref<InstanceType<typeof PipelineEditor> | null>(null);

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
const columns: ReTableColumn[] = [
  { prop: "id", label: "编排", minWidth: 180, showOverflowTooltip: true },
  { prop: "stages", label: "处理段", minWidth: 300, slot: "stages" },
  { prop: "dsl", label: "Sink", minWidth: 180, slot: "sinks" },
  { prop: "count", label: "累计投递", width: 110, align: "right", sortable: true },
  { prop: "gmtModified", label: "修改时间", width: 170, slot: "gmtModified" },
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
    const results = await Promise.allSettled([api.listPipelines(), api.listSinks(), api.listStages()]);
    if (results[0].status === "fulfilled") pipelines.value = results[0].value;
    if (results[1].status === "fulfilled") sinks.value = results[1].value;
    if (results[2].status === "fulfilled") stages.value = results[2].value;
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
  try { await message.confirm(`删除编排「${row.id}」？绑定该管线的服务会失去投递目标。`, "删除编排", "删除"); } catch { return; }
  deletingId.value = row.id;
  try {
    await api.deletePipeline(row.id);
    msgSuccess("编排已删除");
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { deletingId.value = ""; }
}

onMounted(() => { void load(); });
onActivated(() => { void load(); });
</script>

<template>
  <div class="dl-pipe data-workspace data-console" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">编排管理<small>每条编排 = 处理段（过滤/解析/清洗/标准化）+ Sink</small></span>
      <div class="workspace-tools__actions">
        <ReButton size="small" icon="Refresh" tip="刷新编排" show-text :loading="loading" @click="load">刷新</ReButton>
        <ReButton size="small" type="primary" icon="Plus" tip="新建编排" show-text @click="editor?.open()">新建编排</ReButton>
      </div>
    </div>

    <div class="dl-pipe-body">
      <div class="dl-pipe-card">
        <div v-if="bootstrapped && loadError" class="dl-pipe-failed">
          <ElEmpty description="编排列表暂时不可用" :image-size="80">
            <p class="dl-pipe-failed-reason">{{ loadError }}</p>
            <ElButton @click="load">重试</ElButton>
          </ElEmpty>
        </div>
        <div v-else-if="!bootstrapped" class="dl-pipe-skeleton" role="status" aria-busy="true" aria-label="编排加载中">
          <div class="dl-pipe-skel-row dl-pipe-skel-row--head"></div>
          <div class="dl-pipe-skel-row"></div><div class="dl-pipe-skel-row"></div><div class="dl-pipe-skel-row"></div><div class="dl-pipe-skel-row"></div>
        </div>
        <ReTable
          v-if="bootstrapped"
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

<style scoped>
.dl-pipe { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; color: var(--text-primary); }
.dl-pipe-body { flex: 1; min-height: 0; padding: var(--space-4); display: flex; flex-direction: column; }
.dl-pipe-card { flex: 1; min-height: 0; display: flex; flex-direction: column; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); overflow: hidden; }
.dl-pipe-table { flex: 1; min-height: 0; }
.dl-pipe-skeleton { padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-2); }
.dl-pipe-skel-row { height: 36px; border-radius: var(--radius-md); background: var(--bg-fill); animation: dl-pipe-pulse 1.1s ease-in-out infinite; }
.dl-pipe-skel-row--head { height: 28px; opacity: .72; }
@keyframes dl-pipe-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dl-pipe-skel-row { animation: none; } }
.dl-pipe-hint { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-pipe-failed { flex: 1; display: grid; place-items: center; padding: var(--space-4); }
.dl-pipe-failed-reason { margin: var(--space-2) auto var(--space-3); max-width: 560px; color: var(--text-secondary); font-size: var(--font-size-small); overflow-wrap: anywhere; }
.dl-pipe-graph { padding: var(--space-3); background: var(--bg-fill); overflow-x: auto; }
.dl-pipe-ops { display: flex; gap: var(--space-2); justify-content: flex-end; flex-wrap: nowrap; }
.dl-pipe-ops :deep(.el-button + .el-button) { margin-left: 0; }
</style>
<style src="@repo/theme/styles/data-workspace.css"></style>
