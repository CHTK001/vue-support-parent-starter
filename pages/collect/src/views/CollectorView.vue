<!-- 采集工作台：服务端分页清单与当前对象详情，复用已有流程、调度和排查能力。 -->
<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from "vue";
import { ElDropdown, ElDropdownItem, ElDropdownMenu } from "element-plus";
import { getRouter, msgError, msgSuccess, msgWarning } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReCron from "@repo/ui/re-cron";
import ReDrawer from "@repo/ui/re-drawer";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReIcon from "@repo/ui/re-icon";
import ReTable from "@repo/ui/re-table";
import ReStatusIndicator from "@repo/ui/re-status-indicator";
import ReTag from "@repo/ui/re-tag";
import ReTime from "@repo/ui/re-time";
import type {
  RePageResult,
  ReTableColumn,
  ReTableLoadParams,
  ReTableSearchConfig,
  ReTableToolbarConfig,
} from "@repo/ui/re-table";
import FlowDesignDialog from "../components/FlowDesignDialog.vue";
import FlowEditDialog from "../components/FlowEditDialog.vue";
import FlowPreviewDialog from "../components/FlowPreviewDialog.vue";
import CollectorConfigDialog from "../components/CollectorConfigDialog.vue";
import FlowVersionDrawer from "../components/FlowVersionDrawer.vue";
import TaskStatsDrawer from "../components/TaskStatsDrawer.vue";
import {
  copyFlow,
  deleteFlow,
  fetchCategoryOptions,
  getFlow,
  pageFlows,
  pageTasks,
  pageWorkbench,
  runFlow,
  setFlowStatus,
  workbenchUnavailable,
} from "../api/collectApi";
import {
  costMs,
  statusTagType,
  statusText,
  triggerText,
} from "../constants/taskStatus";
import { COLLECT_ACTIONS } from "../constants/actionColumns";
import {
  confirmAction,
  errText,
  useCollectView,
} from "../composables/useCollectView";
import type {
  CollectFlow,
  CollectOption,
  CollectRunSummary,
} from "../types/collect";

defineOptions({ name: "CollectCollector" });
type CollectorRow = CollectFlow & { recentTasks: CollectRunSummary[] };
const rows = ref<CollectorRow[]>([]);
const categories = ref<CollectOption[]>([]);
const selectedId = ref<number | null>(null);
const selected = computed(
  () =>
    rows.value.find((row) => row.collectFlowId === selectedId.value) ?? null,
);
const latest = (flow: CollectorRow) => flow.recentTasks[0];
const categoryName = (flow: CollectFlow) =>
  flow.collectFlowCategoryName || "未分类";
const tableRef = ref<{
  reload: () => Promise<void>;
  goto: (page?: number) => void;
  clearAllSelection: () => void;
} | null>(null);
const searchModel = ref<Record<string, unknown>>({
  keyword: "",
  categoryId: "",
  status: "",
  lastRunStatus: "",
});
const loadError = ref("");
const collectorsLoading = ref(false);
const reloadPending = ref(false);
const hasLoadedCollectors = ref(false);
const retryLoading = computed(() => collectorsLoading.value || reloadPending.value);
let collectorRequest = 0;
const legacyBackend = ref(false);
const total = ref(0);
const activeTab = ref("概览");
const mobileDetail = ref(false);
const fullDetail = ref<CollectFlow | null>(null);
const detailLoading = ref(false);
let detailRequest = 0;
const runningIds = ref<Record<number, boolean>>({});
const scheduleIds = ref<Record<number, boolean>>({});
const designVisible = ref(false);
const designFlowId = ref<number | null>(null);
const editVisible = ref(false);
const editFlowId = ref<number | null>(null);
const previewVisible = ref(false);
const previewFlowId = ref<number | null>(null);
const configVisible = ref(false);
const configPanel = ref("variable");
const configTrigger = ref<{ $el?: HTMLElement } | null>(null);
const configDropdownVisible = ref(false);
let pendingConfigPanel: string | null = null;
let configOpenSequence = 0;
const statsVisible = ref(false);
const versionsVisible = ref(false);
const compactActions = ref(window.matchMedia("(max-width: 600px)").matches);
const actionMedia = window.matchMedia("(max-width: 600px)");
function updateActionMedia(): void {
  compactActions.value = actionMedia.matches;
}
onMounted(() => actionMedia.addEventListener("change", updateActionMedia));
onUnmounted(() => actionMedia.removeEventListener("change", updateActionMedia));

