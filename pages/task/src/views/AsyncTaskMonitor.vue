<script setup lang="ts">
/**
 * 异步任务监控页（@pages/task）
 *
 * 数据全部来自后端 `/v2/asynctask/**`：最近任务快照、引擎统计、处理器指标与取消。
 * 进度端点 `/v2/asynctask/stream` 是原始 SseEmitter（鉴权走请求头），浏览器
 * EventSource 无法带头，因此用「活跃任务轮询 + 手动刷新」，并在界面上如实说明。
 */
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ReSelect from "@repo/ui/re-select";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReStatCard from "@repo/ui/re-stat-card";
import ReTable, { type ReTableColumn } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { CircleClose, CopyDocument, Refresh, View } from "@element-plus/icons-vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  cancelAsyncTask,
  getAsyncTask,
  getAsyncTaskTrace,
  getAsyncTaskStats,
  listAsyncTaskHandlerMetrics,
  listAsyncTaskHandlers,
  listRecentAsyncTasks,
} from "../api/asyncTaskApi";
import type {
  AsyncTaskHandlerMetric,
  AsyncTaskSnapshot,
  AsyncTaskStats,
} from "../api/types";

const STATE_META: Record<
  string,
  { label: string; type: "success" | "warning" | "info" | "danger" | "primary" }
> = {
  CREATED: { label: "已创建", type: "info" },
  QUEUED: { label: "排队中", type: "info" },
  COOLING: { label: "冷却中", type: "warning" },
  RUNNING: { label: "执行中", type: "primary" },
  CANCELLING: { label: "取消中", type: "warning" },
  SUCCEEDED: { label: "成功", type: "success" },
  FAILED: { label: "失败", type: "danger" },
  TIMEOUT: { label: "超时", type: "danger" },
  CANCELLED: { label: "已取消", type: "info" },
  SKIPPED: { label: "已跳过", type: "info" },
};

const TERMINAL_STATES = ["SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED", "SKIPPED"];

function stateKey(task: AsyncTaskSnapshot): string {
  return String(task.state ?? "").toUpperCase();
}

function stateMeta(state?: string) {
  return STATE_META[String(state ?? "").toUpperCase()] ?? { label: state || "未知", type: "info" as const };
}

function isTerminal(task: AsyncTaskSnapshot): boolean {
  return TERMINAL_STATES.includes(stateKey(task));
}

function fmtTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return "-";
  const d = new Date(ts);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fmtDuration(ms?: number): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "-";
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m} 分 ${Math.round(s % 60)} 秒`;
}

function fmtRate(rate?: number): string {
  if (rate == null || !Number.isFinite(rate)) return "-";
  return `${(rate * 100).toFixed(1)}%`;
}

/* ---------------- 数据 ---------------- */
const loading = ref(false);
const loadError = ref("");
const staleData = ref(false);
const lastUpdated = ref<Date | null>(null);
const tasks = ref<AsyncTaskSnapshot[]>([]);
const stats = ref<AsyncTaskStats>({});
const handlers = ref<string[]>([]);
const metrics = ref<AsyncTaskHandlerMetric[]>([]);
const metricsError = ref("");
const metricsLoading = ref(false);
const limit = ref(50);

const limitOptions = [
  { label: "最近 20 条", value: 20 },
  { label: "最近 50 条", value: 50 },
  { label: "最近 100 条", value: 100 },
  { label: "最近 200 条", value: 200 },
];

async function loadTasks(silent = false) {
  if (!silent) loading.value = true;
  try {
    const res = await listRecentAsyncTasks(limit.value);
    tasks.value = (res?.data ?? []) as AsyncTaskSnapshot[];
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

async function loadStats(silent = false) {
  try {
    const res = await getAsyncTaskStats();
    stats.value = (res?.data ?? {}) as AsyncTaskStats;
  } catch {
    if (!silent) stats.value = {};
  }
}

async function loadHandlers() {
  try {
    const res = await listAsyncTaskHandlers();
    handlers.value = (res?.data ?? []) as string[];
  } catch {
    handlers.value = [];
  }
}

async function loadMetrics(silent = false) {
  if (!silent) metricsLoading.value = true;
  try {
    const res = await listAsyncTaskHandlerMetrics();
    metrics.value = (res?.data ?? []) as AsyncTaskHandlerMetric[];
    metricsError.value = "";
  } catch (e) {
    metricsError.value = (e as Error)?.message ?? "处理器指标加载失败";
    if (!silent) metrics.value = [];
  } finally {
    metricsLoading.value = false;
  }
}

function loadAll() {
  void Promise.all([loadTasks(), loadStats(), loadHandlers(), loadMetrics()]);
}

/* ---------------- 筛选 ---------------- */
const stateFilter = ref("");
const handlerFilter = ref("");
const keyword = ref("");

const stateCount = (state: string) => tasks.value.filter((t) => stateKey(t) === state).length;

const stateOptions = computed(() => [
  { label: `全部 (${tasks.value.length})`, value: "" },
  { label: `执行中 (${stateCount("RUNNING")})`, value: "RUNNING" },
  { label: `排队 (${stateCount("QUEUED") + stateCount("COOLING")})`, value: "QUEUED" },
  { label: `成功 (${stateCount("SUCCEEDED")})`, value: "SUCCEEDED" },
  { label: `失败 (${stateCount("FAILED")})`, value: "FAILED" },
  { label: `超时 (${stateCount("TIMEOUT")})`, value: "TIMEOUT" },
  { label: `取消 (${stateCount("CANCELLED") + stateCount("CANCELLING")})`, value: "CANCELLED" },
]);

const handlerOptions = computed(() => {
  const names = new Set<string>(handlers.value.filter(Boolean));
  tasks.value.forEach((t) => {
    if (t.handler) names.add(String(t.handler));
  });
  return [{ label: "全部处理器", value: "" }, ...[...names].sort().map((n) => ({ label: n, value: n }))];
});

const filteredTasks = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return tasks.value.filter((t) => {
    if (stateFilter.value) {
      const key = stateKey(t);
      const match =
        stateFilter.value === "QUEUED"
          ? key === "QUEUED" || key === "COOLING"
          : stateFilter.value === "CANCELLED"
            ? key === "CANCELLED" || key === "CANCELLING"
            : key === stateFilter.value;
      if (!match) return false;
    }
    if (handlerFilter.value && String(t.handler ?? "") !== handlerFilter.value) return false;
    if (!kw) return true;
    return `${t.taskId ?? ""} ${t.taskTraceId ?? ""} ${t.handler ?? ""}`.toLowerCase().includes(kw);
  });
});

const isFiltering = computed(() => stateFilter.value !== "" || handlerFilter.value !== "" || keyword.value.trim() !== "");

function clearFilters() {
  stateFilter.value = "";
  handlerFilter.value = "";
  keyword.value = "";
}

/* ---------------- 统计卡 ---------------- */
const successRate = computed(() => {
  const ok = Number(stats.value.succeeded ?? 0);
  const fail = Number(stats.value.failed ?? 0) + Number(stats.value.timedOut ?? 0);
  const done = ok + fail;
  return done === 0 ? 0 : ok / done;
});
const activeCount = computed(() => Number(stats.value.active ?? 0) + Number(stats.value.queued ?? 0));
const cardItems = computed(() => [
  { key: "accepted", label: "累计受理", value: Number(stats.value.accepted ?? 0), tone: "neutral" },
  { key: "active", label: "执行中", value: Number(stats.value.active ?? 0), tone: "info" },
  { key: "queued", label: "排队中", value: Number(stats.value.queued ?? 0), tone: "warning" },
  { key: "succeeded", label: "成功", value: Number(stats.value.succeeded ?? 0), tone: "success" },
  { key: "failed", label: "失败", value: Number(stats.value.failed ?? 0) + Number(stats.value.timedOut ?? 0), tone: "error" },
  { key: "rate", label: "成功率", value: fmtRate(successRate.value), tone: "success" },
]);

/* ---------------- 轮询（仅活跃任务） ---------------- */
const pollTimer = ref<ReturnType<typeof setInterval> | null>(null);
const polling = computed(() => pollTimer.value != null);
function stopPolling() {
  if (pollTimer.value) {
    clearInterval(pollTimer.value);
    pollTimer.value = null;
  }
}
function syncPolling() {
  const hasActive = activeCount.value > 0 || tasks.value.some((t) => !isTerminal(t));
  if (hasActive && !pollTimer.value) {
    pollTimer.value = setInterval(() => {
      void loadTasks(true);
      void loadStats(true);
      void loadMetrics(true);
    }, 3000);
  } else if (!hasActive) {
    stopPolling();
  }
}
watch(activeCount, syncPolling);
watch(tasks, syncPolling);
watch(limit, () => {
  void loadTasks();
});

/* ---------------- 取消 ---------------- */
const opTaskId = ref("");
async function handleCancel(task: AsyncTaskSnapshot) {
  const id = String(task.taskId ?? "");
  if (!id) return;
  try {
    await message.confirm(`确认取消任务「${id}」？`, "提示", "确认取消");
  } catch {
    return;
  }
  opTaskId.value = id;
  try {
    const res = await cancelAsyncTask(id);
    if (res?.data === false) {
      message.warning("任务已是终态，未执行取消");
    } else {
      message.success("已受理取消请求");
    }
    await loadTasks(true);
    await loadStats(true);
  } catch (e) {
    message.error((e as Error)?.message ?? "取消失败");
  } finally {
    opTaskId.value = "";
  }
}

/* ---------------- 详情 ---------------- */
const detailOpen = ref(false);
const detailLoading = ref(false);
const detailError = ref("");
const detail = ref<AsyncTaskSnapshot | null>(null);
const related = ref<AsyncTaskSnapshot[]>([]);

async function openDetail(task: AsyncTaskSnapshot) {
  detailOpen.value = true;
  detail.value = task;
  detailError.value = "";
  related.value = [];
  const id = String(task.taskId ?? "");
  if (!id) return;
  detailLoading.value = true;
  try {
    const res = await getAsyncTask(id);
    detail.value = (res?.data ?? task) as AsyncTaskSnapshot;
    const traceId = String(detail.value?.taskTraceId ?? "");
    if (traceId) {
      const trace = await getAsyncTaskTrace(traceId).catch(() => null);
      related.value = ((trace?.data ?? []) as AsyncTaskSnapshot[]).filter((t) => t.taskId !== id);
    }
  } catch (e) {
    detailError.value = (e as Error)?.message ?? "详情加载失败";
  } finally {
    detailLoading.value = false;
  }
}

function prettyPayload(text?: string | null): string {
  if (!text) return "-";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function copyTaskId() {
  const id = String(detail.value?.taskId ?? "");
  if (!id || !navigator.clipboard) return;
  void navigator.clipboard.writeText(id).then(() => message.success("已复制任务 ID"));
}

/* ---------------- 表格 ---------------- */
const taskColumns: ReTableColumn[] = [
  { prop: "taskId", label: "任务 ID", minWidth: 210, showOverflowTooltip: true },
  { prop: "handler", label: "处理器", minWidth: 150, showOverflowTooltip: true },
  { prop: "state", label: "状态", width: 110, slot: "state", align: "center" },
  { prop: "attempt", label: "尝试", width: 80, align: "center" },
  { prop: "costMs", label: "耗时", width: 110, slot: "cost" },
  { prop: "createdAt", label: "创建时间", minWidth: 165, slot: "createdAt" },
  { prop: "action", label: "操作", width: 110, slot: "action", fixed: "right" },
];

const metricColumns: ReTableColumn[] = [
  { prop: "handler", label: "处理器", minWidth: 170, showOverflowTooltip: true },
  { prop: "total", label: "执行", width: 80, align: "center" },
  { prop: "ok", label: "成功", width: 80, align: "center" },
  { prop: "fail", label: "失败", width: 80, align: "center" },
  { prop: "successRate", label: "成功率", width: 110, slot: "rate", align: "center" },
  { prop: "avgMs", label: "平均", width: 100, slot: "avg" },
  { prop: "p95Ms", label: "p95", width: 100, slot: "p95" },
];

function metricRate(row: AsyncTaskHandlerMetric): number {
  if (row.successRate != null && Number.isFinite(row.successRate)) return Number(row.successRate);
  const ok = Number(row.ok ?? 0);
  const fail = Number(row.fail ?? 0);
  return ok + fail === 0 ? 0 : ok / (ok + fail);
}

onMounted(() => {
  loadAll();
});
onBeforeUnmount(() => stopPolling());
</script>

<template>
  <div class="sched-center at-page">
    <div class="sc-head">
      <div>
        <h2 class="sc-head__title">异步任务</h2>
        <p class="sc-head__sub">
          异步任务底座的任务快照、处理器指标与取消入口（数据来自 /v2/asynctask）
        </p>
      </div>
      <div class="sc-head__actions">
        <span class="at-head__meta">
          共 {{ tasks.length }} 条<template v-if="isFiltering"> · 筛选后 {{ filteredTasks.length }} 条</template>
          <template v-if="lastUpdated"> · 更新于 {{ fmtTime(lastUpdated.getTime()) }}</template>
          <template v-if="polling"> · 自动刷新中</template>
          <span v-if="staleData" class="at-filters__stale">（当前展示的是上次成功结果）</span>
        </span>
        <ReButton class="sc-cta" :loading="loading" @click="loadAll">刷新</ReButton>
      </div>
    </div>

    <div class="collect-stats at-stats">
      <ReStatCard
        v-for="item in cardItems"
        :key="item.key"
        :title="item.label"
        :value="item.value"
        size="compact"
      />
    </div>

    <div class="sc-card at-filter-card">
      <div class="at-filters">
      <ReSegmented v-model="stateFilter" :options="stateOptions" aria-label="按任务状态筛选" />
      <ReSelect
        v-model="handlerFilter"
        :options="handlerOptions"
        placeholder="全部处理器"
        aria-label="按处理器筛选"
        class="at-filters__handler"
      />
      <ReInput v-model="keyword" placeholder="任务 ID / 链路 ID / 处理器" aria-label="关键词筛选" class="at-filters__kw" />
      <ReSelect v-model="limit" :options="limitOptions" aria-label="最近条数" class="at-filters__limit" />
      <ReButton v-if="isFiltering" layout="modern" @click="clearFilters">清筛选</ReButton>
      </div>
    </div>

    <div class="sc-card at-card">
      <ReSkeleton v-if="loading && !tasks.length" :rows="6" animated loading />
      <div v-else-if="loadError && !tasks.length" class="at-state">
        <p>任务列表加载失败：{{ loadError }}</p>
        <ReButton layout="modern" @click="loadTasks()">重试</ReButton>
      </div>
      <div v-else-if="!tasks.length" class="at-state">
        <p>暂无异步任务记录</p>
      </div>
      <div v-else-if="!filteredTasks.length" class="at-state">
        <p>当前筛选无结果</p>
        <ReButton layout="modern" @click="clearFilters">清筛选</ReButton>
      </div>
      <ReTable
        v-else
        table-id="task-async"
        :columns="taskColumns"
        :data="filteredTasks"
        row-key="taskId"
        v-loading="loading"
        :config="{ pagination: { enable: false } }"
      >
        <template #state="{ row }">
          <ReTag :type="stateMeta(row.state).type" effect="plain">{{ stateMeta(row.state).label }}</ReTag>
        </template>
        <template #cost="{ row }">
          {{ fmtDuration(Number(row.costMs ?? 0)) }}
        </template>
        <template #createdAt="{ row }">
          {{ fmtTime(Number(row.createdAt ?? 0)) }}
        </template>
        <template #action="{ row }">
          <span class="at-actions">
            <ReButton layout="square" :icon="View" tip="详情" aria-label="详情" @click="openDetail(row)" />
            <ReButton
              v-if="!isTerminal(row)"
              layout="square"
              type="warning"
              :icon="CircleClose"
              :loading="opTaskId === row.taskId"
              tip="取消任务"
              aria-label="取消任务"
              @click="handleCancel(row)"
            />
          </span>
        </template>
      </ReTable>
    </div>

    <div class="sc-card at-card">
      <div class="at-card__head">
          <span class="at-card__title">处理器指标</span>
          <span class="at-card__meta">
            共 {{ metrics.length }} 个处理器
            <ReButton layout="square" :icon="Refresh" tip="刷新指标" aria-label="刷新指标" :loading="loading" @click="loadMetrics()" />
          </span>
      </div>
      <ReSkeleton v-if="metricsLoading && !metrics.length" :rows="3" animated loading />
      <div v-else-if="metricsError && !metrics.length" class="at-state">
        <p>处理器指标加载失败：{{ metricsError }}</p>
        <ReButton layout="modern" @click="loadMetrics()">重试</ReButton>
      </div>
      <div v-else-if="!metrics.length" class="at-state">
        <p>暂无处理器指标（尚未执行过任务）</p>
      </div>
      <ReTable
        v-else
        table-id="task-async-metrics"
        :columns="metricColumns"
        :data="metrics"
        row-key="handler"
        :config="{ pagination: { enable: false } }"
      >
        <template #rate="{ row }">
          <ReTag :type="metricRate(row) >= 0.95 ? 'success' : metricRate(row) >= 0.8 ? 'warning' : 'danger'" effect="plain">
            {{ fmtRate(metricRate(row)) }}
          </ReTag>
        </template>
        <template #avg="{ row }">
          {{ fmtDuration(Number(row.avgMs ?? 0)) }}
        </template>
        <template #p95="{ row }">
          {{ fmtDuration(Number(row.p95Ms ?? 0)) }}
        </template>
      </ReTable>
    </div>

    <el-drawer v-model="detailOpen" title="任务详情" size="460px">
      <ReSkeleton v-if="detailLoading && !detail" :rows="8" animated loading />
      <div v-else-if="detailError" class="at-state">
        <p>{{ detailError }}</p>
        <ReButton layout="modern" @click="detail && openDetail(detail)">重试</ReButton>
      </div>
      <div v-else-if="detail" class="at-detail">
        <div class="at-detail__row">
          <span class="at-detail__label">任务 ID</span>
          <span class="at-detail__value">
            {{ detail.taskId }}
            <ReButton layout="square" :icon="CopyDocument" tip="复制任务 ID" aria-label="复制任务 ID" @click="copyTaskId" />
          </span>
        </div>
        <div class="at-detail__row"><span class="at-detail__label">链路 ID</span><span class="at-detail__value">{{ detail.taskTraceId || "-" }}</span></div>
        <div class="at-detail__row"><span class="at-detail__label">处理器</span><span class="at-detail__value">{{ detail.handler || "-" }}</span></div>
        <div class="at-detail__row">
          <span class="at-detail__label">状态</span>
          <span class="at-detail__value"><ReTag :type="stateMeta(detail.state).type" effect="plain">{{ stateMeta(detail.state).label }}</ReTag></span>
        </div>
        <div class="at-detail__row"><span class="at-detail__label">尝试 / 重放</span><span class="at-detail__value">{{ detail.attempt ?? 0 }} / {{ detail.replay ?? 1 }}</span></div>
        <div class="at-detail__row"><span class="at-detail__label">耗时</span><span class="at-detail__value">{{ fmtDuration(Number(detail.costMs ?? 0)) }}</span></div>
        <div class="at-detail__row"><span class="at-detail__label">创建时间</span><span class="at-detail__value">{{ fmtTime(Number(detail.createdAt ?? 0)) }}</span></div>
        <div class="at-detail__row"><span class="at-detail__label">开始时间</span><span class="at-detail__value">{{ fmtTime(Number(detail.startAt ?? 0)) }}</span></div>
        <div class="at-detail__row"><span class="at-detail__label">结束时间</span><span class="at-detail__value">{{ fmtTime(Number(detail.finishAt ?? 0)) }}</span></div>
        <div v-if="detail.error" class="at-detail__row">
          <span class="at-detail__label">失败原因</span>
          <span class="at-detail__value is-error">{{ detail.error }}</span>
        </div>
        <div v-if="detail.result" class="at-detail__block">
          <div class="at-detail__label">结果载荷</div>
          <pre class="at-detail__pre">{{ prettyPayload(detail.result) }}</pre>
        </div>
        <div v-if="detail.param" class="at-detail__block">
          <div class="at-detail__label">业务参数</div>
          <pre class="at-detail__pre">{{ prettyPayload(detail.param) }}</pre>
        </div>
        <div v-if="related.length" class="at-detail__block">
          <div class="at-detail__label">同链路任务（{{ related.length }}）</div>
          <ul class="at-detail__list">
            <li v-for="t in related" :key="t.taskId">
              <span class="at-detail__mono">{{ t.taskId }}</span>
              <ReTag :type="stateMeta(t.state).type" effect="plain">{{ stateMeta(t.state).label }}</ReTag>
            </li>
          </ul>
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<style scoped>
.at-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.at-page__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.at-page__title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
}

.at-page__subtitle {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

.at-page__header-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.at-stats {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}

.at-stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.at-stat__label {
  font-size: 12px;
  color: var(--text-tertiary);
}

.at-stat__value {
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.at-stat.is-success .at-stat__value {
  color: var(--status-success);
}

.at-stat.is-warning .at-stat__value {
  color: var(--status-warning);
}

.at-stat.is-error .at-stat__value {
  color: var(--status-error);
}

.at-stat.is-info .at-stat__value {
  color: var(--brand-500);
}

.at-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.at-filters__handler {
  width: 180px;
}

.at-filters__kw {
  width: 240px;
}

.at-filters__limit {
  width: 140px;
}

.at-filters__meta {
  font-size: 12px;
  color: var(--text-tertiary);
}

.at-filters__stale {
  color: var(--status-warning);
}

.at-card {
  min-height: 0;
  padding: 14px 16px;
}

.at-filter-card {
  padding: 10px 14px;
}

.at-head__meta {
  font-size: 12px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

/* 与调度中心一致：胶囊主 CTA（ReButton 根不是 el-button，这里补齐外形） */
.at-page .sc-cta {
  height: 42px;
  padding: 0 20px;
  border: none;
  border-radius: var(--el-radius-full, 9999px);
  font-weight: 600;
  color: var(--text-inverse);
  background: linear-gradient(135deg, var(--el-color-primary), var(--el-color-primary-light-3));
  box-shadow: var(--el-box-shadow-light);
}

.at-page .sc-cta:hover,
.at-page .sc-cta:focus-visible {
  color: var(--text-inverse);
  background: linear-gradient(135deg, var(--el-color-primary-dark-2), var(--el-color-primary));
  box-shadow: var(--el-box-shadow);
}

/* 统计卡：调度中心同一套 collect-stats 栅格（等高、可换行） */
.at-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.at-stats > * {
  flex: 1 1 150px;
  min-width: 150px;
}

.at-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.at-card__title {
  font-weight: 600;
  color: var(--text-primary);
}

.at-card__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-tertiary);
}

.at-state {
  padding: 28px 12px;
  text-align: center;
  color: var(--text-tertiary);
}

.at-actions {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}

.at-detail {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.at-detail__row {
  display: flex;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--border-subtle);
  font-size: 13px;
}

.at-detail__label {
  flex: 0 0 96px;
  color: var(--text-tertiary);
}

.at-detail__value {
  flex: 1 1 auto;
  color: var(--text-primary);
  word-break: break-all;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.at-detail__value.is-error {
  color: var(--status-error);
}

.at-detail__block {
  margin-top: 12px;
}

.at-detail__pre {
  margin: 6px 0 0;
  padding: 10px;
  max-height: 240px;
  overflow: auto;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-primary);
  font-size: 12px;
  font-family: var(--font-family-mono);
  white-space: pre-wrap;
  word-break: break-all;
}

.at-detail__list {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.at-detail__list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}

.at-detail__mono {
  font-family: var(--font-family-mono);
  color: var(--text-secondary);
  word-break: break-all;
}

@media (max-width: 900px) {
  .at-stats {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .at-filters__kw,
  .at-filters__handler {
    width: 100%;
  }
}
</style>
