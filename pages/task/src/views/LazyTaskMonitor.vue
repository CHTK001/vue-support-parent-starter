<script setup lang="ts">
/**
 * Lazy 聚合任务监控页（@pages/task → /task/lazy）
 *
 * 数据全部来自后端 `/v2/task/lazy/**`：SPI 插件/转换器发现、常驻任务生命周期
 * （创建 / 查询 / 投递 / peek / flush / batches / 关闭 / 移除）与一次性聚合。
 * 常驻任务保存在后端进程内存中，页面按「任务列表 + 选中任务详情 + 自动窗口轮询」
 * 展示真实聚合结果，不内置任何 mock 数据。
 */
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReErrorState from "@repo/ui/re-error-state";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSegmented from "@repo/ui/re-segmented";
import ReSelect from "@repo/ui/re-select";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReStatCard from "@repo/ui/re-stat-card";
import ReTable, { type ReTableColumn } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { CircleClose, Delete, Refresh, View } from "@element-plus/icons-vue";
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  addLazyRecords,
  aggregateLazy,
  closeLazyTask,
  createLazyTask,
  deleteLazyTask,
  flushLazyTask,
  getLazyTask,
  listLazyBatches,
  listLazyConverters,
  listLazyPlugins,
  listLazyTasks,
  peekLazyTask,
} from "../api/lazyTaskApi";
import type {
  LazyRecord,
  LazyTaskBatchView,
  LazyTaskCreatePayload,
  LazyTaskView,
} from "../api/types";

interface RecordRow {
  key: string;
  id: string;
  event: string;
  idempotencyKey: string;
  time: string;
  source: string;
  attrs: string;
  [key: string]: unknown;
}

function fmtTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return "-";
  const d = new Date(ts);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fmtWindow(ms?: number): string {
  if (ms == null || !Number.isFinite(ms)) return "-";
  return `${ms} ms`;
}

function errMsg(e: unknown, fallback: string): string {
  const msg = (e as Error)?.message;
  return msg && msg.trim() ? msg : fallback;
}

/**
 * 按任务选择的转换器保留真实输入形态。
 *
 * <p>json 转换器的契约入口是 JSON 文本；map/bean 以及自动选择入口使用已经解析的对象，
 * 否则页面先 JSON.parse 再把对象交给 json 转换器会被后端按失败数据计数。</p>
 *
 * @param converter 选择的转换器名
 * @param text      原始 JSON 文本
 * @param parsed    解析后的 JSON 值
 * @return 交给后端的真实输入
 */
function lazyInputForConverter(converter: string | undefined, text: string, parsed: unknown): unknown {
  return converter?.trim().toLowerCase() === "json" ? text : parsed;
}

function statsSummary(stats?: LazyTaskView["stats"]): string {
  const s = stats ?? {};
  return `收 ${Number(s.received ?? 0)} · 去重 ${Number(s.duplicates ?? 0)} · 失败 ${Number(s.failed ?? 0)} · 出 ${Number(s.emitted ?? 0)} · 待 ${Number(s.pending ?? 0)}`;
}

function recordRows(records?: LazyRecord[]): RecordRow[] {
  return (records ?? []).map((record, index) => {
    const id = String(record.id ?? "-");
    const event = String(record.event ?? "-");
    const idempotencyKey = String(record.idempotencyKey ?? "-");
    let attrs = "{}";
    try {
      attrs = JSON.stringify(record.attributes ?? {});
    } catch {
      attrs = String(record.attributes);
    }
    return {
      key: `${idempotencyKey}-${event}-${index}`,
      id,
      event,
      idempotencyKey,
      time: fmtTime(Number(record.timestamp ?? 0)),
      source: record.source ? String(record.source) : "-",
      attrs,
    };
  });
}

/* ---------------- 选项与任务列表 ---------------- */
const plugins = ref<string[]>([]);
const converters = ref<string[]>([]);
const optionsError = ref("");
const optionsLoading = ref(false);
const optionsReady = ref(false);

const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const staleData = ref(false);
const lastUpdated = ref<Date | null>(null);
const tasks = ref<LazyTaskView[]>([]);

const pluginOptions = computed(() => [
  { label: "自动路由（按数据特征）", value: "" },
  ...plugins.value.map((name) => ({ label: name, value: name })),
]);

const converterOptions = computed(() => [
  { label: "按输入类型自动选择", value: "" },
  ...converters.value.map((name) => ({ label: name, value: name })),
]);

async function loadOptions() {
  optionsLoading.value = true;
  try {
    const [pluginList, converterList] = await Promise.all([listLazyPlugins(), listLazyConverters()]);
    plugins.value = Array.isArray(pluginList) ? pluginList : [];
    converters.value = Array.isArray(converterList) ? converterList : [];
    optionsError.value = "";
    optionsReady.value = true;
  } catch (e) {
    optionsError.value = errMsg(e, "插件/转换器清单加载失败");
    optionsReady.value = false;
  } finally {
    optionsLoading.value = false;
  }
}

