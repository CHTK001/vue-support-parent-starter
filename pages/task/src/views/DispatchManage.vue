<script setup lang="ts">
/**
 * 任务派发页
 *
 * 派发任务列表 + 详情/取消/暂停/恢复/删除 + 节点列表/删除
 */
import { message } from "@repo/core";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReSegmented from "@repo/ui/re-segmented";
import ReInput from "@repo/ui/re-input";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CircleClose, Delete, Monitor, VideoPause, VideoPlay, View } from "@element-plus/icons-vue";
import {
  cancelDispatchTask,
  deleteDispatchTask,
  getDispatchTask,
  listDispatchNodes,
  listDispatchTasks,
  pauseDispatchTask,
  removeDispatchNode,
  resumeDispatchTask,
} from "../api/taskApi";
import type { DispatchNode, DispatchTask, DispatchTaskDetail } from "../api/types";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import type { ReTableColumn } from "@repo/ui/re-table";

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
};

function statusMeta(status?: string) {
  return taskStatusMap[String(status ?? "").toUpperCase()] ?? { label: status || "未知", type: "info" as const };
}

/** 毫秒时间戳格式化为可读时间（空值显示 -） */
function fmtTime(ts?: number | string): string {
  if (ts == null || ts === "") return "-";
  const n = typeof ts === "number" ? ts : Number(ts);
  if (!Number.isFinite(n) || n <= 0) return String(ts);
  const d = new Date(n);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ---- 筛选（状态快捷筛选 + 关键词，前端过滤不改接口） ---- */
const quickStatus = ref("");
const keyword = ref("");
const statusOptions = computed(() => [
  { label: `全部 (${tasks.value.length})`, value: "" },
  { label: `待处理 (${tasks.value.filter((t) => String(t.status).toUpperCase() === "PENDING").length})`, value: "PENDING" },
  { label: `执行中 (${tasks.value.filter((t) => String(t.status).toUpperCase() === "RUNNING").length})`, value: "RUNNING" },
  { label: `失败 (${tasks.value.filter((t) => String(t.status).toUpperCase() === "FAILED").length})`, value: "FAILED" },
  { label: `已暂停 (${tasks.value.filter((t) => String(t.status).toUpperCase() === "PAUSED").length})`, value: "PAUSED" },
  { label: `已取消 (${tasks.value.filter((t) => String(t.status).toUpperCase() === "CANCELLED").length})`, value: "CANCELLED" },
]);
const activeCount = computed(() => tasks.value.filter((t) => ["PENDING", "RUNNING"].includes(String(t.status).toUpperCase())).length);
const filteredTasks = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return tasks.value.filter((t) => {
    if (quickStatus.value && String(t.status).toUpperCase() !== quickStatus.value) return false;
    if (!kw) return true;
    return `${t.taskId ?? ""} ${t.taskType ?? ""}`.toLowerCase().includes(kw);
  });
});

/* ---- 有活跃任务时自动静默刷新（无活跃任务自动停） ---- */
const autoTimer = ref<ReturnType<typeof setInterval> | null>(null);
function syncAutoRefresh() {
  if (autoTimer.value) { clearInterval(autoTimer.value); autoTimer.value = null; }
  if (activeCount.value > 0) {
    autoTimer.value = setInterval(() => { void loadTasks(true); }, 5000);
  }
}
watch(activeCount, syncAutoRefresh);
onBeforeUnmount(() => { if (autoTimer.value) clearInterval(autoTimer.value); });

const lastUpdated = ref<Date | null>(null);
async function loadTasks(silent = false) {
  if (!silent) loading.value = true;
  try {
    const res = await listDispatchTasks();
    tasks.value = (res?.data ?? []) as DispatchTask[];
    lastUpdated.value = new Date();
  } catch (e) {
    if (!silent) message.error((e as Error)?.message ?? "加载任务失败");
  } finally {
    if (!silent) loading.value = false;
  }
}

async function loadNodes() {
  nodeLoading.value = true;
  try {
    const res = await listDispatchNodes();
    nodes.value = (res?.data ?? []) as DispatchNode[];
  } catch (e) {
    message.error((e as Error)?.message ?? "加载节点失败");
  } finally {
    nodeLoading.value = false;
  }
}

/* ================== 任务操作 ================== */

const opTaskId = ref("");
const opNodeId = ref("");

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
    const fn = {
      cancel: cancelDispatchTask,
      pause: pauseDispatchTask,
      resume: resumeDispatchTask,
      delete: deleteDispatchTask,
    }[action];
    const res = await fn(task.taskId!);
    // 后端 cancel/pause/resume 返回 {success:boolean}：终态任务返回 false 不得冒充成功
    const ok = (res?.data as { success?: boolean } | undefined)?.success;
    if (ok === false) {
      message.error("任务当前状态不可执行该操作（可能已结束），已刷新列表");
    } else {
      message.success({ cancel: "已取消", pause: "已暂停", resume: "已恢复", delete: "已删除" }[action]);
    }
    await loadTasks();
  } catch (e) {
    message.error((e as Error)?.message ?? "操作失败");
  } finally {
    opTaskId.value = "";
  }
}

