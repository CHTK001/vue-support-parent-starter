<script setup lang="ts">
/**
 * 时间回溯查看页（`/datalake/travel`）· 差异驾驶舱。
 *
 * 结构：主视觉指标带 → 变更日历（含 24 小时落库分布）→ 热点洞察（热点表 / 热点行）
 * → 差异台账（字段级前后对比）→ 详情/版本链/回滚/分片/清理/捕获抽屉。
 * 数据全部来自 `/v2/travel/**`；回滚只做预览，不在页面执行；捕获启停走真实写端点。
 */
import { computed, onMounted, ref } from "vue";
import { ElDrawer, ElMessageBox } from "element-plus";
import { msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import { travelApi } from "../api/travelApi";
import type {
  TravelCapture,
  TravelCleanPlan,
  TravelInsightRow,
  TravelInsightTable,
  TravelInsights,
  TravelOverview,
  TravelRecord,
  TravelRollbackPlan,
  TravelShardStat,
  TravelStats,
} from "../api/travelApi";

defineOptions({ name: "DatalakeTravel" });

const overview = ref<TravelOverview | null>(null);
const stats = ref<TravelStats | null>(null);
const insights = ref<TravelInsights | null>(null);
const plans = ref<TravelCleanPlan[]>([]);
const shardStats = ref<TravelShardStat[]>([]);
const rows = ref<TravelRecord[]>([]);
const loading = ref(false);
const summaryLoading = ref(false);
const bootstrapped = ref(false);
const summaryReady = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const rangeDays = ref(30);
const updatedAt = ref("");

const kindFilter = ref<"" | "INSERT" | "UPDATE" | "DELETE" | "EVENT">("");
const keyword = ref("");
const selectedDay = ref("");
const tableFilter = ref<{ database: string; table: string } | null>(null);
const pkFilter = ref("");
const pageNum = ref(1);
const pageSize = ref(20);
const total = ref(0);
const totalPages = ref(0);
const exporting = ref(false);
const expanded = ref<Record<number, boolean>>({});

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
const captureBusy = ref("");
const startingCapture = ref(false);
const captureForm = ref({
  name: "",
  tables: "",
  jdbcUrl: "",
  username: "",
  password: "",
  intervalMs: 5000,
  fromPosition: "",
  ttlMillis: 0,
});

const RANGES = [
  { days: 7, label: "近 7 天" },
  { days: 30, label: "近 30 天" },
  { days: 90, label: "近 90 天" },
] as const;

const FILTERS = [
  { key: "", label: "全部" },
  { key: "UPDATE", label: "修改" },
  { key: "DELETE", label: "删除" },
  { key: "INSERT", label: "新增" },
  { key: "EVENT", label: "事件" },
] as const;

const DONUT_RADIUS = 34;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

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

/** 操作构成环：按 修改→删除→新增→事件 顺序铺在圆环上 */
const donutSegments = computed(() => {
  const value = counters.value;
  const total = Math.max(1, value.total);
  const defs = [
    { key: "update", label: "修改", value: value.update, color: "var(--brand-400)" },
    { key: "delete", label: "删除", value: value.delete, color: "var(--status-error)" },
    { key: "insert", label: "新增", value: value.insert, color: "var(--status-success)" },
    { key: "event", label: "事件", value: value.event, color: "var(--brand-300)" },
  ];
  let offset = 0;
  return defs
    .filter((item) => item.value > 0)
    .map((item) => {
      const length = (item.value / total) * DONUT_CIRCUMFERENCE;
      const segment = {
        ...item,
        percent: (item.value / total) * 100,
        dash: `${length} ${DONUT_CIRCUMFERENCE - length}`,
        offset: -offset,
      };
      offset += length;
      return segment;
    });
});

/** 可清理条数（各提供方合计） */
const cleanable = computed(() => plans.value.reduce((sum, item) => sum + item.cleanable, 0));

/** 删除占比 */
const deleteRatio = computed(() => {
  const value = counters.value;
  return value.total > 0 ? (value.delete / value.total) * 100 : 0;
});

/** 24 小时落库分布的峰值基准 */
const hourly = computed<number[]>(() => insights.value?.hourly ?? []);
const maxHourly = computed(() => Math.max(1, ...hourly.value));
const peakHour = computed(() => insights.value?.peakHour ?? -1);

/** 热点表的最高变更量（排行条基准） */
const maxTableCount = computed(() => Math.max(1, ...(insights.value?.tables ?? []).map((item) => item.count)));
const maxHotRowChanges = computed(() => Math.max(1, ...(insights.value?.hotRows ?? []).map((item) => item.changes)));

/** 非空分片（行数 > 0），按分片名升序 */
const nonEmptyShards = computed(() => [...shardStats.value].filter((item) => item.count > 0).sort((a, b) => a.shard.localeCompare(b.shard)));
const maxShardCount = computed(() => Math.max(1, ...nonEmptyShards.value.map((item) => item.count)));

/** 已生效的附加过滤（表 / 主键 / 日期），用于工具条回显与单独移除 */
const activeFilters = computed(() => {
  const list: Array<{ key: string; label: string }> = [];
  if (selectedDay.value) list.push({ key: "day", label: `日期 ${selectedDay.value}` });
  if (tableFilter.value) list.push({ key: "table", label: `表 ${tableFilter.value.database || "—"}.${tableFilter.value.table}` });
  if (pkFilter.value) list.push({ key: "pk", label: `主键 #${pkFilter.value.slice(0, 10)}` });
  return list;
});

/** 当前筛选摘要（KPI 副标题 / 台账提示用） */
const rangeLabel = computed(() => RANGES.find((item) => item.days === rangeDays.value)?.label ?? `近 ${rangeDays.value} 天`);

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
 * 相对时间（刚刚 / N 分钟前 / N 小时前 / N 天前），超过 30 天回落完整时间。
 *
 * @param ms 毫秒
 */
function relativeTime(ms?: number): string {
  if (!ms || ms <= 0) {
    return "—";
  }
  const diff = Date.now() - ms;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 30 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return formatTs(ms);
}

/**
 * 小时桶文案（如 14:00–15:00）。
 *
 * @param hour 小时（0~23）
 */
function hourRange(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00–${String((hour + 1) % 24).padStart(2, "0")}:00`;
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
 * 操作胶囊样式类（自定义 dl-op 徽标，不再依赖 ElTag 配色）。
 *
 * @param value 操作/类型
 */
function opClass(value?: string): string {
  const type = opType(value);
  return `dl-op dl-op--${type}`;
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
 * 发生变化的列名（顿号分隔，无变化返回占位符）。
 *
 * @param row 记录
 */
function changedKeys(row: TravelRecord): string {
  return changedList(row).map((field) => field.key).join("、") || "—";
}

/**
 * 折叠态下只展示前 3 处差异，展开后展示全部。
 *
 * @param row 记录
 */
function visibleChanges(row: TravelRecord): Array<{ key: string; before: string; after: string }> {
  const all = changedList(row);
  return expanded.value[row.seq] ? all : all.slice(0, 3);
}

/**
 * 切换某条记录的字段差异展开态。
 *
 * @param seq 位点
 */
function toggleExpand(seq: number): void {
  expanded.value = { ...expanded.value, [seq]: !expanded.value[seq] };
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
 * 数值变化方向：涨为 up、跌为 down（样式配色用）。
 *
 * @param before 旧值
 * @param after  新值
 */
function deltaDirection(before: string, after: string): "up" | "down" | "" {
  const text = deltaPercent(before, after);
  if (!text) return "";
  return text.startsWith("+") ? "up" : "down";
}

/**
 * 新增/删除整行的字段摘要（最多 6 列，渲染为键值胶囊）。
 *
 * @param row   记录
 * @param which 选取 before 还是 after
 */
function rowEntries(row: TravelRecord, which: "before" | "after"): Array<{ key: string; value: string }> {
  const image = (which === "before" ? row.before : row.after) ?? {};
  return Object.entries(image)
    .slice(0, 6)
    .map(([key, value]) => ({ key, value: textOf(value) }));
}

/**
 * 操作图标字符（自绘圆角方块内的单字）。
 *
 * @param value 操作/类型
 */
function opGlyph(value?: string): string {
  if (value === "INSERT") return "增";
  if (value === "UPDATE") return "改";
  if (value === "DELETE") return "删";
  return "事";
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
 * 24 小时分布的小柱高度。
 *
 * @param value 数量
 */
function hourHeight(value: number): string {
  return `${Math.max(value > 0 ? 8 : 0, (value / maxHourly.value) * 100)}%`;
}

/**
 * 事件载荷摘要。
 *
 * @param row 记录
 */
function payloadSummary(row: TravelRecord): string {
  const payload = row.payload ?? "";
  if (payload.length <= 96) {
    return payload || "—";
  }
  return `${payload.slice(0, 96)}…`;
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
 * 加载总览、区间统计、洞察、清理预览与分片盘点。
 */
async function loadSummary(): Promise<void> {
  summaryLoading.value = true;
  try {
    const [ov, st, ins, cl, sh] = await Promise.all([
      travelApi.overview(),
      travelApi.stats(rangeDays.value),
      travelApi.insights(rangeDays.value, 6).catch(() => null),
      travelApi.plan().catch(() => []),
      travelApi.shards().catch(() => []),
    ]);
    overview.value = ov;
    stats.value = st;
    insights.value = ins;
    plans.value = cl;
    shardStats.value = sh;
    notEnabled.value = false;
    updatedAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === 404) {
      notEnabled.value = true;
      overview.value = null;
    } else {
      loadError.value = errorText(error);
    }
  } finally {
    summaryLoading.value = false;
    summaryReady.value = true;
  }
}

/**
 * 查询当前页（筛选 + 日期窗 + 表/主键下钻 + 分页）。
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
      database: tableFilter.value?.database || undefined,
      table: tableFilter.value?.table || undefined,
      pkHash: pkFilter.value || undefined,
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
      loading.value = false;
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

/** 刷新全部数据（摘要 + 当前页）。 */
async function refreshAll(): Promise<void> {
  await loadSummary();
  if (!notEnabled.value) {
    await query(false);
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
 * 切换统计区间（7 / 30 / 90 天），重拉统计与洞察。
 *
 * @param days 天数
 */
function pickRange(days: number): void {
  if (rangeDays.value === days) return;
  rangeDays.value = days;
  void loadSummary();
}

/**
 * 点击热点表：按 库.表 过滤台账，再次点击同一张表取消。
 *
 * @param row 热点表
 */
function pickTable(row: TravelInsightTable): void {
  const same = tableFilter.value?.database === row.database && tableFilter.value?.table === row.table;
  tableFilter.value = same ? null : { database: row.database, table: row.table };
  pkFilter.value = "";
  void query(true);
}

/**
 * 点击热点行：按 库.表 + 主键指纹 过滤台账，再次点击同一主键取消。
 *
 * @param row 热点行
 */
function pickHotRow(row: TravelInsightRow): void {
  const same = pkFilter.value === row.pkHash && tableFilter.value?.table === row.table;
  if (same) {
    pkFilter.value = "";
  } else {
    tableFilter.value = { database: row.database, table: row.table };
    pkFilter.value = row.pkHash;
  }
  void query(true);
}

/**
 * 判断热点表是否处于选中下钻态。
 *
 * @param row 热点表
 */
function isTableActive(row: TravelInsightTable): boolean {
  return tableFilter.value?.database === row.database && tableFilter.value?.table === row.table;
}

/**
 * 判断热点行是否处于选中下钻态。
 *
 * @param row 热点行
 */
function isHotRowActive(row: TravelInsightRow): boolean {
  return pkFilter.value === row.pkHash && tableFilter.value?.table === row.table;
}

/**
 * 移除单个附加过滤条件。
 *
 * @param key 过滤键
 */
function removeFilter(key: string): void {
  if (key === "day") selectedDay.value = "";
  if (key === "table") {
    tableFilter.value = null;
    pkFilter.value = "";
  }
  if (key === "pk") pkFilter.value = "";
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
  tableFilter.value = null;
  pkFilter.value = "";
  void query(true);
}

/**
 * 打开行版本链。
 *
 * @param row 记录
 */
async function openVersions(row: TravelRecord): Promise<void> {
  if (!row.table || !row.pkHash) {
    msgError("该记录缺少表名或主键指纹，无法查看版本链");
    return;
  }
  versionsOpen.value = true;
  versionsLoading.value = true;
  versions.value = [];
  try {
    versions.value = await travelApi.rowVersions(row.database ?? "", row.table, row.pkHash);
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
  if (!row.table || !row.pkHash) {
    msgError("该记录缺少表名或主键指纹，无法生成回滚计划");
    return;
  }
  rollbackOpen.value = true;
  rollbackLoading.value = true;
  rollbackPlan.value = null;
  try {
    rollbackPlan.value = await travelApi.rollback(row.database ?? "", row.table, row.pkHash);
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
    await refreshAll();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    cleaning.value = false;
  }
}

/**
 * 打开捕获状态（可用实现 + 运行中实例合并）。
 */
async function openCaptures(): Promise<void> {
  capturesOpen.value = true;
  capturesLoading.value = true;
  try {
    const available = await travelApi.captures();
    const status = await travelApi.captureStatus().catch(() => []);
    const running = new Map(status.map((item) => [item.name, item]));
    captures.value = available.map((item) => ({ ...item, ...(running.get(item.name) ?? {}) }));
    if (!captureForm.value.name) {
      const first = captures.value.find((item) => !item.running) ?? captures.value[0];
      captureForm.value.name = first?.name ?? "";
    }
  } catch (error) {
    msgError(errorText(error));
    captures.value = [];
  } finally {
    capturesLoading.value = false;
  }
}

/**
 * 停止一个运行中的捕获。
 *
 * @param item 捕获项
 */
async function stopCapture(item: TravelCapture): Promise<void> {
  if (captureBusy.value) return;
  try {
    await ElMessageBox.confirm(`停止捕获「${item.name}」？停止后新变更不再写入时间回溯。`, "停止捕获", {
      type: "warning",
      confirmButtonText: "停止",
      cancelButtonText: "取消",
    });
  } catch {
    return;
  }
  captureBusy.value = item.name;
  try {
    await travelApi.stopCapture(item.name);
    msgSuccess(`捕获「${item.name}」已停止`);
    await openCaptures();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    captureBusy.value = "";
  }
}

/**
 * 按表单启动捕获（走 /v2/travel/captures/{name}/start，受令牌或私网闸门保护）。
 */
async function submitCapture(): Promise<void> {
  if (startingCapture.value) return;
  const form = captureForm.value;
  const name = form.name.trim();
  const tables = form.tables.split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean);
  if (!name) {
    msgError("请选择捕获实现");
    return;
  }
  if (!tables.length) {
    msgError("请填写至少一张订阅表（库.表 或表名，逗号分隔）");
    return;
  }
  if (name === "cdc" && !form.jdbcUrl.trim()) {
    msgError("CDC 捕获必须填写源库连接串 jdbcUrl");
    return;
  }
  try {
    await ElMessageBox.confirm(`启动捕获「${name}」，订阅 ${tables.length} 张表？`, "启动捕获", {
      confirmButtonText: "启动",
      cancelButtonText: "取消",
    });
  } catch {
    return;
  }
  startingCapture.value = true;
  try {
    await travelApi.startCapture(name, {
      jdbcUrl: form.jdbcUrl.trim() || undefined,
      username: form.username.trim() || undefined,
      password: form.password || undefined,
      tables,
      fromPosition: form.fromPosition.trim() || undefined,
      ttlMillis: form.ttlMillis > 0 ? form.ttlMillis : undefined,
      options: { "interval-ms": String(Math.max(500, form.intervalMs || 5000)) },
    });
    msgSuccess(`捕获「${name}」已启动`);
    captureForm.value = { name, tables: "", jdbcUrl: "", username: "", password: "", intervalMs: form.intervalMs, fromPosition: "", ttlMillis: 0 };
    await openCaptures();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    startingCapture.value = false;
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
 * 复制文本到剪贴板（不支持 Clipboard API 时回退 execCommand）。
 *
 * @param text  文本
 * @param label 成功提示
 */
async function copyText(text: string, label = "已复制"): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    msgSuccess(label);
  } catch {
    msgError("复制失败，请手动选择文本");
  }
}

/**
 * 回滚计划的纯文本 SQL（注释 + 参数化 SQL + 参数）。
 */
function rollbackSqlText(): string {
  const plan = rollbackPlan.value;
  if (!plan) return "";
  const lines = [
    `-- 回滚计划：${plan.database || "—"}.${plan.table}  主键指纹 ${plan.pkHash}`,
    `-- ${plan.versions} 个版本 → ${plan.operations.length} 条反做操作；仅预览，执行前请在业务侧确认`,
    "",
  ];
  plan.operations.forEach((item) => {
    lines.push(`-- seq ${item.seq} · ${item.op} · ${item.database || "—"}.${item.table || "—"}`);
    lines.push(item.sql ?? "-- 该操作无法生成 SQL（表/列为空或标识符非法）");
    if (item.params?.length) {
      lines.push(`-- 参数：${JSON.stringify(item.params)}`);
    }
    lines.push("");
  });
  return lines.join("\n");
}

/**
 * 复制整份回滚计划文本。
 */
function copyRollbackAll(): void {
  const text = rollbackSqlText();
  if (!text) {
    msgError("没有可复制的回滚计划");
    return;
  }
  void copyText(text, "回滚计划已复制");
}

/**
 * 导出回滚计划为 .sql 文本。
 */
function exportRollbackSql(): void {
  const text = rollbackSqlText();
  if (!text) {
    msgError("没有可导出的回滚计划");
    return;
  }
  const blob = new Blob([`\uFEFF${text}`], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `travel-rollback-${rollbackPlan.value?.table || "plan"}-${(rollbackPlan.value?.pkHash || "").slice(0, 8) || Date.now()}.sql`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  msgSuccess("回滚计划已导出");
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
    if (!notEnabled.value) {
      await query(true);
    } else {
      bootstrapped.value = true;
    }
  })();
});
</script>

<template>
  <div class="dl-tv dl-page" :aria-busy="loading || summaryLoading">
    <!-- 未启用：设计化空态，说明装配方式而不是只给一行报错 -->
    <section v-if="notEnabled" class="dl-empty dl-tv-disabled dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3.2 2" />
        </svg>
      </span>
      <h3 class="dl-empty__title">时间回溯尚未启用</h3>
      <p class="dl-empty__desc">
        当前宿主没有装配 <code>spring-support-travel-starter</code>，或未配置存储引擎，<code>/v2/travel/**</code> 返回 404。
        装配后本页会自动加载变更台账、热点洞察与回滚预览。
      </p>
      <div class="dl-empty__actions">
        <ReButton size="small" type="primary" icon="Refresh" tip="重新检测" show-text @click="refreshAll">重新检测</ReButton>
      </div>
    </section>

    <template v-else>
      <!-- 主视觉：标题 + 状态 + 核心指标 + 操作 -->
      <section class="dl-hero dl-tv-hero dl-enter">
        <div class="dl-hero__main">
          <span class="dl-eyebrow">
            <i class="dl-eyebrow__dot" :class="notEnabled ? 'is-idle' : 'is-live'" />
            Time Travel · 差异驾驶舱
          </span>
          <h2 class="dl-hero__title">时间回溯 <em>差异驾驶舱</em></h2>
          <p class="dl-hero__sub">
            按落库时间、操作类型、库表与主键回看每一次行变更；支持字段级前后对比、行版本链、只读回滚计划与物理分片盘点。
          </p>
          <div class="dl-hero__meta">
            <span class="dl-pill dl-pill--brand"><i />引擎 {{ overview?.engine ?? "—" }}</span>
            <span class="dl-pill">分片 {{ overview?.shardKey ?? "—" }} · {{ overview?.shardTables?.length ?? 0 }} 片</span>
            <span class="dl-pill dl-pill--muted">区间 {{ rangeLabel }}</span>
            <span v-if="updatedAt" class="dl-pill dl-pill--muted">更新于 {{ updatedAt }}</span>
          </div>
        </div>
        <div class="dl-hero__side">
          <div class="dl-hero__actions">
            <ReButton size="small" icon="Refresh" tip="刷新摘要与当前页" show-text :loading="loading || summaryLoading" @click="refreshAll">刷新</ReButton>
            <ReButton size="small" icon="Tickets" tip="物理分片" show-text @click="shardsOpen = true">分片</ReButton>
            <ReButton size="small" icon="Bell" tip="变更捕获" show-text @click="openCaptures">变更捕获</ReButton>
            <ReButton size="small" type="primary" icon="Download" tip="导出当前页 CSV" show-text :loading="exporting" @click="exportCsv">导出</ReButton>
          </div>
          <div class="dl-hero__metrics">
            <div class="dl-hero-stat">
              <span class="dl-hero-stat__label">累计变更</span>
              <span class="dl-hero-stat__value is-brand">{{ overview?.total ?? 0 }}<small>条</small></span>
              <span class="dl-hero-stat__hint">{{ rangeLabel }} {{ counters.total }} 条</span>
            </div>
            <div class="dl-hero-stat">
              <span class="dl-hero-stat__label">最大位点</span>
              <span class="dl-hero-stat__value">{{ overview?.maxSeq ?? 0 }}</span>
              <span class="dl-hero-stat__hint">{{ overview?.supportsSharding ? "支持分片" : "单表存储" }}</span>
            </div>
            <div class="dl-hero-stat">
              <span class="dl-hero-stat__label">待清理</span>
              <span class="dl-hero-stat__value" :class="{ 'dl-tv-warn-text': cleanable > 0 }">{{ cleanable }}</span>
              <span class="dl-hero-stat__hint">保留策略外 · 只读预览</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 指标带：操作构成环 + 四块关键读数 -->
      <section class="dl-tv-overview">
        <div class="dl-card dl-tv-donut-card">
          <div class="dl-card__head">
            <h3 class="dl-card__title">操作构成 <small>{{ selectedDay || "区间合计" }}</small></h3>
            <span class="dl-card__spacer" />
            <span class="dl-pill" :class="deleteRatio > 20 ? 'dl-pill--warn' : 'dl-pill--ok'">删除占比 {{ deleteRatio.toFixed(1) }}%</span>
          </div>
          <div class="dl-tv-donut-body">
            <div class="dl-tv-donut">
              <svg viewBox="0 0 84 84" width="112" height="112" role="img" :aria-label="`操作构成：修改 ${counters.update}，删除 ${counters.delete}，新增 ${counters.insert}，事件 ${counters.event}`">
                <circle cx="42" cy="42" :r="DONUT_RADIUS" class="dl-tv-donut__track" />
                <circle
                  v-for="seg in donutSegments"
                  :key="seg.key"
                  cx="42"
                  cy="42"
                  :r="DONUT_RADIUS"
                  class="dl-tv-donut__seg"
                  :style="{ stroke: seg.color, strokeDasharray: seg.dash, strokeDashoffset: String(seg.offset) }"
                />
              </svg>
              <div class="dl-tv-donut__center">
                <b class="dl-num">{{ counters.total }}</b>
                <span>条变更</span>
              </div>
            </div>
            <ul class="dl-tv-legend">
              <li>
                <i class="dl-tv-legend__dot is-update" />
                <span>修改</span>
                <b class="dl-num">{{ counters.update }}</b>
                <small>{{ counters.total ? ((counters.update / counters.total) * 100).toFixed(0) : 0 }}%</small>
              </li>
              <li>
                <i class="dl-tv-legend__dot is-delete" />
                <span>删除</span>
                <b class="dl-num">{{ counters.delete }}</b>
                <small>{{ counters.total ? ((counters.delete / counters.total) * 100).toFixed(0) : 0 }}%</small>
              </li>
              <li>
                <i class="dl-tv-legend__dot is-insert" />
                <span>新增</span>
                <b class="dl-num">{{ counters.insert }}</b>
                <small>{{ counters.total ? ((counters.insert / counters.total) * 100).toFixed(0) : 0 }}%</small>
              </li>
              <li>
                <i class="dl-tv-legend__dot is-event" />
                <span>事件</span>
                <b class="dl-num">{{ counters.event }}</b>
                <small>{{ counters.total ? ((counters.event / counters.total) * 100).toFixed(0) : 0 }}%</small>
              </li>
            </ul>
          </div>
        </div>

        <div class="dl-tv-tiles">
          <div class="dl-tile dl-tile--info dl-enter">
            <div class="dl-tile__top">
              <span class="dl-tile__label">区间变更</span>
              <span class="dl-tile__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5" /><path d="M4 15l5-5 4 3 7-8" /></svg>
              </span>
            </div>
            <div class="dl-tile__value">{{ stats?.totals.total ?? 0 }}<small>条</small></div>
            <div class="dl-tile__sub">
              <span>{{ rangeLabel }}</span>
              <span>·</span>
              <span>今日 <b>{{ activeDay?.total ?? 0 }}</b></span>
              <span v-if="stats?.truncated" class="dl-pill dl-pill--warn">已截断</span>
            </div>
          </div>
          <div class="dl-tile dl-tile--warn dl-enter">
            <div class="dl-tile__top">
              <span class="dl-tile__label">删除变更</span>
              <span class="dl-tile__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></svg>
              </span>
            </div>
            <div class="dl-tile__value">{{ counters.delete }}<small>条 · {{ deleteRatio.toFixed(1) }}%</small></div>
            <div class="dl-tile__sub">
              <span>事件 <b>{{ counters.event }}</b></span>
              <span>·</span>
              <span>新增 <b class="is-ok">{{ counters.insert }}</b></span>
            </div>
          </div>
          <div class="dl-tile dl-enter">
            <div class="dl-tile__top">
              <span class="dl-tile__label">分片盘点</span>
              <span class="dl-tile__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="6" rx="1.5" /><rect x="3" y="14" width="18" height="6" rx="1.5" /></svg>
              </span>
            </div>
            <div class="dl-tile__value">{{ nonEmptyShards.length }}<small>个有效分片</small></div>
            <div class="dl-tile__sub">
              <span>粒度 <b>{{ overview?.shardKey ?? "—" }}</b></span>
              <span>·</span>
              <button type="button" class="dl-tv-link" @click="shardsOpen = true">查看分片明细</button>
            </div>
          </div>
          <div class="dl-tile" :class="(insights?.tables.length ?? 0) ? 'dl-tile--info' : ''">
            <div class="dl-tile__top">
              <span class="dl-tile__label">活跃峰值</span>
              <span class="dl-tile__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
              </span>
            </div>
            <div class="dl-tile__value">
              {{ insights && peakHour >= 0 ? hourRange(peakHour) : "—" }}
            </div>
            <div class="dl-tile__sub">
              <span v-if="insights">扫描 <b>{{ insights.scanned }}</b> 条 · 热点表 <b>{{ insights.tables.length }}</b> 张</span>
              <span v-else>洞察接口暂不可用</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 变更日历：柱高为量、颜色为操作构成；侧栏含选中日构成与 24 小时分布 -->
      <section class="dl-card dl-tv-cal dl-enter">
        <div class="dl-tv-cal__lead">
          <span class="dl-eyebrow">Change Calendar</span>
          <h3>变更日历</h3>
          <p>柱高为当日变更量，颜色为操作构成；点击日期过滤下方台账。</p>
          <div class="dl-tv-range" role="group" aria-label="统计区间">
            <button
              v-for="item in RANGES"
              :key="item.days"
              type="button"
              class="dl-chip"
              :class="{ on: rangeDays === item.days }"
              :aria-pressed="rangeDays === item.days"
              @click="pickRange(item.days)"
            >
              {{ item.label }}
            </button>
          </div>
          <div class="dl-tv-cal__sel">
            <span>当前视图</span>
            <b>{{ selectedDay || activeDay?.date || "最近一天" }}</b>
          </div>
        </div>
        <div class="dl-tv-cal__strip" role="group" aria-label="每日变更量">
          <button
            v-for="day in days"
            :key="day.date"
            type="button"
            class="dl-tv-col"
            :class="{ on: day.date === selectedDay, break: day.date.endsWith('-01') }"
            :aria-label="`${day.date} 共 ${day.total} 条变更`"
            :title="`${day.date}：共 ${day.total} 条（修改 ${day.update} / 删除 ${day.delete} / 新增 ${day.insert} / 事件 ${day.event}）`"
            @click="pickDay(day.date)"
          >
            <span class="dl-tv-col__stack">
              <i v-if="day.event" class="e" :style="{ height: barHeight(day.event) }"></i>
              <i v-if="day.delete" class="d" :style="{ height: barHeight(day.delete) }"></i>
              <i v-if="day.insert" class="n" :style="{ height: barHeight(day.insert) }"></i>
              <i v-if="day.update" class="u" :style="{ height: barHeight(day.update) }"></i>
            </span>
            <span class="dl-tv-col__cap">{{ day.date.slice(8) }}</span>
          </button>
          <p v-if="!days.length" class="dl-tv-cal__empty">{{ summaryLoading ? "正在加载统计…" : "该区间尚无统计" }}</p>
        </div>
        <div class="dl-tv-cal__side">
          <span class="dl-eyebrow">Selected Day</span>
          <div class="dl-tv-cal__big">
            <b class="dl-num">{{ activeDay?.total ?? 0 }}</b>
            <span>条变更 · {{ activeDay?.date || "—" }}</span>
          </div>
          <div class="dl-tv-cal__ops">
            <span><i class="dot u"></i>修改 {{ activeDay?.update ?? 0 }}</span>
            <span><i class="dot d"></i>删除 {{ activeDay?.delete ?? 0 }}</span>
            <span><i class="dot n"></i>新增 {{ activeDay?.insert ?? 0 }}</span>
            <span><i class="dot e"></i>事件 {{ activeDay?.event ?? 0 }}</span>
          </div>
          <div class="dl-tv-hours">
            <div class="dl-tv-hours__head">
              <span>24 小时落库分布</span>
              <b v-if="insights && peakHour >= 0">峰值 {{ String(peakHour).padStart(2, "0") }}:00</b>
            </div>
            <div class="dl-tv-hours__bars" role="img" :aria-label="insights ? `近 ${rangeDays} 天按小时落库分布，峰值 ${hourRange(peakHour)}` : '时段分布不可用'">
              <span
                v-for="(count, hour) in hourly"
                :key="hour"
                class="dl-tv-hour"
                :class="{ peak: hour === peakHour, empty: count === 0 }"
                :title="`${hourRange(hour)} · ${count} 条`"
                :style="{ height: hourHeight(count) }"
              ></span>
              <template v-if="!hourly.length">
                <span v-for="n in 24" :key="`ph-${n}`" class="dl-tv-hour empty is-placeholder"></span>
              </template>
            </div>
            <div class="dl-tv-hours__axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
          </div>
        </div>
      </section>

      <!-- 热点洞察：热点表 / 热点行，点击下钻过滤台账 -->
      <section class="dl-tv-insights">
        <div class="dl-card dl-tv-insight">
          <div class="dl-card__head">
            <h3 class="dl-card__title">热点表 <small>{{ rangeLabel }} · 按行变更次数</small></h3>
            <span class="dl-card__spacer" />
            <span v-if="tableFilter" class="dl-pill dl-pill--brand"><i />已按表下钻</span>
          </div>
          <div v-if="insights?.tables?.length" class="dl-tv-rank">
            <button
              v-for="(row, index) in insights.tables"
              :key="`${row.database}.${row.table}`"
              type="button"
              class="dl-tv-rank__row"
              :class="{ on: isTableActive(row) }"
              :aria-pressed="isTableActive(row)"
              :title="`按表 ${row.database || '—'}.${row.table} 过滤台账`"
              @click="pickTable(row)"
            >
              <span class="dl-tv-rank__no" :class="{ top: index < 3 }">{{ index + 1 }}</span>
              <span class="dl-tv-rank__main">
                <span class="dl-tv-rank__name"><b>{{ row.table }}</b><small>{{ row.database || "—" }}</small></span>
                <span class="dl-tv-bar"><i :style="{ width: `${(row.count / maxTableCount) * 100}%` }" /></span>
              </span>
              <span class="dl-tv-rank__stat">
                <b class="dl-num">{{ row.count }}</b>
                <small>改 {{ row.update }} · 删 {{ row.delete }} · 增 {{ row.insert }}</small>
              </span>
            </button>
          </div>
          <div v-else class="dl-tv-insight__empty">
            <p>{{ insights ? "该区间内还没有数据库行变更" : "洞察接口暂不可用（宿主后端未升级到含 /insights 的版本）" }}</p>
          </div>
        </div>

        <div class="dl-card dl-tv-insight">
          <div class="dl-card__head">
            <h3 class="dl-card__title">热点行 <small>{{ rangeLabel }} · 同一主键变更最频繁</small></h3>
            <span class="dl-card__spacer" />
            <span v-if="pkFilter" class="dl-pill dl-pill--brand"><i />已按主键下钻</span>
          </div>
          <div v-if="insights?.hotRows?.length" class="dl-tv-rank">
            <button
              v-for="(row, index) in insights.hotRows"
              :key="`${row.database}.${row.table}.${row.pkHash}`"
              type="button"
              class="dl-tv-rank__row"
              :class="{ on: isHotRowActive(row) }"
              :aria-pressed="isHotRowActive(row)"
              :title="`按主键 #${row.pkHash} 过滤台账`"
              @click="pickHotRow(row)"
            >
              <span class="dl-tv-rank__no" :class="{ top: index < 3 }">{{ index + 1 }}</span>
              <span class="dl-tv-rank__main">
                <span class="dl-tv-rank__name">
                  <b>{{ row.table }}</b>
                  <small class="dl-mono">#{{ row.pkHash.slice(0, 10) }}</small>
                </span>
                <span class="dl-tv-bar dl-tv-bar--hot"><i :style="{ width: `${(row.changes / maxHotRowChanges) * 100}%` }" /></span>
              </span>
              <span class="dl-tv-rank__stat">
                <b class="dl-num">{{ row.changes }}</b>
                <small>{{ row.lastOp || "—" }} · {{ relativeTime(row.lastIngestTime) }}</small>
              </span>
            </button>
          </div>
          <div v-else class="dl-tv-insight__empty">
            <p>{{ insights ? "该区间内还没有可聚合的主键变更" : "洞察接口暂不可用（宿主后端未升级到含 /insights 的版本）" }}</p>
          </div>
        </div>
      </section>

      <!-- 差异台账：现代化列表（分段筛选 + 搜索工具 + 卡片式记录 + 底部翻页） -->
      <section class="dl-card dl-tv-ledger">
        <header class="dl-tv-ledger__head">
          <div class="dl-tv-ledger__title">
            <span class="dl-tv-ledger__mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h10" /></svg>
            </span>
            <div class="dl-tv-ledger__titletext">
              <h3>差异台账 <small>{{ total }} 条</small></h3>
              <p>按位点倒序 · 字段级前后对比 · 点击库表或主键可下钻</p>
            </div>
          </div>
          <div class="dl-seg dl-tv-seg" role="group" aria-label="操作筛选">
            <button
              v-for="item in FILTERS"
              :key="item.key"
              type="button"
              class="dl-seg__item"
              :class="{ on: kindFilter === item.key }"
              :aria-pressed="kindFilter === item.key"
              @click="pickFilter(item.key)"
            >
              {{ item.label }}
              <i v-if="item.key === ''">{{ counters.total }}</i>
              <i v-else-if="item.key === 'UPDATE'">{{ counters.update }}</i>
              <i v-else-if="item.key === 'DELETE'">{{ counters.delete }}</i>
              <i v-else-if="item.key === 'INSERT'">{{ counters.insert }}</i>
              <i v-else>{{ counters.event }}</i>
            </button>
          </div>
          <span class="dl-card__spacer" />
          <div class="dl-tv-ledger__tools">
            <label class="dl-input dl-tv-search2">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg>
              <input v-model="keyword" placeholder="关键字 / 载荷 / 行像" aria-label="关键字" @keyup.enter="query(true)" />
            </label>
            <ReButton size="small" type="primary" icon="Search" tip="查询" show-text @click="query(true)">查询</ReButton>
            <ReButton size="small" layout="square" icon="RefreshLeft" tip="重置全部筛选" aria-label="重置全部筛选" @click="reset" />
            <span class="dl-tv-toolsep" aria-hidden="true"></span>
            <ReButton size="small" layout="square" icon="Delete" tip="清理预览" aria-label="清理预览" @click="cleanOpen = true" />
            <ReButton size="small" layout="square" icon="Download" tip="导出当前页 CSV" aria-label="导出当前页 CSV" :loading="exporting" @click="exportCsv" />
          </div>
        </header>

        <div v-if="activeFilters.length" class="dl-tv-activebar">
          <span class="dl-tv-activebar__label">已筛选</span>
          <span class="dl-tv-active">
            <button
              v-for="item in activeFilters"
              :key="item.key"
              type="button"
              class="dl-chip on dl-tv-active__chip"
              :aria-label="`移除过滤 ${item.label}`"
              @click="removeFilter(item.key)"
            >
              {{ item.label }}
              <i aria-hidden="true">✕</i>
            </button>
          </span>
          <button type="button" class="dl-tv-activebar__clear" @click="reset">清空全部</button>
        </div>

        <div v-if="bootstrapped && loadError" class="dl-tv-failed">
          <span class="dl-empty__icon" aria-hidden="true">!</span>
          <h4 class="dl-empty__title">时间回溯暂时不可用</h4>
          <p class="dl-empty__desc">{{ loadError }}</p>
          <ReButton size="small" type="primary" icon="Refresh" tip="重试" show-text @click="refreshAll">重试</ReButton>
        </div>
        <div v-else-if="!bootstrapped" class="dl-tv-skeleton" role="status" aria-busy="true" aria-label="加载中">
          <div class="dl-skel dl-tv-skel-row dl-tv-skel-row--head"></div>
          <div class="dl-skel dl-skel-block dl-tv-skel-row"></div>
          <div class="dl-skel dl-skel-block dl-tv-skel-row"></div>
          <div class="dl-skel dl-skel-block dl-tv-skel-row"></div>
        </div>
        <div v-else-if="!rows.length" class="dl-tv-failed">
          <span class="dl-empty__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16" /><path d="M4 12h10" /><path d="M4 18h7" /></svg>
          </span>
          <h4 class="dl-empty__title">当前条件下没有变更记录</h4>
          <p class="dl-empty__desc">可以切换操作类型、日期或清除下钻条件后再试。</p>
          <ReButton v-if="activeFilters.length || kindFilter || keyword" size="small" icon="RefreshLeft" show-text @click="reset">清空筛选条件</ReButton>
        </div>
        <div v-else class="dl-tv-list" :class="{ 'is-loading': loading }">
          <article
            v-for="row in rows"
            :key="row.seq"
            class="dl-tv-item"
            :class="[opLabel(row).toLowerCase(), { on: detailRow?.seq === row.seq }]"
          >
            <header class="dl-tv-item__head">
              <span class="dl-tv-op" :class="`is-${opType(opLabel(row))}`" aria-hidden="true">{{ opGlyph(opLabel(row)) }}</span>
              <span :class="opClass(opLabel(row))">{{ opLabel(row) }}</span>
              <button
                v-if="row.kind !== 'datalake-event' && row.table"
                type="button"
                class="dl-tv-item__table"
                :title="`按表 ${row.database || '—'}.${row.table} 过滤`"
                @click="pickTable({ database: row.database || '', table: row.table, count: 0, insert: 0, update: 0, delete: 0 })"
              >{{ row.database || "—" }}.<b>{{ row.table }}</b></button>
              <b v-else class="dl-tv-item__table is-static">{{ row.kind === "datalake-event" ? row.tags?.pipelineId || "数据湖事件" : "—" }}</b>
              <button
                v-if="row.pkHash"
                type="button"
                class="dl-tv-item__pk dl-mono"
                :title="`按主键指纹 ${row.pkHash} 过滤`"
                @click="pickHotRow({ database: row.database || '', table: row.table || '', pkHash: row.pkHash || '', changes: 0, insert: 0, update: 0, delete: 0 })"
              >#{{ row.pkHash.slice(0, 8) }}</button>
              <span v-else-if="row.tags?.traceId" class="dl-tv-item__pk is-static dl-mono">{{ row.tags.traceId }}</span>
              <span v-if="changedList(row).length" class="dl-tv-item__count">{{ changedList(row).length }} 处变化</span>
              <span class="dl-card__spacer" />
              <span class="dl-tv-item__seq dl-mono" :title="`位点 ${row.seq}`">#{{ row.seq }}</span>
              <time class="dl-tv-item__time" :title="formatTs(row.ingestTime)">{{ formatTime(row.ingestTime) }}</time>
              <span class="dl-tv-item__acts">
                <ReButton v-if="row.pkHash" size="small" layout="square" icon="Tickets" tip="行版本链" aria-label="行版本链" @click="openVersions(row)" />
                <ReButton v-if="row.pkHash" size="small" layout="square" icon="RefreshLeft" tip="回滚预览" aria-label="回滚预览" @click="openRollback(row)" />
                <ReButton size="small" layout="square" icon="View" tip="详情" aria-label="详情" @click="detailRow = row" />
              </span>
            </header>

            <div class="dl-tv-item__body">
              <div v-if="row.kind === 'datalake-event'" class="dl-tv-payload">
                <span class="dl-tv-payload__tag">载荷</span>
                <code>{{ payloadSummary(row) }}</code>
              </div>
              <div v-else-if="row.op === 'INSERT'" class="dl-tv-rownote is-add">
                <span class="dl-tv-rownote__label">新增整行</span>
                <span class="dl-tv-kvs">
                  <span v-for="entry in rowEntries(row, 'after')" :key="entry.key" class="dl-tv-kv"><em>{{ entry.key }}</em><b>{{ entry.value }}</b></span>
                </span>
              </div>
              <div v-else-if="row.op === 'DELETE'" class="dl-tv-rownote is-del">
                <span class="dl-tv-rownote__label">整行前像</span>
                <span class="dl-tv-kvs">
                  <span v-for="entry in rowEntries(row, 'before')" :key="entry.key" class="dl-tv-kv"><em>{{ entry.key }}</em><b>{{ entry.value }}</b></span>
                </span>
              </div>
              <div v-else class="dl-tv-diff">
                <div v-for="field in visibleChanges(row)" :key="`${row.seq}-${field.key}`" class="dl-tv-diff__row">
                  <span class="dl-tv-diff__key" :title="field.key">{{ field.key }}</span>
                  <span class="dl-tv-diff__old" :title="field.before">{{ field.before }}</span>
                  <span class="dl-tv-diff__arrow" aria-hidden="true">→</span>
                  <span class="dl-tv-diff__new">
                    <span class="dl-tv-diff__val" :title="field.after">{{ field.after }}</span>
                    <span v-if="deltaPercent(field.before, field.after)" class="delta" :class="deltaDirection(field.before, field.after)">
                      {{ deltaPercent(field.before, field.after) }}
                    </span>
                  </span>
                </div>
                <button v-if="changedList(row).length > 3" type="button" class="dl-tv-expand" @click="toggleExpand(row.seq)">
                  {{ expanded[row.seq] ? "收起差异" : `展开其余 ${changedList(row).length - 3} 处差异` }}
                </button>
              </div>
            </div>
          </article>
        </div>

        <footer v-if="bootstrapped && !loadError && rows.length" class="dl-tv-ledger__foot">
          <span class="dl-tv-ledger__count">共 <b>{{ total }}</b> 条 · 第 <b>{{ pageNum }}</b> / {{ totalPages || 1 }} 页</span>
          <span class="dl-card__spacer" />
          <div class="dl-tv-pager2">
            <ReButton size="small" layout="square" icon="ArrowLeft" tip="上一页" aria-label="上一页" :disabled="loading || pageNum <= 1" @click="onPageChange(pageNum - 1)" />
            <span class="dl-tv-pager2__now">{{ pageNum }} / {{ totalPages || 1 }}</span>
            <ReButton size="small" layout="square" icon="ArrowRight" tip="下一页" aria-label="下一页" :disabled="loading || !totalPages || pageNum >= totalPages" @click="onPageChange(pageNum + 1)" />
            <label class="dl-select-wrap dl-tv-pagesize">
              <select :value="pageSize" aria-label="每页条数" @change="onPageSizeChange(Number(($event.target as HTMLSelectElement).value))">
                <option :value="10">10 条 / 页</option><option :value="20">20 条 / 页</option><option :value="50">50 条 / 页</option>
              </select>
            </label>
          </div>
        </footer>
      </section>
    </template>

    <!-- 记录详情 -->
    <ElDrawer v-model="detailOpen" title="记录详情" size="600px">
      <template v-if="detailRow">
        <div class="dl-tv-drawer-head">
          <span :class="opClass(opLabel(detailRow))">{{ opLabel(detailRow) }}</span>
          <b class="dl-mono">#{{ detailRow.seq }}</b>
          <span class="dl-dim">{{ detailRow.database || "—" }}.{{ detailRow.table || "—" }}</span>
          <span class="dl-card__spacer" />
          <ReButton v-if="detailRow.pkHash" size="small" icon="Tickets" tip="行版本链" show-text @click="openVersions(detailRow)">版本链</ReButton>
          <ReButton v-if="detailRow.pkHash" size="small" icon="RefreshLeft" tip="回滚预览" show-text @click="openRollback(detailRow)">回滚预览</ReButton>
        </div>
        <dl class="dl-tv-detail">
          <div><dt>位点</dt><dd class="dl-mono">{{ detailRow.seq }}</dd></div>
          <div><dt>类型</dt><dd>{{ detailRow.kind }}</dd></div>
          <div><dt>库.表</dt><dd>{{ detailRow.database || "—" }}.{{ detailRow.table || "—" }}</dd></div>
          <div><dt>操作</dt><dd>{{ opLabel(detailRow) }}</dd></div>
          <div><dt>主键指纹</dt><dd class="dl-mono">{{ detailRow.pkHash || "—" }}</dd></div>
          <div><dt>追踪</dt><dd class="dl-mono">{{ detailRow.traceId || "—" }}</dd></div>
          <div><dt>来源标识</dt><dd class="dl-mono">{{ detailRow.sourceId || "—" }}</dd></div>
          <div><dt>源端时间</dt><dd>{{ formatTs(detailRow.eventTime) }}</dd></div>
          <div><dt>落库时间</dt><dd>{{ formatTs(detailRow.ingestTime) }}</dd></div>
          <div><dt>业务写入</dt><dd>{{ formatTs(detailRow.saveTime) }}</dd></div>
          <div><dt>过期时刻</dt><dd>{{ formatTs(detailRow.expireAt) }}</dd></div>
          <div><dt>捕获位点</dt><dd class="dl-mono">{{ detailRow.position || "—" }}</dd></div>
        </dl>
        <div class="dl-tv-json-block">
          <div class="dl-tv-json-block__head"><h4>变更前（before）</h4><ReButton size="small" layout="square" icon="CopyDocument" tip="复制变更前" aria-label="复制变更前" @click="copyText(pretty(detailRow.before), '变更前已复制')" /></div>
          <pre class="dl-tv-json">{{ pretty(detailRow.before) }}</pre>
        </div>
        <div class="dl-tv-json-block">
          <div class="dl-tv-json-block__head"><h4>变更后（after）</h4><ReButton size="small" layout="square" icon="CopyDocument" tip="复制变更后" aria-label="复制变更后" @click="copyText(pretty(detailRow.after), '变更后已复制')" /></div>
          <pre class="dl-tv-json">{{ pretty(detailRow.after) }}</pre>
        </div>
        <div class="dl-tv-json-block">
          <div class="dl-tv-json-block__head"><h4>逐列差异（changed）</h4><ReButton size="small" layout="square" icon="CopyDocument" tip="复制逐列差异" aria-label="复制逐列差异" @click="copyText(pretty(detailRow.changed), '差异已复制')" /></div>
          <pre class="dl-tv-json">{{ pretty(detailRow.changed) }}</pre>
        </div>
        <div class="dl-tv-json-block">
          <div class="dl-tv-json-block__head"><h4>载荷（payload）</h4><ReButton size="small" layout="square" icon="CopyDocument" tip="复制载荷" aria-label="复制载荷" @click="copyText(pretty(detailRow.payload), '载荷已复制')" /></div>
          <pre class="dl-tv-json">{{ pretty(detailRow.payload) }}</pre>
        </div>
      </template>
    </ElDrawer>

    <!-- 行版本链 -->
    <ElDrawer v-model="versionsOpen" title="行版本链" size="640px">
      <div v-if="versionsLoading" class="dl-tv-skeleton" role="status" aria-busy="true" aria-label="版本链加载中">
        <div class="dl-skel dl-tv-skel-row"></div>
        <div class="dl-skel dl-tv-skel-row"></div>
        <div class="dl-skel dl-tv-skel-row"></div>
      </div>
      <div v-else-if="versions.length" class="dl-tv-versions">
        <button v-for="(item, index) in versions" :key="item.seq" type="button" class="dl-tv-vrow" @click="detailRow = item">
          <span class="dl-tv-vrow__rail" aria-hidden="true"><i /><em v-if="index < versions.length - 1" /></span>
          <span class="dl-tv-vrow__seq dl-mono">{{ item.seq }}</span>
          <span :class="opClass(item.op || '—')">{{ item.op || "—" }}</span>
          <span class="dl-tv-vrow__time">{{ formatTs(item.ingestTime) }}</span>
          <span class="dl-tv-vrow__keys">{{ changedKeys(item) }}</span>
        </button>
      </div>
      <div v-else class="dl-empty"><p class="dl-empty__desc">该行还没有历史版本</p></div>
    </ElDrawer>

    <!-- 回滚预览（只读） -->
    <ElDrawer v-model="rollbackOpen" title="回滚预览（只读）" size="740px">
      <div v-if="rollbackLoading" class="dl-tv-skeleton" role="status" aria-busy="true" aria-label="回滚计划生成中">
        <div class="dl-skel dl-tv-skel-row dl-tv-skel-row--head"></div>
        <div class="dl-skel dl-tv-skel-row"></div>
        <div class="dl-skel dl-tv-skel-row"></div>
      </div>
      <template v-else-if="rollbackPlan">
        <div class="dl-tv-rollback-head">
          <div class="dl-tv-rollback-head__stat">
            <span>版本数</span><b class="dl-num">{{ rollbackPlan.versions }}</b>
          </div>
          <div class="dl-tv-rollback-head__stat">
            <span>反做操作</span><b class="dl-num">{{ rollbackPlan.operations.length }}</b>
          </div>
          <div class="dl-tv-rollback-head__target">
            <span>目标行</span>
            <b>{{ rollbackPlan.database || "—" }}.{{ rollbackPlan.table }} <em class="dl-mono">#{{ rollbackPlan.pkHash }}</em></b>
          </div>
          <div class="dl-tv-rollback-head__actions">
            <ReButton size="small" icon="CopyDocument" tip="复制全部 SQL" show-text @click="copyRollbackAll">复制全部</ReButton>
            <ReButton size="small" icon="Download" tip="导出 .sql" show-text @click="exportRollbackSql">导出 .sql</ReButton>
          </div>
        </div>
        <p class="dl-tv-note">
          SQL 仅预览，参数以 <code>?</code> 绑定；执行需在业务侧确认后按位点倒序逐条反做。
        </p>
        <div v-for="item in rollbackPlan.operations" :key="`${item.seq}-${item.op}`" class="dl-tv-opcard">
          <div class="dl-tv-opcard__head">
            <span :class="opClass(item.op)">{{ item.op }}</span>
            <span class="dl-mono dl-dim">位点 {{ item.seq }}</span>
            <span class="dl-dim">{{ item.database || "—" }}.{{ item.table || "—" }}</span>
            <span class="dl-card__spacer" />
            <ReButton v-if="item.sql" size="small" layout="square" icon="CopyDocument" tip="复制该条 SQL" aria-label="复制该条 SQL" @click="copyText(item.sql, 'SQL 已复制')" />
          </div>
          <pre v-if="item.sql" class="dl-tv-json">{{ item.sql }}</pre>
          <pre v-else class="dl-tv-json warn">该操作无法生成 SQL（表/列为空或标识符非法）</pre>
          <pre v-if="item.params?.length" class="dl-tv-json">参数：{{ pretty(item.params) }}</pre>
        </div>
        <div v-if="!rollbackPlan.operations.length" class="dl-empty"><p class="dl-empty__desc">该行没有可生成的反做操作</p></div>
      </template>
      <div v-else class="dl-empty"><p class="dl-empty__desc">未生成回滚计划</p></div>
    </ElDrawer>

    <!-- 物理分片 -->
    <ElDrawer v-model="shardsOpen" title="物理分片" size="600px">
      <p class="dl-tv-note">
        分片粒度 <b>{{ overview?.shardKey ?? "—" }}</b> · 共 {{ shardStats.length }} 片，其中 {{ nonEmptyShards.length }} 片有数据。
      </p>
      <div v-if="nonEmptyShards.length" class="dl-tv-shards">
        <div v-for="item in nonEmptyShards" :key="item.shard" class="dl-tv-shard">
          <div class="dl-tv-shard__head">
            <span class="dl-mono">{{ item.shard }}</span>
            <b class="dl-num">{{ item.count }} 行</b>
          </div>
          <div class="dl-bar"><i :style="{ width: `${(item.count / maxShardCount) * 100}%` }" /></div>
          <div class="dl-tv-shard__meta">{{ formatTs(item.earliest) }} → {{ formatTs(item.latest) }}</div>
        </div>
      </div>
      <div v-else class="dl-empty"><p class="dl-empty__desc">还没有写入过分片数据</p></div>
    </ElDrawer>

    <!-- 清理预览与执行 -->
    <ElDrawer v-model="cleanOpen" title="清理预览与执行" size="560px">
      <p class="dl-tv-note">
        清理策略与备份保留一致（保留天数 / 最大条数），由后端 <code>plugin.travel.clean.*</code> 配置；预览只读，执行不可撤销。
      </p>
      <div class="dl-tv-clean-total">
        <span>按当前策略可清理</span>
        <b class="dl-num">{{ cleanable }}</b>
        <small>条 · 涉及 {{ plans.length }} 个提供方</small>
      </div>
      <div v-for="item in plans" :key="item.provider" class="dl-tv-shard">
        <div class="dl-tv-shard__head">
          <span>{{ item.provider }}</span>
          <b class="dl-num">可清理 {{ item.cleanable }}</b>
        </div>
        <div class="dl-bar is-warn"><i :style="{ width: `${cleanable ? (item.cleanable / cleanable) * 100 : 0}%` }" /></div>
      </div>
      <div v-if="!plans.length" class="dl-empty"><p class="dl-empty__desc">当前策略下没有可清理数据</p></div>
      <div class="dl-tv-drawer-actions">
        <ReButton size="small" type="danger" icon="Delete" tip="执行清理" show-text :loading="cleaning" :disabled="!cleanable" @click="runClean">执行清理</ReButton>
      </div>
    </ElDrawer>

    <!-- 变更捕获 -->
    <ElDrawer v-model="capturesOpen" title="变更捕获" size="640px">
      <p class="dl-tv-note">
        捕获实例把源库变更写入同一时间回溯引擎。启动 / 停止是写操作，受 <code>plugin.travel.access-token</code> 或回环 / 私网闸门保护。
      </p>
      <div v-if="capturesLoading" class="dl-tv-skeleton" role="status" aria-busy="true" aria-label="捕获状态加载中">
        <div class="dl-skel dl-tv-skel-row"></div>
        <div class="dl-skel dl-tv-skel-row"></div>
      </div>
      <template v-else>
        <h4 class="dl-tv-subhead">捕获实现</h4>
        <div v-if="captures.length" class="dl-tv-captures">
          <div v-for="item in captures" :key="item.name" class="dl-tv-capture" :class="{ 'is-running': item.running }">
            <div class="dl-tv-capture__main">
              <b class="dl-mono">{{ item.name }}</b>
              <span class="dl-pill" :class="item.running ? 'dl-pill--ok is-live' : (item.available === false ? 'dl-pill--warn' : 'dl-pill--muted')">
                <i />{{ item.running ? "运行中" : item.available === false ? "当前不可用" : "未运行" }}
              </span>
            </div>
            <div class="dl-tv-capture__meta">
              <span v-if="item.position">位点 <code class="dl-mono">{{ item.position }}</code></span>
              <span v-if="item.startedAt">启动于 {{ formatTs(item.startedAt) }}</span>
              <span v-if="!item.position && !item.startedAt" class="dl-dim">尚无运行实例</span>
            </div>
            <ReButton
              v-if="item.running"
              size="small"
              type="danger"
              icon="VideoPause"
              show-text
              :loading="captureBusy === item.name"
              @click="stopCapture(item)"
            >停止</ReButton>
          </div>
        </div>
        <div v-else class="dl-empty"><p class="dl-empty__desc">宿主未装配捕获实现</p></div>

        <h4 class="dl-tv-subhead">启动捕获</h4>
        <div class="dl-tv-capture-form">
          <label>
            <span>捕获实现</span>
            <select v-model="captureForm.name" aria-label="捕获实现">
              <option v-for="item in captures" :key="`opt-${item.name}`" :value="item.name" :disabled="item.running || item.available === false">
                {{ item.name }}{{ item.running ? "（运行中）" : item.available === false ? "（不可用）" : "" }}
              </option>
            </select>
          </label>
          <label class="is-wide">
            <span>订阅表（必填，逗号分隔）</span>
            <input v-model="captureForm.tables" placeholder="如 demo.orders, demo.users 或 orders" aria-label="订阅表" />
          </label>
          <label class="is-wide">
            <span>源库连接串 jdbcUrl（jdbc-diff 可留空复用宿主数据源；CDC 必填）</span>
            <input v-model="captureForm.jdbcUrl" placeholder="jdbc:mysql://127.0.0.1:3306/demo" aria-label="源库连接串" />
          </label>
          <label>
            <span>用户名</span>
            <input v-model="captureForm.username" autocomplete="off" aria-label="用户名" />
          </label>
          <label>
            <span>密码</span>
            <input v-model="captureForm.password" type="password" autocomplete="new-password" aria-label="密码" />
          </label>
          <label>
            <span>轮询间隔（毫秒，jdbc-diff）</span>
            <input v-model.number="captureForm.intervalMs" type="number" min="500" step="500" aria-label="轮询间隔" />
          </label>
          <label>
            <span>起始位点（可选）</span>
            <input v-model="captureForm.fromPosition" placeholder="空 = 当前位置" aria-label="起始位点" />
          </label>
          <label>
            <span>记录过期时长（毫秒，0 不过期）</span>
            <input v-model.number="captureForm.ttlMillis" type="number" min="0" step="60000" aria-label="记录过期时长" />
          </label>
          <div class="dl-tv-capture-form__actions">
            <ReButton size="small" type="primary" icon="VideoPlay" show-text :loading="startingCapture" @click="submitCapture">启动捕获</ReButton>
          </div>
        </div>
      </template>
    </ElDrawer>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped src="../styles/travel.css"></style>
