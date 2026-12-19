<template>
  <div class="tr-page">
    <el-tabs v-model="tab" class="tr-tabs" @tab-change="onTabChange">
      <!-- 链路 -->
      <el-tab-pane label="链路追踪" name="chain">
        <div class="tr-toolbar">
          <ReButton class="tr-refresh" layout="modern" icon="Refresh" :loading="loading" @click="loadTraces">刷新</ReButton>
          <el-select v-model="provider" class="tr-provider" clearable placeholder="全部来源" @change="loadTraces">
            <el-option label="logger" value="logger" />
            <el-option label="opentelemetry" value="opentelemetry" />
          </el-select>
          <el-select v-model="errorOnly" class="tr-error" @change="loadTraces">
            <el-option label="全部链路" :value="false" />
            <el-option label="仅含异常" :value="true" />
          </el-select>
          <el-select v-model="limit" class="tr-limit" @change="loadTraces">
            <el-option label="20 条" :value="20" />
            <el-option label="50 条" :value="50" />
            <el-option label="100 条" :value="100" />
          </el-select>
          <ReSegmented v-model="layout" :options="LAYOUT_OPTIONS" size="small" class="tr-layout" aria-label="链路展示布局" />
          <span class="tr-summary">共 {{ traces.length }} 条链路</span>
        </div>
        <el-alert v-if="error" class="tr-error-alert" type="error" :closable="false" :title="error" show-icon>
          <template #default><ReButton class="tr-retry" layout="modern" @click="loadTraces">重试</ReButton></template>
        </el-alert>
        <el-table v-if="layout === 'table'" v-loading="loading" class="tr-table" :data="traces" row-key="traceId" empty-text="暂无链路（后端未采集到带链路标识的日志）"
                  @row-click="openTrace" @expand-change="onExpand">
          <el-table-column type="expand" width="46">
            <template #default="{ row }">
              <div v-loading="expandedLoading[row.traceId]" class="tr-expand">
                <div v-if="expandedMessage[row.traceId]" class="tr-expand__tip">{{ expandedMessage[row.traceId] }}</div>
                <el-table v-else :data="expandedSpans[row.traceId] || []" size="small" empty-text="该链路暂无 Span 数据">
                  <el-table-column label="节点" min-width="200">
                    <template #default="s">{{ s.row.endpoint || s.row.name || '-' }}</template>
                  </el-table-column>
                  <el-table-column label="类型" prop="kind" width="90" />
                  <el-table-column label="下游" width="140">
                    <template #default="s">{{ s.row.peer || '-' }}</template>
                  </el-table-column>
                  <el-table-column label="耗时" width="100">
                    <template #default="s">{{ formatDuration(s.row.durationMs) }}</template>
                  </el-table-column>
                  <el-table-column label="状态" width="80">
                    <template #default="s"><el-tag :type="s.row.error ? 'danger' : 'success'">{{ s.row.error ? '异常' : '正常' }}</el-tag></template>
                  </el-table-column>
                </el-table>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="链路标识" min-width="300">
            <template #default="{ row }">
              <span class="tr-trace-id">{{ row.traceId }}</span>
              <el-tooltip content="复制链路标识" placement="top">
                <el-icon class="tr-copy" role="button" aria-label="复制链路标识" @click.stop="copyTrace(row.traceId)">
                  <CopyDocument />
                </el-icon>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column label="来源" prop="traceProvider" width="120" />
          <el-table-column label="事件数" prop="count" width="90" />
          <el-table-column label="异常数" width="90">
            <template #default="{ row }"><el-tag :type="row.errorCount > 0 ? 'danger' : 'success'">{{ row.errorCount }}</el-tag></template>
          </el-table-column>
          <el-table-column label="开始时间" width="180">
            <template #default="{ row }">{{ formatTime(row.firstTs) }}</template>
          </el-table-column>
          <el-table-column label="请求耗时" width="110">
            <template #default="{ row }">{{ formatDuration(row.requestDurationMs) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="110" fixed="right">
            <template #default="{ row }">
              <ReButton class="tr-open" layout="square" icon="View" tip="查看链路详情" aria-label="查看链路详情" @click.stop="openTrace(row)" />
            </template>
          </el-table-column>
        </el-table>
        <el-tree
          v-else
          :key="treeKey"
          class="tr-tree"
          lazy
          :load="loadTree"
          :props="treeProps"
          node-key="id"
          highlight-current
          :empty-text="loading ? '加载中…' : '暂无链路（后端未采集到带链路标识的日志）'"
          @node-click="onTreeNodeClick"
        >
          <template #default="{ data }">
            <span v-if="data.kind === 'trace'" class="tr-tree-row tr-tree-row--trace">
              <span class="tr-trace-id" :title="data.row.traceId">{{ data.row.traceId }}</span>
              <el-tag size="small" type="info">{{ data.row.traceProvider || 'logger' }}</el-tag>
              <span class="tr-summary">事件 {{ data.row.count ?? 0 }}</span>
              <el-tag v-if="data.row.errorCount" type="danger" size="small">异常 {{ data.row.errorCount }}</el-tag>
              <span class="tr-summary">{{ formatDuration(data.row.requestDurationMs) }}</span>
            </span>
            <span v-else class="tr-tree-row">
              <span class="tr-tree-name" :title="data.span.endpoint || data.span.name">{{ data.span.endpoint || data.span.name || '-' }}</span>
              <el-tag size="small" type="info">{{ data.span.kind || 'span' }}</el-tag>
              <span class="tr-summary">{{ formatDuration(data.span.durationMs) }}</span>
              <el-tag v-if="data.span.error" type="danger" size="small">异常</el-tag>
            </span>
          </template>
        </el-tree>
      </el-tab-pane>

      <!-- 日志 -->
      <el-tab-pane label="日志查看" name="logs">
        <div class="tr-toolbar">
          <ReButton class="tr-log-refresh" layout="modern" icon="Refresh" :loading="logLoading" @click="loadLogs">刷新日志</ReButton>
          <el-input v-model="logTraceId" class="tr-log-trace" placeholder="按 traceId 过滤（留空看最近）" clearable @keyup.enter="loadLogs" />
          <ReButton class="tr-log-search" layout="modern" type="primary" @click="loadLogs">查询</ReButton>
          <span class="tr-summary">当前展示 {{ logs.length }} 条</span>
        </div>
        <el-table v-loading="logLoading" class="tr-log-table" :data="logs" empty-text="暂无日志">
          <el-table-column label="时间" width="180">
            <template #default="{ row }">{{ formatTime(row.ts) }}</template>
          </el-table-column>
          <el-table-column label="级别" prop="level" width="90" />
          <el-table-column label="应用" prop="app" width="140" />
          <el-table-column label="线程" prop="thread" width="150" />
          <el-table-column label="内容" min-width="320">
            <template #default="{ row }">{{ row.message }}</template>
          </el-table-column>
          <el-table-column label="traceId" width="300">
            <template #default="{ row }"><span class="tr-trace-id">{{ row.traceId || '-' }}</span></template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 服务图谱 -->
      <el-tab-pane label="服务链路图谱" name="graph">
        <div class="tr-toolbar">
          <ReButton class="tr-graph-refresh" layout="modern" icon="Refresh" :loading="graphLoading" @click="loadGraph">刷新图谱</ReButton>
          <span class="tr-summary">来源 → 目标：{{ edges.length }} 条关系边</span>
        </div>
        <div class="tr-graph">
          <ReFlowGraph v-if="graphData.nodes.length" :data="graphData" :node-types="graphTypes" engine="svg" class="tr-graph__canvas" />
          <div v-else class="tr-graph__empty">
            <div class="tr-graph__empty-title">暂无图谱数据</div>
            <div class="tr-graph__empty-desc">后端还没有带 peer 的节点（该能力需追踪门户在宿主内记录调用关系）</div>
          </div>
        </div>
        <el-table v-loading="graphLoading" class="tr-edge-table" :data="edges" empty-text="暂无关系边">
          <el-table-column label="来源" prop="from" min-width="180" />
          <el-table-column label="目标" prop="to" min-width="200" />
          <el-table-column label="调用数" prop="calls" width="100" />
          <el-table-column label="异常数" prop="errors" width="100" />
          <el-table-column label="平均耗时" width="120">
            <template #default="{ row }">{{ formatDuration(row.avgCostMillis) }}</template>
          </el-table-column>
          <el-table-column label="错误率" width="110">
            <template #default="{ row }">{{ (row.errorRate * 100).toFixed(1) }}%</template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <el-drawer v-model="drawer" :title="`链路详情 ${active?.traceId ?? ''}`" size="70%" class="tr-drawer">
      <el-table v-loading="spanLoading" class="tr-span-table" :data="spans" empty-text="该链路暂无 Span 数据">
        <el-table-column label="节点" min-width="220">
          <template #default="{ row }">{{ row.endpoint || row.name || '-' }}</template>
        </el-table-column>
        <el-table-column label="类型" prop="kind" width="100" />
        <el-table-column label="下游" width="160">
          <template #default="{ row }">{{ row.peer || '-' }}</template>
        </el-table-column>
        <el-table-column label="开始" width="180">
          <template #default="{ row }">{{ formatTime(row.startTime) }}</template>
        </el-table-column>
        <el-table-column label="耗时" width="110">
          <template #default="{ row }">{{ formatDuration(row.durationMs) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }"><el-tag :type="row.error ? 'danger' : 'success'">{{ row.error ? '异常' : '正常' }}</el-tag></template>
        </el-table-column>
      </el-table>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import ReButton from "@repo/ui/re-button";
