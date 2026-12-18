<script setup lang="ts">
/**
 * 任务派发页
 *
 * 派发任务列表 + 新建派发 + 详情/取消/暂停/恢复/删除 + 节点列表/删除
 */
import { message } from "@repo/core";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReSegmented from "@repo/ui/re-segmented";
import ReInput from "@repo/ui/re-input";
import ReDialog from "@repo/ui/re-dialog";
import ReSelect from "@repo/ui/re-select";
import ReInputNumber from "@repo/ui/re-input-number";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CircleClose, Delete, Monitor, Plus, VideoPause, VideoPlay, View } from "@element-plus/icons-vue";
import {
  cancelDispatchTask,
  createDispatchTask,
  deleteDispatchTask,
  getDispatchMeta,
  getDispatchTask,
  listDispatchNodes,
  listDispatchTasks,
  pauseDispatchTask,
  removeDispatchNode,
  resumeDispatchTask,
} from "../api/taskApi";
import type { DispatchMeta, DispatchNode, DispatchTask, DispatchTaskDetail } from "../api/types";
import type { RePageResult, ReTableColumn, ReTableLoadParams, ReTableSearchConfig } from "@repo/ui/re-table";
import { useTaskRealtimeConnected, useTaskRealtimeRefresh } from "../composables/useTaskRealtime";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReIcon from "@repo/ui/re-icon";

const taskTableRef = ref();
const nodeTableRef = ref();
const tasks = ref<DispatchTask[]>([]);
const nodes = ref<DispatchNode[]>([]);
const loading = ref(false);
const nodeLoading = ref(false);

const taskStatusMap: Record<string, { label: string; type: "success" | "warning" | "info" | "danger" | "primary" }> = {
  PENDING: { label: "待处理", type: "info" },
  RUNNING: { label: "执行中", type: "primary" },
  SUCCESS: { label: "成功", type: "success" },
  FAILED: { label: "失败", type: "danger" },
  CANCELLED: { label: "已取消", type: "warning" },
  PAUSED: { label: "已暂停", type: "warning" },
  TIMEOUT: { label: "超时", type: "danger" },
};

function statusMeta(status?: string) {
  return taskStatusMap[String(status ?? "").toUpperCase()] ?? { label: status || "未知", type: "info" as const };
}

function statusOf(task: DispatchTask): string {
  return String(task.status ?? "").toUpperCase();
}

const TERMINAL_STATUSES = ["SUCCESS", "FAILED", "CANCELLED", "TIMEOUT"];

/** 毫秒时间戳格式化为可读时间（空/0 显示 -） */
function fmtTime(ts?: number | string): string {
  if (ts == null || ts === "") return "-";
  const n = typeof ts === "number" ? ts : Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "-";
  const d = new Date(n);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 相对时间（节点心跳用），无法解析时回落原值 */
function fmtRelative(ts?: string): string {
  if (!ts) return "-";
  const t = Date.parse(ts.replace(" ", "T"));
  if (!Number.isFinite(t)) return ts;
  const diff = Date.now() - t;
  if (diff < 0) return ts;
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return sec + " 秒前";
  const min = Math.floor(sec / 60);
  if (min < 60) return min + " 分钟前";
  const hour = Math.floor(min / 60);
  if (hour < 24) return hour + " 小时前";
  return Math.floor(hour / 24) + " 天前";
}

/* ---- 筛选（状态快捷筛选 + 关键词，前端过滤；默认按创建时间倒序） ---- */
const quickStatus = ref("");
const keyword = ref("");
const statusOptions = computed(() => [
  { label: `全部 (${tasks.value.length})`, value: "" },
  { label: `待处理 (${tasks.value.filter((t) => statusOf(t) === "PENDING").length})`, value: "PENDING" },
  { label: `执行中 (${tasks.value.filter((t) => statusOf(t) === "RUNNING").length})`, value: "RUNNING" },
  { label: `成功 (${tasks.value.filter((t) => statusOf(t) === "SUCCESS").length})`, value: "SUCCESS" },
  { label: `失败 (${tasks.value.filter((t) => statusOf(t) === "FAILED").length})`, value: "FAILED" },
  { label: `已暂停 (${tasks.value.filter((t) => statusOf(t) === "PAUSED").length})`, value: "PAUSED" },
  { label: `已取消 (${tasks.value.filter((t) => statusOf(t) === "CANCELLED").length})`, value: "CANCELLED" },
  { label: `超时 (${tasks.value.filter((t) => statusOf(t) === "TIMEOUT").length})`, value: "TIMEOUT" },
]);
const activeCount = computed(() => tasks.value.filter((t) => ["PENDING", "RUNNING"].includes(statusOf(t))).length);
/** 在线节点数（节点区标题用） */
const onlineNodes = computed(() => nodes.value.filter((n) => n.online).length);
/** 空态文案（区分加载失败 / 筛选为空 / 台账为空，与调度管理同口径） */
const emptyState = computed(() => {
  if (loadError.value) {
    return { icon: "Warning", title: "任务列表加载失败", description: loadError.value };
  }
  if (isFiltering.value) {
    return { icon: "Search", title: "当前筛选无结果", description: "调整状态或关键词后再试" };
  }
  return { icon: "Tickets", title: "暂无派发任务", description: "点击「新建派发」提交任务，或等待工作端接入后重试" };
});
const sortedTasks = computed(() => [...tasks.value].sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0)));
const filteredTasks = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return sortedTasks.value.filter((t) => {
    if (quickStatus.value && statusOf(t) !== quickStatus.value) return false;
    if (!kw) return true;
    return `${t.taskId ?? ""} ${t.taskType ?? ""}`.toLowerCase().includes(kw);
  });
});
const isFiltering = computed(() => quickStatus.value !== "" || keyword.value.trim() !== "");
function clearFilters() {
  quickStatus.value = "";
  keyword.value = "";
  searchModel.value = { keyword: "" };
  taskTableRef.value?.goto?.(1);
}

