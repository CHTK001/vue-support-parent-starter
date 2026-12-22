<script setup lang="ts">
/**
 * 服务编排工作台（ReFlowGraph 舞台）——设计探索方案 02 星轨 / 04 蓝图 合并落地。
 *
 * 合并口径：
 *  - 无页面 Header / Hero / 大底卡：进入即主画布，画布直接铺在 --bg-page 上；区块间距统一 4px；
 *  - 主区是 ReFlowGraph 的两种布局方式（星轨 / 蓝图），吃满剩余高度，可实时切换（localStorage 记忆）；
 *  - 点任意节点 → 右侧真实 ReDrawer 编辑并回写真实接口（管线 DSL / 服务 collectors / 订阅启停）；
 *  - 点布局自带的「添加节点」→ 同一个 ReDrawer 以新建模式打开；
 *  - 右侧三张读数卡固定 1.618 : 1（黄金比例），下方直接铺事件流；
 *  - 颜色 / 圆角 / 阴影 / 缓动全部走 koi 令牌，明暗主题自动跟随。
 */
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElButton, ElMessage } from "element-plus";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import { createDatalakeApi } from "../api/datalakeApi";
import { useDatalakeRealtime } from "../composables/useDatalakeRealtime";
import { useFlowProgress } from "../composables/useFlowProgress";
import DlReFlowLayout from "../components/flow/DlReFlowLayout.vue";
import DlNodeDrawer from "../components/DlNodeDrawer.vue";
import {
  buildStageModel,
  STAGE_LAYOUTS,
  type NodeDrawerForm,
  type NodeInitial,
  type StageItem,
  type StageLayout,
  type StageModel,
} from "../utils/flowStage";
import {
  PIPELINE_STAGES,
  STAGE_LABELS,
  readPipelineSinks,
  readPipelineStages,
  writePipelineSinks,
  writePipelineStages,
  type PipelineProcessorForm,
  type PipelineSinkForm,
} from "../utils/pipelineForm";
import type {
  DatalakePipeline,
  DatalakeSink,
  DatalakeStage,
  DeltaConfigRow,
  DeltaEventRow,
  DlCollectorSpec,
  DlService,
  DlServiceRuntime,
  DlSubscription,
} from "../types/datalake";

