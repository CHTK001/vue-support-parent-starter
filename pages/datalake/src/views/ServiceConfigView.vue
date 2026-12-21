<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { ElButton, ElCard, ElDialog, ElEmpty, ElInput, ElInputNumber, ElOption, ElSelect, ElTag } from "element-plus";
import { ArrowLeft, Delete } from "@element-plus/icons-vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import type { FlowNode } from "@repo/ui/re-flow-graph";
import DlServicePulse from "../components/DlServicePulse.vue";
import PipelineEditor from "../components/PipelineEditor.vue";
import { createDatalakeApi } from "../api/datalakeApi";
import { useDatalakeRealtime } from "../composables/useDatalakeRealtime";
import { PIPELINE_STAGES, STAGE_LABELS, readPipelineSinks, readPipelineStages, writePipelineSinks } from "../utils/pipelineForm";
import type { DatalakeCollector, DatalakePipeline, DatalakeSink, DatalakeStage, DeltaConfigRow, DlCollectorSpec, DlService, DlSpiCatalog, DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeServiceConfig" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const route = useRoute();
const router = useRouter();

interface CollectorDraft {
  /** 列表稳定键：排序/复制/删除后不让 Vue 按下标复用错位（与输入框焦点一同错位） */
  key: number;
  kind: "passive" | "active";
  type: string;
  sourcesText: string;
  capacity: number;
  engine: string;
  script: string;
  mode: string;
  interval: number;
  host: string;
  port: number;
  request: string;
  timeout: number;
  topic: string;
  clientId: string;
  service: string;
  path: string;
  configText: string;
}

const collectorSeq = ref(0);
function nextCollectorKey(): number { collectorSeq.value += 1; return collectorSeq.value; }
function cloneCollector(draft: CollectorDraft): CollectorDraft { return { ...draft, key: nextCollectorKey() }; }

const id = ref("");
const name = ref("");
const pipelineId = ref("");
const enabled = ref(false);
const collectors = ref<CollectorDraft[]>([]);
const pipelines = ref<DatalakePipeline[]>([]);
const sinks = ref<DatalakeSink[]>([]);
const stages = ref<DatalakeStage[]>([]);
const subscriptions = ref<DlSubscription[]>([]);
const spi = ref<DlSpiCatalog>({});
const loading = ref(false);
const saving = ref(false);
const notFound = ref(false);
const loadError = ref("");
const ingestSource = ref("");
const ingestToken = ref("");
const ingestBody = ref('{\n  "from": "ui-probe",\n  "value": 1\n}');
const ingestResult = ref("");
const ingesting = ref(false);
const globalCollectors = ref<DatalakeCollector[]>([]);
const collectorError = ref("");
const binding = ref(false);
const bindingForm = ref({ protocol: "", source: "", pipelineId: "" });
const runtime = ref<DlService["runtime"] | null>(null);
const runtimeError = ref("");
const toggling = ref(false);
// 「是否新建」只看路由：按输入的 ID 判断会让用户刚输入就被切成编辑态（输入框随即被禁用）
const initialRouteId = String(route.params.id ?? "new");
const isNew = computed(() => initialRouteId === "new");

/* ---------- 全局实时通道：脉搏与运行态共用一条 SSE + Socket ---------- */
const realtime = useDatalakeRealtime(props.apiBase);
watch(() => realtime.services.value, (list) => {
  if (isNew.value) return;
  const found = list.find((row) => row.id === id.value);
  if (found?.runtime) runtime.value = found.runtime;
});

/** 脉搏活动检测：计数较上一帧增长时点亮最多 3 条下游连线，约 1.6 秒后回落 */
const pulseActive = ref(false);
let pulseTimer: ReturnType<typeof setTimeout> | undefined;
let prevRuntimeTotal: number | undefined;
watch(() => [runtime.value?.received, runtime.value?.delivered, runtime.value?.eventTotal, runtime.value?.failed, runtime.value?.dropped], () => {
  const total = Math.max(
    runtime.value?.eventTotal ?? 0,
    (runtime.value?.received ?? 0) + (runtime.value?.delivered ?? 0),
    (runtime.value?.failed ?? 0) + (runtime.value?.dropped ?? 0),
  );
  if (prevRuntimeTotal !== undefined && total > prevRuntimeTotal) {
    pulseActive.value = true;
    if (pulseTimer) clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => { pulseActive.value = false; }, 1600);
  }
  prevRuntimeTotal = total;
});

/** 脉搏用的服务快照：采集器取当前草稿（未保存的编辑也能在图上看到），运行态取实时 */
const pulseService = computed<DlService>(() => ({
  id: id.value || "new",
  name: name.value || id.value,
  pipelineId: pipelineId.value,
  enabled: enabled.value,
  runtime: runtime.value ?? { running: false },
  collectors: collectors.value.flatMap((draft) => {
    try { return [toSpec(draft)]; } catch { return [{ kind: draft.kind, type: draft.type, config: {}, sources: [] }]; }
  }),
}));