useCollectView(async () => {
  categories.value = (await fetchCategoryOptions()) ?? [];
});
const SEARCH = computed<ReTableSearchConfig>(() => ({
  title: "筛选采集器",
  showRefreshBtn: false,
  filters: [
    {
      key: "keyword",
      label: legacyBackend.value ? "名称" : "名称或编码",
      type: "input",
      placeholder: legacyBackend.value ? "按名称搜索" : "搜索采集器",
    },
    {
      key: "categoryId",
      label: "分类",
      type: "select",
      options: categories.value.map((item) => ({
        label: item.label,
        value: String(item.value),
      })),
    },
    {
      key: "status",
      label: "自动调度",
      type: "select",
      options: [
        { label: "已启用", value: "1" },
        { label: "已停用", value: "0" },
      ],
    },
    ...(!legacyBackend.value
      ? [
          {
            key: "lastRunStatus",
            label: "最近运行",
            type: "select" as const,
            options: [
              { label: "运行中", value: "RUNNING" },
              { label: "成功", value: "SUCCESS" },
              { label: "失败", value: "FAILURE" },
              { label: "已停止", value: "STOPPED" },
              { label: "已跳过", value: "SKIPPED" },
              { label: "尚未运行", value: "NONE" },
            ],
          },
        ]
      : []),
  ],
}));
const columns = computed<ReTableColumn[]>(() => [
  { prop: "collectFlowName", label: "采集器", minWidth: 200, slot: "name" },
  /* 状态独立成列：启用/停用 + 呼吸灯点，最近五次运行的点一起收在这一列底部 */
  { prop: "collectFlowStatus", label: "状态", width: 116, slot: "status" },
  { prop: "lastRun", label: "最近运行", minWidth: 160, slot: "lastRun" },
  { prop: "collectFlowCron", label: "自动调度", width: 155, slot: "schedule" },
  {
    prop: "collectFlowRecordCount",
    label: "累计产出",
    width: 110,
    slot: "counts",
  },
  {
    prop: "action",
    label: "操作",
    width: compactActions.value ? 56 : 200,
    fixed: "right",
    slot: "action",
  },
]);
const toolbarConfig: ReTableToolbarConfig = {
  position: "top",
  batchDelete: {
    enabled: true,
    tip: "批量删除",
    confirmMessage: "删除选中的采集器？运行记录与采集结果会保留。",
    handler: batchDeleteFlows,
  },
};

