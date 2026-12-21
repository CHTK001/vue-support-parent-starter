<!--
  调度工作台：调度中心的落地页，整页就一张任务列表。

  运行态分页（JobRuntimeVO），关键字走 ReTable 内置搜索区输入框，状态是下拉框（含「全部状态」这一档，
  选中即随下次查询生效），分发仍是纯图标按钮式直点（字段标签在上，含义不靠文字猜）。工具栏只有「新建任务」，
  刷新与自动刷新都用表格自带的能力（:auto-refresh，轮询定时器由 ReTable 持有），执行器清单在进页面与每次
  写入后自动重取，逐行的启停与操作都在「操作」列上。要看单轮派发的详情去「作业日志」页，日志清理也在那一页，
  这里不再复制一份侧栏。

  新建/编辑任务的弹层是手写的卡片式布局（模板里的 task-form 分支）：顶部三张卡片切执行类型（对象 / 脚本 / 片段），
  脚本与片段再按 SPI 枚举出的「语言」下拉细分引擎；往下按「基本信息 / 代码正文 / 调度配置 / 策略与告警」分区，
  字段集只在这一处维护；cron 用 ReCron 收口，毫秒间隔按调度类型显隐。新建与编辑共用同一套字段集——
  脚本/片段行的「任务标识」两种模式都占同一栏（新建留空、由后端生成，编辑只读回显），
  不再出现编辑比新建多一栏、两张表单长得不一样的情况。只有「编辑流程调度」另一种弹层状态
  走 ReForm schema（FLOW_FIELDS）。

  两类行的写入口不同，这里按分组分流：
  - group=collect-flow 的行是采集流程的调度镜像，改名/改 cron/删除一律走采集流程接口
    （流程表是唯一写入方，台账镜像由后端重新登记），启停与运行也回落到流程接口；
  - 其余是外部作业，走调度控制台的 /v2/scheduler/** 治理接口。

   「立即触发」经 JobOperator 命令通道投递一次立即派发，不改变启停状态；停用的任务不会被
   自动派发，所以停用行的触发按钮禁用。远程分发（dispatchMode=REMOTE）的行本机不领取：本节点不是调度中心时，
   这类行在「执行器」列打「远程」标记（带归属提示）、「下次触发」列直接写「非本机执行」，工具条上给出本机不领取的
   条数，而不是让人对着一个永远不来的时刻等。

   「下次触发」列是两行：台账里的触发时刻原样留在第一行，第二行是行内倒计时。每秒都在变的文本收在
   行内组件（FireCountdown）里各自订阅共享心跳（utils/ticker.ts，整页只跑一个定时器、订阅者归零即停），
   父组件不持有「当前时刻」——否则每次 tick 都会让整张 ReTable 重新 diff，行数一多就与表格自带的自动刷新
   叠在一起。已到点但台账还没刷新时第二行写「已到点」，不显示负数、也不把人误导成任务坏了。

   顶部状态条把 summary 里的节点身份一次说完：角色 / 是否 Leader / 节点标识 / 台账构成 / 未注册处理器 /
   在线执行器，让「本机到底会不会派发」在进页面第一眼就有答案，不必逐行翻找标记。行内「详情」回显
   /detail 的完整运行态（含脚本正文与重试/超时策略），弹层底部可直接编辑或立即触发，省去关弹层再找行；
   「复制」按行类型分流：流程行走采集的流程复制、外部任务预填新建表单，都不改变源任务。列表开启常驻勾选，
   工具条的批量启停/批量删除对勾选行逐个执行并逐行报错，任一失败不会中断整批。
-->
<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { msgError, msgInfo, msgSuccess, msgWarning, useDataSource } from "@repo/core";
import { CronExpression } from "@repo/utils";
import ReButton from "@repo/ui/re-button";
import ReCron from "@repo/ui/re-cron";
import ReDialog from "@repo/ui/re-dialog";
import ReForm from "@repo/ui/re-form";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import RePanelError from "@repo/ui/re-panel-error";
import ReSelect from "@repo/ui/re-select";
import ReSegmented from "@repo/ui/re-segmented";
import ReErrorState from "@repo/ui/re-error-state";
import ReTable from "@repo/ui/re-table";
import { useTableExport } from "@repo/ui/re-table";
import { ReProgressCell } from "@repo/ui/re-progress";
import ReTag from "@repo/ui/re-tag";
import ReTime from "@repo/ui/re-time";
import type { ReOption } from "@repo/ui/re-select";
import type { ReFormField } from "@repo/ui/re-form";
import type { RePageResult, ReTableColumn, ReTableLoadParams, ReTableSearchConfig } from "@repo/ui/re-table";
import {
  deleteJob,
  getJob,
  getSummary,
  listExecutors,
  listGlueEngines,
  pageJobs,
  saveJob,
  setJobStatus,
  triggerJob,
  dispatchOnce,
} from "../api/jobApi";
import { copyFlow, deleteFlow, getFlow, setFlowStatus, updateFlow } from "@pages/collect";
import {
  COLLECT_FLOW_GROUP,
  type JobExecutor,
  type JobRuntime,
  type JobSave,
  type JobSummary,
} from "../types/job";
import type { CollectFlow } from "@pages/collect";
import FireCountdown from "../components/FireCountdown.vue";
import FireTrail from "../components/FireTrail.vue";
import ScriptSourceField from "../components/ScriptSourceField.vue";
import JobDetailDialog from "../components/JobDetailDialog.vue";
import JobFireTimesDialog from "../components/JobFireTimesDialog.vue";
import { confirmAction, errText } from "../composables/useCollectView";
import { fmtMs } from "../utils/time";
import { resolveHostPath } from "../utils/hostPath";
import ReIcon from "@repo/ui/re-icon";
import { ReDropdown, ReDropdownMenu, ReDropdownItem } from "@repo/ui/re-kit";
import {
  ALARM_TYPE_OPTIONS,
  DEFAULT_GLUE_ENGINE,
  DISPATCH_OPTIONS,
  FORM_MSG_DURATION,
  GLUE_BEAN,
  GLUE_ENGINE_LABELS,
  GLUE_FRAGMENT_PREFIX,
  MISFIRE_OPTIONS,
  SCHEDULE_NAME,
  SCHEDULE_OPTIONS,
  SCHEDULE_TIME_HINT,
  STATUS_OPTIONS,
  TASK_TYPE_OPTIONS,
} from "../constants/jobOptions";
import {
  canPreviewFireTimes,
  engineOfGlueType,
  flowIdOf,
  glueEngineLabel,
  glueKindLabel,
  groupLabelOf,
  isFlowRow,
  isScriptJob,
  kindOfGlueType,
  scheduleText,
} from "../utils/jobFormat";

defineOptions({ name: "CollectJob" });

const router = useRouter();
const route = useRoute();

/** 分页快照：page/pageSize 由 ReTable 同步，过滤条件走内置搜索区 */
const query = ref({ page: 1, pageSize: 20 });

/** 内置搜索区的实时草稿值，ReTable 会把它并进 loader 的 params */
const searchModel = ref<Record<string, unknown>>({ keyword: "", status: "", dispatchMode: "", taskType: "SCHEDULED" });

/** 任务类型快捷分段：全部 / 调度任务 / 派发任务（默认调度任务，与服务端口径一致） */
const TASK_TYPE_FILTER_OPTIONS = [{ label: "全部类型", value: "all" }, ...TASK_TYPE_OPTIONS];
const quickTaskType = computed(() => {
  const value = String(searchModel.value.taskType ?? "");
  if (value === "SCHEDULED") {
    return "SCHEDULED";
  }
  if (value === "DISPATCH") {
    return "DISPATCH";
  }
  return "all";
});
function selectQuickTaskType(value: string | number | boolean): void {
  const next = value === "SCHEDULED" || value === "DISPATCH" ? String(value) : "";
  searchModel.value = { ...searchModel.value, taskType: next };
  tableRef.value?.goto(1);
}

const SEARCH: ReTableSearchConfig = {
  title: "搜索任务",
  showToggle: true,
  showSearchBtn: true,
  showResetBtn: true,
  filters: [
    { key: "keyword", label: "关键字", type: "input", placeholder: "任务名 / 处理器 / 编号 / 负责人" },
    {
      key: "status",
      label: "状态",
      type: "select",
      placeholder: "全部状态",
      options: STATUS_OPTIONS,
      attrs: { clearable: false },
    },
    // 分发筛选：ReTable 的搜索过滤控件已不再支持 square（分段按钮），
    // 与相邻的「状态」筛选取同一种 select 形态；DISPATCH_OPTIONS 首项即「全部分发」。
    {
      key: "dispatchMode",
      label: "分发",
      type: "select",
      placeholder: "全部分发",
      options: DISPATCH_OPTIONS,
      attrs: { clearable: false },
    },
  ],
};

const tableRef = ref<{
  reload: () => void;
  goto: (page?: number) => void;
  clearAllSelection: () => void;
  pruneSelection: (keys: string[]) => void;
} | null>(null);

const busyKey = ref("");
const saving = ref(false);
const statusOptions = [{ label: "启用", value: true }, { label: "停用", value: false }];
const quickStatus = computed(() => searchModel.value.status === 1 ? "enabled" : searchModel.value.status === 0 ? "disabled" : "all");
function selectQuickStatus(value: string | number | boolean): void {
  searchModel.value = { ...searchModel.value, status: value === "enabled" ? 1 : value === "disabled" ? 0 : "" };
  tableRef.value?.goto(1);
}

/** 导出中的占位：与台账刷新互不影响，只防连点导出多份 */
const exporting = ref(false);
/** 最近一次成功取数的总条数（导出前置判断与提示用） */
const jobsTotal = ref(0);
const { exportToCsv } = useTableExport({ enabled: true });

/**
 * 导出当前筛选的调度台账为 CSV。
 *
 * <p>台账是「哪些任务在被调度」的清单，交接、巡检、比对时必须能带走。
 * 列与列表同口径，但状态 / 调度 / 分发都换成可读文本；按当前筛选分页拉全，
 * 上限与其它表格一致（纯前端导出，超过上限提示缩小范围）。</p>
 */
async function exportJobs(): Promise<void> {
  if (exporting.value) {
    return;
  }
  if (!jobsTotal.value) {
    msgInfo("当前筛选下没有可导出的调度任务");
    return;
  }
  const CAP = 5000;
  if (jobsTotal.value > CAP) {
    msgWarning(`当前筛选共 ${jobsTotal.value} 条，超过前端导出上限 ${CAP} 条，请用关键字 / 状态缩小范围`);
    return;
  }
  exporting.value = true;
  try {
    const rows: JobRuntime[] = [];
    const pageSize = 200;
    for (let pageNo = 1; rows.length < jobsTotal.value; pageNo += 1) {
      const pageResult = await pageJobs({
        pageNum: pageNo,
        pageSize,
        keyword: searchModel.value.keyword as string | undefined,
        status: (searchModel.value.status === "" ? undefined : searchModel.value.status) as number | undefined,
        dispatchMode: (searchModel.value.dispatchMode === "" ? undefined : searchModel.value.dispatchMode) as string | undefined,
        taskType: (searchModel.value.taskType === "" ? undefined : searchModel.value.taskType) as string | undefined,
      });
      const batch = Array.isArray(pageResult?.data) ? pageResult.data : [];
      rows.push(...batch);
      if (!batch.length) {
        break;
      }
    }
    await exportToCsv(rows.map(row => ({
      任务名: row.jobName || row.jobKey,
      任务键: row.jobKey,
      分组: groupLabelOf(row),
      调度: scheduleText(row),
      执行类型: glueKindLabel(row),
      引擎: glueEngineLabel(engineOfGlueType(row.glueType)),
      状态: row.enabled ? "启用" : "停用",
      分发: row.dispatchMode === "REMOTE" ? "远程" : "本地",
      下次触发: row.nextFireTime ? new Date(Number(row.nextFireTime)).toLocaleString("zh-CN") : "",
      最近触发: row.lastFireTime ? new Date(Number(row.lastFireTime)).toLocaleString("zh-CN") : "",
      负责人: row.author || "",
      失败重试: row.failRetry ?? "",
      超时秒: row.executeTimeout ?? "",
    })), {
      filename: `调度台账_${Date.now()}`,
    });
    msgSuccess(`已导出 ${rows.length} 条调度任务`);
  } catch (error) {
    msgError(errText(error));
  } finally {
    exporting.value = false;
  }
}

/** 取数状态与表格数据分开：失败不代表空台账，刷新失败时继续展示上次成功结果。 */
const jobsLoading = ref(true);
const jobsError = ref("");const jobsLastLoadedAt = ref<number | null>(null);
let jobsLoadGeneration = 0;

/** 两个自取数的弹层组件：详情自己拉 /detail，预览自己算 cron 后续时间 */
const detailRef = ref<InstanceType<typeof JobDetailDialog> | null>(null);
const fireTimesRef = ref<InstanceType<typeof JobFireTimesDialog> | null>(null);

/** 当前勾选行（跨页，由 ReTable 常驻勾选列回传），批量启停与批量删除的输入 */
const selectedRows = ref<JobRuntime[]>([]);
const selectedCount = computed(() => selectedRows.value.length);