/** 点击脉搏节点：记录选中节点并把对应配置区滚动到视口 */
const activeNodeKey = ref("");
function onPulseNodeClick(node: FlowNode): void {
  const data = node.data ?? {};
  const kind = String(data.nodeKind ?? "");
  if (kind === "collector") activeNodeKey.value = `collector-${Number(data.index ?? -1)}`;
  else if (kind === "stage") activeNodeKey.value = `stage-${String(data.stage ?? "")}-${Number(data.index ?? 0)}`;
  else if (kind === "sink") activeNodeKey.value = `sink-${Number(data.index ?? -1)}`;
  else if (kind === "subscriber") activeNodeKey.value = `sub-${String(data.subscriberId ?? "")}`;
  else activeNodeKey.value = node.id;
  const targetId = kind === "collector" ? "sec-collectors" : kind === "subscriber" ? "sec-subscribers" : "sec-pipeline";
  if (kind === "sink" && !data.sinkType) {
    openSinkDialog();
  }
  void nextTick(() => {
    document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

/* ---------- 编排配置（属于服务管理配置）：直通默认、版本切换、新增 Sink、编排器编辑 ---------- */
const pipelineEditor = ref<InstanceType<typeof PipelineEditor> | null>(null);
const savingPipeline = ref(false);
const versions = ref<DeltaConfigRow[]>([]);
const versionsLoading = ref(false);
const versionValue = ref<"current" | string>("current");
const PASS_THROUGH_DSL = JSON.stringify({ stages: { default: { filter: [], parser: [], cleaner: [], standardizer: [], decision: [], sink: [] } } }, null, 2);
const historicalVersion = computed<DeltaConfigRow | null>(() => {
  if (versionValue.value === "current") return null;
  return versions.value.find((row) => String(row.version) === versionValue.value) ?? null;
});
const currentDsl = computed(() => historicalVersion.value?.content ?? selectedPipeline.value?.dsl ?? "");
const isPreviewingVersion = computed(() => historicalVersion.value !== null);

function parseObj(text?: string): Record<string, unknown> {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}
const stageSummary = computed(() => {
  try {
    const parsed = readPipelineStages(parseObj(currentDsl.value));
    return PIPELINE_STAGES.map((stage) => ({ key: stage, label: STAGE_LABELS[stage] ?? stage, items: (parsed[stage] ?? []).filter((item) => item.type) }))
      .filter((group) => group.items.length > 0);
  } catch { return []; }
});
const passThrough = computed(() => stageSummary.value.length === 0);
const sinkSummary = computed(() => readPipelineSinks(parseObj(currentDsl.value)).filter((item) => item.type));
const hasRealtimeSink = computed(() => sinkSummary.value.some((item) => item.type === "realtime"));
const pipelineVersionsOptions = computed(() => [
  { label: "当前配置", value: "current" },
  ...versions.value.map((row) => ({ label: `v${row.version}${row.createdAt ? ` · ${String(row.createdAt).slice(5, 16).replace("T", " ")}` : ""}`, value: String(row.version) })),
]);

async function loadVersions(): Promise<void> {
  if (!pipelineId.value) { versions.value = []; return; }
  versionsLoading.value = true;
  try { versions.value = await api.deltaConfigVersions(pipelineId.value); } catch { versions.value = []; }
  finally { versionsLoading.value = false; }
}
watch(pipelineId, () => { versionValue.value = "current"; activeNodeKey.value = ""; void loadVersions(); });

function openPipelineEditor(): void {
  if (!pipelineId.value) { msgError("请先在「基本信息」里选择管线，或点「创建直通编排」"); return; }
  const row = pipelines.value.find((item) => item.id === pipelineId.value);
  if (!row) { msgError("当前绑定的管线不存在，请重新选择"); return; }
  pipelineEditor.value?.open(row);
}
async function savePipelineFromEditor(pipeline: string, dsl: string, overwrite: boolean): Promise<void> {
  if (savingPipeline.value) return;
  if (overwrite) {
    try { await message.confirm(`管线配置「${pipeline}」已存在，是否覆盖？`, "覆盖配置", "覆盖保存"); } catch { return; }
  }
  savingPipeline.value = true;
  try {
    await api.savePipeline(pipeline, dsl);
    pipelineEditor.value?.close();
    msgSuccess(`编排「${pipeline}」已保存`);
    if (!pipelineId.value) pipelineId.value = pipeline;
    versionValue.value = "current";
    await load();
    await loadVersions();
  } catch (error) { msgError(error instanceof Error ? error.message : String(error)); }
  finally { savingPipeline.value = false; }
}
async function createPassThrough(): Promise<void> {
  if (savingPipeline.value) return;
  const pid = (pipelineId.value || `${id.value.trim() || "svc"}-pipeline`).trim();
  if (!pid) { msgError("请先填写服务 ID 或选择管线"); return; }
  if (pipelines.value.some((item) => item.id === pid)) {
    pipelineId.value = pid;
    msgSuccess(`已绑定现有编排「${pid}」`);
    return;
  }
  try { await message.confirm(`将创建直通编排「${pid}」（过滤/解析/清洗/标准化/决策全部为空，数据默认全部通过）并绑定到当前服务？`, "创建直通编排", "创建并绑定"); } catch { return; }
  savingPipeline.value = true;
  try {
    await api.savePipeline(pid, PASS_THROUGH_DSL);
    pipelineId.value = pid;
    msgSuccess(`已创建直通编排「${pid}」`);
    await load();
    await loadVersions();
  } catch (error) { msgError(error instanceof Error ? error.message : String(error)); }
  finally { savingPipeline.value = false; }
}
async function applyVersion(): Promise<void> {
  const version = historicalVersion.value;
  if (!version || !pipelineId.value) return;
  const content = version.content ?? "";
  if (!content.trim()) { msgError("该版本无配置内容，无法切换"); return; }
  try { await message.confirm(`将编排「${pipelineId.value}」切换为 v${version.version}？当前配置会先另存一版（新版本在上）。`, "切换编排版本", "切换"); } catch { return; }
  savingPipeline.value = true;
  try {
    await api.savePipeline(pipelineId.value, content);
    msgSuccess(`已切换到 v${version.version}（当前为新版本）`);
    versionValue.value = "current";
    await load();
    await loadVersions();
  } catch (error) { msgError(error instanceof Error ? error.message : String(error)); }
  finally { savingPipeline.value = false; }
}

/* 新增 Sink（写回当前管线 DSL 的 stages.default.sink） */
const sinkDialogVisible = ref(false);
const addingSink = ref(false);
const sinkForm = ref({ type: "", configText: "{}" });
const sinkTypeOptions = computed(() => {
  const names = new Set<string>();
  sinks.value.forEach((item) => names.add(item.type));
  (spi.value.sinks ?? []).forEach((item) => names.add(item.name));
  return [...names].filter(Boolean).sort();
});
function openSinkDialog(): void {
  if (!pipelineId.value) { msgError("请先绑定管线或创建直通编排后再添加 Sink"); return; }
  if (isPreviewingVersion.value) { msgError("正在查看历史版本，请先切回当前配置再新增 Sink"); return; }
  sinkForm.value = { type: sinkTypeOptions.value[0] ?? "realtime", configText: "{}" };
  sinkDialogVisible.value = true;
}
async function addSink(): Promise<void> {
  if (addingSink.value) return;
  const type = sinkForm.value.type.trim();
  if (!type) { msgError("请选择 Sink 类型"); return; }
  let config: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(sinkForm.value.configText.trim() || "{}");
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Sink 参数必须是 JSON 对象");
    config = parsed as Record<string, unknown>;
  } catch (error) { msgError(error instanceof Error ? error.message : String(error)); return; }
  if (!pipelineId.value) { msgError("请先绑定管线"); return; }
  const base = parseObj(selectedPipeline.value?.dsl);
  const existing = readPipelineSinks(base);
  if (existing.some((item) => item.type === type)) { msgError(`当前管线已包含同类型 Sink「${type}」`); return; }
  const next = writePipelineSinks(base, [...existing, { type, config: { ...config } }]);
  addingSink.value = true;
  try {
    await api.savePipeline(pipelineId.value, next);
    msgSuccess(`已新增 Sink「${type}」`);
    sinkDialogVisible.value = false;
    await load();
    await loadVersions();
  } catch (error) { msgError(error instanceof Error ? error.message : String(error)); }
  finally { addingSink.value = false; }
}

/** 订阅节点清单（仅 realtime Sink 才有订阅客户端参与） */
const subscriberChips = computed(() => (hasRealtimeSink.value ? subscriptions.value : []));

const passiveOptions = computed(() => ["HTTP", ...(spi.value.collectors ?? []).filter((item) => item.note === "passive").map((item) => item.name)]);
const activeOptions = computed(() => (spi.value.collectors ?? []).filter((item) => item.note === "active").map((item) => item.name));
const scriptEngines = computed(() => (spi.value.scripts ?? []).map((item) => item.name));
const selectedPipeline = computed(() => pipelines.value.find((row) => row.id === pipelineId.value));
function isSinkRegistered(type: string): boolean {
  return sinks.value.some((item) => item.type === type);
}

/** 结构化网络采集器（TCP/UDP/KCP/EIP）：表单字段落 config，其余主动类型仍走 JSON 文本 */
function isNetworkCollector(type: string): boolean {
  const key = (type ?? "").trim().toUpperCase();
  return key === "TCP" || key === "UDP" || key === "KCP" || key === "EIP";
}

function toDraft(spec: DlCollectorSpec): CollectorDraft {
  const config = spec.config ?? {};
  const kind = spec.kind === "active" ? "active" : "passive";
  const upper = (spec.type ?? "").trim().toUpperCase();
  return {
    key: nextCollectorKey(),
    kind,
    type: spec.type,
    sourcesText: (spec.sources ?? []).join(", "),
    capacity: typeof config.capacity === "number" ? config.capacity : 8192,
    engine: typeof config.engine === "string" ? config.engine : "groovy",
    script: typeof config.script === "string" ? config.script : "",
    mode: typeof config.mode === "string" ? config.mode : "script",
    interval: typeof config.interval === "number" ? config.interval : 5000,
    host: typeof config.host === "string" ? config.host : "127.0.0.1",
    port: typeof config.port === "number" ? config.port : upper === "EIP" ? 44818 : upper === "KCP" ? 19380 : 9100,
    request: typeof config.request === "string" ? config.request : "",
    timeout: typeof config.timeout === "number" ? config.timeout : typeof config.timeoutMillis === "number" ? config.timeoutMillis : 3000,
    topic: typeof config.topic === "string" ? config.topic : "data",
    clientId: typeof config.clientId === "string" ? config.clientId : "datalake-kcp",
    service: typeof config.service === "string" ? config.service : "0E",
    path: typeof config.path === "string" ? config.path : "20 04 24 01 2C 01",
    configText: isScriptCollector(spec.type) || spec.type === "HTTP" || isNetworkCollector(spec.type) ? "" : JSON.stringify(config, null, 2),
  };
}

function upperOf(type: string): string {
  return (type ?? "").trim().toUpperCase();
}

/** 是否脚本型主动采集器：只有 SCRIPT/GLUE 才写引擎/脚本配置，其余主动类型走通用参数 */
function isScriptCollector(type: string): boolean {
  const key = (type ?? "").trim().toUpperCase();
  return key === "SCRIPT" || key === "GLUE";
}

function toSpec(draft: CollectorDraft): DlCollectorSpec {
  const sources = draft.sourcesText.split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean);
  let config: Record<string, unknown> = {};
  const upper = (draft.type ?? "").trim().toUpperCase();
  if (draft.kind === "active" && isScriptCollector(draft.type)) {
    config = { engine: draft.engine, script: draft.script, mode: draft.mode, interval: draft.interval };
  } else if (draft.kind === "active" && upper === "KCP") {
    config = { host: draft.host, port: draft.port, topic: draft.topic, request: draft.request, timeout: draft.timeout, clientId: draft.clientId, interval: draft.interval };
  } else if (draft.kind === "active" && upper === "EIP") {
    config = { host: draft.host, port: draft.port, service: draft.service, path: draft.path, request: draft.request, timeout: draft.timeout, interval: draft.interval };
  } else if (draft.kind === "active" && (upper === "TCP" || upper === "UDP")) {
    config = upper === "TCP"
      ? { host: draft.host, port: draft.port, request: draft.request, connectTimeout: draft.timeout, maxLines: 1000, interval: draft.interval }
      : { host: draft.host, port: draft.port, request: draft.request, timeout: draft.timeout, interval: draft.interval };
  } else if (draft.kind === "active" && draft.configText.trim()) {
    try {
      const parsed: unknown = JSON.parse(draft.configText);
      config = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      throw new Error(`采集器 ${draft.type} 的实现参数不是合法 JSON`);
    }
  } else if (draft.type === "HTTP") {
    config = { capacity: draft.capacity };
  } else if (draft.configText.trim()) {
    try {
      const parsed: unknown = JSON.parse(draft.configText);
      config = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      throw new Error(`采集器 ${draft.type} 的实现参数不是合法 JSON`);
    }
  }
  return { kind: draft.kind, type: draft.type, config, sources };
}

function moveCollector(index: number, delta: number): void {
  const next = index + delta;
  if (next < 0 || next >= collectors.value.length) return;
  const [item] = collectors.value.splice(index, 1);
  collectors.value.splice(next, 0, item);
}

function addCollector(kind: "passive" | "active"): void {
  // 新建主动采集器固定默认 SCRIPT：SPI 目录顺序不稳定，不能用第一个选项冒充脚本采集器
  const type = kind === "active" ? (activeOptions.value.includes("SCRIPT") ? "SCRIPT" : (activeOptions.value[0] ?? "SCRIPT")) : "HTTP";
  collectors.value.push({
    key: nextCollectorKey(),
    kind,
    type,
    sourcesText: "",
    capacity: 8192,
    engine: scriptEngines.value.find((item) => /groovy/i.test(item)) ?? scriptEngines.value[0] ?? "groovy",
    script: "",
    mode: "script",
    interval: 5000,
    host: "127.0.0.1",
    port: upperOf(type) === "EIP" ? 44818 : upperOf(type) === "KCP" ? 19380 : 9100,
    request: "",
    timeout: 3000,
    topic: "data",
    clientId: "datalake-kcp",
    service: "0E",
    path: "20 04 24 01 2C 01",
    configText: "",
  });
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    await loadCollectors();
    const results = await Promise.allSettled([api.listPipelines(), api.listSinks(), api.getSpi(), api.listServices(), api.listSubscriptions(), api.listStages()]);
    const failed = results.slice(0, 4).filter((result): result is PromiseRejectedResult => result.status === "rejected");
    loadError.value = failed.length
      ? `配置数据读取失败：${failed.map((result) => (result.reason instanceof Error ? result.reason.message : String(result.reason))).filter((text, index, list) => list.indexOf(text) === index).join("；")}`
      : "";
    if (results[0].status === "fulfilled") pipelines.value = results[0].value;
    if (results[1].status === "fulfilled") sinks.value = results[1].value;
    if (results[2].status === "fulfilled") spi.value = results[2].value;
    if (results[4].status === "fulfilled") subscriptions.value = results[4].value;
    if (results[5].status === "fulfilled") stages.value = results[5].value;
    const routeId = initialRouteId;
    if (routeId !== "new") id.value = routeId;
    if (routeId !== "new" && results[3].status === "rejected") {
      // 编辑态取不到服务定义时不能落入下方空编辑表单，否则会以空管线/空采集器覆盖保存
      notFound.value = false;
      return;
    }
    if (routeId !== "new" && results[3].status === "fulfilled") {
      const existing = (results[3].value as DlService[]).find((row) => row.id === routeId);
      if (!existing) { notFound.value = true; return; }
      name.value = existing.name ?? "";
      pipelineId.value = existing.pipelineId;
      enabled.value = existing.enabled;
      collectors.value = existing.collectors.map(toDraft);
      runtime.value = existing.runtime ?? null;
    } else if (routeId === "new") {
      // 新建：不覆盖用户已输入的 ID/名称，只补默认管线与首个采集器
      if (!pipelineId.value) pipelineId.value = pipelines.value[0]?.id ?? "";
      if (!collectors.value.length) addCollector("passive");
    }
  } finally {
    loading.value = false;
  }
}

