<!--
  调度执行日志：job-starter 落库的 sys_job_log 查询面。

   一行代表一轮派发：定时命中、手动触发或采集流程运行都会写一条。日志行只存 jobKey（处理器名 /
   collect-flow-<流程ID>），不存任务名称，所以本页拿一次台账做 jobKey → 名称 的关联，同时给
   「任务」过滤项提供下拉数据；台账行被删掉后日志仍然保留，取不到名称就退回显示 jobKey。
   从调度工作台行内「查看日志」跳来时带 jobKey 查询参数，进页即落到该任务的筛选上。

   过滤条件全部是后端 JobLogQuery 的原生字段：keyword 一个参数同时命中 jobKey / 任务编号 / 节点 /
   结果说明；时间上有两条路——预设时间窗（rangeDays 换算成 startTime）与自定义日期区间
   （customRange 的 [开始, 结束] 按本地日界展开成闭区间），自定义区间优先，都不用页面自己推导时区。
   清理按保留天数删除，0 表示清空全部，与工作台上的「清理 30 天前日志」是同一个接口。

   台账映射分页拉全（后端单页上限 500，超过就换页累积），台账行数不会再让后面的任务名从下拉里消失；
   「导出 CSV」按当前筛选条件分页拉全后交给 @repo/ui 的导出能力落盘，导的是整个结果集而非当前页。
-->
<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { msgError, msgInfo, msgSuccess, msgWarning } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReIcon from "@repo/ui/re-icon";
import ReInputNumber from "@repo/ui/re-input-number";
import ReStatCard from "@repo/ui/re-stat-card";
import ReSegmented from "@repo/ui/re-segmented";
import ReErrorState from "@repo/ui/re-error-state";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import ReTime from "@repo/ui/re-time";
import type { ReOption } from "@repo/ui/re-select";
import { useTableExport } from "@repo/ui/re-table";
import type { RePageResult, ReTableColumn, ReTableLoadParams, ReTableSearchConfig } from "@repo/ui/re-table";
import { cleanupJobLogs, getSummary, pageJobLogs, pageJobs, previewCleanupJobLogs, readJobLogContent, triggerJob } from "../api/jobApi";
import { costMs, statusTagType, statusText, triggerTagType, triggerText } from "../constants/taskStatus";
import { COLLECT_FLOW_GROUP, type JobLog, type JobLogContent, type JobSummary } from "../types/job";
import { confirmAction, errText } from "../composables/useCollectView";
import { fmtMs } from "../utils/time";

defineOptions({ name: "CollectJobLog" });

const route = useRoute();
const router = useRouter();

const DAY_MS = 24 * 60 * 60 * 1000;

/** 触发方式筛选：空为全部，与后端 triggerType 精确匹配口径一致 */
const TRIGGER_OPTIONS: ReOption[] = [
  { label: "全部触发", value: "" },
  { label: "定时触发", value: "CRON" },
  { label: "接口触发", value: "API" },
  { label: "手动触发", value: "MANUAL" },
];

const CODE_OPTIONS: ReOption[] = [
  { label: "成功 SUCCESS", value: "SUCCESS" },
  { label: "失败 FAILURE", value: "FAILURE" },
  { label: "跳过 SKIPPED", value: "SKIPPED" },
];

/** 时间窗：value 是天数，0/空 表示不限，loader 里换算成 startTime */
const RANGE_OPTIONS: ReOption[] = [
  { label: "不限", value: "" },
  { label: "最近 1 小时", value: -1 },
  { label: "今天", value: 1 },
  { label: "近 3 天", value: 3 },
  { label: "近 7 天", value: 7 },
  { label: "近 30 天", value: 30 },
];

/** 分页快照：page/pageSize 由 ReTable 同步，过滤条件走内置搜索区 */
const query = ref({ page: 1, pageSize: 20 });

/**
 * 从调度工作台「查看日志」跳转带过来的 jobKey：作为搜索区初值，首次进入即按该任务过滤。
 * 只读一次而不清 query，保证直接刷新地址仍保持同一筛选；缓存命中时由 onActivated 再接管。
 */
function routeFilters(): Record<string, unknown> {
  const text = (key: string) => typeof route.query[key] === "string" ? String(route.query[key]).trim() : "";
  const time = (key: string) => text(key) && Number.isFinite(Number(text(key))) && Number(text(key)) > 0 ? Number(text(key)) : undefined;
  return {
    keyword: text("keyword"), jobKey: text("jobKey"),
    executeCode: CODE_OPTIONS.some(option => option.value === text("executeCode")) ? text("executeCode") : "",
    triggerType: TRIGGER_OPTIONS.some(option => option.value === text("triggerType")) ? text("triggerType") : "",
    rangeDays: RANGE_OPTIONS.some(option => option.value === Number(text("rangeDays"))) ? Number(text("rangeDays")) : "",
    customRange: text("fromDate") && text("toDate") ? [text("fromDate"), text("toDate")] : null,
    startTime: time("startTime"), endTime: time("endTime"),
  };
}
const routedJobKey = String(routeFilters().jobKey ?? "");

/** 内置搜索区的实时草稿值 */
const searchModel = ref<Record<string, unknown>>(routeFilters());
const quickResult = computed(() => String(searchModel.value.executeCode || "ALL"));
const preciseRange = computed(() => !searchModel.value.rangeDays && !searchModel.value.customRange
  && Number(searchModel.value.startTime) > 0 && Number(searchModel.value.endTime) > 0
  ? `${fmtMs(Number(searchModel.value.startTime))} — ${fmtMs(Number(searchModel.value.endTime))}` : "");