async function loadCollectors({
  page,
  pageSize,
  params,
}: ReTableLoadParams): Promise<RePageResult> {
  const request = ++collectorRequest;
  collectorsLoading.value = true;
  try {
    let result;
    if (!legacyBackend.value) {
      try {
        result = await pageWorkbench({
          page,
          pageSize,
          keyword: String(params.keyword ?? ""),
          categoryId: String(params.categoryId ?? ""),
          status: String(params.status ?? ""),
          lastRunStatus: String(params.lastRunStatus ?? ""),
        });
      } catch (error) {
        if (!workbenchUnavailable(error)) throw error;
        legacyBackend.value = true;
      }
    }
    if (!result) {
      // 旧部署仍走真实分页接口，只查本页流程；最近状态筛选需要新后端，不能在页内伪装全局筛选。
      const flows = await pageFlows({
        page,
        pageSize,
        collectFlowName: String(params.keyword ?? ""),
        collectFlowCategoryId: String(params.categoryId ?? ""),
        collectFlowStatus: String(params.status ?? ""),
      });
      const summaries = new Map<number, CollectRunSummary[]>();
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(4, flows.rows.length) }, async () => {
          while (next < flows.rows.length) {
            const flow = flows.rows[next++];
            const tasks = await pageTasks({
              page: 1,
              pageSize: 5,
              collectTaskFlowId: flow.collectFlowId,
            });
            summaries.set(
              flow.collectFlowId,
              tasks.rows.map((task) => ({
                id: task.collectTaskId,
                no: task.collectTaskNo,
                status: task.collectTaskStatus,
                triggerType: task.collectTaskTriggerType,
                beginTime: task.collectTaskBeginTime,
                cost: task.collectTaskCost,
                recordCount: task.collectTaskRecordCount,
                error: task.collectTaskError,
              })),
            );
          }
        }),
      );
      result = {
        ...flows,
        rows: flows.rows.map((flow) => ({
          flow,
          recentTasks: summaries.get(flow.collectFlowId) ?? [],
        })),
      };
    }
    const nextRows = result.rows.map((item) => ({
      ...item.flow,
      recentTasks: item.recentTasks ?? [],
    }));
    if (request === collectorRequest) {
      rows.value = nextRows;
      total.value = result.total;
      hasLoadedCollectors.value = true;
      if (!rows.value.some((row) => row.collectFlowId === selectedId.value))
        selectedId.value = rows.value[0]?.collectFlowId ?? null;
      loadError.value = "";
    }
    return {
      total: result.total,
      data: nextRows as unknown as Record<string, unknown>[],
    };
  } catch (error) {
    if (request === collectorRequest) loadError.value = errText(error);
    throw error;
  } finally {
    if (request === collectorRequest) collectorsLoading.value = false;
  }
}
async function reload(): Promise<void> {
  if (retryLoading.value || !tableRef.value) return;
  // ReTable 会先让帧再取数；同步锁住重试，避免这一帧内重复点击发出两次请求。
  reloadPending.value = true;
  try {
    await tableRef.value.reload();
  } catch (error) {
    loadError.value = errText(error);
  } finally {
    reloadPending.value = false;
  }
}
function select(flow: CollectorRow): void {
  selectedId.value = flow.collectFlowId;
  activeTab.value = "概览";
  if (window.matchMedia("(max-width: 1440px)").matches)
    mobileDetail.value = true;
}
function asFlow(input: unknown): CollectorRow {
  return input as CollectorRow;
}
function formatLarge(value: unknown): string {
  return Number(value ?? 0).toLocaleString("zh-CN");
}
function idleText(flow: CollectFlow): string {
  return flow.collectFlowExecCount > 0 || flow.collectFlowLastExecTime
    ? "历史记录已清理"
    : "尚未运行";
}
function openDesign(id: number | null): void {
  designFlowId.value = id;
  designVisible.value = true;
}
function openEdit(flow: CollectFlow): void {
  editFlowId.value = flow.collectFlowId;
  editVisible.value = true;
}
function openPreview(flow: CollectFlow): void {
  previewFlowId.value = flow.collectFlowId;
  previewVisible.value = true;
}
function openConfig(panel: string): void {
  configOpenSequence++;
  pendingConfigPanel = null;
  configPanel.value = panel;
  configVisible.value = true;
}
/** Dropdown 先释放自己的焦点层，再打开资源弹窗，避免菜单回焦覆盖弹窗初焦点。 */
function requestConfig(panel: string): void {
  if (configDropdownVisible.value) pendingConfigPanel = panel;
  else openConfig(panel);
}
async function onConfigDropdownVisible(visible: boolean): Promise<void> {
  configDropdownVisible.value = visible;
  if (visible || pendingConfigPanel === null) return;
  const panel = pendingConfigPanel;
  const sequence = ++configOpenSequence;
  pendingConfigPanel = null;
  await nextTick();
  if (!viewActive || sequence !== configOpenSequence) return;
  openConfig(panel);
}
function restoreConfigFocus(): void {
  if (!viewActive || configVisible.value) return;
  const trigger = configTrigger.value?.$el;
  if (
    trigger instanceof HTMLButtonElement &&
    trigger.isConnected &&
    trigger.getClientRects().length
  ) {
    trigger.focus({ preventScroll: true });
  }
}
function gotoRuns(flow: CollectFlow): void {
  void getRouter().push({
    name: "CollectRun",
    query: { flowId: String(flow.collectFlowId) },
  });
}
function gotoRecords(flow: CollectorRow): void {
  const task = latest(flow);
  void getRouter().push({
    name: "CollectRecord",
    query: task
      ? { flowId: String(flow.collectFlowId), taskId: String(task.id) }
      : { flowId: String(flow.collectFlowId) },
  });
}
async function runNow(flow: CollectFlow): Promise<void> {
  if (runningIds.value[flow.collectFlowId]) return;
  runningIds.value[flow.collectFlowId] = true;
  try {
    const task = await runFlow({ collectFlowId: flow.collectFlowId });
    msgSuccess(`已提交运行，运行 ID ${task?.collectTaskNo ?? ""}`);
    reload();
  } catch (error) {
    msgError(errText(error));
  } finally {
    delete runningIds.value[flow.collectFlowId];
  }
}
async function toggleSchedule(flow: CollectFlow): Promise<void> {
  if (scheduleIds.value[flow.collectFlowId]) return;
  const enable = flow.collectFlowStatus !== 1;
  if (enable && !flow.collectFlowCron) {
    openEdit(flow);
    msgWarning("先配置调度时间，再启用自动运行");
    return;
  }
  if (
    !enable &&
    !(await confirmAction(
      `停用「${flow.collectFlowName}」的自动调度？正在运行的任务不受影响。`,
      "停用自动调度",
    ))
  )
    return;
  scheduleIds.value[flow.collectFlowId] = true;
  try {
    await setFlowStatus(flow.collectFlowId, enable ? 1 : 0);
    msgSuccess(enable ? "已启用自动调度" : "已停用自动调度");
    reload();
  } catch (error) {
    msgError(errText(error));
  } finally {
    delete scheduleIds.value[flow.collectFlowId];
  }
}
async function doCopy(flow: CollectFlow): Promise<void> {
  if (
    !(await confirmAction(
      `复制采集器「${flow.collectFlowName}」？副本保持停用。`,
      "复制采集器",
    ))
  )
    return;
  try {
    const copy = await copyFlow(flow.collectFlowId);
    msgSuccess(`已复制为「${copy.collectFlowName}」`);
    reload();
  } catch (error) {
    msgError(errText(error));
  }
}
async function doDelete(flow: CollectFlow): Promise<void> {
  if (
    !(await confirmAction(
      `删除「${flow.collectFlowName}」？运行记录与采集结果会保留。`,
      "删除采集器",
    ))
  )
    return;
  try {
    await deleteFlow(flow.collectFlowId);
    msgSuccess("采集器已删除");
    reload();
  } catch (error) {
    msgError(errText(error));
  }
}
async function batchDeleteFlows(
  items: Record<string, unknown>[],
): Promise<void> {
  let success = 0;
  for (const row of items) {
    try {
      await deleteFlow(asFlow(row).collectFlowId);
      success++;
    } catch (error) {
      msgError(`${asFlow(row).collectFlowName}：${errText(error)}`);
    }
  }
  if (success) msgSuccess(`已删除 ${success} 个采集器`);
  tableRef.value?.clearAllSelection();
  reload();
}
function more(command: string, flow: CollectorRow): void {
  if (command === "design") openDesign(flow.collectFlowId);
  else if (command === "run") void runNow(flow);
  else if (command === "edit") openEdit(flow);
  else if (command === "preview") openPreview(flow);
  else if (command === "runs") gotoRuns(flow);
  else if (command === "records") gotoRecords(flow);
  else if (command === "schedule") void toggleSchedule(flow);
  else if (command === "copy") void doCopy(flow);
  else if (command === "delete") void doDelete(flow);
}
watch(selected, async (current) => {
  const requestId = ++detailRequest;
  fullDetail.value = null;
  if (!current) {
    detailLoading.value = false;
    return;
  }
  detailLoading.value = true;
  try {
    const flow = await getFlow(current.collectFlowId);
    if (requestId === detailRequest) fullDetail.value = flow;
  } catch (error) {
    if (requestId === detailRequest) msgError(errText(error));
  } finally {
    if (requestId === detailRequest) detailLoading.value = false;
  }
});
const detail = computed(() => fullDetail.value ?? selected.value);
let viewActive = true;
function applyDeepLink(): void {
  if (!viewActive) return;
  const route = getRouter().currentRoute.value;
  if (
    ![
      "CollectCollector",
      "CollectDesignAlias",
      "CollectVariableAlias",
      "CollectFunctionAlias",
      "CollectNoticeAlias",
    ].includes(String(route.name))
  )
    return;
  const query = route.query;
  const id = Number(query.flowId ?? query.design ?? 0);
  if (id) openDesign(id);
  else if (query.panel) openConfig(String(query.panel));
}
let firstActivate = true;
onActivated(() => {
  viewActive = true;
  if (firstActivate) firstActivate = false;
  else reload();
  applyDeepLink();
});
onDeactivated(() => {
  viewActive = false;
  configOpenSequence++;
  pendingConfigPanel = null;
  configVisible.value = false;
});
watch(() => getRouter().currentRoute.value.fullPath, applyDeepLink, {
  immediate: true,
  flush: "post",
});
</script>