async function save(start: boolean): Promise<void> {
  if (saving.value) return;
  if (loadError.value) { msgError("配置定义尚未完整加载，已阻止保存；请刷新重试后确认内容"); return; }
  if (!id.value.trim() || id.value.trim() === "new") { msgError("服务 id 不能为空"); return; }
  if (!pipelineId.value) { msgError("请选择绑定的管线"); return; }
  if (!collectors.value.length) { msgError("至少配置一个采集器"); return; }
  if (collectors.value.some((item) => !item.sourcesText.trim())) {
    msgError("请填写采集器源标识（未绑定的采集器不会投递）");
    return;
  }
  let specs: DlCollectorSpec[];
  try {
    specs = collectors.value.map(toSpec);
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
    return;
  }
  if (!start && enabled.value) {
    try {
      await message.confirm("保存为停止态会先停掉正在运行的这个服务，确定保存？", "保存（停止态）", "保存并停止");
    } catch { return; }
  }
  saving.value = true;
  try {
    const saved = await api.saveService({ id: id.value, name: name.value || id.value, pipelineId: pipelineId.value, collectors: specs, enabled: start });
    if (start) {
      const services = await api.listServices().catch(() => []);
      const current = (services as DlService[]).find((row) => row.id === id.value);
      if (!saved.running && !current?.runtime?.running) {
        msgError(`已保存，但服务未真正启动（running=${String(saved.running)}）；请在服务管理里查看状态`);
        return;
      }
    }
    if (!start) {
      try { await api.stopService(id.value); }
      catch { msgError("已保存（停止态），但立即停止运行失败，请手动停止"); return; }
      // 后端保存/停止是两个请求：停止成功后回读运行态确认已停，避免名单仍为运行中却提示成功
      const services = await api.listServices().catch(() => []);
      const current = (services as DlService[]).find((row) => row.id === id.value);
      if (current?.runtime?.running) {
        msgError("已保存，停止请求已返回成功，但回读仍显示运行中；请在服务管理里确认状态");
        return;
      }
    }
    msgSuccess(start ? "服务已保存并启动" : "服务已保存（停止态）");
    await router.push("/datalake/services");
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
  } finally {
    saving.value = false;
  }
}