async function loadTasks(silent = false) {
  if (!silent) loading.value = true;
  try {
    const list = await listLazyTasks();
    tasks.value = Array.isArray(list) ? list : [];
    lastUpdated.value = new Date();
    loadError.value = "";
    staleData.value = false;
    const ids = new Set(tasks.value.map((t) => String(t.taskId ?? "")));
    if (activeTaskId.value && !ids.has(activeTaskId.value)) {
      activeTaskId.value = "";
    }
    if (!activeTaskId.value && tasks.value.length) {
      activeTaskId.value = String(tasks.value[0].taskId ?? "");
    } else if (activeTaskId.value) {
      const row = tasks.value.find((t) => String(t.taskId ?? "") === activeTaskId.value);
      if (row && activeDetail.value && String(activeDetail.value.taskId ?? "") === activeTaskId.value) {
        activeDetail.value = { ...activeDetail.value, ...row, stats: row.stats ?? activeDetail.value.stats };
      }
    }
  } catch (e) {
    const msg = errMsg(e, "加载 Lazy 任务失败");
    loadError.value = msg;
    staleData.value = tasks.value.length > 0;
    if (!silent) message.error(msg);
  } finally {
    bootstrapped.value = true;
    if (!silent) loading.value = false;
  }
}

function loadAll() {
  void Promise.all([loadOptions(), loadTasks()]);
}

/* ---------------- 列表筛选 ---------------- */
const statusFilter = ref("");
const keyword = ref("");

const statusOptions = computed(() => {
  const running = tasks.value.filter((t) => !t.closed).length;
  const closed = tasks.value.filter((t) => !!t.closed).length;
  if (!bootstrapped.value) {
    return [
      { label: "全部", value: "" },
      { label: "运行中", value: "running" },
      { label: "已关闭", value: "closed" },
    ];
  }
  return [
    { label: `全部 (${tasks.value.length})`, value: "" },
    { label: `运行中 (${running})`, value: "running" },
    { label: `已关闭 (${closed})`, value: "closed" },
  ];
});

const filteredTasks = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return tasks.value.filter((t) => {
    if (statusFilter.value === "running" && t.closed) return false;
    if (statusFilter.value === "closed" && !t.closed) return false;
    if (!kw) return true;
    return `${t.taskId ?? ""} ${t.plugin ?? ""} ${t.converter ?? ""}`.toLowerCase().includes(kw);
  });
});

const isFiltering = computed(() => statusFilter.value !== "" || keyword.value.trim() !== "");

function clearFilters() {
  statusFilter.value = "";
  keyword.value = "";
}

/* ---------------- 统计卡 ---------------- */
const totals = computed(() => {
  let running = 0;
  let pending = 0;
  let received = 0;
  let duplicates = 0;
  let emitted = 0;
  for (const task of tasks.value) {
    if (!task.closed) running++;
    const s = task.stats ?? {};
    pending += Number(s.pending ?? 0);
    received += Number(s.received ?? 0);
    duplicates += Number(s.duplicates ?? 0);
    emitted += Number(s.emitted ?? 0);
  }
  return { running, pending, received, duplicates, emitted };
});

const statsReady = computed(() => bootstrapped.value && !loadError.value);

const cardItems = computed(() => [
  { key: "tasks", label: "任务总数", value: statsReady.value ? tasks.value.length : "—" },
  { key: "running", label: "运行中", value: statsReady.value ? totals.value.running : "—" },
  { key: "pending", label: "待输出记录", value: statsReady.value ? totals.value.pending : "—" },
  { key: "received", label: "累计接收", value: statsReady.value ? totals.value.received : "—" },
  { key: "duplicates", label: "去重丢弃", value: statsReady.value ? totals.value.duplicates : "—" },
  { key: "emitted", label: "已输出", value: statsReady.value ? totals.value.emitted : "—" },
]);

/* ---------------- 新建任务 ---------------- */
const createForm = reactive<{
  taskId: string;
  plugin: string;
  converter: string;
  windowMillis?: number | null;
  maxRecords?: number | null;
  autoFlushMode: string;
}>({
  taskId: "",
  plugin: "",
  converter: "",
  windowMillis: 500,
  maxRecords: 10000,
  autoFlushMode: "true",
});

const autoFlushOptions = [
  { label: "开启", value: "true" },
  { label: "关闭", value: "false" },
];

const creating = ref(false);