/* ---- 分页 / 检索（统一交给 ReTable 的 loader + 搜索区，口径同「调度管理」） ---- */
const query = ref({ page: 1, pageSize: 20 });
const searchModel = ref<Record<string, unknown>>({ keyword: "" });
const SEARCH: ReTableSearchConfig = {
  title: "任务检索",
  showToggle: true,
  showSearchBtn: true,
  showResetBtn: true,
  filters: [
    { key: "keyword", label: "关键词", type: "input", placeholder: "任务 ID / 任务类型" },
  ],
};
const totalFiltered = computed(() => filteredTasks.value.length);
/** ReTable 的搜索模型同步到页面关键词（空态/计数与表格用同一份条件） */
watch(() => searchModel.value.keyword, (v) => { keyword.value = String(v ?? ""); });

/**
 * ReTable loader：一次性取回任务台账，按搜索/状态过滤后切片。
 *
 * <p>后端 `/task/list` 返回数组（无服务端分页），因此过滤与分页在这里完成；
 * 与页面顶部状态分段共用 `quickStatus`，保证「筛选 + 检索 + 翻页」同一份数据。</p>
 *
 * @param params ReTable 传入的页码 / 每页条数 / 搜索模型
 * @returns 当前页行 + 过滤后总数
 */
async function loadTaskPage(params: ReTableLoadParams): Promise<RePageResult<DispatchTask>> {
  await loadTasks(true);
  const search = (params?.params ?? {}) as Record<string, unknown>;
  const kw = String(search.keyword ?? "").trim().toLowerCase();
  const status = String(quickStatus.value || "");
  const rows = sortedTasks.value.filter((t) => {
    if (status && statusOf(t) !== status) return false;
    if (!kw) return true;
    return `${t.taskId ?? ""} ${t.taskType ?? ""}`.toLowerCase().includes(kw);
  });
  const pageNo = Math.max(1, Number(params?.page ?? query.value.page ?? 1));
  const size = Math.max(1, Number(params?.pageSize ?? query.value.pageSize ?? 20));
  const start = (pageNo - 1) * size;
  return { data: rows.slice(start, start + size), total: rows.length };
}

/** 状态分段切换：回到第 1 页并重查（与调度管理快捷筛选同口径） */
function selectQuickStatus(value: string | number | boolean | undefined) {
  quickStatus.value = String(value ?? "");
  taskTableRef.value?.goto?.(1);
}

/** 静默重查当前页（实时推送 / 轮询兜底 / 操作后刷新） */
function refreshTable() {
  taskTableRef.value?.reload?.({ resetPage: false });
}

/* ---- 实时推送（全局 socket 优先，回落 SSE）：状态变化即静默重查 ---- */
const realtimeConnected = useTaskRealtimeConnected();
useTaskRealtimeRefresh(() => { refreshTable(); });

/* ---- 轮询兜底：实时在线时 30s 安全轮询；未连上时按原 5s（仅活跃任务） ---- */
const autoTimer = ref<ReturnType<typeof setInterval> | null>(null);
function syncAutoRefresh() {
  if (autoTimer.value) { clearInterval(autoTimer.value); autoTimer.value = null; }
  if (activeCount.value <= 0) return;
  const interval = realtimeConnected.value ? 30000 : 5000;
  autoTimer.value = setInterval(() => { refreshTable(); }, interval);
}
watch([activeCount, realtimeConnected], syncAutoRefresh);
onBeforeUnmount(() => { if (autoTimer.value) clearInterval(autoTimer.value); });

const lastUpdated = ref<Date | null>(null);
const loadError = ref("");
const staleData = ref(false);
async function loadTasks(silent = false) {
  if (!silent) loading.value = true;
  try {
    const res = await listDispatchTasks();
    tasks.value = (res?.data ?? []) as DispatchTask[];
    lastUpdated.value = new Date();
    loadError.value = "";
    staleData.value = false;
  } catch (e) {
    const msg = (e as Error)?.message ?? "加载任务失败";
    loadError.value = msg;
    staleData.value = tasks.value.length > 0;
    if (!silent) message.error(msg);
  } finally {
    if (!silent) loading.value = false;
  }
}

const nodeError = ref("");
async function loadNodes(silent = false) {
  if (!silent) nodeLoading.value = true;
  try {
    const res = await listDispatchNodes();
    nodes.value = (res?.data ?? []) as DispatchNode[];
    nodeError.value = "";
  } catch (e) {
    const msg = (e as Error)?.message ?? "加载节点失败";
    nodeError.value = msg;
    if (!silent) message.error(msg);
  } finally {
    if (!silent) nodeLoading.value = false;
  }
}