async function remove(): Promise<void> {
  if (isNew.value) return;
  try { await message.confirm(`删除服务「${name.value || id.value}」？`, "删除服务", "删除"); } catch { return; }
  try {
    await api.deleteService(id.value);
    msgSuccess("服务已删除");
    await router.push("/datalake/services");
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
  }
}

async function loadCollectors(): Promise<void> {
  try {
    globalCollectors.value = await api.listCollectors();
    collectorError.value = "";
  } catch (error) {
    collectorError.value = error instanceof Error ? error.message : String(error);
  }
}

async function refreshCollectors(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    await api.refreshCollectors();
    await loadCollectors();
    msgSuccess("已重新发现采集器");
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
  } finally {
    loading.value = false;
  }
}

async function bindGlobalCollector(): Promise<void> {
  const source = bindingForm.value.source.trim();
  const protocol = bindingForm.value.protocol;
  const target = bindingForm.value.pipelineId;
  if (!protocol || !source || !target || binding.value) {
    if (!protocol || !source || !target) msgError("请选择协议并填写源标识、目标管线");
    return;
  }
  binding.value = true;
  try {
    await api.bindCollector(protocol, source, target);
    bindingForm.value = { protocol: "", source: "", pipelineId: "" };
    msgSuccess(`已绑定 ${source} → ${target}`);
    await loadCollectors();
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
  } finally {
    binding.value = false;
  }
}

async function unbindGlobalCollector(protocol: string, source: string): Promise<void> {
  if (binding.value) return;
  try { await message.confirm(`解除「${source}」与管线的绑定？解绑后该源的数据将被丢弃。`, "解除绑定", "解绑"); } catch { return; }
  binding.value = true;
  try {
    await api.unbindCollector(protocol, source);
    msgSuccess(`已解绑 ${source}`);
    await loadCollectors();
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
  } finally {
    binding.value = false;
  }
}

function back(): void { void router.push("/datalake/services"); }
function goHistory(): void { void router.push({ path: "/datalake/history", query: { serviceId: id.value } }); }
function goSubscriptions(): void { void router.push("/datalake/subscriptions"); }

/** 运行态只读刷新：配置页不启停改配置，只呈现当前实例计数与逐采集器状态 */
async function refreshRuntime(): Promise<void> {
  if (isNew.value) return;
  runtimeError.value = "";
  try {
    const status = await api.listServices();
    const current = status.find((row) => row.id === id.value);
    runtime.value = current?.runtime ?? null;
  } catch (error) {
    runtimeError.value = error instanceof Error ? error.message : String(error);
  }
}

async function toggleRuntime(): Promise<void> {
  if (toggling.value || isNew.value) return;
  toggling.value = true;
  try {
    if (runtime.value?.running) await api.stopService(id.value);
    else await api.startService(id.value);
    msgSuccess(runtime.value?.running ? "已停止" : "已启动");
    await refreshRuntime();
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
  } finally {
    toggling.value = false;
  }
}

const passiveSources = computed(() =>
  collectors.value.flatMap((item) => (item.kind === "passive" ? item.sourcesText.split(/[,，\s]+/).map((value) => value.trim()).filter(Boolean) : [])),
);

async function sendIngest(source: string): Promise<void> {
  if (ingesting.value) return;
  const target = source.trim();
  if (!target) { msgError("先填写入站源标识"); return; }
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(ingestBody.value);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("请求体必须是 JSON 对象");
    payload = parsed as Record<string, unknown>;
  } catch (error) {
    msgError(error instanceof Error ? error.message : String(error));
    return;
  }
  ingesting.value = true;
  try {
    const result = await api.ingest(target, payload, ingestToken.value.trim() || undefined);
    const accepted = result && typeof result === "object"
      ? (result.accepted === true || result.ok === true || result.success === true || result.enqueued === true)
      : false;
    if (!accepted) {
      const detail = result && typeof result === "object" && "error" in result ? String((result as { error?: unknown }).error ?? "") : "";
      const fallback = detail || JSON.stringify(result, null, 2);
      ingestResult.value = `后端未确认受理：${fallback}`;
      msgError(`入站 ${target} 未被受理：${detail || "后端未返回受理确认（检查源绑定与服务运行态）"}`);
      return;
    }
    ingestResult.value = JSON.stringify(result, null, 2);
    msgSuccess(`入站 ${target} 已受理`);
  } catch (error) {
    ingestResult.value = error instanceof Error ? error.message : String(error);
    msgError(error instanceof Error ? error.message : String(error));
  } finally {
    ingesting.value = false;
  }
}

onMounted(() => { void load(); });
</script>

