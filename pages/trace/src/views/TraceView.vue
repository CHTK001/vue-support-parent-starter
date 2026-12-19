<script setup lang="ts">
/**
 * 链路追踪：GET /v2/logger/traces 聚合摘要，右侧三种视图共用真实链路事件。
 *
 * - 树第一层 = trace 根行（traceId / 事件数 / 错误数 / 耗时 / 起止时间 / 应用实例标签）；
 * - 点链路根加载事件（GET /events?traceId=...），右侧事件树展示级别 / 时间 / 应用实例 / Logger · 消息；
 * - 事件行再点展开内联详情子节点：完整消息 / 堆栈 / MDC / 线程 / 实例（TraceEventDetail）；
 * - 左侧只保留链路根列表；事件树与时间轴 / 流程图同级放在右侧，点击事件展开详情；窄容器改用详情抽屉；
 * - 支持路由查询参数 ?traceId=... 直达（检索页「查看链路」跳转入口）；
 * - 过滤条件（应用 / TraceId 直查 / 链路状态 / 返回条数）由页面自持搜索工具条承接
 *   （列表从 ReTable 换为 ReTree 后，不再有 ReTable 内置搜索区）；「仅看含错误链路」
 *   按摘要 errorCount 前端过滤（/traces 无该服务端参数）。
 *
 * 实现说明：ReTree 走本地数组模式（:data）。左侧只渲染链路摘要根节点；选中根节点后，
 * 右侧分析区复用同一份真实事件数据展示事件树、时间轴和流程图。事件树的每个事件节点
 * 挂一个详情子节点，点击事件行（expand-on-click-node）即展开内联详情。
 */
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import ReTree from "@repo/ui/re-tree";
import type { ReTreeItem } from "@repo/ui/re-tree";
import ReSplitLayout from "@repo/ui/re-split-layout";
import type { SplitNode } from "@repo/ui/re-split-layout";
import type { FlowEdge, FlowGraphData, FlowNode, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import { LOG_LEVELS, fetchApps, fetchEvents, fetchTraces, normLevel, openLogStream, type LoggerAppInfo, type LoggerEvent, type LoggerTraceSummary } from "../api/logger";
import { formatTs } from "../utils/format";
import LevelTag from "../components/LevelTag.vue";
import TraceEventDetail from "../components/TraceEventDetail.vue";
import CopyButton from "../components/CopyButton.vue";
import { cacheTraceEvents, inflightEvents, traceEventsCache } from "../utils/traceEventsCache";
import { ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReDatePicker from "@repo/ui/re-date-picker";
import ReDrawer from "@repo/ui/re-drawer";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReSegmented from "@repo/ui/re-segmented";
import ReSwitch from "@repo/ui/re-switch";

// 非首屏重组件按需加载；chunk 加载失败时用统一失败态，不留下空白面板。
const SpanTracePanel = defineAsyncComponent({
  loader: () => import("../components/SpanTracePanel.vue"),
  delay: 200,
  timeout: 20000,
  errorComponent: ReErrorState,
});
const MethodDiagnosticPanel = defineAsyncComponent({
  loader: () => import("../components/MethodDiagnosticPanel.vue"),
  delay: 200,
  timeout: 20000,
  errorComponent: ReErrorState,
});
const ReFlowGraph = defineAsyncComponent({
  loader: () => import("@repo/ui/re-flow-graph"),
  delay: 200,
  timeout: 20000,
  errorComponent: ReErrorState,
});

const route = useRoute();
const viewRoot = ref<HTMLElement | null>(null);
const workspaceWidth = ref(0);
const compactInspector = computed(() => workspaceWidth.value < 980);
const inspectorExpanded = ref(false);
const layoutMode = computed(() => workspaceWidth.value < 720 ? "stacked" : !compactInspector.value && inspectorExpanded.value ? "three" : "two");
// 各形态保留自己的拖拽结果，收起详情或调整窗口后仍可恢复分栏比例。
const workspaceLayouts = new Map<string, SplitNode>();
const splitRef = ref<InstanceType<typeof ReSplitLayout> | null>(null);
let disposed = false;
const workspaceLayout = computed<SplitNode>(() => workspaceLayouts.get(layoutMode.value) ?? {
  type: "split",
  direction: layoutMode.value === "stacked" ? "vertical" : "horizontal",
  sizes: layoutMode.value === "three" ? [27, 45, 28] : layoutMode.value === "stacked" ? [35, 65] : [32, 68],
  children: (layoutMode.value === "three" ? ["tree", "analysis", "inspector"] : ["tree", "analysis"]).map((id) => ({
    type: "panel",
    id: `trace-${id}`,
    activeTabId: id,
    tabs: [{ id, label: ({ tree: "链路列表", analysis: "链路分析", inspector: "事件详情" } as Record<string, string>)[id] ?? id, closable: false }],
  })),
});
let displayedLayoutMode = layoutMode.value;

function rememberLayout(layout: SplitNode): void {
  workspaceLayouts.set(displayedLayoutMode, JSON.parse(JSON.stringify(layout)) as SplitNode);
}

/** 详情开合只替换当前布局树，不重建 ReSplitLayout，保留左侧根列表与拖拽宽度。 */
watch(layoutMode, () => {
  void nextTick().then(() => {
    if (!disposed) {
      displayedLayoutMode = layoutMode.value;
      splitRef.value?.setLayout(workspaceLayout.value);
    }
  });
});

function showEventDetail(): void {
  // 树模式没有右侧检视区，详情一律走抽屉（与窄容器同一条路径）
  if (compactInspector.value || viewLayout.value === "tree") drawerVisible.value = true;
  else inspectorExpanded.value = true;
}

let layoutObserver: ResizeObserver | null = null;

function measureWorkspace(): void {
  workspaceWidth.value = viewRoot.value?.clientWidth ?? 0;
}

/** 优先使用浏览器响应阶段实测耗时；旧链路或缺少响应阶段时回退事件时间范围。 */
function traceDuration(events: LoggerEvent[], firstTs: number, lastTs: number): number {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const mdc = events[index].mdc;
    if (!mdc || mdc.phase !== "response") continue;
    if (mdc.durationMs == null || mdc.durationMs === "") continue;
    const duration = Number(mdc.durationMs);
    if (Number.isFinite(duration) && duration >= 0) return duration;
  }
  return Math.max(0, lastTs - firstTs);
}

/** 树节点：kind 区分 trace 根 / 事件子节点 / 事件详情节点 / 树模式占位（加载中、空、失败） */
type TraceNode = ReTreeItem & {
  key: string;
  kind: "trace" | "event" | "detail" | "placeholder";
  traceId: string;
  /** trace 根字段 */
  count?: number;
  errorCount?: number;
  firstTs?: number;
  lastTs?: number;
  durationMs?: number;
  apps?: string[];
  instances?: string[];
  /** 链路来源（opentelemetry/logger），透传给 Span 面板做预选 */
  traceProvider?: string;
  /** 事件字段（ts/level 等拍平，便于行内渲染） */
  ts?: LoggerEvent["ts"];
  level?: string;
  app?: string;
  instance?: string;
  logger?: string;
  message?: string;
  event?: LoggerEvent;
};

const traces = ref<LoggerTraceSummary[]>([]);
const apps = ref<LoggerAppInfo[]>([]);
const appFilter = ref("");
const errorOnly = ref(false);
/** 链路来源筛选（摘要 traceProvider）：all | opentelemetry | skywalking | logger；请求时走服务端参数，前端再兜底过滤旧后端 */
const providerFilter = ref("all");
/** 链路列表时间窗（毫秒）；空为不限。工具条快捷项与手动范围共用同一状态 */
const traceTimeRange = ref<[number, number] | null>(null);
const limit = ref(50);
const loading = ref(false);
const tracesError = ref("");
const selected = ref<LoggerTraceSummary | null>(null);
const traceEvents = ref<LoggerEvent[]>([]);
const durationLabel = computed(() => traceEvents.value.some((event) =>
  event.mdc?.phase === "response" && event.mdc.durationMs != null && event.mdc.durationMs !== ""
    && Number.isFinite(Number(event.mdc.durationMs)),
) ? "请求耗时" : "首末事件间隔");
const detailLoading = ref(false);
const eventsError = ref("");

/* ==================== 详情区视图：事件树 / 时间轴（默认）/ 流程图 ==================== */

/** 四种视图共用事件筛选与详情选择；方法诊断独立于链路选择，走工具条抽屉。 */
const viewMode = ref<"tree" | "timeline" | "flow" | "spans">("timeline");
const diagnosticVisible = ref(false);

/** el-segmented 视图切换选项 */
const VIEW_MODES = [
  { label: "事件树", value: "tree" },
  { label: "时间轴", value: "timeline" },
  { label: "流程图", value: "flow" },
  { label: "后端 Span", value: "spans" },
];

/** 单次拉取上限（后端 cursor 分页；返回 cursor 非空 = 还有更多被截断） */
const EVENTS_LIMIT = 500;
/** 实时跟随的内存保护上限：超出后丢弃最旧事件 */
const EVENTS_HARD_CAP = 2000;

/** 链路内事件过滤（级别 / 关键字 / 仅错误）：只作用于当前链路已加载事件，时间轴 / 流程图 / 抽屉共用 */
const eventLevelFilter = ref("all");
const eventKeyword = ref("");
const eventErrorOnly = ref(false);
const visibleEvents = computed<LoggerEvent[]>(() => {
  let list = traceEvents.value;
  if (eventErrorOnly.value) {
    list = list.filter((event) => normLevel(event.level) === "ERROR");
  }
  if (eventLevelFilter.value !== "all") {
    const level = eventLevelFilter.value.toUpperCase();
    list = list.filter((event) => normLevel(event.level) === level);
  }
  const kw = eventKeyword.value.trim().toLowerCase();
  if (kw) {
    list = list.filter(
      (event) =>
        String(event.message ?? "").toLowerCase().includes(kw) ||
        String(event.logger ?? "").toLowerCase().includes(kw),
    );
  }
  return list;
});
/** 后端单次返回被截断（cursor 非空）时提示 */
const eventsTruncated = ref(false);

/** 分栏详情与窄屏抽屉共用同一事件选择，切换容器宽度不丢失当前事件 */
const drawerVisible = ref(false);
const drawerEvent = ref<LoggerEvent | null>(null);
const drawerIndex = ref(-1);
/** 时间轴当前选中行（高亮） */
const activeEventIndex = ref(-1);

/** 相对首条偏移 / 距上一条间隔（毫秒），由完整链路序列计算 */
const drawerRelativeMs = computed<number | undefined>(() => {
  const event = drawerEvent.value;
  if (!event) return undefined;
  const first = Number(traceEvents.value[0]?.ts ?? event.ts ?? 0);
  return Math.max(0, Number(event.ts ?? first) - first);
});
const drawerGapMs = computed<number | null>(() => {
  const event = drawerEvent.value;
  if (!event || drawerIndex.value <= 0) return null;
  const prev = traceEvents.value[drawerIndex.value - 1];
  if (!prev) return null;
  return Math.max(0, Number(event.ts ?? 0) - Number(prev.ts ?? 0));
});

watch(compactInspector, (compact) => {
  if (!compact) drawerVisible.value = false;
});

// 过滤、实时排序或内存裁剪后按事件身份重定位，避免索引变化让高亮与详情错位。
watch(visibleEvents, (events) => {
  const event = drawerEvent.value;
  if (!event) return;
  const key = eventKey(event);
  const index = events.findIndex((item) => eventKey(item) === key);
  if (index < 0) {
    drawerEvent.value = null;
    drawerIndex.value = -1;
    activeEventIndex.value = -1;
    drawerVisible.value = false;
    return;
  }
  activeEventIndex.value = index;
  drawerIndex.value = traceEvents.value.findIndex((item) => eventKey(item) === key);
});

/** 实时跟随：SSE 订阅当前链路（服务端按 traceId 过滤），新事件自动追加去重 */
const following = ref(true);
const liveConnected = ref(false);
let stopFollow: (() => void) | null = null;
const followedKeys = new Set<string>();

function eventKey(event: LoggerEvent): string {
  return JSON.stringify([
    event.traceId ?? "",
    event.ts ?? "",
    event.app ?? "",
    event.instance ?? "",
    normLevel(event.level),
    event.thread ?? "",
    event.logger ?? "",
    event.message ?? "",
    event.stacktrace ?? "",
    event.skywalkingTraceId ?? "",
    event.skywalkingSegmentId ?? "",
    event.skywalkingSpanId ?? "",
    event.otelTraceId ?? "",
    event.otelSpanId ?? "",
    event.mdc ?? null,
  ]);
}

function startFollowing(): void {
  const traceId = summary.value?.traceId;
  if (!traceId) {
    following.value = false;
    return;
  }
  followedKeys.clear();
  for (const event of traceEvents.value) followedKeys.add(eventKey(event));
  // 先置跟随态：开关回显开启、标签进入「连接中…→实时跟随中」；SSE open 后 liveConnected 置真
  following.value = true;
  liveConnected.value = false;
  stopFollow = openLogStream({
    traceId,
    onEvent: (event) => {
      if (summary.value?.traceId !== traceId || detailLoading.value) return;
      const key = eventKey(event);
      if (followedKeys.has(key)) return;
      followedKeys.add(key);
      const next = sortedEvents([...traceEvents.value, event]);
      if (next.length > EVENTS_HARD_CAP) {
        next.splice(0, next.length - EVENTS_HARD_CAP);
        followedKeys.clear();
        for (const item of next) followedKeys.add(eventKey(item));
      }
      traceEvents.value = next;
      cacheTraceEvents(traceId, next, eventsTruncated.value);
    },
    onOpen: () => {
      liveConnected.value = true;
    },
    onHeartbeat: () => {
      liveConnected.value = true;
    },
    onError: () => {
      liveConnected.value = false;
    },
  });
}

function stopFollowing(): void {
  stopFollow?.();
  stopFollow = null;
  following.value = false;
  liveConnected.value = false;
}

/** 选中链路变化时重建跟随订阅（旧订阅按旧 traceId 服务端过滤，必须先关） */
function restartFollow(): void {
  stopFollow?.();
  stopFollow = null;
  if (following.value) startFollowing();
}

function onFollowChange(value: string | number | boolean): void {
  if (value === true) startFollowing();
  else stopFollowing();
}

/**
 * 仅回写 URL、不触发路由导航：宿主壳按 fullPath 重挂载页面组件，
 * router.replace 会丢掉已加载的链路事件与展开状态；改用 history.replaceState
 * 让 viewMode / traceId 可分享、刷新可还原，又不打断当前视图。
 */
function syncQuery(patch: { traceId?: string; view?: string }): void {
  try {
    const url = new URL(window.location.href);
    const hash = url.hash || "#/";
    const q = hash.indexOf("?");
    const params = new URLSearchParams(q >= 0 ? hash.slice(q + 1) : "");
    if (patch.traceId !== undefined) {
      if (patch.traceId) params.set("traceId", patch.traceId);
      else params.delete("traceId");
    }
    if (patch.view !== undefined) {
     if (patch.view && patch.view !== "timeline") params.set("view", patch.view);
      else params.delete("view");
    }
    const qs = params.toString();
    url.hash = `${q >= 0 ? hash.slice(0, q) : hash}${qs ? `?${qs}` : ""}`;
    window.history.replaceState(window.history.state, "", url.href);
  } catch {
    // URL 回写失败不影响功能
  }
}

watch(viewMode, (mode) => {
  syncQuery({ view: mode });
});

/**
 * 流程图节点类型：按日志级别着色。
 * 色值运行时读 tokens.css 的 --log-level-*（跟随主题），读不到时用同值兜底；
 * 未知级别落「其他」灰节点。themeTick 变化（明暗切换）时重读，保证节点色随主题。
 */
const themeTick = ref(0);
let themeObserver: MutationObserver | null = null;
if (typeof document !== "undefined" && typeof MutationObserver !== "undefined") {
  themeObserver = new MutationObserver(() => {
    themeTick.value++;
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
}
onBeforeUnmount(() => {
  disposed = true;
  tracesReqSeq++;
  traceEventsReqSeq++;
  tracesController?.abort();
  appsController.abort();
  layoutObserver?.disconnect();
  layoutObserver = null;
  window.removeEventListener("resize", measureWorkspace);
  themeObserver?.disconnect();
  themeObserver = null;
  stopFollowing();
});

const flowNodeTypes = computed<FlowNodeTypeDef[]>(() => {
  void themeTick.value; // 主题切换时重算（html.dark / data-theme 变化）
  const css = typeof document !== "undefined" ? getComputedStyle(document.documentElement) : null;
  const pick = (name: string): string => css?.getPropertyValue(name).trim() || css?.getPropertyValue("--text-secondary").trim() || "";
  return [
    { type: "error", label: "错误", color: pick("--log-level-error") },
    { type: "warn", label: "警告", color: pick("--log-level-warn") },
    { type: "info", label: "信息", color: pick("--log-level-info") },
    { type: "debug", label: "调试", color: pick("--log-level-debug") },
    { type: "trace", label: "跟踪", color: pick("--log-level-trace") },
    { type: "other", label: "其他", color: pick("--log-level-debug") },
  ];
});

/** 流程图最多渲染的事件数（超过截断并提示；完整序列走时间轴） */
const FLOW_MAX_NODES = 60;
/** 蛇形布局几何：节点 180×36，列/行距留出连线与呼吸空间，每行 6 个 */
const FLOW_COL_GAP = 240;
const FLOW_ROW_GAP = 110;
const FLOW_PER_ROW = 6;
const FLOW_LEVEL_TYPES = new Set(["error", "warn", "info", "debug", "trace"]);

/**
 * 链路事件 → 流程图数据。
 *
 * 后端日志事件只有 traceId 关联、无 spanId/parentSpanId，画不成服务调用拓扑；
 * 这里按「时间升序 + 顺序连边」构建事件时序图，蛇形分行铺开：
 * 偶数行从左到右、奇数行从右到左，连线首尾自然相接；指向错误事件走异常（红）边。
 */
const flowData = computed<FlowGraphData>(() => {
  const events = visibleEvents.value.slice(0, FLOW_MAX_NODES);
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  events.forEach((event, index) => {
    const row = Math.floor(index / FLOW_PER_ROW);
    const col = index % FLOW_PER_ROW;
    const colInRow = row % 2 === 0 ? col : FLOW_PER_ROW - 1 - col;
    const level = normLevel(event.level).toLowerCase();
    const type = FLOW_LEVEL_TYPES.has(level) ? level : "other";
    nodes.push({
      id: `evt-${index}`,
      type,
      label: flowNodeLabel(event, index),
      x: 60 + colInRow * FLOW_COL_GAP,
      y: 40 + row * FLOW_ROW_GAP,
      data: { eventIndex: index },
    });
    if (index > 0) {
      edges.push({
        id: `evt-edge-${index}`,
        from: `evt-${index - 1}`,
        to: `evt-${index}`,
        kind: type === "error" ? "exception" : "normal",
      });
    }
  });
  return { nodes, edges };
});

/** 流程图节点文案：序号 + 时分秒 + 消息首行（超长截断，卡片内另有 ellipsis） */
function flowNodeLabel(event: LoggerEvent, index: number): string {
  const msg = String(event.message ?? "").split("\n")[0]?.trim() || event.logger || "-";
  return `#${index + 1} ${formatTs(event.ts)} ${msg}`.slice(0, 60);
}

/** 时间轴 / 流程图 / 树下钻共用事件选择；显式点击后才展开详情 */
function openEventDetail(event: LoggerEvent | null | undefined, index: number): void {
  if (!event) return;
  drawerEvent.value = event;
  drawerIndex.value = traceEvents.value.findIndex((item) => eventKey(item) === eventKey(event));
  activeEventIndex.value = index;
  showEventDetail();
}

/** 点流程图节点：按节点 id（evt-<index>）定位事件并联动详情 */
function onFlowNodeClick(node: FlowNode): void {
  const m = /^evt-(\d+)$/.exec(String(node?.id ?? ""));
  if (!m) return;
  const index = Number(m[1]);
  openEventDetail(visibleEvents.value[index], index);
}

/* ==================== 链路树（ReTree 本地数组模式） ==================== */

/** 模板里把插槽给的节点数据还原成链路树节点类型 */
function tn(node: unknown): TraceNode {
  return node as TraceNode;
}

/** trace 摘要 → 树根节点 */
function toTraceNode(summary: LoggerTraceSummary, index: number): TraceNode {
  const key = `t:${summary.traceId ?? index}`;
  return {
    id: key,
    key,
    label: summary.traceId ?? `trace-${index}`,
    kind: "trace",
    traceId: summary.traceId ?? "",
    traceProvider: summary.traceProvider,
    count: summary.count ?? 0,
    errorCount: summary.errorCount ?? 0,
    firstTs: summary.firstTs,
    lastTs: summary.lastTs,
    durationMs: summary.durationMs,
    apps: summary.apps ?? [],
    instances: summary.instances ?? [],
  };
}

/** 事件 → 树子节点（拍平展示字段，保留原始 event；挂一个内联详情子节点） */
function toEventNode(traceId: string, event: LoggerEvent): TraceNode {
  const key = `e:${traceId}:${eventKey(event)}`;
  return {
    id: key,
    key,
    label: String(event.message ?? "").split("\n")[0]?.slice(0, 60) || event.logger || "event",
    kind: "event",
    traceId,
    ts: event.ts,
    level: normLevel(event.level),
    app: event.app ?? "",
    instance: event.instance ?? "",
    logger: event.logger ?? "",
    message: event.message ?? "",
    event,
    children: [toDetailNode(key, traceId, event)],
  };
}

/** 事件详情子节点：展开后渲染 TraceEventDetail 完整面板 */
function toDetailNode(eventKey: string, traceId: string, event: LoggerEvent): TraceNode {
  const key = `${eventKey}:detail`;
  return { id: key, key, label: "详情", kind: "detail", traceId, event };
}

/** 来源/错误筛选兜底：新后端已在服务端过滤；旧后端忽略多余参数时前端按摘要字段再过滤一次 */
const filteredTraces = computed<LoggerTraceSummary[]>(() => {
  let list = traces.value;
  if (errorOnly.value) list = list.filter((item) => Number(item.errorCount ?? 0) > 0);
  const provider = providerFilter.value;
  if (provider && provider !== "all") {
    list = list.filter((item) => String(item.traceProvider ?? "").toLowerCase() === provider);
  }
  return list;
});

/** 耗时条最大值：当前过滤链路中的最大耗时（毫秒），无数据时回落当前链路耗时 */
const maxTraceDurationMs = computed(() => {
  const values = filteredTraces.value.map((item) => Number(item.durationMs ?? 0)).filter((value) => Number.isFinite(value) && value > 0);
  if (values.length > 0) return Math.max(...values);
  return Number(summary.value?.durationMs ?? 0) || 0;
});

const summaryDurationPct = computed(() => {
  const max = maxTraceDurationMs.value;
  const current = Number(summary.value?.durationMs ?? 0);
  if (!max || !Number.isFinite(current) || current <= 0) return 0;
  return Math.min(100, Math.max(0, (current / max) * 100));
});

/** 耗时条开关：默认开启，localStorage 持久化，关闭时整行不渲染。 */
const durationBarEnabled = ref(true);
const DURATION_BAR_KEY = "logger:trace:duration-bar";
try {
  const saved = localStorage.getItem(DURATION_BAR_KEY);
  if (saved === "off") durationBarEnabled.value = false;
  else if (saved === "on") durationBarEnabled.value = true;
} catch {
  // localStorage 不可用时保持默认开启
}
watch(durationBarEnabled, (value) => {
  try {
    localStorage.setItem(DURATION_BAR_KEY, value ? "on" : "off");
  } catch {
    // 隐私模式等场景下静默忽略
  }
});

/** 链路来源徽标文案（列表行与详情头共用） */
function providerLabel(provider?: string): string {
  const value = String(provider ?? "").toLowerCase();
  if (value === "opentelemetry") return "OTel";
  if (value === "skywalking") return "SkyWalking";
  if (value === "logger") return "Logger";
  return value || "Logger";
}

/** 左侧仅列出链路摘要，不挂事件或详情子节点。 */
const treeData = computed<TraceNode[]>(() =>
  filteredTraces.value.map((summary, index) => {
    return toTraceNode(summary, index);
  }),
);

/* ==================== 布局模式：分栏 / 单栏树（lazy 展开） ==================== */

/**
 * - `split`：左侧链路根 + 右侧链路分析（时间轴/流程图/事件树/Span），当前默认；
 * - `tree`：单栏，链路根节点直接展开事件（首次展开才取数），不再占右侧分析区。
 */
type TraceLayoutMode = "split" | "tree";

const TRACE_LAYOUT_MODES = [
  { label: "分栏", value: "split" },
  { label: "树", value: "tree" },
];
const TRACE_LAYOUT_KEY = "logger:trace:layout";
const viewLayout = ref<TraceLayoutMode>("split");
try {
  if (localStorage.getItem(TRACE_LAYOUT_KEY) === "tree") viewLayout.value = "tree";
} catch {
  // localStorage 不可用时保持分栏
}
watch(viewLayout, (value) => {
  try {
    localStorage.setItem(TRACE_LAYOUT_KEY, value);
  } catch {
    // 隐私模式静默忽略
  }
});

/** 树模式下已加载链路的子节点；键是链路根节点 key */
const treeChildren = reactive<Record<string, TraceNode[]>>({});

/** 树模式展开中的链路 key：`:data` 被懒加载替换后靠它把展开态补回来 */
const treeExpandedKeys = ref<string[]>([]);

/** 占位子节点：让未展开的链路根有展开箭头，点开时替换成真实事件 */
function treePlaceholder(key: string, label: string): TraceNode {
  return { id: `${key}:__ph`, key: `${key}:__ph`, kind: "placeholder", traceId: "", label };
}

/** 树模式数据：链路根 + 首次展开后的子节点（未展开时挂「可展开」占位） */
const treeModeData = computed<TraceNode[]>(() =>
  filteredTraces.value.map((summary, index) => {
    const node = toTraceNode(summary, index);
    const loaded = treeChildren[node.key];
    node.children = loaded ?? [treePlaceholder(node.key, `展开加载 ${summary.count ?? 0} 条事件`)];
    return node;
  }),
);

/** 链路列表重查后清空懒加载缓存，避免不同过滤条件下串用旧事件 */
watch(traces, () => {
  Object.keys(treeChildren).forEach((key) => delete treeChildren[key]);
  treeExpandedKeys.value = [];
});

/**
 * 树模式懒展开：第一次展开某条链路时才拉它的事件（带链路自身时间窗），
 * 之后复用同一份缓存；空链路与失败都给一行可读占位，不再留空白。
 */
async function loadTreeChildren(node: TraceNode): Promise<void> {
  if (node.kind !== "trace" || !node.traceId || treeChildren[node.key]) return;
  treeChildren[node.key] = [treePlaceholder(node.key, "正在加载事件…")];
  const range = node.firstTs && node.lastTs && node.lastTs >= node.firstTs
    ? { startTs: node.firstTs, endTs: node.lastTs }
    : undefined;
  try {
    const { items } = await ensureTraceEvents(node.traceId, range);
    treeChildren[node.key] = items.length > 0
      ? items.map((event) => {
        const child = toEventNode(node.traceId, event);
        // 树模式里事件就是叶子：不再挂「详情」子节点，详情走点击后的抽屉
        delete child.children;
        return child;
      })
      : [treePlaceholder(node.key, "该链路没有事件")];
  } catch (cause) {
    const reason = cause instanceof Error && cause.message ? cause.message : "事件加载失败";
    treeChildren[node.key] = [treePlaceholder(node.key, `${reason}（收起后重新展开可重试）`)];
  }
}

/** 树模式节点点击：链路根展开子节点，事件节点打开详情抽屉 */
async function onTreeModeNodeClick(data: ReTreeItem): Promise<void> {
  const node = tn(data);
  if (node.kind === "trace") {
    selected.value = {
      traceId: node.traceId,
      traceProvider: (node as TraceNode & { traceProvider?: string }).traceProvider,
      count: Number(node.count ?? 0),
      errorCount: Number(node.errorCount ?? 0),
      firstTs: Number(node.firstTs ?? 0),
      lastTs: Number(node.lastTs ?? 0),
      durationMs: Number(node.durationMs ?? 0),
      apps: Array.isArray(node.apps) ? node.apps : [],
      instances: Array.isArray(node.instances) ? node.instances : [],
    };
    await loadTreeChildren(node);
    return;
  }
  if (node.kind === "event" && node.event) {
    // 事件详情抽屉依赖该链路的事件上下文（前后间隙、序号），先切到它自己的链路；
    // 事件已缓存时这一步是纯内存操作。
    if (selected.value?.traceId !== node.traceId) await selectByTraceId(node.traceId);
    const key = eventKey(node.event);
    const index = traceEvents.value.findIndex((item) => eventKey(item) === key);
    drawerEvent.value = node.event;
    drawerIndex.value = index;
    activeEventIndex.value = index;
    drawerVisible.value = true;
  }
}

/** 原生展开事件（点箭头）：分栏模式沿用旧逻辑，树模式拉取子节点 */
async function onAnyNodeExpand(data: ReTreeItem): Promise<void> {
  const node = tn(data);
  if (viewLayout.value === "tree" && node.kind === "trace") {
    // 记下展开态：子树数据替换后 el-tree 会重建节点，靠 default-expanded-keys 补回
    if (!treeExpandedKeys.value.includes(node.key)) treeExpandedKeys.value = [...treeExpandedKeys.value, node.key];
    await loadTreeChildren(node);
    return;
  }
  onEventTreeNodeExpand(data);
}

/** 树模式收起链路：清掉展开态标记，下次再展开仍走缓存 */
function onTreeModeCollapse(data: ReTreeItem): void {
  const node = tn(data);
  if (node.kind !== "trace") return;
  treeExpandedKeys.value = treeExpandedKeys.value.filter((key) => key !== node.key);
}

/** 右侧事件树：与时间轴 / 流程图同级，事件详情仍由统一 inspector 展示。 */
const eventTreeData = computed<TraceNode[]>(() => {
  const traceId = summary.value?.traceId ?? "";
  return visibleEvents.value.map((event) => toEventNode(traceId, event));
});
const currentEventNodeKey = computed(() => drawerEvent.value
  ? `e:${selected.value?.traceId ?? ""}:${eventKey(drawerEvent.value)}`
  : undefined);

/** 展开记录随当前链路事件身份保存，实时追加或切换视图后仍可恢复。 */
const expandedEventKeys = ref<string[]>([]);
watch(() => selected.value?.traceId, () => { expandedEventKeys.value = []; });
watch(traceEvents, (events) => {
  const keys = new Set(events.map((event) => `e:${selected.value?.traceId ?? ""}:${eventKey(event)}`));
  expandedEventKeys.value = expandedEventKeys.value.filter((key) => keys.has(key));
});

function onEventTreeNodeExpand(data: ReTreeItem): void {
  const node = data as TraceNode;
  if (node.kind === "event" && !expandedEventKeys.value.includes(node.key)) {
    expandedEventKeys.value = [...expandedEventKeys.value, node.key];
  }
}

function onEventTreeNodeCollapse(data: ReTreeItem): void {
  const node = data as TraceNode;
  if (node.kind === "event") {
    expandedEventKeys.value = expandedEventKeys.value.filter((key) => key !== node.key);
  }
}

/**
 * 链路事件统一取数：缓存 → 在途请求 → 真实 fetch。
 * 选中链路与其它事件入口会共用在途 Promise，防止对
 * /events 的重复全量扫描（缓存与在途请求表在 ../utils/traceEventsCache，模块级、跨重挂载存活）。
 */

function ensureTraceEvents(traceId: string, range?: { startTs?: number; endTs?: number }): Promise<{ items: LoggerEvent[]; truncated: boolean }> {
  const cached = traceEventsCache.get(traceId);
  if (cached) return Promise.resolve(cached);
  const inflight = inflightEvents.get(traceId);
  if (inflight) return inflight;
  const task = (async () => {
    // 共享请求由自身期限管理，单个视图取消不得中断其他消费者。
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 90000);
    try {
      // 带上该链路自己的时间窗：后端倒序扫描到窗口起点即可收口，不必为了
      // 一条旧链路把整张事件表从头扫一遍（否则详情区一直转圈）。
      const resp = await fetchEvents({
        traceId,
        limit: EVENTS_LIMIT,
        startTs: range?.startTs,
        endTs: range?.endTs,
      }, controller.signal);
      const items = sortedEvents(Array.isArray(resp?.items) ? resp.items : []);
      const truncated = Boolean(resp?.cursor);
      cacheTraceEvents(traceId, items, truncated);
      return { items, truncated };
    } finally { window.clearTimeout(timeout); }
  })();
  inflightEvents.set(traceId, task);
  // 清理链不吞调用方错误：调用方各自 await task 并自行 catch
  task.catch(() => {}).finally(() => {
    if (inflightEvents.get(traceId) === task) inflightEvents.delete(traceId);
  });
  return task;
}

/** 选择左侧链路，或在事件树中同步当前事件到详情检查器。 */
async function onTreeNodeClick(data: ReTreeItem): Promise<void> {
  const node = data as TraceNode;
  if ((node.kind === "event" || node.kind === "detail") && node.event) {
    if (selected.value?.traceId !== node.traceId || detailLoading.value) await selectByTraceId(node.traceId);
    if (disposed || selected.value?.traceId !== node.traceId || detailLoading.value) return;
    const key = eventKey(node.event);
    const index = visibleEvents.value.findIndex((event) => eventKey(event) === key);
    if (index >= 0) openEventDetail(visibleEvents.value[index], index);
    return;
  }
  if (node.kind !== "trace" || !node.traceId) return;
  selected.value = {
    traceId: node.traceId,
    traceProvider: (node as TraceNode & { traceProvider?: string }).traceProvider,
    count: Number(node.count ?? 0),
    errorCount: Number(node.errorCount ?? 0),
    firstTs: Number(node.firstTs ?? 0),
    lastTs: Number(node.lastTs ?? 0),
    durationMs: Number(node.durationMs ?? 0),
    apps: Array.isArray(node.apps) ? (node.apps as string[]) : [],
    instances: Array.isArray(node.instances) ? (node.instances as string[]) : [],
  };
  void loadTraceEvents(node.traceId);
}

function formatDuration(ms?: number): string {
  const value = Number(ms ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "0ms";
  if (value < 1000) return `${value}ms`;
  return `${(value / 1000).toFixed(2)}s`;
}

/**
 * 链路列表行只显示「时分秒」：完整起止时间放 `title`。
 *
 * <p>左侧面板常只有 300~400px 宽，完整时间戳（`yyyy-MM-dd HH:mm:ss.SSS`）
 * 要占两百多像素，会把 traceId 挤没、自己也被截成半截。</p>
 *
 * @param ts 毫秒时间戳
 * @returns `HH:mm:ss`，无效时间返回 `-`
 */
function formatClock(ts?: number): string {
  const value = Number(ts ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "-";
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * 链路列表请求序号：/traces 是 KV 全量前缀扫描（194 内存受压时可慢至分钟级），
 * 仅让最新一次请求回写结果——防「慢的全局扫描迟到，覆盖掉用户已切到的新过滤条件」
 * （真实场景：进页面触发的全局扫描还在路上，用户已按应用过滤并看到结果，几十秒后
 * 全局旧响应落地把过滤结果冲掉）。
 */
let tracesReqSeq = 0;
let tracesController: AbortController | undefined;
const appsController = new AbortController();

async function loadTraces(): Promise<void> {
  const seq = ++tracesReqSeq;
  tracesController?.abort();
  const controller = new AbortController();
  tracesController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 90000);
  loading.value = true;
  tracesError.value = "";
  try {
    const data = await fetchTraces(appFilter.value || undefined, limit.value, controller.signal, {
      provider: providerFilter.value && providerFilter.value !== "all" ? providerFilter.value : undefined,
      errorOnly: errorOnly.value,
      startTs: traceTimeRange.value?.[0],
      endTs: traceTimeRange.value?.[1],
    });
    if (seq === tracesReqSeq) traces.value = Array.isArray(data) ? data : [];
  } catch (cause) {
    if (seq === tracesReqSeq) {
      tracesError.value = controller.signal.aborted
        ? "链路列表加载超过 90 秒，已停止等待；可重试或缩小应用过滤范围"
        : cause instanceof Error ? cause.message : "链路列表加载失败";
    }
  } finally {
    window.clearTimeout(timeout);
    if (seq === tracesReqSeq) loading.value = false;
  }
}

/** 按时间升序整理事件（ts 兼容字符串/数字） */
function sortedEvents(items: LoggerEvent[]): LoggerEvent[] {
  return [...items].sort((a, b) => Number(a.ts ?? 0) - Number(b.ts ?? 0));
}

/** 直查 traceId：事件拉回来后用事件本身合成摘要（不依赖 /traces 是否已收录） */
async function selectByTraceId(traceId?: string): Promise<void> {
  const id = (traceId ?? String(traceSearchModel.value.traceId ?? "")).trim();
  if (!id) return;
  selected.value = { traceId: id };
  await loadTraceEvents(id);
}

/** 链路事件请求序号：快速切换链路时仅让最新一次请求回写，防慢响应迟到覆盖新选中链路的详情区 */
let traceEventsReqSeq = 0;

/**
 * 给 Promise 加超时：详情区不能因为一次挂死的请求永远盖着 loading 遮罩。
 *
 * @param task 业务 Promise
 * @param ms   超时毫秒
 * @param msg  超时错误文案
 * @returns 业务结果
 */
function withTimeout<T>(task: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(msg)), ms);
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (cause) => {
        clearTimeout(timer);
        reject(cause);
      },
    );
  });
}