import ReFlowGraph from "@repo/ui/re-flow-graph";
import ReSegmented from "@repo/ui/re-segmented";
import { CopyDocument } from "@element-plus/icons-vue";
import { msgSuccess } from "@repo/core";
import {
  fetchEvents,
  fetchGraph,
  fetchSpans,
  fetchTraces,
  formatDuration,
  formatTime,
  type ChainSpan,
  type TraceEdge,
  type TraceEvent,
  type TraceRow,
} from "../api/chainApi";

const tab = ref("chain");
const provider = ref("");
const errorOnly = ref(false);
const limit = ref(50);
const loading = ref(false);
const error = ref("");
const traces = ref<TraceRow[]>([]);

/* ==================== 展示布局：表格 / 树（lazy 展开） ==================== */
/** 表格：链路一行、展开看 Span；树：链路根节点展开时才取 Span（lazy），不再需要右侧分析区。 */
const LAYOUT_OPTIONS = [
  { label: "表格", value: "table" },
  { label: "树", value: "tree" },
];
const LAYOUT_KEY = "logger:trace:layout";
const layout = ref<"table" | "tree">("table");
try {
  if (localStorage.getItem(LAYOUT_KEY) === "tree") layout.value = "tree";
} catch {
  // localStorage 不可用时保持表格
}
watch(layout, (value) => {
  try {
    localStorage.setItem(LAYOUT_KEY, value);
  } catch {
    // 隐私模式静默忽略
  }
  // 切到树时重建：根节点要在取数后重新解析
  treeKey.value += 1;
});