<template>
  <div class="collector-workbench">
    <ReErrorState
      v-if="loadError && rows.length"
      size="compact"
      title="采集器加载失败，当前显示上次成功结果"
      :description="loadError"
      :loading="retryLoading"
      retry-text="重试"
      @retry="reload"
    />
    <p v-if="legacyBackend" class="compatibility-note">
      当前服务暂不支持按最近运行筛选。采集器与运行记录均来自实际数据，可按名称、分类与调度状态查询。
    </p>
    <div class="workbench-layout" :class="{ 'has-context': selected }">
      <ReTable
        ref="tableRef"
        class="collector-table"
        table-id="collect-workbench"
        :loader="loadCollectors"
        :columns="columns"
        v-model:search-model="searchModel"
        :search="SEARCH"
        :toolbar-config="toolbarConfig"
        :page-size="20"
        :page-sizes="[10, 20, 50, 100]"
        :pagination="hasLoadedCollectors && !loadError"
        :layout-table="{ fill: true }"
        row-key="collectFlowId"
        :stripe="false"
        @search-reset="tableRef?.goto(1)"
      >
        <template #toolbar>
          <span class="list-caption">{{ loadError ? "加载失败，数量未更新" : hasLoadedCollectors ? `共 ${total} 个采集器` : "正在加载采集器" }}</span>
          <ReButton icon="Refresh" :loading="retryLoading" :disabled="retryLoading" @click="reload">刷新</ReButton>
          <ElDropdown
            trigger="click"
            @command="(command: string) => requestConfig(command)"
            @visible-change="onConfigDropdownVisible"
            ><ReButton ref="configTrigger" icon="Setting">资源与设置</ReButton
            ><template #dropdown
              ><ElDropdownMenu>
                <ElDropdownItem command="global">全局配置总览</ElDropdownItem
                ><ElDropdownItem command="settings">运行参数</ElDropdownItem>
                <ElDropdownItem command="variable" divided
                  >全局变量</ElDropdownItem
                ><ElDropdownItem command="function">函数库</ElDropdownItem
                ><ElDropdownItem command="notice">执行通知</ElDropdownItem>
                <ElDropdownItem command="delivery" divided
                  >投递与订阅</ElDropdownItem
                >
              </ElDropdownMenu></template
            ></ElDropdown
          >
          <ReButton type="primary" icon="Plus" @click="openDesign(null)"
            >新建采集器</ReButton
          >
        </template>
        <template #empty>
          <ReErrorState
            v-if="loadError"
            title="采集器加载失败"
            :description="loadError"
            :loading="retryLoading"
            retry-text="重试"
            @retry="reload"
          />
          <ReEmpty v-else-if="hasLoadedCollectors" description="没有匹配的采集器，可调整筛选或新建一个流程" />
        </template>
        <template #name="{ row }"
          ><button
            class="collector-name"
            :class="{ 'is-selected': selectedId === row.collectFlowId }"
            @click="select(asFlow(row))"
          >
            <span class="object-mark"><ReIcon name="Share" :size="17" /></span
            ><span
              ><strong>{{ row.collectFlowName }}</strong
              ><small
                >{{ categoryName(asFlow(row)) }} ·
                {{ row.collectFlowCode }}</small
              ></span
            >
          </button></template
        >
        <template #status="{ row }"
          ><div class="status-cell">
            <span class="status-line"
              ><ReStatusIndicator
                :type="row.collectFlowStatus === 1 ? 'success' : 'info'"
                :pulse="row.collectFlowStatus === 1 || row.running"
              /><span>{{ row.collectFlowStatus === 1 ? "已启用" : "已停用" }}</span></span
            >
            <div
              v-if="row.recentTasks.length"
              class="run-trend"
              aria-label="最近五次运行"
            >
              <span
                v-for="task in row.recentTasks"
                :key="task.id"
                :class="`trend-${task.status.toLowerCase()}`"
                :title="`${task.no} · ${statusText(task.status)}`"
              />
            </div></div
        ></template>
        <template #lastRun="{ row }"
          ><div class="run-cell">
            <span class="run-time">{{
              latest(asFlow(row))?.beginTime ||
              row.collectFlowLastExecTime ||
              "—"
            }}</span>
          </div></template
        >
        <template #schedule="{ row }"
          ><div class="schedule-cell">
            <ReCron
              v-if="row.collectFlowCron"
              :model-value="row.collectFlowCron"
              mode="text"
            /><small v-else>手动运行</small>
          </div></template
        >
        <template #counts="{ row }"
          ><div class="count-cell">
            <strong>{{ formatLarge(row.collectFlowRecordCount) }}</strong
            ><small>{{ formatLarge(row.collectFlowExecCount) }} 次运行</small>
          </div></template
        >
        <template #action="{ row }"
          ><div class="row-actions">
            <template v-if="!compactActions"
              ><ReButton
                v-bind="COLLECT_ACTIONS.designFlow"
                text
                layout="square"
                @click="openDesign(row.collectFlowId)"
                >设计</ReButton
              ><ReButton
                v-bind="COLLECT_ACTIONS.runFlow"
                text
                layout="square"
                :loading="runningIds[row.collectFlowId]"
                @click="runNow(asFlow(row))"
                >运行</ReButton
              ></template
            ><ElDropdown
              trigger="click"
              @command="(command: string) => more(command, asFlow(row))"
              ><ReButton
                v-bind="COLLECT_ACTIONS.flowMore"
                layout="square"
                aria-label="采集器更多操作"
              /><template #dropdown
                ><ElDropdownMenu>
                  <template v-if="compactActions"
                    ><ElDropdownItem command="design">设计流程</ElDropdownItem
                    ><ElDropdownItem
                      command="run"
                      :disabled="runningIds[row.collectFlowId]"
                      >运行一次</ElDropdownItem
                    ></template
                  >
                  <ElDropdownItem command="edit">属性与调度</ElDropdownItem
                  ><ElDropdownItem command="preview"
                    >预览采集结果</ElDropdownItem
                  ><ElDropdownItem command="runs">运行记录</ElDropdownItem
                  ><ElDropdownItem command="records">数据结果</ElDropdownItem
                  ><ElDropdownItem command="schedule">{{
                    row.collectFlowStatus === 1
                      ? "停用自动调度"
                      : "启用自动调度"
                  }}</ElDropdownItem
                  ><ElDropdownItem command="copy" divided
                    >复制采集器</ElDropdownItem
                  ><ElDropdownItem command="delete">删除采集器</ElDropdownItem>
                </ElDropdownMenu></template
              ></ElDropdown
            >
          </div></template
        >
      </ReTable>
      <aside v-if="selected" class="collector-context">
        <div class="context-heading">
          <span>当前采集器</span
          ><ReButton
            icon="FullScreen"
            layout="square"
            aria-label="打开完整资料"
            @click="mobileDetail = true"
          />
        </div>
        <div class="object-heading">
          <span class="object-mark"><ReIcon name="Share" :size="20" /></span>
          <div>
            <h2>{{ selected.collectFlowName }}</h2>
            <p>{{ selected.collectFlowCode }} · {{ categoryName(selected) }}</p>
          </div>
        </div>
        <nav class="context-tabs" aria-label="采集器详情">
          <button
            v-for="tab in ['概览', '运行', '调度', '版本']"
            :key="tab"
            :class="{ active: activeTab === tab }"
            :aria-pressed="activeTab === tab"
            @click="activeTab = tab"
          >
            {{ tab }}
          </button>
        </nav>
        <div class="context-body">
          <template v-if="activeTab === '概览'">
            <div v-if="latest(selected)?.error" class="failure-note">
              <ReIcon name="Warning" :size="16" /><span>{{
                latest(selected)?.error
              }}</span
              ><ReButton text @click="gotoRuns(selected)">查看日志</ReButton>
            </div>
            <dl class="summary-metrics">
              <div>
                <dt>累计产出</dt>
                <dd>
                  {{ formatLarge(selected.collectFlowRecordCount)
                  }}<small> 条</small>
                </dd>
              </div>
              <div>
                <dt>累计运行</dt>
                <dd>
                  {{ formatLarge(selected.collectFlowExecCount)
                  }}<small> 次</small>
                </dd>
              </div>
            </dl>
            <dl class="context-facts">
              <dt>最近运行</dt>
              <dd>{{ latest(selected)?.no || idleText(selected) }}</dd>
              <dt>自动调度</dt>
              <dd>
                <ReCron
                  v-if="selected.collectFlowCron"
                  :model-value="selected.collectFlowCron"
                  mode="text"
                /><span v-else>手动运行</span>
              </dd>
              <dt>下次执行</dt>
              <dd>
                {{
                  selected.collectFlowStatus === 1
                    ? selected.collectFlowNextExecTime || "尚未登记"
                    : "自动调度未启用"
                }}
              </dd>
              <dt>流程结构</dt>
              <dd>
                {{
                  detailLoading
                    ? "读取中…"
                    : `${fullDetail?.nodeCount ?? "—"} 个节点 · ${fullDetail?.edgeCount ?? "—"} 条连线`
                }}
              </dd>
              <dt>执行资源</dt>
              <dd>
                {{ selected.collectFlowConcurrency }} 个并发任务 ·
                {{ selected.collectFlowThreadCount }} 个流程线程
              </dd>
            </dl>
            <div class="context-actions">
              <ReButton
                type="primary"
                :loading="runningIds[selected.collectFlowId]"
                @click="runNow(selected)"
                >运行一次</ReButton
              ><ReButton @click="openDesign(selected.collectFlowId)"
                >编辑流程</ReButton
              >
            </div>
            <div class="context-links">
              <ReButton text @click="openPreview(selected)">预览结果</ReButton
              ><ReButton text @click="gotoRecords(selected)">数据结果</ReButton
              ><ReButton text @click="mobileDetail = true">完整资料</ReButton>
            </div>
          </template>
          <template v-else-if="activeTab === '运行'"
            ><div v-if="!selected.recentTasks.length" class="context-empty">
              {{ idleText(selected) }}
            </div>
            <button
              v-for="task in selected.recentTasks"
              :key="task.id"
              class="recent-run"
              @click="gotoRuns(selected)"
            >
              <div>
                <ReTag :type="statusTagType(task.status)" effect="plain">{{
                  statusText(task.status)
                }}</ReTag
                ><span>{{ task.beginTime }}</span>
              </div>
              <strong>{{ task.no }}</strong
              ><small
                >{{ triggerText(task.triggerType) }} ·
                <ReTime :value="costMs(task.cost)" format="duration" /> ·
                {{ formatLarge(task.recordCount) }} 条</small
              >
            </button>
            <div class="context-links">
              <ReButton text @click="gotoRuns(selected)"
                >全部运行与节点日志</ReButton
              ><ReButton text @click="statsVisible = true">执行统计</ReButton>
            </div></template
          >
          <template v-else-if="activeTab === '调度'"
            ><h3>什么时候自动运行</h3>
            <p class="context-help">
              自动调度与手动运行独立。并发任务数和流程内线程数分别设置。
            </p>
            <dl class="context-facts">
              <dt>调度状态</dt>
              <dd>
                {{ selected.collectFlowStatus === 1 ? "已启用" : "已停用" }}
              </dd>
              <dt>调度表达式</dt>
              <dd>{{ selected.collectFlowCron || "尚未配置" }}</dd>
              <dt>下次执行</dt>
              <dd>{{ selected.collectFlowNextExecTime || "—" }}</dd>
              <dt>调度登记</dt>
              <dd>{{ selected.scheduled ? "处理器已登记" : "尚未登记" }}</dd>
            </dl>
            <div class="context-actions">
              <ReButton type="primary" @click="openEdit(selected)"
                >配置调度</ReButton
              ><ReButton
                :loading="scheduleIds[selected.collectFlowId]"
                @click="toggleSchedule(selected)"
                >{{
                  selected.collectFlowStatus === 1 ? "停用调度" : "启用调度"
                }}</ReButton
              >
            </div></template
          >
          <template v-else
            ><h3>版本历史与回滚</h3>
            <p class="context-help">
              对比已保存的节点、连线与配置变化。回滚前会再次确认。
            </p>
            <ReButton @click="versionsVisible = true"
              >查看版本历史</ReButton
            ></template
          >
        </div>
      </aside>
    </div>
    <ReDrawer
      v-model="mobileDetail"
      :title="selected?.collectFlowName || '采集器资料'"
      size="560"
      footer-hidden
      close-only
    >
      <template v-if="selected"
        ><dl class="full-facts">
          <dt>采集器 ID</dt>
          <dd>{{ selected.collectFlowId }}</dd>
          <dt>编码</dt>
          <dd>{{ selected.collectFlowCode }}</dd>
          <dt>分类</dt>
          <dd>{{ categoryName(selected) }}</dd>
          <dt>节点 / 连线</dt>
          <dd>
            {{ detail?.nodeCount ?? "—" }} / {{ detail?.edgeCount ?? "—" }}
          </dd>
          <dt>并发任务上限</dt>
          <dd>{{ selected.collectFlowConcurrency }}</dd>
          <dt>流程内线程数</dt>
          <dd>{{ selected.collectFlowThreadCount }}</dd>
          <dt>累计产出 / 运行</dt>
          <dd>
            {{ formatLarge(selected.collectFlowRecordCount) }} 条 /
            {{ formatLarge(selected.collectFlowExecCount) }} 次
          </dd>
          <dt>最近执行</dt>
          <dd>{{ selected.collectFlowLastExecTime || "—" }}</dd>
          <dt>下次执行</dt>
          <dd>{{ selected.collectFlowNextExecTime || "—" }}</dd>
          <dt>创建人</dt>
          <dd>{{ selected.createName || "—" }}</dd>
          <dt>创建时间</dt>
          <dd>{{ selected.createTime || "—" }}</dd>
          <dt>更新时间</dt>
          <dd>{{ selected.updateTime || "—" }}</dd>
          <dt>备注</dt>
          <dd>{{ selected.collectFlowRemark || "—" }}</dd>
        </dl>
        <div class="context-actions">
          <ReButton @click="openEdit(selected)">属性与调度</ReButton
          ><ReButton @click="openDesign(selected.collectFlowId)"
            >流程设计</ReButton
          ><ReButton @click="gotoRuns(selected)">运行记录</ReButton
          ><ReButton @click="versionsVisible = true">版本历史</ReButton
          ><ReButton @click="statsVisible = true">执行统计</ReButton>
        </div></template
      >
    </ReDrawer>
    <FlowDesignDialog
      v-model="designVisible"
      :flow-id="designFlowId"
      :title="designFlowId ? '流程设计' : '新建采集器'"
      @saved="reload"
    />
    <FlowEditDialog
      v-model="editVisible"
      :flow-id="editFlowId"
      @saved="reload"
    />
    <FlowPreviewDialog v-model="previewVisible" :flow-id="previewFlowId" />
    <CollectorConfigDialog
      v-model="configVisible"
      :panel="configPanel"
      @closed="restoreConfigFocus"
    />
    <FlowVersionDrawer
      v-model="versionsVisible"
      :flow-id="selectedId"
      @rolledback="reload"
    />
    <TaskStatsDrawer v-model="statsVisible" :flow-id="selectedId" />
  </div>
