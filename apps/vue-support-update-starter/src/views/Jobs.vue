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
      </template>
      <template #footer>
        <span class="up-msg" :class="msgCls">{{ jobMsg }}</span>
      </template>
    </ReSearch>

    <div class="up-split-layout">
      <section class="up-object-list" aria-label="任务列表">
        <div class="up-object-list__head"><span>执行记录</span><span>{{ filteredJobs.length }}</span></div>
        <div v-if="!filteredJobs.length" class="up-inline-empty">{{ loading ? "正在读取任务…" : "暂无匹配任务，检查与下载进度会在此显示。" }}</div>
        <div v-else class="up-object-list__items">
          <button v-for="job in filteredJobs" :key="job.id" type="button" class="up-object-item"
            :class="{ 'is-active': current?.id === job.id }" :aria-pressed="current?.id === job.id" @click="selectJob(job.id)">
            <span class="up-logo-fallback">{{ typeText(job.type).charAt(0) }}</span>
            <span class="up-object-item__body">
              <span class="up-object-item__title">{{ job.title }}</span>
              <span class="up-object-item__meta">{{ jobStateText(job.state) }} · {{ progressText(job) }}</span>
              <span class="up-object-item__meta">{{ job.message || fmtTime(job.createdAt) }}</span>
            </span>
            <i class="up-dot" :class="jobStateDot(job.state)" />
          </button>
        </div>
      </section>
      <el-card shadow="never" class="up-data-card up-detail-card">
        <template v-if="current">
          <div class="up-detail-head">
            <h2 class="up-detail-title">{{ current.title }}</h2>
            <span class="up-st"><i class="up-dot" :class="jobStateDot(current.state)" />{{ jobStateText(current.state) }}</span>
          </div>
          <p class="up-detail-subtitle">{{ typeText(current.type) }} · {{ current.id }}</p>
          <el-progress :percentage="Math.min(100, Math.max(0, current.progress))" :status="progressStatus(current.state)" :show-text="false" :stroke-width="8" />
          <strong class="up-job-progress">{{ progressText(current) }}</strong>
          <p v-if="current.message" class="up-detail-subtitle">{{ current.message }}</p>
          <dl class="up-provider-detail">
            <div><dt>创建时间</dt><dd>{{ fmtTime(current.createdAt) || "—" }}</dd></div>
            <div><dt>开始时间</dt><dd>{{ fmtTime(current.startedAt) || "—" }}</dd></div>
            <div v-if="current.finishedAt"><dt>结束时间</dt><dd>{{ fmtTime(current.finishedAt) }}</dd></div>
          </dl>
          <p v-if="current.error" class="up-msg err">{{ current.error }}</p>
          <span class="up-meta">执行日志 · 最近 {{ current.logs?.length || 0 }} 条</span>
          <pre class="up-job-log">{{ current.logs?.join('\n') || "暂无日志" }}</pre>
          <div class="up-detail-actions">
            <el-button v-if="jobCancellable(current.state)" type="warning" :loading="cancelling === current.id" @click="cancel(current.id)">取消任务</el-button>
            <el-button v-if="canRetry(current)" type="primary" :loading="retrying" @click="retryJob(current)">重新提交</el-button>
          </div>
        </template>
        <div v-else class="up-inline-empty">选择左侧任务查看实时进度和执行日志。</div>
      </el-card>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 任务页：对象列表与常驻详情，共享任务快照由 SSE 实时更新。
 *
 * 任务状态使用 /api/jobs/stream 的 SSE 快照；选中任务后读取真实详情日志，
 * 取消与重试继续走后端任务契约。定时检查配置归系统设置页管理。
 *
 * 指标为任务列表的真实状态计数；状态以圆点 + 中文文案呈现。
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import {
  getJob,
  cancelJob,
  openJobsStream,
  type Job,
} from "@/api/update";
import { errMsg } from "@/api/http";
import { jobCancellable, jobStateDot, jobStateText, fmtTime } from "@/utils/tags";
import { acceptJobsSnapshot, fetchJobsSnapshot, rememberJob, submitJob, taskState } from "@/utils/jobs";
import ReSearch from "@repo/ui/re-search";

const jobs = computed(() => taskState.jobs);
const selectedId = ref(taskState.lastCreatedId);
const cancelling = ref("");
const retrying = ref(false);
const loading = ref(false);
const checkSubmitting = ref(false);
const jobMsg = ref("");
const msgCls = ref("");
let detailRequest = 0;
let detailTimer: number | null = null;
let lastDetailAt = 0;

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
      acceptJobsSnapshot(list);
      live.value = "on";
      if (current.value) scheduleSelectedDetail(current.value.id);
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

const current = computed(() => filteredJobs.value.find((job) => job.id === selectedId.value) || filteredJobs.value[0] || null);

async function refreshSelectedDetail(id: string) {
  const request = ++detailRequest;
  try {
    const detail = await getJob(id);
    if (request === detailRequest && current.value?.id === id) {
      lastDetailAt = Date.now();
      rememberJob(detail);
    }
  } catch {
    // 列表快照仍可展示状态；详情接口暂时不可用时保留已有日志。
  }
}

function scheduleSelectedDetail(id: string) {
  if (detailTimer !== null) return;
  const delay = Math.max(0, 750 - (Date.now() - lastDetailAt));
  detailTimer = window.setTimeout(() => {
    detailTimer = null;
    if (current.value?.id === id) void refreshSelectedDetail(id);
  }, delay);
}

function selectJob(id: string) {
  selectedId.value = id;
  void refreshSelectedDetail(id);
}

watch(() => current.value?.id, (id) => {
  if (id) void refreshSelectedDetail(id);
});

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
  loading.value = true;
  try {
    await fetchJobsSnapshot();
  } catch {
    /* 首拉失败静默（后端重启瞬间），交给 SSE 推送 */
  } finally {
    loading.value = false;
  }
}

/** 提交全量检查任务 */
async function createCheck() {
  if (checkSubmitting.value) return;
  checkSubmitting.value = true;
  try {
    const j = await submitJob({ type: "check" });
    selectedId.value = j.id;
    jobMsg.value = "已提交任务 " + j.id + "：" + j.title;
    msgCls.value = "ok";
  } catch (e) {
    jobMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    checkSubmitting.value = false;
  }
}

/** 取消任务 */
async function cancel(id: string) {
  if (cancelling.value) return;
  cancelling.value = id;
  try {
    const r = await cancelJob(id);
    jobMsg.value = r.message;
    msgCls.value = r.cancelled ? "ok" : "err";
    if (r.cancelled) rememberJob(await getJob(id));
  } catch (e) {
    jobMsg.value = "取消失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    cancelling.value = "";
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
  if (!canRetry(j) || retrying.value) return;
  retrying.value = true;
  try {
    const nj = await submitJob({ type, only: j.params?.only, dryRun: j.params?.dryRun === "true" });
    selectedId.value = nj.id;
    jobMsg.value = "已重新提交任务 " + nj.id + "：" + nj.title;
    msgCls.value = "ok";
  } catch (e) {
    jobMsg.value = "重试失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    retrying.value = false;
  }
}

onMounted(() => {
  loadJobs();
  // SSE 实时订阅：任务状态变化由服务端推送，组件卸载时关闭连接
  connectStream();
  if (current.value) void refreshSelectedDetail(current.value.id);
});

onUnmounted(() => {
  closeStream?.();
  closeStream = null;
  if (detailTimer !== null) window.clearTimeout(detailTimer);
  detailTimer = null;
  detailRequest++;
});
</script>