/* ================== 任务操作 ================== */

const opTaskId = ref("");
const opNodeId = ref("");
const selectedTasks = ref<DispatchTask[]>([]);
const batchBusy = ref(false);

function onTaskSelectionChange(rows: DispatchTask[]) {
  selectedTasks.value = rows ?? [];
}

/** 清空表格勾选（批量操作后调用，避免 vxe 选中模型残留） */
function clearSelection() {
  taskTableRef.value?.clearAllSelection?.();
  selectedTasks.value = [];
}

async function runTaskAction(action: "cancel" | "pause" | "resume" | "delete", task: DispatchTask) {
  const fn = {
    cancel: cancelDispatchTask,
    pause: pauseDispatchTask,
    resume: resumeDispatchTask,
    delete: deleteDispatchTask,
  }[action];
  const res = await fn(task.taskId!);
  const ok = (res?.data as { success?: boolean } | undefined)?.success;
  return ok !== false;
}

async function handleTaskAction(action: "cancel" | "pause" | "resume" | "delete", task: DispatchTask) {
  if (opTaskId.value) return;
  const name = task.taskId ?? task.taskType ?? "任务";
  if (action === "delete") {
    try {
      await message.confirm(`确认删除任务「${name}」？`, "提示", "确认删除");
    } catch {
      return;
    }
  }
  opTaskId.value = task.taskId!;
  try {
    const ok = await runTaskAction(action, task);
    if (!ok) {
      message.error("任务当前状态不可执行该操作（可能已结束），已刷新列表");
    } else {
      message.success({ cancel: "已取消", pause: "已暂停", resume: "已恢复", delete: "已删除" }[action]);
    }
    refreshTable();
    if (action === "delete" && detailTaskId.value === task.taskId) detailOpen.value = false;
  } catch (e) {
    message.error((e as Error)?.message ?? "操作失败");
  } finally {
    opTaskId.value = "";
  }
}

async function handleBatch(action: "cancel" | "delete") {
  if (batchBusy.value || !selectedTasks.value.length) return;
  const targets = [...selectedTasks.value];
  const label = action === "delete" ? "删除" : "取消";
  try {
    await message.confirm(`确认${label}选中的 ${targets.length} 个任务？`, "提示", `确认${label}`);
  } catch {
    return;
  }
  batchBusy.value = true;
  let okCount = 0;
  const failures: string[] = [];
  try {
    for (const task of targets) {
      try {
        const ok = await runTaskAction(action, task);
        if (ok) okCount += 1;
        else failures.push(task.taskId ?? "未知任务");
      } catch {
        failures.push(task.taskId ?? "未知任务");
      }
    }
    if (failures.length) {
      message.error(`批量${label}完成：成功 ${okCount}，失败 ${failures.length}（${failures.slice(0, 3).join("、")}）`);
    } else {
      message.success(`已${label} ${okCount} 个任务`);
    }
    selectedTasks.value = [];
    refreshTable();
  } finally {
    batchBusy.value = false;
  }
}

/* ---- 任务详情抽屉 ---- */
const detailOpen = ref(false);
const detailLoading = ref(false);
const detail = ref<DispatchTaskDetail | null>(null);
const detailError = ref("");
const detailTaskId = ref("");
const detailTimer = ref<ReturnType<typeof setInterval> | null>(null);

function stopDetailRefresh() {
  if (detailTimer.value) { clearInterval(detailTimer.value); detailTimer.value = null; }
}

async function refreshDetail() {
  const id = detailTaskId.value;
  if (!id) return;
  try {
    const res = await getDispatchTask(id);
    const next = (res?.data ?? null) as DispatchTaskDetail | null;
    if (next) {
      detail.value = next;
      detailError.value = "";
      const st = String(next.status ?? "").toUpperCase();
      if (TERMINAL_STATUSES.includes(st)) stopDetailRefresh();
      return;
    }
    detailError.value = "未取到任务详情";
  } catch (e) {
    detailError.value = (e as Error)?.message ?? "加载任务详情失败";
  } finally {
    detailLoading.value = false;
  }
}

async function openDetail(task: DispatchTask) {
  if (!task.taskId) return;
  detailTaskId.value = task.taskId;
  detailOpen.value = true;
  detailLoading.value = true;
  detailError.value = "";
  detail.value = null;
  stopDetailRefresh();
  await refreshDetail();
  detailTimer.value = setInterval(() => { void refreshDetail(); }, 5000);
}