/** 树的重建计数：链路列表刷新或切换布局时递增，让 el-tree 重新走 load */
const treeKey = ref(0);
const treeProps = { label: "label", children: "children", isLeaf: "isLeaf" };

/**
 * 树懒加载：根节点给链路列表，展开链路时再查它的 Span。
 *
 * <p>el-tree 的 lazy 只对 `load` 生效，根节点（level 0）也走这里，
 * 所以不用再绑 `:data`；链路刷新时靠 `:key` 重建，避免拿到旧根节点。</p>
 */
async function loadTree(node: { level: number; data?: Record<string, unknown> }, resolve: (data: unknown[]) => void): Promise<void> {
  if (!node || node.level === 0) {
    resolve(traces.value.map((row) => ({
      id: `t:${row.traceId}`,
      label: row.traceId,
      kind: "trace",
      row,
      isLeaf: false,
    })));
    return;
  }
  const data = node.data as { kind?: string; row?: TraceRow } | undefined;
  if (data?.kind !== "trace" || !data.row) {
    resolve([]);
    return;
  }
  try {
    const result = await fetchSpans(data.row.traceProvider, data.row.traceId);
    const list = result?.trace?.spans ?? [];
    if (result?.available === false && list.length === 0) {
      resolve([{
        id: `s:${data.row.traceId}:tip`,
        label: result?.message || "该来源暂不可查询 Span",
        kind: "tip",
        span: {},
        row: data.row,
        isLeaf: true,
      }]);
      return;
    }
    resolve(list.map((span, index) => ({
      id: `s:${data.row!.traceId}:${index}`,
      label: span.endpoint || span.name || "-",
      kind: "span",
      span,
      row: data.row,
      isLeaf: true,
    })));
  } catch (e) {
    resolve([]);
  }
}

