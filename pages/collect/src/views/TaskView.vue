<!--
  运行记录（原任务监控）：每一次运行 = 一条记录 = 一个运行ID。

  状态与触发方式是后端字符串常量（CollectTaskStatus / CollectTriggerType），
  这里只做展示映射，不参与业务判断；日志接口单次上限 1000 条，按执行顺序返回。
  翻页交给 ReTable 的 loader，查询条件走内置搜索区（ReSearch）：草稿值点「查询」才生效，
  「清理 7 天前」跟着最近一次真正生效的流程筛选走，避免按没提交的下拉值误删。

  行内三个出口：回放（按节点日志重演，纯动画不重跑）、采集结果（按运行ID 过滤）、
  节点日志（原始表格，排查时看细节）。
-->
<script setup lang="ts">
import { computed, onActivated, ref } from "vue";
import { getRouter, msgError, msgInfo, msgSuccess, msgWarning } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReEmpty from "@repo/ui/re-empty";
import ReTable from "@repo/ui/re-table";
import { useTableExport } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import ReCostText from "@repo/ui/re-cost-text";
import LogFullTextDialog from "../components/LogFullTextDialog.vue";
import RunReplayDialog from "../components/RunReplayDialog.vue";
import TaskQualityDialog from "../components/TaskQualityDialog.vue";
import TaskStatsDrawer from "../components/TaskStatsDrawer.vue";
import { cleanTasks, deleteTask, fetchTaskLogs, listFlows, pageTasks, runFlow, stopTask } from "../api/collectApi";
import { COLLECT_ACTIONS } from "../constants/actionColumns";
import { costMs, statusTagType, statusText, triggerText } from "../constants/taskStatus";
import { confirmAction, errText, useCollectView } from "../composables/useCollectView";
import type { RePageResult, ReTableAutoRefresh, ReTableColumn, ReTableLoadParams, ReTableSearchConfig } from "@repo/ui/re-table";
import type { CollectFlow, CollectTask, CollectTaskLog } from "../types/collect";

defineOptions({ name: "CollectRun" });

const STATUS_OPTIONS = [
  { label: "执行中", value: "RUNNING" },
  { label: "成功", value: "SUCCESS" },
  { label: "失败", value: "FAILURE" },
  { label: "已停止", value: "STOPPED" },
];

const TRIGGER_OPTIONS = [
  { label: "定时", value: "CRON" },
  { label: "手动", value: "MANUAL" },
  { label: "试运行", value: "TEST" },
];

/** 分页游标：查询条件不在这里，交给内置搜索区的 searchModel */
interface TaskQuery {
  page: number;
  pageSize: number;
}

const query = ref<TaskQuery>({ page: 1, pageSize: 20 });
/** 内置搜索区的草稿值，点「查询」时由 ReTable 合并进 loader 的 params */
const searchModel = ref<Record<string, unknown>>({
  collectTaskFlowId: "",
  collectTaskStatus: "",
  collectTaskTriggerType: "",
  collectTaskNo: "",
});

/**
 * 自动刷新交给 ReTable 的内置能力（工具栏计时器入口 + 浮层选档）。
 *
 * 档位只给"不刷新 / 5 秒 / 10 秒"三档：运行记录是人盯着看的列表，3s 太密
 * （接口是分页查询，打穿了没意义）、30s/60s 又长到看不出变化，5s/10s 刚好。
 * 挂载默认关闭（defaultOn 省略），用户选一次即可。
 */
const AUTO_REFRESH: ReTableAutoRefresh = {
  interval: 5000,
  intervals: [0, 5000, 10000],
};

const flows = ref<CollectFlow[]>([]);
const tableRef = ref<{ reload: () => void; goto: (page?: number) => void; clearAllSelection: () => void } | null>(null);