</template>

<style scoped>
.collector-workbench {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  box-sizing: border-box;
}
.row-actions,
.context-actions,
.context-links {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}
.row-actions {
  flex-wrap: nowrap;
}
.row-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.row-actions :deep(.el-button.is-text) {
  padding-inline: var(--space-1);
}
/* 工具栏右侧化：左侧只放计数说明，业务按钮（刷新/资源与设置/新建）靠右，
   避免左侧计数与搜索区抢宽（用户 2026-12-10 反馈「左侧一半是过滤」）。 */
.collector-table :deep(.re-table__toolbar-left) {
  margin-right: 0;
}
.collector-table :deep(.re-table__toolbar-left .list-caption) {
  margin-right: auto;
}
.collector-name:focus-visible,
.context-tabs button:focus-visible,
.recent-run:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.workbench-layout {
  display: grid;
  flex: 1 1 0;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: var(--space-2);
  align-items: stretch;
  contain: layout size;
}
.workbench-layout.has-context {
  grid-template-columns: minmax(0, 1fr) 330px;
}
.collector-table {
  min-width: 0;
  min-height: 0;
}
.compatibility-note {
  flex: none;
  margin: 0;
  font-size: var(--font-size-small);
  color: var(--text-secondary);
}
.list-caption,
.context-heading {
  color: var(--text-secondary);
  font-size: var(--font-size-small);
}
.collector-name {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2) 0;
  background: transparent;
  border: 0;
  text-align: left;
  cursor: pointer;
  color: var(--text-primary);
}
.collector-name.is-selected strong {
  color: var(--brand-600);
}
.collector-name > span:last-child {
  min-width: 0;
}
.collector-name strong {
  display: block;
  font-size: var(--font-size-body);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.collector-name small,
.run-cell small,
.schedule-cell small,
.count-cell small {
  display: block;
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  margin-top: var(--space-1);
  overflow-wrap: anywhere;
}
.object-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 36px;
  flex: none;
  background: var(--brand-50);
  color: var(--brand-600);
  border-radius: var(--radius-md);
}
.run-cell,
.schedule-cell {
  font-size: var(--font-size-small);
}

