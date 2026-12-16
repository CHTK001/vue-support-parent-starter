<script setup lang="ts">
/**
 * 任务中心（@pages/software 叶子 /software/jobs）
 *
 * <p>软件资源的扫描 / 检查 / 下载 / 删除统一在此查看。列表来自后端分页，运行中的
 * 进度由全模块唯一 SSE 推送的 job 快照覆盖，避免高频整表重载。详情展示参数与结果
 * 快照（JSON 解析后按业务字段呈现），支持取消运行中任务与删除已结束记录。</p>
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { isAdmin, message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";
import ReDialog from "@repo/ui/re-dialog";
import ReProgress from "@repo/ui/re-progress";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import type { RePageResult, ReTableColumn, ReTableLoader, ReTableSearchConfig } from "@repo/ui/re-table";
import { useSoftwareEvents } from "../api/softwareEvents";
import { cancelJob, deleteJob, pageJobs, retryJob } from "../api/softwareApi";
import { formatBytes, parseJsonObject } from "../utils/display";
import type { SwJob, SwJobState, SwJobType } from "../types/software";

defineOptions({ name: "SoftwareJobsView" });

const canManage = computed(() => isAdmin());

const TYPE_OPTIONS = [
  { label: "全部", value: "" },
  { label: "扫描", value: "scan" },
  { label: "检查更新", value: "check" },
  { label: "下载", value: "download" },
  { label: "批量下载", value: "download-all" },
  { label: "删除", value: "delete" },
];
const STATE_OPTIONS = [
  { label: "全部", value: "" },
  { label: "排队中", value: "QUEUED" },
  { label: "运行中", value: "RUNNING" },
  { label: "已完成", value: "DONE" },
  { label: "失败", value: "FAILED" },
  { label: "已取消", value: "CANCELLED" },
];
const STATE_LABELS: Record<string, string> = {
  QUEUED: "排队中", RUNNING: "运行中", DONE: "已完成", FAILED: "失败", CANCELLED: "已取消",
};
const TYPE_LABELS: Record<string, string> = {
  scan: "扫描", check: "检查更新", download: "下载", "download-all": "批量下载", delete: "删除",
};
const PROGRESS_STATUS: Record<string, "pending" | "running" | "success" | "failed" | "cancelled"> = {
  QUEUED: "pending", RUNNING: "running", DONE: "success", FAILED: "failed", CANCELLED: "cancelled",
};

const searchModel = ref<Record<string, unknown>>({ type: "", state: "" });
const SEARCH = computed<ReTableSearchConfig>(() => ({
  title: "筛选任务",
  filters: [
    { key: "type", label: "类型", type: "select", options: TYPE_OPTIONS, placeholder: "全部类型" },
    { key: "state", label: "状态", type: "select", options: STATE_OPTIONS, placeholder: "全部状态" },
  ],
}));

interface JobTableRef {
  reload: () => void;
  goto: (page?: number, size?: number) => void;
}
const tableRef = ref<JobTableRef>();
const loadError = ref("");
const bootstrapped = ref(false);
const busy = ref<Record<number, boolean>>({});

/** SSE 实时快照：只覆盖运行中任务，避免列表频繁整表重载。 */
const liveJobs = reactive<Record<number, SwJob>>({});

function jobOf(row: SwJob): SwJob {
  return liveJobs[row.id] ?? row;
}

const columns = computed<ReTableColumn[]>(() => [
  { prop: "title", label: "任务", minWidth: 200, slot: "col-title" },
  { prop: "type", label: "类型", width: 110, slot: "col-type" },
  { prop: "state", label: "状态", width: 100, slot: "col-state" },
  { prop: "progress", label: "进度", minWidth: 200, slot: "col-progress" },
  { prop: "message", label: "说明", minWidth: 180, showOverflowTooltip: true },
  { prop: "createdAt", label: "提交时间", width: 160 },
  { prop: "finishedAt", label: "结束时间", width: 160 },
  { prop: "actions", label: "操作", width: 160, fixed: "right", slot: "col-actions" },
]);

const loader: ReTableLoader = async ({ page, pageSize, params }): Promise<RePageResult> => {
  try {
    const data = await pageJobs({
      type: (params.type as SwJobType) || undefined,
      state: (params.state as SwJobState) || undefined,
      pageNum: page,
      pageSize,
    });
    const records = (data.data ?? []) as SwJob[];
    loadError.value = "";
    bootstrapped.value = true;
    // 有运行中/排队中的任务时开启轻量轮询，保证取消/完成后的终态一定上屏
    hasRunning.value = records.some((job) => job.state === "RUNNING" || job.state === "QUEUED");
    return { records: records as unknown as Record<string, unknown>[], total: data.total ?? 0 };
  } catch (e) {
    loadError.value = (e as Error)?.message ?? "网络异常或服务暂不可用";
    bootstrapped.value = true;
    throw e;
  }
};

/* ==================== 运行中任务的轻量轮询 ==================== */
/**
 * SSE 只推增量快照，连接异常或漏帧时列表会停在旧状态（实测：取消后仍显示「运行中」）。
 * 这里在「当前列表存在运行中/排队中任务」时每 5 秒重查一次，任务结束后自动停止。
 */