async function loadTraceEvents(traceId: string): Promise<void> {
  const seq = ++traceEventsReqSeq;
  detailLoading.value = true;
  // 从列表行/摘要带过来的起止时间：既是查询窗口，也是「扫到窗口起点就收口」的边界。
  // 直查（?traceId=）没有摘要时，退回工具条上已提交的时间范围。
  const knownFirst = Number(selected.value?.firstTs ?? 0);
  const knownLast = Number(selected.value?.lastTs ?? 0);
  const toolbarRange = traceTimeRange.value;
  const range = knownFirst > 0 && knownLast >= knownFirst
    ? { startTs: knownFirst, endTs: knownLast }
    : toolbarRange
      ? { startTs: toolbarRange[0], endTs: toolbarRange[1] }
      : undefined;
  // 切换链路时先清掉旧摘要字段，加载失败也不会把上一条链路的耗时/条数显示成当前链路。
  selected.value = { traceId };
  // 保留跟随开关意图；新链路加载成功前不接收旧链路事件，也不显示旧详情。
  stopFollow?.();
  stopFollow = null;
  liveConnected.value = false;
  traceEvents.value = [];
  eventsTruncated.value = false;
  eventsError.value = "";
  activeEventIndex.value = -1;
  drawerEvent.value = null;
  drawerIndex.value = -1;
  drawerVisible.value = false;
  try {
    const { items, truncated } = await withTimeout(ensureTraceEvents(traceId, range), 20000, "链路详情加载超时（20 秒），可重试或换一条链路");
    if (seq !== traceEventsReqSeq) return; // 已切到其它链路：丢弃迟到响应，不回写任何状态
    traceEvents.value = items;
    eventsTruncated.value = truncated;
    syncQuery({ traceId });
    const events = traceEvents.value;
    // 链路来源按事件实推（摘要在直查时本就不存在）：有 otelTraceId 即 opentelemetry，
    // 否则回落 logger；与后端 accumulateTrace 的口径一致，Span 面板据此预选后端。
    const inferredProvider = events.some((item) => String(item.otelTraceId ?? "").trim())
      ? "opentelemetry" : "logger";
    if (events.length > 0) {
      const firstTs = Number(events[0].ts ?? 0);
      const lastTs = Number(events[events.length - 1].ts ?? firstTs);
      selected.value = {
        ...selected.value,
        traceId,
        traceProvider: selected.value?.traceProvider ?? inferredProvider,
        count: events.length,
        errorCount: events.filter((item) => normLevel(item.level) === "ERROR").length,
        firstTs,
        lastTs,
        durationMs: traceDuration(events, firstTs, lastTs),
        apps: Array.from(new Set(events.map((item) => item.app || "").filter(Boolean))),
        instances: Array.from(new Set(events.map((item) => item.instance || "").filter(Boolean))),
      };
    }
    // 预选首个匹配事件，详情仍保持用户当前的展开状态。
    drawerEvent.value = visibleEvents.value[0] ?? null;
    activeEventIndex.value = drawerEvent.value ? 0 : -1;
    drawerIndex.value = drawerEvent.value ? events.indexOf(drawerEvent.value) : -1;
    // 跟随中切换链路：旧订阅按旧 traceId 过滤，需重建
    restartFollow();
  } catch (cause) {
    if (seq === traceEventsReqSeq) {
      const aborted = cause instanceof Error && (cause.name === "AbortError" || cause.message === "aborted");
      eventsError.value = aborted
        ? "链路事件加载超过 90 秒，已停止等待；可重试或缩小时间范围"
        : cause instanceof Error ? cause.message : "链路事件加载失败";
      // 没有事件就没有可跟随的链路，避免开关停在「连接中…」。
      stopFollowing();
    }
  } finally {
    if (seq === traceEventsReqSeq) detailLoading.value = false;
  }
}

