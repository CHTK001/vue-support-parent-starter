<!--
  流程设计器主视图：流程选择 / 属性 / 保存校验 / 试运行与运行 / 节点状态回显。

  节点库与属性面板全部由 /designer/metas 驱动，本页面不硬编码任何节点类型；
  试运行与运行都是异步提交，拿到 taskId 后轮询 /task/node-states 给画布着色。
  cron 用 ReCron：面板生成 + 合法性 + 未来触发时间都在页面上算，与服务端同一套 6 字段方言。
-->
<script setup lang="ts">
  import { computed, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref } from "vue";
import { msgError, msgInfo, msgSuccess, msgWarning } from "@repo/core";
import { ElDropdown, ElDropdownItem, ElDropdownMenu } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReCron from "@repo/ui/re-cron";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import type { ReOption } from "@repo/ui/re-select";
import ReSwitch from "@repo/ui/re-switch";
import ReTag from "@repo/ui/re-tag";
import { formatDuration } from "@repo/ui/re-time";
import { costMs } from "@repo/utils";
import CategoryDialog from "../components/CategoryDialog.vue";
import FlowVersionDrawer from "../components/FlowVersionDrawer.vue";
import FlowDesigner from "../components/FlowDesigner.vue";
import PairsEditor from "../components/PairsEditor.vue";
import {
  aiGenerateFlow,
  copyFlow,
  deleteFlow,
    dryRun,
    fetchCategoryOptions,
    fetchDatasourceColumns,
    APP_DATASOURCE,
    fetchDatasourceOptions,
    fetchDatasourceTables,
    fetchDatasourceTableInfos,
    fetchMetas,
  fetchInflight,
  fetchNodeStates,
  fetchRuntime,
  getFlow,
  getTask,
  listFlows,
  listFunctions,
  listVariables,
  pageTasks,
  runFlow,
  saveFlow,
  setFlowStatus,
  stopTask,
  updateFlow,
  validateDsl,
} from "../api/collectApi";
import { confirmAction, errText, useCollectView } from "../composables/useCollectView";
import { statusTagType, statusText } from "../constants/taskStatus";
  // CollectTable 只在数据源中心定义（表元数据：表名 + 注释 + 类型）
  import type { CollectTable } from "@pages/datasource";
  import type {
    CollectColumn,
    CollectDsl,
    CollectFlow,
    CollectFlowSave,
    CollectOption,
    CollectParam,
    CollectRuntime,
    CollectShapeMeta,
    CollectTask,
    CollectTaskLog,
  } from "../types/collect";
  import type { PlaceholderGroup } from "../components/nodes/paramContext";
  import type { ParamPair } from "../utils/dsl";

defineOptions({ name: "CollectDesign" });

/**
 * 弹窗承载模式（流程设计不再占独立菜单）。
 *
 * 采集器管理里点「流程设计」打开全屏弹窗，承载的就是这个组件：
 *   embedded=true  隐掉左侧流程选择与页级运行条，采集器由外部指定
 *   flowId 有值    装载该采集器；为 null 则开一张空白画布（新建）
 * 保存成功后 emit("saved")，由采集器列表自己刷新，避免弹窗内外两套列表打架。
 */
const props = withDefaults(
  defineProps<{
    /** 是否弹窗承载模式 */
    embedded?: boolean;
    /** 要装载的采集器（流程）ID；null 表示新建空白画布 */
    flowId?: number | null;
  }>(),
  { embedded: false, flowId: null },
);

const emit = defineEmits<{ (event: "saved", flowId: number): void; (event: "close"): void }>();

const designer = ref<InstanceType<typeof FlowDesigner> | null>(null);

/** 「插入占位」入口的分组数据：全局变量 + 自定义函数，由 onMounted 拉取 */
const placeholderGroups = ref<PlaceholderGroup[]>([]);
const metas = ref<CollectShapeMeta[]>([]);
const flows = ref<CollectFlow[]>([]);
const runtime = ref<CollectRuntime | null>(null);
/** 当前流程的在途任务数：来自 /execution/inflight，和全局 runningTasks 不是一回事 */
const inflight = ref(0);
const categoryOptions = ref<CollectOption[]>([]);

const currentId = ref<number | null>(null);
const currentFlow = ref<CollectFlow | null>(null);
const dirty = ref(false);
const saveState = computed<"saved" | "dirty" | "draft">(() => currentId.value ? (dirty.value ? "dirty" : "saved") : "draft");
const saving = ref(false);
const states = ref<Record<string, CollectTaskLog>>({});

const activeTaskId = ref<number | null>(null);
const activeTask = ref<CollectTask | null>(null);
const executionFeedback = ref<{
  tone: "info" | "success" | "warning" | "error";
  title: string;
  detail: string;
  keepOnTerminal: boolean;
  origin: "request" | "poll";
} | null>(null);
let taskReadSequence = 0;
let lastAppliedTaskRead = 0;
let lastTerminalFeedback = "";
let flowViewEpoch = 0;

function showExecutionFeedback(
  tone: "info" | "success" | "warning" | "error",
  title: string,
  detail: string,
  keepOnTerminal = false,
  origin: "request" | "poll" = "request",
): void {
  executionFeedback.value = { tone, title, detail, keepOnTerminal, origin };
}

const propsVisible = ref(false);
const categoryVisible = ref(false);

/** 版本历史抽屉：只在已保存且无未保存改动时可用 */
const versionVisible = ref(false);

/** AI 生成流程：弹窗开关 / 输入 / 生成中 */
const aiVisible = ref(false);
const aiInput = ref("");
const aiLoading = ref(false);
/** ReCron 回报的表达式合法性；留空视为不定时调度，合法 */
const cronBroken = ref(false);