/** 本节点已注册执行器清单（@Job 扫描 + 三方注入），表单选项与「未注册」标记都以此为准 */
const executorResource = useDataSource<JobExecutor[]>(async () => {
  const value = await listExecutors();
  if (!Array.isArray(value)) throw new Error("处理器清单返回的数据格式异常");
  return value;
});
const summaryResource = useDataSource<JobSummary>(async () => {
  const value = await getSummary();
  if (!value || typeof value !== "object") throw new Error("调度概览返回的数据格式异常");
  return value;
});
const executors = computed(() => executorResource.data.value ?? []);
const executorLoading = executorResource.loading;
const executorError = computed(() => executorResource.error.value ? errText(executorResource.error.value) : "");
const executorReady = computed(() => executorResource.data.value !== null && !executorResource.error.value);
const summaryError = computed(() => summaryResource.error.value ? errText(summaryResource.error.value) : "");
const registeredNames = computed(() => new Set(executors.value.map(item => item.name)));
const executorOptions = computed<ReOption[]>(() =>
  executors.value.map(item => ({
    label: `[${executorSourceLabel(item.source)}] ${item.name}${item.desc ? ` · ${item.desc}` : ""}`,
    value: item.name,
  })),
);

/** 执行器来源标签：远端上报说明本节点没有该处理器，任务由执行器节点执行 */
function executorSourceLabel(source: JobExecutor["source"]): string {
  if (source === "REMOTE") {
    return "执行器";
  }
  return source === "INJECTED" ? "注入" : "@Job";
}

/** 任务选择器的卡片数据：卡片模式展示来源与描述，并用 tag 明确标记「本机 / 远程」 */
const executorCardOptions = computed<ReOption[]>(() =>
  executors.value.map(item => {
    const remote = item.source === "REMOTE";
    return {
      value: item.name,
      label: item.name,
      description: `${executorSourceLabel(item.source)}${item.desc ? ` · ${item.desc}` : ""}`,
      group: remote ? "在线执行器（远程）" : "本节点",
      tag: remote ? "远程" : "本机",
      tagColor: remote
        ? "var(--el-color-warning-light-8)"
        : "var(--el-color-primary-light-8)",
    };
  }),
);

/** 可用脚本引擎（SPI 运行时枚举）：驱动「语言」下拉，装了新引擎自动出现 */
const glueResource = useDataSource<string[]>(async () => {
  const listed = await listGlueEngines();
  if (!Array.isArray(listed)) throw new Error("脚本引擎清单返回的数据格式异常");
  return [...new Set(listed.map(name => String(name ?? "")).filter(Boolean).map(name => name.toLowerCase()))];
});
const glueEngines = computed(() => glueResource.data.value ?? []);
const glueLoading = glueResource.loading;
const glueError = computed(() => glueResource.error.value ? errText(glueResource.error.value) : "");
const glueReady = computed(() => glueResource.data.value !== null && !glueResource.error.value);
/** 用户上次选过的语言：切「脚本 / 片段」时保持不变，首次默认 groovy */
const lastGlueEngine = ref(DEFAULT_GLUE_ENGINE);

/** 语言下拉选项：label 映射到 Java / Groovy，未收录的引擎名原样展示 */
const glueEngineOptions = computed<ReOption[]>(() =>
  glueEngines.value.map(engine => ({ label: GLUE_ENGINE_LABELS[engine] ?? engine, value: engine })),
);

/** 引擎可用性只认运行时枚举；失败时保留草稿与上次结果，不假设安装了某种语言。 */
async function loadGlueEngines(): Promise<void> {
  if (!glueLoading.value) await glueResource.reload();
}
watch(glueEngines, engines => {
  if (engines.length && !engines.includes(lastGlueEngine.value)) lastGlueEngine.value = engines[0]!;
});

const columns = computed<ReTableColumn[]>(() => [
  { prop: "jobName", label: "任务名", minWidth: 80, slot: "name", showOverflowTooltip: true },
  { prop: "scheduleType", label: "调度表达式", width: 186, slot: "schedule" },
  { prop: "taskType", label: "任务类型", width: 92, slot: "taskType", align: "center" },
  /* 执行类型：任务（Bean）/ 脚本（GLUE_<引擎>）/ 片段，让「这行到底靠什么执行」在列表里可见，
     不必点开详情。Bean 行不要走 glueKindLabel（它只描述脚本/片段，会把 Bean 也写成「脚本」）。 */
  { prop: "execKind", label: "执行类型", width: 132, slot: "execKind" },
  { prop: "jobKey", label: "执行器", minWidth: 60, slot: "executor", showOverflowTooltip: true },
  { prop: "enabled", label: "状态开关", width: 132, slot: "status", align: "center" },
  /* 进度：最近一次执行完成度（成功 100% / 失败中断 / 跳过 50% / 未执行「—」）。
     放在左侧默认可见区——右侧固定「操作」列会遮住表格最右的非固定列，进度列若靠右则悬停不到。 */
  { prop: "progress", label: "进度", width: 148, slot: "progress" },
  { prop: "nextFireTime", label: "下次触发", width: 180, slot: "next" },
  /* 触发轨迹：左过去、右未来各 N 个点，一眼看出这条 cron 是「刚跑过」还是「很久不动」。
     与「下次触发」列分工——那一列回答「还有多久」，这一列回答「节奏长什么样」。 */
  { prop: "fireTrail", label: "触发轨迹", width: 172, slot: "trail" },
  { prop: "lastFireTime", label: "最近触发", width: 180, slot: "last" },
  { prop: "author", label: "负责人", width: 74, slot: "author" },
  /* 操作列：4 个常用方形按钮 + 1 个「更多」下拉触发器，小档按钮 28px + 间距 8px，
     4×28 + 3×8（按钮间）+ 30（更多，含自身 8px 间距）= 182px；cell 左右各 12px padding
     包在 180px 宽里放不下第 5 项，列宽 210 刚好容下。 */
  { prop: "action", label: "操作", width: 210, slot: "action", fixed: "right" },
]);


/** 注册表里没有同名处理器 = 这一轮派发必然记处理器未注册；本机不领取的远程行与脚本任务除外 */
function executorMissing(job: JobRuntime): boolean {
  return executorReady.value && (job.dispatchMode !== "REMOTE" || summaryResource.data.value !== null && !summaryResource.error.value)
    && Boolean(job.jobKey) && !isScriptJob(job)
    && !registeredNames.value.has(job.jobKey) && !remoteIdleFor(job);
}

/** 本节点运行态：概览接口一次给全（执行器清单 + 本机不领取的远程任务数），写入后随列表一起回读 */
const summary = summaryResource.data;

async function loadExecutors(): Promise<void> {
  await Promise.all([retryExecutors(), retrySummary()]);
}
async function retryExecutors(): Promise<void> {
  if (!executorLoading.value) await executorResource.reload();
}
async function retrySummary(): Promise<void> {
  if (!summaryResource.loading.value) await summaryResource.reload();
}

/** 远程行的归属：本机不是调度中心时，启用的远程任务在这里既不领取也不下发，只会静默不出日志 */
const remoteIdleHere = computed(() => summaryError.value ? 0 : summary.value?.unclaimedRemoteJobs ?? 0);
const remoteOwnedByMe = computed(() => summary.value?.remoteDispatchOwnedByMe === true);
const remoteTagTip = computed(() => (!summary.value || summaryResource.error.value
  ? "远程分发：调度节点归属暂未取得，请重试读取调度概览"
  : remoteOwnedByMe.value
  ? "远程分发：本节点作为调度中心把它下发给连接的执行器节点"
  : "远程分发：本机不领取也不下发，这一行只在调度中心节点上跑；要让本机执行请把分发改成本地"));

/** 单行是否在本机根本不会跑：启用的远程行 + 本节点不是下发方 */
function remoteIdleFor(job: JobRuntime): boolean {
  return summary.value !== null && !summaryResource.error.value
    && job.dispatchMode === "REMOTE" && job.enabled === true && !remoteOwnedByMe.value;
}

async function loadJobs({ page, pageSize, params }: ReTableLoadParams): Promise<RePageResult> {
  const generation = ++jobsLoadGeneration;
  jobsLoading.value = true;
  try {
    const result = await pageJobs({
      pageNum: page,
      pageSize,
      keyword: params.keyword as string | undefined,
      // 按钮式筛选的「全部」是空串占位，过筛等价于不带该条件
      status: (params.status === "" ? undefined : params.status) as number | undefined,
      dispatchMode: (params.dispatchMode === "" ? undefined : params.dispatchMode) as string | undefined,
      // 任务类型默认只看调度任务（服务端过滤，保证分页 total 与筛选一致）
      taskType: (params.taskType === "" ? undefined : params.taskType) as string | undefined,
    });
    if (!result || !Array.isArray(result.data) || !Number.isFinite(result.total) || result.total < 0) {
      throw new Error("调度作业返回的数据格式异常，请重试");
    }
    // 启用优先：同一页内后端激活的行排在前面，停用行靠后，方便一眼看到当前可跑的作业
    const rows = [...result.data].sort((a, b) => Number(b.enabled === true) - Number(a.enabled === true));
    jobsTotal.value = result.total;
    return { total: result.total, data: rows as unknown as Record<string, unknown>[] };
  } catch (error) {
    if (generation === jobsLoadGeneration) {
      jobsError.value = errText(error);
      jobsLoading.value = false;
    }
    // 让 ReTable 上报失败并保留上一份行数据与总数，不能返回伪造的空分页。
    throw error;
  }
}

/** ReTable 接受最新响应并写入总数后才记成功，避免首屏先露出默认的 0 条。 */
function onJobsLoaded(): void {
  jobsError.value = "";
  jobsLastLoadedAt.value = Date.now();
  jobsLoading.value = false;
  void loadExecutors();
}

/** 行状态类：停用行灰底；启用且最近一次执行失败时红底（最近执行结果由后端 /page 批量回填） */
function jobRowClassName(row: Record<string, unknown>, _rowIndex: number): string {
  const job = row as unknown as JobRuntime;
  if (job.enabled !== true) {
    return "job-row job-row--disabled";
  }
  // 优先用后端回填的最近一次执行结果码；旧字段 lastStatus/executeCode 仅作兼容回退
  const status = String(job.lastExecuteCode ?? row.lastStatus ?? row.executeCode ?? "").toUpperCase();
  if (status === "FAILED" || status === "FAILURE") {
    return "job-row job-row--failed";
  }
  return "job-row";
}

/** 最近一次执行结果码 → 可读文案（空表示从未执行） */
function executeCodeText(code: string | null | undefined): string {
  const c = String(code ?? "").toUpperCase();
  if (c === "SUCCESS") return "成功";
  if (c === "FAILURE" || c === "FAILED") return "失败";
  if (c === "SKIPPED") return "跳过";
  return "未执行";
}

/**
 * 「进度」列：按最近一次执行完成度给值。
 *
 * 调度任务没有百分比进度，能回答「这一行最跑到哪儿」的只有后端回填的最近一次执行结果码：
 * 成功=100%、失败=中断(0%)、跳过=未真正执行(50%)、无记录=null（渲染「—」而不是 0%，避免被读成刚开始）。
 */
function progressOf(row: JobRuntime): { progress: number | null; status: "success" | "failed" | "pending"; label: string } {
  const c = String(row.lastExecuteCode ?? "").toUpperCase();
  if (c === "SUCCESS") return { progress: 1, status: "success", label: "成功" };
  if (c === "FAILURE" || c === "FAILED") return { progress: 0, status: "failed", label: "失败" };
  if (c === "SKIPPED") return { progress: 0.5, status: "pending", label: "跳过" };
  return { progress: null, status: "pending", label: "—" };
}

/** 「进度」悬浮明细：最近执行 / 上下次触发 / 重试与超时 / 告警目标 */
function progressDetails(row: JobRuntime): Array<{ label: string; value: string }> {
  const alarm = row.alarmEmail
    ? `${row.alarmType === "WEBHOOK" ? "Webhook" : "邮箱"} · ${row.alarmEmail}`
    : "未配置";
  return [
    { label: "最近执行", value: row.lastExecuteTime ? fmtMs(row.lastExecuteTime) : "" },
    { label: "执行结果", value: executeCodeText(row.lastExecuteCode) },
    { label: "上次触发", value: row.lastFireTime ? fmtMs(row.lastFireTime) : "" },
    { label: "下次触发", value: row.enabled === true && row.nextFireTime ? fmtMs(row.nextFireTime) : "不参与调度" },
    { label: "失败重试", value: `${row.failRetry ?? 0} 次 · 间隔 ${row.retryInterval ?? 0}s` },
    { label: "执行超时", value: row.executeTimeout ? `${row.executeTimeout}s` : "不限" },
    { label: "失败告警", value: alarm },
  ];
}

/** 列表重取：调度是后台线程在动，改完配置要立刻回读才能看到下一拍的口径 */
function reloadJobs(): void {  tableRef.value?.reload();
}

/** ReTable 常驻勾选列回传的跨页选中行 */
function onSelectionChange(rows: Record<string, unknown>[]): void {
  selectedRows.value = rows as unknown as JobRuntime[];
}

/** 清空勾选：批量动作收尾与用户手动清空共用 */
function clearSelection(): void {
  tableRef.value?.clearAllSelection();
}

/** 带着筛选条件的空列表和「台账真的没任务」不是一回事，空态文案要分开说 */
const filteredEmpty = computed<boolean>(() => {
  const m = searchModel.value;
  const picked = (v: unknown) => v !== undefined && v !== null && v !== "";
  return picked(m.keyword) || picked(m.status) || picked(m.dispatchMode);
});