/** 重试链路事件：清掉失败的空缓存与在途记录，避免复用旧 Promise。 */
function retryTraceEvents(): void {
  const traceId = summary.value?.traceId;
  if (!traceId) return;
  traceEventsCache.delete(traceId);
  inflightEvents.delete(traceId);
  void loadTraceEvents(traceId);
}

/** 瀑布时间轴几何：left = 相对首条偏移占比，width = 与下一条间隔占比（保底可见） */
function barStyle(event: LoggerEvent, index: number): Record<string, string> {
  const events = visibleEvents.value;
  const firstTs = Number(events[0]?.ts ?? 0);
  const span = Math.max(1, Number(events[events.length - 1]?.ts ?? firstTs) - firstTs);
  const left = (Number(event.ts ?? firstTs) - firstTs) / span;
  const nextTs = index + 1 < events.length ? Number(events[index + 1].ts ?? event.ts) : Number(event.ts);
  const width = Math.min(1 - left, Math.max(0.015, (nextTs - Number(event.ts ?? firstTs)) / span));
  return { left: `${(left * 100).toFixed(2)}%`, width: `${(Math.max(0.008, width) * 100).toFixed(2)}%` };
}

const summary = computed<LoggerTraceSummary | null>(() => selected.value);

/* ==================== 搜索工具条（列表改 ReTree 后由页面自持） ==================== */