async function handleCreate() {
  const windowMillis = Number(createForm.windowMillis ?? 0);
  const maxRecords = Number(createForm.maxRecords ?? 0);
  if (!Number.isFinite(windowMillis) || windowMillis <= 0) {
    message.warning("窗口毫秒数必须大于 0");
    return;
  }
  if (!Number.isFinite(maxRecords) || maxRecords <= 0) {
    message.warning("最大记录数必须大于 0");
    return;
  }
  if (!optionsReady.value) {
    message.warning("插件与转换器清单尚未加载成功，请重试后再创建");
    return;
  }
  creating.value = true;
  try {
    const payload: LazyTaskCreatePayload = {
      taskId: createForm.taskId.trim() || undefined,
      plugin: createForm.plugin || undefined,
      converter: createForm.converter || undefined,
      windowMillis,
      maxRecords,
      autoFlush: createForm.autoFlushMode === "true",
    };
    const view = await createLazyTask(payload);
    const id = String(view.taskId ?? "");
    createForm.taskId = "";
    message.success(`已创建 Lazy 任务：${id}`);
    await loadTasks(true);
    if (id && activeTaskId.value !== id) {
      activeTaskId.value = id;
    } else if (id) {
      await loadDetail(true);
    }
  } catch (e) {
    message.error(errMsg(e, "创建任务失败"));
  } finally {
    creating.value = false;
  }
}

/* ---------------- 选中任务与详情 ---------------- */
const activeTaskId = ref("");
const activeDetail = ref<LazyTaskView | null>(null);
const activeTask = computed<LazyTaskView | null>(() => {
  if (!activeTaskId.value) return null;
  if (activeDetail.value && String(activeDetail.value.taskId ?? "") === activeTaskId.value) {
    return activeDetail.value;
  }
  return tasks.value.find((t) => String(t.taskId ?? "") === activeTaskId.value) ?? null;
});
const detailLoading = ref(false);
const detailError = ref("");
const peekRecords = ref<LazyRecord[]>([]);
const batches = ref<LazyTaskBatchView[]>([]);
const selectedBatchSeq = ref<number | null>(null);
const recordInput = ref("");
const submitting = ref(false);
const flushing = ref(false);
const rowBusy = ref("");

const peekRows = computed(() => recordRows(peekRecords.value));

const batchOptions = computed(() =>
  batches.value.map((b) => ({
    label: `批次 #${b.seq ?? "-"} · ${fmtTime(b.capturedAt)} · ${b.records?.length ?? 0} 条`,
    value: Number(b.seq ?? 0),
  })),
);

const selectedBatch = computed(() => {
  if (selectedBatchSeq.value == null) return null;
  return batches.value.find((b) => Number(b.seq ?? 0) === selectedBatchSeq.value) ?? null;
});

const selectedBatchRows = computed(() => recordRows(selectedBatch.value?.records ?? []));

function resetDetailState() {
  activeDetail.value = null;
  detailError.value = "";
  peekRecords.value = [];
  batches.value = [];
  selectedBatchSeq.value = null;
}

function selectTask(row: Record<string, unknown>) {
  const id = String(row?.taskId ?? "");
  if (!id || id === activeTaskId.value) return;
  activeTaskId.value = id;
}

function taskRowClass(row: Record<string, unknown>): string {
  return String(row?.taskId ?? "") === activeTaskId.value ? "lz-row-active" : "";
}

async function loadDetail(silent = false) {
  const id = activeTaskId.value;
  if (!id) {
    resetDetailState();
    return;
  }
  if (!silent) detailLoading.value = true;
  try {
    const [task, peek, batchList] = await Promise.all([
      getLazyTask(id),
      peekLazyTask(id),
      listLazyBatches(id),
    ]);
    if (activeTaskId.value !== id) return;
    activeDetail.value = task;
    peekRecords.value = Array.isArray(peek?.records) ? peek.records : [];
    batches.value = Array.isArray(batchList) ? batchList : [];
    if (!batches.value.some((b) => Number(b.seq ?? 0) === selectedBatchSeq.value)) {
      selectedBatchSeq.value = batches.value.length ? Number(batches.value[0].seq ?? 0) : null;
    }
    detailError.value = "";
    const idx = tasks.value.findIndex((t) => String(t.taskId ?? "") === id);
    if (idx >= 0) {
      tasks.value[idx] = { ...tasks.value[idx], ...task };
    }
  } catch (e) {
    if (activeTaskId.value !== id) return;
    detailError.value = errMsg(e, "任务详情加载失败");
    if (!silent) message.error(detailError.value);
  } finally {
    if (!silent) detailLoading.value = false;
  }
}

watch(activeTaskId, (id) => {
  resetDetailState();
  if (id) {
    void loadDetail();
  }
});

function recordColumnsFactory(): ReTableColumn[] {
  return [
    { prop: "id", label: "业务对象 ID", minWidth: 130, showOverflowTooltip: true },
    { prop: "event", label: "事件", minWidth: 110, showOverflowTooltip: true },
    { prop: "idempotencyKey", label: "幂等键", minWidth: 120, showOverflowTooltip: true },
    { prop: "time", label: "事件时间", width: 165 },
    { prop: "source", label: "来源", width: 100, showOverflowTooltip: true },
    { prop: "attrs", label: "标准字段", minWidth: 220, showOverflowTooltip: true },
  ];
}

const recordColumns: ReTableColumn[] = recordColumnsFactory();

