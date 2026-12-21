<script setup lang="ts">
/**
 * 编排管理（`/datalake/pipelines`）· 现代化卡片式编排库。
 *
 * 每条编排渲染为一张卡：处理段流水线（段 → Sink）+ 累计投递 + 绑定服务，
 * 展开后查看编排图与配置版本（可回滚）；支持关键字 / Sink / 排序、导入导出与编辑 / 克隆 / 删除。
 */
import { computed, onActivated, onMounted, ref } from "vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import DlFlowGraph from "../components/DlFlowGraph.vue";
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
/** 展开的编排（一次只展开一条，保持列表紧凑） */
const expandedId = ref("");
/** 展开时缓存的配置版本（行打开时按需拉一次，不预拉全部管线） */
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
const sortKey = ref<"default" | "count" | "modified">("default");

const visibleRows = computed(() => {
  const kw = applied.value.keyword.trim().toLowerCase();
  const sinkKw = applied.value.sinkType.trim().toLowerCase();
  const list = pipelines.value.filter((row) => {
    if (kw && !row.id.toLowerCase().includes(kw)) return false;
    if (sinkKw && !sinkList(row.dsl).some((type) => type.toLowerCase().includes(sinkKw))) return false;
    return true;
  });
  const stamp = (value?: number | string | null): number => {
    if (value == null) return 0;
    const num = typeof value === "number" ? value : Date.parse(value);
    return Number.isFinite(num) ? num : 0;
  };
  if (sortKey.value === "count") return [...list].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  if (sortKey.value === "modified") return [...list].sort((a, b) => stamp(b.gmtModified) - stamp(a.gmtModified));
  return list;
});
/** Sink 下拉候选：来自已装配的 Sink 清单，去重排序。 */
const sinkOptions = computed(() => [...new Set(sinks.value.map((sink) => sink.type).filter(Boolean))].sort());
function applySearch(): void {
  applied.value = {
    keyword: String(searchModel.value.keyword ?? ""),
    sinkType: String(searchModel.value.sinkType ?? ""),
  };
  // 已展开项仍按 id 保持，不因筛选被清空
}
function resetSearch(): void {
  searchModel.value = { keyword: "", sinkType: "" };
  applied.value = { keyword: "", sinkType: "" };
  sortKey.value = "default";
}
const searchActive = computed(() => Boolean(applied.value.keyword.trim() || applied.value.sinkType.trim() || sortKey.value !== "default"));

/** 顶部摘要：编排数 / Sink 类型 / 可用处理段 / 绑定服务 / 累计投递 */
const summary = computed(() => {
  const sinkTypes = new Set<string>();
  pipelines.value.forEach((row) => sinkList(row.dsl).forEach((type) => sinkTypes.add(type)));
  return {
    total: pipelines.value.length,
    sinkTypes: sinkTypes.size,
    stages: stages.value.length,
    stageAvailable: stages.value.filter((stage) => stage.available !== false).length,
    bound: pipelines.value.filter((row) => boundServices(row.id).length > 0).length,
    delivered: pipelines.value.reduce((acc, row) => acc + (row.count ?? 0), 0),
  };
});

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