/** 搜索草稿：点「搜索」才提交为查询条件（草稿变化不即时查询） */
const traceSearchModel = ref<{ app: string; traceId: string; errorOnly: string; provider: string; limit: number; range: [number, number] | null }>({
  app: "",
  traceId: "",
  errorOnly: "all",
  provider: "all",
  limit: 50,
  range: null,
});

/** 链路时间快捷项：与检索页同口径，点中即提交并重查列表 */
const traceQuickRanges: Array<{ label: string; minutes?: number; today?: boolean }> = [
  { label: "近15分钟", minutes: 15 },
  { label: "近1小时", minutes: 60 },
  { label: "近6小时", minutes: 360 },
  { label: "近24小时", minutes: 1440 },
  { label: "今天", today: true },
];

const activeTraceQuick = computed<string>(() => {
  const range = traceTimeRange.value;
  if (!range) return "";
  const [s, e] = range;
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  if (s === midnight.getTime()) return "今天";
  const bySpan = traceQuickRanges.find((item) => !item.today && item.minutes && e - s === item.minutes * 60_000);
  return bySpan ? bySpan.label : "";
});

function applyTraceQuickRange(item: { label: string; minutes?: number; today?: boolean }): void {
  const end = Date.now();
  let start: number;
  if (item.today) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    start = day.getTime();
  } else {
    start = end - (item.minutes ?? 60) * 60_000;
  }
  traceSearchModel.value.range = [start, end];
  traceTimeRange.value = [start, end];
  void loadTraces();
}
/** 应用下拉选项（来自 /apps 清单） */
const appOptions = computed(() => Array.from(new Set(apps.value.map((item) => item.app).filter((app): app is string => Boolean(app))))
  .map((app) => ({ label: app, value: app })));