<template>
  <div class="dl-config data-workspace data-console" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <section class="dl-hero dl-cfg-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="runtime?.running ? (runtime?.degraded ? 'is-warn' : 'is-live') : 'is-idle'" />
          Service Config · 采集器实例 + 管线绑定
        </span>
        <h2 class="dl-hero__title">{{ isNew ? "新建" : "服务" }} <em>{{ isNew ? "服务" : "配置" }}</em></h2>
        <p class="dl-hero__sub">采集器按服务独立实例；编排与 Sink 在绑定的管线里维护，保存并启动后立即生效。</p>
        <div class="dl-hero__meta">
          <span class="dl-pill dl-pill--muted dl-mono">{{ isNew ? "未命名服务" : id }}</span>
          <span class="dl-pill" :class="runtime?.degraded ? 'dl-pill--warn' : (runtime?.running ? 'dl-pill--ok is-live' : 'dl-pill--muted')"><i />{{ runtime?.degraded ? "部分失败" : runtime?.running ? "运行中" : "已停止" }}</span>
          <span class="dl-pill dl-pill--muted">管线 {{ pipelineId || "未选择" }}</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ElButton :icon="ArrowLeft" aria-label="返回服务管理" @click="back" />
          <ElButton v-if="!isNew" type="danger" plain :icon="Delete" aria-label="删除服务" @click="remove">删除</ElButton>
          <ElButton :loading="toggling" :disabled="isNew" @click="toggleRuntime">{{ runtime?.running ? "停止" : "启动" }}</ElButton>
          <ElButton :loading="saving" @click="save(false)">保存（停止态）</ElButton>
          <ElButton type="primary" :loading="saving" @click="save(true)">保存并启动</ElButton>
        </div>
      </div>
    </section>

    <div class="dl-cfg-body">
      <ElEmpty v-if="loadError" :description="loadError" :image-size="80">
        <ElButton type="primary" @click="load">重试加载</ElButton>
      </ElEmpty>
      <ElEmpty v-else-if="notFound" description="服务不存在" :image-size="80" />

      <div v-else class="dl-cfg-grid">
      <ElCard class="dl-cfg-card dl-cfg-card--info" shadow="never">
        <template #header><span class="dl-cfg-card-title"><span class="dl-cfg-no">01</span>基本信息</span></template>
        <div class="dl-cfg-field">
          <label for="dl-service-id">服务 ID</label>
          <ElInput id="dl-service-id" v-model="id" :disabled="!isNew" placeholder="如 orders-service" />
        </div>
        <div class="dl-cfg-field">
          <label for="dl-service-name">展示名</label>
          <ElInput id="dl-service-name" v-model="name" placeholder="留空则用 ID" />
        </div>
        <div class="dl-cfg-field">
          <label>绑定管线</label>
          <ElSelect v-model="pipelineId" placeholder="选择管线（编排 + Sink）" style="width: 100%">
            <ElOption v-for="pipeline in pipelines" :key="pipeline.id" :label="pipeline.id" :value="pipeline.id" />
          </ElSelect>
        </div>
        <p class="dl-cfg-hint">当前状态：{{ enabled ? "期望启动（保存并启动后运行）" : "停止态" }}</p>
        <div v-if="!isNew" class="dl-cfg-runtime">
          <div class="dl-cfg-runtime-head">
            <span>运行态</span>
            <ReButton size="small" icon="Refresh" tip="刷新运行态" show-text :loading="toggling" @click="refreshRuntime">刷新</ReButton>
          </div>
          <p v-if="runtimeError" class="dl-cfg-hint">{{ runtimeError }}</p>
          <template v-else-if="runtime">
            <div class="dl-cfg-runtime-line">
              <ElTag size="small" :type="runtime.degraded ? 'warning' : runtime.running ? 'success' : 'info'">{{ runtime.degraded ? "部分失败" : runtime.running ? "运行中" : "已停止" }}</ElTag>
              <span>收 {{ runtime.received ?? 0 }} · 投 {{ runtime.delivered ?? 0 }} · 事件 {{ runtime.eventTotal ?? 0 }} · 失败 {{ runtime.failed ?? 0 }} · 丢弃 {{ runtime.dropped ?? 0 }}</span>
            </div>
            <p v-if="runtime.queueDepth" class="dl-cfg-hint">队列深度 {{ runtime.queueDepth }}</p>
            <p v-if="runtime.lastTraceId" class="dl-cfg-hint">最近 trace {{ runtime.lastTraceId }}</p>
            <div v-for="(collector, index) in runtime.collectors ?? []" :key="index" class="dl-cfg-runtime-collector">
              <ElTag size="small" :type="collector.running ? 'success' : 'info'">{{ collector.running ? "运行中" : "已停止" }}</ElTag>
              <span>{{ collector.type || collector.kind || "采集器" }}</span>
              <span v-if="collector.status" class="dl-cfg-hint">收 {{ collector.status.received ?? collector.status.eventCount ?? 0 }} · 投 {{ collector.status.delivered ?? 0 }} · 失败 {{ collector.status.failed ?? collector.status.failureCount ?? 0 }} · 丢弃 {{ collector.status.dropped ?? collector.status.skipped ?? 0 }}<template v-if="collector.status.queueDepth"> · 队列 {{ collector.status.queueDepth }}</template></span>
            </div>
          </template>
          <p v-else class="dl-cfg-hint">暂无运行态（服务尚未启动或列表未返回）</p>
        </div>
      </ElCard>

      <ElCard id="sec-collectors" class="dl-cfg-card dl-cfg-card--collectors" shadow="never">
        <template #header>
          <div class="dl-cfg-card-head">
            <span class="dl-cfg-card-title"><span class="dl-cfg-no">02</span>采集器（{{ collectors.length }}）</span>
            <div class="dl-cfg-head-actions">
              <ReButton size="small" icon="Plus" tip="添加被动采集器（HTTP 入站等）" show-text @click="addCollector('passive')">被动</ReButton>
              <ReButton size="small" icon="Plus" tip="添加主动采集器（TCP/UDP/KCP/EIP/Modbus/脚本）" show-text @click="addCollector('active')">主动</ReButton>
            </div>
          </div>
        </template>
        <ElEmpty v-if="!collectors.length" description="还没有采集器" :image-size="64" />
        <div v-for="(collector, index) in collectors" :key="collector.key" class="dl-cfg-collector" :class="[`is-${collector.kind}`, { 'is-picked': activeNodeKey === `collector-${index}` }]">
          <div class="dl-cfg-collector-head">
            <ElTag size="small" :type="collector.kind === 'active' ? 'warning' : 'success'">{{ collector.kind === "active" ? "主动" : "被动" }}</ElTag>
            <ElSelect v-model="collector.type" style="width: 170px">
              <ElOption v-for="option in (collector.kind === 'active' ? activeOptions : passiveOptions)" :key="option" :label="option" :value="option" />
            </ElSelect>
            <ElInput v-model="collector.sourcesText" class="dl-cfg-sources" placeholder="源标识，逗号分隔，如 svc.src" aria-label="采集器源标识" />
            <ReButton layout="square" icon="ArrowUp" tip="上移采集器" :aria-label="`上移采集器 ${index + 1}`" :disabled="index === 0" @click="moveCollector(index, -1)" />
            <ReButton layout="square" icon="ArrowDown" tip="下移采集器" :aria-label="`下移采集器 ${index + 1}`" :disabled="index === collectors.length - 1" @click="moveCollector(index, 1)" />
            <ReButton layout="square" icon="CopyDocument" tip="复制采集器" :aria-label="`复制采集器 ${index + 1}`" @click="collectors.splice(index + 1, 0, cloneCollector(collector))" />
            <ReButton layout="square" type="danger" icon="Delete" tip="移除采集器" :aria-label="`移除采集器 ${index + 1}`" @click="collectors.splice(index, 1)" />
          </div>
          <div v-if="collector.type === 'HTTP' && collector.kind === 'passive'" class="dl-cfg-subfield">
            <span>队列容量</span>
            <ElInputNumber v-model="collector.capacity" :min="16" :max="65536" :step="256" controls-position="right" />
          </div>
          <div v-else-if="collector.kind === 'active' && (upperOf(collector.type) === 'TCP' || upperOf(collector.type) === 'UDP' || upperOf(collector.type) === 'KCP' || upperOf(collector.type) === 'EIP')" class="dl-cfg-subfield dl-cfg-subfield--active">
            <span>主机</span>
            <ElInput v-model="collector.host" style="width: 150px" aria-label="采集器主机" />
            <span>端口</span>
            <ElInputNumber v-model="collector.port" :min="1" :max="65535" :step="1" controls-position="right" />
            <span>间隔(ms)</span>
            <ElInputNumber v-model="collector.interval" :min="200" :step="500" controls-position="right" />
            <span>超时(ms)</span>
            <ElInputNumber v-model="collector.timeout" :min="200" :step="500" controls-position="right" />
          </div>
          <div v-if="collector.kind === 'active' && (upperOf(collector.type) === 'TCP' || upperOf(collector.type) === 'UDP' || upperOf(collector.type) === 'KCP' || upperOf(collector.type) === 'EIP')" class="dl-cfg-subfield">
            <span>请求</span>
            <ElInput v-model="collector.request" class="dl-cfg-script" :placeholder="upperOf(collector.type) === 'EIP' ? '附加 CIP 字节（十六进制串，留空只发服务码+路径）' : '请求文本（留空则空请求）'" aria-label="采集器请求" />
          </div>
          <div v-if="collector.kind === 'active' && upperOf(collector.type) === 'KCP'" class="dl-cfg-subfield">
            <span>主题</span>
            <ElInput v-model="collector.topic" style="width: 140px" aria-label="KCP 主题" />
            <span>客户端标识</span>
            <ElInput v-model="collector.clientId" style="width: 160px" aria-label="KCP 客户端标识" />
          </div>
          <div v-if="collector.kind === 'active' && upperOf(collector.type) === 'EIP'" class="dl-cfg-subfield">
            <span>服务码</span>
            <ElInput v-model="collector.service" style="width: 90px" aria-label="EIP CIP 服务码" />
            <span>CIP 路径</span>
            <ElInput v-model="collector.path" class="dl-cfg-script" placeholder="如 20 04 24 01 2C 01" aria-label="EIP CIP 路径" />
          </div>
          <div v-else-if="collector.kind === 'active' && isScriptCollector(collector.type)" class="dl-cfg-subfield dl-cfg-subfield--active">
            <span>引擎</span>
            <ElSelect v-model="collector.engine" style="width: 140px">
              <ElOption v-for="engine in scriptEngines" :key="engine" :label="engine" :value="engine" />
            </ElSelect>
            <span>模式</span>
            <ElSelect v-model="collector.mode" style="width: 110px">
              <ElOption label="纯脚本" value="script" />
              <ElOption label="脚本转 bean" value="bean" />
            </ElSelect>
            <span>间隔(ms)</span>
            <ElInputNumber v-model="collector.interval" :min="200" :step="500" controls-position="right" />
            <ElInput v-model="collector.script" class="dl-cfg-script" placeholder="脚本路径（194 上可读的文件）" aria-label="脚本路径" />
          </div>
          <div v-else class="dl-cfg-subfield">
            <span>实现参数(JSON)</span>
            <ElInput v-model="collector.configText" type="textarea" :rows="2" placeholder="{ }" aria-label="采集器实现参数" />
          </div>
        </div>
      </ElCard>

      <div class="dl-cfg-wide dl-cfg-wide--pulse">
        <ElCard id="sec-pulse" class="dl-cfg-card dl-cfg-card--pulse" shadow="never">
          <template #header>
            <div class="dl-cfg-card-head">
              <span class="dl-cfg-card-title"><span class="dl-cfg-no">03</span>实时脉搏 · ReFlowGraph</span>
              <span class="dl-cfg-live" :class="{ 'is-on': pulseActive, 'is-run': runtime?.running }"><i />{{ pulseActive ? "数据流动中" : runtime?.running ? "实时监听中" : "服务未运行" }}</span>
              <div class="dl-cfg-head-actions">
                <ReButton v-if="!isNew" size="small" icon="Clock" tip="查看本服务的数据历史" show-text @click="goHistory">数据历史</ReButton>
              </div>
            </div>
          </template>
          <p class="dl-cfg-hint">采集器 → 处理子进程（过滤 / 解析 / 清洗 / 标准化 / 决策）→ Sink → 订阅客户端，来自当前编排的实时数据；有流量时高亮活动的前 3 条连线。点击任意节点可定位到下方对应配置区。</p>
          <div class="dl-cfg-pulse-shell">
            <DlServicePulse
              :service="pulseService"
              :dsl="currentDsl"
              :subscribers="subscriptions"
              :sinks="sinks"
              :active="pulseActive"
              height="272px"
              :compact="false"
              :fit="true"
              @node-click="onPulseNodeClick"
            />
          </div>
        </ElCard>
      </div>

      <div id="sec-pipeline" class="dl-cfg-wide dl-cfg-wide--pipeline">
        <ElCard class="dl-cfg-card dl-cfg-card--pipeline" shadow="never">
          <template #header>
            <div class="dl-cfg-card-head">
              <span class="dl-cfg-card-title"><span class="dl-cfg-no">04</span>编排配置</span>
              <span class="dl-cfg-pipe-chip" :class="{ 'is-empty': !selectedPipeline }">{{ pipelineId || "未绑定管线" }}</span>
              <div class="dl-cfg-head-actions">
                <ElSelect v-model="versionValue" class="dl-cfg-version" :loading="versionsLoading" placeholder="版本" aria-label="编排版本切换">
                  <ElOption v-for="option in pipelineVersionsOptions" :key="option.value" :label="option.label" :value="option.value" />
                </ElSelect>
                <ElButton v-if="isPreviewingVersion" size="small" type="warning" plain :loading="savingPipeline" @click="applyVersion">切换到此版本</ElButton>
                <ReButton size="small" icon="EditPen" tip="用编排器编辑处理段与 Sink" show-text :disabled="!pipelineId" @click="openPipelineEditor">编辑编排</ReButton>
                <ReButton size="small" icon="Plus" tip="向当前编排追加一个 Sink" show-text :disabled="!pipelineId" @click="openSinkDialog">新增 Sink</ReButton>
                <ReButton v-if="!selectedPipeline" size="small" icon="MagicStick" tip="创建处理段全空的直通编排并绑定当前服务" show-text :loading="savingPipeline" @click="createPassThrough">创建直通编排</ReButton>
              </div>
            </div>
          </template>
          <div v-if="isPreviewingVersion" class="dl-cfg-version-note">
            <ElTag size="small" type="warning">历史版本 v{{ historicalVersion?.version }}</ElTag>
            <span>只读预览（{{ historicalVersion?.operator || "未知操作者" }} · {{ historicalVersion?.createdAt || "—" }}）：脉搏图同步展示该版本内容；点「切换到此版本」将把它恢复为新的当前配置。</span>
          </div>
          <p v-if="!pipelineId" class="dl-cfg-hint">当前服务尚未绑定管线：点右上「创建直通编排」生成默认全过（所有处理段为空）的编排并绑定，或先在「基本信息」里选择已有管线。</p>
          <div v-else class="dl-cfg-flowline" :class="{ 'is-preview': isPreviewingVersion }">
            <template v-if="passThrough">
              <span class="dl-cfg-flow-pass"><i />直通 · 默认全部通过</span>
            </template>
            <template v-for="group in stageSummary" :key="group.key">
              <span class="dl-cfg-flow-group">
                <em>{{ group.label }}</em>
                <button
                  v-for="(item, index) in group.items"
                  :key="`${group.key}-${index}`"
                  type="button"
                  class="dl-cfg-flow-chip"
                  :class="{ 'is-picked': activeNodeKey === `stage-${group.key}-${index}` }"
                  :title="`${group.label} · ${item.type}`"
                  @click="activeNodeKey = `stage-${group.key}-${index}`"
                >{{ item.type }}</button>
              </span>
              <span class="dl-cfg-flow-arrow" aria-hidden="true">→</span>
            </template>
            <span class="dl-cfg-flow-sinks">
              <template v-if="sinkSummary.length">
                <button
                  v-for="(sink, index) in sinkSummary"
                  :key="`${sink.type}-${index}`"
                  type="button"
                  class="dl-cfg-flow-chip dl-cfg-flow-chip--sink"
                  :class="{ 'is-picked': activeNodeKey === `sink-${index}`, 'is-missing': !isSinkRegistered(sink.type) }"
                  :title="`Sink ${sink.type}`"
                  @click="activeNodeKey = `sink-${index}`"
                >{{ sink.type }}<small>{{ isSinkRegistered(sink.type) ? (sink.config.table ? String(sink.config.table) : "已注册") : "未注册" }}</small></button>
              </template>
              <button v-else type="button" class="dl-cfg-flow-chip dl-cfg-flow-chip--add" title="新增 Sink" @click="openSinkDialog">+ 新增 Sink</button>
            </span>
            <template v-if="hasRealtimeSink">
              <span class="dl-cfg-flow-arrow" aria-hidden="true">→</span>
              <span id="sec-subscribers" class="dl-cfg-flow-subs">
                <em>订阅客户端</em>
                <template v-if="subscriberChips.length">
                  <button
                    v-for="sub in subscriberChips"
                    :key="sub.subscriberId"
                    type="button"
                    class="dl-cfg-flow-chip dl-cfg-flow-chip--sub"
                    :class="{ 'is-picked': activeNodeKey === `sub-${sub.subscriberId}`, 'is-missing': !sub.enabled }"
                    @click="activeNodeKey = `sub-${sub.subscriberId}`"
                  >{{ sub.subscriberId }}</button>
                </template>
                <small v-else class="dl-cfg-flow-empty">暂无订阅客户端</small>
              </span>
            </template>
          </div>
          <div class="dl-cfg-pipe-foot">
            <span class="dl-cfg-hint">
              {{ passThrough ? "处理段为空：入站数据默认全部通过，直接投递给 Sink。" : `共 ${stageSummary.reduce((sum, group) => sum + group.items.length, 0)} 个处理器 · ${sinkSummary.length} 个 Sink。` }}
              已保留 {{ versions.length }} 个历史版本{{ versions.length > 1 ? "，可在右上角切换预览并恢复" : "" }}。
            </span>
            <ReButton size="small" icon="Bell" tip="查看订阅客户端注册表" show-text @click="goSubscriptions">订阅客户端</ReButton>
          </div>
        </ElCard>
      </div>

      <ElCard class="dl-cfg-card dl-cfg-card--global" shadow="never">
        <template #header>
          <div class="dl-cfg-card-head">
            <span class="dl-cfg-card-title"><span class="dl-cfg-no">05</span>全局采集器绑定</span>
            <ReButton size="small" icon="Refresh" tip="重新发现宿主可用的全局采集器" show-text :loading="loading" @click="refreshCollectors">重新发现</ReButton>
          </div>
        </template>
        <p class="dl-cfg-hint">全局采集器按「源 → 管线」投递，与本服务内采集器实例并存；未装对应实现时此处为空。绑定后上游推送会进入目标管线。</p>
        <ElAlert v-if="collectorError" :title="collectorError" description="读取失败时保留上一次快照，可点重新发现重试。" type="error" :closable="false" show-icon />
        <ElEmpty v-else-if="!globalCollectors.length" description="没有可用的被动采集器，可在宿主安装对应实现（HTTP / MQTT 等）" :image-size="64" />
        <div v-else class="dl-cfg-global-list">
          <article v-for="collector in globalCollectors" :key="collector.protocol" class="dl-cfg-global">
            <header>
              <ElTag :type="collector.running ? 'success' : 'info'" size="small">{{ collector.running ? "运行中" : "已停止" }}</ElTag>
              <strong>{{ collector.protocol }}</strong>
              <span class="dl-cfg-global-meta">队列 {{ collector.status?.queueDepth ?? 0 }} · 收 {{ collector.status?.received ?? 0 }} · 投递 {{ collector.status?.delivered ?? 0 }} · 失败 {{ collector.status?.failed ?? 0 }} · 丢弃 {{ collector.status?.dropped ?? 0 }}</span>
            </header>
            <div v-if="Object.keys(collector.mappings ?? {}).length" class="dl-cfg-global-mappings">
              <div v-for="(mappedPipeline, source) in (collector.mappings ?? {})" :key="source" class="dl-cfg-global-row">
                <code>{{ source }}</code><span>→</span><ElTag size="small" type="primary">{{ mappedPipeline }}</ElTag>
                <ReButton layout="square" type="danger" icon="Delete" tip="解绑" :aria-label="`解绑 ${source}`" :disabled="binding" @click="unbindGlobalCollector(collector.protocol, String(source))" />
              </div>
            </div>
            <p v-else class="dl-cfg-hint">尚未绑定任何源，外部推送不会投递。</p>
          </article>
        </div>
        <div class="dl-cfg-global-bind">
          <ElSelect v-model="bindingForm.protocol" placeholder="选择协议" aria-label="绑定协议">
            <ElOption v-for="collector in globalCollectors" :key="collector.protocol" :label="collector.protocol" :value="collector.protocol" />
          </ElSelect>
          <ElInput v-model="bindingForm.source" placeholder="源标识，如 device.events" aria-label="绑定源标识" />
          <ElSelect v-model="bindingForm.pipelineId" placeholder="选择管线" aria-label="绑定目标管线">
            <ElOption v-for="pipeline in pipelines" :key="pipeline.id" :label="pipeline.id" :value="pipeline.id" />
          </ElSelect>
          <ElButton type="primary" :loading="binding" :disabled="!globalCollectors.length || !pipelines.length" @click="bindGlobalCollector">绑定</ElButton>
        </div>
      </ElCard>

      <ElCard class="dl-cfg-card dl-cfg-card--ingest" shadow="never">
        <template #header><span class="dl-cfg-card-title"><span class="dl-cfg-no">06</span>入站联调</span></template>
        <p class="dl-cfg-hint">向已绑定源的 HTTP 入站采集器发一条真实事件；未绑定或未运行时后端会明确拒绝，结果以响应为准。</p>
        <div v-if="passiveSources.length" class="dl-cfg-ingest-sources">
          <ElTag v-for="source in passiveSources" :key="source" size="small" class="dl-cfg-ingest-chip" @click="ingestSource = source">{{ source }}</ElTag>
        </div>
        <div class="dl-cfg-field">
          <label for="dl-ingest-source">源标识</label>
          <ElInput id="dl-ingest-source" v-model="ingestSource" placeholder="如 svc.src（可点上方源填入）" />
        </div>
        <div class="dl-cfg-field">
          <label for="dl-ingest-token">入站令牌（可选）</label>
          <ElInput id="dl-ingest-token" v-model="ingestToken" type="password" placeholder="后端配置了 datalake.inbound.token 时必填" show-password />
        </div>
        <div class="dl-cfg-field">
          <label for="dl-ingest-body">请求体（JSON 对象）</label>
          <ElInput id="dl-ingest-body" v-model="ingestBody" type="textarea" :rows="5" placeholder="{ }" aria-label="入站请求体" />
        </div>
        <pre v-if="ingestResult" class="dl-cfg-ingest-result">{{ ingestResult }}</pre>
        <div class="dl-cfg-ingest-actions">
          <ElButton type="primary" :loading="ingesting" @click="sendIngest(ingestSource)">发送事件</ElButton>
        </div>
      </ElCard>
      </div>
    </div>

    <ElDialog v-model="sinkDialogVisible" title="新增 Sink" width="500px" append-to-body>
      <p class="dl-cfg-hint dl-cfg-dialog-hint">Sink 将追加到管线「{{ pipelineId }}」的 <code>stages.default.sink</code>，同类型 Sink 只保留一个。</p>
      <div class="dl-cfg-field">
        <label for="dl-sink-type">Sink 类型</label>
        <ElSelect id="dl-sink-type" v-model="sinkForm.type" filterable allow-create default-first-option placeholder="选择或输入已注册的 Sink 类型" style="width: 100%">
          <ElOption v-for="type in sinkTypeOptions" :key="type" :label="type" :value="type" />
        </ElSelect>
      </div>
      <div class="dl-cfg-field">
        <label for="dl-sink-config">实现参数（JSON 对象）</label>
        <ElInput id="dl-sink-config" v-model="sinkForm.configText" type="textarea" :rows="5" placeholder='如 { "table": "dl_orders" }' aria-label="Sink 实现参数" />
      </div>
      <template #footer>
        <ElButton @click="sinkDialogVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="addingSink" @click="addSink">添加 Sink</ElButton>
      </template>
    </ElDialog>

    <PipelineEditor ref="pipelineEditor" :sinks="sinks" :stages="stages" :pipelines="pipelines" :saving="savingPipeline" @save="savePipelineFromEditor" />
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-config { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: var(--dl-space-3); overflow: hidden; color: var(--text-primary); padding-right: var(--dl-space-1); }
.dl-cfg-hero { flex: 0 0 auto; }
.dl-cfg-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 2px 8px 0; }
.dl-cfg-grid { display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); gap: var(--dl-space-4); align-items: start; }
.dl-cfg-card { min-width: 0; border-radius: var(--radius-xl); border-color: var(--border-subtle); background: var(--bg-container); box-shadow: var(--shadow-sm); overflow: hidden; }
.dl-cfg-card :deep(.el-card__header) { padding: var(--dl-space-3) var(--dl-space-4); border-bottom: 1px solid var(--border-subtle); background: var(--bg-container); }
.dl-cfg-card :deep(.el-card__body) { padding: var(--dl-space-4); }
.dl-cfg-card--info { grid-column: 1; grid-row: 1; }
.dl-cfg-card--collectors { grid-column: 2; grid-row: 1; }
.dl-cfg-wide { min-width: 0; }
.dl-cfg-wide--pulse { grid-column: 1 / -1; grid-row: 2; }
.dl-cfg-wide--pipeline { grid-column: 1 / -1; grid-row: 3; }
.dl-cfg-card--ingest { grid-column: 1; grid-row: 4; }
.dl-cfg-card--global { grid-column: 2; grid-row: 4; }