let pageActive = true;
let filterNavigation: Promise<void> | null = null;
let logsLoadGeneration = 0;

/** 只保存可分享的检索条件；宿主按 fullPath 重建时由同一 URL 恢复。 */
function rememberFilters(): void {
  // 提交条件即作废旧请求，不等下一轮 loader 开始才隔离迟到响应。
  logsLoadGeneration++;
  const params = searchModel.value;
  const next: Record<string, string> = {};
  for (const key of ["keyword", "jobKey", "executeCode", "triggerType", "rangeDays", "startTime", "endTime"]) {
    if (params[key] !== undefined && params[key] !== null && params[key] !== "") next[key] = String(params[key]);
  }
  if (Array.isArray(params.customRange) && params.customRange.length === 2) {
    next.fromDate = String(params.customRange[0]); next.toDate = String(params.customRange[1]);
  }
  if (JSON.stringify(Object.entries(next).sort()) !== JSON.stringify(Object.entries(route.query).sort())) {
    // ReTable 会同步调度搜索；等导航及视图更新完成，再由仍激活的实例取数。
    // fullPath 作 key 的宿主会创建新实例，旧实例不应再多发一次相同查询。
    const pending = router.replace({ path: route.path, query: next })
      .then(() => nextTick())
      .catch((error) => { if (pageActive) msgError(errText(error)); });
    filterNavigation = pending;
    void pending.then(() => { if (filterNavigation === pending) filterNavigation = null; });
  }
}
function selectQuickResult(value: string | number | boolean): void {
  searchModel.value = { ...searchModel.value, executeCode: value === "ALL" ? "" : String(value) };
  rememberFilters();
  tableRef.value?.goto(1);
}
function clearPreciseRange(): void {
  searchModel.value = { ...searchModel.value, startTime: undefined, endTime: undefined };
  rememberFilters();
  tableRef.value?.goto(1);
}

const tableRef = ref<{ reload: () => void; goto: (page?: number) => void; clearAllSelection: () => void } | null>(null);
const summary = ref<JobSummary | null>(null);
const retentionDays = ref(30);
const hitTotal = ref(0);
const exporting = ref(false);
const logsError = ref("");
const logsReady = ref(false);

/** 导出复用 @repo/ui 的 CSV 能力：这里只拼数据与列标题，编码 / BOM / 下载都交给它 */
const { exportToCsv } = useTableExport({ enabled: true });

const detailVisible = ref(false);
const detail = ref<JobLog | null>(null);

/**
 * 「查看日志」弹层：读的是这一轮执行落的完整日志文件，不是日志行里那段截断的结果说明。
 *
 * 文件日志没开（或文件已被清理）时 exists=false，弹层据此显示原因，而不是显示空白
 * ——空白会被读成「这一轮没打日志」。
 */
const logContentVisible = ref(false);
const logContentLoading = ref(false);
const logContent = ref<JobLogContent | null>(null);
const logContentJob = ref<JobLog | null>(null);

/** 台账 jobKey → 任务名称：日志表不存名称，只能拿台账列表关联 */
const jobNames = ref<Record<string, string>>({});
const taskOptions = computed<ReOption[]>(() => {
  const options: ReOption[] = Object.entries(jobNames.value).map(([jobKey, name]) => ({
    label: name === jobKey ? jobKey : `${name} · ${jobKey}`,
    value: jobKey,
  }));
  // 「查看日志」下钻带来的 jobKey 可能不在台账选项里（台账异步加载还没回来，或任务已被删），
  // 而 el-select 对「值没有匹配选项」会直接清掉选中值 —— 那样首次进入就过滤不上，
  // 明明带了 jobKey 却显示「全部任务」。这里把它并进选项，保证选中态成立。
  const selected = String(searchModel.value.jobKey || routedJobKey);
  if (selected && !options.some((item) => item.value === selected)) {
    options.unshift({ label: selected, value: selected });
  }
  return options;
});

const SEARCH = computed<ReTableSearchConfig>(() => ({
  title: "搜索日志",
  filters: [
    { key: "keyword", label: "关键字", type: "input", placeholder: "任务 / 编号 / 节点 / 说明" },
    { key: "jobKey", label: "任务", type: "select", placeholder: "全部任务", options: taskOptions.value },
    { key: "executeCode", label: "结果", type: "select", placeholder: "全部结果", options: CODE_OPTIONS },
    { key: "triggerType", label: "触发方式", type: "select", placeholder: "全部触发", options: TRIGGER_OPTIONS },
    { key: "rangeDays", label: "时间窗", type: "select", placeholder: "不限", options: RANGE_OPTIONS },
    {
      key: "customRange",
      label: "自定义区间",
      type: "daterange",
      placeholder: "开始日期",
      attrs: { style: "width: 240px" },
    },
  ],
}));