/**
 * 当前勾选的运行记录（跨页常驻勾选列回传），批量删除的输入。
 *
 * <p>与采集结果页（RecordView）同一套模式：勾选状态由 ReTable 常驻勾选列持有，
 * 翻页不丢；删完统一 clearAllSelection 收口。</p>
 */
const selected = ref<CollectTask[]>([]);

/** 回放弹窗选中的运行 */
const replayTask = ref<CollectTask | null>(null);
const replayVisible = ref(false);

/** 质量报告弹窗选中的运行 */
const qualityTask = ref<CollectTask | null>(null);
const qualityVisible = ref(false);

/** 执行统计抽屉：初选当前筛选的流程 */
const statsVisible = ref(false);

const { reload: reloadFlows } = useCollectView(async () => {
  flows.value = (await listFlows()) ?? [];
});

const flowOptions = computed(() =>
  flows.value.map(item => ({
    label: String(item.collectFlowName ?? item.collectFlowId),
    value: String(item.collectFlowId),
  })),
);

/** 最近一次取数真正生效的流程筛选：下拉改了没查之前不作数 */
const activeFlowId = ref("");

/** 清理历史任务的按钮文案：按是否限定流程给不同说法，标题与按钮文字共用一份 */
const cleanTitle = computed(() =>
  activeFlowId.value ? "清理该流程 7 天前的历史任务" : "清理全部流程 7 天前的历史任务",
);

/** 内置搜索区：必须是 computed，流程下拉的选项要跟着流程列表刷新 */
const SEARCH = computed<ReTableSearchConfig>(() => ({
  title: "搜索任务",
  filters: [
    {
      key: "collectTaskFlowId",
      label: "流程",
      type: "select",
      placeholder: "全部流程",
      options: flowOptions.value,
      attrs: { filterable: true },
    },
    { key: "collectTaskStatus", label: "状态", type: "select", placeholder: "全部状态", options: STATUS_OPTIONS },
    {
      key: "collectTaskTriggerType",
      label: "触发方式",
      type: "select",
      placeholder: "全部触发",
      options: TRIGGER_OPTIONS,
    },
    { key: "collectTaskNo", label: "任务号", type: "input", placeholder: "任务号模糊查询" },
  ],
}));

const columns = computed<ReTableColumn[]>(() => [
  { prop: "collectTaskNo", label: "运行ID", width: 180, slot: "no" },
  { prop: "collectTaskFlowName", label: "采集器", minWidth: 140, showOverflowTooltip: true },
  { prop: "collectTaskStatus", label: "状态", width: 92, slot: "status", align: "center" },
  { prop: "collectTaskTriggerType", label: "触发", width: 80, slot: "trigger", align: "center" },
  { prop: "collectTaskBeginTime", label: "开始时间", width: 176 },
  { prop: "collectTaskEndTime", label: "结束时间", width: 176 },
  { prop: "collectTaskCost", label: "耗时", width: 110, slot: "cost" },
  { prop: "collectTaskNodeCount", label: "节点/请求/结果", width: 126, slot: "counts", align: "center" },
  { prop: "collectTaskExecutorId", label: "执行器", width: 200, showOverflowTooltip: true },
  { prop: "collectTaskError", label: "错误", minWidth: 160, slot: "error", showOverflowTooltip: true },
  { prop: "action", label: "操作", width: 290, slot: "action", fixed: "right" },
]);

const logColumns = computed<ReTableColumn[]>(() => [
  { prop: "collectTaskLogNodeName", label: "节点", minWidth: 130, showOverflowTooltip: true },
  { prop: "collectTaskLogNodeId", label: "节点ID", width: 150, showOverflowTooltip: true },
  { prop: "collectTaskLogNodeShape", label: "类型", width: 90, align: "center" },
  { prop: "collectTaskLogIteration", label: "迭代", width: 66, slot: "iteration", align: "center" },
  { prop: "collectTaskLogStatus", label: "状态", width: 88, slot: "status", align: "center" },
  { prop: "collectTaskLogCost", label: "耗时", width: 86, slot: "cost" },
  { prop: "collectTaskLogMessage", label: "消息", minWidth: 160, showOverflowTooltip: true },
  { prop: "collectTaskLogOutput", label: "出参预览", minWidth: 220, showOverflowTooltip: true },
  { prop: "logFull", label: "全文", width: 84, slot: "logFull", align: "center", fixed: "right" },
]);