/* 实时脉搏 */
.dl-cfg-live { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-tertiary); font-size: 11.5px; font-weight: 600; }
.dl-cfg-live i { width: 7px; height: 7px; border-radius: 50%; background: var(--text-tertiary); }
.dl-cfg-live.is-run i { background: var(--status-success); }
.dl-cfg-live.is-on { color: var(--brand-600); border-color: var(--brand-300); background: var(--brand-50); }
.dl-cfg-live.is-on i { background: var(--brand-500); animation: dl-cfg-live-pulse 1.1s var(--ease-out) infinite; }
@keyframes dl-cfg-live-pulse { from { box-shadow: 0 0 0 0 var(--brand-300); } to { box-shadow: 0 0 0 6px transparent; } }
.dl-cfg-pulse-shell { margin-top: 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); background: var(--bg-fill); overflow: hidden; }

/* 编排配置 */
.dl-cfg-pipe-chip { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary); font-family: var(--font-family-mono); font-size: 11.5px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-cfg-pipe-chip.is-empty { color: var(--text-tertiary); border-style: dashed; }
.dl-cfg-version { width: 190px; }
.dl-cfg-version-note { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; padding: 9px 12px; border: 1px solid var(--border-subtle); border-left: 3px solid var(--status-warning); border-radius: var(--radius-md); background: var(--bg-fill); color: var(--text-secondary); font-size: 12px; line-height: 1.55; }
.dl-cfg-flowline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 12px 14px; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); background: var(--bg-fill); }
.dl-cfg-flowline.is-preview { border-style: dashed; }
.dl-cfg-flow-pass { display: inline-flex; align-items: center; gap: 7px; height: 28px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--brand-300); background: var(--brand-50); color: var(--brand-600); font-size: 12px; font-weight: 650; }
.dl-cfg-flow-pass i { width: 7px; height: 7px; border-radius: 50%; background: var(--brand-500); }
.dl-cfg-flow-group, .dl-cfg-flow-subs, .dl-cfg-flow-sinks { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dl-cfg-flow-group em, .dl-cfg-flow-subs em { font-style: normal; font-size: 11px; font-weight: 650; letter-spacing: 0.02em; color: var(--text-tertiary); }
.dl-cfg-flow-arrow { color: var(--text-tertiary); font-size: 13px; font-family: var(--font-family-mono); }
.dl-cfg-flow-chip { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-secondary); font-family: var(--font-family-mono); font-size: 11.5px; font-weight: 600; cursor: pointer; transition: border-color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out); }
.dl-cfg-flow-chip small { font-size: 10.5px; font-weight: 500; color: var(--text-tertiary); }
.dl-cfg-flow-chip:hover { border-color: var(--brand-300); color: var(--brand-600); }
.dl-cfg-flow-chip.is-picked { border-color: var(--brand-400); background: var(--brand-50); color: var(--brand-600); }
.dl-cfg-flow-chip.is-missing { border-style: dashed; color: var(--text-tertiary); }
.dl-cfg-flow-chip--sink { border-color: var(--brand-300); }
.dl-cfg-flow-chip--add { border-style: dashed; border-color: var(--brand-300); color: var(--brand-600); }
.dl-cfg-flow-empty { font-size: 11.5px; color: var(--text-tertiary); }
.dl-cfg-pipe-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 12px; }
.dl-cfg-dialog-hint { margin-bottom: 12px; }
.dl-cfg-dialog-hint code { font-family: var(--font-family-mono); color: var(--text-secondary); }
.dl-cfg-card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dl-cfg-card-title { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 680; letter-spacing: -0.01em; color: var(--text-primary); }
.dl-cfg-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 22px;
  padding: 0 7px;
  border-radius: 7px;
  background: var(--brand-50);
  color: var(--brand-600);
  border: 1px solid var(--brand-300);
  font-family: var(--font-family-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.dl-cfg-head-actions { margin-left: auto; display: flex; gap: 8px; flex-wrap: wrap; }
.dl-cfg-field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }
.dl-cfg-field label { color: var(--text-secondary); font-size: 12px; font-weight: 600; }
.dl-cfg-hint { margin: 0; color: var(--text-tertiary); font-size: 12px; line-height: 1.65; }