/** 点「搜索」：草稿提交为查询条件；带 TraceId 时直查该链路，否则按条件拉链路列表 */
function applyFilters(): void {
  const model = traceSearchModel.value;
  appFilter.value = String(model.app ?? "");
  errorOnly.value = String(model.errorOnly ?? "all") === "error";
  providerFilter.value = String(model.provider ?? "all");
  traceTimeRange.value = Array.isArray(model.range) ? ([...model.range] as [number, number]) : null;
  limit.value = Number(model.limit ?? 50) || 50;
  const traceId = String(model.traceId ?? "").trim();
  if (traceId) {
    void selectByTraceId(traceId);
  } else {
    void loadTraces();
  }
}

/** 空链路一键放宽：清掉来源/错误过滤并放宽到近 24 小时，避免用户在空态里逐个猜筛选项。 */
function widenTraceFilters(): void {
  const end = Date.now();
  const start = end - 1440 * 60_000;
  traceSearchModel.value = {
    ...traceSearchModel.value,
    errorOnly: "all",
    provider: "all",
    range: [start, end],
  };
  errorOnly.value = false;
  providerFilter.value = "all";
  traceTimeRange.value = [start, end];
  void loadTraces();
}

/** 点「重置」：草稿与条件复位后重查链路列表 */
function resetFilters(): void {
  traceSearchModel.value = { app: "", traceId: "", errorOnly: "all", provider: "all", limit: 50, range: null };
  appFilter.value = "";
  errorOnly.value = false;
  providerFilter.value = "all";
  traceTimeRange.value = null;
  limit.value = 50;
  void loadTraces();
}

/** 解析真实 URL hash 上的查询参数：history.replaceState 回写不会触发 router 重新解析，route.query 是旧值 */
function hashQueryParam(name: string): string {
  try {
    const hash = window.location.hash || "";
    const q = hash.indexOf("?");
    return (new URLSearchParams(q >= 0 ? hash.slice(q + 1) : "").get(name) ?? "").trim();
  } catch {
    return "";
  }
}

onMounted(async () => {
  measureWorkspace();
  if (typeof ResizeObserver !== "undefined" && viewRoot.value) {
    layoutObserver = new ResizeObserver(measureWorkspace);
    layoutObserver.observe(viewRoot.value);
  } else {
    window.addEventListener("resize", measureWorkspace);
  }
  // 视图形态 / traceId 从 URL 还原（经 history.replaceState 写入，刷新 / 分享可还原）。
  // 宿主壳按 fullPath 重挂载页面组件时 route.query 仍是旧值（replaceState 不触发 router
  // 解析）；壳层还可能把 hash 值加密成 enc1~（键名明文，解密在壳层）——密文不能当
  // traceId 查询。因此优先取壳层已解密的 route.query，否则回退解析真实 URL 的 hash 参数。
  const routeView = ["tree", "flow", "spans"].includes(String(route.query.view)) ? route.query.view : hashQueryParam("view");
  if (routeView === "tree" || routeView === "flow" || routeView === "spans") viewMode.value = routeView;
  const routeStart = Number(route.query.startTs ?? hashQueryParam("startTs") ?? "");
  const routeEnd = Number(route.query.endTs ?? hashQueryParam("endTs") ?? "");
  if (Number.isFinite(routeStart) && Number.isFinite(routeEnd) && routeStart > 0 && routeEnd >= routeStart) {
    traceTimeRange.value = [routeStart, routeEnd];
    traceSearchModel.value.range = [routeStart, routeEnd];
  }
  // 检索页「查看链路」等入口：?traceId=xxx 直达（预填进搜索区草稿）
  const routeTraceId = typeof route.query.traceId === "string" ? route.query.traceId.trim() : "";
  const queryTraceId = [routeTraceId, hashQueryParam("traceId")].find((v) => v && !v.startsWith("enc1~")) ?? "";
  if (queryTraceId) {
    traceSearchModel.value = { ...traceSearchModel.value, traceId: queryTraceId };
  }
  // 应用目录不阻塞列表或 TraceId 直查；所有事件入口仍共享缓存与在途请求。
  // 带 traceId 直达时只查该链路事件，不并行发起全量 /traces 扫描（194 上可达分钟级，
  // 会拖慢直达且与已选链路无关）；列表在直查完成后后台补载，不阻塞详情区。
  if (queryTraceId) {
    await Promise.allSettled([
      fetchApps(appsController.signal).then((data) => { if (!disposed) apps.value = Array.isArray(data) ? data : []; }),
      selectByTraceId(queryTraceId),
    ]);
    if (!disposed) void loadTraces();
  } else {
    await Promise.allSettled([
      fetchApps(appsController.signal).then((data) => { if (!disposed) apps.value = Array.isArray(data) ? data : []; }),
      loadTraces(),
    ]);
  }
});
</script>