const logsVisible = ref(false);
const logs = ref<CollectTaskLog[]>([]);
const logsLoading = ref(false);
const logsTask = ref<CollectTask | null>(null);

/**
 * 日志全文弹层：表格里「消息」「出参预览」都受列宽与后端 COLUMN_LIMIT 截断，
 * 排查时看不到完整值，所以每行给一个「全文」入口（见 LogFullTextDialog）。
 */
const logFullVisible = ref(false);
const logFullTarget = ref<CollectTaskLog | null>(null);

function showLogFull(input: Record<string, unknown>): void {
  logFullTarget.value = input as unknown as CollectTaskLog;
  logFullVisible.value = true;
}

/** 导出上限：与采集结果页同口径（纯前端分页拉全，更大体量应由后端流式导出） */
const EXPORT_CAP = 5000;
/** 导出中的占位：防止连续点击导出多份 */
const exporting = ref(false);
/** 最近一次取数真正用到的筛选（导出与页面同一口径，草稿值不算数） */
const lastParams = ref<Record<string, unknown>>({});
/** 当前筛选下的总条数（导出前置判断与提示用） */
const countAll = ref(0);
const { exportToCsv } = useTableExport({ enabled: true });

async function loadTasks({ page, pageSize, params }: ReTableLoadParams): Promise<RePageResult> {
  activeFlowId.value = params.collectTaskFlowId ? String(params.collectTaskFlowId) : "";
  lastParams.value = { ...params };
  const page1 = await pageTasks({
    page,
    pageSize,
    collectTaskFlowId: params.collectTaskFlowId as string | undefined,
    collectTaskStatus: params.collectTaskStatus as string | undefined,
    collectTaskTriggerType: params.collectTaskTriggerType as string | undefined,
    collectTaskNo: params.collectTaskNo as string | undefined,
  });
  countAll.value = Number(page1.total ?? 0);
  return { total: page1.total, data: page1.rows as unknown as Record<string, unknown>[] };
}

/**
 * 导出当前筛选的运行记录为 CSV。
 *
 * <p>列与列表一致，但状态 / 触发方式 / 耗时 / 节点计数都换成**人能读的文本**：
 * 直接把 `SUCCESS`、毫秒数、`3 / 12 / 100` 导出去，拿到表格的人还得再翻译一遍。
 * 用与列表相同的筛选条件分页拉全，不新开后端口子。</p>
 */
