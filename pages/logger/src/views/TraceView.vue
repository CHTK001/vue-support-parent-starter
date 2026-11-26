<script setup lang="ts">
/**
 * 链路追踪（ReTree 树状富信息展示）：GET /v2/logger/traces 按 traceId 聚合摘要 + 树形逐条下钻。
 *
 * - 树第一层 = trace 根行（XRebel 风格单行富信息：traceId / 事件数 / 错误数 / 耗时 / 起止时间 / 应用实例标签）；
 * - 点根节点懒加载该链路的事件（GET /events?traceId=...），子行为事件行（级别 / 时间 / 应用实例 / Logger · 消息）；
 * - 事件行再点展开内联详情子节点：完整消息 / 堆栈 / MDC / 线程 / 实例（TraceEventDetail）；
 * - 左侧链路树联动中间时间轴 / 流程图，右侧常驻完整事件详情；窄容器改用详情抽屉；
 * - 支持路由查询参数 ?traceId=... 直达（检索页「查看链路」跳转入口）；
 * - 过滤条件（应用 / TraceId 直查 / 链路状态 / 返回条数）由页面自持搜索工具条承接
 *   （列表从 ReTable 换为 ReTree 后，不再有 ReTable 内置搜索区）；「仅看含错误链路」
 *   按摘要 errorCount 前端过滤（/traces 无该服务端参数）。
 *
 * 实现说明：ReTree 走本地数组模式（:data），懒加载在 node-expand 里经 ensureTraceEvents
 * fetch 后写入 eventsByTrace，由 computed 重建整棵树；重赋 data 会重建 el-tree 节点，
 * 展开态 / 高亮靠响应式 default-expanded-keys（expandedKeys）与 current-node-key 恢复。
 * 未加载的 trace 根挂一个「加载中」占位子节点以显示展开箭头；每个事件节点挂一个
 * 详情子节点，点击事件行（expand-on-click-node）即展开内联详情。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { Loading } from "@element-plus/icons-vue";
import ReTree from "@repo/ui/re-tree";
import type { ReTreeItem } from "@repo/ui/re-tree";
import ReFlowGraph from "@repo/ui/re-flow-graph";
import type { FlowEdge, FlowGraphData, FlowNode, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import { LOG_LEVELS, fetchApps, fetchEvents, fetchTraces, normLevel, openLogStream, type LoggerAppInfo, type LoggerEvent, type LoggerTraceSummary } from "../api/logger";
import { formatTs } from "../utils/format";
import LevelTag from "../components/LevelTag.vue";
import TraceEventDetail from "../components/TraceEventDetail.vue";
import CopyButton from "../components/CopyButton.vue";
import { cacheTraceEvents, inflightEvents, traceEventsCache } from "../utils/traceEventsCache";

const route = useRoute();
const viewRoot = ref<HTMLElement | null>(null);
const workspaceWidth = ref(0);
const compactInspector = computed(() => workspaceWidth.value < 1120);
let layoutObserver: ResizeObserver | null = null;

function measureWorkspace(): void {
  workspaceWidth.value = viewRoot.value?.clientWidth ?? 0;
}

/** 树节点：kind 区分 trace 根 / 事件子节点 / 事件详情节点 / 懒加载占位节点 */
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
const limit = ref(50);
const loading = ref(false);
const selected = ref<LoggerTraceSummary | null>(null);
const traceEvents = ref<LoggerEvent[]>([]);
const detailLoading = ref(false);

/* ==================== 详情区视图：瀑布时间轴（默认）/ 流程图 ==================== */

/** 详情区视图形态：timeline = 瀑布时间轴（默认）；flow = 流程图（事件时序） */
const viewMode = ref<"timeline" | "flow">("timeline");

/** el-segmented 视图切换选项 */
const VIEW_MODES = [
  { label: "时间轴", value: "timeline" },
  { label: "流程图", value: "flow" },
];

/** 单次拉取上限（后端 cursor 分页；返回 cursor 非空 = 还有更多被截断） */
const EVENTS_LIMIT = 500;
/** 实时跟随的内存保护上限：超出后丢弃最旧事件 */
const EVENTS_HARD_CAP = 2000;

