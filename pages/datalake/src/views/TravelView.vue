<script setup lang="ts">
/**
 * 时间回溯查看页（`/datalake/travel`）。
 *
 * 合并方案「差异驾驶舱」：指标带 + 30 天变更日历 + 差异台账。
 * 数据全部来自 `/v2/travel/**`；回滚只做预览，不在页面执行。
 */
import { computed, onMounted, ref } from "vue";
import { ElDatePicker, ElDrawer, ElEmpty, ElMessageBox, ElTag } from "element-plus";
import { msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import { travelApi } from "../api/travelApi";
import type {
  TravelCapture,
  TravelCleanPlan,
  TravelOverview,
  TravelRecord,
  TravelRollbackPlan,
  TravelShardStat,
  TravelStats,
} from "../api/travelApi";

defineOptions({ name: "DatalakeTravel" });

const overview = ref<TravelOverview | null>(null);
const stats = ref<TravelStats | null>(null);
const plans = ref<TravelCleanPlan[]>([]);
const shardStats = ref<TravelShardStat[]>([]);
const rows = ref<TravelRecord[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);

const kindFilter = ref<"" | "INSERT" | "UPDATE" | "DELETE" | "EVENT">("");
const keyword = ref("");
const selectedDay = ref("");
const pageNum = ref(1);
const pageSize = ref(20);
const total = ref(0);
const totalPages = ref(0);
const exporting = ref(false);

const detailRow = ref<TravelRecord | null>(null);
const detailOpen = computed({
  get: () => detailRow.value !== null,
  set: (open: boolean) => {
    if (!open) detailRow.value = null;
  },
});
const versions = ref<TravelRecord[]>([]);
const versionsOpen = ref(false);
const versionsLoading = ref(false);
const rollbackPlan = ref<TravelRollbackPlan | null>(null);
const rollbackOpen = ref(false);
const rollbackLoading = ref(false);
const shardsOpen = ref(false);
const cleanOpen = ref(false);
const cleaning = ref(false);
const capturesOpen = ref(false);
const captures = ref<TravelCapture[]>([]);
const capturesLoading = ref(false);

const FILTERS = [
  { key: "", label: "全部" },
  { key: "UPDATE", label: "修改" },
  { key: "DELETE", label: "删除" },
  { key: "INSERT", label: "新增" },
  { key: "EVENT", label: "事件" },
] as const;

/** 统计区间内的每日数据（按日期升序） */
const days = computed(() => stats.value?.days ?? []);

/** 日历柱高基准，至少 1 避免除零 */
const maxDayTotal = computed(() => Math.max(1, ...days.value.map((item) => item.total)));

/** 当前选中的一天（没有选中则用最后一天展示摘要） */
const activeDay = computed(() => {
  if (!days.value.length) {
    return null;
  }
  return days.value.find((item) => item.date === selectedDay.value) ?? days.value[days.value.length - 1];
});

/** 计数口径：选了某天就用那天，否则用区间合计 */
const counters = computed(() => {
  const day = activeDay.value;
  const totals = stats.value?.totals;
  if (selectedDay.value && day) {
    return { total: day.total, insert: day.insert, update: day.update, delete: day.delete, event: day.event };
  }
  return totals ?? { total: 0, insert: 0, update: 0, delete: 0, event: 0 };
});

/** 可清理条数（各提供方合计） */
const cleanable = computed(() => plans.value.reduce((sum, item) => sum + item.cleanable, 0));

/** 删除占比 */
const deleteRatio = computed(() => {
  const value = counters.value;
  return value.total > 0 ? (value.delete / value.total) * 100 : 0;
});

/**
 * 毫秒转日期键。
 *
 * @param ms 毫秒
 */
function dateKey(ms?: number): string {
  if (!ms || ms <= 0) {
    return "";
  }
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * 毫秒时间格式化。
 *
 * @param ms 毫秒
 */
function formatTs(ms?: number): string {
  if (!ms || ms <= 0) {
    return "—";
  }
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * 只取时分秒。
 *
 * @param ms 毫秒
 */
function formatTime(ms?: number): string {
  const text = formatTs(ms);
  return text === "—" ? text : text.slice(11);
}

/**
 * 日期键转当天起止毫秒。
 *
 * @param day 日期（yyyy-MM-dd）
 */
function dayRange(day: string): { from?: number; to?: number } {
  if (!day) {
    return {};
  }
  const start = new Date(`${day}T00:00:00`).getTime();
  if (!Number.isFinite(start)) {
    return {};
  }
  return { from: start, to: start + 86_400_000 };
}

/**
 * 操作标签类型。
 *
 * @param value 操作/类型
 */
function opType(value?: string): "success" | "warning" | "danger" | "info" {
  if (value === "INSERT") return "success";
  if (value === "UPDATE") return "warning";
  if (value === "DELETE") return "danger";
  return "info";
}

/**
 * 记录展示用操作名（事件类型归为 EVENT）。
 *
 * @param row 记录
 */
function opLabel(row: TravelRecord): string {
  return row.kind === "datalake-event" ? "EVENT" : row.op || "—";
}

/**
 * 字段差异列表（兼容 changed 为 {column,before,after} 或 [before,after] 两种形态）。
 *
 * @param row 记录
 */
function changedList(row: TravelRecord): Array<{ key: string; before: string; after: string }> {
  const changed = row.changed ?? {};
  return Object.entries(changed).map(([key, value]) => {
    const item = value as { before?: unknown; after?: unknown } | unknown[] | null;
    const before = Array.isArray(item) ? item[0] : item?.before;
    const after = Array.isArray(item) ? item[1] : item?.after;
    return { key, before: textOf(before), after: textOf(after) };
  });
}

/**
 * 值转展示文本。
 *
 * @param value 任意值
 */
function textOf(value: unknown): string {
  if (value === null || value === undefined) {
    return "—";
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
}

/**
 * 数值变化百分比（前后都是数字时才给）。
 *
 * @param before 旧值
 * @param after  新值
 */
function deltaPercent(before: string, after: string): string {
  const oldValue = Number(before.replaceAll(",", ""));
  const newValue = Number(after.replaceAll(",", ""));
  if (!Number.isFinite(oldValue) || !Number.isFinite(newValue) || oldValue === 0) {
    return "";
  }
  const percent = ((newValue - oldValue) / oldValue) * 100;
  if (Math.abs(percent) < 1) {
    return "";
  }
  return `${percent > 0 ? "+" : ""}${percent.toFixed(0)}%`;
}

/**
 * 新增/删除整行摘要（最多展示 4 列）。
 *
 * @param row  记录
 * @param which 选取 before 还是 after
 */
function rowSummary(row: TravelRecord, which: "before" | "after"): string {
  const image = (which === "before" ? row.before : row.after) ?? {};
  return Object.entries(image)
    .slice(0, 4)
    .map(([key, value]) => `${key}=${textOf(value)}`)
    .join(" · ");
}

/**
 * 日历柱的分段样式（每段占柱高百分比）。
 *
 * @param value 数量
 */
function barHeight(value: number): string {
  return `${Math.max(value > 0 ? 4 : 0, (value / maxDayTotal.value) * 100)}%`;
}

/**
 * 事件载荷摘要。
 *
 * @param row 记录
 */
function payloadSummary(row: TravelRecord): string {
  const payload = row.payload ?? "";
  if (payload.length <= 80) {
    return payload || "—";
  }
  return `${payload.slice(0, 80)}…`;
}

/**
 * 错误文案。
 *
 * @param error 异常
 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 加载总览、统计与清理预览。
 */
async function loadSummary(): Promise<void> {
  try {
    const [ov, st, cl, sh] = await Promise.all([
      travelApi.overview(),
      travelApi.stats(30),
      travelApi.plan().catch(() => []),
      travelApi.shards().catch(() => []),
    ]);
    overview.value = ov;
    stats.value = st;
    plans.value = cl;
    shardStats.value = sh;
    notEnabled.value = false;
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === 404) {
      notEnabled.value = true;
      overview.value = null;
    } else {
      loadError.value = errorText(error);
    }
  }
}

/**
 * 查询当前页（筛选 + 日期窗 + 分页）。
 *
 * @param resetPage 是否回到第 1 页
 */
async function query(resetPage: boolean | MouseEvent = true): Promise<void> {
  if (loading.value) {
    return;
  }
  loading.value = true;
  loadError.value = "";
  if (resetPage !== false) {
    pageNum.value = 1;
  }
  const range = dayRange(selectedDay.value);
  try {
    const page = await travelApi.changes({
      kind: kindFilter.value === "EVENT" ? "datalake-event" : undefined,
      op: kindFilter.value && kindFilter.value !== "EVENT" ? kindFilter.value : undefined,
      keyword: keyword.value.trim() || undefined,
      ingestFrom: range.from,
      ingestTo: range.to,
      pageNum: pageNum.value,
      pageSize: pageSize.value,
    });
    rows.value = page.rows;
    total.value = page.total;
    totalPages.value = page.totalPages;
    pageNum.value = page.pageNum;
    pageSize.value = page.pageSize;
    if (page.total > 0 && page.pageNum > page.totalPages) {
      pageNum.value = page.totalPages;
      await query(false);
      return;
    }
    notEnabled.value = false;
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

/**
 * 选择某一天作为过滤窗（再次点击同一天取消）。
 *
 * @param day 日期键
 */
function pickDay(day: string): void {
  selectedDay.value = selectedDay.value === day ? "" : day;
  void query(true);
}

/**
 * 切换操作筛选。
 *
 * @param key 筛选键
 */
function pickFilter(key: string): void {
  kindFilter.value = key as typeof kindFilter.value;
  void query(true);
}

/**
 * 翻页。
 *
 * @param next 目标页
 */
function onPageChange(next: number): void {
  pageNum.value = next;
  void query(false);
}

/**
 * 切换每页条数。
 *
 * @param next 条数
 */
function onPageSizeChange(next: number): void {
  pageSize.value = next;
  pageNum.value = 1;
  void query(false);
}

/**
 * 重置全部筛选。
 */
function reset(): void {
  kindFilter.value = "";
  keyword.value = "";
  selectedDay.value = "";
  void query(true);
}

/**
 * 打开行版本链。
 *
 * @param row 记录
 */
async function openVersions(row: TravelRecord): Promise<void> {
  if (!row.database || !row.table || !row.pkHash) {
    msgError("该记录缺少库/表/主键指纹，无法查看版本链");
    return;
  }
  versionsOpen.value = true;
  versionsLoading.value = true;
  try {
    versions.value = await travelApi.rowVersions(row.database, row.table, row.pkHash);
  } catch (error) {
    msgError(errorText(error));
    versions.value = [];
  } finally {
    versionsLoading.value = false;
  }
}

/**
 * 打开回滚预览（只读）。
 *
 * @param row 记录
 */
async function openRollback(row: TravelRecord): Promise<void> {
  if (!row.database || !row.table || !row.pkHash) {
    msgError("该记录缺少库/表/主键指纹，无法生成回滚计划");
    return;
  }
  rollbackOpen.value = true;
  rollbackLoading.value = true;
  rollbackPlan.value = null;
  try {
    rollbackPlan.value = await travelApi.rollback(row.database, row.table, row.pkHash);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    rollbackLoading.value = false;
  }
}

/**
 * 执行清理（二次确认）。
 */
async function runClean(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      "将按清理策略删除超出保留窗口的数据，操作不可撤销。确认继续？",
      "执行清理",
      { type: "warning", confirmButtonText: "执行清理", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  cleaning.value = true;
  try {
    await travelApi.clean();
    msgSuccess("清理已执行");
    cleanOpen.value = false;
    await loadSummary();
    await query(false);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    cleaning.value = false;
  }
}

/**
 * 打开捕获状态。
 */
async function openCaptures(): Promise<void> {
  capturesOpen.value = true;
  capturesLoading.value = true;
  try {
    const available = await travelApi.captures();
    const status = await travelApi.captureStatus().catch(() => []);
    const running = new Map(status.map((item) => [item.name, item]));
    captures.value = available.map((item) => ({ ...item, ...(running.get(item.name) ?? {}) }));
  } catch (error) {
    msgError(errorText(error));
    captures.value = [];
  } finally {
    capturesLoading.value = false;
  }
}

/**
 * JSON 美化。
 *
 * @param value 任意值
 */
function pretty(value: unknown): string {
  if (value === null || value === undefined) {
    return "—";
  }
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value, null, 2);
}

/**
 * 导出当前页为 CSV。
 */
function exportCsv(): void {
  if (rows.value.length === 0) {
    msgError("当前没有可导出的记录");
    return;
  }
  exporting.value = true;
  try {
    const header = "seq,kind,database,table,op,pkHash,changed,eventTime,ingestTime,traceId\n";
    const body = rows.value
      .map((row) =>
        [
          row.seq,
          row.kind,
          row.database ?? "",
          row.table ?? "",
          row.op ?? "",
          row.pkHash ?? "",
          changedList(row).map((item) => `${item.key}:${item.before}→${item.after}`).join(";"),
          formatTs(row.eventTime),
          formatTs(row.ingestTime),
          row.traceId ?? "",
        ]
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      )
      .join("\n");
    const blob = new Blob([`\uFEFF${header}${body}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "travel-history.csv";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    msgSuccess("当前页已导出");
  } finally {
    exporting.value = false;
  }
}

onMounted(() => {
  void (async () => {
    await loadSummary();
    await query(true);
  })();
});
</script>

<template>
  <div class="dl-tv" :aria-busy="loading">
    <ElEmpty v-if="notEnabled" description="时间回溯未启用（宿主需装配 spring-support-travel-starter 并配置存储）" :image-size="98" />
    <template v-else>
      <!-- 指标带：没有页面 header，KPI 自身就是首屏 -->
      <section class="surface kpis">
        <div class="kpi">
          <div class="l">Total Changes</div>
          <div class="row">
            <div class="v num hero">{{ overview?.total ?? 0 }}<small>条</small></div>
          </div>
          <div class="d">今日 <b>{{ activeDay?.total ?? 0 }}</b> · 引擎 {{ overview?.engine ?? "—" }}</div>
        </div>
        <div class="kpi">
          <div class="l">Writes by Op</div>
          <div class="row">
            <div class="ops-inline">
              <span><i class="u"></i><b>{{ counters.update }}</b>改</span>
              <span><i class="d"></i><b>{{ counters.delete }}</b>删</span>
              <span><i class="n"></i><b>{{ counters.insert }}</b>增</span>
            </div>
          </div>
          <div class="d">删除占比 <b class="warn">{{ deleteRatio.toFixed(1) }}%</b> · 事件 {{ counters.event }}</div>
        </div>
        <div class="kpi">
          <div class="l">Max Seq</div>
          <div class="row"><div class="v num">{{ overview?.maxSeq ?? 0 }}</div></div>
          <div class="d">{{ overview?.shardKey ?? "—" }} 分片 · {{ overview?.shardTables?.length ?? 0 }} 片</div>
        </div>
        <div class="kpi">
          <div class="l">Expired</div>
          <div class="row"><div class="v num">{{ cleanable }}</div></div>
          <div class="d">保留策略外 · <b class="warn">可清理</b></div>
        </div>
      </section>

      <!-- 30 天日历：柱高为量、颜色为操作构成 -->
      <section class="surface cal">
        <div class="lead">
          <h3>近 30 天</h3>
          <p>柱高为当日变更量，颜色为操作构成</p>
          <div class="sel">已选<b>{{ selectedDay || activeDay?.date || "最近一天" }}</b></div>
        </div>
        <div class="strip">
          <button
            v-for="day in days"
            :key="day.date"
            type="button"
            class="col"
            :class="{ on: day.date === selectedDay, break: day.date.endsWith('-01') }"
            :aria-label="`${day.date} 共 ${day.total} 条变更`"
            @click="pickDay(day.date)"
          >
            <span class="st">
              <i v-if="day.event" class="e" :style="{ height: barHeight(day.event) }"></i>
              <i v-if="day.delete" class="d" :style="{ height: barHeight(day.delete) }"></i>
              <i v-if="day.insert" class="n" :style="{ height: barHeight(day.insert) }"></i>
              <i v-if="day.update" class="u" :style="{ height: barHeight(day.update) }"></i>
            </span>
            <span class="cap">{{ day.date.slice(8) }}</span>
          </button>
          <p v-if="!days.length" class="mut">尚无统计</p>
        </div>
        <div class="side">
          <div class="h">Selected Day</div>
          <div class="big num">{{ activeDay?.total ?? 0 }} <span>条变更</span></div>
          <div class="ops">
            <span><i class="dot u"></i>修改 {{ activeDay?.update ?? 0 }}</span>
            <span><i class="dot d"></i>删除 {{ activeDay?.delete ?? 0 }}</span>
            <span><i class="dot n"></i>新增 {{ activeDay?.insert ?? 0 }}</span>
          </div>
          <div class="tip">点击日期过滤下方差异台账，再次点击取消；事件类 {{ activeDay?.event ?? 0 }} 条未计入操作构成。</div>
        </div>
      </section>

      <!-- 差异台账：一条记录 = 组头 + 字段差异行 -->
      <section class="surface ledger">
        <div class="bar">
          <button
            v-for="item in FILTERS"
            :key="item.key"
            type="button"
            class="chip"
            :class="{ on: kindFilter === item.key }"
            @click="pickFilter(item.key)"
          >
            {{ item.label }}
            <i v-if="item.key === ''">{{ counters.total }}</i>
            <i v-else-if="item.key === 'UPDATE'">{{ counters.update }}</i>
            <i v-else-if="item.key === 'DELETE'">{{ counters.delete }}</i>
            <i v-else-if="item.key === 'INSERT'">{{ counters.insert }}</i>
            <i v-else>{{ counters.event }}</i>
          </button>
          <input v-model="keyword" class="search" placeholder="关键字 / 载荷 / 行像" aria-label="关键字" @keyup.enter="query(true)" />
          <ReButton size="small" icon="Search" tip="查询" aria-label="查询" @click="query(true)" />
          <ReButton size="small" icon="RefreshLeft" tip="重置筛选" aria-label="重置" @click="reset" />
          <span class="spacer"></span>
          <ReButton size="small" layout="square" icon="Files" tip="物理分片" aria-label="物理分片" @click="shardsOpen = true" />
          <ReButton size="small" layout="square" icon="Bell" tip="变更捕获" aria-label="变更捕获" @click="openCaptures" />
          <ReButton size="small" layout="square" icon="Delete" tip="清理预览" aria-label="清理预览" @click="cleanOpen = true" />
          <ReButton size="small" layout="square" icon="Download" tip="导出当前页" aria-label="导出" :loading="exporting" @click="exportCsv" />
          <span class="pager">
            <span>{{ total }} 条 · 第 {{ pageNum }} / {{ totalPages || 1 }} 页</span>
            <ReButton size="small" layout="square" icon="ArrowLeft" tip="上一页" aria-label="上一页" :disabled="loading || pageNum <= 1" @click="onPageChange(pageNum - 1)" />
            <ReButton size="small" layout="square" icon="ArrowRight" tip="下一页" aria-label="下一页" :disabled="loading || !totalPages || pageNum >= totalPages" @click="onPageChange(pageNum + 1)" />
            <label class="page-size">每页
              <select :value="pageSize" class="page-select" aria-label="每页条数" @change="onPageSizeChange(Number(($event.target as HTMLSelectElement).value))">
                <option :value="10">10</option><option :value="20">20</option><option :value="50">50</option>
              </select>
            </label>
          </span>
        </div>

        <div v-if="bootstrapped && loadError" class="failed">
          <ElEmpty description="时间回溯暂时不可用" :image-size="80">
            <p class="mut">{{ loadError }}</p>
            <ReButton size="small" icon="Refresh" tip="重试" show-text @click="query(true)">重试</ReButton>
          </ElEmpty>
        </div>
        <div v-else-if="!bootstrapped" class="skeleton" role="status" aria-busy="true" aria-label="加载中">
          <div></div><div></div><div></div>
        </div>
        <div v-else-if="!rows.length" class="failed">
          <ReEmpty layout="modern" description="当前条件下没有变更记录" />
        </div>
        <div v-else class="rec">
          <article v-for="row in rows" :key="row.seq" class="grp" :class="[opLabel(row).toLowerCase(), { on: detailRow?.seq === row.seq }]">
            <div class="seq">{{ row.seq }}</div>
            <div class="who">
              <ElTag size="small" :type="opType(opLabel(row))">{{ opLabel(row) }}</ElTag>
              <b>{{ row.kind === "datalake-event" ? row.tags?.pipelineId || "数据湖事件" : `${row.database || "—"}.${row.table || "—"}` }}</b>
              <span class="pk mono">{{ row.pkHash ? `#${row.pkHash.slice(0, 8)}` : row.tags?.traceId || "—" }}</span>
              <span v-if="changedList(row).length" class="chg">{{ changedList(row).length }} 处变化</span>
            </div>
            <div class="meta">
              <span>{{ formatTime(row.ingestTime) }}</span>
              <ReButton v-if="row.pkHash" size="small" layout="square" icon="Tickets" tip="行版本链" aria-label="行版本链" @click="openVersions(row)" />
              <ReButton v-if="row.pkHash" size="small" layout="square" icon="RefreshLeft" tip="回滚预览" aria-label="回滚预览" @click="openRollback(row)" />
              <ReButton size="small" layout="square" icon="View" tip="详情" aria-label="详情" @click="detailRow = row" />
            </div>
          </article>

          <div class="rec-details">
            <template v-for="row in rows" :key="`d-${row.seq}`">
              <div v-if="row.kind === 'datalake-event'" class="fields">
                <div class="fldrow add"><span class="k">载荷</span><span class="a">{{ payloadSummary(row) }}</span></div>
              </div>
              <div v-else-if="row.op === 'INSERT'" class="fields">
                <div class="fldrow add"><span class="k">新增整行</span><span class="a">{{ rowSummary(row, "after") }}</span></div>
              </div>
              <div v-else-if="row.op === 'DELETE'" class="fields">
                <div class="fldrow del"><span class="k">整行前像</span><span class="o">{{ rowSummary(row, "before") }}</span></div>
              </div>
              <div v-else class="fields">
                <div v-for="field in changedList(row)" :key="`${row.seq}-${field.key}`" class="fldrow">
                  <span class="k">{{ field.key }}</span>
                  <span class="o">{{ field.before }}</span>
                  <span class="ar">→</span>
                  <span class="a">
                    {{ field.after }}
                    <span v-if="deltaPercent(field.before, field.after)" class="delta down">
                      {{ deltaPercent(field.before, field.after) }}
                    </span>
                  </span>
                </div>
              </div>
            </template>
          </div>
        </div>
      </section>
    </template>

    <!-- 详情 -->
    <ElDrawer v-model="detailOpen" title="记录详情" size="560px">
      <template v-if="detailRow">
        <dl class="detail">
          <div><dt>位点</dt><dd>{{ detailRow.seq }}</dd></div>
          <div><dt>类型</dt><dd>{{ detailRow.kind }}</dd></div>
          <div><dt>库.表</dt><dd>{{ detailRow.database || "—" }}.{{ detailRow.table || "—" }}</dd></div>
          <div><dt>操作</dt><dd>{{ opLabel(detailRow) }}</dd></div>
          <div><dt>主键指纹</dt><dd class="mono">{{ detailRow.pkHash || "—" }}</dd></div>
          <div><dt>追踪</dt><dd>{{ detailRow.traceId || "—" }}</dd></div>
          <div><dt>源端时间</dt><dd>{{ formatTs(detailRow.eventTime) }}</dd></div>
          <div><dt>落库时间</dt><dd>{{ formatTs(detailRow.ingestTime) }}</dd></div>
        </dl>
        <h4>变更前</h4><pre class="json">{{ pretty(detailRow.before) }}</pre>
        <h4>变更后</h4><pre class="json">{{ pretty(detailRow.after) }}</pre>
        <h4>逐列差异</h4><pre class="json">{{ pretty(detailRow.changed) }}</pre>
        <h4>载荷</h4><pre class="json">{{ pretty(detailRow.payload) }}</pre>
        <div class="drawer-actions">
          <ReButton v-if="detailRow.pkHash" size="small" icon="Tickets" tip="行版本链" show-text @click="openVersions(detailRow)">行版本链</ReButton>
          <ReButton v-if="detailRow.pkHash" size="small" icon="RefreshLeft" tip="回滚预览" show-text @click="openRollback(detailRow)">回滚预览</ReButton>
        </div>
      </template>
    </ElDrawer>

    <!-- 行版本链 -->
    <ElDrawer v-model="versionsOpen" title="行版本链" size="620px">
      <p v-if="versionsLoading" class="mut">加载中…</p>
      <div v-else class="versions">
        <button v-for="item in versions" :key="item.seq" type="button" class="vrow" @click="detailRow = item">
          <span class="mono">{{ item.seq }}</span>
          <ElTag size="small" :type="opType(item.op)">{{ item.op || "—" }}</ElTag>
          <span class="dim">{{ formatTs(item.ingestTime) }}</span>
          <span class="mut">{{ changedList(item).map((field) => field.key).join("、") || "—" }}</span>
        </button>
        <ElEmpty v-if="!versions.length" description="没有版本" :image-size="70" />
      </div>
    </ElDrawer>

    <!-- 回滚预览 -->
    <ElDrawer v-model="rollbackOpen" title="回滚预览（只读）" size="720px">
      <p v-if="rollbackLoading" class="mut">正在生成回滚计划…</p>
      <template v-else-if="rollbackPlan">
        <p class="note">
          共 {{ rollbackPlan.versions }} 个版本，生成 {{ rollbackPlan.operations.length }} 条反做操作；
          SQL 仅预览，参数以 <code>?</code> 绑定，执行需在业务侧确认。
        </p>
        <div v-for="item in rollbackPlan.operations" :key="`${item.seq}-${item.op}`" class="op">
          <div class="op-head">
            <ElTag size="small" :type="opType(item.op)">{{ item.op }}</ElTag>
            <span class="mono">位点 {{ item.seq }}</span>
            <span class="mut">{{ item.database || "—" }}.{{ item.table || "—" }}</span>
          </div>
          <pre v-if="item.sql" class="json">{{ item.sql }}</pre>
          <pre v-else class="json warn">该操作无法生成 SQL（表/列为空或标识符非法）</pre>
          <pre v-if="item.params?.length" class="json">参数：{{ pretty(item.params) }}</pre>
        </div>
      </template>
      <ElEmpty v-else description="未生成回滚计划" :image-size="80" />
    </ElDrawer>

    <!-- 分片 -->
    <ElDrawer v-model="shardsOpen" title="物理分片" size="560px">
      <div v-for="item in shardStats" :key="item.shard" class="shard-row">
        <span class="mono">{{ item.shard }}</span>
        <span class="dim">{{ item.count }} 行</span>
        <span class="mut">{{ formatTs(item.earliest) }} ~ {{ formatTs(item.latest) }}</span>
      </div>
      <ElEmpty v-if="!shardStats.length" description="还没有分片" :image-size="80" />
    </ElDrawer>

    <!-- 清理 -->
    <ElDrawer v-model="cleanOpen" title="清理预览与执行" size="560px">
      <p class="note">
        清理策略与备份保留一致（保留天数 / 最大条数），由后端 <code>plugin.travel.clean.*</code> 配置；
        预览只读，执行不可撤销。
      </p>
      <div v-for="item in plans" :key="item.provider" class="shard-row">
        <span>{{ item.provider }}</span>
        <span class="dim">可清理 {{ item.cleanable }}</span>
      </div>
      <ElEmpty v-if="!plans.length" description="当前策略下没有可清理数据" :image-size="80" />
      <div class="drawer-actions">
        <ReButton size="small" type="danger" icon="Delete" tip="执行清理" show-text :loading="cleaning" @click="runClean">执行清理</ReButton>
      </div>
    </ElDrawer>

    <!-- 捕获 -->
    <ElDrawer v-model="capturesOpen" title="变更捕获" size="560px">
      <p v-if="capturesLoading" class="mut">加载中…</p>
      <div v-for="item in captures" :key="item.name" class="shard-row">
        <span>{{ item.name }}</span>
        <ElTag size="small" :type="item.running ? 'success' : 'info'">{{ item.running ? "运行中" : "未运行" }}</ElTag>
        <span class="mut mono">{{ item.position || "—" }}</span>
      </div>
      <ElEmpty v-if="!captures.length" description="宿主未装配捕获实现" :image-size="80" />
      <p class="note">启停在 <code>/v2/travel/captures/{name}/start|stop</code>，写操作受令牌/回环闸门保护。</p>
    </ElDrawer>
  </div>
</template>

<style scoped src="../styles/travel.css"></style>