async function exportCsv(): Promise<void> {
  if (exporting.value) {
    return;
  }
  if (!countAll.value) {
    msgInfo("当前筛选下没有可导出的运行记录");
    return;
  }
  if (countAll.value > EXPORT_CAP) {
    msgWarning(`当前筛选共 ${countAll.value} 条，超过前端导出上限 ${EXPORT_CAP} 条，请用流程 / 状态等缩小范围`);
    return;
  }
  exporting.value = true;
  try {
    const rows: CollectTask[] = [];
    const pageSize = 200;
    for (let pageNo = 1; rows.length < countAll.value; pageNo += 1) {
      const page1 = await pageTasks({
        page: pageNo,
        pageSize,
        collectTaskFlowId: lastParams.value.collectTaskFlowId as string | undefined,
        collectTaskStatus: lastParams.value.collectTaskStatus as string | undefined,
        collectTaskTriggerType: lastParams.value.collectTaskTriggerType as string | undefined,
        collectTaskNo: lastParams.value.collectTaskNo as string | undefined,
      });
      const batch = (page1.rows ?? []) as unknown as CollectTask[];
      rows.push(...batch);
      if (!batch.length) {
        break;
      }
    }
    await exportToCsv(rows.map(row => ({
      运行ID: row.collectTaskNo,
      采集器: row.collectTaskFlowName || flowOptions.value.find(item => item.value === String(row.collectTaskFlowId))?.label || "流程信息不可用",
      状态: statusText(row.collectTaskStatus),
      触发方式: triggerText(row.collectTaskTriggerType),
      开始时间: row.collectTaskBeginTime || "",
      结束时间: row.collectTaskEndTime || "",
      耗时: row.collectTaskCost == null ? "" : `${Math.round(Number(row.collectTaskCost) / 1000)} 秒`,
      节点数: row.collectTaskNodeCount ?? 0,
      请求数: row.collectTaskRequestCount ?? 0,
      结果数: row.collectTaskRecordCount ?? 0,
      执行器: row.collectTaskExecutorId || "",
      错误: row.collectTaskError || "",
    })), {
      filename: `运行记录_${flowOptions.value.find(item => item.value === activeFlowId.value)?.label || "全部流程"}_${Date.now()}`,
    });
    msgSuccess(`已导出 ${rows.length} 条运行记录`);
  } catch (error) {
    msgError(errText(error));
  } finally {
    exporting.value = false;
  }
}

/** 点「查询」：ReTable 自己会带新条件重载，本页只负责不在第一页时跳回去 */
function backToFirstPage(): void {
  if (query.value.page !== 1) {
    void tableRef.value?.goto(1);
  }
}

/** 点「重置」：内置搜索区只清值不取数，必须回到第一页重查一次 */
function reloadFromFirstPage(): void {
  void tableRef.value?.goto(1);
}

async function showLogs(input: Record<string, unknown>): Promise<void> {
  const task = input as unknown as CollectTask;
  logsVisible.value = true;
  logsTask.value = task;
  logsLoading.value = true;
  try {
    logs.value = (await fetchTaskLogs(task.collectTaskId)) ?? [];
  } catch (error) {
    logs.value = [];
    msgError(errText(error));
  } finally {
    logsLoading.value = false;
  }
}

/** 回放：只重演节点日志，不重跑采集 */
function openReplay(input: Record<string, unknown>): void {
  replayTask.value = input as unknown as CollectTask;
  replayVisible.value = true;
}

/** 质量报告：运行中的任务节点还没跑完，入口在行上禁用 */
function openQuality(input: Record<string, unknown>): void {
  qualityTask.value = input as unknown as CollectTask;
  qualityVisible.value = true;
}

/** 采集结果：按运行ID 过滤到这一次跑出来的东西 */
function gotoRecords(input: Record<string, unknown>): void {
  const task = input as unknown as CollectTask;
  void getRouter().push({ name: "CollectRecord", query: { taskId: String(task.collectTaskId) } });
}

/**
 * 深链预置筛选：采集器管理点「运行记录」带 flowId 过来。
 *
 * 写进 searchModel 再走一次 reload，等价于用户自己选了流程点查询——
 * 不自己拼 params 绕开 ReTable，否则「清理 7 天前」跟着 activeFlowId 走的逻辑会失配。
 */
function applyFlowDeepLink(): void {
  const flowId = getRouter().currentRoute.value.query?.flowId;
  if (!flowId) {
    return;
  }
  searchModel.value = { ...searchModel.value, collectTaskFlowId: String(flowId) };
  void tableRef.value?.goto(1);
}

async function removeTask(input: Record<string, unknown>): Promise<void> {
  const task = input as unknown as CollectTask;
  if (!(await confirmAction(`确认删除任务 ${task.collectTaskNo} 及其节点日志？`, "删除任务"))) {
    return;
  }
  try {
    await deleteTask(task.collectTaskId);
    msgSuccess("任务已删除");
    tableRef.value?.reload();
  } catch (error) {
    msgError(errText(error));
  }
}