defineOptions({ name: "DatalakeServiceStudio" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const route = useRoute();
const router = useRouter();

const serviceId = computed(() => String(route.params.id ?? ""));
const LAYOUT_KEY = "datalake:studio-layout";
const POLL_MS = 5000;
const EMPTY_SERVICE: DlService = { id: "", pipelineId: "", collectors: [], enabled: false };

/* ---------- 状态 ---------- */
const service = ref<DlService | null>(null);
const pipelines = ref<DatalakePipeline[]>([]);
const registeredSinks = ref<DatalakeSink[]>([]);
const subscriptions = ref<DlSubscription[]>([]);
const versions = ref<DeltaConfigRow[]>([]);
const events = ref<DeltaEventRow[]>([]);

const loading = ref(false);
const refreshing = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notFound = ref(false);
const toggling = ref(false);
const saving = ref(false);

const layout = ref<StageLayout>(readLayout());
const pickedId = ref<string | null>(null);
const rate = ref<number | null>(null);
const stageCatalog = ref<DatalakeStage[]>([]);

/* 抽屉状态 */
const drawerOpen = ref(false);
const drawerMode = ref<"edit" | "create">("edit");
const drawerKind = ref<"collector" | "stage" | "sink" | "subscriber">("stage");
const drawerItem = ref<StageItem | null>(null);
const drawerInitial = ref<NodeInitial | null>(null);
const drawerDefaultStage = ref("cleaner");
const editIndex = ref(-1);

let pollTimer: ReturnType<typeof setInterval> | undefined;
let active = true;
let lastRuntimeObj: DlServiceRuntime | null = null;
let lastRateAt = 0;

/* ---------- 派生数据 ---------- */
const pipeline = computed<DatalakePipeline | null>(() => pipelines.value.find((item) => item.id === (service.value?.pipelineId ?? "")) ?? null);
const runtime = computed(() => service.value?.runtime ?? null);
const model = computed<StageModel>(() => buildStageModel(service.value ?? EMPTY_SERVICE, pipeline.value?.dsl, subscriptions.value, registeredSinks.value));
const stageOptions = computed(() => PIPELINE_STAGES.map((key) => ({ key, label: STAGE_LABELS[key] ?? key })));
const currentVersionLabel = computed(() => (versions.value.length ? `v${versions.value[0].version}` : "—"));
const latestSeq = computed(() => (events.value.length ? events.value[0].seq : null));
const drawerSubscriber = computed<DlSubscription | null>(() => {
  const sid = drawerItem.value?.subscriberId;
  if (!sid) return null;
  return subscriptions.value.find((item) => item.subscriberId === sid) ?? null;
});
const okRate = computed(() => {
  const r = runtime.value;
  if (!r) return 0;
  const total = (r.received ?? 0) + (r.failed ?? 0);
  return total > 0 ? Math.min(100, ((r.delivered ?? 0) / total) * 100) : 100;
});
const levelBars = computed(() => {
  const depth = Math.max(0, Math.min(16, runtime.value?.queueDepth ?? 0));
  return Array.from({ length: 16 }, (_, i) => ({ index: i + 1, on: i + 1 <= depth, warn: i + 1 > 12 }));
});

/* 实时帧（SSE / Socket / 兜底轮询，2s 级）→ 驱动真实运行态与实时进度动画 */
const realtime = useDatalakeRealtime(props.apiBase);
const {
  states: progressStates,
  info: progressInfo,
  ingest: ingestProgress,
  reset: resetProgress,
} = useFlowProgress(model, stageCatalog);

/* ---------- 工具 ---------- */
function readLayout(): StageLayout {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY);
    if (saved && STAGE_LAYOUTS.some((item) => item.key === saved)) return saved as StageLayout;
  } catch { /* ignore */ }
  return "orbit";
}
function setLayout(next: StageLayout): void {
  layout.value = next;
  try { localStorage.setItem(LAYOUT_KEY, next); } catch { /* ignore */ }
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function parseDsl(text?: string): Record<string, unknown> {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
function fmtTime(value?: string | number | null): string {
  if (value === null || value === undefined || value === "") return "—";
  const date = new Date(typeof value === "number" ? value : String(value));
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16).replace("T", " ");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function fmtNumber(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString("en-US");
}
/**
 * 应用一帧真实 runtime：刷新吞吐速率并把增量交给进度动画引擎。
 * 同一对象引用只处理一次；实时通道（2s）与列表刷新（5s）可同时调用。
 */
function applyRuntime(next: DlServiceRuntime | null | undefined): void {
  if (!next || !service.value) return;
  if (next !== lastRuntimeObj) {
    const prev = lastRuntimeObj;
    const now = Date.now();
    if (prev && lastRateAt && now - lastRateAt > 300) {
      const delta = (next.delivered ?? 0) - (prev.delivered ?? 0);
      if (delta >= 0) rate.value = Math.round((delta / ((now - lastRateAt) / 1000)) * 10) / 10;
    }
    lastRateAt = now;
    lastRuntimeObj = next;
    ingestProgress(next);
  }
  service.value = { ...service.value, runtime: next };
}

function resetRuntimeTracking(): void {
  lastRuntimeObj = null;
  lastRateAt = 0;
  rate.value = null;
  resetProgress();
}

/* ---------- 加载 ---------- */
async function loadVersions(): Promise<void> {
  const pid = service.value?.pipelineId;
  if (!pid) { versions.value = []; return; }
  try { versions.value = await api.deltaConfigVersions(pid); } catch { versions.value = []; }
}
async function loadEvents(): Promise<void> {
  try {
    const page = await api.deltaRangePage({ pageNum: 1, pageSize: 6 });
    events.value = page.rows ?? [];
  } catch { events.value = []; }
}

async function load(silent = false): Promise<void> {
  if (!silent) { loading.value = true; loadError.value = ""; }
  try {
    const [svcRes, pipeRes, sinkRes, subRes, stageRes] = await Promise.allSettled([
      api.listServices(), api.listPipelines(), api.listSinks(), api.listSubscriptions(), api.listStages(),
    ]);
    if (svcRes.status === "rejected") {
      if (!silent) { loadError.value = errorText(svcRes.reason); notFound.value = false; }
      return;
    }
    const found = svcRes.value.find((item) => item.id === serviceId.value) ?? null;
    service.value = found;
    notFound.value = found === null;
    loadError.value = "";
    if (found?.runtime) applyRuntime(found.runtime);
    else if (!found) resetRuntimeTracking();
    if (pipeRes.status === "fulfilled") pipelines.value = pipeRes.value;
    if (sinkRes.status === "fulfilled") registeredSinks.value = sinkRes.value;
    if (subRes.status === "fulfilled") subscriptions.value = subRes.value;
    if (stageRes.status === "fulfilled") stageCatalog.value = stageRes.value;
    if (!silent && found) { void loadVersions(); void loadEvents(); }
  } catch (error) {
    if (!silent) loadError.value = errorText(error);
  } finally {
    if (!silent) { loading.value = false; bootstrapped.value = true; }
  }
}

async function manualRefresh(): Promise<void> {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await load(true);
    await loadVersions();
    await loadEvents();
  } finally {
    refreshing.value = false;
  }
}

async function toggleRuntime(): Promise<void> {
  const svc = service.value;
  if (!svc || toggling.value) return;
  toggling.value = true;
  const wasRunning = Boolean(svc.runtime?.running);
  try {
    if (wasRunning) await api.stopService(svc.id);
    else await api.startService(svc.id);
    msgSuccess(wasRunning ? "服务已停止" : "服务已启动");
    await load(true);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    toggling.value = false;
  }
}

/* ---------- 节点点击 / 添加 ---------- */
function initialFor(item: StageItem): NodeInitial | null {
  const svc = service.value;
  if (!svc) return null;
  if (item.kind === "stage") {
    const stages = readPipelineStages(parseDsl(pipeline.value?.dsl));
    const entry = (stages[item.stage ?? ""] ?? [])[item.index];
    return { stage: item.stage, impl: entry?.type ?? item.label, config: { ...(entry?.config ?? {}) } };
  }
  if (item.kind === "sink") {
    const valid = readPipelineSinks(parseDsl(pipeline.value?.dsl)).filter((sink) => sink.type);
    const entry = valid[item.index];
    const config: Record<string, unknown> = { ...(entry?.config ?? {}) };
    delete config.type;
    return { impl: entry?.type ?? item.label, config };
  }
  if (item.kind === "collector") {
    const spec = (svc.collectors ?? [])[item.index];
    return { impl: spec?.type, collectorKind: spec?.kind === "active" ? "active" : "passive", sources: spec?.sources ?? [], config: { ...(spec?.config ?? {}) } };
  }
  return null;
}

function openCreate(kind: "collector" | "stage" | "sink", stage = "cleaner"): void {
  drawerMode.value = "create";
  drawerKind.value = kind;
  drawerItem.value = null;
  drawerInitial.value = null;
  drawerDefaultStage.value = stage;
  editIndex.value = -1;
  pickedId.value = null;
  drawerOpen.value = true;
}

function onAdd(stage?: string): void {
  openCreate("stage", stage || "cleaner");
}

function onNodeClick(item: StageItem): void {
  if (item.placeholder) {
    if (item.kind === "collector") openCreate("collector");
    else if (item.kind === "stage") openCreate("stage", "filter");
    else if (item.kind === "sink") openCreate("sink");
    else ElMessage.info("还没有订阅客户端：客户端向数据湖登记订阅后会自动出现在这里");
    return;
  }
  drawerMode.value = "edit";
  drawerKind.value = item.kind;
  drawerItem.value = item;
  drawerInitial.value = initialFor(item);
  editIndex.value = item.index;
  pickedId.value = item.id;
  drawerOpen.value = true;
}

/* ---------- 写回：管线 DSL / 服务 collectors / 订阅启停 ---------- */
interface DslContext { base: Record<string, unknown>; stages: Record<string, PipelineProcessorForm[]>; sinks: PipelineSinkForm[]; }
function dslContext(): DslContext | null {
  const pipe = pipeline.value;
  if (!pipe) { msgError("当前服务尚未绑定管线，无法编辑编排"); return null; }
  const base = parseDsl(pipe.dsl);
  return { base, stages: readPipelineStages(base), sinks: readPipelineSinks(base) };
}

async function saveDsl(dsl: string, okMessage: string): Promise<void> {
  const pipe = pipeline.value;
  if (!pipe) return;
  await api.savePipeline(pipe.id, dsl);
  msgSuccess(okMessage);
  pickedId.value = null;
  drawerOpen.value = false;
  await load(true);
  await loadVersions();
  await loadEvents();
}

async function submitStage(form: NodeDrawerForm): Promise<void> {
  const ctx = dslContext();
  if (!ctx) return;
  const config = { ...form.config };
  if (drawerMode.value === "create") {
    ctx.stages[form.stage] = [...(ctx.stages[form.stage] ?? []), { type: form.impl, config }];
    await saveDsl(writePipelineStages(ctx.base, ctx.stages, ctx.sinks), `已添加节点「${form.impl}」到${STAGE_LABELS[form.stage] ?? form.stage}阶段`);
    return;
  }
  const item = drawerItem.value;
  if (!item || item.kind !== "stage") return;
  const oldStage = item.stage ?? "filter";
  const index = editIndex.value;
  const oldList = ctx.stages[oldStage] ?? [];
  if (oldStage === form.stage) {
    ctx.stages[oldStage] = oldList.map((p, i) => (i === index ? { type: form.impl, config } : p));
  } else {
    ctx.stages[oldStage] = oldList.filter((_, i) => i !== index);
    ctx.stages[form.stage] = [...(ctx.stages[form.stage] ?? []), { type: form.impl, config }];
  }
  const moved = oldStage !== form.stage;
  await saveDsl(writePipelineStages(ctx.base, ctx.stages, ctx.sinks), moved ? `已保存「${form.impl}」并移动到${STAGE_LABELS[form.stage] ?? form.stage}阶段` : `已保存节点「${form.impl}」`);
}

async function submitSink(form: NodeDrawerForm): Promise<void> {
  const ctx = dslContext();
  if (!ctx) return;
  const validIndexes: number[] = [];
  ctx.sinks.forEach((sink, i) => { if (sink.type) validIndexes.push(i); });
  const config = { ...form.config };
  if (drawerMode.value === "create") {
    ctx.sinks = [...ctx.sinks, { type: form.sinkType, config }];
    await saveDsl(writePipelineSinks(ctx.base, ctx.sinks), `已添加 Sink「${form.sinkType}」`);
    return;
  }
  const realIndex = validIndexes[editIndex.value];
  if (realIndex === undefined) { msgError("找不到该 Sink 在管线 DSL 里的位置，请刷新后重试"); return; }
  ctx.sinks = ctx.sinks.map((sink, i) => (i === realIndex ? { type: form.sinkType, config } : sink));
  await saveDsl(writePipelineSinks(ctx.base, ctx.sinks), `已保存 Sink「${form.sinkType}」`);
}

async function submitCollector(form: NodeDrawerForm): Promise<void> {
  const svc = service.value;
  if (!svc) return;
  const sources = form.sourcesText.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean);
  const spec: DlCollectorSpec = { kind: form.collectorKind, type: form.collectorType, sources, config: { ...form.config } };
  const next = [...(svc.collectors ?? [])];
  if (drawerMode.value === "create") {
    next.push(spec);
  } else if (editIndex.value >= 0 && editIndex.value < next.length) {
    next[editIndex.value] = spec;
  } else {
    msgError("找不到该采集器在服务定义里的位置，请刷新后重试");
    return;
  }
  await api.saveService({ id: svc.id, name: svc.name || svc.id, pipelineId: svc.pipelineId, collectors: next, enabled: svc.enabled });
  msgSuccess(drawerMode.value === "create" ? `已添加采集器「${form.collectorType}」` : `已保存采集器「${form.collectorType}」`);
  pickedId.value = null;
  drawerOpen.value = false;
  await load(true);
  await loadEvents();
}