const columns = computed<ReTableColumn[]>(() => [
  { prop: "triggerTime", label: "触发时刻", width: 160, slot: "time" },
  { prop: "jobKey", label: "任务", minWidth: 190, slot: "job", showOverflowTooltip: true },
  { prop: "triggerType", label: "触发方式", width: 88, slot: "trigger", align: "center" },
  { prop: "executeCode", label: "结果", width: 88, slot: "code", align: "center" },
  { prop: "costMs", label: "耗时", width: 110, slot: "cost" },
  { prop: "message", label: "消息", minWidth: 220, slot: "msg", showOverflowTooltip: true },
  { prop: "nodeId", label: "节点", width: 120, slot: "node", showOverflowTooltip: true },
  { prop: "address", label: "运行客户端", width: 132, slot: "client", showOverflowTooltip: true },
  { prop: "action", label: "操作", maxWidth: 120, slot: "action", fixed: "right" },
]);

const kpis = computed(() => {
  const s = summary.value;
  return [
    {
      key: "hit",
      title: "当前条件命中",
      value: logsReady.value ? hitTotal.value.toLocaleString("zh-CN") : "—",
      desc: `每页 ${query.value.pageSize} 条`,
      icon: "Tickets",
      color: "var(--el-color-primary)",
    },
    {
      key: "fail",
      title: "24 小时失败",
      value: String(s?.recentFailures ?? 0),
      desc: (s?.recentFailures ?? 0) > 0 ? "点「结果=失败」定位这一批" : "暂无失败派发",
      icon: "WarningFilled",
      color: (s?.recentFailures ?? 0) > 0 ? "var(--el-color-danger)" : "var(--el-color-info)",
    },
    {
      key: "job",
      title: "台账任务",
      value: String(s?.totalJobs ?? 0),
      desc: `启用 ${s?.runningJobs ?? 0} · 未注册 ${s?.unregisteredJobs ?? 0}`,
      icon: "AlarmClock",
      color: "var(--el-color-success)",
    },
    {
      key: "node",
      title: "本节点",
      value: s?.leader ? "Leader" : "Follower",
      desc: `${s?.role ?? "—"} 角色 · 执行器 ${s?.registeredHandlers ?? 0} 个`,
      icon: "Cpu",
      color: s?.leader ? "var(--el-color-primary)" : "var(--el-color-warning)",
    },
  ];
});

/** 时间窗 → 触发时刻下界（毫秒）；-1 是「最近 1 小时」的特殊值 */
function startOfRange(days: unknown): number | undefined {
  const value = Number(days ?? "");
  if (!Number.isFinite(value) || value === 0) {
    return undefined;
  }
  if (value < 0) {
    return Date.now() - 60 * 60 * 1000;
  }
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return start.getTime() - (value - 1) * DAY_MS;
}

/** 日志行的任务名称：优先台账名，作业已删除时退回 jobKey */
function jobNameOf(row: JobLog): string {
  const key = row.jobKey ?? "";
  return jobNames.value[key] || key || "—";
}

function isFlowKey(row: JobLog): boolean {
  return row.jobKey?.startsWith(`${COLLECT_FLOW_GROUP}-`) === true;
}

/**
 * 台账 jobKey → 任务名称映射：日志表不存名称，只能拿台账列表关联。
 *
 * 台账分页拉全而不是只取一页 500：后端单页上限就是 500，台账超过 500 行时
 * 后面的任务名会从下拉与列表里凭空消失。这里按页累积，最多 LEDGER_MAX_PAGES 页
 * （单页上限的 20 倍），台账异常膨胀时不至于把日志页拖垮；中途失败保留已取到的部分。
 */
const LEDGER_PAGE_SIZE = 500;
const LEDGER_MAX_PAGES = 20;

async function loadLedger(): Promise<void> {
  const map: Record<string, string> = {};
  try {
    for (let pageNum = 1; pageNum <= LEDGER_MAX_PAGES; pageNum++) {
      const page = await pageJobs({ pageNum, pageSize: LEDGER_PAGE_SIZE });
      const rows = Array.isArray(page?.data) ? page.data : [];
      for (const job of rows) {
        if (job.jobKey) {
          map[job.jobKey] = job.jobName || job.jobKey;
        }
      }
      const total = Number(page?.total ?? 0);
      if (rows.length < LEDGER_PAGE_SIZE || pageNum * LEDGER_PAGE_SIZE >= total) {
        break;
      }
    }
  } catch {
    // 台账取不到只影响名称列与任务下拉，关键字仍能定位；已取到的部分保留
  }
  jobNames.value = map;
}

async function loadSummary(): Promise<void> {
  try {
    summary.value = await getSummary();
  } catch {
    // 概览取不到不打断日志列表
  }
}

/**
 * 解析时间范围：自定义区间优先于预设时间窗。
 *
 * 自定义区间的值是 daterange 组件的 [开始日期, 结束日期]（YYYY-MM-DD），按本地日界展开成
 * [当天 00:00:00, 结束当天 23:59:59.999] 的毫秒闭区间；未选自定义时回落到预设时间窗。
 *
 * @param params 搜索区参数
 * @returns 触发时刻的起止毫秒，未限定的一端不返回
 */
function resolveRange(params: Record<string, unknown>): { startTime?: number; endTime?: number } {
  const custom = params.customRange;
  if (Array.isArray(custom) && custom.length >= 2 && custom[0] && custom[1]) {
    const start = new Date(`${custom[0]}T00:00:00`).getTime();
    const end = new Date(`${custom[1]}T23:59:59`).getTime() + 999;
    if (Number.isFinite(start) && Number.isFinite(end)) {
      return { startTime: start, endTime: end };
    }
  }
  if (params.rangeDays) return { startTime: startOfRange(params.rangeDays) };
  const start = Number(params.startTime), end = Number(params.endTime);
  if (start > 0 && end >= start) return { startTime: start, endTime: end };
  return {};
}