/** 正在重新运行的运行ID（防重复点击） */
const rerunningIds = ref<Record<number, boolean>>({});

/** 正在停止的运行ID（防重复点击） */
const stoppingIds = ref<Record<number, boolean>>({});

/**
 * 失败重跑：按采集器当前配置发起一次新运行（生成新的运行ID）。
 * 只对失败行开放——成功/运行中的行重跑意义不大，需要时用采集器管理页的「运行」。
 */
async function rerunTask(input: Record<string, unknown>): Promise<void> {
  const task = input as unknown as CollectTask;
  if (rerunningIds.value[task.collectTaskId]) {
    return;
  }
  const flowName =
    task.collectTaskFlowName ||
    flowOptions.value.find(item => item.value === String(task.collectTaskFlowId))?.label ||
    `流程 ${task.collectTaskFlowId}`;
  if (!(await confirmAction(`按当前配置重新运行「${flowName}」？将生成新的运行ID。`, "重新运行"))) {
    return;
  }
  rerunningIds.value = { ...rerunningIds.value, [task.collectTaskId]: true };
  try {
    const created = await runFlow({ collectFlowId: task.collectTaskFlowId });
    msgSuccess(`已提交运行，运行ID ${created?.collectTaskNo ?? ""}`);
    tableRef.value?.reload();
  } catch (error) {
    msgError(errText(error));
  } finally {
    const next = { ...rerunningIds.value };
    delete next[task.collectTaskId];
    rerunningIds.value = next;
  }
}

/** ReTable 勾选列回传：跨页保持，翻页/筛选变化时由 ReTable 重新回传 */
function pickSelection(rows: Record<string, unknown>[]): void {
  selected.value = rows as unknown as CollectTask[];
}

/**
 * 停止一次运行中的任务。
 *
 * <p>运行记录的读数是「这件事跑成什么样」，卡住的运行如果只能去设计器里停，
 * 人就得多切一次页面才能止损。这里按行给停止入口（只对 RUNNING 行渲染），
 * 二次确认里写明「已产出的结果保留」，避免被当成回滚。</p>
 */
async function stopRunning(input: Record<string, unknown>): Promise<void> {
  const task = input as unknown as CollectTask;
  if (stoppingIds.value[task.collectTaskId]) {
    return;
  }
  const flowName =
    task.collectTaskFlowName ||
    flowOptions.value.find(item => item.value === String(task.collectTaskFlowId))?.label ||
    "该运行";
  if (!(await confirmAction(
    `确认停止「${flowName}」这次运行（${task.collectTaskNo}）？已产出的采集结果保留，未执行的节点不再调度。`,
    "停止运行",
  ))) {
    return;
  }
  stoppingIds.value = { ...stoppingIds.value, [task.collectTaskId]: true };
  try {
    const stopped = await stopTask(task.collectTaskId);
    if (stopped) {
      msgSuccess("已请求停止，状态以列表刷新结果为准");
    } else {
      msgError("停止未被受理，请刷新核对运行状态后再试");
    }
    tableRef.value?.reload();
  } catch (error) {
    msgError(errText(error));
  } finally {
    const next = { ...stoppingIds.value };
    delete next[task.collectTaskId];
    stoppingIds.value = next;
  }
}

/**
 * 批量删除勾选的运行记录。
 *
 * <p>逐个删 + 逐行报错，任一失败不中断整批（与调度作业页 JobView 的批量删除同款模式）：
 * 运行记录接口只有单条删除，没有批量端点，串行逐条删是既定做法。</p>
 */