/* 采集器子卡 */
.dl-cfg-collector {
  position: relative;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  padding: 12px 14px 12px 17px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 12px;
  overflow: hidden;
  transition: border-color var(--duration-fast) var(--ease-out);
}
.dl-cfg-collector::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--brand-400); }
.dl-cfg-collector.is-active::before { background: var(--status-warning); }
.dl-cfg-collector:hover { border-color: var(--brand-300); }
.dl-cfg-collector.is-picked { border-color: var(--brand-400); background: var(--brand-50); box-shadow: inset 0 0 0 1px var(--brand-300); }
.dl-cfg-collector-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-bottom: 9px; border-bottom: 1px dashed var(--border-subtle); }
.dl-cfg-sources { flex: 1 1 180px; min-width: 140px; }
.dl-cfg-subfield { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--text-tertiary); }
.dl-cfg-subfield > span { font-weight: 550; white-space: nowrap; }
.dl-cfg-script { flex: 1 1 220px; }

/* 运行态 */
.dl-cfg-runtime {
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-fill);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dl-cfg-runtime-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 650; color: var(--text-secondary); }
.dl-cfg-runtime-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--text-secondary); }
.dl-cfg-runtime-collector { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; padding-top: 7px; border-top: 1px dashed var(--border-subtle); }