<template>
  <div ref="viewRoot" class="trace-view logger-scope">
    <!-- 搜索工具条：应用 / TraceId 直查 / 链路状态 / 条数 + 搜索 / 重置 / 刷新 -->
    <div class="logger-card trace-toolbar">
      <div class="toolbar-field">
        <span class="field-label">应用</span>
        <ReSelect v-model="traceSearchModel.app" class="tf-app" placeholder="全部应用" aria-label="按应用查找链路" clearable filterable>
          <ReOption v-for="opt in appOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </ReSelect>
      </div>
      <div class="toolbar-field">
        <span class="field-label">TraceId</span>
        <ReInput
          v-model="traceSearchModel.traceId"
          class="logger-mono-input tf-traceid"
          placeholder="输入 traceId 直查链路"
          aria-label="TraceId 直查链路"
          clearable
          @keyup.enter="applyFilters"
        />
      </div>
      <div class="toolbar-field">
        <span class="field-label">链路状态</span>
        <ReSelect v-model="traceSearchModel.errorOnly" class="tf-status" aria-label="链路状态">
          <ReOption label="全部链路" value="all" />
          <ReOption label="仅含错误" value="error" />
        </ReSelect>
      </div>
      <div class="toolbar-field">
        <span class="field-label">来源</span>
        <ReSelect v-model="traceSearchModel.provider" class="tf-provider" aria-label="链路来源">
          <ReOption label="全部来源" value="all" />
          <ReOption label="OpenTelemetry" value="opentelemetry" />
          <ReOption label="SkyWalking" value="skywalking" />
          <ReOption label="Logger" value="logger" />
        </ReSelect>
      </div>
      <div class="toolbar-field">
        <span class="field-label">时间</span>
        <ReDatePicker
          v-model="traceSearchModel.range"
          type="datetimerange"
          class="tf-range"
          value-format="x"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          aria-label="链路时间范围"
          clearable
        />
      </div>
      <div class="toolbar-field trace-quick-ranges" role="group" aria-label="链路快捷时间范围">
        <ReButton
          v-for="item in traceQuickRanges"
          :key="item.label"
          size="small"
          text
          type="primary"
          :class="{ 'quick-item--active': activeTraceQuick === item.label }"
          @click.stop="applyTraceQuickRange(item)"
        >
          {{ item.label }}
        </ReButton>
      </div>
      <div class="toolbar-field">
        <span class="field-label">条数</span>
        <ReSelect v-model="traceSearchModel.limit" class="tf-limit" aria-label="链路返回条数">
          <ReOption label="50 条" :value="50" />
          <ReOption label="100 条" :value="100" />
          <ReOption label="200 条" :value="200" />
        </ReSelect>
      </div>
      <div class="toolbar-field">
        <span class="field-label">布局</span>
        <ReSegmented v-model="viewLayout" :options="TRACE_LAYOUT_MODES" size="small" class="tf-layout" aria-label="链路页面布局" />
      </div>
      <div class="toolbar-actions">
        <ReButton type="primary" @click="applyFilters">搜索</ReButton>
        <ReButton @click="resetFilters">重置</ReButton>
        <ReButton @click="loadTraces">刷新</ReButton>
        <ReButton title="管理员受限方法诊断（不依赖当前链路）" @click="diagnosticVisible = true">方法诊断</ReButton>
      </div>
    </div>

    <ReSplitLayout v-if="viewLayout === 'split'" ref="splitRef" class="trace-workspace" :default-layout="workspaceLayout" @change="rememberLayout">
    <template #panel="{ activeTab }">
    <!-- 左侧只保留链路根，事件树移到右侧与时间轴 / 流程图同级 -->
    <section v-if="activeTab.id === 'tree'" class="trace-tree-card" aria-label="链路列表">
      <div class="trace-tree-head">
        <span class="trace-tree-title">链路列表</span>
        <span class="trace-tree-count" role="status">{{ loading ? "加载中…" : tracesError ? "加载失败" : `共 ${filteredTraces.length} 条` }}</span>
      </div>
      <div v-loading="loading" class="trace-tree-wrap">
        <ReErrorState v-if="tracesError" size="compact" :description="tracesError" retry-text="重试" @retry="loadTraces" />
        <div v-else-if="!loading && filteredTraces.length === 0" class="trace-empty-hint">
          <span>当前条件没有链路。可放宽到近 24 小时并清掉来源/错误过滤后重新查询。</span>
          <ReButton size="small" type="primary" plain @click="widenTraceFilters">放宽到近24小时</ReButton>
        </div>
        <ReTree
          v-else
          node-key="id"
          :data="treeData"
          :props="{ children: 'children', label: 'label' }"
          :indent="20"
          :expand-on-click-node="false"
          :current-node-key="selected?.traceId ? `t:${selected.traceId}` : undefined"
          highlight-current
          :empty-text="loading ? '链路加载中…' : '暂无链路'"
          @node-click="onTreeNodeClick"
        >
          <template #label="{ node }">
             <!-- trace 根行：两行（标识 + 时间 / 指标 + 标签），窄栏不截时间、不压没 traceId -->
            <span v-if="tn(node).kind === 'trace'" class="trace-row-line">
              <span class="trace-row-main">
                <span class="trace-id" :title="tn(node).traceId">{{ tn(node).traceId || "-" }}</span>
                <span class="meta-badge trace-provider-badge" :title="`链路来源：${providerLabel(tn(node).traceProvider)}`">{{ providerLabel(tn(node).traceProvider) }}</span>
                <span class="trace-time" :title="`${formatTs(tn(node).firstTs, true)} ~ ${formatTs(tn(node).lastTs, true)}`">{{ formatClock(tn(node).firstTs) }}</span>
              </span>
              <span class="trace-row-sub">
                <span class="trace-node-metrics">
                  <span class="meta-badge">事件 {{ tn(node).count ?? 0 }}</span>
                  <span class="meta-badge" :class="{ 'is-error': Number(tn(node).errorCount) > 0 }">错误 {{ tn(node).errorCount ?? 0 }}</span>
                  <span class="meta-badge">{{ formatDuration(tn(node).durationMs) }}</span>
                  <span
                    v-if="durationBarEnabled && maxTraceDurationMs > 0"
                    class="trace-row-duration"
                    role="img"
                    :aria-label="`耗时 ${formatDuration(tn(node).durationMs)}，占最大耗时 ${formatDuration(maxTraceDurationMs)} 的 ${maxTraceDurationMs > 0 ? ((Number(tn(node).durationMs ?? 0) / maxTraceDurationMs) * 100).toFixed(1) : '0.0'}%`"
                    :title="`耗时 ${formatDuration(tn(node).durationMs)} / 最大 ${formatDuration(maxTraceDurationMs)}`"
                  >
                    <span class="trace-row-duration-track">
                      <span class="trace-row-duration-fill" :style="{ width: `${Math.min(100, (Number(tn(node).durationMs ?? 0) / maxTraceDurationMs) * 100)}%` }" />
                    </span>
                  </span>
                </span>
                <span
                  class="trace-node-tags"
                  :title="`应用: ${(tn(node).apps ?? []).join(', ') || '-'}｜实例: ${(tn(node).instances ?? []).join(', ') || '-'}`"
                >
                  <span v-for="a in (tn(node).apps ?? []).slice(0, 2)" :key="`a-${a}`" class="node-chip">{{ a }}</span>
                  <span v-for="inst in (tn(node).instances ?? []).slice(0, 2)" :key="`i-${inst}`" class="node-chip node-chip--muted">{{ inst }}</span>
                </span>
              </span>
             </span>
           </template>
        </ReTree>
      </div>
       <p class="trace-panel-foot">选择链路后，在右侧事件树、时间轴或流程图中查看事件</p>
    </section>

    <!-- 中间分析区：摘要 / 时间轴 / 事件时序图 -->
    <section v-else-if="activeTab.id === 'analysis' && summary" class="trace-detail" aria-label="链路分析">
      <div class="trace-detail-head">
        <div class="trace-summary-title">
          <h2 class="trace-detail-title">链路详情</h2>
          <span class="trace-summary-id">
            <span class="trace-id" :title="summary.traceId ?? ''">{{ summary.traceId }}</span>
            <CopyButton :text="summary.traceId ?? ''" label="TraceId" />
          </span>
        </div>
        <div class="trace-summary-stats">
          <div><strong>{{ detailLoading ? "—" : formatDuration(summary.durationMs) }}</strong><span>{{ durationLabel }}</span></div>
          <div><strong>{{ detailLoading ? "—" : (summary.count ?? 0) }}</strong><span>日志事件</span></div>
          <div :class="{ 'has-errors': !detailLoading && Number(summary.errorCount) > 0 }"><strong>{{ detailLoading ? "—" : (summary.errorCount ?? 0) }}</strong><span>错误事件</span></div>
        </div>
        <div class="trace-duration-row">
          <span class="trace-duration-label">耗时对比</span>
          <span class="trace-duration-switch">
            <ReSwitch v-model="durationBarEnabled" size="small" aria-label="显示耗时进度条" />
            <span>{{ durationBarEnabled ? "开启" : "关闭" }}</span>
          </span>
        </div>
        <div v-if="durationBarEnabled" class="trace-duration-bar-row">
          <div
            class="trace-duration-track"
            role="progressbar"
            :aria-valuemin="0"
            :aria-valuemax="100"
            :aria-valuenow="Math.round(summaryDurationPct)"
            :aria-label="`当前链路耗时 ${formatDuration(summary.durationMs)}，占最大耗时 ${formatDuration(maxTraceDurationMs)} 的 ${summaryDurationPct.toFixed(1)}%`"
            :title="`当前 ${formatDuration(summary.durationMs)} / 最大 ${formatDuration(maxTraceDurationMs)}（${summaryDurationPct.toFixed(1)}%）`"
          >
            <span class="trace-duration-fill" :style="{ width: `${summaryDurationPct}%` }" />
          </div>
          <span class="trace-duration-meta">{{ formatDuration(summary.durationMs) }} / 最大 {{ formatDuration(maxTraceDurationMs) }} · {{ summaryDurationPct.toFixed(1) }}%</span>
        </div>
        <div class="trace-summary-meta">
          <span>来源 {{ providerLabel(summary.traceProvider) }}</span>
          <span>起 <time>{{ formatTs(summary.firstTs, true) }}</time></span>
          <span>止 <time>{{ formatTs(summary.lastTs, true) }}</time></span>
          <span v-if="(summary.apps ?? []).length" class="trace-summary-source">应用 {{ (summary.apps ?? []).join(" · ") }}</span>
          <span v-if="(summary.instances ?? []).length" class="trace-summary-source">实例 {{ (summary.instances ?? []).join(" · ") }}</span>
        </div>
      </div>
      <div class="trace-detail-controls">
        <ReSegmented
          :model-value="viewMode"
          :options="VIEW_MODES"
          size="small"
          aria-label="链路事件视图"
           @update:model-value="(v: string | number | boolean | undefined) => (viewMode = v === 'spans' ? 'spans' : v === 'tree' ? 'tree' : v === 'flow' ? 'flow' : 'timeline')"
        />
        <span class="follow-switch" title="开启后通过 SSE 订阅该链路（服务端按 traceId 过滤），新事件实时追加">
          <ReSwitch :model-value="following" :disabled="detailLoading" size="small" aria-label="实时跟随当前链路" @update:model-value="onFollowChange" />
          <span class="follow-label" :class="{ 'is-live': liveConnected }">
            <span class="live-dot" :class="{ 'is-live': liveConnected }"></span>
            {{ following ? (liveConnected ? "实时跟随中" : "连接中…") : "实时跟随" }}
          </span>
        </span>
         <ReButton
           size="small"
           text
           circle
           class="trace-icon-action"
           :disabled="!drawerEvent || detailLoading"
           :aria-expanded="compactInspector ? drawerVisible : inspectorExpanded"
           aria-label="打开事件详情"
           title="打开事件详情"
           @click="showEventDetail"
         >
           <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13ZM7 8.5h10M7 12h6M7 15.5h8" /></svg>
         </ReButton>
        <span class="event-filters">
          <ReSwitch v-model="eventErrorOnly" size="small" aria-label="仅看错误事件" />
          <span class="field-label">仅错误</span>
          <ReSelect v-model="eventLevelFilter" size="small" class="level-filter" aria-label="链路事件级别" title="按级别过滤链路内事件">
            <ReOption label="全部级别" value="all" />
            <ReOption v-for="lv in LOG_LEVELS" :key="lv" :label="lv" :value="lv" />
          </ReSelect>
          <ReInput v-model="eventKeyword" size="small" class="kw-filter" placeholder="过滤消息 / Logger" aria-label="链路事件关键字" clearable />
          <span class="event-count-hint" title="当前展示 / 链路已加载事件总数">{{ visibleEvents.length }}/{{ traceEvents.length }} 条</span>
        </span>
      </div>

      <div class="trace-analysis-body">
      <SpanTracePanel v-if="viewMode === 'spans'" :key="summary.traceId" :logger-trace-id="summary.traceId ?? ''" :events="traceEvents" :trace-provider="summary.traceProvider" />
      <!-- 事件树视图：事件节点与详情节点位于右侧分析区，不再挤占左侧链路根列表 -->
      <template v-else-if="viewMode === 'tree'">
        <div v-loading="detailLoading" element-loading-background="transparent" class="trace-event-tree">
          <ReErrorState v-if="eventsError" size="compact" :description="eventsError" retry-text="重试" @retry="retryTraceEvents" />
          <ReEmpty v-else-if="traceEvents.length === 0 && !detailLoading" description="该链路暂无事件" :image-size="64" />
          <ReEmpty v-else-if="eventTreeData.length === 0 && !detailLoading" description="无匹配事件（调整级别 / 关键字过滤）" :image-size="64" />
          <ReTree
            v-else
            node-key="id"
            :data="eventTreeData"
            :props="{ children: 'children', label: 'label' }"
            :indent="18"
            :default-expanded-keys="expandedEventKeys"
            :current-node-key="currentEventNodeKey"
            :expand-on-click-node="true"
            highlight-current
            @node-click="onTreeNodeClick"
            @node-expand="onEventTreeNodeExpand"
            @node-collapse="onEventTreeNodeCollapse"
          >
            <template #label="{ node }">
              <span v-if="tn(node).kind === 'event'" class="event-row-line">
                <LevelTag :level="tn(node).level" />
                <span class="event-ts">{{ formatTs(tn(node).ts, true) }}</span>
                <span class="event-app" :title="`${tn(node).app || '-'} / ${tn(node).instance || '-'}`">
                  {{ tn(node).app || "-" }}<template v-if="tn(node).instance"> / {{ tn(node).instance }}</template>
                </span>
                <span class="event-msg" :title="tn(node).message">{{ tn(node).logger || "-" }} · {{ tn(node).message || "-" }}</span>
              </span>
              <span v-else class="event-detail">
                <TraceEventDetail :event="tn(node).event" :trace-id="tn(node).traceId" />
              </span>
            </template>
          </ReTree>
        </div>
      </template>

      <!-- 流程图视图：事件按时间顺序连边（时序近似，非服务调用拓扑），点节点看详情 -->
      <template v-else-if="viewMode === 'flow'">
        <p class="flow-hint">
          流程图为该链路事件的<b>时间时序视图</b>（日志事件无 span 父子关系，按发生顺序连边，非服务调用拓扑）；
          节点颜色对应日志级别，点击节点查看该事件完整详情。
        </p>
        <div v-loading="detailLoading" element-loading-background="transparent" class="trace-flow">
          <ReErrorState v-if="eventsError" size="compact" :description="eventsError" retry-text="重试" @retry="retryTraceEvents" />
          <ReEmpty v-else-if="traceEvents.length === 0 && !detailLoading" description="该链路暂无事件" :image-size="64" />
          <ReEmpty v-else-if="visibleEvents.length === 0 && !detailLoading" description="无匹配事件（调整级别 / 关键字过滤）" :image-size="64" />
          <ReFlowGraph
            v-else
            :data="flowData"
            :node-types="flowNodeTypes"
            readonly
            :show-palette="false"
            :show-properties="false"
            :show-toolbar="true"
            toolbar-visibility="hover"
            toolbar-position="bottom"
            :menu-items="[]"
            height="100%"
            @node-click="onFlowNodeClick"
          />
        </div>
        <p v-if="eventsTruncated" class="flow-truncated">
          事件较多：已加载前 {{ EVENTS_LIMIT }} 条（后端单次上限），完整链路请按应用 / 时间范围缩小后查看。
        </p>
        <p v-if="visibleEvents.length > FLOW_MAX_NODES" class="flow-truncated">
          流程图仅展示前 {{ FLOW_MAX_NODES }} 个（当前 {{ visibleEvents.length }} 个），完整序列请切回「时间轴」查看。
        </p>
      </template>

      <!-- 时间轴视图（默认）：点行展开详情，窄容器改用抽屉 -->
      <template v-else>
        <div v-loading="detailLoading" element-loading-background="transparent" class="trace-timeline">
          <ReErrorState v-if="eventsError" size="compact" :description="eventsError" retry-text="重试" @retry="retryTraceEvents" />
          <ReEmpty v-else-if="traceEvents.length === 0 && !detailLoading" description="该链路暂无事件" :image-size="64" />
          <ReEmpty v-else-if="visibleEvents.length === 0 && !detailLoading" description="无匹配事件（调整级别 / 关键字过滤）" :image-size="64" />
          <p v-if="eventsTruncated" class="flow-truncated">
            事件较多：已加载前 {{ EVENTS_LIMIT }} 条（后端单次上限），完整链路请按应用 / 时间范围缩小后查看。
          </p>
          <button
            v-for="(event, index) in visibleEvents"
            :key="`${event.ts}-${index}`"
            type="button"
            class="trace-row"
            :class="{ 'is-error': normLevel(event.level) === 'ERROR', 'is-active': index === activeEventIndex }"
            :aria-pressed="index === activeEventIndex"
            title="点击查看事件详情"
            @click="openEventDetail(event, index)"
          >
            <span class="trace-ts">{{ formatTs(event.ts, true) }}</span>
            <span class="trace-bar-track">
              <span class="trace-bar" :class="`trace-bar--${normLevel(event.level).toLowerCase()}`" :style="barStyle(event, index)"></span>
            </span>
            <LevelTag :level="event.level" />
            <span class="trace-event-text">
              <span class="trace-msg" :title="event.message">{{ event.message || "-" }}</span>
              <span class="trace-app" :title="`${event.app || '-'} / ${event.instance || '-'} · ${event.logger || '-'}`">{{ event.app || "-" }}<template v-if="event.instance"> / {{ event.instance }}</template> · {{ event.logger || "-" }}</span>
            </span>
          </button>
        </div>
      </template>
      </div>
       <p class="trace-panel-foot">{{ viewMode === "spans" ? "Span 来自所选链路 SPI，未安装或后端不可用不影响日志视图" : viewMode === "tree" ? "展开事件查看字段，点击事件可打开详情" : viewMode === "flow" ? "点击节点查看完整事件；连线仅表示发生顺序" : "条带表示相邻日志间隔，不代表服务 span 耗时" }}</p>
    </section>
    <section v-else-if="activeTab.id === 'analysis'" class="trace-detail trace-detail-empty" aria-label="链路分析">
      <ReEmpty description="从左侧选择链路，或输入 TraceId 直查" :image-size="80" />
    </section>

    <!-- 详情按需加入第三栏，继续复用完整字段组件 -->
    <aside v-else-if="activeTab.id === 'inspector'" class="trace-inspector" aria-label="事件详情">
      <div class="trace-inspector-head">
        <h2 class="trace-detail-title">事件详情</h2>
        <span v-if="drawerEvent" class="event-count-hint">第 {{ drawerIndex + 1 }} / {{ traceEvents.length }} 条</span>
         <ReButton
           size="small"
           text
           circle
           class="trace-icon-action"
           aria-label="收起事件详情"
           title="收起事件详情"
           @click="inspectorExpanded = false"
         >
           <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7M8 12h12" /></svg>
         </ReButton>
      </div>
      <div v-loading="detailLoading" element-loading-background="transparent" class="trace-inspector-body">
        <TraceEventDetail
          v-if="drawerEvent"
          :event="drawerEvent"
          :trace-id="summary?.traceId || drawerEvent.traceId"
          :relative-ms="drawerRelativeMs"
          :gap-ms="drawerGapMs"
        />
        <ReEmpty v-else description="选择时间轴事件、流程图节点或树中事件查看完整字段" :image-size="60" />
      </div>
    </aside>
    </template>
    </ReSplitLayout>
    <!-- 树模式：单栏链路树，展开链路即是 lazy 加载事件，不再占用右侧分析区 -->
    <section v-else class="logger-card trace-tree-card trace-tree-full" aria-label="链路树">
      <div class="trace-tree-head">
        <span class="trace-tree-title">链路树</span>
        <span class="trace-tree-count" role="status">{{ loading ? "加载中…" : tracesError ? "加载失败" : `共 ${filteredTraces.length} 条` }}</span>
        <span class="trace-tree-hint">展开链路即时加载事件，点击事件看完整字段</span>
      </div>
      <div v-loading="loading" class="trace-tree-wrap">
        <ReErrorState v-if="tracesError" size="compact" :description="tracesError" retry-text="重试" @retry="loadTraces" />
        <div v-else-if="!loading && filteredTraces.length === 0" class="trace-empty-hint">
          <span>当前条件没有链路。可放宽到近 24 小时并清掉来源/错误过滤后重新查询。</span>
          <ReButton size="small" type="primary" plain @click="widenTraceFilters">放宽到近24小时</ReButton>
        </div>
        <ReTree
          v-else
          node-key="id"
          :data="treeModeData"
          :props="{ children: 'children', label: 'label' }"
          :indent="20"
          :expand-on-click-node="true"
          :default-expanded-keys="treeExpandedKeys"
          highlight-current
          :empty-text="loading ? '链路加载中…' : '暂无链路'"
          @node-click="onTreeModeNodeClick"
          @node-expand="onAnyNodeExpand"
          @node-collapse="onTreeModeCollapse"
        >
          <template #label="{ node }">
            <span v-if="tn(node).kind === 'trace'" class="trace-row-line">
              <span class="trace-row-main">
                <span class="trace-id" :title="tn(node).traceId">{{ tn(node).traceId || "-" }}</span>
                <span class="meta-badge trace-provider-badge">{{ providerLabel(tn(node).traceProvider) }}</span>
                <span class="trace-time" :title="`${formatTs(tn(node).firstTs, true)} ~ ${formatTs(tn(node).lastTs, true)}`">{{ formatClock(tn(node).firstTs) }}</span>
              </span>
              <span class="trace-row-sub">
                <span class="trace-node-metrics">
                  <span class="meta-badge">事件 {{ tn(node).count ?? 0 }}</span>
                  <span class="meta-badge" :class="{ 'is-error': Number(tn(node).errorCount) > 0 }">错误 {{ tn(node).errorCount ?? 0 }}</span>
                  <span class="meta-badge">{{ formatDuration(tn(node).durationMs) }}</span>
                </span>
                <span class="trace-node-tags">
                  <span v-for="a in (tn(node).apps ?? []).slice(0, 2)" :key="`t-a-${a}`" class="node-chip">{{ a }}</span>
                  <span v-for="inst in (tn(node).instances ?? []).slice(0, 2)" :key="`t-i-${inst}`" class="node-chip node-chip--muted">{{ inst }}</span>
                </span>
              </span>
            </span>
            <span v-else-if="tn(node).kind === 'event'" class="trace-event-row">
              <span class="trace-event-time">{{ formatClock(tn(node).ts) }}</span>
              <span class="meta-badge" :class="{ 'is-error': tn(node).level === 'ERROR' }">{{ tn(node).level }}</span>
              <span class="trace-event-logger" :title="tn(node).logger">{{ tn(node).logger }}</span>
              <span class="trace-event-message" :title="tn(node).message">{{ tn(node).message }}</span>
            </span>
            <span v-else class="trace-placeholder-row">{{ tn(node).label }}</span>
          </template>
        </ReTree>
      </div>
      <p class="trace-panel-foot">树模式只渲染这一栏；切回「分栏」可看时间轴、流程图与后端 Span</p>
    </section>

    <!-- 窄容器按需打开详情 -->
    <ReDrawer v-if="compactInspector || viewLayout === 'tree'" v-model="drawerVisible" title="事件详情" size="min(520px, 100vw)" append-to-body class="trace-event-drawer">
      <TraceEventDetail
        v-if="drawerEvent"
        :event="drawerEvent"
        :trace-id="summary?.traceId || drawerEvent.traceId"
        :relative-ms="drawerRelativeMs"
        :gap-ms="drawerGapMs"
      />
    </ReDrawer>

    <!-- 方法诊断独立于当前链路：不根据日志应用/实例猜项目或进程 -->
    <ReDrawer v-model="diagnosticVisible" title="方法诊断（管理员）" size="min(760px, 100vw)" append-to-body class="trace-diagnostic-drawer">
      <MethodDiagnosticPanel />
    </ReDrawer>
  </div>
