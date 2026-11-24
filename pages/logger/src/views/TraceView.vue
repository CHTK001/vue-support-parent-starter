<script setup lang="ts">
/**
 * 链路追踪（树状展示）：GET /v2/logger/traces 按 traceId 聚合摘要 + 树表逐条下钻。
 *
 * - 树表第一层 = trace 根节点（条数 / 错误数 / 起止 / 耗时 / 涉及应用实例，最近发生的排前）；
 * - 点根节点左侧箭头懒加载该链路的事件（GET /events?traceId=...），父子按 traceId 关联；
 * - 事件行再点左侧箭头展开详情：完整消息 / 堆栈 / MDC / 线程 / 实例；
 * - 点根行仍联动下方瀑布时间轴（保留原有时间轴视图）；
 * - 支持路由查询参数 ?traceId=... 直达（检索页「查看链路」跳转入口）；
 * - 过滤条件（应用 / TraceId 直查 / 链路状态 / 返回条数）全部并入 ReTable 内置搜索区，
 *   不再保留独立工具条；「仅看含错误链路」按摘要 errorCount 前端过滤（/traces 无该服务端参数）。
 *
 * 实现说明：element-plus 表格的「expand 展开列」与「lazy 树形」互斥——
 * table-body 渲染器只要存在 expand 列就不再走树形分支，树形会整体退化为平铺，
 * 且展开列图标在部分主题下几何尺寸不稳定（宽 / 高为 0，真实点击不可达）。
 * 因此这里不依赖 el-table 的 tree/lazy 模式，改为前端手动铺平：维护展开状态，
 * 把事件行 / 详情行插进扁平 data；详情行用 span-method 横跨全部列渲染面板。
 */
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { ArrowRight, Loading } from "@element-plus/icons-vue";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableSearchConfig } from "@repo/ui/re-table";
import ReFlowGraph from "@repo/ui/re-flow-graph";
import type { FlowEdge, FlowGraphData, FlowNode, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import { fetchApps, fetchEvents, fetchTraces, normLevel, type LoggerAppInfo, type LoggerEvent, type LoggerTraceSummary } from "../api/logger";
import { formatTs } from "../utils/format";
import LevelTag from "../components/LevelTag.vue";
import TraceEventDetail from "../components/TraceEventDetail.vue";

const route = useRoute();

/** 树表行：kind 区分 trace 根 / 事件子节点 / 事件详情行；与 Record 交叉以直接喂给 ReTable 的 data */
type TraceTreeRow = Record<string, unknown> & {
  key: string;
  kind: "trace" | "event" | "detail";
  traceId: string;
  /** trace 根字段 */
  count?: number;
  errorCount?: number;
  firstTs?: number;
  lastTs?: number;
  durationMs?: number;
  apps?: string[];
  instances?: string[];
  /** 事件字段（ts/level 等拍平，便于列渲染） */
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

/** 流程图当前选中事件（点节点弹出详情） */
const flowSelected = ref<LoggerEvent | null>(null);

/**
 * 流程图节点类型：按日志级别着色。
 * 色值运行时读 tokens.css 的 --log-level-*（跟随主题），读不到时用同值兜底；
 * 未知级别落「其他」灰节点。
 */
const flowNodeTypes = computed<FlowNodeTypeDef[]>(() => {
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
  const events = traceEvents.value.slice(0, FLOW_MAX_NODES);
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

/** 点流程图节点：按节点 id（evt-<index>）定位事件，弹出完整详情 */
function onFlowNodeClick(node: FlowNode): void {
  const m = /^evt-(\d+)$/.exec(String(node?.id ?? ""));
  if (!m) return;
  const index = Number(m[1]);
  if (index < 0 || index >= traceEvents.value.length) return;
  flowSelected.value = traceEvents.value[index];
}

/** 手动树形状态：展开的 trace 根、事件缓存（按 traceId 懒加载）、加载中标记、展开详情的事件行 */
const expandedTraces = ref<Record<string, boolean>>({});
const eventsByTrace = ref<Record<string, LoggerEvent[]>>({});
const traceLoading = ref<Record<string, boolean>>({});
const expandedEvents = ref<Record<string, boolean>>({});

const columns: ReTableColumn[] = [
  { prop: "name", label: "链路 / 事件", minWidth: 300 },
  { prop: "count", label: "事件数", width: 90, align: "right" },
  { prop: "errorCount", label: "错误数", width: 90, align: "right" },
  { prop: "firstTs", label: "时间", width: 170 },
  { prop: "durationMs", label: "耗时", width: 110, align: "right" },
  { prop: "app", label: "应用", minWidth: 150, showOverflowTooltip: true },
  { prop: "instance", label: "实例", minWidth: 150, showOverflowTooltip: true },
];

/**
 * ReTable 内置搜索：应用 / TraceId 直查 / 链路状态 / 返回条数全部收进搜索区。
 * 表格是本地铺平数据，点「搜索」统一走 applyFilters 提交（草稿变化不即时查询）。
 */
const traceSearchModel = ref<Record<string, unknown>>({ app: "", traceId: "", errorOnly: "all", limit: 50 });
/** 应用下拉选项（来自 /apps 清单） */
const appOptions = computed(() => apps.value.map((item) => ({ label: item.app ?? "", value: item.app ?? "" })));

/** 内置搜索区过滤项配置 */
const traceSearchFilters = computed<ReTableSearchConfig>(() => ({
  filters: [
    { key: "app", label: "应用", type: "select", placeholder: "全部应用", options: appOptions.value },
    {
      key: "traceId",
      label: "TraceId",
      type: "input",
      placeholder: "输入 traceId 直查链路",
      attrs: { class: "logger-mono-input" },
    },
    {
      key: "errorOnly",
      label: "链路状态",
      type: "select",
      placeholder: "全部链路",
      options: [
        { label: "全部链路", value: "all" },
        { label: "仅含错误", value: "error" },
      ],
    },
    {
      key: "limit",
      label: "条数",
      type: "select",
      placeholder: "50 条",
      options: [
        { label: "50 条", value: 50 },
        { label: "100 条", value: 100 },
        { label: "200 条", value: 200 },
      ],
    },
  ],
}));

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

/** 点「重置」：条件复位后重查链路列表 */
function resetFilters(): void {
  appFilter.value = "";
  errorOnly.value = false;
  limit.value = 50;
  void loadTraces();
}

/** trace 摘要 → 树根行 */
function toTraceRow(summary: LoggerTraceSummary, index = 0): TraceTreeRow {
  return {
    key: `t:${summary.traceId ?? index}`,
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

/** 事件 → 树子节点行（拍平展示字段，保留原始 event 供详情展开） */
function toEventRow(traceId: string, event: LoggerEvent, index: number): TraceTreeRow {
  return {
    key: `e:${traceId}:${index}:${String(event.ts ?? "")}`,
    kind: "event",
    traceId,
    ts: event.ts,
    level: normLevel(event.level),
    app: event.app ?? "",
    instance: event.instance ?? "",
    logger: event.logger ?? "",
    message: event.message ?? "",
    event,
  };
}

/** 仅看含错误链路：按摘要 errorCount 前端过滤（/traces 暂无该服务端参数） */
const filteredTraces = computed<LoggerTraceSummary[]>(() =>
  errorOnly.value ? traces.value.filter((item) => Number(item.errorCount ?? 0) > 0) : traces.value,
);

/** 铺平后的表格数据：trace 根 + （已展开根的）事件子行 + （已展开详情的）事件详情行 */
const treeRows = computed<Record<string, unknown>[]>(() => {
  const rows: TraceTreeRow[] = [];
  for (const summary of filteredTraces.value) {
    const root = toTraceRow(summary);
    rows.push(root);
    if (!expandedTraces.value[root.key]) continue;
    const events = eventsByTrace.value[root.traceId];
    events?.forEach((event, index) => {
      const eventRow = toEventRow(root.traceId, event, index);
      rows.push(eventRow);
      if (expandedEvents.value[eventRow.key]) {
        rows.push({ ...eventRow, key: `${eventRow.key}:detail`, kind: "detail" });
      }
    });
  }
  return rows;
});

/** 展开 / 收起 trace 根：首次展开懒加载该链路的事件列表 */
async function toggleTrace(row: TraceTreeRow): Promise<void> {
  if (row.kind !== "trace" || !row.traceId) return;
  const key = row.key;
  const next = !expandedTraces.value[key];
  expandedTraces.value = { ...expandedTraces.value, [key]: next };
  if (!next || eventsByTrace.value[row.traceId]) return;
  traceLoading.value = { ...traceLoading.value, [key]: true };
  try {
    const resp = await fetchEvents({ traceId: row.traceId, limit: 500 });
    eventsByTrace.value = { ...eventsByTrace.value, [row.traceId]: sortedEvents(resp.items ?? []) };
  } catch {
    eventsByTrace.value = { ...eventsByTrace.value, [row.traceId]: [] };
  } finally {
    traceLoading.value = { ...traceLoading.value, [key]: false };
  }
}

/** 展开 / 收起事件详情行 */
function toggleEventDetail(row: TraceTreeRow): void {
  if (row.kind !== "event") return;
  expandedEvents.value = { ...expandedEvents.value, [row.key]: !expandedEvents.value[row.key] };
}

/** 详情行横跨全部列：首列渲染详情面板，其余列占位隐藏 */
function detailSpanMethod(params: { row: Record<string, unknown>; columnIndex: number }): { rowspan: number; colspan: number } | undefined {
  if ((params.row as TraceTreeRow).kind !== "detail") return undefined;
  return params.columnIndex === 0 ? { rowspan: 1, colspan: columns.length } : { rowspan: 0, colspan: 0 };
}

function formatDuration(ms?: number): string {
  const value = Number(ms ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "0ms";
  if (value < 1000) return `${value}ms`;
  return `${(value / 1000).toFixed(2)}s`;
}

async function loadTraces(): Promise<void> {
  loading.value = true;
  try {
    traces.value = (await fetchTraces(appFilter.value || undefined, limit.value)) ?? [];
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
    loading.value = false;
  }
}

/** 按时间升序整理事件（ts 兼容字符串/数字） */
function sortedEvents(items: LoggerEvent[]): LoggerEvent[] {
  return [...items].sort((a, b) => Number(a.ts ?? 0) - Number(b.ts ?? 0));
}

/** 点树根行：按 traceId 拉取事件渲染时间轴（事件 / 详情行点击不处理，详情走箭头） */
function onRowClick(row: Record<string, unknown>): void {
  const traceRow = row as TraceTreeRow;
  if (traceRow.kind !== "trace" || !traceRow.traceId) return;
  selected.value = {
    traceId: traceRow.traceId,
    count: Number(traceRow.count ?? 0),
    errorCount: Number(traceRow.errorCount ?? 0),
    firstTs: Number(traceRow.firstTs ?? 0),
    lastTs: Number(traceRow.lastTs ?? 0),
    durationMs: Number(traceRow.durationMs ?? 0),
    apps: Array.isArray(traceRow.apps) ? (traceRow.apps as string[]) : [],
    instances: Array.isArray(traceRow.instances) ? (traceRow.instances as string[]) : [],
  };
  void loadTraceEvents(traceRow.traceId);
}

/** 直查 traceId：事件拉回来后用事件本身合成摘要（不依赖 /traces 是否已收录） */
async function selectByTraceId(traceId?: string): Promise<void> {
  const id = (traceId ?? String(traceSearchModel.value.traceId ?? "")).trim();
  if (!id) return;
  selected.value = { traceId: id };
  await loadTraceEvents(id);
}

async function loadTraceEvents(traceId: string): Promise<void> {
  detailLoading.value = true;
  flowSelected.value = null;
  try {
    const resp = await fetchEvents({ traceId, limit: 500 });
    traceEvents.value = sortedEvents(resp.items ?? []);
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
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
    detailLoading.value = false;
  }
}

/** 瀑布时间轴几何：left = 相对首条偏移占比，width = 与下一条间隔占比（保底可见） */
function barStyle(event: LoggerEvent, index: number): Record<string, string> {
  const events = traceEvents.value;
  const firstTs = Number(events[0]?.ts ?? 0);
  const span = Math.max(1, Number(events[events.length - 1]?.ts ?? firstTs) - firstTs);
  const left = (Number(event.ts ?? firstTs) - firstTs) / span;
  const nextTs = index + 1 < events.length ? Number(events[index + 1].ts ?? event.ts) : Number(event.ts);
  const width = Math.min(1 - left, Math.max(0.015, (nextTs - Number(event.ts ?? firstTs)) / span));
  return { left: `${(left * 100).toFixed(2)}%`, width: `${(Math.max(0.008, width) * 100).toFixed(2)}%` };
}

/** 模板里把插槽给的 row 还原成树行类型 */
function tr(row: unknown): TraceTreeRow {
  return row as TraceTreeRow;
}

const summary = computed<LoggerTraceSummary | null>(() => selected.value);

onMounted(async () => {
  try {
    apps.value = (await fetchApps()) ?? [];
  } catch {
    // 错误提示由 http 层统一弹出
  }
  // 检索页「查看链路」等入口：?traceId=xxx 直达（预填进搜索区草稿）
  const queryTraceId = typeof route.query.traceId === "string" ? route.query.traceId.trim() : "";
  if (queryTraceId) {
    traceSearchModel.value = { ...traceSearchModel.value, traceId: queryTraceId };
    await selectByTraceId(queryTraceId);
  }
  await loadTraces();
});
</script>

<template>
  <div class="trace-view logger-scope">
    <!-- 链路树：trace 根 → 懒加载事件子节点 → 事件行展开详情（前端手动铺平） -->
    <div>
      <ReTable
        engine="element"
        row-key="key"
        :columns="columns"
        :data="treeRows"
        :loading="loading"
        :pagination="false"
        v-model:search-model="traceSearchModel"
        :search="traceSearchFilters"
        :config="{ selection: { enable: false } }"
        :span-method="detailSpanMethod"
        @row-click="onRowClick"
        @search="applyFilters"
        @search-reset="resetFilters"
        @refresh="loadTraces"
      >
        <template #col-name="{ row }">
          <template v-if="tr(row).kind === 'trace'">
            <span class="trace-root-cell">
              <span
                class="tree-caret"
                :class="{ 'is-expanded': expandedTraces[tr(row).key], 'is-loading': traceLoading[tr(row).key] }"
                :title="expandedTraces[tr(row).key] ? '收起事件' : '展开事件'"
                @click.stop="toggleTrace(tr(row))"
              >
                <el-icon v-if="!traceLoading[tr(row).key]"><ArrowRight /></el-icon>
                <el-icon v-else class="caret-spin"><Loading /></el-icon>
              </span>
              <span class="trace-id">{{ tr(row).traceId || "-" }}</span>
            </span>
          </template>
          <template v-else-if="tr(row).kind === 'event'">
            <span class="event-cell">
              <span
                class="tree-caret tree-caret--sub"
                :class="{ 'is-expanded': expandedEvents[tr(row).key] }"
                :title="expandedEvents[tr(row).key] ? '收起详情' : '查看详情'"
                @click.stop="toggleEventDetail(tr(row))"
              >
                <el-icon><ArrowRight /></el-icon>
              </span>
              <LevelTag :level="tr(row).level" />
              <span class="event-msg" :title="tr(row).message">{{ tr(row).logger || "-" }} · {{ tr(row).message || "-" }}</span>
            </span>
          </template>
          <template v-else>
            <!-- 事件详情：完整字段 + 消息 / 堆栈 / MDC（与流程图节点详情共用组件） -->
            <TraceEventDetail :event="tr(row).event" :trace-id="tr(row).traceId" />
          </template>
        </template>
        <template #col-count="{ row }">
          <span>{{ tr(row).kind === "trace" ? tr(row).count ?? 0 : "" }}</span>
        </template>
        <template #col-errorCount="{ row }">
          <span
            v-if="tr(row).kind === 'trace'"
            class="error-count"
            :class="{ 'is-error': Number(tr(row).errorCount) > 0 }"
          >{{ tr(row).errorCount ?? 0 }}</span>
        </template>
        <template #col-firstTs="{ row }">
          <span>{{ tr(row).kind === "trace" ? formatTs(tr(row).firstTs, true) : formatTs(tr(row).ts, true) }}</span>
        </template>
        <template #col-durationMs="{ row }">
          <span>{{ tr(row).kind === "trace" ? formatDuration(tr(row).durationMs) : "" }}</span>
        </template>
        <template #col-app="{ row }">
          <span>{{ tr(row).kind === "trace" ? (tr(row).apps ?? []).join(", ") || "-" : tr(row).app || "-" }}</span>
        </template>
        <template #col-instance="{ row }">
          <span>{{ tr(row).kind === "trace" ? (tr(row).instances ?? []).join(", ") || "-" : tr(row).instance || "-" }}</span>
        </template>
      </ReTable>
    </div>

    <!-- 选中链路：摘要 + 视图切换（瀑布时间轴 / 流程图）+ 事件详情 -->
    <div v-if="summary" class="logger-card trace-detail">
      <div class="trace-detail-head">
        <span class="trace-detail-title">链路详情</span>
        <span class="trace-id">{{ summary.traceId }}</span>
        <el-tag size="small" effect="light">事件 {{ summary.count ?? 0 }}</el-tag>
        <el-tag size="small" effect="light" type="danger">错误 {{ summary.errorCount ?? 0 }}</el-tag>
        <el-tag size="small" effect="light">耗时 {{ formatDuration(summary.durationMs) }}</el-tag>
        <el-tag v-if="(summary.apps ?? []).length > 0" size="small" effect="light" type="info">{{ (summary.apps ?? []).join(", ") }}</el-tag>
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
          <ReFlowGraph
            :data="flowData"
            :node-types="flowNodeTypes"
            readonly
            :show-palette="false"
            :show-properties="false"
            :show-toolbar="true"
            :menu-items="[]"
            height="100%"
            @node-click="onFlowNodeClick"
          />
        </div>
        <p v-if="traceEvents.length > FLOW_MAX_NODES" class="flow-truncated">
          事件较多：流程图仅展示前 {{ FLOW_MAX_NODES }} 个（共 {{ traceEvents.length }} 个），完整序列请切回「时间轴」查看。
        </p>
        <div class="flow-detail">
          <TraceEventDetail :event="flowSelected" :trace-id="summary.traceId" />
        </div>
      </template>

      <!-- 时间轴视图（默认）：事件瀑布图 -->
      <template v-else>
        <div v-loading="detailLoading" class="trace-timeline">
          <el-empty v-if="traceEvents.length === 0 && !detailLoading" description="该链路暂无事件" :image-size="64" />
          <div v-for="(event, index) in traceEvents" :key="`${event.ts}-${index}`" class="trace-row" :class="{ 'is-error': normLevel(event.level) === 'ERROR' }">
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
  </div>
</template>

<style scoped>
/* 搜索卡描边：链路追踪的工具条已并入 ReTable 内置搜索（separated 两卡模式），
   而该搜索卡在 ReTable 全局样式里不带边框（402436e4a9 起注释、focus-within 的
   border-color 因此空转），筛选区便失去卡片轮廓（用户反馈「表头边框没了」）。
   这里页面级补回与主体卡同色的描边，恢复改版前「筛选卡 + 表格卡」的双卡观感；
   内边距由卡内 koi-search 自带（12px 16px），只补描边，避免双重内距。 */
.trace-view :deep(.re-table__search) {
  border: 1px solid var(--el-border-color-lighter);
}

.trace-hint {
  font-size: 12px;
  color: var(--text-muted);
  margin-bottom: 8px;
}

.trace-id {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-primary);
}

.error-count {
  color: var(--text-secondary);
}

.error-count.is-error {
  color: var(--log-level-error);
  font-weight: 600;
}

.trace-root-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}

/* 树形箭头：trace 根与事件行共用；显式固定尺寸，避免主题下几何塌缩为 0 不可点 */
.tree-caret {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 4px;
  cursor: pointer;
  color: var(--text-secondary);
  transition: transform 0.15s ease, background-color 0.15s ease, color 0.15s ease;
  user-select: none;
}

.tree-caret .el-icon {
  font-size: 12px;
}

.tree-caret:hover {
  background: var(--bg-sunken, rgba(127, 127, 127, 0.15));
  color: var(--text-primary);
}

.tree-caret.is-expanded {
  transform: rotate(90deg);
}

.tree-caret--sub {
  width: 16px;
  height: 16px;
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

.event-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  /* 事件行相对 trace 根缩进，体现父子层级 */
  padding-left: 26px;
}

.event-msg {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-primary);
}

/* 事件详情展开区（详情行横跨整行，首列内渲染）：
   面板本体是子组件 TraceEventDetail 的根节点，页面 scoped 样式可命中其根，
   这里只补树形场景的缩进；字段 / 消息 / 堆栈样式由组件自带 */
.event-detail {
  padding: 6px 10px 10px 46px;
}

/* 流程图视图的节点详情：无树形层级，不缩进 */
.flow-detail .event-detail {
  padding: 8px 10px;
}

/* 视图切换（时间轴 / 流程图）顶到摘要行右侧 */
.view-switch {
  margin-left: auto;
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

.flow-detail {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed var(--el-border-color-lighter);
  max-height: 320px;
  overflow: auto;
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
}

.trace-row:hover {
  background: var(--bg-hover);
}

.trace-row.is-error {
  background: rgba(245, 108, 108, 0.06);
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