/** 树节点点击：链路与 Span 都打开详情抽屉（与表格行点击同一条链路） */
function onTreeNodeClick(data: { kind?: string; row?: TraceRow }): void {
  if (data?.row) void openTrace(data.row);
}

const expandedSpans = ref<Record<string, ChainSpan[]>>({});
const expandedLoading = ref<Record<string, boolean>>({});
const expandedMessage = ref<Record<string, string>>({});

const logs = ref<TraceEvent[]>([]);
const logLoading = ref(false);
const logTraceId = ref("");

const edges = ref<TraceEdge[]>([]);
const graphLoading = ref(false);

const drawer = ref(false);
const active = ref<TraceRow | null>(null);
const spans = ref<ChainSpan[]>([]);
const spanLoading = ref(false);

const graphTypes = [
  { name: "service", label: "服务", color: "var(--brand-500)" },
  { name: "target", label: "目标", color: "var(--status-success)" },
];

/** 图谱数据：来源节点 + 目标节点 + 关系边。 */
const graphData = computed(() => {
  const nodeMap = new Map<string, { id: string; type: string; label: string }>();
  edges.value.forEach((edge) => {
    nodeMap.set(edge.from, { id: edge.from, type: "service", label: edge.from });
    nodeMap.set(edge.to, { id: edge.to, type: "target", label: edge.to });
  });
  const nodes = Array.from(nodeMap.values()).map((node) => ({ id: node.id, type: node.type, label: node.label }));
  const links = edges.value.map((edge) => ({
    source: edge.from,
    target: edge.to,
    label: `${edge.calls} 次${edge.errors ? ` / ${edge.errors} 异常` : ""}`,
  }));
  return { nodes, edges: links };
});

async function loadTraces(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    traces.value = await fetchTraces({ provider: provider.value || undefined, errorOnly: errorOnly.value, limit: limit.value });
  } catch (e) {
    traces.value = [];
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
    // 链路列表变了：树模式重新解析根节点（表格走响应式 data，不受影响）
    treeKey.value += 1;
  }
}

async function onExpand(row: TraceRow, expandedRows: TraceRow[]): Promise<void> {
  const opened = (expandedRows || []).some((item) => item.traceId === row.traceId);
  if (!opened || expandedSpans.value[row.traceId]) {
    return;
  }
  expandedLoading.value[row.traceId] = true;
  expandedMessage.value[row.traceId] = "";
  try {
    const result = await fetchSpans(row.traceProvider, row.traceId);
    expandedSpans.value[row.traceId] = result?.trace?.spans ?? [];
    if (!result?.available) {
      expandedMessage.value[row.traceId] = result?.message || "该来源暂不可查询 Span";
    }
  } catch (e) {
    expandedMessage.value[row.traceId] = e instanceof Error ? e.message : String(e);
  } finally {
    expandedLoading.value[row.traceId] = false;
  }
}

