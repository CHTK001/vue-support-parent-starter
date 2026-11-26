<!--
  数据中台控制室（datalake 管理面）— V1「深空控制室」koi 令牌版。

  版式：单页控制室布局（KPI 总览 → 实时数据流拓扑 → 管线清单 → 订阅器/Sink），
  替代原四页签；信息不缺失，四个页签的内容全部保留在对应区块中。

  数据口径（禁止 mock）：全部数据来自 /v2/datalake/** 真实出参，页面不内置任何
  假数据——
  - KPI：stats.total / pipelines / subscribers / sinks；
  - 拓扑：连线是真实「管线 → Sink」投递关系（解析自管线 DSL），节点为真实
    管线 ID 与已注册 Sink（随 SPI 注册变化）；
  - 管线清单：支持按 ID / Sink 类型筛选与排序（前端计算，数据真实）；
  - 管线详情：走 GET /v2/datalake/pipelines/{id} 真实端点；
  - 订阅器 / Sink：清单原样展示。
  交互能力：新建 / 编辑 / 删除（二次确认）/ 批量删除（表格勾选 + 二次确认）/ 克隆（DSL 预填 + 自动去重 ID）、
  新建模板库（空白 / JDBC 落库 / 实时统计 / 日志投递骨架，属输入辅助而非假数据）、
  编辑器「表单模式」（结构化编辑 Sink 投递链，其余 DSL 字段保持原样）与「JSON 模式」双切换、
  JSON 文件导入（逐条走真实保存端点，覆盖前确认）/ 导出（全部或仅勾选行下载）、
  清单前端分页（页码 / 每页条数）、KPI/清单自动刷新（可选档位，静默轮询）、
  Sink 反查（某 Sink 被哪些管线投递，解析自真实 DSL）、空态引导新建。
  拓扑：管线节点可点开详情（键盘可达）；连线粗细 / 深浅按各管线投递量占比着色
  （真实计数归一化，仅视觉对比）；超出展示上限的管线可点「+N 条管线」展开 / 收起。
  后端暂无「管线运行状态 / 时间窗趋势」端点，故不展示状态灯与趋势图（不做假数据）。

  口径说明（如实陈述）：当前引擎执行管线中的 source 读取与 sink 投递阶段；
  filter / parser / cleaner / standardizer 等中间阶段为后续规划，配置项暂不参与
  运行。运行计数来自 StatisticSink，未注册统计 Sink 时按 0 展示。

  后端端点：spring-support-datalake-starter 的 /v2/datalake/**，仅当宿主
  datalake.enabled=true 时装配；未启用时端点 404，本页呈现「数据中台未启用」空态。
  鉴权走宿主统一接口鉴权（Bearer accessToken），删除等变更操作均有二次确认。

  样式：颜色 / 阴影 / 圆角一律引用 koi 设计令牌（packages/theme tokens），
  组件变量使用 koi 主题映射后的 --el-*；业务样式不硬编码色值。
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import {
  ElAlert,
  ElButton,
  ElDialog,
  ElEmpty,
  ElInput,
  ElOption,
  ElPagination,
  ElRadioButton,
  ElRadioGroup,
  ElSelect,
  ElTable,
  ElTableColumn,
  ElTag,
} from "element-plus";
import { CopyDocument, Delete, Download, Edit, Plus, Refresh, Search, Upload, View } from "@element-plus/icons-vue";
import { message, msgError, msgSuccess } from "@repo/core";
import ReDrawer from "@repo/ui/re-drawer";
import ReTime from "@repo/ui/re-time";
import { readPipelineSinks, writePipelineSinks } from "../utils/pipelineForm";
import type { PipelineSinkForm } from "../utils/pipelineForm";
import {
  DatalakeError,
  createDatalakeApi,
} from "../api/datalakeApi";
import type {
  DatalakePipeline,
  DatalakePipelineDetail,
  DatalakeSink,
  DatalakeStats,
  DatalakeSubscriber,
} from "../types/datalake";

defineOptions({ name: "DatalakeConsole" });
const props = withDefaults(defineProps<{ apiBase?: string; embedded?: boolean }>(), { apiBase: "", embedded: false });
const { deletePipeline, getPipeline, getStats, listPipelines, listSinks, listSubscribers, savePipeline } = createDatalakeApi(props.apiBase);

/** 整页加载态 */
const loading = ref(false);
/** 加载失败信息（非 404 的失败；404 走 notEnabled 空态） */
const loadError = ref("");
/** 后端未启用数据中台（端点 404） */
const notEnabled = ref(false);
/** 最近一次拉取到数据的时间（含自动刷新），用于页头刷新反馈 */
const lastRefreshedAt = ref("");

/** 管线清单 */
const pipelines = ref<DatalakePipeline[]>([]);
/** 运行统计快照 */
const stats = ref<DatalakeStats | null>(null);
/** 订阅器清单 */
const subscribers = ref<DatalakeSubscriber[]>([]);
/** Sink 清单 */
const sinks = ref<DatalakeSink[]>([]);

/** 新建/编辑弹层 */
const editorVisible = ref(false);
/** 是否在编辑既有管线（true 时 id 不可改） */
const editingId = ref(false);
const editorId = ref("");
const editorDsl = ref("");
const editorSaving = ref(false);
/** 编辑器模式：form=结构化表单（编辑 Sink 投递链）/ json=完整 DSL 文本 */
const editorMode = ref<"form" | "json">("form");
/** 表单模式下的 Sink 投递链（仅编辑 stages.default.sink，其余 DSL 字段保持原样） */
const formSinks = ref<PipelineSinkForm[]>([]);
/** 进入表单模式时解析出的 DSL 基座（保留 filter/parser 等字段）；DSL 无法解析时为 null */
const formBase = ref<Record<string, unknown> | null>(null);
/** 当前选中的模板 key（仅新建时可选，用于高亮） */
const activeTemplateKey = ref("");

/** 新建管线模板库：与真实 DSL 结构一致的输入骨架（数据仍由用户填写、后端权威校验） */
interface DslTemplate {
  key: string;
  label: string;
  desc: string;
  dsl: Record<string, unknown>;
}

const DSL_TEMPLATES: DslTemplate[] = [
  {
    key: "blank",
    label: "空白管线",
    desc: "仅骨架，Sink 自行添加",
    dsl: { stages: { default: { filter: [{ name: "null-filter" }], parser: [{ name: "json" }], sink: [] } } },
  },
  {
    key: "jdbc",
    label: "JDBC 落库",
    desc: "解析后写入 JDBC",
    dsl: { stages: { default: { filter: [{ name: "null-filter" }], parser: [{ name: "json" }], sink: [{ type: "jdbc" }] } } },
  },
  {
    key: "realtime",
    label: "实时统计",
    desc: "投递 realtime + statistic",
    dsl: {
      stages: {
        default: { filter: [{ name: "null-filter" }], parser: [{ name: "json" }], sink: [{ type: "realtime" }, { type: "statistic" }] },
      },
    },
  },
  {
    key: "log",
    label: "日志投递",
    desc: "投递到 log Sink",
    dsl: { stages: { default: { filter: [{ name: "null-filter" }], parser: [{ name: "json" }], sink: [{ type: "log" }] } } },
  },
];

/** 管线导入：隐藏文件选择器引用与进行中标记 */
const importInputRef = ref<HTMLInputElement | null>(null);
const importing = ref(false);

/** KPI / 清单自动刷新档位（秒）；0 = 关闭 */
const refreshInterval = ref(0);
/** 自动刷新档位选项 */
const REFRESH_OPTIONS = [
  { label: "不自动刷新", value: 0 },
  { label: "每 10 秒", value: 10 },
  { label: "每 30 秒", value: 30 },
  { label: "每 1 分钟", value: 60 },
] as const;

/** 管线详情抽屉 */
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<DatalakePipelineDetail | null>(null);
/** 详情对应的清单行：审计时间只在清单端点返回，详情接口无此字段，展示时以清单行为准 */
const detailRow = ref<DatalakePipeline | null>(null);

