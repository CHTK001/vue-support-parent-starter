<script setup lang="ts">
import { onActivated, onMounted, ref } from "vue";
import { ElButton, ElEmpty, ElTable, ElTableColumn, ElTag } from "element-plus";
import { Delete, Edit, Plus } from "@element-plus/icons-vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReFlowGraph from "@repo/ui/re-flow-graph";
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
const saving = ref(false);
const loadError = ref("");
const editor = ref<InstanceType<typeof PipelineEditor> | null>(null);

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
    loadError.value = "";
  } catch (error) {
    loadError.value = errorText(error);
  } finally {
    loading.value = false;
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
  try { await message.confirm(`删除编排「${row.id}」？绑定该管线的服务会失去投递目标。`, "删除编排", "删除"); } catch { return; }
  try {
    await api.deletePipeline(row.id);
    msgSuccess("编排已删除");
    await load();
  } catch (error) { msgError(errorText(error)); }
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
        <ElEmpty v-if="loadError" :description="loadError" :image-size="80"><ElButton @click="load">重试</ElButton></ElEmpty>
        <ElTable v-else :data="pipelines" class="dl-pipe-table" height="100%" row-key="id">
      <ElTableColumn type="expand" width="48">
        <template #default="{ row }">
          <div class="dl-pipe-graph">
            <ReFlowGraph engine="svg" :data="buildPipelineGraph(row.dsl)" :node-types="dlNodeTypes" :editable="false" :show-toolbar="false" :show-minimap="false" :zoom="false" height="220px" />
          </div>
        </template>
      </ElTableColumn>
      <ElTableColumn prop="id" label="编排" min-width="180" show-overflow-tooltip />
      <ElTableColumn label="处理段" min-width="300" show-overflow-tooltip><template #default="{ row }">{{ stageText(row.dsl) }}</template></ElTableColumn>
      <ElTableColumn label="Sink" min-width="180" show-overflow-tooltip><template #default="{ row }">{{ sinkText(row.dsl) }}</template></ElTableColumn>
      <ElTableColumn label="累计投递" width="110" align="right"><template #default="{ row }">{{ row.count ?? 0 }}</template></ElTableColumn>
      <ElTableColumn label="修改时间" width="170"><template #default="{ row }"><ReTime :value="row.gmtModified" relative v-if="row.gmtModified" /><span v-else>—</span></template></ElTableColumn>
      <ElTableColumn label="操作" width="210" align="right"><template #default="{ row }">
        <div class="dl-pipe-ops">
          <ElButton size="small" :icon="Edit" :loading="saving" @click="editor?.open(row as DatalakePipeline)">编辑</ElButton>
          <ElButton size="small" type="danger" plain :icon="Delete" @click="remove(row as DatalakePipeline)">删除</ElButton>
        </div>
      </template></ElTableColumn>
      <template #empty><ElEmpty description="还没有编排" :image-size="72"><ElButton type="primary" :icon="Plus" @click="editor?.open()">新建编排</ElButton></ElEmpty></template>
    </ElTable>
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
.dl-pipe-graph { padding: var(--space-3); background: var(--bg-fill); }
.dl-pipe-ops { display: flex; gap: var(--space-2); justify-content: flex-end; flex-wrap: nowrap; }
.dl-pipe-ops :deep(.el-button + .el-button) { margin-left: 0; }
</style>