const jobsEmptyState = computed(() => {
  if (jobsLoading.value) {
    return { title: "正在加载调度作业", description: "正在读取任务与总数，请稍候。", icon: "Refresh" };
  }
  if (jobsError.value) {
    return {
      title: "调度作业加载失败",
      description: jobsLastLoadedAt.value
        ? "当前保留上次成功加载的结果，本次任务与总数尚未更新。"
        : "尚未获取任务与总数，请重试。",
      icon: "Warning",
    };
  }
  return {
    title: filteredEmpty.value ? "没有符合当前条件的任务" : "还没有调度作业",
    description: filteredEmpty.value
      ? "换个关键字或状态，或点搜索区的「重置」看全部。"
      : "调度作业由调度中心按 cron 派发；新建一个任务，或在流程设计页给流程配 cron 后会出现在这里。",
    icon: "AlarmClock",
  };
});

/** 一次只让一行在飞，避免连点把台账状态打乱 */
async function withRow(job: JobRuntime, action: () => Promise<unknown>): Promise<void> {
  if (busyKey.value) {
    return;
  }
  busyKey.value = job.jobKey;
  try {
    await action();
    reloadJobs();
  } catch (error) {
    msgError(errText(error));
  } finally {
    busyKey.value = "";
  }
}

async function toggle(job: JobRuntime, enabled: boolean): Promise<void> {
  if (busyKey.value || enabled === job.enabled) return;
  if (!enabled && !(await confirmAction(`确认停用「${job.jobName || job.jobKey}」的自动调度？已派发的执行不会因此取消。`, "停用调度"))) return;
  await withRow(job, async () => {
    if (isFlowRow(job)) {
      const flowId = flowIdOf(job);
      if (!flowId) {
        throw new Error("台账行缺少流程 ID，请去流程设计页重新保存该流程");
      }
      await setFlowStatus(flowId, enabled ? 1 : 0);
    } else {
      if (await setJobStatus(job.jobKey, enabled) !== true) throw new Error("调度状态变更未被受理");
    }
    msgSuccess(enabled ? "已启用调度" : "已停止调度");
  });
}

async function runNow(job: JobRuntime): Promise<void> {
  await withRow(job, async () => {
    // 两类任务都只走调度派发：直接调采集接口会让这一跑在台账和作业日志里查无此事
    // 接口只回布尔，本次耗时由前端实测（发起 → 返回的往返），让「点了没反应」有感知
    const started = performance.now();
    if (await triggerJob(job.jobKey) !== true) throw new Error("立即触发未被受理，请刷新核对任务后再试");
    const costMs = Math.max(1, Math.round(performance.now() - started));
    const verb = isFlowRow(job) ? "已请求立即运行，等待调度派发" : "已请求立即触发，等待调度器下一轮派发";
    msgInfo(`${verb} · 接口耗时 ${costMs} ms`);
  });
}

async function remove(job: JobRuntime): Promise<void> {
  if (isFlowRow(job)) {
    const flowId = flowIdOf(job);
    if (!flowId) {
      msgError("台账行缺少流程 ID，请到流程设计页删除该流程");
      return;
    }
    if (
      !(await confirmAction(
        `确认删除流程「${job.jobName ?? job.jobKey}」？流程定义、采集结果与它的调度台账行一并删除。`,
        "删除采集流程",
      ))
    ) {
      return;
    }
    await withRow(job, async () => {
      await deleteFlow(flowId);
      msgSuccess("流程及其调度台账已删除");
      await loadExecutors();
    });
    return;
  }
  if (!(await confirmAction(`确认删除任务 ${job.jobName ?? job.jobKey}？删除后不再自动调度。`, "删除任务"))) {
    return;
  }
  await withRow(job, async () => {
    if (await deleteJob(job.jobKey) !== true) throw new Error("删除未被受理，请刷新核对任务后再试");
    msgSuccess("任务已删除");
  });
  await loadExecutors();
}

type BatchAction = "enable" | "disable" | "remove";
const batchLabels: Record<BatchAction, string> = { enable: "启用", disable: "停用", remove: "删除" };
const batchResult = ref<{ action: BatchAction; total: number; success: number; failures: { job: JobRuntime; message: string }[] } | null>(null);
const batchProgress = ref({ done: 0, total: 0 });

/** 三个工作槽共享队列；流程写入口保持分流，只重试明确失败的任务。 */
async function executeBatch(action: BatchAction, input: JobRuntime[]): Promise<void> {
  if (busyKey.value || !input.length) return;
  const rows = [...new Map(input.map(job => [job.jobKey, job])).values()];
  const result = { action, total: rows.length, success: 0, failures: [] as { job: JobRuntime; message: string }[] };
  busyKey.value = "__batch__";
  batchResult.value = null;
  batchProgress.value = { done: 0, total: rows.length };
  let cursor = 0;
  const worker = async () => {
    while (cursor < rows.length) {
      const job = rows[cursor++]!;
      try {
        if (isFlowRow(job)) {
          const id = flowIdOf(job);
          if (!id) throw new Error("缺少流程 ID，请到流程设计页核对");
          if (action === "remove") await deleteFlow(id);
          else await setFlowStatus(id, action === "enable" ? 1 : 0);
        } else {
          const accepted = action === "remove" ? await deleteJob(job.jobKey) : await setJobStatus(job.jobKey, action === "enable");
          if (accepted !== true) throw new Error("服务端未受理本次操作，请刷新核对后再试");
        }
        result.success++;
      } catch (error) {
        result.failures.push({ job, message: errText(error) });
      } finally {
        batchProgress.value.done++;
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(3, rows.length) }, worker));
    batchResult.value = result;
    tableRef.value?.pruneSelection(result.failures.map(item => item.job.jobKey));
    const text = `批量${batchLabels[action]}：成功 ${result.success} 项，失败 ${result.failures.length} 项`;
    if (result.failures.length) (result.success ? msgWarning : msgError)(text);
    else msgSuccess(text);
    reloadJobs();
    await loadExecutors();
  } finally {
    busyKey.value = "";
  }
}

/** 停用与删除均在发送任何写请求之前确认。 */
async function batchToggle(enabled: boolean): Promise<void> {
  const rows = [...selectedRows.value];
  if (!rows.length || busyKey.value) return;
  if (!enabled && !(await confirmAction(`确认停用选中的 ${rows.length} 个任务？已派发的执行不会因此取消。`, "批量停用"))) return;
  await executeBatch(enabled ? "enable" : "disable", rows);
}

/**
 * 批量删除：流程行删除流程定义与调度镜像，外部行删除台账行。确认文案按两类构成分别说明，
 * 逐行执行并逐行报错。
 */
async function batchRemove(): Promise<void> {
  const rows = [...selectedRows.value];
  if (!rows.length || busyKey.value) {
    return;
  }
  const flowCount = rows.filter(isFlowRow).length;
  const otherCount = rows.length - flowCount;
  const parts: string[] = [];
  if (flowCount) {
    parts.push(`${flowCount} 个采集流程（定义、结果与调度台账一并删除）`);
  }
  if (otherCount) {
    parts.push(`${otherCount} 个外部任务`);
  }
  if (!(await confirmAction(`确认删除勾选的 ${rows.length} 个任务？含 ${parts.join("、")}。`, "批量删除"))) {
    return;
  }
  await executeBatch("remove", rows);
}

async function retryBatch(): Promise<void> {
  const result = batchResult.value;
  if (!result || busyKey.value) return;
  if (result.action !== "enable" && !(await confirmAction(`确认仅重试 ${result.failures.length} 个${batchLabels[result.action]}失败项？`, "重试失败项"))) return;
  await executeBatch(result.action, result.failures.map(item => item.job));
}


/**
 * 跳到作业日志页并按该任务预筛。
 *
 * 列表行的「更多 → 查看日志」与详情弹层底部的「查看日志」共用这一条动线：
 * 两处各写一份跳转参数，日后只改其一会让入口行为分叉。
 *
 * @param job 台账行
 */
function openLogs(job: JobRuntime): void {
  if (!job?.jobKey) {
    return;
  }
  // 本宿主口径可能是 /collect/job-log（采集）或 /job/log（系统管理），按路由表择一
  void router.push({ path: resolveHostPath(router, "/collect/job-log"), query: { jobKey: job.jobKey } });
}

/** 复制：流程行走采集的流程复制（副本默认停用），外部任务预填新建表单（含脚本正文与策略） */
async function copy(job: JobRuntime): Promise<void> {
  if (isFlowRow(job)) {
    const flowId = flowIdOf(job);
    if (!flowId) {
      msgError("台账行缺少流程 ID，请到流程设计页复制该流程");
      return;
    }
    await withRow(job, async () => {
      await copyFlow(flowId);
      await loadExecutors();
      msgSuccess("流程已复制为副本（默认停用），到流程设计页可继续编辑");
    });
    return;
  }
  openEdit(job);
  formMode.value = "create";
  form.jobKey = "";
  form.originJobKey = "";
  form.version = 0;
  form.jobName = `${job.jobName || job.jobKey}-副本`;
  form.enabled = false;
  cronBroken.value = false;
  clearFormValidate();
}

const formVisible = ref(false);
const formMode = ref<"create" | "edit" | "flow">("create");
const taskType = ref<"SCHEDULED" | "DISPATCH">("SCHEDULED");
const cronBroken = ref(false);
const form = reactive<JobSave & {
  flowId: number;
  flowName: string;
  flowCron: string;
  flowRemark: string;
  flowDsl: CollectFlow["dsl"] | null;
  flowCategoryId: number;
  flowCode: string;
  flowConcurrency: number;
  flowThreadCount: number;
}>({
  jobKey: "",
  originJobKey: "",
  version: 0,
  jobName: "",
  group: "",
  dispatchMode: "LOCAL",
  remoteExecutorAddress: "",
  scheduleType: "CRON",
  scheduleTime: "",
  executeParam: "",
  author: "",
  failRetry: 0,
  retryInterval: 0,
  executeTimeout: 0,
  misfireStrategy: "DO_NOTHING",
  glueType: GLUE_BEAN,
  glueSource: "",
  retryCallbackBean: "",
  exceptionCallbackBean: "",
  alarmEmail: "",
  alarmType: "",
  enabled: false,
  desc: "",
  flowId: 0,
  flowName: "",
  flowCron: "",
  flowRemark: "",
  flowDsl: null,
  flowCategoryId: 0,
  flowCode: "",
  flowConcurrency: 0,
  flowThreadCount: 0,
});

/**
 * 手写卡片表单的字段错误：key 与模板里的 data-field 一一对应。
 *
 * 新建/编辑任务的表单不是 el-form（没有 rules 可挂），必填只能自己算：
 * 提交时逐项判定写进这里，失败项在字段下面留一行红字，并把视图滚到第一处。
 * 只弹 toast 的问题是它会自己消失，用户回头就不知道是哪一项没填——
 * 「调度类型选了 CRON 却没填 cron」正是这样被漏掉的。
 */
const formErrors = reactive<Record<string, string>>({});

/** 卡片表单根节点：校验失败时在里面按 data-field 找到第一处错误并滚过去 */
const taskFormRef = ref<HTMLElement | null>(null);

/** 清掉全部字段错误（弹层重开 / 切换执行类型时用） */
function clearFieldErrors(): void {
  Object.keys(formErrors).forEach((key) => delete formErrors[key]);
}