async function onDrawerSubmit(form: NodeDrawerForm): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  try {
    if (form.kind === "stage") await submitStage(form);
    else if (form.kind === "sink") await submitSink(form);
    else await submitCollector(form);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    saving.value = false;
  }
}

async function onDrawerRemove(): Promise<void> {
  if (saving.value) return;
  const item = drawerItem.value;
  if (!item || item.placeholder) return;
  const name = item.label;
  try {
    if (drawerKind.value === "stage") {
      const ctx = dslContext();
      if (!ctx) return;
      await message.confirm(`从编排里移除处理节点「${name}」？保存后会写入管线 DSL。`, "删除节点", "删除");
      const stage = item.stage ?? "filter";
      ctx.stages[stage] = (ctx.stages[stage] ?? []).filter((_, i) => i !== editIndex.value);
      saving.value = true;
      await saveDsl(writePipelineStages(ctx.base, ctx.stages, ctx.sinks), `已删除节点「${name}」`);
    } else if (drawerKind.value === "sink") {
      const ctx = dslContext();
      if (!ctx) return;
      await message.confirm(`从编排里移除 Sink「${name}」？保存后会写入管线 DSL。`, "删除 Sink", "删除");
      const validIndexes: number[] = [];
      ctx.sinks.forEach((sink, i) => { if (sink.type) validIndexes.push(i); });
      const realIndex = validIndexes[editIndex.value];
      if (realIndex === undefined) { msgError("找不到该 Sink 在 DSL 里的位置"); return; }
      ctx.sinks = ctx.sinks.filter((_, i) => i !== realIndex);
      saving.value = true;
      await saveDsl(writePipelineSinks(ctx.base, ctx.sinks), `已删除 Sink「${name}」`);
    } else if (drawerKind.value === "collector") {
      const svc = service.value;
      if (!svc) return;
      await message.confirm(`从服务里删除采集器「${name}」？保存后会写回服务定义。`, "删除采集器", "删除");
      const next = (svc.collectors ?? []).filter((_, i) => i !== editIndex.value);
      saving.value = true;
      await api.saveService({ id: svc.id, name: svc.name || svc.id, pipelineId: svc.pipelineId, collectors: next, enabled: svc.enabled });
      msgSuccess(`已删除采集器「${name}」`);
      pickedId.value = null;
      drawerOpen.value = false;
      await load(true);
      await loadEvents();
    }
  } catch (error) {
    const text = errorText(error);
    if (text !== "cancel" && text !== "close") msgError(text);
  } finally {
    saving.value = false;
  }
}