async function loadLogs({ page, pageSize, params }: ReTableLoadParams): Promise<RePageResult> {
  const generation = ++logsLoadGeneration;
  try {
    while (filterNavigation) await filterNavigation;
    if (!pageActive || generation !== logsLoadGeneration) throw new Error("页面或检索条件已变化，本次查询已取消");
    const result = await pageJobLogs({
      pageNum: page,
      pageSize,
      keyword: params.keyword as string | undefined,
      jobKey: params.jobKey as string | undefined,
      executeCode: params.executeCode as string | undefined,
      triggerType: (params.triggerType as string | undefined) || undefined,
      ...resolveRange(params),
    });
    if (!pageActive || generation !== logsLoadGeneration) throw new Error("页面或检索条件已变化，本次查询已取消");
    if (!result || !Array.isArray(result.data) || !Number.isFinite(result.total) || result.total < 0) throw new Error("作业日志返回的数据格式异常");
    return { total: result.total, data: result.data as unknown as Record<string, unknown>[] };
  } catch (error) {
    if (pageActive && generation === logsLoadGeneration) logsError.value = errText(error);
    throw error;
  }
}

/** 与 ReTable 接受的最新一轮保持一致，迟到响应不能覆盖命中总数或清掉错误。 */
function onLogsLoaded(result: RePageResult): void {
  if (!pageActive) return;
  hitTotal.value = result.total;
  logsReady.value = true;
  logsError.value = "";
}

async function reloadAll(): Promise<void> {
  await Promise.all([Promise.resolve(tableRef.value?.reload()), loadSummary(), loadLedger()]);
}

/** 补发进行中的任务键：对应行按钮转圈；批量补发时用哨兵值锁住全部入口，避免连点重复派发 */
const rerunningKey = ref<string | null>(null);
const BATCH_RERUN_KEY = "__batch__";

/** 可补发的结果码：失败与被跳过（含处理器未注册、丢单补记）的行才需要再派发一次 */
const RERUNNABLE_CODES = new Set(["FAILURE", "SKIPPED"]);

/** 勾选的日志行（ReTable 跨页勾选回传） */
const selectedRows = ref<JobLog[]>([]);

/** ReTable 常驻勾选列回传 */
function onSelectionChange(rows: Record<string, unknown>[]): void {
  selectedRows.value = rows as unknown as JobLog[];
}

/** 勾选行里可补发的任务键（去重：同一任务的失败/跳过多行只补发一次） */
const rerunnableKeys = computed<string[]>(() => {
  const keys = new Set<string>();
  for (const row of selectedRows.value) {
    if (row?.jobKey && RERUNNABLE_CODES.has(String(row.executeCode ?? "").toUpperCase())) {
      keys.add(row.jobKey);
    }
  }
  return [...keys];
});

/**
 * 单行补发闭环：按日志行自带的 jobKey 立即再派发一次（trigger 不改任务启停状态），
 * 成功后刷新台账与日志列表，让新一轮执行结果直接出现在本页。
 */
async function handleRerun(row: JobLog): Promise<void> {
  if (!row.jobKey || rerunningKey.value) return;
  rerunningKey.value = row.jobKey;
  try {
    const ok = await triggerJob(row.jobKey);
    if (ok === true) {
      msgSuccess(`已重新派发：${row.jobKey}，结果以新一轮日志为准`);
      await reloadAll();
    } else {
      msgError("重新派发未被受理，请刷新核对任务后再试");
    }
  } catch (error) {
    msgError(errText(error));
  } finally {
    rerunningKey.value = null;
  }
}

/**
 * 批量补发：对勾选行中可补发的任务键逐一立即派发。
 *
 * <p>停用任务会被后端拒绝（trigger 只受理启用中的任务），逐条计入未受理并继续，
 * 不让一个键中断整批；结果按成功/未受理分别反馈，最后统一刷新本页。</p>
 */
async function handleBatchRerun(): Promise<void> {
  const keys = rerunnableKeys.value;
  if (!keys.length || rerunningKey.value) return;
  const skippedCount = selectedRows.value.length - keys.length;
  const ok = await confirmAction(
    `将对 ${keys.length} 个任务键立即补发一次（不改变任务启停状态）`
    + (skippedCount > 0 ? `；另有 ${skippedCount} 行不可补发（成功或无任务键）` : "")
    + "，继续吗？",
    "批量补发",
  );
  if (!ok) return;
  rerunningKey.value = BATCH_RERUN_KEY;
  let success = 0;
  const rejected: string[] = [];
  try {
    for (const key of keys) {
      try {
        if (await triggerJob(key) === true) {
          success++;
        } else {
          rejected.push(key);
        }
      } catch {
        rejected.push(key);
      }
    }
    if (rejected.length) {
      msgWarning(`已补发 ${success} 个，${rejected.length} 个未受理（停用任务需先启用）：${rejected.slice(0, 5).join("、")}${rejected.length > 5 ? "…" : ""}`);
    } else {
      msgSuccess(`已补发 ${success} 个任务，结果以新一轮日志为准`);
    }
    tableRef.value?.clearAllSelection();
    await reloadAll();
  } finally {
    rerunningKey.value = null;
  }
}

function showDetail(input: Record<string, unknown>): void {
  detail.value = input as unknown as JobLog;
  detailVisible.value = true;
}

