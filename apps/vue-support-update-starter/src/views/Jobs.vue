<template>
  <div class="up-page">
    <!-- 统计条：四项任务状态 + SSE 实时心跳徽标（替代顶部渐变缎带） -->
    <div class="up-stat-row">
      <div class="up-stat is-run">
        <span class="up-stat-value">{{ counts.running }}</span>
        <span class="up-stat-label">运行中</span>
      </div>
      <div class="up-stat">
        <span class="up-stat-value">{{ counts.queued }}</span>
        <span class="up-stat-label">排队中</span>
      </div>
      <div class="up-stat is-ok">
        <span class="up-stat-value">{{ counts.done }}</span>
        <span class="up-stat-label">已完成</span>
      </div>
      <div class="up-stat is-err">
        <span class="up-stat-value">{{ counts.failed }}</span>
        <span class="up-stat-label">失败</span>
      </div>
      <div class="up-live" :class="{ off: live !== 'on' }" :title="liveTip">
        <i class="up-live-dot" />
        {{ live === "on" ? "SSE 实时同步中" : "实时连接断开，自动重连中" }}
      </div>
    </div>

    <!-- 工具栏：ReSearch（关键词 / 状态 / 类型）+ 页面级操作放 title-extra -->
    <ReSearch
      v-model="searchModel"
      :filters="searchFilters"
      title="任务过滤"
      @search="applySearch"
      @reset="applySearch"
    >
      <template #title-extra>
        <el-button :loading="checkSubmitting" @click="createCheck">检查更新</el-button>
        <el-button type="primary" :loading="updateSubmitting" @click="createUpdate">下载全部更新</el-button>
      </template>
      <template #footer>
        <span class="up-meta">{{ filteredJobs.length }} / {{ jobs.length }} 个任务 · SSE 实时推送，无需刷新</span>
        <span class="up-msg" :class="msgCls">{{ jobMsg }}</span>
      </template>
    </ReSearch>

    <!-- 任务表：全宽 + 进度条内嵌 + 操作常显（详情 / 取消 / 重试） -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          :data="jobRows"
          :columns="jobColumns"
          :loading="loading"
          :settings="{ border: false }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false }, selection: { enable: false } }"
          empty-text="暂无任务。检查 / 更新 / 下载类操作会在这里实时显示进度。"
          :layout-table="{ fill: true }"
          table-id="update-jobs"
        >
          <template #col-state="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="jobStateDot(stateOf(row))" />
              {{ jobStateText(stateOf(row)) }}
            </span>
            <div v-if="asJob(row).error" class="up-meta up-err">{{ asJob(row).error }}</div>
          </template>
          <template #col-progress="{ row }">
            <div class="up-prog">
              <el-progress
                :percentage="Math.max(0, asJob(row).progress)"
                :status="progressStatus(stateOf(row))"
                :stroke-width="8"
                :show-text="false"
              />
              <span class="up-pct">{{ progressText(asJob(row)) }}</span>
            </div>
          </template>
          <template #col-time="{ row }">
            <div>{{ fmtTime(timeOf(row)) }}</div>
            <div v-if="asJob(row).finishedAt" class="up-meta">{{ fmtTime(asJob(row).finishedAt) }}</div>
          </template>
          <template #col-ops="{ row }">
            <div class="up-ops">
              <ReButton layout="square" icon="View" type="default" tip="详情 / 日志" @click="showJob(asJob(row).id)" />
              <ReButton
                v-if="jobCancellable(stateOf(row))"
                layout="square"
                icon="CircleClose"
                type="warning"
                tip="取消任务"
                @click="cancel(asJob(row).id)"
              />
              <ReButton
                v-if="canRetry(asJob(row))"
                layout="square"
                icon="RefreshRight"
                type="primary"
                tip="按类型重新提交"
                @click="retryJob(asJob(row))"
              />
            </div>
          </template>
        </ReTable>
      </div>
    </el-card>

    <!-- 定时自动检查：同样是数据卡（组件自带内边距，不再外包一层） -->
    <el-card shadow="never" class="up-data-card up-sched-card">
      <template #header>
        <span class="up-sched-title">定时自动检查</span>
      </template>
      <div class="up-toolbar">
        <span class="up-label">启用定时检查</span>
        <el-switch v-model="sched.enabled" />
        <span class="up-label">间隔（分钟）</span>
        <el-input-number v-model="sched.intervalMinutes" :min="1" :max="10080" :step="30" />
        <el-button type="primary" @click="saveSched">保存定时设置</el-button>
      </div>
      <div class="up-sub up-sched-info">
        上次自动检查: {{ schedInfo.lastAutoCheckAt ? fmtTime(schedInfo.lastAutoCheckAt) : '尚未执行' }}
        <template v-if="schedInfo.lastAutoCheckSummary"><br />结果: {{ schedInfo.lastAutoCheckSummary }}</template>
        <br />{{ schedInfo.nextCheckAt ? '下次检查: ' + fmtTime(schedInfo.nextCheckAt) : '（未启用）' }}
      </div>
    </el-card>

    <!-- 任务详情弹窗（日志 + 关键信息） -->
    <el-dialog v-model="logVisible" :title="'任务详情：' + (current?.id || '')" width="760px" top="6vh">
      <template v-if="current">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="标题">{{ current.title }}</el-descriptions-item>
          <el-descriptions-item label="类型">{{ typeText(current.type) }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <span class="up-st">
              <i class="up-dot" :class="jobStateDot(current.state)" />
              {{ jobStateText(current.state) }}
            </span>
          </el-descriptions-item>
          <el-descriptions-item label="进度">{{ progressText(current) }}</el-descriptions-item>
          <el-descriptions-item label="错误" :span="2">
            <span class="up-mono">{{ current.error || '-' }}</span>
          </el-descriptions-item>
        </el-descriptions>
        <div class="up-sub" style="margin-top: 12px">--- 日志（最近 {{ (current.logs || []).length }} 条）---</div>
        <pre class="up-log">{{ (current.logs || []).join('\n') || '（无）' }}</pre>
      </template>
      <template #footer>
        <el-button @click="logVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 任务 / 定时页（方案 C：统计条 + ReSearch 工具栏 + 全宽任务表）
 *
 * 对应旧静态页 tab-jobs：任务列表改为 SSE 实时推送（/api/jobs/stream，
 * EventSource 订阅，替代 2s 轮询）；进度条内嵌；操作列 square 按钮常显
 * （详情 / 取消 / 重试——重试按任务类型重新提交，download 类需原始参数不提供重试）。
 * 定时设置卡（GET/POST /api/schedule）保留。
 *
 * 指标为任务列表的真实状态计数；状态以圆点 + 中文文案呈现。
 */
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  getJobs,
  getJob,
  createJob,
  cancelJob,
  getSchedule,
  saveSchedule,
  openJobsStream,
  type Job,
  type ScheduleInfo,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { jobCancellable, jobStateDot, jobStateText, fmtTime } from "@/utils/tags";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReSearch from "@repo/ui/re-search";
import ReButton from "@repo/ui/re-button";

const jobs = ref<Job[]>([]);
const loading = ref(false);
const checkSubmitting = ref(false);
const updateSubmitting = ref(false);
const jobMsg = ref("");
const msgCls = ref("");

// ---------- SSE 实时流 ----------

/** 心跳状态：收到任意一帧（jobs / ping）即视为在线 */
const live = ref<"on" | "off">("off");
const liveTip = computed(() =>
  live.value === "on" ? "已连接 /api/jobs/stream，任务状态实时推送" : "连接断开，浏览器将自动重连",
);

let closeStream: (() => void) | null = null;

function connectStream() {
  closeStream?.();
  closeStream = openJobsStream({
    onJobs: (list) => {
      jobs.value = list;
      live.value = "on";
    },
    onPing: () => {
      live.value = "on";
    },
    onError: () => {
      live.value = "off";
    },
  });
}

// ---------- ReSearch 过滤（本地实时过滤，值变化即生效） ----------

const searchModel = ref<Record<string, unknown>>({ keyword: "", state: "", type: "" });

const searchFilters = [
  { key: "keyword", label: "关键词", type: "input" as const, placeholder: "ID / 标题 / 消息" },
  {
    key: "state",
    label: "状态",
    type: "select" as const,
    placeholder: "全部状态",
    options: [
      { label: "排队中", value: "QUEUED" },
      { label: "运行中", value: "RUNNING" },
      { label: "已完成", value: "DONE" },
      { label: "失败", value: "FAILED" },
      { label: "已取消", value: "CANCELLED" },
    ],
  },
  {
    key: "type",
    label: "类型",
    type: "select" as const,
    placeholder: "全部类型",
    options: [
      { label: "检查更新", value: "check" },
      { label: "下载全部更新", value: "update" },
      { label: "下载软件", value: "download" },
      { label: "已安装检查", value: "installed-check" },
    ],
  },
];

/** 点搜索 / 重置时的回调（过滤本身由 computed 随 modelValue 实时生效） */
function applySearch() {
  /* 本地过滤已实时响应 modelValue，这里保留扩展点 */
}

const filteredJobs = computed(() => {
  const kw = String(searchModel.value.keyword || "").trim().toLowerCase();
  const st = String(searchModel.value.state || "");
  const tp = String(searchModel.value.type || "");
  return jobs.value.filter((j) => {
    if (st && j.state !== st) return false;
    if (tp && j.type !== tp) return false;
    if (kw) {
      const hay = [j.id, j.title, j.message || "", j.error || ""].join(" ").toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
});

// ---------- ReTable 列定义与行工具（插槽行是 Record<string, unknown>，经工具函数收窄） ----------

const jobRows = computed(() => filteredJobs.value as unknown as Record<string, unknown>[]);

const jobColumns = computed<ReTableColumn[]>(() => [
  { prop: "id", label: "ID", width: 140, showOverflowTooltip: true },
  { prop: "type", label: "类型", width: 110, formatter: (row) => typeText(asJob(row).type) },
  { prop: "title", label: "标题", minWidth: 170, showOverflowTooltip: true },
  { prop: "state", label: "状态", width: 130 },
  { prop: "progress", label: "进度", width: 220 },
  {
    prop: "message",
    label: "消息",
    minWidth: 160,
    showOverflowTooltip: true,
    formatter: (row) => asJob(row).message || "-",
  },
  { prop: "time", label: "时间", width: 150 },
  { prop: "ops", label: "操作", width: 140, align: "right", fixed: "right" },
]);

function asJob(row: unknown): Job {
  return row as Job;
}

function stateOf(row: unknown): string {
  return (row as Job).state || "";
}

function timeOf(row: unknown): string {
  const j = row as Job;
  return j.startedAt || j.createdAt || "";
}

/** 任务类型中文文案 */
const TYPE_TEXT: Record<string, string> = {
  check: "检查更新",
  update: "下载全部更新",
  download: "下载软件",
  "installed-check": "已安装检查",
};

function typeText(t: string): string {
  return TYPE_TEXT[t] || t;
}

/** 任务状态计数（真实列表聚合） */
const counts = computed(() => ({
  queued: jobs.value.filter((j) => j.state === "QUEUED").length,
  running: jobs.value.filter((j) => j.state === "RUNNING").length,
  done: jobs.value.filter((j) => j.state === "DONE").length,
  failed: jobs.value.filter((j) => j.state === "FAILED").length,
}));

const sched = reactive({ enabled: false, intervalMinutes: 360 });
const schedInfo = ref<ScheduleInfo>({ enabled: false, intervalMinutes: 360 });

const logVisible = ref(false);
const current = ref<Job | null>(null);

/** 进度文本：progress=-1 表示无进度；total>0 时附计数 */
function progressText(j: Job): string {
  const pct = j.progress < 0 ? "—" : j.progress + "%";
  const cnt = j.total > 0 ? "（" + j.done + "/" + j.total + "）" : "";
  return pct + cnt;
}

/** 进度条状态色 */
function progressStatus(state: Job["state"]): "success" | "exception" | "warning" | undefined {
  if (state === "DONE") return "success";
  if (state === "FAILED") return "exception";
  if (state === "CANCELLED") return "warning";
  return undefined;
}

/** 首拉一次快照（SSE 建立前的兜底，避免首屏空白） */
async function loadJobs() {
  try {
    jobs.value = (await getJobs()) || [];
  } catch {
    /* 首拉失败静默（后端重启瞬间），交给 SSE 推送 */
  }
}

async function loadSchedule() {
  try {
    const s = await getSchedule();
    schedInfo.value = s;
    sched.enabled = !!s.enabled;
    sched.intervalMinutes = s.intervalMinutes ?? 360;
  } catch (e) {
    jobMsg.value = "定时设置加载失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 提交全量检查任务 */
async function createCheck() {
  checkSubmitting.value = true;
  try {
    const j = await createJob({ type: "check" });
    jobMsg.value = "已提交任务 " + j.id + "：" + j.title;
    msgCls.value = "ok";
  } catch (e) {
    jobMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    checkSubmitting.value = false;
  }
}

/** 提交全量更新任务（需确认） */
async function createUpdate() {
  try {
    await ElMessageBox.confirm("确认提交下载全部更新任务？将逐项联网解析并下载新版本安装包。", "下载全部更新", {
      type: "warning",
      confirmButtonText: "确认提交",
      cancelButtonText: "取消",
    });
  } catch {
    return; // 用户取消
  }
  updateSubmitting.value = true;
  try {
    const j = await createJob({ type: "update" });
    jobMsg.value = "已提交任务 " + j.id + "：" + j.title;
    msgCls.value = "ok";
  } catch (e) {
    jobMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    updateSubmitting.value = false;
  }
}

/** 取消任务 */
async function cancel(id: string) {
  try {
    const r = await cancelJob(id);
    jobMsg.value = r.message;
    msgCls.value = r.cancelled ? "ok" : "err";
  } catch (e) {
    jobMsg.value = "取消失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 失败任务可按类型重试（download 需原始 name/version 参数，任务快照里没有，不提供重试） */
function canRetry(j: Job): boolean {
  if (j.state !== "FAILED") return false;
  return j.type === "check" || j.type === "update" || j.type === "installed-check";
}

/** 重试：按原任务类型重新提交一个新任务 */
async function retryJob(j: Job) {
  const type = j.type as "check" | "update" | "installed-check";
  if (!canRetry(j)) return;
  try {
    const nj = await createJob({ type });
    jobMsg.value = "已重新提交任务 " + nj.id + "：" + nj.title;
    msgCls.value = "ok";
  } catch (e) {
    jobMsg.value = "重试失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 打开任务详情弹窗 */
async function showJob(id: string) {
  try {
    current.value = await getJob(id);
    logVisible.value = true;
  } catch (e) {
    ElMessage.error("查询失败: " + errMsg(e));
  }
}

/** 保存定时设置 */
async function saveSched() {
  try {
    const s = await saveSchedule({ enabled: sched.enabled, intervalMinutes: sched.intervalMinutes });
    jobMsg.value = "定时设置已保存";
    msgCls.value = "ok";
    if (s) schedInfo.value = s;
    await loadSchedule();
  } catch (e) {
    jobMsg.value = "保存失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

onMounted(() => {
  loadJobs();
  loadSchedule();
  // SSE 实时订阅：任务状态变化由服务端推送，组件卸载时关闭连接
  connectStream();
});

onUnmounted(() => {
  closeStream?.();
  closeStream = null;
});
</script>

<style scoped>
.up-label {
  font-size: 13px;
  color: var(--text-secondary);
}

/* 进度条内嵌：条 + 文本同行，文本不换行 */
.up-prog {
  display: flex;
  align-items: center;
  gap: 8px;
}

.up-prog .el-progress {
  flex: 1;
  min-width: 0;
}

.up-prog .up-pct {
  flex: none;
  white-space: nowrap;
}

/* 操作列：square 按钮常显 */
.up-ops {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.up-sched-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

/* 定时卡采用带表头的数据卡：内边距由 el-card 自身提供（压过数据卡的 0 内边距） */
.el-card.up-sched-card {
  --el-card-padding: 14px;
}

.up-sched-info {
  margin: 10px 0 0;
}

.up-log {
  background: var(--el-fill-color-darker);
  color: var(--el-text-color-primary);
  padding: 14px;
  border-radius: var(--radius-md);
  overflow: auto;
  font-size: 12px;
  max-height: 420px;
  margin: 0;
}
</style>