/** 链路内事件过滤（级别 / 关键字）：只作用于当前链路已加载事件，时间轴 / 流程图 / 抽屉共用 */
const eventLevelFilter = ref("all");
const eventKeyword = ref("");
const visibleEvents = computed<LoggerEvent[]>(() => {
  let list = traceEvents.value;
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

/** 常驻详情与窄屏抽屉共用同一事件选择，切换容器宽度不丢失当前事件 */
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
const following = ref(false);
const liveConnected = ref(false);
let stopFollow: (() => void) | null = null;
const followedKeys = new Set<string>();

function eventKey(event: LoggerEvent): string {
  return `${String(event.ts ?? "")}|${normLevel(event.level)}|${event.logger ?? ""}|${event.message ?? ""}`;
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
      const key = eventKey(event);
      if (followedKeys.has(key)) return;
      followedKeys.add(key);
      const next = sortedEvents([...traceEvents.value, event]);
      if (next.length > EVENTS_HARD_CAP) next.splice(0, next.length - EVENTS_HARD_CAP);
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
  const pick = (name: string, fallback: string): string => css?.getPropertyValue(name).trim() || fallback;
  return [
    { type: "error", label: "错误", color: pick("--log-level-error", "#f56c6c") },
    { type: "warn", label: "警告", color: pick("--log-level-warn", "#e6a23c") },
    { type: "info", label: "信息", color: pick("--log-level-info", "#409eff") },
    { type: "debug", label: "调试", color: pick("--log-level-debug", "#909399") },
    { type: "trace", label: "跟踪", color: pick("--log-level-trace", "#b8bec9") },
    { type: "other", label: "其他", color: pick("--log-level-debug", "#909399") },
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

/** 时间轴 / 流程图 / 树下钻共用事件选择；窄容器点击时才打开详情抽屉 */
function openEventDetail(event: LoggerEvent | null | undefined, index: number): void {
  if (!event) return;
  drawerEvent.value = event;
  drawerIndex.value = traceEvents.value.findIndex((item) => eventKey(item) === eventKey(event));
  activeEventIndex.value = index;
  drawerVisible.value = compactInspector.value;
}

/** 点流程图节点：按节点 id（evt-<index>）定位事件并联动详情 */
function onFlowNodeClick(node: FlowNode): void {
  const m = /^evt-(\d+)$/.exec(String(node?.id ?? ""));
  if (!m) return;
  const index = Number(m[1]);
  openEventDetail(visibleEvents.value[index], index);
}

/* ==================== 链路树（ReTree 本地数组模式） ==================== */

/** 懒加载中的 trace 根（按节点 key 标记，行内显示转圈） */
const traceLoading = ref<Record<string, boolean>>({});
/** 已懒加载的链路事件（按 traceId）：computed 据此给 trace 根挂事件子节点 */
const eventsByTrace = ref<Record<string, LoggerEvent[]>>({});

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
function toEventNode(traceId: string, event: LoggerEvent, index: number): TraceNode {
  const key = `e:${traceId}:${index}:${String(event.ts ?? "")}`;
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

/** 懒加载占位节点：未加载的 trace 根挂它以显示展开箭头，展开后触发加载并替换 */
function toPlaceholderNode(traceNode: TraceNode): TraceNode {
  const key = `p:${traceNode.key}`;
  return { id: key, key, label: "加载事件中…", kind: "placeholder", traceId: traceNode.traceId };
}

/** 仅看含错误链路：按摘要 errorCount 前端过滤（/traces 暂无该服务端参数） */
const filteredTraces = computed<LoggerTraceSummary[]>(() =>
  errorOnly.value ? traces.value.filter((item) => Number(item.errorCount ?? 0) > 0) : traces.value,
);

/** ReTree 数据：trace 根 → （已加载的）事件子节点 →（每个事件节点的）详情子节点 */
const treeData = computed<TraceNode[]>(() =>
  filteredTraces.value.map((summary, index) => {
    const node = toTraceNode(summary, index);
    const events = eventsByTrace.value[node.traceId];
    node.children = events ? events.map((event, i) => toEventNode(node.traceId, event, i)) : [toPlaceholderNode(node)];
    return node;
  }),
);

const treeRef = ref<InstanceType<typeof ReTree> | null>(null);

/**
 * 展开态自持：懒加载完成后整体重赋 :data，el-tree 会重建全部节点（store.setData → Node.initialize），
 * 展开态只在 Node.initialize 里按 defaultExpandedKeys 恢复——因此每一层（trace 根 / 事件行）的
 * 展开 key 都要记录进 expandedKeys，重建后才能保持展开不丢。
 */
const expandedKeys = ref<string[]>([]);
/** 当前高亮节点 key：数据重建后 el-tree 按 currentNodeKey 恢复高亮 */
const currentNodeKey = ref("");

/**
 * 链路事件统一取数：缓存 → 在途请求 → 真实 fetch。
 * 点根行（联动下方详情区）与展开根节点（树懒加载）会同刻触发，共享在途 Promise 防止对
 * /events 的重复全量扫描（缓存与在途请求表在 ../utils/traceEventsCache，模块级、跨重挂载存活）。
 */

function ensureTraceEvents(traceId: string): Promise<{ items: LoggerEvent[]; truncated: boolean }> {
  const cached = traceEventsCache.get(traceId);
  if (cached) return Promise.resolve(cached);
  const inflight = inflightEvents.get(traceId);
  if (inflight) return inflight;
  const task = (async () => {
    const resp = await fetchEvents({ traceId, limit: EVENTS_LIMIT });
    const items = sortedEvents(resp.items ?? []);
    // cursor 非空 = 后端还有更多页，本次加载被截断
    const truncated = Boolean(resp.cursor);
    cacheTraceEvents(traceId, items, truncated);
    return { items, truncated };
  })();
  inflightEvents.set(traceId, task);
  // 清理链不吞调用方错误：调用方各自 await task 并自行 catch
  task.catch(() => {}).finally(() => {
    if (inflightEvents.get(traceId) === task) inflightEvents.delete(traceId);
  });
  return task;
}

/** 点根行选择链路；事件 / 详情节点同时联动检查器，原有三级展开仍由树接管 */
async function onTreeNodeClick(data: ReTreeItem): Promise<void> {
  const node = data as TraceNode;
  if ((node.kind === "event" || node.kind === "detail") && node.event) {
    if (selected.value?.traceId !== node.traceId || detailLoading.value) await selectByTraceId(node.traceId);
    if (selected.value?.traceId !== node.traceId || detailLoading.value) return;
    // 树保留完整事件序列；显式点选树事件时恢复其在中间视图中的可见性。
    eventLevelFilter.value = "all";
    eventKeyword.value = "";
    const key = eventKey(node.event);
    const index = visibleEvents.value.findIndex((event) => eventKey(event) === key);
    if (index >= 0) openEventDetail(visibleEvents.value[index], index);
    return;
  }
  if (node.kind !== "trace" || !node.traceId) return;
  currentNodeKey.value = node.key;
  selected.value = {
    traceId: node.traceId,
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

/** 节点展开：记录展开 key；trace 根首次展开时懒加载该链路的事件列表（缓存 / 在途请求命中直接用） */
async function onTreeNodeExpand(data: ReTreeItem): Promise<void> {
  const node = data as TraceNode;
  if (!node?.key) return;
  if (!expandedKeys.value.includes(node.key)) expandedKeys.value = [...expandedKeys.value, node.key];
  if (node.kind !== "trace" || !node.traceId) return;
  if (eventsByTrace.value[node.traceId] || traceLoading.value[node.key]) return;
  traceLoading.value = { ...traceLoading.value, [node.key]: true };
  try {
    const { items } = await ensureTraceEvents(node.traceId);
    eventsByTrace.value = { ...eventsByTrace.value, [node.traceId]: items };
  } catch {
    // 失败不写入 eventsByTrace：空数组会被 treeData 视为「已加载」（children=[]），
    // 且 onTreeNodeExpand 的已加载短路会让该链路后续展开不再发请求——失败链路将永久无法重试。
    // 保持 undefined 走 placeholder 节点，收起再展开即可重新拉取。
  } finally {
    traceLoading.value = { ...traceLoading.value, [node.key]: false };
  }
}

/** 节点收起：移除展开 key（数据重建后该节点回到收起态） */
function onTreeNodeCollapse(data: ReTreeItem): void {
  const node = data as TraceNode;
  if (!node?.key) return;
  expandedKeys.value = expandedKeys.value.filter((key) => key !== node.key);
}

function formatDuration(ms?: number): string {
  const value = Number(ms ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "0ms";
  if (value < 1000) return `${value}ms`;
  return `${(value / 1000).toFixed(2)}s`;
}

/**
 * 链路列表请求序号：/traces 是 KV 全量前缀扫描（194 内存受压时可慢至分钟级），
 * 仅让最新一次请求回写结果——防「慢的全局扫描迟到，覆盖掉用户已切到的新过滤条件」
 * （真实场景：进页面触发的全局扫描还在路上，用户已按应用过滤并看到结果，几十秒后
 * 全局旧响应落地把过滤结果冲掉）。
 */
let tracesReqSeq = 0;

async function loadTraces(): Promise<void> {
  const seq = ++tracesReqSeq;
  loading.value = true;
  try {
    const data = (await fetchTraces(appFilter.value || undefined, limit.value)) ?? [];
    if (seq === tracesReqSeq) traces.value = data;
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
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
  // 树中存在该链路时高亮当前节点（不存在则静默跳过）；同步 currentNodeKey 供数据重建后恢复高亮
  currentNodeKey.value = `t:${id}`;
  void nextTick().then(() => treeRef.value?.setCurrentKey(`t:${id}`));
  await loadTraceEvents(id);
}

/** 链路事件请求序号：快速切换链路时仅让最新一次请求回写，防慢响应迟到覆盖新选中链路的详情区 */
let traceEventsReqSeq = 0;

async function loadTraceEvents(traceId: string): Promise<void> {
  const seq = ++traceEventsReqSeq;
  detailLoading.value = true;
  activeEventIndex.value = -1;
  drawerEvent.value = null;
  drawerIndex.value = -1;
  drawerVisible.value = false;
  try {
    const { items, truncated } = await ensureTraceEvents(traceId);
    if (seq !== traceEventsReqSeq) return; // 已切到其它链路：丢弃迟到响应，不回写任何状态
    traceEvents.value = items;
    eventsTruncated.value = truncated;
    syncQuery({ traceId });
    const events = traceEvents.value;
    if (events.length > 0) {
      const firstTs = Number(events[0].ts ?? 0);
      const lastTs = Number(events[events.length - 1].ts ?? firstTs);
      selected.value = {
        ...selected.value,
        traceId,
        count: events.length,
        errorCount: events.filter((item) => normLevel(item.level) === "ERROR").length,
        firstTs,
        lastTs,
        durationMs: Math.max(0, lastTs - firstTs),
        apps: Array.from(new Set(events.map((item) => item.app || "").filter(Boolean))),
        instances: Array.from(new Set(events.map((item) => item.instance || "").filter(Boolean))),
      };
    }
    // 宽屏选中链路后直接呈现首个匹配事件；窄屏保持画布，不自动弹出抽屉。
    drawerEvent.value = visibleEvents.value[0] ?? null;
    activeEventIndex.value = drawerEvent.value ? 0 : -1;
    drawerIndex.value = drawerEvent.value ? events.indexOf(drawerEvent.value) : -1;
    // 跟随中切换链路：旧订阅按旧 traceId 过滤，需重建
    restartFollow();
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
    if (seq === traceEventsReqSeq) detailLoading.value = false;
  }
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
const traceSearchModel = ref<{ app: string; traceId: string; errorOnly: string; limit: number }>({
  app: "",
  traceId: "",
  errorOnly: "all",
  limit: 50,
});
/** 应用下拉选项（来自 /apps 清单） */
const appOptions = computed(() => apps.value.map((item) => ({ label: item.app ?? "", value: item.app ?? "" })));

/** 点「搜索」：草稿提交为查询条件；带 TraceId 时直查该链路，否则按条件拉链路列表 */
function applyFilters(): void {
  const model = traceSearchModel.value;
  appFilter.value = String(model.app ?? "");
  errorOnly.value = String(model.errorOnly ?? "all") === "error";
  limit.value = Number(model.limit ?? 50) || 50;
  const traceId = String(model.traceId ?? "").trim();
  if (traceId) {
    void selectByTraceId(traceId);
  } else {
    void loadTraces();
  }
}

/** 点「重置」：草稿与条件复位后重查链路列表 */
function resetFilters(): void {
  traceSearchModel.value = { app: "", traceId: "", errorOnly: "all", limit: 50 };
  appFilter.value = "";
  errorOnly.value = false;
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
  try {
    apps.value = (await fetchApps()) ?? [];
  } catch {
    // 错误提示由 http 层统一弹出
  }
  // 视图形态 / traceId 从 URL 还原（经 history.replaceState 写入，刷新 / 分享可还原）。
  // 宿主壳按 fullPath 重挂载页面组件时 route.query 仍是旧值（replaceState 不触发 router
  // 解析）；壳层还可能把 hash 值加密成 enc1~（键名明文，解密在壳层）——密文不能当
  // traceId 查询。因此优先取壳层已解密的 route.query，否则回退解析真实 URL 的 hash 参数。
  if (route.query.view === "flow" || hashQueryParam("view") === "flow") viewMode.value = "flow";
  // 检索页「查看链路」等入口：?traceId=xxx 直达（预填进搜索区草稿）
  const routeTraceId = typeof route.query.traceId === "string" ? route.query.traceId.trim() : "";
  const queryTraceId = [routeTraceId, hashQueryParam("traceId")].find((v) => v && !v.startsWith("enc1~")) ?? "";
  if (queryTraceId) {
    traceSearchModel.value = { ...traceSearchModel.value, traceId: queryTraceId };
    await selectByTraceId(queryTraceId);
  }
  await loadTraces();
});
</script>

<template>
  <div class="trace-view logger-scope">
    <!-- 搜索工具条：应用 / TraceId 直查 / 链路状态 / 条数 + 搜索 / 重置 / 刷新 -->
    <div class="logger-card trace-toolbar">
      <div class="toolbar-field">
        <span class="field-label">应用</span>
        <el-select v-model="traceSearchModel.app" class="tf-app" placeholder="全部应用" clearable filterable>
          <el-option v-for="opt in appOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </div>
      <div class="toolbar-field">
        <span class="field-label">TraceId</span>
        <el-input
          v-model="traceSearchModel.traceId"
          class="logger-mono-input tf-traceid"
          placeholder="输入 traceId 直查链路"
          clearable
          @keyup.enter="applyFilters"
        />
      </div>
      <div class="toolbar-field">
        <span class="field-label">链路状态</span>
        <el-select v-model="traceSearchModel.errorOnly" class="tf-status">
          <el-option label="全部链路" value="all" />
          <el-option label="仅含错误" value="error" />
        </el-select>
      </div>
      <div class="toolbar-field">
        <span class="field-label">条数</span>
        <el-select v-model="traceSearchModel.limit" class="tf-limit">
          <el-option label="50 条" :value="50" />
          <el-option label="100 条" :value="100" />
          <el-option label="200 条" :value="200" />
        </el-select>
      </div>
      <div class="toolbar-actions">
        <el-button type="primary" @click="applyFilters">搜索</el-button>
        <el-button @click="resetFilters">重置</el-button>
        <el-button @click="loadTraces">刷新</el-button>
      </div>
    </div>

    <!-- 链路树：trace 根行（富信息单行）→ 懒加载事件子行 → 事件行内联展开详情 -->
    <div class="logger-card trace-tree-card">
      <div class="trace-tree-head">
        <span class="trace-tree-title">链路列表</span>
        <span class="trace-tree-count">共 {{ filteredTraces.length }} 条</span>
      </div>
      <div v-loading="loading" class="trace-tree-wrap">
        <ReTree
          ref="treeRef"
          node-key="id"
          :data="treeData"
          :props="{ children: 'children', label: 'label' }"
          :indent="16"
          :expand-on-click-node="true"
          highlight-current
          :default-expanded-keys="expandedKeys"
          :current-node-key="currentNodeKey"
          :empty-text="loading ? '链路加载中…' : '暂无链路'"
          @node-click="onTreeNodeClick"
          @node-expand="onTreeNodeExpand"
          @node-collapse="onTreeNodeCollapse"
        >
          <template #label="{ node }">
            <!-- trace 根行：traceId + 事件/错误/耗时 + 起止时间 + 应用/实例标签 -->
            <span v-if="tn(node).kind === 'trace'" class="trace-row-line">
              <span class="trace-id" :title="tn(node).traceId">{{ tn(node).traceId || "-" }}</span>
              <el-icon v-if="traceLoading[tn(node).key]" class="caret-spin"><Loading /></el-icon>
              <span class="meta-badge">事件 {{ tn(node).count ?? 0 }}</span>
              <span class="meta-badge" :class="{ 'is-error': Number(tn(node).errorCount) > 0 }">错误 {{ tn(node).errorCount ?? 0 }}</span>
              <span class="meta-badge">耗时 {{ formatDuration(tn(node).durationMs) }}</span>
              <span class="trace-time">{{ formatTs(tn(node).firstTs, true) }} ~ {{ formatTs(tn(node).lastTs, true) }}</span>
              <span
                class="trace-node-tags"
                :title="`应用: ${(tn(node).apps ?? []).join(', ') || '-'}｜实例: ${(tn(node).instances ?? []).join(', ') || '-'}`"
              >
                <span v-for="a in (tn(node).apps ?? []).slice(0, 2)" :key="`a-${a}`" class="node-chip">{{ a }}</span>
                <span v-for="inst in (tn(node).instances ?? []).slice(0, 2)" :key="`i-${inst}`" class="node-chip node-chip--muted">{{ inst }}</span>
              </span>
            </span>
            <!-- 事件子行：级别 + 时间 + 应用/实例 + Logger · 消息；点击展开下方详情子节点 -->
            <span v-else-if="tn(node).kind === 'event'" class="event-row-line">
              <LevelTag :level="tn(node).level" />
              <span class="event-ts">{{ formatTs(tn(node).ts, true) }}</span>
              <span class="event-app" :title="`${tn(node).app || '-'} / ${tn(node).instance || '-'}`">
                {{ tn(node).app || "-" }}<template v-if="tn(node).instance"> / {{ tn(node).instance }}</template>
              </span>
              <span class="event-msg" :title="tn(node).message">{{ tn(node).logger || "-" }} · {{ tn(node).message || "-" }}</span>
            </span>
            <!-- 事件详情子节点：完整字段 + 消息 / 堆栈 / MDC（与时间轴抽屉 / 流程图节点详情共用组件） -->
            <span v-else-if="tn(node).kind === 'detail'" class="event-detail">
              <TraceEventDetail :event="tn(node).event" :trace-id="tn(node).traceId" />
            </span>
            <!-- 懒加载占位：展开未加载的 trace 根时显示 -->
            <span v-else class="trace-placeholder">
              <el-icon class="caret-spin"><Loading /></el-icon>
              <span>加载事件中…</span>
            </span>
          </template>
        </ReTree>
      </div>
    </div>

    <!-- 选中链路：摘要 + 视图切换（瀑布时间轴 / 流程图）+ 事件详情 -->
    <div v-if="summary" class="logger-card trace-detail">
      <div class="trace-detail-head">
        <span class="trace-detail-title">链路详情</span>
        <span class="trace-id">{{ summary.traceId }}</span>
        <CopyButton :text="summary.traceId ?? ''" label="TraceId" />
        <el-tag size="small" effect="light">事件 {{ summary.count ?? 0 }}</el-tag>
        <el-tag size="small" effect="light" type="danger">错误 {{ summary.errorCount ?? 0 }}</el-tag>
        <el-tag size="small" effect="light">耗时 {{ formatDuration(summary.durationMs) }}</el-tag>
        <el-tag v-if="(summary.apps ?? []).length > 0" size="small" effect="light" type="info">{{ (summary.apps ?? []).join(", ") }}</el-tag>
        <span class="follow-switch" title="开启后通过 SSE 订阅该链路（服务端按 traceId 过滤），新事件实时追加">
          <el-switch :model-value="following" size="small" @update:model-value="onFollowChange" />
          <span class="follow-label" :class="{ 'is-live': liveConnected }">
            <span class="live-dot" :class="{ 'is-live': liveConnected }"></span>
            {{ following ? (liveConnected ? "实时跟随中" : "连接中…") : "实时跟随" }}
          </span>
        </span>
        <span class="event-filters">
          <el-select v-model="eventLevelFilter" size="small" class="level-filter" title="按级别过滤链路内事件">
            <el-option label="全部级别" value="all" />
            <el-option v-for="lv in LOG_LEVELS" :key="lv" :label="lv" :value="lv" />
          </el-select>
          <el-input v-model="eventKeyword" size="small" class="kw-filter" placeholder="过滤消息 / Logger" clearable />
          <span class="event-count-hint" title="当前展示 / 链路已加载事件总数">{{ visibleEvents.length }}/{{ traceEvents.length }} 条</span>
        </span>
        <span class="view-switch">
          <el-segmented
            :model-value="viewMode"
            :options="VIEW_MODES"
            size="small"
            @update:model-value="(v: string | number | boolean | undefined) => (viewMode = v === 'flow' ? 'flow' : 'timeline')"
          />
        </span>
      </div>

      <!-- 流程图视图：事件按时间顺序连边（时序近似，非服务调用拓扑），点节点看详情 -->
      <template v-if="viewMode === 'flow'">
        <p class="flow-hint">
          流程图为该链路事件的<b>时间时序视图</b>（日志事件无 span 父子关系，按发生顺序连边，非服务调用拓扑）；
          节点颜色对应日志级别，点击节点查看该事件完整详情。
        </p>
        <div v-loading="detailLoading" class="trace-flow">
          <el-empty v-if="visibleEvents.length === 0 && !detailLoading" description="无匹配事件（调整级别 / 关键字过滤）" :image-size="64" />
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

      <!-- 时间轴视图（默认）：事件瀑布图，点行开详情抽屉 -->
      <template v-else>
        <div v-loading="detailLoading" class="trace-timeline">
          <el-empty v-if="traceEvents.length === 0 && !detailLoading" description="该链路暂无事件" :image-size="64" />
          <el-empty v-else-if="visibleEvents.length === 0 && !detailLoading" description="无匹配事件（调整级别 / 关键字过滤）" :image-size="64" />
          <p v-if="eventsTruncated" class="flow-truncated">
            事件较多：已加载前 {{ EVENTS_LIMIT }} 条（后端单次上限），完整链路请按应用 / 时间范围缩小后查看。
          </p>
          <div
            v-for="(event, index) in visibleEvents"
            :key="`${event.ts}-${index}`"
            class="trace-row"
            :class="{ 'is-error': normLevel(event.level) === 'ERROR', 'is-active': index === activeEventIndex }"
            title="点击查看事件详情"
            @click="openEventDetail(event, index)"
          >
            <span class="trace-ts">{{ formatTs(event.ts, true) }}</span>
            <span class="trace-bar-track">
              <span class="trace-bar" :class="`trace-bar--${normLevel(event.level).toLowerCase()}`" :style="barStyle(event, index)"></span>
            </span>
            <LevelTag :level="event.level" />
            <span class="trace-app">{{ event.app || "-" }}</span>
            <span class="trace-msg" :title="event.message">{{ event.logger || "-" }} · {{ event.message || "-" }}</span>
          </div>
        </div>
      </template>
    </div>

    <!-- 事件详情抽屉：时间轴行 / 流程图节点共用（完整字段 + 相对时间 / 间隔标注） -->
    <el-drawer v-model="drawerVisible" title="事件详情" size="520px" append-to-body class="trace-event-drawer">
      <TraceEventDetail
        v-if="drawerEvent"
        :event="drawerEvent"
        :trace-id="summary?.traceId || drawerEvent.traceId"
        :relative-ms="drawerRelativeMs"
        :gap-ms="drawerGapMs"
      />
    </el-drawer>
  </div>
</template>

<style scoped>
/* 页面纵向排布：搜索工具条卡 + 链路树卡 + 链路详情卡（间距走 gap，不加包裹边距） */
.trace-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* ==================== 搜索工具条 ==================== */
.trace-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 16px;
}

.tf-app {
  width: 170px;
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
}

/* ==================== 链路树 ==================== */
.trace-tree-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 8px;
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

/* 长列表在卡内滚动 */
.trace-tree-wrap {
  max-height: 460px;
  overflow: auto;
}

.trace-view :deep(.el-tree-node__content) {
  border-radius: 6px;
}

/* 选中链路高亮（el-tree highlight-current + 直查 setCurrentKey） */
.trace-view :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: var(--el-color-primary-light-9);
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

/* trace 根行：单行富信息（XRebel 风格），内容超长各自 ellipsis */
.trace-row-line {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  font-size: 12px;
  line-height: 20px;
  padding: 2px 0;
}

.trace-row-line .trace-id {
  flex: 0 1 auto;
  min-width: 100px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-badge {
  flex: none;
  font-size: 11px;
  line-height: 18px;
  padding: 0 6px;
  border: 1px solid var(--border-light);
  border-radius: 4px;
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
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  overflow: hidden;
}

.node-chip {
  flex: none;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  line-height: 18px;
  padding: 0 6px;
  border: 1px solid var(--border-light);
  border-radius: 4px;
  color: var(--text-secondary);
}

.node-chip--muted {
  color: var(--text-muted);
  border-style: dashed;
}

/* 事件子行：级别 + 时间 + 应用/实例 + Logger · 消息 */
.event-row-line {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  font-size: 12px;
  line-height: 20px;
  padding: 2px 0;
}

.event-ts {
  flex: none;
  width: 150px;
  font-family: var(--font-mono);
  color: var(--text-secondary);
}

.event-app {
  flex: none;
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
}

.event-msg {
  flex: 1 1 auto;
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
  padding: 2px 0 6px 8px;
  white-space: normal;
}

.trace-placeholder {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}

/* ==================== 链路详情区（时间轴 / 流程图 / 跟随） ==================== */
/* 视图切换（时间轴 / 流程图）顶到摘要行右侧 */
.view-switch {
  margin-left: auto;
}

/* 实时跟随开关与连接状态点 */
.follow-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.follow-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--text-secondary);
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
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.level-filter {
  width: 110px;
}

.kw-filter {
  width: 150px;
}

.event-count-hint {
  font-size: 12px;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  white-space: nowrap;
}

.flow-hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.flow-hint b {
  color: var(--text-primary);
}

/* ReFlowGraph 组件壳是 height:100%，父容器必须显式给高 */
.trace-flow {
  height: 420px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.flow-truncated {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.trace-detail-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 12px;
}

.trace-detail-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.trace-timeline {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 60px;
  max-height: 480px;
  overflow: auto;
  padding: 4px 0;
}

.trace-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  padding: 3px 6px;
  border-radius: 6px;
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
  outline: 1px solid var(--el-color-primary-light-7);
}

.trace-ts {
  width: 150px;
  flex: none;
  font-family: var(--font-mono);
  color: var(--text-secondary);
}

.trace-bar-track {
  position: relative;
  flex: 1;
  height: 10px;
  background: var(--bg-sunken);
  border-radius: 5px;
  overflow: hidden;
}

.trace-bar {
  position: absolute;
  top: 2px;
  height: 6px;
  border-radius: 3px;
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
  width: 130px;
  flex: none;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-msg {
  flex: 1;
  min-width: 0;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
}
</style>