/** 清单筛选：ID 关键字 */
const filterKeyword = ref("");
/** 清单筛选：Sink 类型（空 = 全部） */
const filterSinkType = ref<string>("");
/** 清单排序：count=投递量降序 / modified=修改时间降序 / id=ID 升序 */
const sortKey = ref<"count" | "modified" | "id">("count");

/** Sink 反查弹层：当前反查的 Sink 类型 */
const reverseVisible = ref(false);
const reverseSinkType = ref("");

/** 弹层里对 DSL 的即时 JSON 预检（权威校验在保存时由后端完成） */
const dslError = computed<string>(() => {
  const text = editorDsl.value.trim();
  if (!text) {
    return "DSL 不能为空";
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return `JSON 解析失败：${(e as Error).message}`;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return 'DSL 必须是 JSON 对象（如 { "id": ..., "stages": ... }）';
  }
  return "";
});

/** 管线 DSL 的最小结构形状（仅用于前端预检提示） */
interface DslShape {
  stages?: { default?: { sink?: Array<{ type?: unknown }> } };
}

/**
 * DSL 结构预检提示（非阻断）：后端只强制 JSON 可解析，这里基于真实已注册
 * Sink 清单给出额外提醒——缺 stages.default、sink 链为空、Sink 类型未注册。
 * 仅提示不拦截，业务规则以后端为准。
 */
const dslWarning = computed<string>(() => {
  if (dslError.value || !editorDsl.value.trim()) {
    return "";
  }
  let parsed: DslShape;
  try {
    parsed = JSON.parse(editorDsl.value) as DslShape;
  } catch {
    return "";
  }
  const dflt = parsed?.stages?.default;
  if (!dflt || typeof dflt !== "object") {
    return "缺少 stages.default 配置，Sink 链将无法生效";
  }
  const sinkList = dflt.sink;
  if (!Array.isArray(sinkList) || sinkList.length === 0) {
    return "stages.default.sink 为空，管线将没有投递目标";
  }
  const registered = new Set(sinks.value.map((s) => s.type));
  if (registered.size > 0) {
    const unknown = sinkList
      .filter((item) => item && typeof item === "object" && typeof item.type === "string" && !registered.has(item.type))
      .map((item) => (item as { type: string }).type);
    if (unknown.length) {
      return `Sink 类型未注册：${Array.from(new Set(unknown)).join("、")}（保存后引擎可能无法投递）`;
    }
  }
  return "";
});

/** 新建时管线 ID 与既有清单冲突（保存为 upsert，会覆盖同名管线配置） */
const editorIdConflict = computed<boolean>(() => {
  if (editingId.value) {
    return false;
  }
  const id = editorId.value.trim();
  return id.length > 0 && pipelines.value.some((p) => p.id === id);
});

/** 表单模式下存在未选择类型的 Sink 行（重建 DSL 时会被忽略，保存前必须补全） */
const formSinkIncomplete = computed<boolean>(() => formSinks.value.some((s) => !s.type));

/**
 * 拉取全部管理面数据；任一端点 404 即判定「数据中台未启用」。
 *
 * @param options quiet=true 时为后台静默刷新（自动刷新轮询用），不触发整页 loading
 */
async function loadAll(options?: { quiet?: boolean }): Promise<void> {
  const quiet = options?.quiet === true;
  if (!quiet) {
    loading.value = true;
  }
  loadError.value = "";
  const [pipelinesResult, statsResult, subscribersResult, sinksResult] = await Promise.allSettled([
    listPipelines(),
    getStats(),
    listSubscribers(),
    listSinks(),
  ]);
  // 只有核心管线端点明确 404 才表示不可用；权限/网络失败保留原始错误。
  const results = [pipelinesResult, statsResult, subscribersResult, sinksResult];
  const failure = results.find((item) => item.status === "rejected") as PromiseRejectedResult | undefined;
  const failureReason = failure?.reason;
  if (pipelinesResult.status === "rejected" && pipelinesResult.reason instanceof DatalakeError && pipelinesResult.reason.status === 404) {
    notEnabled.value = true;
    if (!quiet) {
      loading.value = false;
    }
    return;
  }
  notEnabled.value = false;
  if (pipelinesResult.status === "fulfilled") {
    pipelines.value = Array.isArray(pipelinesResult.value) ? pipelinesResult.value : [];
  }
  if (statsResult.status === "fulfilled") {
    stats.value = statsResult.value;
  }
  if (subscribersResult.status === "fulfilled") {
    subscribers.value = Array.isArray(subscribersResult.value) ? subscribersResult.value : [];
  }
  if (sinksResult.status === "fulfilled") {
    sinks.value = Array.isArray(sinksResult.value) ? sinksResult.value : [];
  }
  if (failureReason) {
    loadError.value = failureReason instanceof Error ? failureReason.message : String(failureReason);
  }
  lastRefreshedAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  if (!quiet) {
    loading.value = false;
  }
}

/** 自动刷新定时器句柄 */
let refreshTimer: ReturnType<typeof setInterval> | null = null;

/** 按当前档位重建自动刷新定时器（静默刷新，不闪整页 loading） */
function applyRefreshTimer(): void {
  if (refreshTimer !== null) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
  const seconds = refreshInterval.value;
  if (seconds > 0) {
    refreshTimer = setInterval(() => {
      void loadAll({ quiet: true });
    }, seconds * 1000);
  }
}

watch(refreshInterval, applyRefreshTimer);

onUnmounted(() => {
  if (refreshTimer !== null) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
});

/**
 * 打开新建/编辑弹层；编辑时把 DSL 尽量格式化为缩进 JSON 便于阅读。
 *
 * @param row 既有管线行；不传即新建
 */
function openEditor(row?: DatalakePipeline): void {
  editingId.value = !!row;
  editorId.value = row?.id ?? "";
  const raw = row?.dsl ?? "";
  let pretty = raw;
  if (raw) {
    try {
      pretty = JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      pretty = raw;
    }
  }
  editorDsl.value = pretty;
  activeTemplateKey.value = "";
  editorMode.value = "form";
  syncFormFromDsl();
  editorDsl.value = buildDslFromForm();
  editorVisible.value = true;
}

/** 生成未被占用的克隆 ID：原 ID + "-copy"，冲突时追加序号 */
function uniqueCloneId(originId: string): string {
  const existing = new Set(pipelines.value.map((p) => p.id));
  let candidate = `${originId}-copy`;
  let seq = 2;
  while (existing.has(candidate)) {
    candidate = `${originId}-copy-${seq}`;
    seq += 1;
  }
  return candidate;
}

/**
 * 克隆管线：以清单行的真实 DSL 预填新建弹层，ID 自动生成（可改）。
 *
 * @param row 被克隆的管线行
 */
function openClone(row: DatalakePipeline): void {
  editingId.value = false;
  editorId.value = uniqueCloneId(row.id);
  const raw = row.dsl ?? "";
  let pretty = raw;
  if (raw) {
    try {
      pretty = JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      pretty = raw;
    }
  }
  editorDsl.value = pretty;
  activeTemplateKey.value = "";
  editorMode.value = "form";
  syncFormFromDsl();
  editorDsl.value = buildDslFromForm();
  editorVisible.value = true;
}

/** 把弹层里的 DSL 文本格式化为缩进 JSON（解析失败时保留原文，由 dslError 提示） */
function formatDsl(): void {
  try {
    editorDsl.value = JSON.stringify(JSON.parse(editorDsl.value), null, 2);
  } catch {
    /* 解析失败不动原文，错误提示已在下方展示 */
  }
}

/** 从当前 editorDsl 解析 Sink 链到表单；DSL 无法解析时 formBase 置 null（表单模式不可用，提示切 JSON 修复） */
function syncFormFromDsl(): void {
  const text = editorDsl.value.trim();
  if (!text) {
    formBase.value = {};
    formSinks.value = [];
    return;
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      formBase.value = null;
      formSinks.value = [];
      return;
    }
    formBase.value = parsed as Record<string, unknown>;
  } catch {
    formBase.value = null;
    formSinks.value = [];
    return;
  }
  formSinks.value = readPipelineSinks(formBase.value);
}