async function removeSelected(): Promise<void> {
  const rows = selected.value;
  if (!rows.length) {
    msgInfo("请先勾选要删除的运行记录");
    return;
  }
  if (!(await confirmAction(`确认删除勾选的 ${rows.length} 个运行记录及其节点日志？`, "批量删除"))) {
    return;
  }
  let done = 0;
  for (const task of rows) {
    try {
      await deleteTask(task.collectTaskId);
      done++;
    } catch (error) {
      msgError(`任务 ${task.collectTaskNo}：${errText(error)}`);
    }
  }
  msgSuccess(`已删除 ${done} 个运行记录`);
  clearSelection();
  tableRef.value?.reload();
}

/** 清空勾选：本地 selected 与 ReTable 常驻勾选列一起清 */
function clearSelection(): void {
  selected.value = [];
  tableRef.value?.clearAllSelection();
}

async function cleanHistory(): Promise<void> {
  const flowId = activeFlowId.value;
  const scope = flowId ? `流程「${flowOptions.value.find(item => item.value === flowId)?.label ?? flowId}」` : "全部流程";
  if (!(await confirmAction(`确认清理 ${scope} 7 天前的历史任务？`, "清理历史"))) {
    return;
  }
  try {
    const removed = await cleanTasks(flowId ? Number(flowId) : undefined, 7);
    msgInfo(`已清理 ${removed} 条历史任务`);
    tableRef.value?.reload();
  } catch (error) {
    msgError(errText(error));
  }
}

/** keep-alive 命中后挂载只跑一次，重进页面靠激活钩子取新数据 */
let firstActivation = true;
onActivated(() => {
  if (firstActivation) {
    firstActivation = false;
    applyFlowDeepLink();
    return;
  }
  void reloadFlows();
  tableRef.value?.reload();
});

</script>