/** 处理段分组（按 PIPELINE_STAGES 顺序，只返回已配置的段）。 */
function stageGroups(dsl?: string): Array<{ label: string; types: string[] }> {
  try {
    const parsed = readPipelineStages(JSON.parse(dsl ?? ""));
    return PIPELINE_STAGES
      .filter((stage) => (parsed[stage] ?? []).length)
      .map((stage) => ({
        label: STAGE_LABELS[stage] ?? stage,
        types: (parsed[stage] ?? []).map((item) => item.type).filter(Boolean),
      }));
  } catch {
    return [];
  }
}
/** Sink 类型列表。 */
function sinkList(dsl?: string): string[] {
  try {
    return readPipelineSinks(JSON.parse(dsl ?? "")).map((sink) => sink.type).filter(Boolean);
  } catch {
    return [];
  }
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
    if (expandedId.value === row.id) expandedId.value = "";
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
/** 展开/收起编排详情（展开时按需拉版本列表）。 */
function toggleExpand(pipelineId: string): void {
  const next = expandedId.value === pipelineId ? "" : pipelineId;
  expandedId.value = next;
  if (next && versionOpen.value[next]) void loadVersions(next);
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
    const next = { ...versionsByPipeline.value };
    delete next[row.id];
    versionsByPipeline.value = next;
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
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot is-live" />
          Pipeline Studio · 处理段 + Sink 编排
        </span>
        <h2 class="dl-hero__title">编排 <em>管理</em></h2>
        <p class="dl-hero__sub">每条编排 = 处理段（过滤 / 解析 / 清洗 / 标准化）+ Sink。展开卡片可查看编排图与配置版本并一键回滚，支持 JSON 导入导出。</p>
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

    <!-- 工具条 -->
    <section class="dl-pipe-bar" aria-label="编排筛选">
      <label class="dl-input dl-pipe-search">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg>
        <input v-model="searchModel.keyword" placeholder="搜编排标识，如 orders-pipeline" aria-label="搜索编排" @keyup.enter="applySearch" />
      </label>
      <span class="dl-select-wrap dl-pipe-select">
        <select v-model="searchModel.sinkType" aria-label="按 Sink 类型筛选">
          <option value="">全部 Sink</option>
          <option v-for="type in sinkOptions" :key="type" :value="type">{{ type }}</option>
        </select>
      </span>
      <ReButton size="small" type="primary" icon="Search" tip="筛选编排" show-text @click="applySearch">筛选</ReButton>
      <ReButton v-if="searchActive" size="small" layout="square" icon="RefreshLeft" tip="清空筛选条件" aria-label="清空筛选条件" @click="resetSearch" />
      <span class="dl-card__spacer" />
      <span class="dl-pipe-hint" role="status">命中 {{ visibleRows.length }} / {{ pipelines.length }} 条编排</span>
      <label class="dl-pipe-sort">排序
        <span class="dl-select-wrap">
          <select v-model="sortKey" aria-label="编排排序">
            <option value="default">默认顺序</option>
            <option value="count">累计投递</option>
            <option value="modified">最近修改</option>
          </select>
        </span>
      </label>
    </section>

    <!-- 内容 -->
    <div class="dl-pipe-body">
      <div v-if="bootstrapped && loadError" class="dl-empty dl-pipe-inline-empty">
        <span class="dl-empty__icon" aria-hidden="true">!</span>
        <h3 class="dl-empty__title">编排列表暂时不可用</h3>
        <p class="dl-empty__desc">{{ loadError }}</p>
        <ReButton size="small" type="primary" icon="Refresh" show-text @click="load">重试</ReButton>
      </div>
      <div v-else-if="!bootstrapped" class="dl-pipe-skeleton" role="status" aria-busy="true" aria-label="编排加载中">
        <div class="dl-skel dl-pipe-skel-row dl-pipe-skel-row--head"></div>
        <div class="dl-skel dl-pipe-skel-row"></div>
        <div class="dl-skel dl-pipe-skel-row"></div>
        <div class="dl-skel dl-pipe-skel-row"></div>
      </div>
      <div v-else-if="!visibleRows.length && !loading" class="dl-empty dl-pipe-inline-empty">
        <span class="dl-empty__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7" height="6" rx="1.5" /><rect x="14" y="4" width="7" height="6" rx="1.5" /><rect x="3" y="14" width="7" height="6" rx="1.5" /><rect x="14" y="14" width="7" height="6" rx="1.5" /><path d="M10 7h4M10 17h4" /></svg>
        </span>
        <h3 class="dl-empty__title">{{ searchActive ? "没有匹配的编排" : "还没有编排" }}</h3>
        <p class="dl-empty__desc">{{ searchActive ? "当前关键字、Sink 或排序条件下没有匹配项，可清空筛选后重试。" : "编排把处理段与 Sink 串成一条数据加工链路，服务绑定编排后即可按它投递。" }}</p>
        <div class="dl-empty__actions">
          <ReButton v-if="!searchActive" show-text icon="Plus" type="primary" @click="editor?.open()">新建编排</ReButton>
          <ReButton v-else show-text icon="RefreshLeft" @click="resetSearch">清空筛选条件</ReButton>
        </div>
      </div>

      <div v-else class="dl-pipe-list" :class="{ 'is-loading': loading }">
        <article
          v-for="(row, index) in visibleRows"
          :key="row.id"
          class="dl-pipe-item"
          :class="{ 'is-open': expandedId === row.id }"
        >
          <header class="dl-pipe-item__head">
            <span class="dl-pipe-item__index" aria-hidden="true">{{ String(index + 1).padStart(2, "0") }}</span>
            <div class="dl-pipe-item__id">
              <button type="button" class="dl-pipe-item__name" :title="`展开/收起 ${row.id} 的详情`" @click="toggleExpand(row.id)">{{ row.id }}</button>
              <div class="dl-pipe-item__meta">
                <span><ReTime v-if="row.gmtModified" :value="row.gmtModified" relative /><template v-else>—</template> 修改</span>
                <span class="dl-pipe-item__dot" aria-hidden="true">·</span>
                <span>累计投递 <b>{{ row.count ?? 0 }}</b></span>
                <span class="dl-pipe-item__dot" aria-hidden="true">·</span>
                <span>绑定服务 <b>{{ boundServices(row.id).length }}</b></span>
              </div>
            </div>

            <div class="dl-pipe-flow" aria-label="处理链路">
              <template v-if="stageGroups(row.dsl).length">
                <template v-for="(group, groupIndex) in stageGroups(row.dsl)" :key="`${row.id}-${group.label}-${groupIndex}`">
                  <span class="dl-pipe-stage">
                    <em>{{ group.label }}</em>
                    <span class="dl-pipe-stage__types">
                      <b v-for="type in group.types" :key="type">{{ type }}</b>
                    </span>
                  </span>
                  <span class="dl-pipe-arrow" aria-hidden="true">→</span>
                </template>
              </template>
              <span v-else class="dl-pipe-stage is-pass"><em>直通</em><span class="dl-pipe-stage__types"><b>无处理段</b></span></span>
              <span class="dl-pipe-arrow" aria-hidden="true">→</span>
              <template v-if="sinkList(row.dsl).length">
                <span v-for="type in sinkList(row.dsl)" :key="`${row.id}-sink-${type}`" class="dl-pipe-sink">{{ type }}</span>
              </template>
              <span v-else class="dl-pipe-sink is-missing">未配置 Sink</span>
            </div>

            <div class="dl-pipe-item__ops">
              <ReButton
                layout="square"
                :icon="expandedId === row.id ? 'ArrowUp' : 'ArrowDown'"
                :tip="expandedId === row.id ? '收起编排详情' : '展开编排详情（编排图与版本）'"
                :aria-label="expandedId === row.id ? '收起编排详情' : '展开编排详情'"
                :aria-expanded="expandedId === row.id"
                @click="toggleExpand(row.id)"
              />
              <ReButton layout="square" icon="Edit" tip="编辑编排" aria-label="编辑编排" :loading="saving" :disabled="!!deletingId" @click="editor?.open(row)" />
              <ReButton layout="square" icon="CopyDocument" tip="克隆编排" aria-label="克隆编排" :disabled="saving || !!deletingId" @click="editor?.open(row, true)" />
              <ReButton layout="square" type="danger" icon="Delete" tip="删除编排" aria-label="删除编排" :loading="deletingId === row.id" :disabled="saving || (!!deletingId && deletingId !== row.id)" @click="remove(row)" />
            </div>
          </header>

          <!-- 展开区：编排图 + 绑定服务 + 配置版本 -->
          <div v-if="expandedId === row.id" class="dl-pipe-item__detail">
            <div class="dl-pipe-graph">
              <DlFlowGraph :data="buildPipelineGraph(row.dsl)" :node-types="dlNodeTypes" height="220px" />
            </div>
            <div class="dl-pipe-detail__bar">
              <div class="dl-pipe-bound">
                <span class="dl-pipe-bound__label">绑定服务</span>
                <template v-if="boundServices(row.id).length">
                  <span v-for="service in boundServices(row.id)" :key="service.id" class="dl-pipe-service">
                    <i aria-hidden="true">{{ (service.name || service.id).slice(0, 1).toUpperCase() }}</i>
                    {{ service.name || service.id }}
                  </span>
                </template>
                <span v-else class="dl-pipe-bound__none">暂无服务绑定这条编排</span>
              </div>
              <span class="dl-card__spacer" />
              <ReButton size="small" icon="Clock" tip="配置版本与回滚" show-text @click="toggleVersions(row.id)">
                {{ versionOpen[row.id] ? "收起版本" : `配置版本${versionsByPipeline[row.id] ? `（${versionsByPipeline[row.id].length}）` : ""}` }}
              </ReButton>
            </div>
            <div v-if="versionOpen[row.id]" class="dl-pipe-versions">
              <p v-if="!versionsByPipeline[row.id]" class="dl-pipe-verempty">正在加载配置版本…</p>
              <p v-else-if="!versionsByPipeline[row.id].length" class="dl-pipe-verempty">暂无配置版本（保存后自动追加一版）</p>
              <div
                v-for="version in [...(versionsByPipeline[row.id] ?? [])].reverse()"
                :key="version.version"
                class="dl-pipe-ver"
              >
                <span class="dl-pipe-ver__badge">v{{ version.version }}</span>
                <span class="dl-pipe-ver__time"><ReTime v-if="version.createdAt" :value="version.createdAt" relative /><template v-else>—</template></span>
                <span class="dl-pipe-ver__op">操作人 {{ version.operator || "—" }}</span>
                <span class="dl-card__spacer" />
                <ReButton size="small" icon="RefreshLeft" tip="回滚到此版本" show-text :loading="saving" @click="rollbackPipeline(row, version)">回滚</ReButton>
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>

    <PipelineEditor ref="editor" :sinks="sinks" :stages="stages" :pipelines="pipelines" :saving="saving" @save="savePipeline" />
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
 .dl-pipe { height: 100%; min-height: 0; overflow: hidden; }

/* 工具条 */
.dl-pipe-bar { display: flex; align-items: center; gap: var(--dl-space-2) var(--dl-space-3); flex: 0 0 auto; flex-wrap: wrap; padding: var(--dl-space-2) 0; }
.dl-pipe-search { flex: 1 1 220px; max-width: 330px; height: 34px; }
.dl-pipe-select select { min-width: 150px; height: 34px; }
.dl-pipe-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dl-pipe-sort { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-tertiary); white-space: nowrap; }
.dl-pipe-sort select { height: 34px; }

/* 列表 */
.dl-pipe-body { display: flex; flex: 1 1 0; min-height: 0; flex-direction: column; overflow: hidden; }
.dl-pipe-inline-empty { border-style: dashed; }
.dl-pipe-skeleton { display: flex; flex: 1 1 auto; min-height: 0; flex-direction: column; gap: var(--dl-space-2); overflow: auto; }
.dl-pipe-skel-row { height: 92px; border-radius: var(--radius-lg); }
.dl-pipe-skel-row--head { height: 34px; opacity: 0.75; }
.dl-pipe-list { display: flex; flex: 1 1 auto; min-height: 0; flex-direction: column; gap: var(--dl-space-2); overflow-y: auto; padding-right: var(--dl-space-1); transition: opacity 150ms var(--ease-out); }
.dl-pipe-list.is-loading { opacity: 0.55; pointer-events: none; }

.dl-pipe-item {
  position: relative;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out);
}
.dl-pipe-item:hover { border-color: var(--brand-300); }
.dl-pipe-item.is-open { border-color: var(--brand-400); box-shadow: var(--shadow-md); }