const hasRunning = ref(false);
let runningPollTimer: ReturnType<typeof setInterval> | undefined;

function syncRunningPoll(): void {
  if (hasRunning.value && runningPollTimer === undefined) {
    runningPollTimer = setInterval(() => {
      if (!hasRunning.value) {
        stopRunningPoll();
        return;
      }
      tableRef.value?.reload();
    }, 5000);
  } else if (!hasRunning.value) {
    stopRunningPoll();
  }
}

function stopRunningPoll(): void {
  if (runningPollTimer !== undefined) {
    clearInterval(runningPollTimer);
    runningPollTimer = undefined;
  }
}

watch(hasRunning, syncRunningPoll);
onBeforeUnmount(stopRunningPoll);

/** 进度明细：按 unit 解释 doneSteps / totalSteps，不把字节当步数。 */
function progressDetail(job: SwJob): string {
  const total = job.totalSteps ?? -1;
  const done = job.doneSteps ?? 0;
  if (job.unit === "bytes") {
    // total<0（未知总量）时只显示已下字节，不渲染 `—` 冒充总量
    return total < 0 ? `已下 ${formatBytes(done)}` : `${formatBytes(done)} / ${formatBytes(total)}`;
  }
  if (job.unit === "items") {
    return `${done} / ${total < 0 ? "—" : total} 个`;
  }
  return `${done} / ${total < 0 ? "—" : total} 步`;
}

function progressValue(job: SwJob): number {
  const p = job.progress ?? -1;
  return p < 0 ? 0 : Math.min(1, p / 100);
}

function stateType(state: SwJobState): "success" | "info" | "warning" | "danger" {
  if (state === "DONE") return "success";
  if (state === "FAILED") return "danger";
  if (state === "CANCELLED") return "warning";
  return "info";
}

function canCancel(job: SwJob): boolean {
  return job.state === "QUEUED" || job.state === "RUNNING";
}

async function cancel(row: SwJob) {
  const ok = await message.confirm(`确认取消任务「${row.title}」？`, "取消任务").then(() => true, () => false);
  if (!ok) return;
  busy.value[row.id] = true;
  try {
    await cancelJob(row.id);
    delete liveJobs[row.id];
    message.success("已提交取消请求");
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "取消失败");
  } finally {
    busy.value[row.id] = false;
  }
}

async function remove(row: SwJob) {
  const ok = await message.confirm(`确认删除任务记录「${row.title}」？不可恢复。`, "删除任务").then(() => true, () => false);
  if (!ok) return;
  busy.value[row.id] = true;
  try {
    await deleteJob(row.id);
    delete liveJobs[row.id];
    message.success("已删除");
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "删除失败");
  } finally {
    busy.value[row.id] = false;
  }
}

function canRetry(job: SwJob): boolean {
  return job.state === "FAILED" || job.state === "CANCELLED";
}

async function retry(row: SwJob) {
  const retryText = row.retryOf ? `（第 ${row.retryRound ?? 1} 次重试）` : "";
  const ok = await message.confirm(`按原参数重试任务「${row.title}」${retryText}？将新建一条任务记录。`, "重试任务").then(() => true, () => false);
  if (!ok) return;
  busy.value[row.id] = true;
  try {
    const created = await retryJob(row.id);
    message.success(`已提交重试任务：${created.title || row.title}`);
    delete liveJobs[row.id];
    tableRef.value?.reload();
  } catch (e) {
    message.error((e as Error)?.message ?? "重试提交失败");
  } finally {
    busy.value[row.id] = false;
  }
}

/* ==================== 详情 ==================== */

const detail = ref<SwJob | null>(null);
const detailVisible = ref(false);

function openDetail(row: SwJob) {
  detail.value = jobOf(row);
  detailVisible.value = true;
}

const detailParams = computed(() => (detail.value ? parseJsonObject(detail.value.params) : null));
const detailResult = computed(() => (detail.value ? parseJsonObject(detail.value.result) : null));

useSoftwareEvents({
  onJob: (job) => {
    if (!job?.id) return;
    liveJobs[job.id] = job;
  },
  onCatalog: () => tableRef.value?.reload(),
});

/**
 * 重置筛选：ReSearch 已清空 v-model，这里回到第 1 页并强制重查。
 * <p>与其它业务页同口径（ReTable 的 search-reset 不做自动取数，由页面决定）。</p>
 * <p>必须先等 v-model 落定再取数，否则 loader 仍读到上一轮筛选条件。</p>
 */
async function onSearchReset(): Promise<void> {
  searchModel.value = { type: "", state: "" };
  await nextTick();
  tableRef.value?.goto(1);
}

onMounted(() => {
  // 首载态交给 loader 的 finally 置位，避免「正在加载」与真实空态同时出现
});
</script>