const taskColumns: ReTableColumn[] = [
  { prop: "taskId", label: "任务 ID", minWidth: 190, showOverflowTooltip: true },
  { prop: "plugin", label: "事件插件", width: 145, slot: "plugin" },
  { prop: "converter", label: "转换器", width: 100 },
  { prop: "windowMillis", label: "窗口", width: 90, slot: "window" },
  { prop: "autoFlush", label: "自动窗口", width: 90, align: "center", slot: "autoFlush" },
  { prop: "closed", label: "状态", width: 95, align: "center", slot: "closed" },
  { prop: "stats", label: "窗口统计", minWidth: 260, slot: "stats" },
  { prop: "batches", label: "批次（保留/累计）", width: 140, align: "center", slot: "batches" },
  { prop: "createdAt", label: "创建时间", width: 165, slot: "createdAt" },
  { prop: "action", label: "操作", width: 150, slot: "action", fixed: "right" },
];

/* ---------------- 投递 / 输出 / 关闭 / 移除 ---------------- */
async function handleAddRecords() {
  const id = activeTaskId.value;
  if (!id) return;
  const text = recordInput.value.trim();
  if (!text) {
    message.warning("请输入要投递的 JSON 数据");
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    message.error("输入不是合法 JSON，请检查格式");
    return;
  }
  submitting.value = true;
  try {
    const view = await addLazyRecords(
      id,
      lazyInputForConverter(activeDetail.value?.converter, text, parsed),
    );
    activeDetail.value = view;
    message.success(`已投递数据，当前窗口待输出 ${Number(view.stats?.pending ?? 0)} 条`);
    await loadDetail(true);
    await loadTasks(true);
  } catch (e) {
    message.error(errMsg(e, "投递数据失败"));
  } finally {
    submitting.value = false;
  }
}

async function handleFlush() {
  const id = activeTaskId.value;
  if (!id) return;
  flushing.value = true;
  try {
    const res = await flushLazyTask(id);
    const count = res.records?.length ?? 0;
    if (count === 0) {
      message.info("当前窗口为空，未产生输出");
    } else {
      message.success(`已输出当前窗口 ${count} 条记录`);
    }
    await loadDetail(true);
    await loadTasks(true);
  } catch (e) {
    message.error(errMsg(e, "输出窗口失败"));
  } finally {
    flushing.value = false;
  }
}

async function handleClose(row: Record<string, unknown>) {
  const id = String(row?.taskId ?? activeTaskId.value ?? "");
  if (!id) return;
  try {
    await message.confirm(
      `确认关闭 Lazy 任务「${id}」？关闭后窗口剩余记录将作为最后一批输出，且不再接收新数据。`,
      "提示",
      "确认关闭",
    );
  } catch {
    return;
  }
  rowBusy.value = `close:${id}`;
  try {
    const view = await closeLazyTask(id);
    if (activeTaskId.value === id) activeDetail.value = view;
    message.success("任务已关闭");
    await loadTasks(true);
    if (activeTaskId.value === id) await loadDetail(true);
  } catch (e) {
    message.error(errMsg(e, "关闭任务失败"));
  } finally {
    rowBusy.value = "";
  }
}

async function handleDelete(row: Record<string, unknown>) {
  const id = String(row?.taskId ?? activeTaskId.value ?? "");
  if (!id) return;
  try {
    await message.confirm(
      `确认移除 Lazy 任务「${id}」？未关闭的任务会先关闭并释放内存窗口。`,
      "提示",
      "确认移除",
    );
  } catch {
    return;
  }
  rowBusy.value = `delete:${id}`;
  try {
    await deleteLazyTask(id);
    if (activeTaskId.value === id) activeTaskId.value = "";
    message.success("任务已移除");
    await loadTasks(true);
  } catch (e) {
    message.error(errMsg(e, "移除任务失败"));
  } finally {
    rowBusy.value = "";
  }
}

/* ---------------- 自动窗口轮询 ---------------- */
const pollingActive = computed(() => {
  const detail = activeDetail.value;
  return !!detail && !detail.closed && !!detail.autoFlush;
});
let pollTimer: ReturnType<typeof setInterval> | null = null;
let pollBusy = false;

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function syncPolling() {
  if (pollingActive.value && !pollTimer) {
    pollTimer = setInterval(() => {
      if (pollBusy) return;
      pollBusy = true;
      void (async () => {
        try {
          await loadTasks(true);
          await loadDetail(true);
        } finally {
          pollBusy = false;
        }
      })();
    }, 2000);
  } else if (!pollingActive.value) {
    stopPolling();
  }
}

watch(pollingActive, syncPolling);

/* ---------------- 一次性聚合 ---------------- */
const onceVisible = ref(false);
const onceForm = reactive({
  plugin: "",
  converter: "",
  data: "",
});
const onceRecords = ref<LazyRecord[]>([]);
const onceError = ref("");
const aggregating = ref(false);
const onceCompleted = ref(false);
const onceRows = computed(() => recordRows(onceRecords.value));

function openOnceDialog() {
  onceRecords.value = [];
  onceError.value = "";
  onceCompleted.value = false;
  onceVisible.value = true;
}

watch(
  () => [onceForm.plugin, onceForm.converter, onceForm.data],
  () => {
    onceRecords.value = [];
    onceError.value = "";
    onceCompleted.value = false;
  },
);