/**
 * 把故障日志的正文复到剪贴板：失败排查时，正文贴到聊天 or 工单里比手动点选快。
 *
 * 没有filePath / 没读到 / 不复存在（日志已被清理）时，往剪贴板留一个短横杠，而
 * 不是往剪贴板塞空串或一行"没有日志"的说明 —— 让粘贴出来的东西永远是"正文"或"-",
 * 而不是告知文本。
 *
 * @param row 日志行
 */
async function copyLogContent(row: JobLog): Promise<void> {
  let text = "-";
  if (row.filePath) {
    try {
      const content = await readJobLogContent(row.filePath);
      if (content?.exists) {
        text = String(content.content ?? "");
      }
    } catch {
      // 读不到就是没有，不额外抛错
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    msgSuccess(text === "-" ? "该轮没有可复制的日志" : "已复制日志正文");
  } catch {
    // 非安全上下文（HTTP）或客户手动拒绝时提示，而不是静默失败
    msgError("剪切板不可用，请手动复制");
  }
}

/**
 * 打开「查看日志」弹层并拉取这一轮的完整日志正文。
 *
 * 日志行只存结果说明（截断在 4000 字符），完整正文在每次执行一个的文件里，
 * 路径由日志行的 filePath 给出。没有 filePath 说明本节点没开文件日志，
 * 不必发请求，直接给出原因更省事也更清楚。
 *
 * @param input 当前行
 */
async function showLogContent(input: Record<string, unknown>): Promise<void> {
  const row = input as unknown as JobLog;
  logContentJob.value = row;
  logContent.value = null;
  logContentVisible.value = true;
  if (!row.filePath) {
    return;
  }
  logContentLoading.value = true;
  try {
    logContent.value = await readJobLogContent(row.filePath);
  } catch (error) {
    msgError(errText(error));
  } finally {
    logContentLoading.value = false;
  }
}

async function clean(): Promise<void> {
  const days = Number(retentionDays.value) || 0;
  // 先只读预览将删除条数，让确认框给出真实数字；预览失败不拦清理，退回不带数字的原话术
  let pending: number | null = null;
  try {
    pending = await previewCleanupJobLogs(days);
  } catch {
    pending = null;
  }
  const countText = pending == null ? "" : `，共 ${pending} 条`;
  const message = days === 0
    ? `确认清空全部作业执行日志${countText}？该操作不可恢复。`
    : `确认删除 ${days} 天前的作业执行日志${countText}？`;
  if (!(await confirmAction(message, "清理作业日志"))) {
    return;
  }
  try {
    const removed = await cleanupJobLogs(days);
    msgInfo(`已清理 ${removed ?? 0} 条作业日志`);
    await reloadAll();
  } catch (error) {
    msgError(errText(error));
  }
}

/** 导出列与表头：与页面列一致，时刻转可读文本、任务列用台账名 */
const EXPORT_COLUMNS = [
  "triggerTime", "jobName", "jobKey", "triggerType", "executeCode", "costMs", "message", "nodeId", "jobNo",
];
const EXPORT_TITLES: Record<string, string> = {
  triggerTime: "触发时刻",
  jobName: "任务",
  jobKey: "任务键",
  triggerType: "触发方式",
  executeCode: "结果",
  costMs: "耗时(ms)",
  message: "消息",
  nodeId: "节点",
  jobNo: "业务编号",
};

/** 导出单页上限与最多拉取的页数：避免"导出"被理解成"把整张日志表读进浏览器" */
const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_PAGES = 50;

/**
 * 导出当前筛选条件下的全部日志为 CSV。
 *
 * 按当前搜索条件分页拉全（不受列表当前页限制），到上限仍在增长时只导出已取部分并如实说明，
 * 不做静默截断。筛选换算与列表 loader 同一套（startOfRange / jobNameOf），避免两处口径漂移。
 */
async function exportLogs(): Promise<void> {
  if (exporting.value) {
    return;
  }
  exporting.value = true;
  try {
    const params = searchModel.value;
    const range = resolveRange(params);
    const rows: JobLog[] = [];
    let truncated = false;
    for (let pageNum = 1; pageNum <= EXPORT_MAX_PAGES; pageNum++) {
      const page = await pageJobLogs({
        pageNum,
        pageSize: EXPORT_PAGE_SIZE,
        keyword: params.keyword as string | undefined,
        jobKey: params.jobKey as string | undefined,
        executeCode: params.executeCode as string | undefined,
        ...range,
      });
      const data = Array.isArray(page?.data) ? page.data : [];
      rows.push(...data);
      if (data.length < EXPORT_PAGE_SIZE) {
        break;
      }
      if (pageNum === EXPORT_MAX_PAGES && rows.length < Number(page?.total ?? 0)) {
        truncated = true;
      }
    }
    if (!rows.length) {
      msgInfo("当前条件没有可导出的日志");
      return;
    }
    const flat = rows.map(row => ({
      ...row,
      jobName: jobNameOf(row),
      triggerTime: fmtMs(row.triggerTime),
    }));
    await exportToCsv(flat, {
      filename: `job-log-${fmtMs(Date.now()).replace(/[: ]/g, "-")}`,
      columns: EXPORT_COLUMNS,
      columnTitles: EXPORT_TITLES,
    });
    msgInfo(`已导出 ${rows.length} 条日志${truncated ? `（到导出上限，仅前 ${rows.length} 条）` : ""}`);
  } catch (error) {
    msgError(errText(error));
  } finally {
    exporting.value = false;
  }
}

/**
 * keep-alive 命中后挂载只跑一次，重进页面靠激活钩子取新数据。
 *
 * 自动刷新交给 ReTable 的 autoRefresh（见模板）：定时器与开关都由它按 keep-alive
 * 激活态自己启停。页面不再自建 setInterval —— 两套定时器会各刷一遍，而且页面这套
 * 拿不到组件的激活态，停止时机必然错。
 */
let firstActivation = true;
onActivated(() => {
  pageActive = true;
  // URL 是已提交条件，保留精确时间窗与结果码；不清除下钻参数。
  searchModel.value = routeFilters();
  if (firstActivation) {
    firstActivation = false;
    void Promise.all([loadSummary(), loadLedger()]);
    return;
  }
  void reloadAll();
});
function leavePage(): void {
  pageActive = false;
  logsLoadGeneration++;
}
onDeactivated(leavePage);
onBeforeUnmount(leavePage);
</script>

<template>
  <div class="collect-page job-log ">
    <div class="collect-stats">
      <ReStatCard
        size="compact"
        v-for="item in kpis"
        :key="item.key"
        :title="item.title"
        :value="item.value"
        :desc="item.desc"
      >
        <template #icon>
          <ReIcon :name="item.icon" :size="16" :style="{ color: item.color }"/>
        </template>
      </ReStatCard>
    </div>

    <ReErrorState v-if="logsError" size="compact" title="作业日志加载失败" :description="`${logsError}；${logsReady ? '保留上次成功结果' : '尚未取得日志与总数'}`" @retry="reloadAll" />
    <div v-if="preciseRange" class="collect-hint" role="status">
      下钻时间窗：{{ preciseRange }}
      <ReButton text @click="clearPreciseRange">清除时间窗</ReButton>
    </div>

    <ReTable
      ref="tableRef"
      class="collect-card"
      table-id="collect-job-log"
      :loader="loadLogs"
      :params="query"
      :columns="columns"
      row-key="logId"
      v-model:page="query.page"
      v-model:page-size="query.pageSize"
      v-model:search-model="searchModel"
      :search="SEARCH"
      :auto-refresh="{ interval: 5000 }"
      :page-sizes="[20, 50, 100, 200]"
      empty-text="还没有派发记录，去「调度工作台」启用一个任务或手动触发一次"
      stripe
      show-selection
       @selection-change="onSelectionChange"
       @load="onLogsLoaded"
       @search="rememberFilters(); query.page !== 1 && tableRef?.goto(1)"
       @search-reset="rememberFilters(); tableRef?.goto(1)"
    >
      <template #toolbar>
        <ReSegmented :model-value="quickResult" :options="[{ label: '全部', value: 'ALL' }, { label: '失败', value: 'FAILURE' }, { label: '跳过', value: 'SKIPPED' }, { label: '成功', value: 'SUCCESS' }]" aria-label="日志结果快捷筛选" @update:model-value="selectQuickResult" />
        <span class="collect-hint">保留</span>
        <ReInputNumber v-model="retentionDays" :min="0" :max="3650"
                       style="width: 104px" aria-label="日志保留天数"/>
        <span class="collect-hint collect-hint--muted">{{ retentionDays === 0 ? "天（0=清空全部）" : "天" }}</span>
        <ReButton
          icon="Delete"
          type="danger"
          layout="square"
          tip="按保留天数清理日志"
          @click="clean"/>
        <ReButton
          icon="Download"
          layout="square"
          :loading="exporting"
          :disabled="exporting"
          tip="把当前筛选条件下的日志导出为 CSV"
          @click="exportLogs"/>
        <!-- 批量补发：勾选行里的失败/跳过任务按任务键去重后逐一立即派发 -->
        <ReButton
          icon="RefreshRight"
          type="warning"
          :loading="rerunningKey === BATCH_RERUN_KEY"
          :disabled="rerunnableKeys.length === 0 || !!rerunningKey"
          :tip="rerunnableKeys.length === 0 ? '勾选失败/跳过行后可批量补发' : `对勾选的 ${rerunnableKeys.length} 个任务键立即补发`"
          @click="handleBatchRerun">补发({{ rerunnableKeys.length }})</ReButton>
      </template>

      <!--
        可操作空态：默认的 el-empty 只能看不能做。
        执行日志由调度器在派发时写入，管理端造不出来，所以只给一个「刷新」出口，不给「新增」。
        「刷新」复用 reloadAll：它同时重取列表 / 概览 / 台账映射，正是本页一次刷新该做的事。
        empty-text 属性保留不动，它仍是 #empty 插槽 description 的回退值。
      -->
      <template #empty>
        <div class="page-empty">
          <span class="page-empty__icon"><ReIcon name="Tickets" :size="22" /></span>
          <span class="page-empty__title">还没有执行日志</span>
          <span class="page-empty__desc">作业执行日志在这里按轮次记录；启用一个任务或手动触发一次后就会写入。</span>
          <span class="page-empty__actions">
            <ReButton icon="Refresh" @click="reloadAll">刷新</ReButton>
          </span>
        </div>
      </template>

      <template #time="{ row }"><span class="collect-num">{{ fmtMs(row.triggerTime) }}</span></template>
      <template #job="{ row }">
        <span>{{ jobNameOf(row as unknown as JobLog) }}</span>
        <ReTag v-if="isFlowKey(row as unknown as JobLog)" class="collect-tag-inline"  type="primary" effect="plain">
          采集流程
        </ReTag>
      </template>
      <template #trigger="{ row }">
        <ReTag  :type="triggerTagType(row.triggerType)" effect="plain">
          {{ triggerText(row.triggerType) }}
        </ReTag>
      </template>
      <template #code="{ row }">
        <ReTag :type="statusTagType(row.executeCode)" effect="plain" dot>
          {{ statusText(row.executeCode) }}
        </ReTag>
      </template>
      <template #cost="{ row }">
        <ReTag type="info" effect="plain">
          <ReTime :value="costMs(row.costMs)" format="duration" placeholder="—" />
        </ReTag>
      </template>
      <template #msg="{ row }">
        <span class="collect-cell-ellipsis">{{ row.message || "—" }}</span>
      </template>
      <template #node="{ row }"><span class="collect-cell-mono">{{ row.nodeId || "—" }}</span></template>
      <template #client="{ row }">
        <span class="collect-cell-mono">{{ row.address || "—" }}</span>
      </template>
      <template #action="{ row }">
        <ReButton layout="square" icon="View" type="primary" tip="查看这条日志的完整字段" @click="showDetail(row)"/>
        <ReButton layout="square" icon="Document" tip="查看这一轮执行的完整日志" @click="showLogContent(row)"/>
        <!-- 复制日志正文只给故障行：要贴出的正是这半截执行体，非故障行的正文复制没有这个场景 -->
        <ReButton
          v-if="(row as unknown as JobLog).executeCode === 'FAILURE'"
          layout="square"
          icon="Copy"
          tip="复制这一轮执行的日志正文"
          @click="copyLogContent(row as unknown as JobLog)"
        />
        <!-- 失败/跳过补发：按日志行 jobKey 立即再派发一次，形成「失败/跳过 → 补发 → 看结果」闭环 -->
        <ReButton
          v-if="(row as unknown as JobLog).jobKey && RERUNNABLE_CODES.has(String((row as unknown as JobLog).executeCode ?? '').toUpperCase())"
          layout="square"
          icon="RefreshRight"
          type="warning"
          :tip="(row as unknown as JobLog).executeCode === 'SKIPPED' ? '该轮被跳过，按任务键立即补发一次' : '按该任务键立即重跑一次'"
          :loading="(row as unknown as JobLog).jobKey === rerunningKey"
          @click="handleRerun(row as unknown as JobLog)"
        />
      </template>
    </ReTable>

    <ReDialog v-model="detailVisible" title="执行日志详情" width="660px" top="8vh">
      <div v-if="detail" class="log-detail">
        <h4 class="log-detail__title">基本信息</h4>
        <div class="log-detail__grid">
          <div class="log-detail__cell">
            <span class="log-detail__label">日志号</span>
            <span class="log-detail__value collect-cell-mono">{{ detail.logId }}</span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">任务</span>
            <span class="log-detail__value">
              {{ jobNameOf(detail) }}
              <ReTag
                v-if="isFlowKey(detail)"
                class="collect-tag-inline"
                
                type="primary"
                effect="plain"
              >
                采集流程
              </ReTag>
            </span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">任务键</span>
            <span class="log-detail__value collect-cell-mono">{{ detail.jobKey || "—" }}</span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">业务编号</span>
            <span class="log-detail__value collect-cell-mono">{{ detail.jobNo || "—" }}</span>
          </div>
          <div class="log-detail__cell log-detail__cell--wide">
            <span class="log-detail__label">应用 / 节点</span>
            <span class="log-detail__value">{{ detail.app || "—" }} / {{ detail.nodeId || "—" }}</span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">触发方式</span>
            <span class="log-detail__value">{{ triggerText(detail.triggerType) }}</span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">触发时刻</span>
            <span class="log-detail__value collect-num">{{ fmtMs(detail.triggerTime) }}</span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">派发码 / 执行码</span>
            <span class="log-detail__value">
              <span class="collect-cell-mono">{{ detail.triggerCode || "—" }}</span>
              <!-- 详情里的执行码是这一屏的结论，dark 底强调保留，只补状态点统一语义 -->
              <ReTag
                class="collect-tag-inline"
                dot
                :type="statusTagType(detail.executeCode)"
                effect="dark"
              >
                {{ statusText(detail.executeCode) }}
              </ReTag>
            </span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">耗时</span>
            <span class="log-detail__value collect-num">
              <ReTime :value="costMs(detail.costMs)" format="duration" placeholder="—" />
            </span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">触发参数</span>
            <span class="log-detail__value collect-cell-mono">{{ detail.executeParam || "—" }}</span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">日志文件</span>
            <span class="log-detail__value collect-cell-mono">{{ detail.filePath || "—" }}</span>
          </div>
          <div class="log-detail__cell">
            <span class="log-detail__label">运行客户端</span>
            <span class="log-detail__value collect-cell-mono">{{ detail.address || "—" }}</span>
          </div>
        </div>

        <h4 class="log-detail__title">执行消息</h4>
        <pre class="log-detail__message">{{ detail.message || "（无执行消息）" }}</pre>
      </div>

    </ReDialog>

    <!--
      完整日志正文弹层：读的是这一轮执行落的日志文件，不是上面那段截断的结果说明。
      三种「看不到正文」的成因要分开说——没开文件日志 / 文件已被清理 / 读取中，
      统一显示空白会被读成「这一轮没打日志」。
    -->
    <ReDialog v-model="logContentVisible" title="执行日志正文" width="820px" top="6vh">
      <div class="log-content">
        <div class="log-content__meta">
          <span class="log-content__label">任务</span>
          <span class="log-content__value collect-cell-mono">{{ logContentJob?.jobKey || "—" }}</span>
        </div>
        <div class="log-content__meta">
          <span class="log-content__label">日志文件</span>
          <span class="log-content__value collect-cell-mono">
            {{ logContent?.filePath || logContentJob?.filePath || "—" }}
          </span>
        </div>
        <div v-if="logContentLoading" class="log-content__hint">正在读取日志…</div>
        <div v-else-if="!logContentJob?.filePath" class="log-content__hint">
          这一轮没有落日志文件：本节点的文件日志开关（plugin.job.log.enabled）未启用。
          启用后新产生的执行才会有完整日志正文。
        </div>
        <div v-else-if="!logContent" class="log-content__hint">日志未读取，请重新打开。</div>
        <div v-else-if="!logContent.exists" class="log-content__hint">
          日志文件不存在或本节点读不到：可能已被日志清理策略删除，或该次执行发生在文件日志启用之前。
        </div>
        <template v-else>
          <div v-if="logContent.truncated" class="log-content__hint log-content__hint--warn">
            文件超过读取上限，下面只显示尾部。
          </div>
          <pre class="log-content__body">{{ logContent.content }}</pre>
        </template>
      </div>
    </ReDialog>
  </div>
</template>

<style scoped>
/* ============ 可操作空态 ============
   .page-empty 系列的定义在 pages/system/src/styles/system-page.css，那是 system 包的
   全局 css（随宿主一次性加载）；job 包只有 scheduler.css，未收录这一组类名，
   且本页样式是 scoped 的，拿不到别的包的全局类，所以此处自带一份最小必要样式，
   取值与 system 包逐条对齐，换包不会走样。 */
.page-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 28px 16px;
  text-align: center;
}
.page-empty__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--el-radius-lg, 12px);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  color: var(--el-color-primary);
}
.page-empty__title {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--el-text-color-primary);
}
.page-empty__desc {
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.page-empty__actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}