watch(detailOpen, (open) => { if (!open) stopDetailRefresh(); });
function detailRows() {
  const d = detail.value;
  if (!d) return [] as { label: string; value: string }[];
  const t = d.task ?? {};
  const r = d.result ?? {};
  const rows: { label: string; value: string }[] = [
    { label: "任务ID", value: d.taskId ?? t.taskId ?? "-" },
    { label: "状态", value: statusMeta(d.status).label },
    { label: "任务类型", value: t.taskType ?? "-" },
    { label: "来源节点", value: t.sourceNodeId ?? "-" },
    { label: "优先级", value: t.priority ?? "-" },
    { label: "超时（毫秒）", value: t.timeoutMs != null ? String(t.timeoutMs) : "-" },
    { label: "最大重试", value: t.maxRetries != null ? String(t.maxRetries) : "-" },
    { label: "分片", value: t.shardCount != null ? `${t.shardIndex ?? -1}/${t.shardCount}` : "-" },
    { label: "已暂停标记", value: t.paused ? "是" : "否" },
  ];
  if (t.payload != null && String(t.payload) !== "") rows.push({ label: "载荷", value: prettifyPayload(String(t.payload)) });
  const tagText = t.tags && Object.keys(t.tags).length ? Object.entries(t.tags).map(([k, v]) => `${k}=${v}`).join("，") : "-";
  rows.push({ label: "标签", value: tagText });
  if (r.errorMessage) rows.push({ label: "失败原因", value: r.errorMessage });
  if (r.workerNodeId) rows.push({ label: "工作端", value: r.workerNodeId });
  if (r.durationMs != null) rows.push({ label: "耗时（毫秒）", value: String(r.durationMs) });
  return rows;
}

function prettifyPayload(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function copyDetailText() {
  const id = detailTaskId.value;
  const t = tasks.value.find((x) => x.taskId === id);
  const text = id ? `${id}` : "";
  if (!text || !navigator.clipboard) return;
  void navigator.clipboard.writeText(text);
  message.success(t ? "已复制任务 ID" : "已复制");
}

/** 状态时间线：优先用后端记录的 status/at，缺失时回落当前状态（无时间） */
const detailTimeline = computed(() => {
  const d = detail.value;
  if (!d) return [] as Array<{ status: string; at: number }>;
  const history = (d.history ?? [])
    .filter((x) => x && x.status)
    .map((x) => ({ status: String(x.status).toUpperCase(), at: Number(x.at ?? 0) }));
  if (history.length) return history;
  const st = String(d.status ?? "").toUpperCase();
  return st ? [{ status: st, at: 0 }] : [];
});

/** 执行结果 JSON（含 data 载荷），无结果返回空串 */
const detailResultJson = computed(() => {
  const r = detail.value?.result;
  if (!r) return "";
  try {
    return JSON.stringify(r, null, 2);
  } catch {
    return String(r);
  }
});

function copyResultJson() {
  const text = detailResultJson.value;
  if (!text || !navigator.clipboard) return;
  void navigator.clipboard.writeText(text);
  message.success("已复制执行结果");
}

/* ---- 新建派发 ---- */
const meta = ref<DispatchMeta | null>(null);
const metaError = ref("");
const createOpen = ref(false);
const createBusy = ref(false);
const createForm = ref({
  taskType: "",
  payload: "",
  timeoutMs: 30000,
  maxRetries: 3,
  priority: "MEDIUM",
  strategy: "ROUND",
  remote: false,
  targetNodeId: "",
  tagsText: "",
  traceId: "",
  idempotencyKey: "",
});

const executorTypeOptions = computed(() =>
  (meta.value?.executorTypes ?? []).map((v) => ({ label: v, value: v })),
);
const priorityOptions = [
  { label: "低", value: "LOW" },
  { label: "中", value: "MEDIUM" },
  { label: "高", value: "HIGH" },
];
const strategyOptions = [
  { label: "轮询", value: "ROUND" },
  { label: "随机", value: "RANDOM" },
  { label: "权重", value: "WEIGHT" },
  { label: "标签", value: "TAG" },
];

async function loadMeta() {
  try {
    const res = await getDispatchMeta();
    meta.value = (res?.data ?? null) as DispatchMeta | null;
    metaError.value = "";
  } catch (e) {
    metaError.value = (e as Error)?.message ?? "加载元信息失败";
  }
}

function parseTags(text: string): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const part of text.split(/[,\n]/)) {
    const item = part.trim();
    if (!item) continue;
    const idx = item.indexOf("=");
    if (idx <= 0) continue;
    tags[item.slice(0, idx).trim()] = item.slice(idx + 1).trim();
  }
  return tags;
}

async function submitCreate() {
  const taskType = createForm.value.taskType.trim();
  if (!taskType) {
    message.error("请填写任务类型");
    return;
  }
  createBusy.value = true;
  try {
    const res = await createDispatchTask({
      taskType,
      payload: createForm.value.payload,
      tags: parseTags(createForm.value.tagsText),
      timeoutMs: createForm.value.timeoutMs,
      maxRetries: createForm.value.maxRetries,
      priority: createForm.value.priority,
      strategy: createForm.value.strategy,
      remote: createForm.value.remote,
      targetNodeId: createForm.value.targetNodeId.trim() || undefined,
      traceId: createForm.value.traceId.trim() || undefined,
      idempotencyKey: createForm.value.idempotencyKey.trim() || undefined,
    });
    const data = res?.data as { success?: boolean; taskId?: string; message?: string } | undefined;
    if (!data?.success || !data.taskId) {
      message.error(data?.message ?? "新建派发失败");
      return;
    }
    message.success(`已派发任务 ${data.taskId}`);
    createOpen.value = false;
    refreshTable();
  } catch (e) {
    message.error((e as Error)?.message ?? "新建派发失败");
  } finally {
    createBusy.value = false;
  }
}