/** 由表单状态重建 DSL：仅替换 stages.default.sink，其余字段保留基座原样；基座不可解析时保持原文 */
function buildDslFromForm(): string {
  if (formBase.value === null) {
    return editorDsl.value;
  }
  return writePipelineSinks(formBase.value, formSinks.value);
}

/** 模式切换：进表单时从 DSL 解析 Sink 链；回 JSON 时把表单状态落回 DSL 文本 */
watch(editorMode, (mode) => {
  if (mode === "form") {
    syncFormFromDsl();
  }
  editorDsl.value = buildDslFromForm();
});

/** 表单添加一个 Sink 行（类型待选） */
function addFormSink(): void {
  formSinks.value.push({ type: "", config: {} });
  editorDsl.value = buildDslFromForm();
}

/** 表单移除一个 Sink 行 */
function removeFormSink(index: number): void {
  formSinks.value.splice(index, 1);
  editorDsl.value = buildDslFromForm();
}

/** 表单里 Sink 类型变化（v-model 直接改行对象，这里负责把状态落回 DSL 文本） */
function onFormSinkChange(): void {
  editorDsl.value = buildDslFromForm();
}

function moveFormSink(index: number, delta: number): void {
  const next = index + delta;
  if (next < 0 || next >= formSinks.value.length) return;
  const [item] = formSinks.value.splice(index, 1);
  formSinks.value.splice(next, 0, item);
  onFormSinkChange();
}

/** 应用模板（仅新建）：以模板骨架重置 DSL；表单模式下同步刷新 Sink 链 */
function applyTemplate(tpl: DslTemplate): void {
  activeTemplateKey.value = tpl.key;
  editorDsl.value = JSON.stringify(tpl.dsl, null, 2);
  if (editorMode.value === "form") {
    syncFormFromDsl();
    editorDsl.value = buildDslFromForm();
  }
}

/** 保存管线（后端权威校验 DSL；失败弹后端原因）。表单模式下存在未选类型的 Sink 行时不提交，避免该行被静默丢弃；新建命中既有 ID 时弹覆盖确认 */
async function saveEditor(): Promise<void> {
  const id = editorId.value.trim();
  if (!id || dslError.value || editorSaving.value || (editorMode.value === "form" && formSinkIncomplete.value)) {
    return;
  }
  if (editorIdConflict.value) {
    try {
      await message.confirm(
        `已存在同名管线「${id}」，保存将覆盖其全部配置。确定覆盖吗？`,
        "覆盖保存确认",
        "覆盖保存",
      );
    } catch {
      return;
    }
  }
  editorSaving.value = true;
  try {
    await savePipeline(id, editorDsl.value);
    msgSuccess(`管线「${id}」已保存`);
    editorVisible.value = false;
    await loadAll();
  } catch (e) {
    msgError(e instanceof DatalakeError ? e.message : String(e));
  } finally {
    editorSaving.value = false;
  }
}

/** 导入条目的最小形状校验：非空 id + dsl */
function isImportEntry(item: unknown): item is { id: string; dsl: string } {
  if (!item || typeof item !== "object") {
    return false;
  }
  const record = item as { id?: unknown; dsl?: unknown };
  return (
    typeof record.id === "string" &&
    record.id.trim().length > 0 &&
    typeof record.dsl === "string" &&
    record.dsl.trim().length > 0
  );
}