async function toggleSubscriber(enabled: boolean): Promise<void> {
  const item = drawerItem.value;
  const sid = item?.subscriberId;
  if (!sid || saving.value) return;
  saving.value = true;
  try {
    if (enabled) await api.enableSubscriber(sid);
    else await api.disableSubscriber(sid);
    msgSuccess(enabled ? `已启用订阅客户端「${sid}」` : `已禁用订阅客户端「${sid}」`);
    drawerOpen.value = false;
    await load(true);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    saving.value = false;
  }
}

/* ---------- 版本回切 ---------- */
async function rollbackVersion(row: DeltaConfigRow): Promise<void> {
  const pipe = pipeline.value;
  if (!pipe || saving.value) return;
  if (!row.content) { msgError("该版本没有可用的配置内容"); return; }
  try {
    await message.confirm(`将编排「${pipe.id}」回切为 v${row.version}？当前配置会先另存一版（新版本在上）。`, "回切编排版本", "回切");
  } catch { return; }
  saving.value = true;
  try {
    await api.savePipeline(pipe.id, row.content);
    msgSuccess(`已回切到 v${row.version}（当前为新版本）`);
    pickedId.value = null;
    await load(true);
    await loadVersions();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    saving.value = false;
  }
}

function goHistory(): void { void router.push({ path: "/datalake/history", query: { serviceId: serviceId.value } }); }
function goServices(): void { void router.push("/datalake/services"); }

/* ---------- 生命周期 ---------- */
watch(serviceId, () => {
  service.value = null;
  pickedId.value = null;
  drawerOpen.value = false;
  versions.value = [];
  events.value = [];
  resetRuntimeTracking();
  bootstrapped.value = false;
  void load(false);
});

/* 全局实时帧（SSE / Socket / 兜底轮询）到达：只合并 runtime，定义仍由 load() 刷新 */
watch(
  () => realtime.services.value,
  (list) => {
    if (!service.value || !Array.isArray(list) || !list.length) return;
    const row = list.find((item) => item.id === serviceId.value);
    if (row?.runtime) applyRuntime(row.runtime);
  },
);

function startPoll(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (!active || document.hidden || !service.value || drawerOpen.value) return;
    void load(true);
  }, POLL_MS);
}
function stopPoll(): void {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = undefined; }
}