async function handleRemoveNode(node: DispatchNode) {
  if (opNodeId.value) return;
  try {
    await message.confirm(`确认移除节点「${node.nodeId}」？`, "提示", "确认移除");
  } catch {
    return;
  }
  opNodeId.value = node.nodeId!;
  try {
    await removeDispatchNode(node.nodeId!);
    message.success("节点已移除");
    await loadNodes();
  } catch (e) {
    message.error((e as Error)?.message ?? "移除失败");
  } finally {
    opNodeId.value = "";
  }
}

const taskColumns: ReTableColumn[] = [
  { prop: "taskId", label: "任务ID", minWidth: 160, showOverflowTooltip: true },
  { prop: "taskType", label: "任务类型", minWidth: 120, slot: "taskType" },
  { prop: "status", label: "状态", width: 100, slot: "taskStatus", align: "center" },
  { prop: "retryCount", label: "重试次数", width: 90, align: "center" },
  { prop: "createdAt", label: "创建时间", width: 170, align: "center", slot: "createdAt" },
  { prop: "completedAt", label: "完成时间", width: 170, align: "center", slot: "completedAt" },
  { prop: "action", label: "操作", width: 200, slot: "action", fixed: "right" },
];

const nodeColumns: ReTableColumn[] = [
  { prop: "nodeId", label: "节点ID", minWidth: 160, showOverflowTooltip: true },
  { prop: "host", label: "主机", minWidth: 130, slot: "host" },
  { prop: "port", label: "端口", width: 80, align: "center" },
  { prop: "tags", label: "标签", minWidth: 120, slot: "tags" },
  { prop: "weight", label: "权重", width: 80, align: "center" },
  { prop: "online", label: "在线", width: 80, slot: "online", align: "center" },
  { prop: "lastHeartbeat", label: "最后心跳", minWidth: 160, slot: "lastHeartbeat" },
  { prop: "action", label: "操作", width: 100, slot: "action", fixed: "right" },
];

onMounted(() => {
  loadTasks();
  loadNodes();
  loadMeta();
});
onBeforeUnmount(() => {
  if (autoTimer.value) { clearInterval(autoTimer.value); autoTimer.value = null; }
  stopDetailRefresh();
});
</script>