/** 把视图滚到第一处错误：红字可能在视口外，用户只会看到 toast 自己消失 */
function scrollToFirstError(): void {
  void nextTick(() => {
    const key = Object.keys(formErrors)[0];
    if (!key) {
      return;
    }
    taskFormRef.value
      ?.querySelector(`[data-field="${key}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}

/** 用户一动调度类型或调度配置就撤掉红字，避免「已经改了还标红」 */
watch([() => form.scheduleType, () => form.scheduleTime], () => {
  delete formErrors.scheduleTime;
});

/** 其余必填项同理：改了就撤掉自己的红字，不牵连别的字段 */
watch(() => form.jobKey, () => {
  delete formErrors.jobKey;
});
watch(() => form.jobName, () => {
  delete formErrors.jobName;
});
watch(() => form.glueSource, () => {
  delete formErrors.glueSource;
});
watch([() => form.alarmEmail, () => form.alarmType], () => {
  delete formErrors.alarmEmail;
});

/**
 * 告警目标多选面板：ReSelect 的 v-model 是数组（新标签列表），存库仍用逗号字符串，
 * 打开弹层/收派前手动转一次，计算与校验都不依赖计算属性间接触发时机。
 */
const alarmEmails = ref<string[]>([]);

/** 标签面板一改动，自己的红字就先撤掉，不让报错态贴在后面 */
watch(alarmEmails, () => {
  delete formErrors.alarmEmail;
});

const isScriptForm = computed(() => Boolean(form.glueType) && form.glueType !== GLUE_BEAN);

/**
 * 形态派生：以 form.glueType 为唯一真源。
 * BEAN → bean；以 GLUE_ 开头 → fragment；其余非空值 → script。
 */
const taskKind = computed<"bean" | "script" | "fragment">(() => kindOfGlueType(form.glueType));

/** 当前引擎名：片段去掉 GLUE_ 前缀，脚本原样；对象为空串 */
const glueEngine = computed(() => engineOfGlueType(form.glueType));

/**
 * ScriptSourceField 的 lang：引擎归一成 java / groovy，未知引擎原样返回字符串
 * （模板按 groovy 兜底）；对象类型落到记住的语言，仅作兜底取值。
 */
const glueLang = computed<string>(() => glueEngine.value || lastGlueEngine.value || DEFAULT_GLUE_ENGINE);

/**
 * 语言下拉的当前值；设置了就按当前形态回写 glueType（片段继续片段、脚本继续脚本）。
 * 类型放宽到 ReSelect 的 model 联合类型，保证组件 v-model 赋值不报类型错。
 */
const glueEngineModel = computed<string | number | (string | number)[] | null>({
  get: () => glueEngine.value || lastGlueEngine.value,
  set: (value) => {
    const engine = typeof value === "string" ? value : "";
    if (engine) {
      setGlueEngine(engine);
    }
  },
});

/** 正文区标题：形态 + 语言；脚本写完整文件、片段写方法体 */
const glueSourceTitle = computed(() => {
  const label = glueEngineLabel(glueLang.value);
  return taskKind.value === "fragment"
    ? `${label} 片段${label === "Java" ? "（方法体）" : ""}`
    : `${label} 脚本（${label === "Java" ? "完整类" : "完整文件"}）`;
});

/** 正文区占位：脚本与片段的写法要求不同，提示必须分开说 */
const glueSourcePlaceholder = computed(() => {
  if (glueLang.value === "kotlin") {
    return taskKind.value === "fragment"
      ? "点击编辑 Kotlin 脚本正文：写 .kts 顶层语句，执行参数在 args[0]，标准输出即结果"
      : "点击编辑完整 Kotlin 脚本（.kts）：整份由 kotlinc -script 运行，标准输出即结果";
  }
  if (glueLang.value === "python") {
    return taskKind.value === "fragment"
      ? "点击编辑 Python 片段：只写语句或 execute(ctx) / main(ctx) 入口，返回值即结果"
      : "点击编辑完整 Python 脚本：可 import、定义函数与类，入口为 execute(ctx) / main(ctx)";
  }
  if (taskKind.value === "fragment") {
    return glueLang.value === "java"
      ? "点击编辑：只写 @Job 方法的方法体（不要写 package / class / import / @Job），后端会合成完整类"
      : "点击编辑：只写 @Job 方法的方法体（Groovy 裸语句），入口与类名由后端合成";
  }
  return glueLang.value === "java"
    ? "点击编辑完整 Java 类源码：package / class / @Job 入口方法都自己写，保存时后端预编译校验"
    : "点击编辑完整 Groovy 脚本文件，保存时后端预编译校验";
});

/**
 * 片段正文长度上限：与台账列 sys_job_glue_source 同宽。
 *
 * DDL（V1.0__init_all_job.sql）把「大文本统一 VARCHAR(4000)」列为跨库兼容约束
 * （Oracle VARCHAR2 上限），是刻意设计，不能为了塞长脚本去放宽——三库会失配。
 * 所以上限取 4000，前后端一致，超限在提交前就被拦下，不会等到存库才报 500。
 */
const GLUE_SOURCE_LIMIT = 4000;
const glueSourceDesc = computed(() => {
  const length = String(form.glueSource ?? "").length;
  if (length <= GLUE_SOURCE_LIMIT) {
    return `正文变更自动递增版本并刷新执行器缓存；当前 ${length} / ${GLUE_SOURCE_LIMIT} 字符`;
  }
  return `当前 ${length} 字符，已超上限 ${GLUE_SOURCE_LIMIT}，保存会被拒绝——请精简正文`;
});

/**
 * 应用执行类型（形态 + 引擎）到表单，并在落库值真的变化时清空正文。
 *
 * 类型或语言一变，原正文就一定不合法（Groovy 正文当 Java 源码编译必然失败，反之亦然），
 * 所以顺手清空；不清的话用户会对着上一段正文反复踩编译错。
 *
 * @param kind   目标形态：bean / script / fragment
 * @param engine 目标引擎名（对象形态忽略）
 */
function applyGlueType(kind: "bean" | "script" | "fragment", engine: string): void {
  const next = kind === "bean"
    ? GLUE_BEAN
    : kind === "fragment"
      ? GLUE_FRAGMENT_PREFIX + engine.toUpperCase()
      : engine;
  if (form.glueType !== next) {
    form.glueSource = "";
  }
  form.glueType = next;
  clearFormErrors();
}

/** 切「对象 / 脚本 / 片段」：脚本与片段沿用记住的语言，不因切形态丢语言 */
function setTaskKind(kind: "bean" | "script" | "fragment"): void {
  if (kind === "bean") {
    applyGlueType("bean", "");
    return;
  }
  applyGlueType(kind, lastGlueEngine.value || DEFAULT_GLUE_ENGINE);
}

/** 切语言：保持当前形态归属，脚本↔脚本、片段↔片段，并记住这次选择 */
function setGlueEngine(engine: string): void {
  lastGlueEngine.value = engine;
  const kind = taskKind.value === "bean" ? "script" : taskKind.value;
  applyGlueType(kind, engine);
}

/** ReForm 实例：必填校验交给 el-form 规则，弹层重开时要清掉上一次的报错态 */
const formRef = ref<{ validate: () => Promise<boolean>; clearValidate: () => void } | null>(null);

/** ReForm 的 model 直接复用这张 reactive 表单：schema 字段按属性名读写同一个代理，不另存一份草稿 */
const formModel = form as unknown as Record<string, unknown>;

/** 弹层里的表单是复用实例，重开时把上一次的红色报错一起清掉 */
function clearFormValidate(): void {
  clearFieldErrors();
  void nextTick(() => formRef.value?.clearValidate());
}

/** 弹层里所有控件统一走 Re 体系的 default 档（34px 基线，与 ReInput/ReSelect/ReInputNumber 的对齐口径一致） */
const FIELD_SIZE = { size: "default" } as const;

/** ReCron 变更：仅在明确判定非法（第二参为 false）且表达式非空时标记，提交前拦截。
 *
 * @param expression cron 表达式
 * @param valid      ReCron 给出的合法性；未提供时不做判断
 */
function onCronChange(expression: string, valid?: boolean): void {
  const text = String(expression ?? "").trim();
  cronBroken.value = text.length > 0 && valid === false;
}

/** 执行类型/脚本正文变更后清掉上一次的红色校验态：避免"已经填了还标红" */
function clearFormErrors(): void {
  clearFieldErrors();
  void nextTick(() => formRef.value?.clearValidate());
}

/**
 * 采集流程调度的编辑 schema（ReForm 栅格档，span 之和 24 一行，标签在控件上方）。
 *
 * 只服务「编辑流程调度」这一种弹层状态：流程行的写入口是采集流程表（名称 / cron / 备注），
 * 画布结构原样回写，所以这里只有三个字段。非流程任务（新建 / 编辑外部任务）走模板里的
 * task-form 卡片式布局，字段集只在那儿维护一份——两份表单不同步过一次，新增项差点全丢。
 *
 * 控件都显式带 size：ReInput/ReCron 自己声明了 size 属性（默认 default），会盖掉 el-form
 * 往下传的档，只在 ReForm 上设 size 会出现同一张表里两种高度。
 */
const FLOW_FIELDS = computed<ReFormField[]>(() => [
  {
    prop: "flowName",
    label: "流程名称",
    span: 24,
    required: true,
    component: ReInput,
    attrs: { ...FIELD_SIZE, maxlength: 64, placeholder: "流程名称" },
  },
  {
    prop: "flowCron",
    label: "cron 表达式",
    span: 24,
    component: ReCron,
    attrs: {
      /* 5 条：UI 稿的「下次触发」左栏是 4~5 行。3 条只能看出"半小时一次"，
         5 条能看出跨整点/跨天的形态（如每天 09:00 连着排 5 天），
         而弹层内容 ~600px 仍远小于可用高度，多两行不换滚动条。 */
      previewCount: 5,
      placeholder: "留空表示只登记台账、不自动调度",
      onChange: onCronChange,
    },
  },
  {
    prop: "flowRemark",
    label: "备注",
    span: 24,
    component: ReInput,
    attrs: { ...FIELD_SIZE, type: "textarea", rows: 2, maxlength: 200, placeholder: "流程用途" },
    help: "改这里等于改流程定义本身，画布结构原样保留；启停仍由列表的开关控制，调度周期以此处为准。",
  },
]);

/** 采集流程行的调度编辑：只改流程表的名称/cron/备注，台账镜像由后端重新登记 */
async function openFlowSchedule(job: JobRuntime): Promise<void> {
  const flowId = flowIdOf(job);
  if (!flowId) {
    msgError("台账行缺少流程 ID，请到流程设计页维护该流程");
    return;
  }
  try {
    const flow = await getFlow(flowId);
    if (!flow?.dsl?.nodes) {
      msgError("未取到流程结构，请到流程设计页维护该流程");
      return;
    }
    formMode.value = "flow";
    form.flowId = flow.collectFlowId;
    form.flowName = flow.collectFlowName ?? "";
    form.flowCron = flow.collectFlowCron ?? "";
    form.flowRemark = flow.collectFlowRemark ?? "";
    form.flowDsl = flow.dsl;
    form.flowCategoryId = flow.collectFlowCategoryId;
    form.flowCode = flow.collectFlowCode;
    form.flowConcurrency = flow.collectFlowConcurrency;
    form.flowThreadCount = flow.collectFlowThreadCount;
    cronBroken.value = false;
    formVisible.value = true;
    clearFormValidate();
  } catch (error) {
    msgError(errText(error));
  }
}

function openCreate(): void {
  formMode.value = "create";
  taskType.value = "SCHEDULED";
  Object.assign(form, {
    jobKey: "",
    originJobKey: "",
    version: 0,
    jobName: "",
    // 默认落到本调度中心分组：Leader 只派发同组任务，留空落 default 会"登记成功但永不派发"
    group: summary.value?.group ?? "",
    dispatchMode: "LOCAL",
    remoteExecutorAddress: "",
    scheduleType: "CRON",
    scheduleTime: "",
    executeParam: "",
    author: "",
    failRetry: 0,
    retryInterval: 0,
    executeTimeout: 0,
    misfireStrategy: "DO_NOTHING",
    glueType: GLUE_BEAN,
    glueSource: "",
    retryCallbackBean: "",
    exceptionCallbackBean: "",
    alarmEmail: "",
    alarmType: "",
    enabled: false,
    desc: "",
    flowId: 0,
    flowName: "",
    flowCron: "",
    flowRemark: "",
    flowDsl: null,
    flowCategoryId: 0,
    flowCode: "",
    flowConcurrency: 0,
    flowThreadCount: 0,
  });
  cronBroken.value = false;
  alarmEmails.value = [];
  formVisible.value = true;
  clearFormValidate();
}

function openEdit(job: JobRuntime): void {
  if (isFlowRow(job)) {
    void openFlowSchedule(job);
    return;
  }
  formMode.value = "edit";
  Object.assign(form, {
    jobKey: job.jobKey,
    originJobKey: job.jobKey,
    version: job.version ?? 0,
    jobName: job.jobName ?? "",
    group: job.group ?? "",
    dispatchMode: job.dispatchMode === "REMOTE" ? "REMOTE" : "LOCAL",
    remoteExecutorAddress: job.remoteExecutorAddress ?? "",
    scheduleType: job.scheduleType || "NONE",
    scheduleTime: job.scheduleTime ?? "",
    executeParam: job.executeParam ?? "",
    author: job.author ?? "",
    failRetry: job.failRetry ?? 0,
    retryInterval: job.retryInterval ?? 0,
    executeTimeout: job.executeTimeout ?? 0,
    misfireStrategy: job.misfireStrategy || "DO_NOTHING",
    glueType: job.glueType || GLUE_BEAN,
    glueSource: job.glueSource ?? "",
    retryCallbackBean: job.retryCallbackBean ?? "",
    exceptionCallbackBean: job.exceptionCallbackBean ?? "",
    alarmEmail: job.alarmEmail ?? "",
    alarmType: job.alarmType ?? "",
    enabled: job.enabled,
    desc: job.desc ?? "",
  });
  // 告警目标回显：ReSelect 读的是数组，把存量的逗号列表拆成标签
  alarmEmails.value = String(form.alarmEmail ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  // 编辑回显：把存量任务的引擎同步进「上次选择」，之后切脚本 / 片段时语言不跳
  const restoredEngine = engineOfGlueType(job.glueType);
  if (restoredEngine) {
    lastGlueEngine.value = restoredEngine;
  }
  cronBroken.value = false;
  formVisible.value = true;
  clearFormValidate();
}

/**
 * 查台账里是否已有这个任务键。
 *
 * 对象类型建档是**按 jobKey 覆盖**已有台账行（脚本 / 片段的 jobKey 由后端生成，不会撞），
 * 所以在「新建」路径上选中一个已登记的处理器，等于静默改掉那一行的名称、分组、
 * 调度与启用状态。没有这一步提示时，操作者看到的是「保存成功」，线上任务却已被改。
 *
 * @param jobKey 待查的任务键
 * @returns 已存在的运行态；查不到（新建）或查询异常都返回 null
 */
async function loadExistingForOverwrite(jobKey: string): Promise<JobRuntime | null> {
  try {
    return (await getJob(jobKey)) ?? null;
  } catch {
    // 查不到就按新建处理：不为一次存在性检查挡住用户，也不因为网络抖动把人拦在门外
    return null;
  }
}

/**
 * 拼覆盖前的差异说明。
 *
 * 只列**会变**的字段：全量罗列会让真正的改动淹没在未变项里，点了确认也不知道改了什么。
 *
 * @param existing 台账里已存在的任务
 * @param next 本次要保存的内容
 * @returns 可直接放进确认框的差异文案
 */
function describeOverwriteDiff(existing: JobRuntime, next: JobSave): string {
  const changes: string[] = [];
  const name = String(next.jobName ?? "").trim();
  if (name && name !== String(existing.jobName ?? "").trim()) {
    changes.push(`任务名称「${existing.jobName || "空"}」改为「${name}」`);
  }
  const group = String(next.group ?? "").trim();
  if (group !== String(existing.group ?? "").trim()) {
    changes.push(`分组「${existing.group || "空"}」改为「${group || "空"}」`);
  }
  const scheduleType = next.scheduleType ?? "";
  if (scheduleType !== String(existing.scheduleType ?? "")) {
    changes.push(`调度类型「${existing.scheduleType || "空"}」改为「${scheduleType}」`);
  }
  const scheduleTime = String(next.scheduleTime ?? "").trim();
  if (scheduleTime !== String(existing.scheduleTime ?? "").trim()) {
    changes.push(`调度配置「${existing.scheduleTime || "空"}」改为「${scheduleTime || "空"}」`);
  }
  if (Boolean(next.enabled) !== Boolean(existing.enabled)) {
    changes.push(`登记后启用「${existing.enabled ? "是" : "否"}」改为「${next.enabled ? "是" : "否"}」`);
  }
  return changes.length > 0 ? changes.join("；") : "本次没有字段变化";
}

async function submit(): Promise<void> {
  if (saving.value || busyKey.value) return;
  saving.value = true;
  try { await submitForm(); } finally { saving.value = false; }
}

function validCron(expression: string): boolean {
  try { new CronExpression(expression); return true; } catch { return false; }
}

async function submitForm(): Promise<void> {
  if (formMode.value !== "flow" && isScriptForm.value
    && (!glueReady.value || !glueEngines.value.includes(glueEngine.value))) {
    msgError(glueError.value || "请先取得可用脚本引擎清单并选择已安装的引擎，正文草稿已保留");
    return;
  }
  /** 流程调度编辑：走采集流程接口，画布 dsl 原样回写 */
  if (formMode.value === "flow") {
    const dsl = form.flowDsl;
    if (!dsl) {
      msgError("未取到流程结构，请到流程设计页维护该流程");
      return;
    }
    const name = form.flowName.trim();
    if (!name) {
      msgError("流程名称不能为空");
      return;
    }
    if (form.flowCron.trim() && !validCron(form.flowCron.trim())) {
      msgError("cron 表达式不合法");
      return;
    }
    try {
      await updateFlow({
        collectFlowId: form.flowId,
        collectFlowName: name,
        collectFlowCategoryId: form.flowCategoryId,
        collectFlowCode: form.flowCode,
        collectFlowCron: form.flowCron.trim(),
        collectFlowConcurrency: form.flowConcurrency,
        collectFlowThreadCount: form.flowThreadCount,
        collectFlowRemark: form.flowRemark.trim(),
        dsl,
      });
      msgSuccess("流程调度已更新");
      formVisible.value = false;
      reloadJobs();
      await loadExecutors();
    } catch (error) {
      msgError(errText(error));
    }
    return;
  }

  // 多选面板回写：手动拦截与下面的 payload 都读 form.alarmEmail，先把标签列表汇进去
  // 保证“未保存就点确定”时读到的始终是面板里最新的标签集合
  form.alarmEmail = alarmEmails.value.join(",");

  const isScriptTask = isScriptForm.value;
  let jobKey = String(form.jobKey ?? "").trim();
  if (isScriptTask && formMode.value !== "edit") {
    jobKey = "";
  }
  // 流程调度走 ReForm，必填交给 el-form 规则；下面的卡片表单是手写的，规则挂不上，
  // 所以先清空上一次的字段错误，再把手写表单的必填一次性算齐（不要遇错就 return，
  // 否则用户改完第一处才发现第二处也空着）。
  clearFieldErrors();
  if ((await formRef.value?.validate()) === false) {
    return;
  }
  // 任务名称两种模式都必填（列表与作业日志按它展示）
  const jobName = String(form.jobName ?? "").trim();
  if (!jobName) {
    formErrors.jobName = "任务名称不能为空";
  }
  if (isScriptTask) {
    // 脚本任务不需要用户填任务键：编辑保持原标识；新建留空，由后端用 IdUtils 生成全局唯一标识
    jobKey = formMode.value === "edit" && String(form.originJobKey ?? "").trim()
      ? String(form.originJobKey).trim()
      : "";
  } else if (!jobKey) {
    formErrors.jobKey = "请从已注册任务中选择一个执行对象";
  }
  const isDispatchCreate = formMode.value === "create" && taskType.value === "DISPATCH";
  if (isDispatchCreate && isScriptTask) formErrors.glueSource = "派发任务只支持对象处理器，请切回对象或改选调度任务";
  if (!isDispatchCreate && form.scheduleType === "CRON" && String(form.scheduleTime ?? "").trim() && !validCron(String(form.scheduleTime).trim())) {
    formErrors.scheduleTime = "cron 表达式不合法，请检查格式（6 段，例如 0 0/30 * * * ?）";
  } else if (!isDispatchCreate && form.scheduleType !== "NONE" && !String(form.scheduleTime ?? "").trim()) {
    // 提示要同时说清「哪个字段」和「另一条路怎么走」：默认调度类型就是 CRON，
    // 不写清字段名和替代选项时，用户只看到一句「必须给调度配置」会不知道从哪改起。
    formErrors.scheduleTime = `调度类型选了「${SCHEDULE_NAME[form.scheduleType] ?? form.scheduleType}」，`
      + `请填写：${SCHEDULE_TIME_HINT[form.scheduleType] ?? "调度配置"}；不需要自动调度请把调度类型改成「不自动调度」`;
  }
  if (!isDispatchCreate && ["FIXED", "DELAY"].includes(form.scheduleType) && !/^[1-9]\d*$/.test(String(form.scheduleTime ?? "").trim())) {
    formErrors.scheduleTime = "调度间隔必须是大于 0 的整数毫秒";
  }
  for (const key of ["failRetry", "retryInterval", "executeTimeout"] as const) {
    const value = form[key];
    if (value != null && (!Number.isSafeInteger(value) || value < 0)) formErrors[key] = "请输入不小于 0 的整数";
  }
  if (isScriptTask && !String(form.glueSource ?? "").trim()) {
    formErrors.glueSource = "代码片段任务必须填写正文";
  } else if (isScriptTask && String(form.glueSource ?? "").length > GLUE_SOURCE_LIMIT) {
    formErrors.glueSource = `正文过长（上限 ${GLUE_SOURCE_LIMIT} 字符，与台账列 sys_job_glue_source 同宽）`;
  }
  if (String(form.alarmType ?? "").trim() && !String(form.alarmEmail ?? "").trim()) {
    formErrors.alarmEmail = "选择了告警类型就必须填写告警目标，否则任务失败时不会告警";
  }
  // 有错就只弹一条「还有几项待补」，逐项红字留在字段下面，并把视图滚到第一处
  const errorCount = Object.keys(formErrors).length;
  if (errorCount > 0) {
    msgError(
      errorCount === 1 ? Object.values(formErrors)[0] : `还有 ${errorCount} 项必填未完成，已在对应字段下标红`,
      true,
      FORM_MSG_DURATION,
    );
    scrollToFirstError();
    return;
  }
  const originJobKey = formMode.value === "edit" ? String(form.originJobKey ?? "").trim() : "";
  const payload: JobSave = {
    ...form,
    version: formMode.value === "edit" ? form.version : undefined,
    jobKey,
    originJobKey: originJobKey && originJobKey !== jobKey ? originJobKey : undefined,
    jobName,
    ...(isDispatchCreate ? { scheduleType: "NONE", scheduleTime: "", enabled: false } : {}),
    // 采集栈统一「标准派发」：由本节点调度循环领取（调度中心角色经长链下发给在线执行器）；
    // 是否在远程节点执行由执行器拓扑决定，不由台账字段决定，故固定 LOCAL
    dispatchMode: "LOCAL",
    remoteExecutorAddress: "",
  };
  if (!isScriptTask) {
    payload.glueType = GLUE_BEAN;
    payload.glueSource = "";
  }
  // 覆盖护栏：对象类型新建时若 jobKey 已在台账，先摆出差异再决定要不要覆盖
  if (formMode.value === "create" && !isScriptTask && jobKey) {
    const existing = await loadExistingForOverwrite(jobKey);
    if (existing) {
      const diff = describeOverwriteDiff(existing, payload);
      const ok = await confirmAction(
        `任务「${jobKey}」已在台账中，保存会覆盖它的配置：${diff}。确认覆盖？`,
        "该任务已存在",
      );
      if (!ok) {
        return;
      }
      // 覆盖确认基于刚读到的这一版：用它的版本做 CAS，期间被别人改过就拒绝覆盖而不是盖掉别人的改动
      payload.version = existing.version ?? undefined;
    }
  }
  try {
    if (!await saveJob(payload)) throw new Error("服务端未受理保存，请核对后重试");
    if (isDispatchCreate && jobKey) {
      await dispatchOnce(jobKey, String(form.executeParam ?? "").trim() || undefined, `ui-dispatch-${jobKey}-${Date.now()}`);
      msgSuccess(`已派发任务 ${jobKey}`);
    } else {
      msgSuccess(formMode.value === "create" ? `已登记任务 ${jobKey}` : "任务已更新");
    }
    // 连续新建：保存成功（只是填表信息变了）保留弹层，打开一张已擦净的草稿继续写，
    // 编辑则关窗，别把新建和编辑的流出差异混在一起。
    if (formMode.value === "create") {
      openCreate();
    } else {
      formVisible.value = false;
    }
    reloadJobs();
    await loadExecutors();
  } catch (error) {
    msgError(errText(error));
  }
}

/** keep-alive 命中后挂载只跑一次，重进页面靠激活钩子取新数据（执行器清单可能被新流程改写） */
let firstActivation = true;
let pageActive = true;

/**
 * 首次挂载取一次执行器清单。
 *
 * <p>执行器清单原来只挂在 {@code onActivated} 上，但只有被 keep-alive 缓存的视图才会触发它：
 * 系统管理宿主（route.mode=remote）下实测进入调度管理只请求了 {@code /v2/job/page}，
 * {@code /v2/job/executors} 从未发出，于是「新建任务 → 对象」的任务选择器永远是
 * 「暂无匹配选项」，对象类型任务根本建不出来。数据源在 setup 即发起首取，不依赖 keep-alive。</p>
 */
// 三份辅助数据由 useDataSource 首次取数，避免 mounted / activated 重复请求。

onActivated(() => {
  pageActive = true;
  applyCreateQuery();
  if (firstActivation) {
    firstActivation = false;
    // 数据源已开始首取，这里不重复请求。
    return;
  }
  void loadExecutors();
  reloadJobs();
});
onDeactivated(() => {
  pageActive = false;
  formVisible.value = false;
});

/** 从「远程节点」处理器标签跳入：?create=1[&task=处理器] 预填并打开新建弹层。
 * 注意：这里不能开完就 router.replace 清参——外壳按 route.fullPath 作 key
 * （koi Main/index.vue），清参会销毁重建本组件，弹层活不过约 290ms（实测）。
 * 清参由 onFormClosed 在弹层离场后执行，缓存的非激活实例不响应预填。 */
function applyCreateQuery(): void {
  const create = String(route.query.create ?? "");
  if (!pageActive || formVisible.value || create !== "1") {
    return;
  }
  const task = String(route.query.task ?? "").trim();
  openCreate();
  if (task) {
    form.jobKey = task;
    form.jobName = task;
    form.scheduleType = "NONE";
  }
}

// 等路由渲染完成再响应 query，避免尚未停用的旧缓存实例同步打开第二份 teleport 弹层。
watch(() => route.query, () => void nextTick(applyCreateQuery), { immediate: true });

// 等弹层离场结束再清参：宿主按 fullPath 缓存页面，过早换路由会留下旧实例的 teleport 弹层。
function onFormClosed(): void {
  if (pageActive && String(route.query.create ?? "") === "1") {
    void router.replace({ path: route.path });
  }
}
</script>

<template>
  <div class="collect-page job-page">
    <ReErrorState v-if="jobsError" size="compact" title="调度作业加载失败"
      :description="`${jobsError}？${jobsLastLoadedAt ? '保留上次成功列表，本次查询尚未更新' : '尚未取得任务与总数'}`"
      :loading="jobsLoading" retry-text="重试" @retry="reloadJobs" />
    <div
      v-if="jobsLoading && !jobsError"
      class="job-load-state"
      :class="{ 'job-load-state--error': jobsError && !jobsLoading }"
      role="status"
      aria-live="polite"
      :aria-busy="jobsLoading"
    >
      <div class="job-load-state__content">
        <strong>{{ jobsLoading ? '正在加载调度作业' : '调度作业加载失败' }}</strong>
        <span v-if="jobsLastLoadedAt">
          当前列表与总数保留自
          <ReTime :value="jobsLastLoadedAt" format="YYYY-MM-DD HH:mm:ss" />
          的成功结果，本次查询尚未更新。
        </span>
        <span v-else>{{ jobsLoading ? '正在读取任务与总数，请稍候。' : '尚未获取任务与总数，请重试。' }}</span>
        <span v-if="jobsError && !jobsLoading" class="job-load-state__reason">{{ jobsError }}</span>
      </div>
      <ReButton v-if="jobsError" icon="Refresh" :loading="jobsLoading" :disabled="jobsLoading" @click="reloadJobs">
        {{ jobsLoading ? '正在重试' : '重试' }}
      </ReButton>
    </div>
    <RePanelError v-if="executorError" state="error" title="处理器清单获取失败"
      :message="`${executorError}；${executorResource.data.value === null ? '尚未取得注册状态' : '保留上次处理器清单，当前注册状态待刷新'}`"
      :retry-loading="executorLoading" compact @retry="retryExecutors" />
    <RePanelError v-if="summaryError" state="error" title="调度节点概览获取失败"
      :message="`${summaryError}；远程任务归属暂未确认`"
      :retry-loading="summaryResource.loading.value" compact @retry="retrySummary" />
    <div v-if="busyKey === '__batch__'" role="status" aria-live="polite" class="job-batch-result">
      正在处理 {{ batchProgress.done }} / {{ batchProgress.total }} 项（最多并发 3 项）
    </div>
    <section v-if="batchResult" class="job-batch-result" aria-label="批量操作结果" aria-live="polite">
      <strong>批量{{ batchLabels[batchResult.action] }}：成功 {{ batchResult.success }} 项，失败 {{ batchResult.failures.length }} 项</strong>
      <template v-if="batchResult.failures.length">
        <ReButton icon="RefreshRight" :disabled="Boolean(busyKey)" @click="retryBatch">仅重试失败项</ReButton>
        <details><summary>查看失败明细</summary><ul><li v-for="item in batchResult.failures" :key="item.job.jobKey">{{ item.job.jobName || item.job.jobKey }}：{{ item.message }}</li></ul></details>
      </template>
      <ReButton text :disabled="Boolean(busyKey)" @click="batchResult = null">收起结果</ReButton>
    </section>
      <ReTable
        ref="tableRef"
        class="job-table"
        table-id="collect-job"
        :loader="loadJobs"
        :params="query"
        :columns="columns"
        row-key="jobKey"
        :row-class-name="jobRowClassName"
        show-selection
        :layout-switch="false"
        @load="onJobsLoaded"
        @selection-change="onSelectionChange"
        v-model:page="query.page"
        v-model:page-size="query.pageSize"
        v-model:search-model="searchModel"
        :search="SEARCH"
        :auto-refresh="{ defaultOn: true, interval: 30000, paused: formVisible || Boolean(busyKey) || saving }"
        :config="{ pagination: { hideWhenEmpty: jobsLastLoadedAt === null } }"
        :page-sizes="[10, 20, 50, 100]"
        :empty-text="jobsEmptyState.description"
        @search="query.page !== 1 && tableRef?.goto(1)"
        @search-reset="tableRef?.goto(1)"
      >
        <template #toolbar>
          <ReSegmented :model-value="quickTaskType" :options="TASK_TYPE_FILTER_OPTIONS" aria-label="任务类型筛选" @update:model-value="selectQuickTaskType" />
          <ReSegmented :model-value="quickStatus" :options="[{ label: '全部', value: 'all' }, { label: '启用', value: 'enabled' }, { label: '停用', value: 'disabled' }]" aria-label="任务状态快捷筛选" @update:model-value="selectQuickStatus" />
          <ReButton
            icon="Download"
            layout="square"
            :loading="exporting"
            :disabled="!jobsTotal || exporting"
            tip="导出当前筛选的全部调度台账为 CSV（最多 5000 条）"
            @click="exportJobs"/>
          <ReButton text type="primary" icon="Plus" @click="openCreate">新建任务</ReButton>
          <template v-if="selectedCount">
            <span class="job-toolbar-selected">已选 {{ selectedCount }} 项</span>
            <ReButton text type="success" icon="CircleCheck" :disabled="Boolean(busyKey)" @click="batchToggle(true)">批量启用</ReButton>
            <ReButton text type="warning" icon="CircleClose" :disabled="Boolean(busyKey)" @click="batchToggle(false)">批量停用</ReButton>
            <ReButton text type="danger" icon="Delete" :disabled="Boolean(busyKey)" @click="batchRemove">批量删除</ReButton>
            <ReButton text icon="RefreshLeft" :disabled="Boolean(busyKey)" @click="clearSelection">清空选择</ReButton>
          </template>
          <span v-if="remoteIdleHere > 0" class="job-toolbar-hint">
            {{ remoteIdleHere }} 个远程任务由调度中心下发，本机不领取
          </span>
        </template>

        <!--
          可操作空态：默认的 el-empty 只能看不能做。
          先区分加载、失败和成功，再区分筛选为空与台账为空；只有成功读取为空时
          才给新建引导。empty-text 与插槽共用文案，避免不同表格引擎显示不同结论。
          本页的 page-empty 样式在下方 scoped 里自带一份，原因见那段注释。
        -->
        <template #empty>
          <div class="page-empty">
            <span class="page-empty__icon" aria-hidden="true"><ReIcon :name="jobsEmptyState.icon" :size="22" /></span>
            <span class="page-empty__title">{{ jobsEmptyState.title }}</span>
            <span class="page-empty__desc">{{ jobsEmptyState.description }}</span>
            <span v-if="!jobsLoading" class="page-empty__actions">
              <ReButton v-if="!jobsError && !filteredEmpty" type="primary" icon="Plus" @click="openCreate">新建任务</ReButton>
              <ReButton icon="Refresh" @click="reloadJobs">{{ jobsError ? '重试' : '刷新' }}</ReButton>
            </span>
          </div>
        </template>

        <template #name="{ row }">
        <div class="flex justify">
          <span>{{ row.jobName || row.jobKey }}</span>
          <ReTag v-if="isFlowRow(row as unknown as JobRuntime)" class="collect-tag-inline"  type="primary" effect="plain">
            采集流程
          </ReTag>
          <ReTag
            v-else-if="kindOfGlueType((row as unknown as JobRuntime).glueType) === 'fragment'"
            class="collect-tag-inline"
            type="warning"
            effect="plain"
          >
            {{ glueKindLabel(row as unknown as JobRuntime) }}
          </ReTag>
          <ReTag
            v-else-if="isScriptJob(row as unknown as JobRuntime)"
            class="collect-tag-inline"
            type="success"
            effect="plain"
          >
            {{ glueKindLabel(row as unknown as JobRuntime) }}
          </ReTag>
          <ReTag
            v-else-if="row.group"
            class="collect-tag-inline"
            :type="row.group === COLLECT_FLOW_GROUP ? 'primary' : 'info'"
            effect="plain"
          >
            {{ groupLabelOf(row as unknown as JobRuntime) }}
          </ReTag>
        </div>
      </template>
      <template #taskType="{ row }">
        <ReTag :type="(row as unknown as JobRuntime).taskType === 'DISPATCH' ? 'warning' : 'info'" effect="plain" size="small">{{ (row as unknown as JobRuntime).taskType === 'DISPATCH' ? '派发任务' : '调度任务' }}</ReTag>
      </template>
      <template #execKind="{ row }">
        <ReTag
          v-if="kindOfGlueType((row as unknown as JobRuntime).glueType) === 'fragment'"
          type="warning"
          effect="plain"
          size="small"
        >{{ glueKindLabel(row as unknown as JobRuntime) }}</ReTag>
        <ReTag
          v-else-if="isScriptJob(row as unknown as JobRuntime)"
          type="success"
          effect="plain"
          size="small"
        >{{ glueKindLabel(row as unknown as JobRuntime) }}</ReTag>
        <span v-else class="collect-hint collect-hint--muted">任务 · Bean</span>
      </template>
      <template #schedule="{ row }">
        <!-- CRON 行用 ReCron 文本模式：表达式 + 人话与校验引擎同源（表格里写死描述必然漂移）；
            固定间隔等非 CRON 类型与「不自动调度」保持纯文本 -->
        <ReCron
          v-if="canPreviewFireTimes(row as unknown as JobRuntime)"
          :model-value="row.scheduleTime"
          mode="text"
        />
        <span v-else class="collect-cell-mono collect-cell-ellipsis">{{ scheduleText(row as unknown as JobRuntime) }}</span>
      </template>
      <template #executor="{ row }">
        <span class="collect-cell-mono">{{ row.jobKey }}</span>
        <ReTag
          v-if="executorMissing(row as unknown as JobRuntime)"
          class="collect-tag-inline"
          dot
          type="danger"
          effect="plain"
        >
          未注册
        </ReTag>
        <ReTag
          v-if="row.dispatchMode === 'REMOTE'"
          class="collect-tag-inline"
          
          type="warning"
          effect="plain"
          :title="remoteTagTip"
        >
          远程
        </ReTag>
      </template>
      <template #status="{ row }">
        <ReSegmented
          :model-value="row.enabled === true"
          :options="statusOptions"
          :disabled="Boolean(busyKey) || saving"
          aria-label="启用自动调度"
          @update:model-value="toggle(row as unknown as JobRuntime, $event === true)"
        />
      </template>
      <!-- 倒计时放在行内组件里自己跳：父组件不持有「当前时刻」，整张表不会每秒重渲染一遍 -->
      <template #next="{ row }">
        <span
          v-if="remoteIdleFor(row as unknown as JobRuntime)"
          class="collect-hint collect-hint--muted"
          :title="`本节点不领取远程任务；这行的下次触发 ${fmtMs(row.nextFireTime)} 只在调度中心节点上生效`"
        >
          非本机执行
        </span>
        <span
          v-else-if="row.enabled !== true"
          class="collect-hint collect-hint--muted"
          title="停用的任务不会被调度器计算下一拍"
        >已停用</span>
        <span
          v-else-if="!row.nextFireTime"
          class="collect-hint collect-hint--muted"
          :title="row.handlerRegistered === false ? '处理器未注册，调度器不会为它计算下一拍' : '调度器尚未计算下一拍（首次扫描后出现）'"
        >未计算</span>
        <FireCountdown
          v-else
          :at="row.nextFireTime"
          :enabled="row.enabled === true"
          :schedule-type="row.scheduleType"
          :schedule-time="row.scheduleTime"
        />
      </template>
      <!--
        触发轨迹：只对 cron 任务算（固定间隔的下一次取决于上一拍的实际完成时刻，事先推不出来）。
        停用行按空白处理——停用的任务不会有下一拍，画一条轨迹等于承诺它还会跑。
      -->
      <template #trail="{ row }">
        <FireTrail
          v-if="row.enabled === true && canPreviewFireTimes(row as unknown as JobRuntime)"
          :cron="String(row.scheduleTime ?? '')"
          :last-fire-time="row.lastFireTime"
        />
        <span
          v-else-if="row.enabled === true && String(row.scheduleType).toUpperCase() !== 'NONE'"
          class="collect-hint collect-hint--muted"
          title="固定间隔任务的下一次时间由上一轮实际完成时刻确定，当前仅显示下次触发列"
        >固定间隔 · 由运行时计算</span>
        <span
          v-else
          class="collect-hint collect-hint--muted"
          :title="row.enabled !== true ? '停用的任务没有下一拍' : String(row.scheduleType) === 'NONE' ? '该任务不自动调度（NONE）' : '调度表达式为空或无法解析，推不出触发点'"
        >{{ row.enabled !== true ? '已停用' : String(row.scheduleType) === 'NONE' ? '不自动调度' : '无法解析' }}</span>
      </template>
      <template #last="{ row }">
        <span class="collect-num">
          <ReTime :value="row.lastFireTime" format="YYYY-MM-DD HH:mm:ss" placeholder="—" />
        </span>
      </template>
      <template #progress="{ row }">
        <ReProgressCell
          :progress="progressOf(row as unknown as JobRuntime).progress"
          :status="progressOf(row as unknown as JobRuntime).status"
          :label="progressOf(row as unknown as JobRuntime).label"
          title="最近一次执行"
          :details="progressDetails(row as unknown as JobRuntime)"
          aria-label="任务执行进度"
        />
      </template>
      <template #author="{ row }">{{ row.author || "—" }}</template>      <template #action="{ row }">
        <ReButton
          layout="square"
          size="small"
          icon="View"
          tip="查看任务详情"
          aria-label="查看任务详情"
          @click="detailRef?.open(row as unknown as JobRuntime)"
        />
        <ReButton
          layout="square"
          size="small"
          icon="VideoPlay"
          type="primary"
          aria-label="立即触发任务"
          :disabled="Boolean(busyKey) || (row.enabled !== true && (row as unknown as JobRuntime).taskType !== 'DISPATCH')"
          :tip="
            row.enabled === true
              ? isFlowRow(row as unknown as JobRuntime) ? '立即运行' : '立即触发'
              : '任务已停用，触发不会被派发，请先启用调度'
          "
          @click="runNow(row as unknown as JobRuntime)"
        />
        <ReButton
          layout="square"
          size="small"
          icon="Edit"
          aria-label="编辑任务"
          :disabled="Boolean(busyKey)"
          :tip="isFlowRow(row as unknown as JobRuntime) ? '编辑流程调度' : '编辑任务'"
          @click="openEdit(row as unknown as JobRuntime)"
        />
        <ReButton
          layout="square"
          size="small"
          icon="Tickets"
          tip="作业日志"
          aria-label="作业日志"
          :disabled="Boolean(busyKey)"
          @click="openLogs(row as unknown as JobRuntime)"
        />
        <!--
          低频/危险动作收进「更多」：操作列平铺 6 个方形按钮时，按钮间距 38px 累积到
          228px，宽一点的列也放不下，删除按钮会被挤到第二行。留 4 个常用动作在外，
          复制/后续执行时间/删除按频率与风险降级到下拉里。
        -->
        <ReDropdown trigger="click" :disabled="Boolean(busyKey)">
          <!--
            触发器必须是**原生 button**：ReButton 的根节点是 ElTooltip / 异步加载的
            SquareLayout，都是组件而不是元素，ElDropdown 解析不到触发元素，
            popper 会挂载却永远不显示（点上去「像没反应」）。外观由 .job-action__more
            复制 Square.vue 的方形按钮样式，与旁边三个按钮保持一致。
          -->
          <button
            type="button"
            class="job-action__more"
            title="更多操作"
            aria-label="更多操作"
            :disabled="Boolean(busyKey)"
          >
            <ReIcon name="MoreFilled" />
          </button>
          <template #dropdown>
            <ReDropdownMenu>
              <ReDropdownItem :disabled="Boolean(busyKey)" @click="openLogs(row as unknown as JobRuntime)">
                查看日志
              </ReDropdownItem>
              <ReDropdownItem
                v-if="canPreviewFireTimes(row as unknown as JobRuntime)"
                :disabled="Boolean(busyKey)"
                @click="fireTimesRef?.open(row as unknown as JobRuntime)"
              >
                后续 5 次执行时间
              </ReDropdownItem>
              <ReDropdownItem :disabled="Boolean(busyKey)" @click="copy(row as unknown as JobRuntime)">
                {{ isFlowRow(row as unknown as JobRuntime) ? "复制流程" : "复制为新建" }}
              </ReDropdownItem>
              <ReDropdownItem
                divided
                :disabled="Boolean(busyKey)"
                class="job-action__danger"
                @click="remove(row as unknown as JobRuntime)"
              >
                {{ isFlowRow(row as unknown as JobRuntime) ? "删除流程" : "删除任务" }}
              </ReDropdownItem>
            </ReDropdownMenu>
          </template>
        </ReDropdown>
      </template>
    </ReTable>

    <ReDialog
      v-model="formVisible"
      :title="formMode === 'create' ? '新建调度任务' : formMode === 'flow' ? '编辑流程调度' : `编辑调度任务 · ${form.jobKey}`"
      width="820px"
      top="6vh"
      :footer-hidden="false"
      :confirm-loading="saving"
      @ok="submit"
      @closed="onFormClosed"
    >
      <ReForm
        v-if="formMode === 'flow'"
        ref="formRef"
        :model-value="formModel"
        :fields="FLOW_FIELDS"
        label-position="top"
        size="default"
      />
      <div v-else ref="taskFormRef" class="task-form">
        <div v-if="formMode === 'create'" class="task-form__type-block">
          <div class="task-form__type-title">任务类型<i class="task-form__req" aria-hidden="true">*</i></div>
          <ReSegmented v-model="taskType" :options="TASK_TYPE_OPTIONS" aria-label="新建任务类型" />
          <em class="task-form__help">{{ taskType === 'DISPATCH' ? '派发任务：保存后登记为不自动调度的台账行，并立即投递一次给已注册处理器；执行节点由调度中心长链决定。' : '调度任务：按 cron / 固定频率自动调度，可启停与立即触发。' }}</em>
        </div>
        <div class="task-form__type-block">
          <div class="task-form__type-title">
            执行类型<i class="task-form__req" aria-hidden="true">*</i>
          </div>
          <div class="task-form__type">
            <button
              type="button"
              class="task-form__type-card"
              :class="{ 'is-active': taskKind === 'bean' }"
              :aria-pressed="taskKind === 'bean'"
              @click="setTaskKind('bean')"
            >
              <span class="task-form__type-head">
                <ReIcon name="Box" :size="16" />
                <strong>对象</strong>
              </span>
              <span>使用已注册的执行器对象（Bean）执行，从任务列表中选择</span>
            </button>
            <button
              type="button"
              class="task-form__type-card"
              :class="{ 'is-active': taskKind === 'script' }"
              :aria-pressed="taskKind === 'script'"
              @click="setTaskKind('script')"
            >
              <span class="task-form__type-head">
                <ReIcon name="Document" :size="16" />
                <strong>脚本</strong>
              </span>
              <span>写完整文件（完整 Java 类 / 完整 Groovy 脚本），保存时后端预编译校验</span>
            </button>
            <button
              type="button"
              class="task-form__type-card"
              :class="{ 'is-active': taskKind === 'fragment' }"
              :aria-pressed="taskKind === 'fragment'"
              @click="setTaskKind('fragment')"
            >
              <span class="task-form__type-head">
                <ReIcon name="MagicStick" :size="16" />
                <strong>片段</strong>
              </span>
              <span>只写 @Job 方法的方法体，类名与入口由后端合成</span>
            </button>
          </div>
        </div>

        <label v-if="taskKind !== 'bean'" class="task-form__engine">
          <span>语言</span>
          <ReSelect
            v-model="glueEngineModel"
            :data="glueEngineOptions"
            :loading="glueLoading"
            :disabled="!glueReady || glueLoading || !glueEngines.length"
            :clearable="false"
            :placeholder="glueLoading ? '正在读取可用引擎' : glueError ? '引擎清单获取失败，请重试' : '选择脚本引擎'"
          />
          <em class="task-form__help">
            引擎清单来自本进程的 SPI 运行时枚举（{{ taskKind === 'fragment' ? '写方法体' : '写完整文件' }}）
          </em>
        </label>
        <RePanelError v-if="taskKind !== 'bean' && glueError" state="error" title="脚本引擎清单获取失败"
          :message="`${glueError}；代码草稿已保留，请重试后选择实际安装的引擎`"
          :retry-loading="glueLoading" compact @retry="loadGlueEngines" />
        <p v-if="taskKind !== 'bean' && glueReady && !glueEngines.length" class="task-form__help">
          当前后端没有已安装的脚本引擎。
          <ReButton text size="small" :loading="glueLoading" @click="loadGlueEngines">重新读取</ReButton>
        </p>
        <RePanelError v-if="executorError" state="error" title="处理器清单获取失败"
          :message="`${executorError}；已填写的任务和回调保持不变`" :retry-loading="executorLoading" compact @retry="retryExecutors" />

        <section class="task-form__section">
          <h3>基本信息</h3>
          <div class="task-form__grid">
            <label
              v-if="!isScriptForm"
              class="task-form__field"
              data-field="jobKey"
              :class="{ 'is-error': formErrors.jobKey }"
            >
              <span>选择任务<i class="task-form__req" aria-hidden="true">*</i></span>
              <ReSelect
                v-model="form.jobKey"
                :data="executorCardOptions"
                :loading="executorLoading"
                :disabled="!executorReady || executorLoading"
                layout="modern"
                size="mini"
                filterable
                :clearable="false"
                :placeholder="executorLoading ? '正在读取已注册任务' : executorError ? '处理器清单获取失败，请重试' : '从已注册任务里选择'"
              />
              <em v-if="formErrors.jobKey" class="task-form__error">{{ formErrors.jobKey }}</em>
              <em v-else class="task-form__help">〔@Job〕/〔注入〕为本节点处理器，〔执行器〕为在线执行器上报的远端处理器</em>
            </label>
            <!-- 任务标识新建与编辑都占同一栏：新建时留空由后端生成，编辑时只读回显，
                 两处布局一致，不必因为多一个字段就让两张表单长得不一样 -->
            <label v-else class="task-form__field">
              <span>任务标识</span>
              <ReInput
                :model-value="formMode === 'create' ? '' : form.jobKey"
                disabled
                :placeholder="formMode === 'create' ? '保存时由系统生成' : ''"
              />
              <em class="task-form__help">
                {{ formMode === "create"
                  ? "标识由系统在保存时生成；新建与编辑看到的是同一栏"
                  : "代码片段任务标识由系统生成，创建后保持不变" }}
              </em>
            </label>
            <label
              class="task-form__field"
              data-field="jobName"
              :class="{ 'is-error': formErrors.jobName }"
            >
              <span>任务名称<i class="task-form__req" aria-hidden="true">*</i></span>
              <ReInput v-model="form.jobName" maxlength="64" placeholder="请输入任务名称" />
              <em v-if="formErrors.jobName" class="task-form__error">{{ formErrors.jobName }}</em>
              <em v-else-if="isScriptForm" class="task-form__help">列表与作业日志的展示名；任务标识由系统自动生成</em>
            </label>
            <label class="task-form__field">
              <span>分组</span>
              <ReInput v-model="form.group" maxlength="32" :placeholder="summary?.group ? `留空按本调度中心分组（${summary.group}）登记` : '留空由后端按调度中心分组登记'" />
              <em class="task-form__help">
                只有与调度中心同分组的任务才会被自动派发；留空会自动落到本中心分组，
                填成其它分组则只登记台账、不会自动运行（手动触发仍可用）。
              </em>
            </label>
            <label class="task-form__field">
              <span>负责人</span>
              <ReInput v-model="form.author" maxlength="32" placeholder="便于按人过滤" />
            </label>
            <label class="task-form__field">
              <span>错过策略</span>
              <ReSelect v-model="form.misfireStrategy" :data="MISFIRE_OPTIONS" />
              <em class="task-form__help">错过触发时刻时：补跑一次，或直接跳过</em>
            </label>
          </div>
        </section>

        <section
          v-if="isScriptForm"
          class="task-form__section"
          data-field="glueSource"
          :class="{ 'is-error': formErrors.glueSource }"
        >
          <h3>{{ glueSourceTitle }}<i class="task-form__req" aria-hidden="true">*</i></h3>
          <ScriptSourceField
            v-model="form.glueSource"
            :lang="glueLang"
            :mode="taskKind === 'fragment' ? 'fragment' : 'file'"
            :placeholder="glueSourcePlaceholder"
            :description="glueSourceDesc"
          />
          <em v-if="formErrors.glueSource" class="task-form__error">{{ formErrors.glueSource }}</em>
        </section>

        <section v-if="formMode !== 'create' || taskType !== 'DISPATCH'" class="task-form__section">
          <h3>调度配置</h3>
          <div class="task-form__grid task-form__grid--schedule">
            <label class="task-form__field">
              <span>调度类型<i class="task-form__req" aria-hidden="true">*</i></span>
              <ReSelect v-model="form.scheduleType" :data="SCHEDULE_OPTIONS" />
            </label>
            <div class="task-form__switch-field">
              <span>登记后启用</span>
              <ReSegmented v-model="form.enabled" :options="statusOptions" aria-label="自动调度状态" />
              <em class="task-form__help">关闭表示只登记台账，不进入自动调度</em>
            </div>
            <label
              v-if="form.scheduleType === 'CRON'"
              data-field="scheduleTime"
              class="task-form__field task-form__field--wide"
              :class="{ 'is-error': formErrors.scheduleTime }"
            >
              <span>cron 表达式<i class="task-form__req" aria-hidden="true">*</i></span>
              <ReCron
                v-model="form.scheduleTime"
                :preview-count="5"
                placeholder="6 段表达式，例如 0 0/30 * * * ?"
                @change="onCronChange"
              />
              <em v-if="formErrors.scheduleTime" class="task-form__error">{{ formErrors.scheduleTime }}</em>
              <em v-else class="task-form__help">保存前会按 6 段规则校验，也可在「日历」模式里按天点选</em>
            </label>
            <label
              v-else-if="form.scheduleType !== 'NONE'"
              data-field="scheduleTime"
              class="task-form__field task-form__field--wide"
              :class="{ 'is-error': formErrors.scheduleTime }"
            >
              <span>调度配置<i class="task-form__req" aria-hidden="true">*</i></span>
              <ReInput v-model="form.scheduleTime" placeholder="毫秒数，例如 60000" />
              <em v-if="formErrors.scheduleTime" class="task-form__error">{{ formErrors.scheduleTime }}</em>
              <em v-else class="task-form__help">固定频率 / 固定延迟填毫秒间隔</em>
            </label>
            <label class="task-form__field task-form__field--wide">
              <span>执行参数</span>
              <ReInput v-model="form.executeParam" type="textarea" :rows="2" placeholder="可选，执行器接收的原始参数，可直接粘贴 JSON" />
            </label>
          </div>
        </section>

        <section class="task-form__section">
          <h3>策略与告警</h3>
          <div class="task-form__grid">
            <label class="task-form__field">
              <span>失败重试</span>
              <ReInputNumber v-model="form.failRetry" :min="0" :max="5" controls-position="right" />
              <em v-if="formErrors.failRetry" class="task-form__error">{{ formErrors.failRetry }}</em>
            </label>
            <label class="task-form__field">
              <span>重试间隔（秒）</span>
              <ReInputNumber
                v-model="form.retryInterval"
                :min="0"
                :max="3600"
                controls-position="right"
                :disabled="Number(form.failRetry ?? 0) <= 0"
              />
              <em v-if="formErrors.retryInterval" class="task-form__error">{{ formErrors.retryInterval }}</em>
              <em class="task-form__help">0 为立即重试；需先设置失败重试次数</em>
            </label>
            <label class="task-form__field">
              <span>重试回调</span>
              <ReSelect
                v-model="form.retryCallbackBean"
                :data="executorOptions"
                :loading="executorLoading"
                :disabled="!executorReady || executorLoading"
                filterable
                clearable
                placeholder="每次重试前调用的处理器，留空不回调"
              />
              <em class="task-form__help">处理器名，未注册只记警告，不影响重试</em>
            </label>
            <label class="task-form__field">
              <span>异常回调</span>
              <ReSelect
                v-model="form.exceptionCallbackBean"
                :data="executorOptions"
                :loading="executorLoading"
                :disabled="!executorReady || executorLoading"
                filterable
                clearable
                placeholder="最终失败时调用的处理器，留空不回调"
              />
            </label>
            <label class="task-form__field">
              <span>执行超时（秒）</span>
              <ReInputNumber v-model="form.executeTimeout" :min="0" :max="3600" controls-position="right" />
              <em v-if="formErrors.executeTimeout" class="task-form__error">{{ formErrors.executeTimeout }}</em>
              <em class="task-form__help">0 为不限</em>
            </label>
            <label class="task-form__field">
              <span>告警类型</span>
              <ReSelect v-model="form.alarmType" :data="ALARM_TYPE_OPTIONS" />
              <em class="task-form__help">宿主按类型路由到对应实现，未接入只写运行日志</em>
            </label>
            <label
              class="task-form__field task-form__field--wide"
              data-field="alarmEmail"
              :class="{ 'is-error': formErrors.alarmEmail }"
            >
              <span>
                告警目标<i v-if="form.alarmType" class="task-form__req" aria-hidden="true">*</i>
              </span>
              <ReSelect
                v-model="alarmEmails"
                multiple
                filterable
                allow-create
                clearable
                collapse-tags
                :disabled="!form.alarmType"
                :placeholder="form.alarmType === 'WEBHOOK'
                  ? 'http(s):// 回调地址，接收 JSON POST'
                  : '失败时通知的邮箱，多个用逗号分隔'"
                style="width: 100%"
              />
              <em v-if="formErrors.alarmEmail" class="task-form__error">{{ formErrors.alarmEmail }}</em>
              <em v-else-if="form.alarmType" class="task-form__help">
                选了告警类型就必须给目标，否则任务失败时无接收方，只会在运行日志里留一行记录
              </em>
            </label>
            <label class="task-form__field task-form__field--wide">
              <span>说明</span>
              <ReInput v-model="form.desc" type="textarea" :rows="4" maxlength="200" placeholder="任务用途" />
            </label>
          </div>
        </section>
      </div>
    </ReDialog>

    <JobDetailDialog
      ref="detailRef"
      @edit="openEdit"
      @trigger="runNow"
      @logs="openLogs"
    />

    <JobFireTimesDialog ref="fireTimesRef" />
  </div>
</template>

<style scoped>
/*
 * 根节点挂 collect-page 与其余 11 个视图对齐，拿共享的 flex 列布局与间距。
 *
 * 这里对 ReTable 做了三处页内调整，都是「本页就该这样」，不动组件默认值：
 *  1) 关掉布局切换器（见模板 :layout-switch="false"）：调度台账只该以表格呈现，
 *     组件默认开着且 monitor 应用的 e2e 明确断言「默认可见」，
 *     所以只能按页关闭，不能翻组件默认值。
 *  2) 去掉外层卡片背景：台账直接铺在页面底上，不再套一层白卡。
 *     --rt-bg 同时被用来画行底色（--el-table-tr-bg-color），不能改它，
 *     只把外层 .re-table 自身的 background 置透明。
 *  3) 补回滚动条：ReTable 只在调用方传 layout-table 高度时表体才内滚，
 *     本页没传，而 .job-table 原先是 flex:1+min-height:0 —— 表格被压到容器高度、
 *     内容溢出且页面 overflow:visible，等于没有滚动条。
 *     改为按内容自然高度展开 + 页面纵向滚动，行为最可预期。
 */
.job-page {
  width: 100%;
  overflow-y: auto;
}

.job-batch-result {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--text-primary);
}
.job-batch-result details { flex-basis: 100%; }
.job-batch-result summary { cursor: pointer; }

.job-table {
  width: 100%;
  /* 不再吃掉剩余高度：让表格按内容撑开，由 .job-page 滚动 */
  flex: 0 0 auto;
  min-height: 0;
}

/*
 * 去背景要带祖先选择器：ReTable 自身的 `.re-table[data-v-child]` 与本文件的
 * `.job-table[data-v-parent]` 特异性相同（0,2,0），子组件样式在文档里靠后，
 * 同特异性下会盖掉本文件。加 `.job-page` 前缀提到 0,4,0 才稳。
 */
.job-page .job-table {
  background: transparent;
}

.job-load-state {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  flex: 0 0 auto;
  gap: 12px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.job-load-state__content {
  display: flex;
  flex-direction: column;
  flex: 1 1 240px;
  min-width: 0;
  gap: 2px;
  overflow-wrap: anywhere;
}

.job-load-state__content strong {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
}

.job-load-state--error .job-load-state__content strong,
.job-load-state__reason {
  color: var(--status-error-text);
}

/* 状态行底色：vxe 默认引擎；element 引擎的兼容分支也一并覆盖。
   停用优先于失败，避免关闭后的行同时被红/灰两色叠花。 */
.job-page .job-table :deep(tr.job-row--disabled td) {
  background-color: color-mix(in srgb, var(--bg-fill, var(--el-fill-color-lighter)) 78%, transparent) !important;
}

.job-page .job-table :deep(tr.job-row--failed td) {
  background-color:
    color-mix(in srgb, var(--status-error, var(--el-color-danger)) 7%, var(--bg-container)) !important;
}

.job-toolbar-selected,
.job-toolbar-hint {
  margin-left: 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.job-toolbar-hint {
  color: var(--el-color-warning);
}

/* 「更多」下拉里的删除项：与其余项同一行高，只用文字色区分危险级，不做整行红底（易与禁用态混淆） */
.job-action__danger {
  color: var(--el-color-danger);
}

/*
  「更多」触发按钮：复制 ReButton Square.vue 的方形按钮外观（30×30 / 圆角 / 边框同色）。
  不复用 .rs-btn 类的原因是那套样式是 Square.vue 的 scoped CSS，带自身作用域标记，
  在别的组件模板里写同名 class 拿不到。之所以不用 ReButton 组件，是为了让
  el-dropdown 拿到原生元素做触发器（见模板里的注释）。
  圆角：Square.vue 写死的是 10px，koi 令牌里没有 10 这一档，取最近的
  --el-radius-md(8px)；与旁边三个方形按钮有 2px 观感差，要完全对齐得改 UI 包本身，本页不越界改。
*/
.job-action__more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin: 0 4px;
  width: 30px;
  height: 30px;
  padding: 0;
  /* 原这几行用的是「var(--el-border-color, 写死 hex)」这种带 hex 兜底的写法，
     兜底色已去掉：koi 主题必定定义这些变量，留一份写死色反而在换肤 / 暗色下露出马脚（兜底色是亮色的） */
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-bg-color);
  color: var(--el-text-color-secondary);
  font-family: inherit;
  font-size: 14px;
  cursor: pointer;
  user-select: none;
  outline: none;
  flex-shrink: 0;
  transition: all var(--el-transition-duration, 0.2s) ease;
}

.job-action__more:hover:not(:disabled) {
  border-color: var(--el-color-primary-light-3);
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.job-action__more:active:not(:disabled) {
  transform: scale(0.92);
}

.job-action__more:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 键盘可达：原生 button 默认有焦点环，但这里用 transform 做按压反馈，
   焦点环会被 el-button 的样式压掉，显式补一圈 koi 焦点环 */
.job-action__more:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.task-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.task-form__type-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 类型卡片的组标题：与字段标题同档，必填星号跟字段共用一套口径 */
.task-form__type-title {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}

/*
 * 必填标记：手写表单没有 el-form 的 is-required 星号，这里自己补一个，
 * 与 ReForm Modern 布局的 ::before 同色同尺寸，两套表单看起来一致。
 */
.task-form__req {
  margin-left: 2px;
  color: var(--el-color-danger);
  font-size: 13px;
  font-style: normal;
  font-weight: 600;
  line-height: 1;
}

.task-form__type {
  display: grid;
  /*
    三张类型卡片（对象 / 脚本 / 片段）：按容器实际宽度自适应，不写死列数。
    写成 repeat(3, minmax(0,1fr)) 在窄弹层下会把三张卡各挤成 ~72px、文案折成竖线；
    auto-fit + minmax(200px,1fr) 的行为是：容器够宽就一行三列，~420px 两列，再窄一列，
    不会出现细条。判断依据是容器宽度而非视口宽度——弹层实际宽度受 dialog width 与
    视口双重约束，两者不一定同步，纯 media query 会判错。
  */
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
}

/* 类型卡片就是按钮本体：点一下即切换，不再在里面套开关 */
.task-form__type-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  text-align: left;
  border-radius: var(--el-radius-lg);
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color-overlay);
  cursor: pointer;
  /* 原写死 0.15s，改用 --el-transition-duration 与全站过渡同档 */
  transition:
    border-color var(--el-transition-duration, 0.2s) ease,
    background-color var(--el-transition-duration, 0.2s) ease;
}

.task-form__type-card:hover {
  border-color: color-mix(in srgb, var(--el-color-primary) 40%, var(--el-border-color-lighter));
}

.task-form__type-card.is-active {
  border-color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 8%, var(--el-bg-color-overlay));
}

.task-form__type-card strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
}

/*
 * 卡片标题行：图标 + 文字横排。
 *
 * 图标取 element-plus 里语义最接近的三个（对象=Box，脚本=Document，片段=MagicStick，
 * 后者对应「类名与方法签名由后端合成」）；尺寸锁 16px 并用 currentColor，
 * 未选中时跟标题同灰、选中后跟主色一起变，不额外引入第二种状态色。
 */
.task-form__type-head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--el-text-color-regular);
}

.task-form__type-card.is-active .task-form__type-head {
  color: var(--el-color-primary);
}

.task-form__type-head strong {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
}

.task-form__type-card.is-active strong {
  color: var(--el-color-primary);
}

/* 说明文字：排除标题行，否则标题行会被当成 12px 的次要文案 */
.task-form__type-card > span:not(.task-form__type-head) {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}

/*
  单个字段的纵向骨架（标题在上、控件在中、说明在下）。
  .task-form__switch-field 与 .task-form__engine 同构，一并在这里给基础排版，
  各自只再补对齐/间距——所以下面 .task-form__switch-field 只写了两条差异属性。
*/
.task-form__field,
.task-form__switch-field,
.task-form__engine {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

/* 语言选择行：与普通字段同构，占满整行（对象类型下整个 label 不渲染） */
.task-form__engine > span {
  font-size: 12px;
  font-style: normal;
  line-height: 1.5;
}

/* 四个分区（基本信息 / 代码正文 / 调度配置 / 策略与告警）：一个浅底卡片一块 */
.task-form__section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg);
  background: var(--el-bg-color-overlay);
}

.task-form__section h3 {
  margin: 0;
  color: var(--el-text-color-primary);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
}

/*
  字段网格：两列等宽，minmax(0,1fr) 允许内部控件收缩而不撑破列。
  窄屏塌成一列由文件末尾的 @media (max-width: 640px) 负责。
*/
.task-form__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;
}

/* 调度配置区的控件更宽（cron 输入框、参数文本域），给三列 */
.task-form__grid--schedule {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

/* 字段下方的补充说明：灰字小字，<em> 默认斜体要显式压掉 */
.task-form__help {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-style: normal;
  line-height: 1.5;
}

/* 字段标题（每个 task-form__field 的首个 span）：font-style: normal 是为了压掉
   嵌套 <em> 在部分主题下的斜体，与下方 .task-form__error 同一套口径。 */
.task-form__field > span {
  font-size: 12px;
  font-style: normal;
  line-height: 1.5;
}

/* 调度配置缺失时的内联错误：贴在字段下面，比 toast 更持久、也更靠近出错位置 */
.task-form__error {
  color: var(--el-color-danger);
  font-size: 12px;
  font-style: normal;
  line-height: 1.5;
}

.task-form__field.is-error > span {
  color: var(--el-color-danger);
}

.task-form__field--wide {
  grid-column: 1 / -1;
}

.task-form :deep(.re-cron .el-input__wrapper) {
  outline: none;
  box-shadow: 0 0 0 1px var(--el-border-color) inset !important;
}

.task-form :deep(.re-cron .el-input__wrapper:focus-within) {
  box-shadow: 0 0 0 1px var(--el-color-primary) inset !important;
}

.task-form :deep(.re-cron .el-input__inner) {
  outline: none;
}

.task-form__switch-field {
  justify-content: center;
  padding-bottom: 2px;
}

.task-form__switch-field .el-switch {
  --el-switch-on-color: var(--el-color-primary);
}

@media (max-width: 640px) {
  .task-form__type,
  .task-form__grid,
  .task-form__grid--schedule {
    grid-template-columns: 1fr;
  }

  .task-form__field--wide {
    grid-column: auto;
  }

  .task-form__switch-field {
    align-items: flex-start;
  }
}
</style>