onMounted(() => {
  void load(false);
  startPoll();
});
onActivated(() => { active = true; startPoll(); });
onDeactivated(() => { active = false; stopPoll(); });
onUnmounted(() => {
  active = false;
  stopPoll();
});
</script>

<template>
  <div class="studio dl-page" :aria-busy="loading">
    <!-- 首载骨架 -->
    <div v-if="!bootstrapped" class="st-boot" role="status" aria-busy="true" aria-label="服务编排加载中">
      <div class="st-boot-main">
        <div class="dl-skel st-boot-ring" />
        <div class="dl-skel st-boot-line" />
      </div>
      <div class="st-boot-side">
        <div v-for="n in 3" :key="n" class="dl-skel st-boot-card" />
        <div class="dl-skel st-boot-feed" />
      </div>
    </div>

    <!-- 失败 / 不存在 -->
    <div v-else-if="loadError" class="st-empty">
      <span class="st-empty-badge">!</span>
      <h3>编排工作台暂时不可用</h3>
      <p>{{ loadError }}</p>
      <ElButton type="primary" :loading="loading" @click="load(false)">重试加载</ElButton>
    </div>
    <div v-else-if="notFound" class="st-empty">
      <span class="st-empty-badge">?</span>
      <h3>服务不存在</h3>
      <p>服务「{{ serviceId }}」不存在或已被删除。</p>
      <ElButton @click="goServices">返回服务管理</ElButton>
    </div>

    <template v-else-if="service">
      <!-- 主画布（无页头：画布即页面） -->
      <section class="st-main" aria-label="服务编排画布">
        <div class="st-canvas" :class="`is-${layout}`">
          <DlReFlowLayout
            :model="model"
            :layout="layout"
            :states="progressStates"
            :picked-id="pickedId"
            @node-click="onNodeClick"
            @add="onAdd"
          />

          <!-- 左上一行服务标识（蓝图自带图签，不重复显示） -->
          <div v-if="layout !== 'blueprint'" class="st-id">
            <b>{{ model.serviceName }}</b>
            <span>{{ model.serviceId }} · 管线 {{ model.pipelineId || "未绑定" }} · {{ currentVersionLabel }}</span>
            <span class="st-live" :class="{ 'is-off': !model.running, 'is-warn': model.degraded }">
              <i />{{ model.degraded ? "部分失败" : model.running ? "运行中" : "已停止" }}
            </span>
          </div>

          <!-- 右上浮层：服务操作 + ReFlowGraph 布局切换 -->
          <div class="st-tools">
            <div class="st-actions" role="group" aria-label="服务操作">
              <ReButton size="small" layout="square" :icon="model.running ? 'VideoPause' : 'VideoPlay'" :tip="model.running ? '停止服务' : '启动服务'" :aria-label="model.running ? '停止服务' : '启动服务'" :loading="toggling" @click="toggleRuntime" />
              <ReButton size="small" layout="square" icon="Refresh" tip="刷新服务与编排" aria-label="刷新" :loading="refreshing" @click="manualRefresh" />
              <ReButton size="small" layout="square" icon="Clock" tip="查看本服务的数据历史" aria-label="数据历史" @click="goHistory" />
              <ReButton size="small" layout="square" icon="Back" tip="返回服务管理" aria-label="返回服务管理" @click="goServices" />
            </div>
            <div class="st-layouts" role="tablist" aria-label="ReFlowGraph 布局方式">
              <button
                v-for="item in STAGE_LAYOUTS"
                :key="item.key"
                type="button"
                role="tab"
                class="st-layout-btn"
                :class="{ 'is-on': layout === item.key }"
                :aria-selected="layout === item.key"
                :title="`${item.label} · ${item.en}' — ${item.hint}`"
                @click="setLayout(item.key)"
              >
                <b>{{ item.label }}</b><em>{{ item.en }}</em>
              </button>
            </div>
          </div>

          <!-- 实时进度：经过=绿 / 进行中=橙 / 有异常=黄 / 失败=红（由真实运行态增量驱动） -->
          <div
            class="st-progress"
            :class="`is-${progressInfo.tone}`"
            :data-progress-phase="progressInfo.phase"
            :data-progress-tone="progressInfo.tone"
            :data-progress-step="progressInfo.sweepIndex"
            :data-progress-total="progressInfo.total"
            :data-progress-pct="progressInfo.percent"
            role="status"
            :aria-label="`实时进度：${progressInfo.message}`"
          >
            <div class="st-progress-head">
              <span class="st-progress-dot" />
              <b>实时进度</b>
              <span class="st-progress-count">{{ progressInfo.phase === "idle" ? "—" : `${progressInfo.sweepIndex}/${progressInfo.total}` }}</span>
              <span class="st-progress-msg">{{ progressInfo.message }}</span>
            </div>
            <div class="st-progress-track" aria-hidden="true"><i :style="{ width: `${progressInfo.percent}%` }" /></div>
            <div class="st-progress-legend" aria-hidden="true">
              <span class="is-passed"><i />经过</span>
              <span class="is-active"><i />进行中</span>
              <span class="is-warn"><i />有异常</span>
              <span class="is-failed"><i />失败</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 右侧：三张 1.618:1 读数卡 + 事件流（直接铺底色） -->
      <aside class="st-side" aria-label="服务读数">
        <section class="st-card" data-phi aria-label="队列水位">
          <div class="st-card-top">队列水位 <em>queue / 16</em></div>
          <div class="st-val"><span>{{ runtime?.queueDepth ?? 0 }}</span><small>/ 16 格</small></div>
          <div class="st-level" aria-hidden="true">
            <i v-for="bar in levelBars" :key="bar.index" :class="{ 'is-on': bar.on && !bar.warn, 'is-warn': bar.on && bar.warn }" :style="{ height: `${40 + bar.index * 3.6}%` }" />
          </div>
          <div class="st-hint st-hint--row">
            <span>已投递 <b>{{ fmtNumber(runtime?.delivered) }}</b> 条</span>
            <i>·</i>
            <span>失败 <span>{{ runtime?.failed ?? 0 }}</span> 条</span>
            <i>·</i>
            <span>丢弃 <span>{{ runtime?.dropped ?? 0 }}</span> 条</span>
          </div>
        </section>

        <section class="st-card" data-phi aria-label="吞吐与位点">
          <div class="st-card-top">吞吐 <em>evt/s</em></div>
          <div class="st-val"><span>{{ rate === null ? "—" : rate.toFixed(1) }}</span><small>条/秒</small></div>
          <div class="st-hint st-hint--row">
            <span>最新位点 <b>{{ latestSeq ?? "—" }}</b></span>
            <i>·</i>
            <span>事件总数 <span>{{ fmtNumber(runtime?.eventTotal ?? runtime?.received) }}</span></span>
          </div>
          <div class="st-hint st-hint--row">
            <span>接收 <span>{{ fmtNumber(runtime?.received) }}</span> 条</span>
            <i>·</i>
            <span>成功率 <b>{{ okRate.toFixed(1) }}%</b></span>
          </div>
          <div class="st-hint st-hint--sub">{{ realtime.connected.value ? "实时帧 · 2s 刷新" : `兜底轮询 · ${POLL_MS / 1000}s 刷新` }}</div>
        </section>

        <section class="st-card" data-phi aria-label="编排版本">
          <div class="st-card-top">编排版本 <em>{{ model.pipelineId || "ui-wpipe" }}</em></div>
          <template v-if="versions.length">
            <div class="st-ver"><span class="st-ver-big">v{{ versions[0].version }}</span><span class="st-ver-tag">当前生效</span></div>
            <div class="st-hint st-hint--row">
              <span>{{ versions[0].operator || "—" }}</span>
              <i>·</i>
              <span>{{ fmtTime(versions[0].createdAt) }}</span>
              <i>·</i>
              <span>共 {{ versions.length }} 个版本</span>
            </div>
            <div class="st-vers">
              <button v-for="row in versions.slice(1, 3)" :key="row.version" type="button" class="st-ver-row" :title="`点击回切到 v${row.version}`" @click="rollbackVersion(row)">
                <b>v{{ row.version }}</b><span>{{ fmtTime(row.createdAt) }} · 点击回切</span>
              </button>
            </div>
          </template>
          <template v-else>
            <div class="st-ver"><span class="st-ver-big">—</span><span class="st-ver-tag is-idle">尚无历史版本</span></div>
            <div class="st-hint">在画布上点节点编辑并保存、或切换节点阶段后，后端会在此登记新的编排版本，可一键回切。</div>
          </template>
        </section>

        <div class="st-feed" aria-live="polite">
          <div class="st-feed-title">事件流 · SEQ</div>
          <div v-if="!events.length" class="st-feed-empty">暂无历史事件</div>
          <div v-for="ev in events.slice(0, 5)" :key="ev.seq" class="st-ev">
            <b>#{{ ev.seq }}</b><em>{{ ev.source || "未知来源" }}</em><span>{{ (ev.ingestTime || ev.eventTime || "").slice(11, 19) || "—" }}</span>
          </div>
        </div>
      </aside>

      <!-- 节点编辑抽屉（真实 ReDrawer） -->
      <DlNodeDrawer
        v-model="drawerOpen"
        :mode="drawerMode"
        :kind="drawerKind"
        :item="drawerItem"
        :initial="drawerInitial"
        :default-stage="drawerDefaultStage"
        :stage-options="stageOptions"
        :subscriber="drawerSubscriber"
        :saving="saving"
        :api-base="apiBase"
        @submit="onDrawerSubmit"
        @remove="onDrawerRemove"
        @toggle-subscriber="toggleSubscriber"
      />
    </template>
  </div>