/** 流程实体属性（dsl 之外的部分），保存时与画布内容合成 CollectFlowSaveDTO */
const form = reactive({
  name: "",
  code: "",
  categoryId: 0,
  cron: "",
  concurrency: 1,
  threadCount: 4,
  remark: "",
});

const loaded = ref(false);


const { loading, error, reload } = useCollectView(async () => {
  const [metaList, flowList, runtimeInfo] = await Promise.all([fetchMetas(), listFlows(), fetchRuntime()]);
  metas.value = metaList ?? [];
  flows.value = flowList ?? [];
  runtime.value = runtimeInfo;
  if (runtimeInfo) {
    form.threadCount = runtimeInfo.defaultThreadCount ?? 4;
  }
  loaded.value = true;
  // 弹窗模式：metas 与画布就绪后再装载目标采集器，顺序反了会拿空画布加载
  if (props.embedded) {
    if (props.flowId) {
      await selectFlow(props.flowId);
    } else {
      await newFlow();
    }
  }
});

/**
 * 只刷流程列表与运行条，不动 metas。
 *
 * metas 是调色板的数据源，换身份会连带重建画布；画布上有未保存草稿时只能走这条路。
 */
async function reloadFlowList(): Promise<void> {
  try {
    const [flowList, runtimeInfo] = await Promise.all([listFlows(), fetchRuntime()]);
    flows.value = flowList ?? [];
    runtime.value = runtimeInfo;
  } catch (error) {
    msgError(errText(error));
  }
}

/** 画布页是 keepAlive 的，命中缓存时挂载加载不会重跑，重进页面靠激活钩子重载 */
onActivated(() => {
  if (!loaded.value) {
    return;
  }
  if (dirty.value) {
    // 脏画布不能整条重载：metas 换身份会重建调色板与画布，刚摆上去还没存的节点会被抹掉
    void reloadFlowList();
  } else {
    void reload();
  }
  resumePolling();
});

const taskRunning = computed(() => Boolean(activeTask.value?.running) || activeTask.value?.collectTaskStatus === "RUNNING");

/** 在途数只统计已保存流程的并发任务，试运行不落流程账，失败时保持上次数值 */
async function refreshInflight(): Promise<void> {
  const id = currentId.value;
  if (!id) {
    inflight.value = 0;
    return;
  }
  try {
    inflight.value = await fetchInflight(id);
  } catch {
    // 在途数是辅助信息，读不到不能反过来打断设计器主流程
  }
}

/** 工具条上的流程下拉，label 带编码便于同名区分 */
const flowOptions = computed<ReOption[]>(() => flows.value.map(flow => ({
  label: flow.collectFlowCode ? `${flow.collectFlowName}（${flow.collectFlowCode}）` : flow.collectFlowName ?? "",
  value: flow.collectFlowId ?? 0,
})));

/** 分类下拉，0 表示未分类 */
const categorySelectOptions = computed<ReOption[]>(() => [
  { label: "未分类", value: 0 },
  ...categoryOptions.value.map(item => ({ label: item.label, value: Number(item.value) })),
]);

/** 子流程节点可选的流程，排除自己（后端同样拒自引用） */
const subflowOptions = computed<CollectOption[]>(() => flows.value
  .filter(flow => flow.collectFlowId !== currentId.value)
  .map(flow => ({ value: String(flow.collectFlowId), label: flow.collectFlowName })));

/* ------------------------- 入库节点：数据源 / 表 / 列 ------------------------- */

/** 数据源下拉候选 */
const datasourceOptions = ref<CollectOption[]>([]);

/**
 * 保证「本系统」始终排在第一项。
 *
 * <p>台账接口可能返回空、也可能直接失败（原实现失败时把候选清成空数组），那时用户在选择
 * 「目标数据源」时**一个可选项都没有**，字段映射自然无从下手。应用主库是平台自己本来就有的，
 * 不该依赖台账接口是否可用 —— 所以这里无条件兜底，label 也写成人话而不是 {@code app}。</p>
 *
 * @param rows 台账返回的候选（可为空）
 * @returns 已确保含「本系统」的候选列表
 */
function withAppDatasource(rows?: CollectOption[] | null): CollectOption[] {
  const list = [...(rows ?? [])];
  if (!list.some(item => item.value === APP_DATASOURCE)) {
    list.unshift({ value: APP_DATASOURCE, label: "本系统（当前应用库）" });
  }
  return list;
}

onMounted(() => {
  void fetchDatasourceOptions()
    .then(rows => (datasourceOptions.value = withAppDatasource(rows)))
    .catch(() => (datasourceOptions.value = withAppDatasource([])));
  void loadPlaceholders();
});

/**
 * 占位字段分组：全局变量 + 自定义函数。
 *
 * <p>两者都是「写表达式时可引用的东西」，所以合成分组交给设计器的「插入占位」入口。
 * 失败一律降级成空数组 —— 拿不到占位清单不该把设计器整体打挂（用户仍能手打 `${}`）。</p>
 */
async function loadPlaceholders(): Promise<void> {
  const [vars, funcs] = await Promise.all([
    listVariables().catch(() => []),
    listFunctions().catch(() => []),
  ]);
  const groups: PlaceholderGroup[] = [];
  const varItems = (vars ?? [])
    .filter(item => item.collectVariableName)
    .map(item => ({
      name: item.collectVariableName,
      description: item.collectVariableDescription
        || (item.collectVariableEncrypted ? "全局变量（密文）" : "全局变量"),
      sample: item.collectVariableEncrypted ? "" : (item.collectVariableValue ?? "").slice(0, 40),
    }));
  if (varItems.length) {
    groups.push({ label: "全局变量", items: varItems });
  }
  const funcItems = (funcs ?? [])
    .filter(item => item.collectFunctionName)
    .map(item => ({
      name: item.collectFunctionName,
      description: item.collectFunctionDescription || "自定义函数",
      sample: item.collectFunctionParameters != null ? `${item.collectFunctionParameters} 个形参` : "",
    }));
  if (funcItems.length) {
    groups.push({ label: "自定义函数", items: funcItems });
  }
  placeholderGroups.value = groups;
}