/* 全局采集器 */
.dl-cfg-global-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; margin-top: 12px; }
.dl-cfg-global { border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 12px 14px; background: var(--bg-container); display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dl-cfg-global header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dl-cfg-global header strong { font-size: 13px; font-weight: 700; color: var(--text-primary); }
.dl-cfg-global-meta { flex: 1 1 100%; color: var(--text-tertiary); font-size: 11px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.dl-cfg-global-mappings { display: flex; flex-direction: column; gap: 6px; }
.dl-cfg-global-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; background: var(--bg-fill); border-radius: var(--radius-sm); min-width: 0; }
.dl-cfg-global-row code { font-family: var(--font-family-mono); font-size: 11.5px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-cfg-global-bind { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--border-subtle); }
.dl-cfg-global-bind > :first-child { flex: 0 1 170px; }
.dl-cfg-global-bind > :nth-child(2) { flex: 1 1 200px; }
.dl-cfg-global-bind > :nth-child(3) { flex: 0 1 200px; }

/* 入站联调 */
.dl-cfg-ingest-sources { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.dl-cfg-ingest-chip { cursor: pointer; }
.dl-cfg-ingest-result {
  margin: 0 0 12px;
  padding: 12px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--terminal-bg);
  color: var(--terminal-fg);
  white-space: pre-wrap;
  word-break: break-all;
  font-family: var(--font-family-mono);
  font-size: 12px;
  line-height: 1.6;
  max-height: 220px;
  overflow: auto;
}
.dl-cfg-ingest-actions { display: flex; justify-content: flex-end; }

@media (max-width: 1100px) {
  .dl-cfg-grid { grid-template-columns: minmax(0, 1fr); }
  .dl-cfg-card--info, .dl-cfg-card--ingest, .dl-cfg-card--collectors, .dl-cfg-card--global, .dl-cfg-wide--pulse, .dl-cfg-wide--pipeline { grid-column: auto; grid-row: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-cfg-collector, .dl-cfg-flow-chip { transition: none; }
  .dl-cfg-live.is-on i { animation: none; }
}
</style>