<template>
  <div class="task-page">
    <ReTable
      ref="taskTableRef"
      class="job-table"
      table-id="task-dispatch"
      :loader="loadTaskPage"
      :params="query"
      :columns="taskColumns"
      row-key="taskId"
      show-selection
      v-model:page="query.page"
      v-model:page-size="query.pageSize"
      v-model:search-model="searchModel"
      :search="SEARCH"
      :page-sizes="[10, 20, 50, 100]"
      :auto-refresh="{ defaultOn: true, interval: realtimeConnected ? 30000 : 10000, paused: Boolean(opTaskId) || createOpen || detailOpen }"
      @selection-change="onTaskSelectionChange"
    >
      <template #toolbar>
        <ReSegmented :model-value="quickStatus" :options="statusOptions" aria-label="任务状态快捷筛选" @update:model-value="selectQuickStatus"/>
        <span class="job-toolbar-hint">
          共 {{ tasks.length }} 个任务<template v-if="quickStatus"> · 筛选 {{ totalFiltered }}</template><template v-if="activeCount"> · 活跃 {{ activeCount }}</template><template v-if="realtimeConnected"> · 实时</template><template v-if="lastUpdated"> · 更新于 {{ fmtTime(lastUpdated.getTime()) }}</template><template v-if="staleData">（数据可能过期）</template>
        </span>
        <ReButton layout="square" icon="Refresh" :loading="loading" tip="刷新任务列表" aria-label="刷新" @click="refreshTable"/>
        <ReButton text type="primary" icon="Plus" aria-label="新建派发" @click="createOpen = true">新建派发</ReButton>
        <template v-if="selectedTasks.length">
          <span class="job-toolbar-selected">已选 {{ selectedTasks.length }} 项</span>
          <ReButton text type="warning" icon="CircleClose" :loading="batchBusy" :disabled="batchBusy" @click="handleBatch('cancel')">批量取消</ReButton>
          <ReButton text type="danger" icon="Delete" :loading="batchBusy" :disabled="batchBusy" @click="handleBatch('delete')">批量删除</ReButton>
          <ReButton text icon="RefreshLeft" :disabled="batchBusy" @click="clearSelection">清空选择</ReButton>
        </template>
      </template>

      <template #empty>
        <div class="page-empty">
          <span class="page-empty__icon" aria-hidden="true"><ReIcon :name="emptyState.icon" :size="22"/></span>
          <span class="page-empty__title">{{ emptyState.title }}</span>
          <span class="page-empty__desc">{{ emptyState.description }}</span>
          <span class="page-empty__actions">
            <ReButton v-if="!loadError && !isFiltering" type="primary" icon="Plus" @click="createOpen = true">新建派发</ReButton>
            <ReButton icon="Refresh" @click="refreshTable">{{ loadError ? '重试' : '刷新' }}</ReButton>
          </span>
        </div>
      </template>

        <template #taskType="{ row }">
          <ReTag type="primary" effect="plain" >{{ row.taskType || "-" }}</ReTag>
        </template>
        <template #taskStatus="{ row }">
          <ReTag :type="statusMeta(row.status).type" effect="plain" >
            {{ statusMeta(row.status).label }}
          </ReTag>
        </template>
        <template #createdAt="{ row }">
          {{ fmtTime(row.createdAt) }}
        </template>
        <template #completedAt="{ row }">
          {{ fmtTime(row.completedAt) }}
        </template>
        <template #action="{ row }">
          <span class="task-actions">
            <ReButton layout="square" :icon="View" tip="详情" aria-label="详情" @click="openDetail(row)"/>
            <template v-if="TERMINAL_STATUSES.includes(statusOf(row))">
              <ReButton layout="square" type="danger" :icon="Delete" :loading="opTaskId === row.taskId" tip="删除" aria-label="删除" @click="handleTaskAction('delete', row)"/>
            </template>
            <template v-else-if="statusOf(row) === 'PAUSED'">
              <ReButton layout="square" type="success" :icon="VideoPlay" :loading="opTaskId === row.taskId" tip="恢复" aria-label="恢复" @click="handleTaskAction('resume', row)"/>
              <ReButton layout="square" type="warning" :icon="CircleClose" :loading="opTaskId === row.taskId" tip="取消" aria-label="取消" @click="handleTaskAction('cancel', row)"/>
              <ReButton layout="square" type="danger" :icon="Delete" :loading="opTaskId === row.taskId" tip="删除" aria-label="删除" @click="handleTaskAction('delete', row)"/>
            </template>
            <template v-else-if="statusOf(row) === 'PENDING'">
              <ReButton layout="square" type="warning" :icon="VideoPause" :loading="opTaskId === row.taskId" tip="暂停" aria-label="暂停" @click="handleTaskAction('pause', row)"/>
              <ReButton layout="square" type="warning" :icon="CircleClose" :loading="opTaskId === row.taskId" tip="取消" aria-label="取消" @click="handleTaskAction('cancel', row)"/>
              <ReButton layout="square" type="danger" :icon="Delete" :loading="opTaskId === row.taskId" tip="删除" aria-label="删除" @click="handleTaskAction('delete', row)"/>
            </template>
            <template v-else>
              <ReButton layout="square" type="warning" :icon="CircleClose" :loading="opTaskId === row.taskId" tip="取消" aria-label="取消" @click="handleTaskAction('cancel', row)"/>
              <ReButton layout="square" type="danger" :icon="Delete" :loading="opTaskId === row.taskId" tip="删除" aria-label="删除" @click="handleTaskAction('delete', row)"/>
            </template>
          </span>
        </template>
      </ReTable>
    </div>

    <section class="task-nodes">
      <header class="task-nodes__head">
        <span class="task-nodes__title">执行节点</span>
        <span class="job-toolbar-hint">共 {{ nodes.length }} 个节点<template v-if="nodes.length"> · 在线 {{ onlineNodes }}</template></span>
        <ReButton layout="square" icon="Refresh" :loading="nodeLoading" tip="刷新节点" aria-label="刷新节点" @click="loadNodes()"/>
      </header>
      <ReSkeleton v-if="nodeLoading && !nodes.length" :rows="5" animated loading/>
      <div v-else-if="nodeError && !nodes.length" class="task-page__state">
        <p>节点列表加载失败：{{ nodeError }}</p>
        <ReButton layout="modern" @click="loadNodes()">重试</ReButton>
      </div>
      <ReTable
        v-else
        ref="nodeTableRef"
        table-id="task-node"
        :columns="nodeColumns"
        :data="nodes"
        row-key="nodeId"
        v-loading="nodeLoading"
        :config="{ pagination: { enable: false } }"
      >
        <template #host="{ row }">
          <span v-if="row.host">{{ row.host }}</span>
          <span v-else class="task-dim">-</span>
        </template>
        <template #tags="{ row }">
          <ReTag v-for="t in row.tags ?? []" :key="t" type="info" effect="plain" class="task-tag-mr">
            {{ t }}
          </ReTag>
          <span v-if="!row.tags?.length" class="task-dim">-</span>
        </template>
        <template #online="{ row }">
          <span :class="['task-status-pill', row.online ? 'on' : 'off']">
            {{ row.online ? "在线" : "离线" }}
          </span>
        </template>
        <template #lastHeartbeat="{ row }">
          <span v-if="row.lastHeartbeat" :title="row.lastHeartbeat">{{ fmtRelative(row.lastHeartbeat) }}</span>
          <span v-else class="task-dim">-</span>
        </template>
        <template #action="{ row }">
          <ReButton layout="square" type="danger" :icon="Delete" :loading="opNodeId === row.nodeId" tip="移除" aria-label="移除" @click="handleRemoveNode(row)"/>
        </template>
      </ReTable>
      <p v-if="!nodeLoading && !nodes.length" class="task-page__empty-note">暂无执行节点：未装 scatter 时自动发现不生效，请在配置中登记静态节点（plugin.taskdistribution.nodes）。</p>
    </section>

    <el-drawer v-model="detailOpen" title="任务详情" size="420px">
      <ReSkeleton v-if="detailLoading && !detail" :rows="8" animated loading/>
      <div v-else-if="detailError && !detail" class="task-page__state">
        <p class="task-detail__error">{{ detailError }}</p>
        <ReButton layout="modern" @click="refreshDetail">重试</ReButton>
      </div>
      <template v-else>
        <div class="task-detail__head">
          <ReTag :type="statusMeta(detail?.status).type" effect="plain">{{ statusMeta(detail?.status).label }}</ReTag>
          <ReButton layout="modern" @click="copyDetailText">复制任务 ID</ReButton>
        </div>
        <dl class="task-detail__list">
          <div v-for="row in detailRows()" :key="row.label" class="task-detail__row">
            <dt>{{ row.label }}</dt>
            <dd :class="{ 'task-detail__payload': row.label === '载荷' }">{{ row.value }}</dd>
          </div>
        </dl>
        <div v-if="detail && detailTimeline.length" class="task-detail__section">
          <div class="task-detail__section-title">状态时间线</div>
          <el-timeline class="task-detail__timeline">
            <el-timeline-item
              v-for="(item, idx) in detailTimeline"
              :key="idx"
              :timestamp="fmtTime(item.at)"
              :type="statusMeta(item.status).type === 'primary' ? 'primary' : statusMeta(item.status).type"
              placement="top"
            >
              {{ statusMeta(item.status).label }}
            </el-timeline-item>
          </el-timeline>
        </div>
        <div v-if="detail && detailResultJson" class="task-detail__section">
          <div class="task-detail__section-title">
            执行结果
            <ReButton layout="modern" @click="copyResultJson">复制 JSON</ReButton>
          </div>
          <pre class="task-detail__json">{{ detailResultJson }}</pre>
        </div>
        <div v-if="detail" class="task-detail__actions">
          <ReButton v-if="String(detail.status ?? '').toUpperCase() === 'PENDING'" layout="modern" type="warning" :loading="opTaskId === detailTaskId" @click="handleTaskAction('pause', { taskId: detailTaskId } as DispatchTask)">暂停</ReButton>
          <ReButton v-if="String(detail.status ?? '').toUpperCase() === 'PAUSED'" layout="modern" type="success" :loading="opTaskId === detailTaskId" @click="handleTaskAction('resume', { taskId: detailTaskId } as DispatchTask)">恢复</ReButton>
          <ReButton v-if="!TERMINAL_STATUSES.includes(String(detail.status ?? '').toUpperCase())" layout="modern" type="warning" :loading="opTaskId === detailTaskId" @click="handleTaskAction('cancel', { taskId: detailTaskId } as DispatchTask)">取消</ReButton>
          <ReButton layout="modern" type="danger" :loading="opTaskId === detailTaskId" @click="handleTaskAction('delete', { taskId: detailTaskId } as DispatchTask)">删除</ReButton>
        </div>
      </template>
    </el-drawer>

    <ReDialog v-model="createOpen" title="新建派发" width="560" layout="modern">
      <div class="task-create">
        <label class="task-create__field">
          <span>任务类型</span>
          <ReSelect v-if="executorTypeOptions.length" v-model="createForm.taskType" :options="executorTypeOptions" placeholder="选择已注册执行器" aria-label="任务类型" allow-input />
          <ReInput v-else v-model="createForm.taskType" placeholder="填写执行器类型" aria-label="任务类型" />
        </label>
        <label class="task-create__field">
          <span>业务载荷（JSON 文本或纯文本）</span>
          <ReInput v-model="createForm.payload" type="textarea" :rows="4" placeholder='JSON 文本或纯文本' aria-label="业务载荷" />
        </label>
        <div class="task-create__row">
          <label class="task-create__field">
            <span>执行超时（毫秒）</span>
            <ReInputNumber v-model="createForm.timeoutMs" :min="1000" :step="1000" aria-label="执行超时" />
          </label>
          <label class="task-create__field">
            <span>最大重试</span>
            <ReInputNumber v-model="createForm.maxRetries" :min="0" :max="10" aria-label="最大重试" />
          </label>
        </div>
        <div class="task-create__row">
          <label class="task-create__field">
            <span>优先级</span>
            <ReSelect v-model="createForm.priority" :options="priorityOptions" aria-label="优先级" />
          </label>
          <label class="task-create__field">
            <span>多节点策略</span>
            <ReSelect v-model="createForm.strategy" :options="strategyOptions" aria-label="多节点策略" />
          </label>
        </div>
        <div class="task-create__row">
          <label class="task-create__field">
            <span>目标节点（可选）</span>
            <ReInput v-model="createForm.targetNodeId" placeholder="留空按策略选择" aria-label="目标节点" />
          </label>
          <label class="task-create__field">
            <span>允许远端</span>
            <ReSegmented v-model="createForm.remote" :options="[{ label: '仅本机', value: false }, { label: '允许远端', value: true }]" aria-label="允许远端" />
          </label>
        </div>
        <label class="task-create__field">
          <span>节点标签（key=value，逗号分隔）</span>
          <ReInput v-model="createForm.tagsText" placeholder="region=cn,gpu=true" aria-label="节点标签" />
        </label>
        <div class="task-create__row">
          <label class="task-create__field">
            <span>链路标识（可选）</span>
            <ReInput v-model="createForm.traceId" aria-label="链路标识" />
          </label>
          <label class="task-create__field">
            <span>幂等键（可选）</span>
            <ReInput v-model="createForm.idempotencyKey" aria-label="幂等键" />
          </label>
        </div>
        <p v-if="metaError" class="task-create__error">执行器元信息加载失败：{{ metaError }}（仍可手动填写类型）</p>
        <p v-else-if="meta && !(meta.executorTypes?.length)" class="task-create__error">当前宿主未注册执行器，提交后任务将失败并回传原因。</p>
      </div>
      <template #footer>
        <span class="task-create__footer">
          <ReButton layout="modern" @click="createOpen = false">取消</ReButton>
          <ReButton layout="modern" type="primary" :loading="createBusy" @click="submitCreate">派发</ReButton>
        </span>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