/* 最近运行只给时间：状态与呼吸灯统一收在「状态」列 */
.run-time {
  display: block;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* 状态列：呼吸灯点 + 文字，最近五次运行的色点收在下方 */
.status-cell {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-size: var(--font-size-small);
}
.status-line {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  color: var(--text-secondary);
  white-space: nowrap;
}
.count-cell {
  font-variant-numeric: tabular-nums;
}
.count-cell strong {
  color: var(--text-primary);
  font-weight: 600;
}
.run-trend {
  display: flex;
  gap: var(--space-1);
  margin-top: var(--space-2);
}
.run-trend span {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-sm);
  background: var(--pulse-offline);
}
.run-trend .trend-success {
  background: var(--status-success);
}
.run-trend .trend-failure {
  background: var(--status-error);
}
.run-trend .trend-running {
  background: var(--brand-500);
}
.collector-context {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  overflow: hidden;
}
.context-heading,
.object-heading,
.context-tabs {
  flex: none;
}
.context-body > * {
  flex-shrink: 0;
}
.context-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--space-2);
  border-bottom: 1px solid var(--border-subtle);
}
.object-heading {
  display: flex;
  gap: var(--space-3);
  padding: var(--space-5) var(--space-4);
  align-items: center;
}
.object-heading > div {
  min-width: 0;
}
.object-heading h2 {
  margin: 0;
  font-size: var(--font-size-title);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
.object-heading p {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  margin: var(--space-1) 0 0;
  overflow-wrap: anywhere;
}
.context-tabs {
  display: flex;
  gap: var(--space-5);
  padding: 0 var(--space-4);
  border-bottom: 1px solid var(--border-subtle);
}
.context-tabs button {
  min-height: 38px;
  padding: 0;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-small);
  cursor: pointer;
}
.context-tabs button.active {
  border-color: var(--brand-500);
  color: var(--brand-600);
}
.context-body {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.context-body h3 {
  font-size: var(--font-size-body);
  margin: 0;
}
.context-help {
  font-size: var(--font-size-small);
  color: var(--text-tertiary);
  line-height: 1.8;
  margin: 0;
}
.summary-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  margin: 0;
}
.summary-metrics dt {
  color: var(--text-tertiary);
  font-size: var(--font-size-small);
}
.summary-metrics dd {
  margin: var(--space-2) 0 0;
  font-size: 23px;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.summary-metrics small {
  font-size: var(--font-size-small);
  color: var(--text-secondary);
}
.context-facts,
.full-facts {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-2);
  margin: 0;
  font-size: var(--font-size-small);
}
.context-facts dt,
.full-facts dt {
  color: var(--text-tertiary);
}
.context-facts dd,
.full-facts dd {
  margin: 0 0 var(--space-2);
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
.full-facts {
  grid-template-columns: 110px minmax(0, 1fr);
  gap: var(--space-4);
}
.failure-note {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  flex-wrap: wrap;
  color: var(--status-error-text);
  background: var(--status-error-bg);
  border: 1px solid var(--status-error-border);
  border-radius: var(--radius-md);
  padding: var(--space-3);
  font-size: var(--font-size-small);
}
.failure-note span {
  overflow-wrap: anywhere;
}
.recent-run {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: 0 0 var(--space-3);
  border: 0;
  border-bottom: 1px solid var(--border-subtle);
  color: var(--text-primary);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.recent-run > div {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}
.recent-run span,
.recent-run small {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.recent-run strong {
  font-weight: 500;
  font-size: var(--font-size-small);
  overflow-wrap: anywhere;
}
.context-empty,
.muted {
  color: var(--text-tertiary);
}
.mobile-details {
  display: none;
}
@media (max-width: 1440px) {
  .workbench-layout.has-context {
    grid-template-columns: minmax(0, 1fr);
  }
  .collector-context {
    display: none;
  }
}
@media (max-width: 600px) {
  .full-facts {
    grid-template-columns: 90px minmax(0, 1fr);
  }
}
</style>