<template>
  <div class="collect-page">
    <ReTable
      ref="tableRef"
      class="collect-card"
      table-id="collect-task"
      :layout-table="{ fill: true }"
      :loader="loadTasks"
      :params="query"
      :columns="columns"
      row-key="collectTaskId"
      show-selection
      v-model:page="query.page"
      v-model:page-size="query.pageSize"
      v-model:search-model="searchModel"
      :search="SEARCH"
      :page-sizes="[10, 20, 50, 100]"
      :auto-refresh="AUTO_REFRESH"
      empty-text="暂无运行记录，去「采集器管理」运行一个采集器"
      stripe
      @selection-change="pickSelection"
      @search="backToFirstPage"
      @search-reset="reloadFromFirstPage"
    >
      <template #empty>
        <ReEmpty description="暂无运行记录，去「采集器管理」运行一个采集器" :image-size="72" />
      </template>
      <template #toolbar>
        <ReButton icon="DataAnalysis" tip="执行统计：成功率 / 趋势 / 节点耗时" @click="statsVisible = true">统计</ReButton>
        <ReButton
          icon="Download"
          layout="square"
          :loading="exporting"
          :disabled="!countAll || exporting"
          tip="导出当前筛选的全部运行记录为 CSV（最多 5000 条）"
          @click="exportCsv"/>
        <ReButton
          icon="Delete"
          type="danger"
          layout="square"
          :tip="cleanTitle"
          @click="cleanHistory"/>
        <template v-if="selected.length">
          <span class="collect-hint">已选 {{ selected.length }} 项</span>
          <ReButton
            icon="Delete"
            type="danger"
            layout="square"
            tip="删除勾选的运行记录"
            @click="removeSelected"/>
          <ReButton icon="CircleClose" tip="清空选择" @click="clearSelection">清空选择</ReButton>
        </template>
      </template>

      <template #no="{ row }">
        <span class="collect-cell-mono">{{ row.collectTaskNo }}</span>
      </template>
      <template #status="{ row }">
        <ReTag  :type="statusTagType(row.collectTaskStatus)" effect="plain">
          {{ statusText(row.collectTaskStatus) }}
        </ReTag>
      </template>
      <template #trigger="{ row }">{{ triggerText(row.collectTaskTriggerType) }}</template>
      <template #cost="{ row }">
        <span title="本次运行从开始到结束的耗时；大数自动进位为分钟/小时，不含排队等待">
          <ReCostText :cost="costMs(row.collectTaskCost)" />
        </span>
      </template>
      <template #counts="{ row }">
        {{ row.collectTaskNodeCount ?? 0 }} / {{ row.collectTaskRequestCount ?? 0 }} /
        {{ row.collectTaskRecordCount ?? 0 }}
      </template>
      <template #error="{ row }">
        <span v-if="row.collectTaskError" class="collect-err">{{ row.collectTaskError }}</span>
        <span v-else class="collect-err-none">—</span>
      </template>
      <template #action="{ row }">
        <ReButton v-bind="COLLECT_ACTIONS.replay" layout="square" @click="openReplay(row)"/>
        <ReButton
          v-bind="COLLECT_ACTIONS.taskQuality"
          layout="square"
          :disabled="row.collectTaskStatus === 'RUNNING'"
          @click="openQuality(row)"
        />
        <ReButton v-bind="COLLECT_ACTIONS.records" layout="square" @click="gotoRecords(row)"/>
        <ReButton v-bind="COLLECT_ACTIONS.logs" layout="square" @click="showLogs(row)"/>
        <ReButton
          v-if="row.collectTaskStatus === 'RUNNING'"
          v-bind="COLLECT_ACTIONS.stopRun"
          layout="square"
          :loading="stoppingIds[row.collectTaskId]"
          @click="stopRunning(row)"
        />
        <ReButton
          v-if="row.collectTaskStatus === 'FAILURE'"
          v-bind="COLLECT_ACTIONS.rerunTask"
          layout="square"
          :loading="rerunningIds[row.collectTaskId]"
          @click="rerunTask(row)"
        />
        <ReButton v-bind="COLLECT_ACTIONS.deleteRun" layout="square" @click="removeTask(row)"/>
      </template>
    </ReTable>

    <ReDialog
      class="collect-visual-shell"
      v-model="logsVisible"
      :title="`节点日志 · ${logsTask?.collectTaskNo || ''}`"
      width="920px"
      top="6vh"
      footer-hidden
    >
      <ReTable
        table-id="collect-task-logs"
        :loading="logsLoading"
        :data="logs"
        :columns="logColumns"
        :config="{ selection: { enable: false } }"
        :pagination="false"
        :layout-table="{ fill: true }"
        row-key="collectTaskLogId"
        empty-text="该任务暂无节点日志"
        stripe
      >
        <template #empty>
          <ReEmpty description="该任务暂无节点日志" :image-size="72" />
        </template>
        <template #status="{ row }">
          <ReTag  :type="statusTagType(row.collectTaskLogStatus)" effect="plain">
            {{ statusText(row.collectTaskLogStatus) }}
          </ReTag>
        </template>
        <template #cost="{ row }">
          <ReCostText :cost="costMs(row.collectTaskLogCost)" />
        </template>
        <template #iteration="{ row }">
          {{ row.collectTaskLogIteration == null ? "—" : Number(row.collectTaskLogIteration) + 1 }}
        </template>
        <template #logFull="{ row }">
          <ReButton layout="square" icon="Document" tip="看这条节点日志的完整消息与出参" @click="showLogFull(row)"/>
        </template>
      </ReTable>
    </ReDialog>

    <LogFullTextDialog v-model="logFullVisible" :log="logFullTarget"/>

    <RunReplayDialog v-model="replayVisible" :task="replayTask" />

    <TaskQualityDialog v-model="qualityVisible" :task="qualityTask" />

    <TaskStatsDrawer v-model="statsVisible" :flow-id="activeFlowId ? Number(activeFlowId) : null" />
  </div>
</template>

<style scoped>
/* 失败原因列表里直接可读：红色摘要 + 列宽截断 + tooltip 兜底，完整信息仍走「节点日志」 */
.collect-err {
  color: var(--status-error);
}
.collect-err-none {
  color: var(--text-tertiary);
}
</style>