/* koi 令牌化：仅替换外观颜色/圆角，结构类名与布局逻辑保持不变（table 均挂 ref，禁止改 template）。
   每个 koi 令牌都带原 --el-* 回退，确保令牌未注入时视觉不变。 */
.task-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3, 12px);
  padding: 16px;
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  overflow: hidden;
}

/* 主表吃满剩余高度（与调度管理同一口径） */.task-page > .re-table {
  flex: 1 1 0;
  min-height: 0;
}

.task-page__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.task-page__title {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary, var(--el-text-color-primary));
  line-height: 1.4;
}

.task-page__subtitle {
  margin-top: 4px;
  font-size: 13px;
  color: var(--text-secondary, var(--el-text-color-secondary));
  line-height: 1.4;
}

.task-page__card {
  border-radius: var(--radius-lg, var(--el-radius-lg, 12px));
  border: 1px solid var(--border-subtle, var(--el-border-color-lighter));
  background: var(--bg-container, var(--el-bg-color));
  box-shadow: var(--shadow-sm);
  transition: box-shadow 0.2s var(--ease-out, ease-out), transform 0.2s var(--ease-out, ease-out);
}
.task-page__card:hover {
  box-shadow: var(--shadow-md);
}

.task-page__card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.task-page__card-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, var(--el-text-color-primary));
}