.dl-pipe-item__head {
  display: grid;
  grid-template-columns: 40px minmax(170px, 220px) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--dl-space-2) var(--dl-space-4);
  padding: var(--dl-space-3) var(--dl-space-4);
}
.dl-pipe-item__index {
  width: 36px;
  height: 36px;
  border-radius: 11px;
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
.dl-pipe-item.is-open .dl-pipe-item__index { background: var(--brand-500); border-color: var(--brand-500); color: var(--text-inverse); }
.dl-pipe-item__id { min-width: 0; display: flex; flex-direction: column; gap: var(--dl-space-1); }
.dl-pipe-item__name {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dl-pipe-item__name:hover { color: var(--brand-600); text-decoration: underline dotted; text-underline-offset: 3px; }
.dl-pipe-item__meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; font-size: 11px; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; }
.dl-pipe-item__meta b { color: var(--text-secondary); font-weight: 650; font-variant-numeric: tabular-nums; }
.dl-pipe-item__dot { opacity: 0.6; }

/* 处理链路 */
.dl-pipe-flow { display: flex; align-items: center; gap: var(--dl-space-1); flex-wrap: wrap; min-width: 0; }
.dl-pipe-stage {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-fill);
  white-space: nowrap;
  max-width: 100%;
}
.dl-pipe-stage em { font-style: normal; font-size: 10.5px; font-weight: 650; color: var(--text-tertiary); letter-spacing: 0.02em; }
.dl-pipe-stage__types { display: inline-flex; align-items: center; gap: 4px; }
.dl-pipe-stage__types b { font-size: 11.5px; font-weight: 650; color: var(--text-primary); }
.dl-pipe-stage.is-pass { border-style: dashed; }
.dl-pipe-stage.is-pass .dl-pipe-stage__types b { color: var(--text-tertiary); font-weight: 550; }
.dl-pipe-arrow { font-size: 12px; color: var(--text-tertiary); flex: 0 0 auto; }
.dl-pipe-sink {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--brand-300);
  background: var(--brand-50);
  color: var(--brand-600);
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
}
.dl-pipe-sink.is-missing { border-style: dashed; border-color: var(--sev-p2-border); background: var(--sev-p2-bg); color: var(--sev-p2-text); }