</template>

<style scoped>
/* 链路目录 / 事件分析 / 按需详情；分栏与拖拽交给 ReSplitLayout。 */
.trace-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  min-width: 0;
  min-height: 0;
  container-type: inline-size;
}

.trace-view > .logger-card {
  border-radius: var(--radius-md);
}

.trace-workspace {
  flex: 1;
  min-width: 0;
  min-height: 360px;
  height: auto;
}

.trace-tree-card,
.trace-detail,
.trace-inspector {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}

.trace-panel-foot {
  flex: none;
  margin: 0;
  padding: 10px 14px;
  border-top: 1px solid var(--border-light);
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-secondary);
}

.trace-detail-empty {
  align-items: center;
  justify-content: center;
}

/* ==================== 搜索工具条 ==================== */
.trace-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  flex: none;
  align-items: flex-end;
}

.trace-toolbar .toolbar-field {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

/* 快捷时间范围：与其它字段同基线横排。此前是列方向，5 个按钮竖着堆成
   120px 高的一列，把工具条顶成两行半、右侧挤出大片空白（2026-12-17 截图实测）。 */
.trace-toolbar .toolbar-field.trace-quick-ranges {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding-bottom: 1px;
}

.trace-quick-ranges :deep(.el-button + .el-button) {
  margin-left: 0;
}

.trace-quick-ranges :deep(.quick-item--active) {
  font-weight: 600;
}

.trace-toolbar .field-label {
  font-size: 12px;
}

.tf-app {
  width: 156px;
}

.tf-traceid {
  width: 260px;
}

.tf-status {
  width: 130px;
}

.tf-limit {
  width: 100px;
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex-wrap: wrap;
}

.toolbar-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

/* ==================== 链路树 ==================== */
.trace-tree-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-height: 48px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-light);
  flex: none;
}

.trace-tree-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.trace-tree-count {
  font-size: 12px;
  font-family: var(--font-mono);
  color: var(--text-secondary);
}

/* 三个面板独立滚动，事件展开不挤走分析区。 */
.trace-tree-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.trace-empty-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 4px;
  color: var(--text-secondary);
  font-size: 12px;
}

.trace-tree-wrap :deep(.el-tree-node__content) {
  height: auto;
  min-height: 36px;
  align-items: flex-start;
  border-bottom: 1px solid var(--border-light);
  border-radius: 0;
}