async function handleAggregate() {
  if (!optionsReady.value) {
    onceError.value = "插件与转换器清单尚未加载成功，请重试后再聚合";
    return;
  }
  const text = onceForm.data.trim();
  if (!text) {
    onceError.value = "请输入要聚合的 JSON 数据";
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    onceError.value = "输入不是合法 JSON，请检查格式";
    return;
  }
  aggregating.value = true;
  onceError.value = "";
  try {
    const records = await aggregateLazy({
      plugin: onceForm.plugin || undefined,
      converter: onceForm.converter || undefined,
      data: lazyInputForConverter(onceForm.converter, text, parsed),
    });
    onceRecords.value = Array.isArray(records) ? records : [];
    onceCompleted.value = true;
    if (onceRecords.value.length === 0) {
      message.info("聚合结果为空");
    } else {
      message.success(`聚合完成，输出 ${onceRecords.value.length} 条唯一记录`);
    }
  } catch (e) {
    onceError.value = errMsg(e, "聚合失败");
    message.error(onceError.value);
  } finally {
    aggregating.value = false;
  }
}

onMounted(() => {
  loadAll();
});

onBeforeUnmount(() => {
  stopPolling();
});
</script>

<template>
  <div class="sched-center at-page lz-page">
    <div class="sc-head">
      <div>
        <h2 class="sc-head__title">Lazy 聚合</h2>
        <p class="sc-head__sub">
          短窗口高频事件按 id + event + 幂等键去重并按事件时间排序输出（数据来自 /v2/task/lazy）
        </p>
      </div>
      <div class="sc-head__actions">
        <span class="lz-head__meta">
          <template v-if="!bootstrapped">任务列表加载中</template>
          <template v-else>共 {{ tasks.length }} 个任务<template v-if="isFiltering"> · 筛选后 {{ filteredTasks.length }} 个</template></template>
          <template v-if="lastUpdated"> · 更新于 {{ fmtTime(lastUpdated.getTime()) }}</template>
          <template v-if="pollingActive"> · 自动刷新中</template>
          <span v-if="staleData" class="lz-stale">（当前展示上次成功结果）</span>
        </span>
        <ReButton layout="modern" @click="openOnceDialog">快速聚合</ReButton>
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

    <div class="sc-card lz-card">
      <div class="lz-card__head">
        <span class="lz-card__title">新建聚合任务</span>
        <span class="lz-card__meta">
          自动窗口或手动输出；任务只保存在当前后端进程，服务重启后会清空
        </span>
      </div>
      <div class="lz-form">
        <div class="lz-field">
          <span class="lz-field__label">任务 ID（可选）</span>
          <ReInput v-model="createForm.taskId" placeholder="留空自动生成" clearable aria-label="Lazy 任务 ID" />
        </div>
        <div class="lz-field">
          <span class="lz-field__label">事件插件</span>
          <ReSelect v-model="createForm.plugin" :options="pluginOptions" aria-label="Lazy 事件插件" />
        </div>
        <div class="lz-field">
          <span class="lz-field__label">数据转换器</span>
          <ReSelect v-model="createForm.converter" :options="converterOptions" aria-label="Lazy 数据转换器" />
        </div>
        <div class="lz-field">
          <span class="lz-field__label">窗口 (ms)</span>
          <ReInputNumber
            v-model="createForm.windowMillis"
            :min="1"
            :step="50"
            :precision="0"
            aria-label="Lazy 窗口毫秒数"
          />
        </div>
        <div class="lz-field">
          <span class="lz-field__label">最大记录数</span>
          <ReInputNumber
            v-model="createForm.maxRecords"
            :min="1"
            :step="100"
            :precision="0"
            aria-label="Lazy 最大记录数"
          />
        </div>
        <div class="lz-field">
          <span class="lz-field__label">自动窗口</span>
          <ReSegmented v-model="createForm.autoFlushMode" :options="autoFlushOptions" aria-label="Lazy 自动窗口" />
        </div>
        <div class="lz-form__actions">
          <ReButton type="primary" :loading="creating" :disabled="!optionsReady" @click="handleCreate">
            创建任务
          </ReButton>
        </div>
      </div>
      <div v-if="optionsLoading" class="lz-inline-note" role="status">正在读取插件与转换器清单…</div>
      <div v-if="optionsError" class="lz-inline-error">
        <span>插件/转换器清单加载失败：{{ optionsError }}</span>
        <ReButton layout="modern" :loading="optionsLoading" @click="loadOptions">重试</ReButton>
      </div>
      <p v-if="optionsReady" class="lz-hint">
        窗口到期、手动 flush、缓冲轮转或关闭任务会形成输出批次；本页展示后端实际返回的记录与统计。
      </p>
    </div>

    <div class="sc-card lz-card">
      <div class="lz-card__head">
        <span class="lz-card__title">聚合任务</span>
        <span class="lz-card__meta">
          <template v-if="!bootstrapped">读取中</template>
          <template v-else>共 {{ tasks.length }} 个<template v-if="isFiltering"> · 筛选后 {{ filteredTasks.length }} 个</template></template>
        </span>
      </div>
      <div class="lz-filters">
        <ReSegmented v-model="statusFilter" :options="statusOptions" aria-label="按任务状态筛选" />
        <ReInput
          v-model="keyword"
          placeholder="任务 ID / 插件 / 转换器"
          aria-label="关键词筛选"
          clearable
          class="lz-filters__kw"
        />
        <ReButton v-if="isFiltering" layout="modern" @click="clearFilters">清筛选</ReButton>
      </div>

      <ReSkeleton v-if="!bootstrapped" :rows="5" animated loading />
      <ReErrorState
        v-else-if="loadError && !tasks.length"
        size="compact"
        title="Lazy 任务列表加载失败"
        :description="loadError"
        @retry="loadTasks()"
      />
      <div v-else-if="!tasks.length" class="lz-empty">
        <p>暂无 Lazy 聚合任务</p>
        <p class="lz-empty__sub">先在上方「新建聚合任务」创建，或点右上角「快速聚合」做一次性试算。</p>
      </div>
      <div v-else-if="!filteredTasks.length" class="lz-empty">
        <p>当前筛选无匹配任务</p>
        <ReButton layout="modern" @click="clearFilters">清筛选</ReButton>
      </div>
      <ReTable
        v-else
        table-id="task-lazy-list"
        :columns="taskColumns"
        :data="filteredTasks"
        row-key="taskId"
        :row-class-name="taskRowClass"
        :loading="loading"
        :min-loading-time="120"
        :config="{ pagination: { enable: false } }"
        @row-click="selectTask"
      >
        <template #plugin="{ row }">
          <ReTag :type="row.plugin === 'auto' ? 'info' : 'primary'" effect="plain">
            {{ row.plugin || "auto" }}
          </ReTag>
        </template>
        <template #window="{ row }">
          {{ fmtWindow(Number(row.windowMillis ?? 0)) }}
        </template>
        <template #autoFlush="{ row }">
          {{ row.autoFlush ? "开启" : "关闭" }}
        </template>
        <template #closed="{ row }">
          <ReTag :type="row.closed ? 'info' : 'success'" effect="plain">
            {{ row.closed ? "已关闭" : "运行中" }}
          </ReTag>
        </template>
        <template #stats="{ row }">
          <span class="lz-stats-line">{{ statsSummary(row.stats) }}</span>
        </template>
        <template #batches="{ row }">
          {{ Number(row.batchCount ?? 0) }} / {{ Number(row.batchTotal ?? 0) }}
        </template>
        <template #createdAt="{ row }">
          {{ fmtTime(Number(row.createdAt ?? 0)) }}
        </template>
        <template #action="{ row }">
          <span class="lz-actions">
            <ReButton
              layout="square"
              :icon="View"
              tip="查看详情"
              aria-label="查看详情"
              @click.stop="selectTask(row)"
            />
            <ReButton
              v-if="!row.closed"
              layout="square"
              type="warning"
              :icon="CircleClose"
              :loading="rowBusy === `close:${row.taskId}`"
              tip="关闭任务"
              aria-label="关闭任务"
              @click.stop="handleClose(row)"
            />
            <ReButton
              layout="square"
              type="danger"
              :icon="Delete"
              :loading="rowBusy === `delete:${row.taskId}`"
              tip="移除任务"
              aria-label="移除任务"
              @click.stop="handleDelete(row)"
            />
          </span>
        </template>
      </ReTable>
    </div>

    <div v-if="activeTaskId" class="sc-card lz-card lz-detail">
      <div class="lz-card__head">
        <span class="lz-card__title">
          任务详情 <span class="lz-mono">{{ activeTask?.taskId || activeTaskId }}</span>
        </span>
        <span class="lz-detail__meta">
          <template v-if="activeTask">
            <ReTag :type="activeTask.closed ? 'info' : 'success'" effect="plain">
              {{ activeTask.closed ? "已关闭" : "运行中" }}
            </ReTag>
            <span>插件 {{ activeTask.plugin || "auto" }}</span>
            <span>转换器 {{ activeTask.converter || "auto" }}</span>
            <span>窗口 {{ fmtWindow(activeTask.windowMillis) }}</span>
            <span>上限 {{ activeTask.maxRecords ?? "-" }}</span>
            <span>自动窗口 {{ activeTask.autoFlush ? "开启" : "关闭" }}</span>
          </template>
          <ReButton
            layout="square"
            :icon="Refresh"
            tip="刷新详情"
            aria-label="刷新详情"
            :loading="detailLoading"
            @click="loadDetail()"
          />
        </span>
      </div>

      <ReSkeleton v-if="detailLoading && !activeDetail" :rows="6" animated loading />
      <ReErrorState
        v-else-if="detailError && !activeDetail"
        size="compact"
        title="任务详情加载失败"
        :description="detailError"
        @retry="loadDetail()"
      />
      <template v-else-if="activeDetail">
        <div v-if="detailError" class="lz-inline-error lz-inline-error--stale">
          <span>刷新详情失败，当前保留上次成功结果：{{ detailError }}</span>
          <ReButton layout="modern" :loading="detailLoading" @click="loadDetail()">重试</ReButton>
        </div>
        <div class="lz-metrics">
          <div class="lz-metric">
            <span class="lz-metric__label">接收</span>
            <span class="lz-metric__value">{{ Number(activeDetail.stats?.received ?? 0) }}</span>
          </div>
          <div class="lz-metric">
            <span class="lz-metric__label">规范化</span>
            <span class="lz-metric__value">{{ Number(activeDetail.stats?.normalized ?? 0) }}</span>
          </div>
          <div class="lz-metric">
            <span class="lz-metric__label">唯一进入</span>
            <span class="lz-metric__value">{{ Number(activeDetail.stats?.accepted ?? 0) }}</span>
          </div>
          <div class="lz-metric">
            <span class="lz-metric__label">去重丢弃</span>
            <span class="lz-metric__value">{{ Number(activeDetail.stats?.duplicates ?? 0) }}</span>
          </div>
          <div class="lz-metric">
            <span class="lz-metric__label">失败</span>
            <span class="lz-metric__value">{{ Number(activeDetail.stats?.failed ?? 0) }}</span>
          </div>
          <div class="lz-metric">
            <span class="lz-metric__label">已输出</span>
            <span class="lz-metric__value">{{ Number(activeDetail.stats?.emitted ?? 0) }}</span>
          </div>
          <div class="lz-metric">
            <span class="lz-metric__label">待输出</span>
            <span class="lz-metric__value">{{ Number(activeDetail.stats?.pending ?? 0) }}</span>
          </div>
          <div class="lz-metric">
            <span class="lz-metric__label">输出批次</span>
            <span class="lz-metric__value">{{ Number(activeDetail.batchTotal ?? 0) }}</span>
          </div>
        </div>

        <div class="lz-detail__grid">
          <div class="lz-panel">
            <div class="lz-panel__head">
              <span class="lz-panel__title">投递数据</span>
              <span class="lz-panel__count">单条对象 / 数组</span>
            </div>
            <ReInput
              v-model="recordInput"
              type="textarea"
              :rows="8"
              aria-label="投递数据 JSON"
              placeholder="粘贴真实设备事件 JSON 对象或数组"
            />
            <div class="lz-panel__actions">
              <ReButton layout="modern" @click="recordInput = ''">清空</ReButton>
              <ReButton type="primary" :loading="submitting" :disabled="activeDetail.closed" @click="handleAddRecords">
                投递数据
              </ReButton>
            </div>
            <p class="lz-hint">
              单条对象或数组均可；数组按元素逐条提交，坏数据计入失败并跳过，重复记录按幂等键去重。
              {{ activeDetail.closed ? "任务已关闭，不再接收新数据。" : "" }}
            </p>
          </div>

          <div class="lz-panel">
            <div class="lz-panel__head">
              <span class="lz-panel__title">
                窗口记录 <span class="lz-panel__count">{{ peekRows.length }} 条</span>
              </span>
              <span class="lz-panel__actions">
                <ReButton
                  layout="square"
                  :icon="Refresh"
                  tip="刷新窗口"
                  aria-label="刷新窗口"
                  :loading="detailLoading"
                  @click="loadDetail(true)"
                />
                <ReButton
                  layout="modern"
                  type="primary"
                  :loading="flushing"
                  :disabled="activeDetail.closed"
                  @click="handleFlush"
                >
                  输出窗口
                </ReButton>
              </span>
            </div>
            <div v-if="!peekRows.length" class="lz-empty lz-empty--compact">
              <p>当前窗口暂无待输出记录</p>
            </div>
            <ReTable
              v-else
              table-id="task-lazy-window"
              :columns="recordColumns"
              :data="peekRows"
              row-key="key"
              :config="{ pagination: { enable: false } }"
            />
          </div>
        </div>

        <div class="lz-panel lz-batches">
          <div class="lz-panel__head">
            <span class="lz-panel__title">
              输出批次
              <span class="lz-panel__count">
                保留 {{ Number(activeDetail.batchCount ?? 0) }} / 累计 {{ Number(activeDetail.batchTotal ?? 0) }}
              </span>
            </span>
            <ReSelect
              v-if="batchOptions.length"
              v-model="selectedBatchSeq"
              :options="batchOptions"
              aria-label="选择输出批次"
              class="lz-batch-select"
            />
          </div>
          <div v-if="!selectedBatchRows.length" class="lz-empty lz-empty--compact">
            <p>暂无输出批次（窗口到期、手动输出或关闭任务后会生成）</p>
          </div>
          <ReTable
            v-else
            table-id="task-lazy-batches"
            :columns="recordColumns"
            :data="selectedBatchRows"
            row-key="key"
            :config="{ pagination: { enable: false } }"
          />
        </div>

        <div class="lz-detail__actions">
          <ReButton
            v-if="!activeDetail.closed"
            layout="modern"
            type="warning"
            :icon="CircleClose"
            :loading="rowBusy === `close:${activeDetail.taskId}`"
            @click="handleClose({ taskId: activeDetail.taskId })"
          >
            关闭任务
          </ReButton>
          <ReButton
            layout="modern"
            type="danger"
            :icon="Delete"
            :loading="rowBusy === `delete:${activeDetail.taskId}`"
            @click="handleDelete({ taskId: activeDetail.taskId })"
          >
            移除任务
          </ReButton>
        </div>
      </template>
    </div>

    <ReDialog v-model="onceVisible" title="一次性 Lazy 聚合" width="920px" top="6vh">
      <div class="lz-once">
        <div class="lz-once__form">
          <div class="lz-field">
            <span class="lz-field__label">事件插件</span>
            <ReSelect v-model="onceForm.plugin" :options="pluginOptions" aria-label="一次性聚合事件插件" />
          </div>
          <div class="lz-field">
            <span class="lz-field__label">数据转换器</span>
            <ReSelect v-model="onceForm.converter" :options="converterOptions" aria-label="一次性聚合数据转换器" />
          </div>
        </div>
        <div class="lz-field">
          <span class="lz-field__label">原始数据（JSON 对象或数组）</span>
          <ReInput
            v-model="onceForm.data"
            type="textarea"
            :rows="7"
            aria-label="一次性聚合原始数据"
              placeholder="粘贴真实设备事件 JSON 对象或数组"
          />
        </div>
        <p v-if="onceError" class="lz-inline-error">{{ onceError }}</p>
        <div class="lz-once__result">
          <div class="lz-panel__head">
            <span class="lz-panel__title">
              聚合结果 <span class="lz-panel__count">{{ onceRows.length }} 条</span>
            </span>
          </div>
          <div v-if="!onceRows.length" class="lz-empty lz-empty--compact">
            <p>{{ onceCompleted ? "本次聚合未产生记录" : "尚未执行聚合" }}</p>
          </div>
          <ReTable
            v-else
            table-id="task-lazy-once"
            :columns="recordColumns"
            :data="onceRows"
            row-key="key"
            :config="{ pagination: { enable: false } }"
          />
        </div>
      </div>
      <template #footer>
        <div class="lz-dialog-actions">
          <ReButton layout="modern" @click="onceVisible = false">关闭</ReButton>
          <ReButton type="primary" :loading="aggregating" :disabled="!optionsReady" @click="handleAggregate">执行聚合</ReButton>
        </div>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