async function openTrace(row: TraceRow): Promise<void> {
  active.value = row;
  drawer.value = true;
  spanLoading.value = true;
  spans.value = [];
  try {
    const result = await fetchSpans(row.traceProvider, row.traceId);
    spans.value = result?.trace?.spans ?? [];
  } catch (e) {
    spans.value = [];
  } finally {
    spanLoading.value = false;
  }
}

async function loadLogs(): Promise<void> {
  logLoading.value = true;
  try {
    const page = await fetchEvents({ traceId: logTraceId.value || undefined, limit: 50 });
    logs.value = page?.items ?? [];
  } catch (e) {
    logs.value = [];
  } finally {
    logLoading.value = false;
  }
}

async function loadGraph(): Promise<void> {
  graphLoading.value = true;
  try {
    edges.value = await fetchGraph(1000);
  } catch (e) {
    edges.value = [];
  } finally {
    graphLoading.value = false;
  }
}

function onTabChange(name: string): void {
  if (name === "logs" && !logs.value.length) {
    void loadLogs();
  }
  if (name === "graph" && !edges.value.length) {
    void loadGraph();
  }
}

async function copyTrace(traceId: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(traceId);
    msgSuccess("链路标识已复制");
  } catch (e) {
    error.value = "复制失败：请手动选择文本";
  }
}

onMounted(() => {
  void loadTraces();
});
</script>

<style scoped>
.tr-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  background: var(--bg-container);
  min-height: 100%;
}

.tr-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

/* 展开列：EP 展开按钮 width:min(23px,100%)，列宽 46px 被 td/cell 两级横向 padding 吃掉后
   计算宽度为 0，箭头不可见也点不中；去掉展开格的内边距让按钮拿到整格宽度。 */
.tr-table :deep(.el-table__cell.el-table__expand-column) {
  padding-left: 0;
  padding-right: 0;
}

.tr-table :deep(.el-table__cell.el-table__expand-column .cell) {
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tr-layout {
  flex: none;
}

/* 工具栏控件宽度：从模板内联 style 收到这里，窄屏可自适应（内联宽度压不住，会横向溢出）。 */
.tr-provider {
  width: 150px;
}

.tr-error {
  width: 130px;
}

.tr-limit {
  width: 110px;
}

.tr-log-trace {
  width: 320px;
  max-width: 100%;
}

@media (max-width: 1280px) {
  .tr-provider,
  .tr-error,
  .tr-limit {
    flex: 1 1 140px;
    width: auto;
  }

  .tr-log-trace {
    flex: 1 1 240px;
    width: auto;
  }
}

@media (max-width: 900px) {
  .tr-toolbar {
    gap: 8px;
  }

  .tr-summary {
    flex-basis: 100%;
  }
}

/* 树模式：链路根 + Span 子节点，单行省略 */
.tr-tree {
  min-height: 420px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-base, 8px);
  padding: 6px 8px;
}

.tr-tree-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
  padding: 2px 0;
  font-size: 13px;
  overflow: hidden;
}

.tr-tree-row .tr-trace-id {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tr-tree-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tr-tree-row .tr-summary {
  flex: none;
  white-space: nowrap;
}

.tr-tree-row > :deep(.el-tag) {
  flex: none;
}

.tr-summary,
.tr-expand__tip {
  color: var(--text-secondary);
  font-size: 13px;
}

.tr-trace-id {
  font-family: var(--font-mono, monospace);
  margin-right: 6px;
}

.tr-copy {
  margin-left: 4px;
  cursor: pointer;
  color: var(--text-secondary);
}

.tr-copy:hover {
  color: var(--brand-500);
}

.tr-expand {
  padding: 8px 14px;
}

.tr-graph {
  min-height: 420px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-base, 8px);
  margin-bottom: 12px;
}

.tr-graph__canvas {
  height: 420px;
}

.tr-graph__empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  justify-content: center;
  height: 420px;
  color: var(--text-secondary);
}

.tr-graph__empty-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.tr-graph__empty-desc {
  font-size: 13px;
}
</style>