/* ---- 任务详情抽屉 ---- */
const detailOpen = ref(false);
const detailLoading = ref(false);
const detail = ref<DispatchTaskDetail | null>(null);
const detailError = ref("");
async function openDetail(task: DispatchTask) {
  if (!task.taskId) return;
  detailOpen.value = true;
  detailLoading.value = true;
  detailError.value = "";
  detail.value = null;
  try {
    const res = await getDispatchTask(task.taskId);
    detail.value = (res?.data ?? null) as DispatchTaskDetail | null;
    if (!detail.value) detailError.value = "未取到任务详情";
  } catch (e) {
    detailError.value = (e as Error)?.message ?? "加载任务详情失败";
  } finally {
    detailLoading.value = false;
  }
}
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
  if (t.payload != null && String(t.payload) !== "") rows.push({ label: "载荷", value: String(t.payload) });
  const tagText = t.tags && Object.keys(t.tags).length ? Object.entries(t.tags).map(([k, v]) => `${k}=${v}`).join("，") : "-";
  rows.push({ label: "标签", value: tagText });
  if (r.errorMessage) rows.push({ label: "失败原因", value: r.errorMessage });
  if (r.workerNodeId) rows.push({ label: "工作端", value: r.workerNodeId });
  if (r.durationMs != null) rows.push({ label: "耗时（毫秒）", value: String(r.durationMs) });
  return rows;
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
  { prop: "lastHeartbeat", label: "最后心跳", minWidth: 160 },
  { prop: "action", label: "操作", width: 100, slot: "action", fixed: "right" },
];

onMounted(() => {
  loadTasks();
  loadNodes();
});
</script>

<template>
  <div class="task-page">
    <div class="task-page__header">
      <div>
        <h2 class="task-page__title">任务派发</h2>
        <p class="task-page__subtitle">分布式任务派发、取消、暂停与节点管理</p>
      </div>
      <ReButton layout="modern" icon="Refresh" :loading="loading" @click="loadTasks">刷新</ReButton>
    </div>

    <div class="task-page__filters">
      <ReSegmented v-model="quickStatus" :options="statusOptions" aria-label="任务状态快捷筛选"/>
      <ReInput v-model="keyword" placeholder="搜索任务ID / 类型" aria-label="搜索任务" class="task-page__keyword"/>
      <span class="task-page__meta">共 {{ tasks.length }} 个任务<span v-if="activeCount"> · 活跃 {{ activeCount }}</span><span v-if="lastUpdated"> · 更新于 {{ fmtTime(lastUpdated.getTime()) }}</span></span>
    </div>

    <el-card shadow="never" class="task-page__card">
      <ReSkeleton v-if="loading && !tasks.length" :rows="6" animated loading/>
      <ReTable
        v-else
        ref="taskTableRef"
        table-id="task-dispatch"
        :columns="taskColumns"
        :data="filteredTasks"
        row-key="taskId"
        v-loading="loading"
        :config="{ pagination: { enable: false } }"
      >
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
            <ReButton v-if="['SUCCESS', 'FAILED', 'CANCELLED', 'TIMEOUT'].includes(String(row.status).toUpperCase())" layout="square" type="danger" :icon="Delete" :loading="opTaskId === row.taskId" tip="删除" aria-label="删除" @click="handleTaskAction('delete', row)"/>
            <template v-else>
              <ReButton layout="square" type="warning" :icon="CircleClose" :loading="opTaskId === row.taskId" tip="取消" aria-label="取消" @click="handleTaskAction('cancel', row)"/>
              <ReButton v-if="String(row.status).toUpperCase() === 'PAUSED'" layout="square" type="success" :icon="VideoPlay" :loading="opTaskId === row.taskId" tip="恢复" aria-label="恢复" @click="handleTaskAction('resume', row)"/>
              <ReButton v-else layout="square" type="warning" :icon="VideoPause" :loading="opTaskId === row.taskId" tip="暂停" aria-label="暂停" @click="handleTaskAction('pause', row)"/>
              <ReButton layout="square" type="danger" :icon="Delete" :loading="opTaskId === row.taskId" tip="删除" aria-label="删除" @click="handleTaskAction('delete', row)"/>
            </template>
          </span>
        </template>
      </ReTable>
    </el-card>

    <el-card shadow="never" class="task-page__card">
      <template #header>
        <div class="task-page__card-head">
          <span class="task-page__card-title">
            <el-icon class="task-page__card-icon"><Monitor /></el-icon>
            执行节点
          </span>
          <span class="task-page__card-count">共 {{ nodes.length }} 个节点</span>
        </div>
      </template>
      <ReSkeleton v-if="nodeLoading && !nodes.length" :rows="5" animated loading/>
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
        <template #action="{ row }">
          <ReButton layout="square" type="danger" :icon="Delete" :loading="opNodeId === row.nodeId" tip="移除" aria-label="移除" @click="handleRemoveNode(row)"/>
        </template>
      </ReTable>
      <p v-if="!nodeLoading && !nodes.length" class="task-page__empty-note">暂无执行节点：未装 scatter 时自动发现不生效，请在配置中登记静态节点（plugin.taskdistribution.nodes）。</p>
    </el-card>

    <el-drawer v-model="detailOpen" title="任务详情" size="420px">
      <ReSkeleton v-if="detailLoading" :rows="8" animated loading/>
      <p v-else-if="detailError" class="task-detail__error">{{ detailError }}</p>
      <dl v-else class="task-detail__list">
        <div v-for="row in detailRows()" :key="row.label" class="task-detail__row">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </div>
      </dl>
    </el-drawer>
  </div>
</template>

<style scoped>
/* koi 令牌化：仅替换外观颜色/圆角，结构类名与布局逻辑保持不变（table 均挂 ref，禁止改 template）。
   每个 koi 令牌都带原 --el-* 回退，确保令牌未注入时视觉不变。 */
.task-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  height: 100%;
  box-sizing: border-box;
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