.lz-card {
  padding: 14px 16px;
}

.lz-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.lz-card__title {
  font-weight: 600;
  color: var(--text-primary);
}

.lz-card__meta {
  font-size: 12px;
  color: var(--text-tertiary);
}

.lz-head__meta {
  font-size: 12px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.lz-stale {
  color: var(--status-warning);
}

.lz-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  align-items: end;
}

.lz-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.lz-field__label {
  font-size: 12px;
  color: var(--text-tertiary);
}

.lz-field :deep(.el-select),
.lz-field :deep(.el-input),
.lz-field :deep(.el-input-number),
.lz-field :deep(.el-segmented) {
  width: 100%;
}

.lz-form__actions {
  display: flex;
  justify-content: flex-end;
  align-items: flex-end;
}

.lz-inline-error {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--status-error);
}

.lz-inline-note {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-tertiary);
}

.lz-filters {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.lz-filters__kw {
  width: 260px;
}

.lz-empty {
  padding: 28px 12px;
  text-align: center;
  color: var(--text-tertiary);
}

.lz-empty--compact {
  padding: 16px 8px;
}

.lz-empty p {
  margin: 0;
}

.lz-empty__sub {
  margin-top: 4px;
  font-size: 12px;
}

.lz-stats-line {
  font-size: 12px;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

.lz-mono {
  font-family: var(--font-family-mono);
}

.lz-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.lz-detail__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text-tertiary);
}

.lz-metrics {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 12px;
}

.lz-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
}

.lz-metric__label {
  font-size: 11px;
  color: var(--text-tertiary);
}

.lz-metric__value {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.lz-detail__grid {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 12px;
  margin-bottom: 12px;
}

.lz-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
}

.lz-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.lz-panel__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.lz-panel__count {
  margin-left: 4px;
  font-size: 12px;
  font-weight: 400;
  color: var(--text-tertiary);
}

.lz-panel__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.lz-hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

.lz-batch-select {
  width: 320px;
}

.lz-detail__actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}

.lz-once {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.lz-once__form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.lz-once__result {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lz-dialog-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
}

:deep(.vxe-body--row.lz-row-active) {
  background: var(--brand-50);
}

@media (max-width: 1200px) {
  .lz-metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .lz-detail__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 900px) {
  .lz-filters__kw {
    width: 100%;
  }

  .lz-once__form {
    grid-template-columns: minmax(0, 1fr);
  }

  .lz-batch-select {
    width: 100%;
  }
}
</style>