/** 导出清单（真实数据）为 JSON 文件下载；勾选了行时仅导出选中行 */
function exportPipelines(): void {
  const rows = selectedRows.value.length ? selectedRows.value : pipelines.value;
  if (!rows.length) {
    msgError("暂无可导出的管线");
    return;
  }
  const payload = {
    exportedAt: new Date().toISOString(),
    source: "/v2/datalake/pipelines",
    scope: selectedRows.value.length ? "selected" : "all",
    count: rows.length,
    pipelines: rows,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `datalake-pipelines-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  msgSuccess(selectedRows.value.length ? `已导出选中的 ${rows.length} 条管线` : `已导出全部 ${rows.length} 条管线`);
}

/** 触发隐藏文件选择器 */
function pickImportFile(): void {
  importInputRef.value?.click();
}

/**
 * 处理导入文件：解析 → 确认（含覆盖提示）→ 逐条走真实保存端点（upsert）→ 刷新清单。
 * 接受数组或 { pipelines: [...] }，每条需非空 id + dsl；解析失败 / 为空如实报错，
 * 单条保存失败不中断其余条目，结束时按「成功 N 条、失败 M 条」如实汇报。
 */
async function onImportFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || importing.value) {
    return;
  }
  let entries: Array<{ id: string; dsl: string }>;
  try {
    const parsed = JSON.parse(await file.text()) as unknown;
    const list = Array.isArray(parsed) ? parsed : (parsed as { pipelines?: unknown } | null)?.pipelines;
    if (!Array.isArray(list)) {
      throw new Error("需为数组或 { pipelines: [...] } 结构");
    }
    entries = list.filter(isImportEntry);
  } catch (e) {
    msgError(`导入文件解析失败：${(e as Error).message}`);
    return;
  }
  if (!entries.length) {
    msgError("文件中没有可导入的管线（每条需要非空 id 与 dsl 字段）");
    return;
  }
  const existing = new Set(pipelines.value.map((p) => p.id));
  const overlap = entries.filter((item) => existing.has(item.id)).length;
  try {
    await message.confirm(
      `将导入 ${entries.length} 条管线${overlap ? `，其中 ${overlap} 条已存在、将被覆盖` : ""}。是否继续？`,
      "导入管线",
      "导入",
    );
  } catch {
    return;
  }
  importing.value = true;
  let okCount = 0;
  const failed: string[] = [];
  for (const item of entries) {
    try {
      await savePipeline(item.id, item.dsl);
      okCount += 1;
    } catch (e) {
      failed.push(`${item.id}：${e instanceof DatalakeError ? e.message : String(e)}`);
    }
  }
  importing.value = false;
  await loadAll();
  if (failed.length) {
    msgError(`导入完成：成功 ${okCount} 条、失败 ${failed.length} 条（${failed.slice(0, 2).join("；")}）`);
  } else {
    msgSuccess(`已导入 ${okCount} 条管线`);
  }
}

/**
 * 打开管线详情抽屉：先以清单行真实数据立即呈现，再拉取详情端点刷新。
 * 详情接口失败时保留清单行数据（同为真实数据）并提示。
 *
 * @param row 管线行
 */
async function openDetail(row: DatalakePipeline): Promise<void> {
  detailVisible.value = true;
  detailLoading.value = true;
  detailRow.value = row;
  detail.value = { id: row.id, dsl: row.dsl ?? "", count: row.count };
  try {
    detail.value = await getPipeline(row.id);
  } catch (e) {
    msgError(e instanceof DatalakeError ? e.message : String(e));
  } finally {
    detailLoading.value = false;
  }
}

/** 详情抽屉里的 DSL 美化展示（解析失败保留原文） */
const detailDslPretty = computed<string>(() => {
  const raw = detail.value?.dsl ?? "";
  if (!raw) {
    return "";
  }
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
});

/** 详情抽屉里的 Sink 链（解析自 DSL） */
const detailSinkTypes = computed<string[]>(() => parseSinkTypes(detail.value?.dsl));

/** 删除管线：二次确认后提交；点取消不产生任何请求 */
async function confirmDelete(row: DatalakePipeline): Promise<void> {
  try {
    await message.confirm(`删除后管线配置与运行缓存会同步清除，确定删除「${row.id}」？`, "删除管线", "删除");
  } catch {
    return;
  }
  try {
    await deletePipeline(row.id);
    msgSuccess(`管线「${row.id}」已删除`);
    await loadAll();
  } catch (e) {
    msgError(e instanceof DatalakeError ? e.message : String(e));
  }
}

/** 计数千展示：空值/非法值按 0 */
function formatCount(value?: number): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "0";
}

/** 订阅主题展示：空集合按「全部主题」口径 */
function formatTopics(topics?: string[] | null): string {
  if (!Array.isArray(topics) || topics.length === 0) {
    return "全部主题";
  }
  return topics.join("、");
}

/**
 * 从管线 DSL 解析 Sink 类型链（真实数据派生，非 mock）。
 * 结构：{ stages: { default: { sink: [{ type }] } } }；解析失败返回空数组显示「—」。
 *
 * @param dsl 管线 DSL 原文
 * @return 去重后的 Sink 类型列表
 */
function parseSinkTypes(dsl?: string): string[] {
  if (!dsl) {
    return [];
  }
  try {
    const parsed = JSON.parse(dsl) as DslShape;
    const sinkList = parsed?.stages?.default?.sink;
    if (!Array.isArray(sinkList)) {
      return [];
    }
    const types = sinkList
      .map((item) => (item && typeof item === "object" && typeof item.type === "string" ? item.type : ""))
      .filter(Boolean);
    return Array.from(new Set(types));
  } catch {
    return [];
  }
}

/** 打开 Sink 反查弹层：列出投递到该 Sink 的真实管线（解析自 DSL） */
function openSinkReverse(sinkType: string): void {
  reverseSinkType.value = sinkType;
  reverseVisible.value = true;
}

/** 反查结果：投递到当前 Sink 类型的管线（含运行计数） */
const reversePipelines = computed<DatalakePipeline[]>(() =>
  reverseSinkType.value ? pipelines.value.filter((p) => parseSinkTypes(p.dsl).includes(reverseSinkType.value)) : [],
);

/** 绑定了数据源的 Sink 数（真实清单派生） */
const sinksWithDataSource = computed<number>(() => sinks.value.filter((item) => item.hasDataSource).length);

/** 当前清单里的最大投递计数（相对量程基准，真实数据派生） */
const maxPipelineCount = computed<number>(() => {
  let max = 0;
  for (const item of pipelines.value) {
    if (typeof item.count === "number" && Number.isFinite(item.count) && item.count > max) {
      max = item.count;
    }
  }
  return max;
});

/**
 * 管线投递量的相对宽度（%）；按当前清单最大计数归一化，仅作视觉对比。
 *
 * @param count 管线累计投递数
 * @return 0~100 的整数
 */
function sharePercent(count?: number): number {
  if (!maxPipelineCount.value || typeof count !== "number" || !Number.isFinite(count) || count <= 0) {
    return 0;
  }
  return Math.max(2, Math.round((count / maxPipelineCount.value) * 100));
}

/** 拓扑左列最多展示的管线数（超出部分以「+N」汇总，数字为真实数量） */
const TOPOLOGY_MAX = 8;
/** 拓扑节点固定高度（px），与样式保持一致，供连线坐标计算 */
const FLOW_NODE_H = 30;
/** 拓扑节点行距（节点高 + 列内间距），与样式保持一致 */
const FLOW_PITCH = 38;
/** 拓扑「+N 条管线」展开态：展开后按真实清单展示全部管线（连线同步重算） */
const topologyExpanded = ref(false);

/** 展开 / 收起拓扑中超出展示上限的管线 */
function toggleTopologyExpand(): void {
  topologyExpanded.value = !topologyExpanded.value;
}

/** 拓扑展示的管线（真实清单前 N 条；点「+N 条管线」展开后展示全部） */
const topologyPipelines = computed<DatalakePipeline[]>(() =>
  topologyExpanded.value ? pipelines.value : pipelines.value.slice(0, TOPOLOGY_MAX),
);
/** 未展开时超出拓扑展示的管线数（展开后为 0，由「收起拓扑」入口替代） */
const extraPipelineCount = computed<number>(() =>
  topologyExpanded.value ? 0 : Math.max(0, pipelines.value.length - TOPOLOGY_MAX),
);
/** 拓扑展示的 Sink（真实注册清单前 N 条） */
const topologySinks = computed<DatalakeSink[]>(() => sinks.value.slice(0, TOPOLOGY_MAX));
/** 超出拓扑展示的 Sink 数 */
const extraSinkCount = computed<number>(() => Math.max(0, sinks.value.length - TOPOLOGY_MAX));

/** 拓扑 SVG 高度（px）：按最多的一列节点数计算 */
const flowSvgHeight = computed<number>(() => {
  const rows = Math.max(topologyPipelines.value.length, topologySinks.value.length);
  if (rows <= 0) {
    return FLOW_NODE_H;
  }
  return rows * FLOW_PITCH - (FLOW_PITCH - FLOW_NODE_H);
});

/** 拓扑连线：几何路径 + 按管线投递量归一化的粗细 / 深浅（仅视觉对比） */
interface FlowEdge {
  /** SVG 路径（viewBox 坐标系） */
  d: string;
  /** 线宽（px，non-scaling-stroke 下按屏幕像素渲染） */
  width: number;
  /** 透明度 0.25~0.9 */
  opacity: number;
  /** 所属管线 ID */
  pipelineId: string;
}

/**
 * 真实「管线 → Sink」连线路径：解析每条管线 DSL 的 Sink 链，
 * 从左列节点中心连到右列对应 Sink 节点中心。无坐标假数据，纯几何计算；
 * 粗细 / 深浅按各管线真实投递计数占当前清单最大值的比例着色。
 */
const flowEdges = computed<FlowEdge[]>(() => {
  const edges: FlowEdge[] = [];
  const sinkIndex = new Map<string, number>();
  topologySinks.value.forEach((s, j) => sinkIndex.set(s.type, j));
  topologyPipelines.value.forEach((p, i) => {
    const ratio = sharePercent(p.count) / 100;
    for (const type of parseSinkTypes(p.dsl)) {
      const j = sinkIndex.get(type);
      if (j === undefined) {
        continue;
      }
      const y1 = i * FLOW_PITCH + FLOW_NODE_H / 2;
      const y2 = j * FLOW_PITCH + FLOW_NODE_H / 2;
      edges.push({
        d: `M 0 ${y1} C 40 ${y1}, 60 ${y2}, 100 ${y2}`,
        width: 1.5 + ratio * 3.5,
        opacity: 0.25 + ratio * 0.65,
        pipelineId: p.id,
      });
    }
  });
  return edges;
});

/** 管线清单筛选 + 排序（前端计算，数据全部来自真实清单） */
const filteredPipelines = computed<DatalakePipeline[]>(() => {
  const kw = filterKeyword.value.trim().toLowerCase();
  const sink = filterSinkType.value;
  const rows = pipelines.value.filter((p) => {
    if (kw && !p.id.toLowerCase().includes(kw)) {
      return false;
    }
    if (sink && !parseSinkTypes(p.dsl).includes(sink)) {
      return false;
    }
    return true;
  });
  const byTime = (v?: number | string | null): number => {
    if (v === undefined || v === null || v === "") {
      return 0;
    }
    const t = typeof v === "number" ? v : new Date(String(v).replace(" ", "T")).getTime();
    return Number.isFinite(t) ? t : 0;
  };
  if (sortKey.value === "count") {
    return [...rows].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  }
  if (sortKey.value === "modified") {
    return [...rows].sort((a, b) => byTime(b.gmtModified) - byTime(a.gmtModified));
  }
  return [...rows].sort((a, b) => a.id.localeCompare(b.id));
});

/** 清单分页：页码与每页条数（前端分页，数据仍全部来自真实清单） */
const page = ref(1);
const pageSize = ref(10);
/** 当前页数据 */
const pagedPipelines = computed<DatalakePipeline[]>(() => {
  const start = (page.value - 1) * pageSize.value;
  return filteredPipelines.value.slice(start, start + pageSize.value);
});

/** 筛选 / 排序 / 每页条数变化时回到第一页；数据减少时收拢越界页码 */
watch([filterKeyword, filterSinkType, sortKey, pageSize], () => {
  page.value = 1;
});
watch(filteredPipelines, (rows) => {
  const maxPage = Math.max(1, Math.ceil(rows.length / pageSize.value));
  if (page.value > maxPage) {
    page.value = maxPage;
  }
});

/** 表格勾选行（批量操作 / 导出选中用；row-key + reserve-selection 跨页保留） */
const selectedRows = ref<DatalakePipeline[]>([]);
/** 管线表格实例（用于删除后清空跨页保留的勾选；最小结构类型，避开 InstanceType 约束） */
const pipelineTableRef = ref<{ clearSelection: () => void } | null>(null);

function onSelectionChange(rows: DatalakePipeline[]): void {
  selectedRows.value = rows;
}

/** 批量删除：二次确认 → 逐条走真实删除端点 → 按成功/失败如实汇总 → 刷新清单 */
async function batchDeletePipelines(): Promise<void> {
  const rows = selectedRows.value;
  if (!rows.length) {
    return;
  }
  const ids = rows.map((r) => r.id);
  const preview = ids.slice(0, 3).join("、") + (ids.length > 3 ? " 等" : "");
  try {
    await message.confirm(
      `将删除选中的 ${ids.length} 条管线（${preview}），删除后配置与运行缓存同步清除。是否继续？`,
      "批量删除管线",
      "删除",
    );
  } catch {
    return;
  }
  let okCount = 0;
  const failed: string[] = [];
  for (const id of ids) {
    try {
      await deletePipeline(id);
      okCount += 1;
    } catch (e) {
      failed.push(`${id}：${e instanceof DatalakeError ? e.message : String(e)}`);
    }
  }
  pipelineTableRef.value?.clearSelection();
  selectedRows.value = [];
  await loadAll();
  if (failed.length) {
    msgError(`批量删除完成：成功 ${okCount} 条、失败 ${failed.length} 条（${failed.slice(0, 2).join("；")}）`);
  } else {
    msgSuccess(`已删除 ${okCount} 条管线`);
  }
}

/** 新建弹层的 DSL 示例（与后端 PipelineConfig 结构一致） */
const DSL_PLACEHOLDER = `{
  "id": "pipeline-001",
  "stages": {
    "default": {
      "filter": [{ "name": "null-filter" }],
      "parser": [{ "name": "json" }],
      "sink": [{ "type": "jdbc" }, { "type": "realtime" }]
    }
  }
}`;

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <!-- 未启用空态：后端未装配 DatalakeManageController（datalake.enabled=false）时端点 404 -->
  <div v-if="notEnabled" class="dl-page dl-page--empty">
    <el-empty description="数据中台未启用">
      <div class="dl-empty-hint">
        后端未开启数据中台能力（datalake.enabled=false），管理端点不可达。
        如需使用，请在后端开启 datalake.enabled 后刷新本页。
      </div>
    </el-empty>
  </div>

  <div v-else class="dl-page" :class="{ 'dl-page--embedded': embedded }">
    <header class="dl-head">
      <div class="dl-head-text">
        <div class="dl-eyebrow">DATALAKE CONSOLE · /v2/datalake</div>
        <h2 class="dl-title">数据中台 · 控制室</h2>
        <p class="dl-sub">
          管线受理 → Sink 投递全链路视图；运行计数来自 StatisticSink（未注册按 0）。
          filter / parser / cleaner / standardizer 为预留阶段，暂不参与运行。
        </p>
      </div>
      <div class="dl-actions">
        <div class="dl-refresh-wrap">
          <el-select v-model="refreshInterval" class="dl-refresh-select" title="KPI / 清单自动刷新频率">
            <el-option v-for="opt in REFRESH_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <span v-if="lastRefreshedAt" class="dl-refresh-hint">上次刷新 {{ lastRefreshedAt }}</span>
        </div>
        <el-button :icon="Upload" :loading="importing" @click="pickImportFile">导入</el-button>
        <el-button :icon="Download" @click="exportPipelines">导出</el-button>
        <el-button :icon="Refresh" :loading="loading" @click="loadAll()">刷新</el-button>
        <el-button type="primary" :icon="Plus" @click="openEditor()">新建管线</el-button>
      </div>
      <input
        ref="importInputRef"
        class="dl-import-input"
        type="file"
        accept="application/json,.json"
        @change="onImportFileChange"
      />
    </header>

    <el-alert v-if="loadError" class="dl-alert" type="error" :title="loadError" :closable="false" show-icon />

    <!-- KPI 总览：全部取自 /v2/datalake/stats 真实快照 -->
    <section class="dl-kpis">
      <div class="dl-kpi">
        <div class="dl-kpi-label">累计投递</div>
        <div class="dl-kpi-value">{{ formatCount(stats?.total) }}</div>
        <div class="dl-kpi-note">StatisticSink 累计计数</div>
      </div>
      <div class="dl-kpi">
        <div class="dl-kpi-label">管线</div>
        <div class="dl-kpi-value">{{ formatCount(stats?.pipelines) }}</div>
        <div class="dl-kpi-note">清单 {{ pipelines.length }} 条</div>
      </div>
      <div class="dl-kpi">
        <div class="dl-kpi-label">订阅器</div>
        <div class="dl-kpi-value">{{ formatCount(stats?.subscribers) }}</div>
        <div class="dl-kpi-note">已登记 {{ subscribers.length }} 个</div>
      </div>
      <div class="dl-kpi">
        <div class="dl-kpi-label">Sink</div>
        <div class="dl-kpi-value">{{ formatCount(stats?.sinks) }}</div>
        <div class="dl-kpi-note">带数据源 {{ sinksWithDataSource }} 个</div>
      </div>
    </section>

    <!-- 实时数据流拓扑：连线为真实「管线 → Sink」投递关系，解析自管线 DSL -->
    <section class="dl-card">
      <div class="dl-panel-head">
        <span class="dl-panel-title">实时数据流<i class="dl-panel-en">REALTIME FLOW</i></span>
        <span class="dl-panel-note">连线 = 真实投递关系（解析自管线 DSL）；节点随 SPI 注册变化</span>
      </div>
      <div class="dl-flow-caption">
        <span class="dl-flow-engine-name">PipelineEngine</span>
        <span class="dl-flow-engine-sub">DSL 编译缓存 · 顺序投递</span>
      </div>
      <div class="dl-flow">
        <div class="dl-flow-col">
          <div v-if="!topologyPipelines.length" class="dl-flow-hint">暂无管线</div>
          <div
            v-for="p in topologyPipelines"
            :key="p.id"
            class="dl-flow-node dl-flow-node--link"
            role="button"
            tabindex="0"
            :title="`查看管线 ${p.id} 详情`"
            @click="openDetail(p)"
            @keydown.enter.prevent="openDetail(p)"
            @keydown.space.prevent="openDetail(p)"
          >
            {{ p.id }}
          </div>
          <button v-if="extraPipelineCount > 0" type="button" class="dl-flow-toggle" @click="toggleTopologyExpand">
            +{{ extraPipelineCount }} 条管线
          </button>
          <button
            v-else-if="topologyExpanded && pipelines.length > TOPOLOGY_MAX"
            type="button"
            class="dl-flow-toggle"
            @click="toggleTopologyExpand"
          >
            收起拓扑
          </button>
        </div>
        <svg
          v-if="flowEdges.length"
          class="dl-flow-svg"
          :viewBox="`0 0 100 ${flowSvgHeight}`"
          preserveAspectRatio="none"
          :style="{ height: flowSvgHeight + 'px' }"
          aria-hidden="true"
        >
          <path
            v-for="(e, idx) in flowEdges"
            :key="`${e.pipelineId}-${idx}`"
            class="dl-flow-edge"
            :d="e.d"
            :style="{ strokeWidth: e.width + 'px', opacity: e.opacity }"
          />
        </svg>
        <div class="dl-flow-col">
          <div v-if="!topologySinks.length" class="dl-flow-hint">暂无 Sink</div>
          <div
            v-for="s in topologySinks"
            :key="s.type"
            class="dl-flow-node dl-flow-node--sink"
            role="button"
            tabindex="0"
            :title="`反查投递到 ${s.type} 的管线`"
            :aria-label="`反查投递到 ${s.type} 的管线`"
            @click="openSinkReverse(s.type)"
            @keydown.enter.prevent="openSinkReverse(s.type)"
            @keydown.space.prevent="openSinkReverse(s.type)"
          >
            {{ s.type }}
          </div>
          <div v-if="extraSinkCount > 0" class="dl-flow-hint">+{{ extraSinkCount }} 个 Sink</div>
        </div>
      </div>
    </section>

    <!-- 管线清单：支持按 ID / Sink 类型筛选与排序；Sink 链解析自 DSL -->
    <section class="dl-card">
      <div class="dl-panel-head">
        <span class="dl-panel-title">管线清单<i class="dl-panel-en">PIPELINES</i></span>
        <span class="dl-panel-note">
          共 {{ pipelines.length }} 条<template v-if="filteredPipelines.length !== pipelines.length">
            · 筛出 {{ filteredPipelines.length }} 条</template>
        </span>
      </div>
      <div class="dl-toolbar">
        <el-input
          v-model="filterKeyword"
          class="dl-toolbar-search"
          placeholder="按管线 ID 搜索"
          clearable
          :prefix-icon="Search"
        />
        <el-select v-model="filterSinkType" class="dl-toolbar-sink" placeholder="全部 Sink" clearable>
          <el-option v-for="s in sinks" :key="s.type" :label="s.type" :value="s.type" />
        </el-select>
        <el-select v-model="sortKey" class="dl-toolbar-sort">
          <el-option label="按投递量降序" value="count" />
          <el-option label="按修改时间降序" value="modified" />
          <el-option label="按 ID 升序" value="id" />
        </el-select>
        <el-button
          type="danger"
          plain
          class="dl-toolbar-batch"
          :icon="Delete"
          :disabled="!selectedRows.length"
          @click="batchDeletePipelines"
        >
          批量删除{{ selectedRows.length ? `（${selectedRows.length}）` : "" }}
        </el-button>
      </div>
      <el-table
        ref="pipelineTableRef"
        v-loading="loading"
        :data="pagedPipelines"
        row-key="id"
        class="dl-table"
        @selection-change="onSelectionChange"
      >
        <template #empty>
          <el-empty v-if="!pipelines.length" description="暂无管线">
            <el-button type="primary" :icon="Plus" @click="openEditor()">新建管线</el-button>
          </el-empty>
          <el-empty v-else description="无匹配结果" :image-size="64" />
        </template>
        <el-table-column type="selection" width="46" reserve-selection />
        <el-table-column prop="id" label="管线 ID" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="dl-mono">{{ row.id }}</span>
          </template>
        </el-table-column>
        <el-table-column label="Sink 链" min-width="180">
          <template #default="{ row }">
            <div v-if="parseSinkTypes(row.dsl).length" class="dl-chip-row">
              <el-tag v-for="t in parseSinkTypes(row.dsl)" :key="t" size="small">{{ t }}</el-tag>
            </div>
            <span v-else class="dl-dim">—</span>
          </template>
        </el-table-column>
        <el-table-column label="累计投递" width="170" align="right">
          <template #default="{ row }">
            <div class="dl-count-cell">
              <span class="dl-num">{{ formatCount(row.count) }}</span>
              <div class="dl-share"><i :style="{ width: sharePercent(row.count) + '%' }"></i></div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="190">
          <template #default="{ row }">
            <ReTime :value="row.gmtCreate" relative />
          </template>
        </el-table-column>
        <el-table-column label="修改时间" width="190">
          <template #default="{ row }">
            <ReTime :value="row.gmtModified" relative />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="300" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :icon="View" @click="openDetail(row as DatalakePipeline)">详情</el-button>
            <el-button link type="primary" :icon="Edit" @click="openEditor(row as DatalakePipeline)">编辑</el-button>
            <el-button link type="primary" :icon="CopyDocument" @click="openClone(row as DatalakePipeline)">克隆</el-button>
            <el-button link type="danger" :icon="Delete" @click="confirmDelete(row as DatalakePipeline)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="filteredPipelines.length" class="dl-pagination">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="filteredPipelines.length"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next"
          background
        />
      </div>
    </section>

    <!-- 订阅器 / Sink 注册表 -->
    <div class="dl-two">
      <section class="dl-card">
        <div class="dl-panel-head">
          <span class="dl-panel-title">订阅器<i class="dl-panel-en">SUBSCRIBERS</i></span>
        </div>
        <div v-if="!subscribers.length" class="dl-card-empty">暂无订阅器</div>
        <div v-for="sub in subscribers" :key="sub.subscriberId" class="dl-row">
          <span class="dl-mono">{{ sub.subscriberId }}</span>
          <span class="dl-row-topics">{{ formatTopics(sub.topics) }}</span>
        </div>
      </section>
      <section class="dl-card">
        <div class="dl-panel-head">
          <span class="dl-panel-title">Sink 注册表<i class="dl-panel-en">SINKS</i></span>
        </div>
        <div v-if="!sinks.length" class="dl-card-empty">暂无 Sink</div>
        <div
          v-for="s in sinks"
          :key="s.type"
          class="dl-row dl-row--click"
          role="button"
          tabindex="0"
          :title="`反查投递到 ${s.type} 的管线`"
          :aria-label="`反查投递到 ${s.type} 的管线`"
          @click="openSinkReverse(s.type)"
          @keydown.enter.prevent="openSinkReverse(s.type)"
          @keydown.space.prevent="openSinkReverse(s.type)"
        >
          <span class="dl-mono">{{ s.type }}</span>
          <span class="dl-row-right">
            <span class="dl-row-link">反查管线</span>
            <el-tag :type="s.hasDataSource ? 'success' : 'info'" size="small">
              {{ s.hasDataSource ? "已绑定数据源" : "未绑定" }}
            </el-tag>
          </span>
        </div>
      </section>
    </div>

    <!-- 管线详情抽屉：走真实详情端点，DSL 原文展示 -->
    <ReDrawer v-model="detailVisible" title="管线详情" size="620" footer-hidden close-only>
      <div v-if="detailLoading && !detail" class="dl-card-empty">加载中…</div>
      <template v-else-if="detail">
        <div class="dl-detail-grid">
          <div class="dl-detail-item">
            <span class="dl-detail-label">管线 ID</span>
            <span class="dl-mono">{{ detail.id }}</span>
          </div>
          <div class="dl-detail-item">
            <span class="dl-detail-label">累计投递</span>
            <span class="dl-num">{{ formatCount(detail.count) }}</span>
          </div>
          <div class="dl-detail-item">
            <span class="dl-detail-label">Sink 链</span>
            <span v-if="detailSinkTypes.length" class="dl-chip-row">
              <el-tag v-for="t in detailSinkTypes" :key="t" size="small">{{ t }}</el-tag>
            </span>
            <span v-else class="dl-dim">—</span>
          </div>
          <div class="dl-detail-item">
            <span class="dl-detail-label">创建时间</span>
            <ReTime :value="detailRow?.gmtCreate" relative />
          </div>
          <div class="dl-detail-item">
            <span class="dl-detail-label">修改时间</span>
            <ReTime :value="detailRow?.gmtModified" relative />
          </div>
        </div>
        <div class="dl-detail-label">DSL 原文</div>
        <pre class="dl-dsl-view">{{ detailDslPretty || "（空）" }}</pre>
      </template>
    </ReDrawer>

    <!-- Sink 反查：某 Sink 类型被哪些管线投递（解析自真实 DSL，前端计算） -->
    <el-dialog v-model="reverseVisible" :title="`Sink 反查 · ${reverseSinkType}`" width="560px" append-to-body>
      <div v-if="reversePipelines.length" class="dl-reverse-list">
        <div v-for="p in reversePipelines" :key="p.id" class="dl-row">
          <span class="dl-mono">{{ p.id }}</span>
          <span class="dl-dim">累计投递 {{ formatCount(p.count) }}</span>
        </div>
      </div>
      <el-empty v-else description="暂无管线投递到该 Sink" :image-size="72" />
      <template #footer>
        <el-button @click="reverseVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- 新建/编辑管线：前端只做 JSON 即时预检，权威校验在保存时由后端完成 -->
    <el-dialog
      v-model="editorVisible"
      :title="editingId ? `编辑管线「${editorId}」` : '新建管线'"
      width="720px"
      :close-on-click-modal="false"
      append-to-body
    >
      <div class="dl-field">
        <label class="dl-field-label">管线 ID</label>
        <el-input v-model="editorId" :disabled="editingId" maxlength="128" placeholder="管线唯一标识，如 pipeline-001" />
        <div v-if="editorIdConflict" class="dl-field-warn">
          已存在同名管线，保存将覆盖其全部配置；如需保留原配置请更换 ID 或直接编辑既有管线。
        </div>
      </div>

      <!-- 新建模板库：仅新建可选；模板只是与真实 DSL 结构一致的输入骨架，数据由用户填写、后端权威校验 -->
      <div v-if="!editingId" class="dl-field">
        <label class="dl-field-label">从模板开始</label>
        <div class="dl-tpl-row">
          <button
            v-for="tpl in DSL_TEMPLATES"
            :key="tpl.key"
            type="button"
            class="dl-tpl-card"
            :class="{ 'dl-tpl-card--active': activeTemplateKey === tpl.key }"
            @click="applyTemplate(tpl)"
          >
            <span class="dl-tpl-name">{{ tpl.label }}</span>
            <span class="dl-tpl-desc">{{ tpl.desc }}</span>
          </button>
        </div>
      </div>

      <div class="dl-field">
        <div class="dl-field-head">
          <label class="dl-field-label">管线 DSL（JSON）</label>
          <el-radio-group v-model="editorMode" size="small">
            <el-radio-button value="form">表单模式</el-radio-button>
            <el-radio-button value="json">JSON 模式</el-radio-button>
          </el-radio-group>
        </div>

        <!-- 表单模式：结构化编辑 Sink 投递链；DSL 其余字段保持原样，保存时由后端权威校验 -->
        <div v-if="editorMode === 'form'" class="dl-form-pane">
          <el-alert
            v-if="formBase === null"
            type="warning"
            :closable="false"
            show-icon
            title="当前 DSL 无法解析为 JSON 对象"
            description="请切换到 JSON 模式修复语法后，再回到表单模式编辑。"
          />
          <template v-else>
            <div class="dl-sink-list">
              <div v-for="(s, idx) in formSinks" :key="idx" class="dl-sink-row">
                <span class="dl-sink-index">{{ idx + 1 }}</span>
                <el-select v-model="s.type" class="dl-sink-select" placeholder="选择 Sink 类型" @change="onFormSinkChange">
                  <el-option v-for="opt in sinks" :key="opt.type" :label="opt.type" :value="opt.type" />
                </el-select>
                <el-input v-if="s.type === 'jdbc'" v-model="s.config.table" placeholder="目标表（使用已绑定数据源）" aria-label="JDBC 目标表" @input="onFormSinkChange" />
                <el-button link :disabled="idx === 0" @click="moveFormSink(idx, -1)">上移</el-button>
                <el-button link :disabled="idx === formSinks.length - 1" @click="moveFormSink(idx, 1)">下移</el-button>
                <el-button link type="danger" :icon="Delete" @click="removeFormSink(idx)">移除</el-button>
              </div>
              <div v-if="!formSinks.length" class="dl-dim">暂无 Sink，点击下方按钮添加投递目标。</div>
            </div>
            <div>
              <el-button size="small" :icon="Plus" @click="addFormSink">添加 Sink</el-button>
            </div>
            <div v-if="formSinkIncomplete" class="dl-field-warn">
              还有 Sink 行未选择类型；保存时未选类型的行会被忽略，请为每一行选择 Sink 类型后再保存。
            </div>
            <div class="dl-field-help">
              <span class="dl-dsl-ok">按顺序投递到各目标；已有 Sink 参数完整保留。更多参数可切换 JSON 编辑。</span>
            </div>
          </template>
        </div>

        <!-- JSON 模式：完整 DSL 文本编辑 -->
        <template v-else>
          <el-input
            v-model="editorDsl"
            type="textarea"
            :rows="14"
            spellcheck="false"
            class="dl-dsl-input"
            :placeholder="DSL_PLACEHOLDER"
          />
          <div class="dl-field-help">
            <el-button link size="small" type="primary" @click="formatDsl">格式化 JSON</el-button>
            <span v-if="dslError" class="dl-dsl-error">{{ dslError }}</span>
            <span v-else-if="dslWarning" class="dl-dsl-warn">{{ dslWarning }}</span>
            <span v-else-if="editorDsl.trim()" class="dl-dsl-ok">JSON 校验通过</span>
          </div>
        </template>
      </div>
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="口径说明"
        description="当前引擎执行 source 读取与 sink 投递阶段；filter / parser / cleaner / standardizer 等中间阶段为后续规划，配置暂不参与运行。"
      />
      <template #footer>
        <el-button @click="editorVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="editorSaving"
          :disabled="!!dslError || !editorId.trim() || !editorDsl.trim() || (editorMode === 'form' && formSinkIncomplete)"
          @click="saveEditor"
        >
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
/* 颜色 / 阴影 / 圆角一律引用 koi 令牌，回退到 koi 主题映射的 --el-*，不硬编码色值 */
.dl-page {
  padding: 16px 20px 28px;
}
.dl-page--embedded { padding: 0; }

.dl-page--empty {
  min-height: 60vh;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dl-empty-hint {
  max-width: 420px;
  color: var(--text-secondary, var(--el-text-color-secondary));
  font-size: 13px;
  line-height: 1.7;
  text-align: center;
}

/* ---------- 头部 ---------- */
.dl-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.dl-eyebrow {
  margin-bottom: 6px;
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 11px;
  letter-spacing: 0.22em;
  color: var(--brand-400, var(--el-color-primary));
}

.dl-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-primary, var(--el-text-color-primary));
}

.dl-sub {
  max-width: 680px;
  margin: 6px 0 0;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.dl-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex-shrink: 0;
}

.dl-refresh-select {
  width: 128px;
}

.dl-refresh-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dl-refresh-hint {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.dl-import-input {
  display: none;
}

.dl-alert {
  margin-bottom: 12px;
}

/* ---------- 卡片 ---------- */
.dl-card {
  padding: 14px 16px 16px;
  margin-bottom: 12px;
  background: var(--bg-container, var(--el-bg-color));
  border: 1px solid var(--border-default, var(--el-border-color-lighter));
  border-radius: var(--radius-lg, var(--el-border-radius-base));
  box-shadow: var(--shadow-sm, var(--el-box-shadow-lighter));
}

.dl-panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.dl-panel-title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-primary, var(--el-text-color-primary));
}

.dl-panel-en {
  margin-left: 6px;
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 10px;
  font-style: normal;
  letter-spacing: 0.18em;
  color: var(--brand-400, var(--el-color-primary));
}

.dl-panel-note {
  font-size: 11.5px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

/* ---------- KPI ---------- */
.dl-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.dl-kpi {
  position: relative;
  padding: 14px 16px;
  overflow: hidden;
  background: var(--bg-container, var(--el-bg-color));
  border: 1px solid var(--border-default, var(--el-border-color-lighter));
  border-radius: var(--radius-lg, var(--el-border-radius-base));
  box-shadow: var(--shadow-sm, var(--el-box-shadow-lighter));
}

/* 顶部品牌渐变细线（koi 品牌色） */
.dl-kpi::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 2px;
  background: var(--brand-gradient, var(--el-color-primary));
  opacity: 0.55;
}

.dl-kpi-label {
  font-size: 11px;
  letter-spacing: 0.12em;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.dl-kpi-value {
  margin-top: 7px;
  font-size: 24px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary, var(--el-text-color-primary));
}

.dl-kpi-note {
  margin-top: 5px;
  font-size: 11.5px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

/* ---------- 实时数据流拓扑 ---------- */
.dl-flow-caption {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 10px;
}

.dl-flow-engine-name {
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 13px;
  font-weight: 600;
  color: var(--brand-600, var(--el-color-primary));
}

.dl-flow-engine-sub {
  font-size: 11px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.dl-flow {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 2px;
  overflow-x: auto;
}

.dl-flow-col {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-width: 150px;
}

.dl-flow-node {
  display: flex;
  align-items: center;
  height: 30px;
  padding: 0 10px;
  box-sizing: border-box;
  overflow: hidden;
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-regular));
  text-overflow: ellipsis;
  white-space: nowrap;
  background: var(--bg-elevated, var(--el-bg-color-page));
  border: 1px solid var(--border-default, var(--el-border-color-lighter));
  border-radius: var(--radius-md, var(--el-border-radius-base));
}

.dl-flow-hint {
  font-size: 11.5px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

/* 连线层：真实「管线 → Sink」关系，品牌色流动虚线（仅视觉动效，无数据含义） */
.dl-flow-svg {
  flex: 0 0 110px;
  width: 110px;
  overflow: visible;
}

.dl-flow-edge {
  fill: none;
  stroke: var(--brand-400, var(--el-color-primary));
  stroke-width: 1.5;
  stroke-dasharray: 5 4;
  opacity: 0.5;
  vector-effect: non-scaling-stroke;
  animation: dl-edge-flow 1.2s linear infinite;
}

@keyframes dl-edge-flow {
  to {
    stroke-dashoffset: -18;
  }
}

/* ---------- 工具条（筛选 / 排序） ---------- */
.dl-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.dl-toolbar-search {
  width: 220px;
}

.dl-toolbar-sink {
  width: 150px;
}

.dl-toolbar-sort {
  width: 170px;
}

/* ---------- 表格 ---------- */
.dl-table {
  width: 100%;
}

.dl-mono {
  font-family: "JetBrains Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.dl-num {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.dl-dim {
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.dl-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.dl-count-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.dl-share {
  width: 110px;
  height: 4px;
  overflow: hidden;
  background: var(--bg-fill, var(--el-fill-color-light));
  border-radius: var(--radius-sm);
}

.dl-share i {
  display: block;
  height: 100%;
  background: var(--brand-gradient, var(--el-color-primary));
  border-radius: var(--radius-sm);
}

/* ---------- 详情抽屉 ---------- */
.dl-detail-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.dl-detail-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  background: var(--bg-elevated, var(--el-bg-color-page));
  border: 1px solid var(--border-subtle, var(--el-border-color-extra-light));
  border-radius: var(--radius-md, var(--el-border-radius-base));
  font-size: 13px;
  color: var(--text-primary, var(--el-text-color-primary));
}

.dl-detail-label {
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.dl-dsl-view {
  max-height: 420px;
  margin: 8px 0 0;
  padding: 12px;
  overflow: auto;
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary, var(--el-text-color-regular));
  background: var(--bg-elevated, var(--el-bg-color-page));
  border: 1px solid var(--border-subtle, var(--el-border-color-extra-light));
  border-radius: var(--radius-md, var(--el-border-radius-base));
}

/* ---------- 订阅器 / Sink ---------- */
.dl-two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.dl-two .dl-card {
  margin-bottom: 0;
}

.dl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 2px;
  font-size: 13px;
  border-bottom: 1px solid var(--border-subtle, var(--el-border-color-extra-light));
}

.dl-row:last-child {
  border-bottom: none;
}

.dl-row-topics {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-regular));
  text-align: right;
}

.dl-card-empty {
  padding: 14px 0;
  font-size: 12.5px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

/* ---------- 弹层 ---------- */
.dl-field {
  margin-bottom: 14px;
}

.dl-field-label {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  color: var(--text-secondary, var(--el-text-color-regular));
}

.dl-dsl-input :deep(textarea) {
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
}

.dl-field-help {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
  font-size: 12px;
}

.dl-dsl-error {
  color: var(--status-error, var(--el-color-danger));
}

.dl-dsl-warn {
  color: var(--status-warning, var(--el-color-warning));
}

.dl-dsl-ok {
  color: var(--status-success, var(--el-color-success));
}

.dl-field-warn {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--status-warning, var(--el-color-warning));
}

/* ---------- 响应式 / 动效偏好 ---------- */
@media (max-width: 900px) {
  .dl-head {
    flex-wrap: wrap;
  }

  .dl-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dl-two {
    grid-template-columns: 1fr;
  }

  .dl-detail-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dl-toolbar {
    flex-wrap: wrap;
  }

  .dl-toolbar-search,
  .dl-toolbar-sink,
  .dl-toolbar-sort {
    flex: 1 1 150px;
    width: auto;
  }

  .dl-tpl-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  .dl-kpis {
    grid-template-columns: 1fr;
  }

  .dl-detail-grid {
    grid-template-columns: 1fr;
  }
}

/* ---------- 交互补充：Sink 反查（拓扑节点 / 注册表行可点） ---------- */
.dl-flow-node--sink {
  cursor: pointer;
  transition: border-color 0.2s var(--ease-out, ease-out), color 0.2s var(--ease-out, ease-out);
}

.dl-flow-node--sink:hover {
  color: var(--brand-600, var(--el-color-primary));
  border-color: var(--brand-400, var(--el-color-primary));
}

.dl-flow-node--sink:focus-visible {
  outline: none;
  color: var(--brand-600, var(--el-color-primary));
  border-color: var(--brand-400, var(--el-color-primary));
  box-shadow: var(--focus-ring);
}

.dl-row--click {
  cursor: pointer;
  transition: background 0.2s var(--ease-out, ease-out);
}

.dl-row--click:hover {
  background: var(--bg-elevated, var(--el-bg-color-page));
}

.dl-row--click:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.dl-row-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dl-row-link {
  font-size: 11px;
  color: var(--brand-400, var(--el-color-primary));
}

.dl-reverse-list {
  max-height: 320px;
  overflow: auto;
}

/* ---------- 三轮增强：拓扑可点 / 连线着色 / 模板库 / 表单模式 / 分页 ---------- */
.dl-flow-node--link {
  cursor: pointer;
  transition:
    border-color 0.2s var(--ease-out, ease-out),
    color 0.2s var(--ease-out, ease-out),
    box-shadow 0.2s var(--ease-out, ease-out);
}

.dl-flow-node--link:hover {
  color: var(--brand-600, var(--el-color-primary));
  border-color: var(--brand-400, var(--el-color-primary));
}

.dl-flow-node--link:focus-visible {
  outline: none;
  border-color: var(--brand-400, var(--el-color-primary));
  box-shadow: var(--focus-ring);
}

.dl-flow-toggle {
  padding: 2px 8px;
  font-size: 11.5px;
  color: var(--brand-400, var(--el-color-primary));
  cursor: pointer;
  background: transparent;
  border: 1px dashed var(--brand-300, var(--el-color-primary-light-5));
  border-radius: var(--radius-sm, var(--el-border-radius-base));
  transition:
    border-color 0.2s var(--ease-out, ease-out),
    color 0.2s var(--ease-out, ease-out);
}

.dl-flow-toggle:hover {
  color: var(--brand-600, var(--el-color-primary));
  border-color: var(--brand-400, var(--el-color-primary));
}

.dl-flow-toggle:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.dl-toolbar-batch {
  margin-left: auto;
}

.dl-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.dl-field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.dl-field-head .dl-field-label {
  margin-bottom: 0;
}

.dl-tpl-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dl-tpl-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  text-align: left;
  cursor: pointer;
  background: var(--bg-elevated, var(--el-bg-color-page));
  border: 1px solid var(--border-default, var(--el-border-color-lighter));
  border-radius: var(--radius-md, var(--el-border-radius-base));
  transition:
    border-color 0.2s var(--ease-out, ease-out),
    box-shadow 0.2s var(--ease-out, ease-out);
}

.dl-tpl-card:hover {
  border-color: var(--brand-400, var(--el-color-primary));
}

.dl-tpl-card--active {
  border-color: var(--brand-500, var(--el-color-primary));
  box-shadow: var(--focus-ring);
}

.dl-tpl-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, var(--el-text-color-primary));
}

.dl-tpl-desc {
  font-size: 11.5px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.dl-form-pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dl-sink-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 260px;
  overflow: auto;
}

.dl-sink-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.dl-sink-index {
  flex: 0 0 20px;
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 11px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
  text-align: right;
}

.dl-sink-select {
  flex: 1 1 auto;
}

@media (prefers-reduced-motion: reduce) {
  .dl-flow-edge {
    animation: none;
  }
}
</style>