.task-page__card-icon {
  color: var(--brand-500, var(--el-color-primary));
}

.task-page__card-count {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.task-page__header-actions,
.task-page__card-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.task-page__batch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: var(--radius-lg, var(--el-radius-lg, 12px));
  border: 1px solid var(--border-subtle, var(--el-border-color-lighter));
  background: var(--bg-container, var(--el-bg-color));
  font-size: 13px;
}

.task-page__state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 24px 4px;
  font-size: 13px;
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.task-page__state p {
  margin: 0;
}

.task-page__stale {
  color: var(--status-warning, var(--el-color-warning));
}

.task-nodes {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 0 0 auto;
}

.task-nodes__head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.task-nodes__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, var(--el-text-color-primary));
}

.task-page__live {
  color: var(--status-success, var(--el-color-success));
}

.task-page__live::before {
  content: "●";
  margin-right: 2px;
  font-size: 9px;
  vertical-align: middle;
}

.task-detail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}

.task-detail__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}

.task-detail__payload {
  white-space: pre-wrap;
  word-break: break-all;
  font-family: var(--font-mono, monospace);
  font-size: 12px;
}

.task-detail__section {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle, var(--el-border-color-lighter));
}

.task-detail__section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, var(--el-text-color-primary));
}

.task-detail__timeline {
  padding-left: 4px;
  font-size: 13px;
}

.task-detail__json {
  margin: 0;
  padding: 10px 12px;
  max-height: 320px;
  overflow: auto;
  border-radius: var(--radius-md, 8px);
  background: var(--bg-fill, var(--el-fill-color-light));
  color: var(--text-primary, var(--el-text-color-primary));
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
}


.task-create {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.task-create__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  flex: 1 1 0;
  min-width: 0;
}

.task-create__row {
  display: flex;
  gap: 12px;
}

.task-create__error {
  margin: 0;
  font-size: 12px;
  color: var(--status-warning, var(--el-color-warning));
}

.task-create__footer {
  display: inline-flex;
  gap: 8px;
  justify-content: flex-end;
}

.task-actions {
  display: inline-flex;
  flex-wrap: nowrap;
  gap: 4px;
  align-items: center;
}

.task-page__filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.task-page__keyword {
  flex: 1 1 200px;
  min-width: 160px;
}

.task-page__meta {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.task-page__empty-note {
  margin: 12px 0 0;
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.task-detail__list {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.task-detail__row {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 12px;
  font-size: 13px;
}

.task-detail__row dt {
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.task-detail__row dd {
  margin: 0;
  color: var(--text-primary, var(--el-text-color-primary));
  word-break: break-all;
}

.task-detail__error {
  color: var(--status-danger, var(--el-color-danger));
  font-size: 13px;
}

.task-dim {
  color: var(--text-secondary, var(--el-text-color-secondary));
  font-size: 12px;
}

.task-tag-mr {
  margin-right: 4px;
}

.task-status-pill {
  display: inline-block;
  padding: 2px 8px;
  /* 胶囊圆角：koi radius-xl 优先，回退 EP full 档 */
  border-radius: var(--radius-xl, var(--el-radius-full, 9999px));
  font-size: 11px;
  font-weight: 600;
}

.task-status-pill.on {
  color: var(--status-success, var(--el-color-success));
  background: color-mix(in srgb, var(--status-success, var(--el-color-success)) 8%, transparent);
}

.task-status-pill.off {
  color: var(--text-secondary, var(--el-text-color-secondary));
  background: var(--bg-fill, var(--el-fill-color));
}

@media screen and (max-width: 768px) {
  .task-page {
    padding: 16px;
    gap: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .task-page__card {
    transition: none;
  }
}
</style>