</template>

<style scoped>
.studio {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 248px;
  gap: 4px;
  padding: 4px;
  height: 100%;
  min-height: 0;
  background: var(--bg-page);
  overflow: hidden;
}

/* 主画布 */
.st-main { min-width: 0; min-height: 0; display: flex; }
.st-canvas { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; border-radius: var(--radius-xl); overflow: hidden; background: var(--bg-page); }
.st-canvas.is-blueprint { background: transparent; }

.st-id {
  position: absolute; left: 14px; top: 12px; z-index: 4;
  display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap;
  pointer-events: none;
}
.st-id b { font-size: 14px; font-weight: 700; letter-spacing: -0.01em; color: var(--text-primary); }
.st-id span { font-family: var(--font-family-mono); font-size: 11px; color: var(--text-tertiary); }
.st-id .st-live { display: inline-flex; align-items: center; gap: 6px; color: var(--status-success); font-family: var(--font-family-base); font-weight: 600; }
.st-id .st-live i { width: 6px; height: 6px; border-radius: 50%; background: var(--pulse-online); box-shadow: 0 0 0 3px color-mix(in srgb, var(--pulse-online) 22%, transparent); }
.st-id .st-live.is-warn { color: var(--status-warning); }
.st-id .st-live.is-warn i { background: var(--pulse-unknown); box-shadow: none; }
.st-id .st-live.is-off { color: var(--text-tertiary); }
.st-id .st-live.is-off i { background: var(--pulse-offline); box-shadow: none; }