/*
  ReTable 的卡片外壳（描边 / 圆角 / 底色 / focus-within 转主色）已由插件提供，
  见 packages/ui ReTable/shared/table-vars.css 与 ReTable.vue 的
  `.re-table` / `.re-table--separated` 规则。本页只保留一条与布局强相关的覆盖：
*/
:deep(.re-table) {
  /*
   * 不吃剩余高度：.collect-page 是 height:100% 的 flex 列，ReTable 默认 flex:1 会被
   * 压到容器高度、表体内容溢出，而页面 overflow 是 visible —— 结果就是下方数据与
   * 分页条都看不到。改成表格按内容自然撑开，由 .job-log 纵向滚动。
   */
  flex: 0 0 auto;
}
.job-log {
  overflow-y: auto;
}
/* 顶部统计卡不能跟着被压扁，固定按内容高度 */
.job-log .collect-stats {
  flex: none;
}

.log-detail {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.log-detail__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--el-text-color-primary);
}

/* 单元格之间用 1px gap + 底色当作分隔线，两个方向都均匀，不用逐格写边框 */
.log-detail__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px;
  overflow: hidden;
  background: var(--el-border-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md);
}

.log-detail__cell {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: baseline;
  gap: 12px;
  min-width: 0;
  padding: 10px 14px 10px 16px;
  background: var(--el-bg-color-overlay);
}