/** 读表清单：给带注释的表元数据，表下拉才能显示中文名 */
async function loadTables(datasource: string): Promise<CollectTable[]> {
  return (await fetchDatasourceTableInfos(datasource)) ?? [];
}

/** 读列元数据：字段映射控件的左列候选 */
async function loadColumns(datasource: string, table: string): Promise<CollectColumn[]> {
  return (await fetchDatasourceColumns(datasource, table)) ?? [];
}

/* -------------------------------- 任务轮询 -------------------------------- */

let timer: ReturnType<typeof setInterval> | null = null;

function stopPolling(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

/** 取一次任务详情与节点状态，回填画布着色数据 */
async function refreshTask(): Promise<void> {
  const taskId = activeTaskId.value;
  if (!taskId) {
    return;
  }
  const sequence = ++taskReadSequence;
  const epoch = flowViewEpoch;
  try {
    const [task, nodeStates] = await Promise.all([getTask(taskId), fetchNodeStates(taskId)]);
    if (epoch !== flowViewEpoch || taskId !== activeTaskId.value || sequence < lastAppliedTaskRead) return;
    if (activeTask.value && activeTask.value.collectTaskStatus !== "RUNNING" && task.collectTaskStatus === "RUNNING") return;
    lastAppliedTaskRead = sequence;
    if (executionFeedback.value?.origin === "poll") executionFeedback.value = null;
    activeTask.value = task;
    const map: Record<string, CollectTaskLog> = {};
    const viewing = Number(currentId.value ?? 0);
    (nodeStates ?? []).forEach(log => {
      const owner = Number(log.collectTaskLogFlowId ?? 0);
      // 归属为空是草稿执行；归属不是本流程的日志出自子流程，同名节点不能给本画布着色
      if (log.collectTaskLogNodeId && (!viewing || !owner || owner === viewing)) {
        map[log.collectTaskLogNodeId] = log;
      }
    });
    states.value = map;
    if (task.collectTaskStatus !== "RUNNING") {
      stopPolling();
      // 运行条是全局统计，只在进页时取过一次；任务结束不重拉就会一直停在旧值
      void fetchRuntime().then(info => (runtime.value = info));
      void refreshInflight();
      // 耗时用 ReTime 的 formatDuration 格式化（与表格列同源），空值不编造 0
      const parts = [
        `节点 ${task.collectTaskNodeCount ?? 0}`,
        `请求 ${task.collectTaskRequestCount ?? 0}`,
        `结果 ${task.collectTaskRecordCount ?? 0}`,
      ];
      const cost = costMs(task.collectTaskCost);
      if (cost != null) {
        parts.push(`耗时 ${formatDuration(cost)}`);
      }
      const stat = parts.join(" · ");
      const terminalKey = `${taskId}:${task.collectTaskStatus}`;
      if (lastTerminalFeedback !== terminalKey) {
        lastTerminalFeedback = terminalKey;
        if (!executionFeedback.value?.keepOnTerminal) {
          if (task.collectTaskStatus === "SUCCESS") {
            showExecutionFeedback("success", "执行完成", `任务 ${task.collectTaskNo}，${stat}`);
          } else if (task.collectTaskStatus === "FAILURE") {
            showExecutionFeedback("error", "执行失败", `任务 ${task.collectTaskNo}：${task.collectTaskError || "见节点日志"}`);
          } else {
            showExecutionFeedback("info", task.collectTaskStatus === "STOPPED" ? "任务已停止" : "任务已结束", `任务 ${task.collectTaskNo}，${stat}`);
          }
        }
      }
    }
  } catch (error) {
    if (epoch !== flowViewEpoch || taskId !== activeTaskId.value || sequence < lastAppliedTaskRead) return;
    if (activeTask.value && activeTask.value.collectTaskStatus !== "RUNNING") return;
    lastAppliedTaskRead = sequence;
    stopPolling();
    showExecutionFeedback("error", "任务状态读取失败", errText(error), true, "poll");
  }
}

/** 提交任务后开始轮询，1.5s 一次直到任务离开 RUNNING */
function startPolling(taskId: number): void {
  ++taskReadSequence;
  lastTerminalFeedback = "";
  activeTaskId.value = taskId;
  activeTask.value = null;
  states.value = {};
  void refreshTask();
  stopPolling();
  timer = setInterval(() => void refreshTask(), 1500);
}

/**
 * 缓存页切走只停表；重进时若最后取到的状态还是 RUNNING 就续上。
 *
 * 判据用 activeTask 而不是另存一份任务号：切流程与新建都会把它清空，天然不再续轮。
 */
function resumePolling(): void {
  const status = activeTask.value?.collectTaskStatus;
  if (!activeTaskId.value || (status && status !== "RUNNING")) {
    return;
  }
  stopPolling();
  timer = setInterval(() => void refreshTask(), 1500);
  void refreshTask();
}

onDeactivated(stopPolling);

onUnmounted(() => {
  stopPolling();
  ++flowViewEpoch;
});

/* -------------------------------- 流程切换 -------------------------------- */

function applyFlow(flow: CollectFlow): void {
  if (currentId.value !== flow.collectFlowId) {
    ++flowViewEpoch;
    stopPolling();
    activeTaskId.value = null;
    activeTask.value = null;
    executionFeedback.value = null;
  }
  currentId.value = flow.collectFlowId;
  currentFlow.value = flow;
  form.name = flow.collectFlowName ?? "";
  form.code = flow.collectFlowCode ?? "";
  form.categoryId = flow.collectFlowCategoryId ?? 0;
  form.cron = flow.collectFlowCron ?? "";
  form.concurrency = flow.collectFlowConcurrency ?? 1;
  form.threadCount = flow.collectFlowThreadCount ?? runtime.value?.defaultThreadCount ?? 4;
  form.remark = flow.collectFlowRemark ?? "";
  cronBroken.value = false;
  designer.value?.load(flow.dsl);
  applyGlobalPairs(flow.dsl);
  states.value = {};
  dirty.value = false;
  void refreshInflight();
}

/**
 * 版本回滚后重新拉流程详情，把画布刷成回滚后的内容。
 *
 * 入口只在 dirty=false 时可达（版本按钮对未保存改动禁用），所以这里直接 applyFlow，
 * 不需要再走一次「丢弃未保存改动」的确认。
 */
async function refreshAfterRollback(): Promise<void> {
  if (!currentId.value) {
    return;
  }
  try {
    applyFlow(await getFlow(currentId.value));
    msgSuccess("已回滚，画布已刷新");
  } catch (error) {
    msgError(errText(error));
  }
}

/** 丢弃未保存改动前的统一确认；返回 false 表示用户取消 */
async function confirmDiscard(action: string): Promise<boolean> {
  if (!dirty.value) {
    return true;
  }
  return confirmAction(`${action}会丢弃当前画布上未保存的改动，是否继续？`, "未保存的改动");
}

async function selectFlow(flowId: unknown): Promise<void> {
  const id = Number(flowId) || 0;
  if (!id) {
    return;
  }
  if (!(await confirmDiscard("切换流程"))) {
    return;
  }
  try {
    applyFlow(await getFlow(id));
    stopPolling();
    activeTaskId.value = null;
    activeTask.value = null;
    executionFeedback.value = null;
    ++taskReadSequence;
    await attachRunningTask(id);
  } catch (error) {
    msgError(errText(error));
  }
}

/**
 * 设计器可以从采集器列表随时打开，而运行任务是由列表页提交的。
 *
 * 以前 FlowView 只在本组件内点击「运行」后才设置 activeTaskId，导致从列表
 * 打开一个仍在执行的流程时看不到「停止运行」，用户只能绕到运行记录页。
 * 读取当前流程最近的 RUNNING 任务并复用既有 startPolling()，让停止、节点状态
 * 和终态反馈都走同一条真实任务链；读取失败不阻断流程设计器本身。
 */
async function attachRunningTask(flowId: number): Promise<void> {
  const epoch = flowViewEpoch;
  try {
    const page = await pageTasks({
      page: 1,
      pageSize: 20,
      collectTaskFlowId: flowId,
      collectTaskStatus: "RUNNING",
    });
    if (epoch !== flowViewEpoch || currentId.value !== flowId) {
      return;
    }
    const task = page.rows.find(
      item =>
        item.collectTaskFlowId === flowId &&
        (item.collectTaskStatus === "RUNNING" || item.running),
    );
    if (!task || task.collectTaskStatus !== "RUNNING") {
      return;
    }
    startPolling(task.collectTaskId);
    showExecutionFeedback("info", "已接入执行中的任务", `任务 ${task.collectTaskNo} 正在执行，可随时停止。`);
  } catch {
    // 任务状态只是设计器的辅助信息；服务端暂时不可读时仍允许编辑流程。
  }
}

/**
 * 清空到「未命名流程」态。
 *
 * 刻意不做「是否放弃未保存改动」的确认：由调用方各自决定要不要问。
 * `newFlow` 是用户主动新建（该问）；删除成功后是既成事实（没什么可放弃的，
 * 再问一遍只会让人有机会点「取消」，而删除又拦不住）。
 */
function resetToNewFlow(): void {
  ++flowViewEpoch;
  stopPolling();
  activeTaskId.value = null;
  activeTask.value = null;
  executionFeedback.value = null;
  ++taskReadSequence;
  currentId.value = null;
  currentFlow.value = null;
  inflight.value = 0;
  form.name = "未命名流程";
  form.code = "";
  form.categoryId = 0;
  form.cron = "";
  form.concurrency = 1;
  form.threadCount = runtime.value?.defaultThreadCount ?? 4;
  form.remark = "";
  cronBroken.value = false;
  designer.value?.startWith(form.name);
  applyGlobalPairs(null);
  dirty.value = true;
  propsVisible.value = true;
}

async function newFlow(): Promise<void> {
  if (!(await confirmDiscard("新建流程"))) {
    return;
  }
  resetToNewFlow();
}

/* -------------------------------- 保存与执行 ------------------------------- */

/**
 * 流程级全局数据（请求头 / Cookie / 变量）。
 *
 * <p>原设计器「全局数据」页签的内容，按要求收敛进「流程属性」弹窗编辑；
 * 设计器属性面板只留「节点参数」。DSL 里的 headers / cookies / variables
 * 是 ${var} 表达式的唯一来源（CollectExpression 解析 variables map），
 * 保存 / 提交前由 graphOf 并回 DSL。</p>
 */
const globalPairs = ref<{
  headers: ParamPair[];
  cookies: ParamPair[];
  variables: ParamPair[];
}>({ headers: [], cookies: [], variables: [] });

function pairsOf(params: CollectParam[] | null | undefined): ParamPair[] {
  return (params ?? []).map(item => ({ key: item.name, value: item.value ?? "" }));
}

/** 从 DSL 装载全局数据（流程装载 / AI 生成后同步） */
function applyGlobalPairs(dsl: CollectDsl | null | undefined): void {
  globalPairs.value = {
    headers: pairsOf(dsl?.headers),
    cookies: pairsOf(dsl?.cookies),
    variables: pairsOf(dsl?.variables),
  };
}

function toCollectParams(pairs: ParamPair[]): CollectParam[] {
  return pairs
    .filter(pair => pair.key.trim() !== "")
    .map(pair => ({ name: pair.key.trim(), value: pair.value ?? "", description: null }));
}

/** 弹窗里改完全局数据：写回并标记脏（自动保存依赖它） */
function setGlobalPairs(field: "headers" | "cookies" | "variables", pairs: ParamPair[]): void {
  globalPairs.value[field] = pairs;
  dirty.value = true;
}

function graphOf(): CollectDsl | null {
  const dsl = designer.value?.getGraph();
  if (!dsl) {
    msgError("设计器尚未就绪");
    return null;
  }
  if (!dsl.nodes.length) {
    msgWarning("流程图还没有节点");
    return null;
  }
  // 执行前校验：类型未注册的节点（后端执行器未启用）一律拦下，
  // 不让「设计器能编、执行才炸」的事再发生
  const issues = designer.value?.shapeIssues ?? [];
  if (issues.length) {
    msgError(
      `节点类型未注册：${issues.map(item => `「${item.name}」(${item.shape})`).join("、")}。请删除或替换这些节点`,
    );
    return null;
  }
  dsl.name = form.name || dsl.name;
  // 全局数据在「流程属性」弹窗里编辑，提交前并回 DSL
  dsl.headers = toCollectParams(globalPairs.value.headers);
  dsl.cookies = toCollectParams(globalPairs.value.cookies);
  dsl.variables = toCollectParams(globalPairs.value.variables);
  return dsl;
}

function dtoOf(dsl: CollectDsl): CollectFlowSave {
  return {
    collectFlowId: currentId.value,
    collectFlowName: form.name.trim(),
    collectFlowCategoryId: form.categoryId || 0,
    collectFlowCode: form.code.trim() || null,
    collectFlowCron: form.cron.trim() || null,
    collectFlowConcurrency: form.concurrency,
    collectFlowThreadCount: form.threadCount,
    collectFlowRemark: form.remark || null,
    dsl,
  };
}

async function save(): Promise<void> {
  if (!form.name.trim()) {
    msgWarning("请填写流程名称");
    propsVisible.value = true;
    return;
  }
  if (cronBroken.value) {
    msgWarning("cron 表达式不合法，请修正后再保存");
    propsVisible.value = true;
    return;
  }
  const dsl = graphOf();
  if (!dsl) {
    return;
  }
  saving.value = true;
  try {
    const saved = currentId.value ? await updateFlow(dtoOf(dsl)) : await saveFlow(dtoOf(dsl));
    currentId.value = saved.collectFlowId;
    currentFlow.value = saved;
    form.code = saved.collectFlowCode ?? form.code;
    dirty.value = false;
    propsVisible.value = false;
    flows.value = (await listFlows()) ?? [];
    msgSuccess(`流程已保存（ID ${saved.collectFlowId}）`);
    emit("saved", saved.collectFlowId);
  } catch (error) {
    msgError(errText(error));
  } finally {
    saving.value = false;
  }
}

async function validate(): Promise<void> {
  const dsl = graphOf();
  if (!dsl) {
    return;
  }
  try {
    msgSuccess(await validateDsl(dsl));
  } catch (error) {
    msgError(errText(error));
  }
}

/** AI 生成流程：把输入发给服务端生成 DSL（服务端已过图校验），成功后直接装载到画布 */
async function aiGenerate(): Promise<void> {
  const input = aiInput.value.trim();
  if (!input) {
    msgWarning("请先描述要采集的目标");
    return;
  }
  aiLoading.value = true;
  try {
    const dsl = await aiGenerateFlow(input);
    designer.value?.load(dsl);
    applyGlobalPairs(dsl);
    if (dsl?.name && !form.name) {
      form.name = dsl.name;
    }
    dirty.value = true;
    msgSuccess("AI 已生成流程，请检查后保存");
    aiVisible.value = false;
  } catch (error) {
    msgError(errText(error));
  } finally {
    aiLoading.value = false;
  }
}

/** 试运行：提交当前画布（无需先保存），结果不落库 */
async function doDryRun(): Promise<void> {
  const dsl = graphOf();
  if (!dsl) {
    return;
  }
  if (dsl.nodes?.some(node => node.shape === "datalake") && !(await confirmAction("当前流程含数据中台投递节点，试运行会真实写入管线目标，已成功的写入不会自动回滚。继续试运行？"))) return;
  const epoch = flowViewEpoch;
  try {
    const task = await dryRun(dsl);
    if (epoch !== flowViewEpoch) return;
    showExecutionFeedback("info", "试运行已提交", task.collectTaskNo);
    startPolling(task.collectTaskId);
    void refreshInflight();
  } catch (error) {
    if (epoch !== flowViewEpoch) return;
    showExecutionFeedback("error", "试运行未受理", errText(error), true);
  }
}

/** 运行：执行库里已保存的流程，结果落库 */
async function doRun(): Promise<void> {
  if (!currentId.value) {
    msgWarning("请先保存流程再运行");
    return;
  }
  const epoch = flowViewEpoch;
  try {
    const task = await runFlow({ collectFlowId: currentId.value, persist: true });
    if (epoch !== flowViewEpoch) return;
    showExecutionFeedback("info", "运行已提交", task.collectTaskNo);
    startPolling(task.collectTaskId);
    void refreshInflight();
  } catch (error) {
    if (epoch !== flowViewEpoch) return;
    showExecutionFeedback("error", "运行未受理", errText(error), true);
  }
}

async function doStop(): Promise<void> {
  const taskId = activeTaskId.value;
  if (!taskId) {
    return;
  }
  const epoch = flowViewEpoch;
  try {
    const stopped = await stopTask(taskId);
    if (epoch !== flowViewEpoch || taskId !== activeTaskId.value) return;
    if (!activeTask.value || activeTask.value.collectTaskStatus === "RUNNING") {
      showExecutionFeedback(stopped ? "info" : "warning", stopped ? "已发送停止信号" : "任务已离开执行队列", stopped ? "正在等待执行器确认停止结果。" : "该任务已不在本机执行队列中，请刷新任务状态。任务的最终结果以节点日志为准。");
    }
    void refreshTask();
    void refreshInflight();
  } catch (error) {
    if (epoch !== flowViewEpoch || taskId !== activeTaskId.value) return;
    showExecutionFeedback("error", "停止请求失败", errText(error), true);
  }
}

async function doCopy(): Promise<void> {
  if (!currentId.value) {
    return;
  }
  try {
    const copied = await copyFlow(currentId.value);
    flows.value = (await listFlows()) ?? [];
    applyFlow(copied);
    msgSuccess(`已复制为流程「${copied.collectFlowName}」`);
  } catch (error) {
    msgError(errText(error));
  }
}

async function doDelete(): Promise<void> {
  if (!currentId.value) {
    return;
  }
  if (!(await confirmAction(`确认删除流程「${form.name}」？其节点日志与采集结果不受影响。`, "删除流程"))) {
    return;
  }
  try {
    await deleteFlow(currentId.value);
    msgSuccess("流程已删除");
    // 这里刻意不走 newFlow()：它开头会问「新建流程会丢弃当前画布上未保存的改动，是否继续？」，
    // 用户点「取消」时 newFlow 直接 return，而本函数无从得知 —— 结果是流程已从服务端删除、
    // 界面却还开着它、currentId 也没清，后续保存必然撞 400「流程不存在或已删除」。
    // 删除已经发生，没有可放弃的东西，直接复位。
    resetToNewFlow();
    flows.value = (await listFlows()) ?? [];
  } catch (error) {
    msgError(errText(error));
  }
}

async function toggleSchedule(value: unknown): Promise<void> {
  if (!currentId.value) {
    msgWarning("请先保存流程再启停调度");
    return;
  }
  if (value !== true) {
    // 停用会直接改变线上采集节奏，给一次反悔机会；启用是恢复原状，不拦
    const name = currentFlow.value?.collectFlowName || "当前流程";
    const ok = await confirmAction(`停用「${name}」的自动调度？停用后到点不再触发。`, "停用自动调度");
    if (!ok) {
      return;
    }
  }
  try {
    const updated = await setFlowStatus(currentId.value, value === true ? 1 : 0);
    currentFlow.value = updated;
    flows.value = (await listFlows()) ?? [];
    msgSuccess(value === true ? "调度已启用" : "调度已停用");
  } catch (error) {
    msgError(errText(error));
  }
}

async function openProps(): Promise<void> {
  propsVisible.value = true;
  try {
    categoryOptions.value = (await fetchCategoryOptions()) ?? [];
  } catch (error) {
    msgError(errText(error));
  }
}

/** ReCron 回报合法性：留空是「不定时调度」，不算错 */
function onCronChange(expression: string, valid: boolean): void {
  cronBroken.value = !valid && Boolean(expression.trim());
}

/** 手动重取当前任务节点状态（任务结束后画布回显用） */
async function refreshStates(): Promise<void> {
  if (!activeTaskId.value) {
    showExecutionFeedback("info", "暂无执行任务", "运行或试运行后可查看节点状态。");
    return;
  }
  await refreshTask();
  if (activeTask.value?.collectTaskStatus === "RUNNING" && !timer) resumePolling();
}

/** 顶部「自动优化」：整理节点位置并自适应画布 */
async function closeDesigner(): Promise<void> {
  if (dirty.value && !(await confirmAction("流程还有未保存的改动，退出后将丢弃。确定退出？", "退出流程设计"))) return;
  emit("close");
}

function moreAction(command: string): void {
  if (command === "validate") void validate();
  else if (command === "ai") aiVisible.value = true;
  else if (command === "copy") void doCopy();
  else if (command === "delete") void doDelete();
  else if (command === "category") categoryVisible.value = true;
  else if (command === "version") versionVisible.value = true;
  else if (command === "states") void refreshStates();
}
</script>

<template>
  <div v-loading="loading" class="collect-page">
    <!-- 首屏装载失败：横幅 + 重试入口，别只靠一闪而过的 toast -->
    <div v-if="error" class="collect-error">
      <span class="collect-error__text">数据加载失败：{{ error }}</span>
      <button type="button" class="collect-error__retry" @click="reload">重试</button>
    </div>
    <div class="collect-toolbar" :class="{ 'collect-toolbar--embedded': embedded }">
      <template v-if="!embedded">
        <span class="tb-label">流程</span>
        <ReSelect
          :model-value="currentId ?? ''"
          
          style="width: 260px"
          :options="flowOptions"
          placeholder="选择已保存的流程"
          filterable
          clearable
          @update:model-value="selectFlow"
        />
        <ReButton layout="square" icon="DocumentAdd" tip="新建流程" @click="newFlow" />
      </template>
      <span v-else class="tb-label">{{ form.name || '未命名采集器' }}</span>
      <ReTag v-if="dirty"  type="warning">未保存</ReTag>
      <ReTag v-else-if="currentId"  type="success">已保存</ReTag>
      <ReTag v-if="currentId" type="info">在途 {{ inflight }}</ReTag>
      <span class="tb-sep"/>
      <ReButton layout="square" type="primary" icon="Check" tip="保存" :loading="saving" @click="save" />
      <ReButton layout="square" icon="VideoPlay" tip="试运行" @click="doDryRun" />
      <ReButton layout="square" icon="Promotion" :tip="dirty ? '先保存改动再运行' : '运行已保存的流程'" :title="dirty ? '先保存改动再运行' : '运行已保存的流程'" :disabled="!currentId || dirty" @click="doRun" />
      <ReButton
        layout="square"
        type="danger"
        plain
        icon="VideoPause"
        tip="停止运行"
        v-if="activeTaskId && taskRunning"
        @click="doStop"
      />
      <span class="tb-sep"/>
      <ReButton layout="square" icon="Setting" tip="属性与调度" @click="openProps" />
      <ElDropdown trigger="click" @command="moreAction"><ReButton icon="MoreFilled">更多</ReButton><template #dropdown><ElDropdownMenu>
        <ElDropdownItem command="validate">服务端校验</ElDropdownItem><ElDropdownItem command="ai">AI 生成流程</ElDropdownItem>
        <ElDropdownItem command="version" :disabled="!currentId || dirty">版本历史</ElDropdownItem><ElDropdownItem command="states">刷新节点状态</ElDropdownItem>
        <ElDropdownItem command="category" divided>分类管理</ElDropdownItem><ElDropdownItem command="copy" :disabled="!currentId">复制流程</ElDropdownItem><ElDropdownItem command="delete" :disabled="!currentId">删除流程</ElDropdownItem>
      </ElDropdownMenu></template></ElDropdown>
      <span class="spacer"/>
      <span class="tb-label">调度</span>
      <ReSwitch
        
        :model-value="currentFlow?.collectFlowStatus === 1"
        :disabled="!currentId"
        @update:model-value="toggleSchedule"
      />
      <ReButton v-if="!embedded" layout="square" icon="Refresh" tip="刷新列表" @click="reload" />
      <ReButton v-else layout="square" icon="Close" tip="退出流程设计" @click="closeDesigner" />
    </div>

    <section
      v-if="executionFeedback || activeTaskId"
      class="execution-feedback"
      :class="executionFeedback ? `execution-feedback--${executionFeedback.tone}` : ''"
      aria-label="执行状态与反馈"
    >
      <div class="execution-feedback__body">
        <div v-if="activeTaskId" class="execution-feedback__task">
          <span>当前任务 {{ activeTask?.collectTaskNo || `#${activeTaskId}` }}</span>
          <ReTag :type="activeTask ? statusTagType(activeTask.collectTaskStatus) : 'info'">{{ activeTask ? statusText(activeTask.collectTaskStatus) : '读取状态中' }}</ReTag>
        </div>
        <div v-if="executionFeedback" :role="executionFeedback.tone === 'error' ? 'alert' : 'status'" aria-atomic="true">
          <strong>{{ executionFeedback.title }}</strong>
          <p class="execution-feedback__detail">{{ executionFeedback.detail }}</p>
        </div>
      </div>
      <ReButton
        v-if="executionFeedback"
        layout="square"
        icon="Close"
        aria-label="关闭执行反馈"
        native-type="button"
        @click="executionFeedback = null"
      />
    </section>

    <div v-if="!embedded" class="collect-card collect-runtime">
      <span class="collect-pulse"/>
      <template v-if="runtime">
        <span>执行器 {{ runtime.executorId }}</span>
        <span class="tb-dot">·</span>
        <span>模块{{ runtime.enable ? "已启用" : "已停用" }}</span>
        <span class="tb-dot">·</span>
        <span>流程 {{ runtime.flowCount }}（启用 {{ runtime.enabledFlowCount }}）</span>
        <span class="tb-dot">·</span>
        <span>任务 {{ runtime.taskCount }}</span>
        <span class="tb-dot">·</span>
        <span>结果 {{ runtime.recordCount }}</span>
        <span class="tb-dot">·</span>
        <span>运行中 {{ runtime.runningTasks }}</span>
        <span class="tb-dot">·</span>
        <span>当前流程在途 {{ inflight }}</span>
        <span class="tb-dot">·</span>
        <span>调度台账 {{ runtime.schedulerGroup }} · 已登记 {{ runtime.scheduledJobCount }}</span>
        <span class="tb-dot">·</span>
        <span>节点类型 {{ metas.length }} 种</span>
      </template>
      <template v-if="activeTask">
        <span class="tb-dot">｜</span>
        <span>当前任务 {{ activeTask.collectTaskNo }}（{{ activeTask.collectTaskStatus }}）</span>
      </template>
      <span class="spacer"/>
    </div>

      <!--
        画布要等节点元数据（metas）到齐才挂。
        ReFlowGraph 的内核在 onMounted 那一刻就把 nodeTypes 读进引擎，之后不再跟 prop 走；
        画布先挂、metas 后到时引擎里一个节点类型都没有，灌进来的节点拿不到图形信息，
        表现为「流程能选中、能保存，但画布空白、计数 0」（实测）。
        预览图弹窗一直是先取 metas 再挂画布，所以只有设计器空白——两条路径的差别只在这里。
      -->
      <FlowDesigner
        v-if="metas.length"
        ref="designer"
        :metas="metas"
        :states="states"
        :flow-options="subflowOptions"
        :initial-dsl="currentFlow?.dsl ?? null"
        :datasource-options="datasourceOptions"
        :load-tables="loadTables"
        :load-columns="loadColumns"
        :placeholder-groups="placeholderGroups"
        :saved-at="currentFlow?.updateTime ?? currentFlow?.createTime ?? null"
        :save-state="saveState"
        @change="dirty = true"
      />

    <CategoryDialog v-model="categoryVisible"/>

    <FlowVersionDrawer
      v-model="versionVisible"
      :flow-id="currentId"
      @rolledback="refreshAfterRollback"
    />

    <ReDialog
      v-model="aiVisible"
      title="AI 生成流程"
      :width="620"
      :close-on-click-modal="false"
    >
      <div class="collect-form">
        <div class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label"><i class="req">*</i>需求描述</span>
          <ReInput
            v-model="aiInput"
            type="textarea"
            :rows="5"
            maxlength="2000"
            placeholder="描述要采集什么、数据从哪来、要哪些字段、是否要落库。例如：抓取 GitHub 搜索「stars>20000」的前 100 个仓库，抽取名称/star 数/语言/主页，写入数据库表 collect_github_repo"
          />
          <span class="collect-hint collect-hint--muted">由同机 ai-starter 生成，结果直接载入画布；保存前可继续手工调整</span>
        </div>
      </div>
      <template #footer="{ cancel }">
        <ReButton @click="cancel">取消</ReButton>
        <ReButton type="primary" :loading="aiLoading" @click="aiGenerate">生成</ReButton>
      </template>
    </ReDialog>

    <ReDialog
      v-model="propsVisible"
      title="流程属性"
      :width="620"
      :close-on-click-modal="false"
    >
      <div class="collect-form">
        <div class="collect-form__item">
          <span class="collect-form__label"><i class="req">*</i>流程名称</span>
          <ReInput v-model="form.name"  maxlength="128" placeholder="必填，不超过 128 字"/>
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label">流程编码</span>
          <ReInput v-model="form.code"  maxlength="64" placeholder="留空自动生成 flow-xxxxxxxx"/>
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label">分类</span>
          <ReSelect v-model="form.categoryId"  style="width: 100%" :options="categorySelectOptions"/>
        </div>
        <div class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label">cron</span>
          <ReCron
            v-model="form.cron"
            :preview-count="5"
            placeholder="6 段表达式，留空表示不定时调度"
            @change="onCronChange"
          />
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label">并发数</span>
          <ReInputNumber v-model="form.concurrency"  :min="1" :max="32" controls-position="right"/>
          <span class="collect-hint collect-hint--muted">同一流程在途任务上限，超出时本次触发跳过</span>
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label">线程数</span>
          <ReInputNumber v-model="form.threadCount"  :min="1" :max="64" controls-position="right"/>
          <span class="collect-hint collect-hint--muted">流程内节点并行执行线程数</span>
        </div>
        <div class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label">全局请求头</span>
          <PairsEditor
            :model-value="globalPairs.headers"
            key-placeholder="Header 名"
            @update:model-value="(v: ParamPair[]) => setGlobalPairs('headers', v)"
          />
          <span class="collect-hint collect-hint--muted">所有节点的请求都会带上这些 Header</span>
        </div>
        <div class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label">全局 Cookie</span>
          <PairsEditor
            :model-value="globalPairs.cookies"
            key-placeholder="Cookie 名"
            @update:model-value="(v: ParamPair[]) => setGlobalPairs('cookies', v)"
          />
          <span class="collect-hint collect-hint--muted">所有节点的请求都会带上这些 Cookie</span>
        </div>
        <div class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label">流程变量</span>
          <PairsEditor
            :model-value="globalPairs.variables"
            key-placeholder="变量名"
            value-placeholder="值 / ${表达式}"
            @update:model-value="(v: ParamPair[]) => setGlobalPairs('variables', v)"
          />
          <span class="collect-hint collect-hint--muted">下游节点用 ${变量名} 引用；值支持 ${表达式}</span>
        </div>
        <div class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label">备注</span>
          <ReInput v-model="form.remark" type="textarea" :rows="2"/>
        </div>
        <div v-if="currentFlow" class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label">执行统计</span>
          <span class="collect-hint">
            已执行 {{ currentFlow.collectFlowExecCount }} 次 · 上次
            {{ currentFlow.collectFlowLastExecTime || "—" }} · 下次
            {{ currentFlow.collectFlowNextExecTime || "—" }}
            <template v-if="currentFlow.collectFlowStatus === 1 && !currentFlow.scheduled">
              · 调度未登记，保存一次流程即可补上
            </template>
          </span>
        </div>
      </div>
      <template #footer>
        <ReButton  type="primary" :loading="saving" @click="save">保存</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
.execution-feedback {
  display: flex;
  flex: none;
  align-items: flex-start;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  color: var(--text-primary);
  font-size: var(--font-size-small);
  line-height: 1.5;
}
.execution-feedback--error {
  border-color: var(--status-error-border);
  background: var(--status-error-bg);
  color: var(--status-error-text);
}
.execution-feedback--success {
  border-color: color-mix(in srgb, var(--status-success) 35%, var(--border-default));
}
.execution-feedback--warning {
  border-color: color-mix(in srgb, var(--status-warning) 35%, var(--border-default));
}
.execution-feedback__body {
  flex: 1;
  min-width: 0;
  max-height: min(24dvh, 10rem);
  overflow: auto;
}
.execution-feedback__task {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  overflow-wrap: anywhere;
}
.execution-feedback__detail {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
/* ===== 首屏装载失败横幅 ===== */
.collect-error {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
  padding: 8px 14px;
  border: 1px solid color-mix(in srgb, var(--status-error) 30%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-error) 8%, var(--bg-container));
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
}
.collect-error__text {
  flex: 1;
  min-width: 0;
}
.collect-error__retry {
  flex: none;
  padding: 2px 12px;
  border: 1px solid color-mix(in srgb, var(--status-error) 45%, transparent);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--status-error);
  font-size: 12px;
  line-height: 20px;
  cursor: pointer;
}
.collect-error__retry:hover {
  background: color-mix(in srgb, var(--status-error) 12%, transparent);
}

.tb-label {
  font-size: 12px;
  color: var(--text-secondary);
}

.tb-sep {
  width: 1px;
  align-self: stretch;
  background: var(--border-subtle);
}

.tb-dot {
  color: var(--text-tertiary);
}

.collect-runtime {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}

.collect-runtime .spacer {
  flex: 1 1 auto;
}
.collect-toolbar--embedded {
  border: 0;
  border-bottom: 1px solid var(--border-subtle);
  border-radius: 0;
  box-shadow: none;
}
.collect-toolbar--embedded > .tb-label:first-child {
  max-width: min(24vw, 260px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