.st-tools {
  position: absolute; right: 8px; top: 8px; z-index: 5;
  display: flex; flex-direction: column; align-items: flex-end; gap: 4px;
}
.st-actions { display: inline-flex; align-items: center; gap: 4px; padding: 3px; border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-subtle); box-shadow: var(--shadow-sm); }
.st-layouts { display: inline-flex; align-items: center; gap: 2px; padding: 3px; border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-default); box-shadow: var(--shadow-md); }
.st-layout-btn {
  display: inline-flex; align-items: center; gap: 4px;
  height: 26px; padding: 0 10px;
  border: 0; border-radius: 999px; background: transparent;
  color: var(--text-secondary); font-size: 11.5px; font-weight: 600; cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.st-layout-btn b { font-weight: 700; }
.st-layout-btn em { font-style: normal; font-family: var(--font-family-mono); font-size: 9px; letter-spacing: 0.04em; opacity: 0.62; }
.st-layout-btn:hover { background: var(--bg-hover); color: var(--text-primary); }
.st-layout-btn.is-on { background: var(--brand-500); color: var(--text-inverse); box-shadow: var(--shadow-brand); }
.st-layout-btn.is-on em { opacity: 0.85; }

/* 右侧：黄金比例卡片列 */
.st-side { display: flex; flex-direction: column; gap: 4px; min-height: 0; }
.st-card {
  flex: 0 0 auto;
  aspect-ratio: 1.618 / 1;
  display: flex; flex-direction: column; justify-content: space-between;
  padding: 12px 13px;
  border-radius: var(--radius-xl);
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm);
  overflow: hidden; min-height: 0;
}
.st-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 10.5px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 650; }
.st-card-top em { font-style: normal; letter-spacing: 0; font-family: var(--font-family-mono); color: var(--brand-600); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-val { display: flex; align-items: baseline; gap: 6px; font-family: var(--font-family-mono); font-size: 30px; font-weight: 700; letter-spacing: -0.03em; line-height: 1; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.st-val small { font-size: 11px; font-weight: 600; color: var(--text-tertiary); letter-spacing: 0; }
/* 指标说明拆成不可拆的片段：只在「·」分隔处换行，避免「丢弃 0 / 条」「每 5s / 采样」这类单字掉行；段落说明仍按中文自然换行 */
.st-hint { font-size: 10.5px; line-height: 1.5; color: var(--text-tertiary); overflow-wrap: anywhere; }
.st-hint b { color: var(--status-success); font-weight: 650; }
.st-hint--row { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 4px; row-gap: 0; }
.st-hint--row > span { white-space: nowrap; }
.st-hint--row > i { font-style: normal; opacity: 0.55; }
.st-hint--sub { color: var(--text-tertiary); opacity: 0.85; }
.st-level { display: flex; align-items: flex-end; gap: 3px; height: 28px; }
.st-level i { flex: 1 1 0; border-radius: 2px; background: var(--border-default); transition: background var(--duration-fast) var(--ease-out); }
.st-level i.is-on { background: var(--brand-500); }
.st-level i.is-warn { background: var(--status-warning); }
.st-ver { display: flex; align-items: baseline; gap: 8px; }
.st-ver-big { font-family: var(--font-family-mono); font-size: 28px; font-weight: 700; letter-spacing: -0.03em; line-height: 1; color: var(--text-primary); }
.st-ver-tag { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 6px; background: var(--brand-50); border: 1px solid var(--brand-300); color: var(--brand-600); font-family: var(--font-family-mono); font-size: 10.5px; font-weight: 700; white-space: nowrap; }
.st-ver-tag.is-idle { background: var(--bg-fill); border-color: var(--border-default); color: var(--text-tertiary); font-family: var(--font-family-base); font-weight: 600; }
.st-vers { display: flex; flex-direction: column; gap: 2px; }
.st-ver-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 2px 4px; margin: 0 -4px; border: 0; border-radius: 6px; background: transparent; cursor: pointer; font-family: var(--font-family-mono); font-size: 10.5px; color: var(--text-tertiary); text-align: left; transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out); }
.st-ver-row b { color: var(--text-secondary); font-weight: 700; }
.st-ver-row span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-ver-row:hover { background: var(--brand-50); color: var(--brand-600); }
.st-ver-row:hover b { color: var(--brand-600); }

.st-feed { flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 4px; padding: 8px 4px 2px 6px; }
.st-feed-title { font-size: 10.5px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-tertiary); font-weight: 650; }
.st-feed-empty { font-size: 11px; color: var(--text-tertiary); }
.st-ev { display: flex; align-items: baseline; gap: 8px; font-family: var(--font-family-mono); font-size: 10.5px; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; }
.st-ev b { flex: 0 0 auto; color: var(--brand-600); font-weight: 700; font-variant-numeric: tabular-nums; }
.st-ev em { flex: 1 1 auto; min-width: 0; font-style: normal; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; }
.st-ev > span { flex: 0 0 auto; font-variant-numeric: tabular-nums; }