/* 每格左侧的主色竖条，是这套详情卡片的识别特征 */
.log-detail__cell::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--el-color-primary);
}

.log-detail__cell--wide {
  grid-column: 1 / -1;
}

.log-detail__label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.log-detail__value {
  min-width: 0;
  font-size: 13px;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
}

/*
 * 消息用反转面板：底色取主文本色、文字取页面底色，亮色下是深色控制台、暗色下自动翻成浅色，
 * 全程只用 koi 的 --el-* 变量，不引入主题外的固定色。
 */
.log-detail__message {
  margin: 0;
  padding: 14px 16px;
  max-height: 260px;
  overflow: auto;
  border-radius: var(--el-radius-md);
  background: var(--el-text-color-primary);
  color: var(--el-bg-color);
  font-family: var(--cc-font-num);
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.log-detail__footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

/* ============ 完整日志正文弹层 ============
   正文可能很长（上限 512KB），必须限高 + 自滚，否则弹层会把整页顶开。 */
.log-content__meta {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 6px;
}
.log-content__label {
  flex: none;
  width: 64px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.log-content__value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.log-content__hint {
  padding: 10px 12px;
  border-radius: var(--el-radius-md);
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.7;
}
.log-content__hint--warn {
  margin-bottom: 8px;
  color: var(--el-color-warning);
}
.log-content__body {
  margin: 8px 0 0;
  padding: 14px 16px;
  max-height: 62vh;
  overflow: auto;
  border-radius: var(--el-radius-md);
  background: var(--el-text-color-primary);
  color: var(--el-bg-color);
  font-family: var(--cc-font-num);
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* 尊重系统「减少动态效果」偏好：
   ReTable 的过渡已由插件自带的同名媒体查询处理，本页不再代管。 */
</style>