<template>
  <div class="sw-page data-workspace data-console">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">软件任务<small>扫描、检查与下载的异步进度</small></span>
    </div>

    <ReTable
      ref="tableRef"
      :columns="columns"
      :loader="loader"
      row-key="id"
      table-id="sw-jobs"
      :layout-table="{ fill: true }"
      :config="{ selection: { enable: false } }"
      v-model:search-model="searchModel"
      :search="SEARCH"
      :search-collapsible="false"
      :page-sizes="[20, 50, 100]"
      empty-text="暂无任务，去「软件管理」提交扫描，或在「提供商管理」检查更新"
      @search-reset="onSearchReset"
      stripe
    >
      <template #empty>
        <div v-if="bootstrapped" class="sw-empty">暂无任务，去「软件管理」提交扫描，或在「提供商管理」检查更新</div>
      </template>
      <template #col-title="{ row }">
        <div class="sw-job-title">
          <span>{{ jobOf(row as SwJob).title }}</span>
          <span v-if="jobOf(row as SwJob).retryOf" class="sw-job-retry">
            第 {{ jobOf(row as SwJob).retryRound ?? 1 }} 次重试 · {{ jobOf(row as SwJob).error || jobOf(row as SwJob).message || "已按原参数重新提交" }}
          </span>
        </div>
      </template>
      <template #col-type="{ row }">
        <ReTag size="small" type="info">{{ TYPE_LABELS[(row as SwJob).type] ?? (row as SwJob).type }}</ReTag>
      </template>
      <template #col-state="{ row }">
        <ReTag size="small" :type="stateType(jobOf(row as SwJob).state)">
          {{ STATE_LABELS[jobOf(row as SwJob).state] ?? jobOf(row as SwJob).state }}
        </ReTag>
      </template>
      <template #col-progress="{ row }">
        <div class="sw-job-progress">
          <ReProgress
            :progress="progressValue(jobOf(row as SwJob))"
            :status="PROGRESS_STATUS[jobOf(row as SwJob).state] ?? 'pending'"
            :show-text="false"
            :height="6"
          />
          <span class="sw-dim">{{ progressDetail(jobOf(row as SwJob)) }}</span>
        </div>
      </template>
      <template #col-actions="{ row }">
        <div class="sw-actions">
          <ReButton layout="square" size="small" icon="Tickets" tip="查看详情" @click="openDetail(row as SwJob)" />
          <ReButton v-if="canManage && canCancel(jobOf(row as SwJob))" layout="square" size="small" icon="CircleClose" tip="取消任务" :disabled="busy[(row as SwJob).id]" @click="cancel(row as SwJob)" />
          <ReButton v-if="canManage && canRetry(jobOf(row as SwJob))" layout="square" size="small" type="primary" icon="RefreshRight" tip="按原参数重试" :disabled="busy[(row as SwJob).id]" @click="retry(row as SwJob)" />
          <ReButton v-if="canManage && !canCancel(jobOf(row as SwJob))" layout="square" size="small" type="danger" icon="Delete" tip="删除记录" :disabled="busy[(row as SwJob).id]" @click="remove(row as SwJob)" />
        </div>
      </template>
    </ReTable>

    <ReErrorState v-if="bootstrapped && loadError" class="sw-empty" type="server" :description="`任务列表不可用：${loadError}`" retry-text="重试" @retry="tableRef?.reload()" />

    <ReDialog v-model="detailVisible" :title="detail?.title ?? '任务详情'" width="600" footer-hidden>
      <ReDescriptions v-if="detail" :column="1" border>
        <ReDescriptionsItem label="状态">{{ STATE_LABELS[detail.state] ?? detail.state }}</ReDescriptionsItem>
        <ReDescriptionsItem label="进度">{{ detail.progress ?? "—" }}% · {{ progressDetail(detail) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="说明">{{ detail.message || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem v-if="detail.error" label="错误">{{ detail.error }}</ReDescriptionsItem>
        <ReDescriptionsItem label="提交时间">{{ detail.createdAt || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="结束时间">{{ detail.finishedAt || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem v-if="detail.retryOf" label="重试链">第 {{ detail.retryRound ?? "—" }} 次重试 · 来源任务「{{ detail.retryOf }}」</ReDescriptionsItem>
        <ReDescriptionsItem v-if="detail.asyncTaskId" label="异步任务">{{ detail.asyncTaskId }}</ReDescriptionsItem>
        <ReDescriptionsItem v-if="detail.asyncTraceId" label="链路追踪">{{ detail.asyncTraceId }}</ReDescriptionsItem>
        <ReDescriptionsItem label="参数"><pre class="sw-json">{{ detailParams ? JSON.stringify(detailParams, null, 2) : (detail.params || "—") }}</pre></ReDescriptionsItem>
        <ReDescriptionsItem label="结果"><pre class="sw-json">{{ detailResult ? JSON.stringify(detailResult, null, 2) : (detail.result || "—") }}</pre></ReDescriptionsItem>
      </ReDescriptions>
    </ReDialog>
  </div>
</template>

<style scoped>
.sw-job-progress { display: flex; flex-direction: column; gap: 4px; }
.sw-job-progress .sw-dim { font-size: 12px; }
.sw-job-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sw-job-retry { font-size: 12px; color: var(--el-text-color-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-json {
  margin: 0;
  max-height: 200px;
  overflow: auto;
  font-family: var(--el-font-family);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
<style src="../styles/software.css"></style>