.dl-pipe-item__ops { display: inline-flex; align-items: center; gap: var(--dl-space-1); justify-content: flex-end; }

/* 展开详情 */
.dl-pipe-item__detail { border-top: 1px solid var(--border-subtle); background: var(--bg-container); }
.dl-pipe-graph { padding: var(--dl-space-3); background: var(--bg-fill); overflow-x: auto; border-bottom: 1px solid var(--border-subtle); }
.dl-pipe-detail__bar {
  display: flex;
  align-items: center;
  gap: var(--dl-space-2) var(--dl-space-3);
  flex-wrap: wrap;
  padding: var(--dl-space-2) var(--dl-space-4);
}
.dl-pipe-bound { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
.dl-pipe-bound__label { font-size: 10.5px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-tertiary); margin-right: 2px; }
.dl-pipe-bound__none { font-size: 12px; color: var(--text-tertiary); }
.dl-pipe-service {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px 0 4px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}
.dl-pipe-service i {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-style: normal;
  font-size: 10px;
  font-weight: 760;
  color: var(--brand-600);
  background: var(--brand-50);
}
.dl-pipe-versions { display: flex; flex-direction: column; gap: 6px; padding: 0 16px 14px; }
.dl-pipe-verempty { margin: 0; padding: 10px 12px; border: 1px dashed var(--border-default); border-radius: var(--radius-md); font-size: 12px; color: var(--text-tertiary); background: var(--bg-fill); }
.dl-pipe-ver {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  font-size: 12px;
  color: var(--text-secondary);
  transition: border-color var(--duration-fast) var(--ease-out);
}
.dl-pipe-ver:hover { border-color: var(--brand-300); }
.dl-pipe-ver__badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--brand-50);
  color: var(--brand-600);
  font-family: var(--font-family-mono);
  font-size: 11.5px;
  font-weight: 700;
}
.dl-pipe-ver__time { color: var(--text-tertiary); font-size: 11.5px; white-space: nowrap; }
.dl-pipe-ver__op { color: var(--text-secondary); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px; }

@media (max-width: 1260px) {
  .dl-pipe-item__head { grid-template-columns: 40px minmax(0, 1fr) auto; }
  .dl-pipe-flow { grid-column: 2 / -1; grid-row: 2; }
}
@media (max-width: 760px) {
  .dl-pipe-item__head { grid-template-columns: 36px minmax(0, 1fr); }
  .dl-pipe-item__ops { grid-column: 2; justify-content: flex-start; flex-wrap: wrap; }
  .dl-pipe-flow { grid-column: 1 / -1; grid-row: auto; }
  .dl-pipe-search { max-width: none; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-pipe-item,
  .dl-pipe-list,
  .dl-pipe-ver { transition: none; }
}
</style>