.trace-tree-wrap :deep(.el-tree-node__expand-icon) {
  margin-top: 11px;
}

.trace-tree-wrap :deep(.el-tree-node__children) {
  margin-left: 10px;
  border-left: 1px solid var(--border-light);
}

.trace-tree-wrap :deep(.re-tree__node-label) {
  width: 100%;
  min-width: 0;
  white-space: normal;
  overflow: hidden;
}

/* 选中链路高亮（el-tree highlight-current + 直查 setCurrentKey） */
.trace-view :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: var(--el-color-primary-light-9);
  box-shadow: inset 3px 0 var(--el-color-primary);
}

.trace-id {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-primary);
}

.caret-spin {
  animation: caret-spin 0.8s linear infinite;
}

@keyframes caret-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

/* 链路根行两行堆叠（标识 + 时间 / 指标 + 标签）。
   单行布局时 flex 先把可伸缩的 traceId 压成 0 宽（列表里看不到链路标识），
   再把时间列截成半截；两行后两者都在，窄栏只截断省略。 */
.trace-row-line {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  min-width: 0;
  font-size: 12px;
  line-height: 20px;
  padding: 5px 8px 5px 0;
  overflow: hidden;
}

.trace-row-main,
.trace-row-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}

.trace-row-line .trace-id {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-row-line .trace-provider-badge,
.trace-row-line .trace-time {
  flex: none;
  white-space: nowrap;
}

.trace-node-metrics {
  flex: none;
  display: inline-flex;
  gap: 5px;
}

.meta-badge {
  flex: none;
  font-size: 11px;
  line-height: 18px;
  padding: 0 6px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  white-space: nowrap;
}

.meta-badge.is-error {
  color: var(--log-level-error);
  font-weight: 600;
}

.trace-time {
  flex: none;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.trace-node-tags {
  flex: 1 1 auto;
  display: inline-flex;
  overflow: hidden;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

/* ==================== 树模式（单栏 lazy 展开） ==================== */
/* 树模式卡片是 .trace-view 的 flex 子项：用 flex:1 吃工具条之外的剩余高度。
   不能沿用分栏面板的 height:100%（那会按整页高度算，卡片被工具条顶出视口）。 */
.trace-tree-full {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}

.trace-tree-hint {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-muted);
}

/* 事件行：time + level + logger + message，单行省略 */
.trace-event-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 2px 8px 2px 0;
  font-size: 12px;
  line-height: 20px;
  overflow: hidden;
}

.trace-event-time {
  flex: none;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-secondary);
}

.trace-event-logger {
  flex: 0 1 220px;
  min-width: 60px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-event-message {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-placeholder-row {
  display: inline-block;
  padding: 2px 8px 2px 0;
  font-size: 12px;
  color: var(--text-muted);
}

.tf-layout {
  min-width: 132px;
}

.node-chip {
  flex: none;
  max-width: 132px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  line-height: 18px;
  padding: 0 6px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}

.node-chip--muted {
  color: var(--text-muted);
  border-style: dashed;
}

/* 事件子行：级别 + 时间 + 应用/实例 + Logger · 消息 */
.event-row-line {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 5px 8px;
  width: 100%;
  min-width: 0;
  font-size: 12px;
  line-height: 20px;
  padding: 10px 10px 10px 0;
}

.event-ts {
  min-width: 0;
  font-size: 10px;
  white-space: normal;
  font-family: var(--font-mono);
  color: var(--text-secondary);
}

.event-app {
  grid-column: 1 / -1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
}

.event-msg {
  grid-column: 1 / -1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  color: var(--text-primary);
}

/* 事件详情子节点（详情面板是 TraceEventDetail 的根，字段 / 消息 / 堆栈样式由组件自带）：
   外层 .re-tree__node-label 为 nowrap+ellipsis，这里恢复换行让面板完整铺开 */
.event-detail {
  display: block;
  width: 100%;
  white-space: normal;
}

.trace-tree-wrap :deep(.detail-item) {
  min-width: 0;
  max-width: 100%;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}

.trace-event-tree {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.trace-event-tree :deep(.el-tree-node__content) {
  height: auto;
  min-height: 38px;
  align-items: flex-start;
  border-bottom: 1px solid var(--border-light);
  border-radius: 0;
}

.trace-event-tree :deep(.re-tree__node-label) {
  width: 100%;
  min-width: 0;
  white-space: normal;
  overflow: hidden;
}

.trace-event-tree :deep(.detail-item) {
  min-width: 0;
  max-width: 100%;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}

.trace-icon-action {
  flex: none;
}

.trace-icon-action :deep(svg) {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* ==================== 链路详情区（时间轴 / 流程图 / 跟随） ==================== */
/* 实时跟随开关与连接状态点 */
.follow-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.follow-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.follow-label.is-live {
  color: var(--status-success);
}

.live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--pulse-offline);
}

.live-dot.is-live {
  background: var(--pulse-online);
  box-shadow: 0 0 0 3px var(--pulse-online-glow-out);
}

/* 链路内事件过滤（级别 / 关键字） */
.event-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex-basis: 100%;
  min-width: 0;
}

.level-filter {
  width: 110px;
}

.kw-filter {
  flex: 1;
  width: auto;
  min-width: 130px;
}

.event-count-hint {
  font-size: 12px;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  white-space: nowrap;
}

.flow-hint {
  margin: 0;
  padding: 10px 14px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-secondary);
  flex: none;
}

.flow-hint b {
  color: var(--text-primary);
}

/* 画布与时间轴共享剩余高度；操作栏由 ReFlowGraph 底部悬停配置承接。 */
.trace-flow {
  flex: 1;
  min-height: 280px;
  height: 100%;
  overflow: hidden;
}

.flow-truncated {
  margin: 0;
  padding: 8px 14px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-secondary);
  flex: none;
}

.trace-detail-head {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px;
  flex: none;
}

.trace-detail-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.trace-summary-title {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.trace-summary-id {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.trace-summary-id .trace-id {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  user-select: all;
}

.trace-summary-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.trace-summary-stats > div {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.trace-summary-stats strong {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.trace-summary-stats span {
  font-size: 11px;
  color: var(--text-secondary);
}

.trace-summary-stats .has-errors strong {
  color: var(--status-error);
}

.trace-summary-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 12px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-secondary);
}

.trace-summary-meta time {
  font-family: var(--font-mono);
}

.trace-duration-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.trace-duration-label {
  font-size: 11px;
  color: var(--text-secondary);
}

.trace-duration-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-secondary);
}

.trace-duration-bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.trace-duration-track {
  flex: 1;
  min-width: 0;
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--bg-fill);
}

.trace-duration-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500);
  transition: width var(--duration-normal) var(--ease-out);
}

.trace-duration-meta {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.trace-row-duration {
  display: inline-flex;
  align-items: center;
  width: 72px;
  flex: none;
}

.trace-row-duration-track {
  display: block;
  width: 100%;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--bg-fill);
}

.trace-row-duration-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500);
}

.trace-summary-source {
  flex-basis: 100%;
  overflow-wrap: anywhere;
}

.trace-detail-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid var(--border-light);
  border-bottom: 1px solid var(--border-light);
  flex: none;
}

.trace-analysis-body {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.trace-timeline {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 100px;
  overflow: auto;
}

.trace-row {
  display: grid;
  grid-template-columns: 86px 46px minmax(0, 1fr);
  align-items: center;
  gap: 7px 10px;
  flex: none;
  width: 100%;
  min-width: 0;
  border: 0;
  border-bottom: 1px solid var(--border-light);
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  font-size: 12px;
  text-align: left;
  padding: 14px;
  cursor: pointer;
}

.trace-row:hover {
  background: var(--bg-hover);
}

.trace-row.is-error {
  background: var(--el-color-danger-light-9);
}

/* 时间轴选中行高亮（点行 / 点流程图节点后对应） */
.trace-row.is-active {
  background: var(--el-color-primary-light-9);
  box-shadow: inset 3px 0 var(--el-color-primary);
}

.trace-row:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

.trace-ts {
  grid-column: 1;
  grid-row: 1 / 3;
  align-self: start;
  font-size: 10px;
  line-height: 1.8;
  font-family: var(--font-mono);
  color: var(--text-secondary);
}

.trace-bar-track {
  grid-column: 3;
  grid-row: 1;
  position: relative;
  height: 10px;
  background: var(--bg-sunken);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.trace-bar {
  position: absolute;
  top: 2px;
  height: 6px;
  border-radius: var(--radius-sm);
  background: var(--log-level-info);
}

.trace-bar--error {
  background: var(--log-level-error);
}

.trace-bar--warn {
  background: var(--log-level-warn);
}

.trace-bar--debug,
.trace-bar--trace {
  background: var(--log-level-debug);
}

.trace-app {
  display: block;
  font-size: 10px;
  line-height: 1.7;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-msg {
  display: block;
  min-width: 0;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  line-height: 1.7;
}

.trace-event-text {
  grid-column: 2 / -1;
  min-width: 0;
}

.trace-inspector-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  min-height: 48px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-light);
  flex: none;
}

.trace-inspector-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.trace-inspector-body :deep(.detail-grid) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}

.trace-inspector-body :deep(.detail-item) {
  display: grid;
  grid-template-columns: 60px minmax(0, 1fr);
  align-items: start;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.trace-inspector-body :deep(.detail-label) {
  white-space: nowrap;
}

.trace-inspector-body :deep(.detail-block) {
  margin-top: 16px;
}

.trace-inspector-body :deep(.detail-pre) {
  max-height: none;
}

.trace-inspector-body :deep(.mdc-chip),
.trace-tree-wrap :deep(.mdc-chip) {
  height: auto;
  min-height: 24px;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}

.trace-inspector-body :deep(.mdc-chip .el-tag__content),
.trace-tree-wrap :deep(.mdc-chip .el-tag__content) {
  min-width: 0;
  white-space: normal;
}

@container (max-width: 719px) {
  .trace-toolbar .toolbar-field {
    flex: 1 1 140px;
    min-width: 0;
  }

  .tf-app,
  .tf-traceid,
  .tf-status,
  .tf-limit {
    width: 100%;
  }

  .toolbar-actions {
    flex-basis: 100%;
    margin-left: 0;
  }

  .toolbar-actions :deep(.el-button) {
    min-height: 44px;
    flex: 1;
  }

  .trace-detail-controls :deep(.el-segmented__item),
  .trace-detail-controls > :deep(.el-button) {
    min-height: 44px;
  }

  .trace-detail-controls :deep(.el-switch) {
    min-height: 44px;
  }

  .trace-toolbar :deep(.el-input__wrapper),
  .trace-toolbar :deep(.el-select__wrapper),
  .event-filters :deep(.el-input__wrapper),
  .event-filters :deep(.el-select__wrapper) {
    min-height: 40px;
  }

  .trace-row {
    grid-template-columns: 74px 46px minmax(0, 1fr);
    gap: 7px 8px;
    padding: 12px 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .caret-spin {
    animation: none;
  }
}
</style>