/* 实时进度浮层：经过（绿）/ 进行中（橙）/ 有异常（黄）/ 失败（红） */
.st-progress {
  position: absolute; left: 12px; top: 46px; z-index: 4;
  width: 270px; display: flex; flex-direction: column; gap: 4px;
  padding: 6px 8px 5px;
  border: 1px solid var(--border-default); border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--bg-container) 90%, transparent);
  box-shadow: var(--shadow-sm);
  pointer-events: none;
}
.st-canvas.is-blueprint .st-progress { top: 64px; }
.st-progress-head { display: flex; align-items: baseline; gap: 5px; min-width: 0; font-size: 10.5px; line-height: 1.4; color: var(--text-tertiary); white-space: nowrap; }
.st-progress-head b { flex: 0 0 auto; color: var(--text-secondary); font-weight: 700; letter-spacing: 0.04em; }
.st-progress-dot { flex: 0 0 auto; width: 7px; height: 7px; border-radius: 50%; background: var(--text-tertiary); align-self: center; }
.st-progress-count { flex: 0 0 auto; font-family: var(--font-family-mono); font-variant-numeric: tabular-nums; color: var(--text-secondary); }
.st-progress-msg { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; text-align: right; }
.st-progress-track { height: 3px; border-radius: 999px; background: var(--bg-fill); overflow: hidden; }
.st-progress-track i { display: block; height: 100%; border-radius: inherit; background: var(--brand-500); transition: width 0.3s var(--ease-out); }
.st-progress-legend { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-size: 9.5px; line-height: 1.4; color: var(--text-tertiary); white-space: nowrap; }
.st-progress-legend span { display: inline-flex; align-items: center; gap: 3px; }
.st-progress-legend i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.st-progress-legend .is-passed i { background: var(--status-success); }
.st-progress-legend .is-active i { background: var(--pulse-unknown); }
.st-progress-legend .is-warn i { background: var(--sev-p2-text); }
.st-progress-legend .is-failed i { background: var(--status-error); }
.st-progress.is-running .st-progress-dot { background: var(--pulse-unknown); animation: st-progress-dot 0.9s var(--ease-out) infinite; }
.st-progress.is-running .st-progress-msg { color: var(--pulse-unknown); font-weight: 650; }
.st-progress.is-running .st-progress-track i { background: var(--pulse-unknown); }
.st-progress.is-passed .st-progress-dot { background: var(--status-success); }
.st-progress.is-passed .st-progress-msg { color: var(--status-success); font-weight: 650; }
.st-progress.is-passed .st-progress-track i { background: var(--status-success); }
.st-progress.is-failed .st-progress-dot { background: var(--status-error); }
.st-progress.is-failed .st-progress-msg { color: var(--status-error); font-weight: 650; }
.st-progress.is-failed .st-progress-track i { background: var(--status-error); }
.st-progress.is-warn .st-progress-dot { background: var(--sev-p2-text); }
.st-progress.is-warn .st-progress-msg { color: var(--sev-p2-text); font-weight: 650; }
.st-progress.is-warn .st-progress-track i { background: var(--sev-p2-text); }
@keyframes st-progress-dot { 0%, 100% { transform: scale(0.82); opacity: 0.75; } 50% { transform: scale(1.25); opacity: 1; } }

/* 状态：骨架 / 空态 */
.st-boot { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr) 248px; gap: 4px; min-height: 0; }
.st-boot-main { position: relative; border-radius: var(--radius-xl); background: var(--bg-container); border: 1px solid var(--border-subtle); display: grid; place-items: center; }
.st-boot-ring { width: 280px; height: 280px; border-radius: 50%; }
.st-boot-line { position: absolute; left: 14px; top: 14px; width: 220px; height: 14px; border-radius: 6px; }
.st-boot-side { display: flex; flex-direction: column; gap: 4px; min-height: 0; }
.st-boot-card { flex: 0 0 auto; aspect-ratio: 1.618 / 1; border-radius: var(--radius-xl); }
.st-boot-feed { flex: 1 1 auto; border-radius: var(--radius-xl); }
.st-empty { grid-column: 1 / -1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; border-radius: var(--radius-xl); border: 1px dashed var(--border-default); background: var(--bg-container); }
.st-empty-badge { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 50%; background: var(--bg-fill); border: 1px solid var(--border-default); color: var(--text-tertiary); font-family: var(--font-family-mono); font-weight: 700; }
.st-empty h3 { margin: 0; font-size: 15px; font-weight: 700; color: var(--text-primary); }
.st-empty p { margin: 0 0 4px; font-size: 12px; color: var(--text-tertiary); max-width: 460px; line-height: 1.6; }

@media (max-width: 1260px) {
  .studio { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; overflow: auto; }
  .st-side { flex-direction: row; overflow-x: auto; padding-bottom: 4px; }
  .st-card { width: 228px; }
  .st-feed { display: none; }
  .st-boot { grid-template-columns: minmax(0, 1fr); }
  .st-boot-side { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .st-layout-btn, .st-level i, .st-ver-row, .st-progress-track i { transition: none; }
  .st-progress-dot { animation: none; }
}
</style>
