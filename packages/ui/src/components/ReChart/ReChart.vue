<template>
  <div
    class="re-chart"
    :class="{
      're-chart--selector': engineSelector,
      're-chart--views': viewTabs.length > 0,
    }"
  >
    <!-- 视图切换栏：仅当传入 views（带图标）时出现 -->
    <div v-if="viewTabs.length" class="re-chart__viewbar" role="tablist" aria-label="图表视图">
      <button
        v-for="tab in viewTabs"
        :key="tab.key"
        type="button"
        role="tab"
        class="re-chart__viewtab"
        :class="{ 'is-active': activeView === tab.key }"
        :title="tab.label || tab.key"
        :aria-label="tab.label || tab.key"
        :aria-selected="activeView === tab.key"
        @click="switchView(tab.key)"
      >
        <el-icon v-if="tab.icon"><component :is="tab.icon" /></el-icon>
        <span v-else class="re-chart__viewtab-text">{{ tab.label || tab.key }}</span>
      </button>
    </div>

    <!-- 内置视图 1：链路拓扑（活动连线 + 松鼠往返搬运） -->
    <TopologyChart
      v-if="activeType === 'topology'"
      class="re-chart__body"
      :data="topologyData"
      :height="height"
      :theme="theme"
      :motion="topologyMotion"
      :layout="topologyLayout"
    >
      <template v-for="name in topologySlots" :key="name" #[name]="scope">
        <slot :name="`topology-${name}`" v-bind="scope" />
      </template>
      <template v-if="$slots['topology-icon']" #node-icon="{ node }">
        <slot name="topology-icon" :node="node" />
      </template>
    </TopologyChart>

    <!-- 内置视图 2：上下文窗口（拼贴面积 / 点阵密度 / 水位仪表，同一份数据的三种画法） -->
    <ContextWindowChart
      v-else-if="activeType === 'context' || (activeType === 'heatmap' && contextData)"
      class="re-chart__body"
      :data="contextData"
      :height="height"
      :click-to-expand="contextClickToExpand"
      :mode="activeType === 'heatmap' ? 'dots' : contextMode"
      :chrome="contextChrome"
      @mode-change="(m) => emit('context-mode-change', m)"
      @context-click="(s) => emit('context-click', s)"
    />

    <!-- 内置视图 3：关系星图（分组聚簇 + 连线，节点大小 = 权重） -->
    <AtlasChart
      v-else-if="activeType === 'atlas'"
      class="re-chart__body"
      :data="atlasData"
      :height="height"
      :theme="theme"
      :zoomable="zoomable"
      @select="(p) => emit('select', { type: 'atlas', ...p })"
    />

    <!-- 内置视图 4：权限轨道（同心弧量表，弧长 = 覆盖率） -->
    <OrbitChart
      v-else-if="activeType === 'orbit'"
      class="re-chart__body"
      :data="orbitData"
      :height="height"
      @select="(p) => emit('select', { type: 'orbit', ...p })"
    />

    <!-- 内置视图 5：热力矩阵（行 × 列 的强度分档网格） -->
    <MatrixChart
      v-else-if="activeType === 'matrix'"
      class="re-chart__body"
      :data="matrixData"
      :height="height"
      @select="(p) => emit('select', { type: 'matrix', ...p })"
    />

    <!-- 内置视图 6：动态竞速条形（多帧快照推进，条长插值 + 名次换位） -->
    <RaceChart
      v-else-if="activeType === 'race'"
      class="re-chart__body"
      :data="raceData"
      :height="height"
      :theme="theme"
      :chrome="raceChrome"
      :autoplay="raceAutoplay"
      @select="(p) => emit('select', { type: 'race', ...p })"
    />

    <!-- 内置视图：小型多指标（纵向堆叠的迷你趋势行，共享十字准线 + 对比期 + 事件标） -->
    <MultiplesChart
      v-else-if="activeType === 'multiples'"
      class="re-chart__body"
      :data="multiplesData"
      :height="chartPixelHeight"
    />

    <!-- 内置视图 7：矩形树图（面积 = 数值，点击下钻 + 面包屑） -->
    <TreemapChart
      v-else-if="activeType === 'treemap'"
      class="re-chart__body"
      :data="treemapData"
      :height="chartPixelHeight"
      @select="(p: unknown) => emit('select', { type: 'treemap', ...(p as Record<string, unknown>) })"
    />

    <!-- 内置视图 8：立体柱图（等距投影的分组柱矩阵 + 口径切换 + 行列联动高亮） -->
    <IsometricChart
      v-else-if="activeType === 'isometric'"
      class="re-chart__body"
      :data="isometricData"
      :height="height"
      :chrome="isometricChrome"
      @select="onIsometricSelect"
    />

    <!-- 内置视图 9：集成生态（双向旋转的虚线图标环 + 呼吸渐变核 + 连接辐条） -->
    <IntegrationsChart
      v-else-if="activeType === 'integrations'"
      class="re-chart__body"
      :data="integrationsData"
      :height="chartPixelHeight"
      @select="onIntegrationsSelect"
    />

    <template v-else>
      <!-- 引擎切换条（可选） -->
      <div v-if="engineSelector" class="re-chart__selector">
        <span class="re-chart__label">引擎</span>
        <button
          v-for="e in engineOptions"
          :key="e"
          class="re-chart__seg"
          :class="{ 'is-active': resolvedEngine === e }"
          type="button"
          @click="switchEngine(e)"
        >
          {{ e }}
        </button>
      </div>

      <!-- ECharts 引擎：渲染 ReEcharts（option 已由本组件构建并注入主题；echarts 整包在首图初始化时按需进入） -->
      <ReEcharts
        v-if="resolvedEngine === 'echarts'"
        ref="echartsRef"
        class="re-chart__body"
        :option="echartsOption"
        v-bind="echartsPassthrough"
        @ready="onEchartsReady"
        @click="(p) => emit('click', p)"
        @mouseover="(p) => emit('mouseover', p)"
        @mouseout="(p) => emit('mouseout', p)"
        @globalout="emit('globalout')"
      />

      <!-- D3 / G6 引擎：经 ReAsync 异步按需加载，统一 loading / error 骨架 -->
      <ReAsync
        v-else
        class="re-chart__body"
        :loader="asyncLoader"
        :min-height="minHeight"
        loading-mode="loader"
        :loader-timeout="10000"
        v-bind="fallThrough"
      >
        <template #loading>
          <slot name="loading" />
        </template>
        <template #error="{ error, retry }">
          <slot name="error" :error="error" :retry="retry">
            <div class="re-chart__error">{{ error?.message || "图表加载失败" }}</div>
          </slot>
        </template>
      </ReAsync>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * ReChart —— 聚合图表组件。
 *
 * 把「面板类型 + 引擎」组合成一句话语法：
 * ```vue
 * <ReChart type="bar" :categories="x" :series="y" height="320px" />
 * <ReChart type="sankey" :sankey="{ nodes, links }" engine="d3" height="320px" />
 * <ReChart type="flow" :data="tree" height="420px" />          <!-- 资金流线图（G6） -->
 * <ReChart type="topology" :topology="{ nodes, edges }" />      <!-- 链路拓扑 -->
 * <ReChart type="context" :context-window="{ used, total, slices }" />
 * <ReChart type="race" :race="{ items, frames }" height="420px" /> <!-- 动态竞速条形 -->
 * <ReChart type="isometric" :isometric="{ columns, rows, metrics }" /> <!-- 立体柱图 -->
 * <ReChart type="integrations" :integrations="{ center, rings }" /> <!-- 集成生态 -->
 * ```
 *
 * - {@link type} 决定图类型（line/area/bar/pie/donut/radar/funnel/scatter/gauge/
 *   sankey/heatmap/custom/flow/topology/context/atlas/orbit/matrix/race/isometric/multiples/integrations）；
 * - {@link engine} 默认 echarts，可切 d3；
 * - {@link type==='flow'} 固定走 G6（复刻官方 fund-flow 资金流向图），engine 被忽略；
 * - {@link type==='topology' | 'context' | 'atlas' | 'orbit' | 'matrix' | 'race' | 'isometric' | 'multiples'} 走内置自绘面板，engine 被忽略；
 *   race 内部用 ECharts 官方的 bar-race 能力（realtimeSort），面板只负责逐帧推进与配色；
 * - ECharts 走 ReEcharts（复用主题注入 / 暗黑 / resize；echarts 整包在首图初始化时按需进入，非首屏立即加载）；
 * - d3 / G6 经 {@link ReAsync} 异步按需 import，带统一骨架与错误重试。
 *
 * 数据与尺寸直接作为 prop 声明（categories/values/series/sankey/data/height/width/
 * theme…），经内部 computed 分别送入 echarts 或 d3/G6 引擎。
 *
 * ## 多视图（图标切换）
 *
 * 传 {@link views} 即可在面板顶部得到一排图标按钮，点一个换一个图：
 * ```vue
 * <ReChart
 *   :views="[
 *     { key: 'trend', icon: TrendCharts, label: '调用趋势', type: 'line',
 *       options: { categories, values } },
 *     { key: 'route', icon: Connection, label: '链路拓扑', type: 'topology',
 *       data: routeMap },
 *     { key: 'ctx', icon: Histogram, label: '上下文窗口', type: 'context',
 *       data: contextWindow },
 *   ]"
 *   height="360px"
 * />
 * ```
 *
 * **数据格式强约束**：同一个 {@link views} 里所有视图的 `data` 必须符合其 `type`
 * 的形状契约（topology 要 `{ nodes, edges }`，context 要 `{ used, total, slices }`）。
 * 上游给的不是这个形状时，**必须**同时传 {@link ViewPane.transform} 显式归一；
 * 既不一致又没有 transform 时，本组件不猜字段，直接告警 + 渲染空态。
 */
import { ref, computed, watch, useSlots } from "vue";
import ReAsync from "../ReAsync";
import ReEcharts from "../ReEcharts";
import TopologyChart from "./TopologyChart.vue";
import ContextWindowChart from "./ContextWindowChart.vue";
import AtlasChart from "./AtlasChart.vue";
import OrbitChart from "./OrbitChart.vue";
import MatrixChart from "./MatrixChart.vue";
import RaceChart from "./RaceChart.vue";
import MultiplesChart from "./MultiplesChart.vue";
import IsometricChart from "./IsometricChart.vue";
import TreemapChart from "./TreemapChart.vue";
import IntegrationsChart from "./IntegrationsChart.vue";
import { buildEchartsOption } from "./engines/echarts";
import {
  isAtlasData,
  isContextWindowData,
  isMatrixData,
  isOrbitData,
  isRaceData,
  isMultiplesData,
  isTopologyData,
  isTreemapData,
  isIsometricData,
  isIntegrationsData,
} from "./contract";
import type {
  ReChartType,
  ReChartEngine,
  ReChartProps,
  ReChartEmit,
  ViewPane,
  ReChartTopologyData,
  TopologyLayout,
  TopologyMotionOptions,
  ReChartContextData,
  ReChartAtlasData,
  ReChartOrbitData,
  ReChartMatrixData,
  ReChartRaceData,
  ReChartTreemapData,
  ReChartIsometricData,
  ReChartMultiplesData,
  ReChartIntegrationsData,
  ContextViewMode,
} from "./types";
const slots = useSlots();
const topologySlots = computed(() => ['header', 'footer', 'empty', 'column-title', 'node', 'child', 'node-footer', 'edge', 'edge-label', 'courier', 'packet', 'legend'].filter(name => slots[`topology-${name}`]));

/** 公共类型同时驱动运行时 props，避免入口文档与实现产生两套契约。 */
const props = withDefaults(defineProps<ReChartProps & {
  /** 显式声明运行时入口，按需加载时也能响应动画配置更新。 */
  topologyMotion?: TopologyMotionOptions;
  topologyLayout?: TopologyLayout;
}>(), {
  type: "line" as ReChartType,
  engine: "echarts" as ReChartEngine,
  engineSelector: false,
  height: "100%",
  width: "100%",
  theme: "light",
  minHeight: "auto",
  autoResize: true,
  notMerge: false,
  views: () => [],
  activeViewKey: undefined,
  contextClickToExpand: true,
  contextMode: "area" as ContextViewMode,
  contextChrome: true,
  raceChrome: true,
  raceAutoplay: true,
  isometricChrome: true,
});

const emit = defineEmits<ReChartEmit>();

/* ==================== 多视图（图标切换） ==================== */

/** 当前激活的视图 key；null 表示没走 views，用面板自身 type/data */
const activeViewKey = ref<string | null>(props.activeViewKey ?? null);

// 父组件动态改 activeViewKey 时同步
watch(
  () => props.activeViewKey,
  (key) => {
    if (key !== undefined) activeViewKey.value = key;
  },
);

/** 视图列表（无视图时为空，切换栏不渲染，旧用法完全不受影响） */
const viewTabs = computed(() => props.views);

/** 当前视图（未选中或 key 不存在时取第一个，保证有视图就一定有图） */
const activePane = computed<ViewPane | null>(() => {
  const list = viewTabs.value;
  if (!list.length) return null;
  return list.find((v) => v.key === activeViewKey.value) ?? list[0];
});

/** 生效的图类型：视图 type > 面板 type */
const activeType = computed<ReChartType>(() => activePane.value?.type ?? props.type);

/** 校验失败（既不符契约又没 transform）的视图 key，用于打一次告警 */
const warnedKeys = new Set<string>();

/**
 * 视图数据归一。
 *
 * 契约在这里一次说清：
 *  1. 有 `transform` → 一律以 transform 结果为准（调用方显式承诺了形状）；
 *  2. 无 `transform` → 数据必须自身符合 type 的契约，否则告警并返回 null（渲染空态）。
 * 不存在「字段名像，就猜它是」这条路。
 */
function resolvePaneData(pane: ViewPane, type: ReChartType): unknown {
  if (pane.transform) {
    try {
      return pane.transform(pane.data);
    } catch (err) {
      console.warn(`[ReChart] 视图 "${pane.key}" 的 transform 抛错，渲染空态:`, err);
      return null;
    }
  }

  const raw = pane.data;
  if (type === "topology") {
    if (isTopologyData(raw)) return raw;
    warnOnce(pane.key, type, "{ nodes, edges }");
    return null;
  }
  if (type === "context" || type === "heatmap") {
    if (isContextWindowData(raw)) return raw;
    warnOnce(pane.key, type, "{ used, total, slices }");
    return null;
  }
  if (type === "atlas") {
    if (isAtlasData(raw)) return raw;
    warnOnce(pane.key, type, "{ nodes }");
    return null;
  }
  if (type === "orbit") {
    if (isOrbitData(raw)) return raw;
    warnOnce(pane.key, type, "{ center, rings }");
    return null;
  }
  if (type === "matrix") {
    if (isMatrixData(raw)) return raw;
    warnOnce(pane.key, type, "{ rows, columns, values }");
    return null;
  }
  if (type === "race") {
    if (isRaceData(raw)) return raw;
    warnOnce(pane.key, type, "{ items, frames }");
    return null;
  }
  if (type === "treemap") {
    if (isTreemapData(raw)) return raw;
    warnOnce(pane.key, type, "{ nodes }");
    return null;
  }
  if (type === "isometric") {
    if (isIsometricData(raw)) return raw;
    warnOnce(pane.key, type, "{ columns, rows, metrics }");
    return null;
  }
  if (type === "multiples") {
    if (isMultiplesData(raw)) return raw;
    warnOnce(pane.key, type, "{ labels, series }");
    return null;
  }
  if (type === "integrations") {
    if (isIntegrationsData(raw)) return raw;
    warnOnce(pane.key, type, "{ center, rings }");
    return null;
  }
  return raw;
}

function warnOnce(key: string, type: ReChartType, expect: string) {
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  console.warn(
    `[ReChart] 视图 "${key}" 的 data 不符合 type="${type}" 的契约，期望 ${expect}。` +
      `数据形状不同请显式传入 transform 归一，本组件不做隐式转换；当前渲染空态。`,
  );
}

/** 链路拓扑最终数据 */
const topologyData = computed<ReChartTopologyData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "topology") {
    const resolved = resolvePaneData(pane, "topology");
    return isTopologyData(resolved) ? resolved : null;
  }
  return isTopologyData(props.topology) ? props.topology : null;
});

/** 上下文窗口最终数据 */
const contextData = computed<ReChartContextData | null>(() => {
  const pane = activePane.value;
  if (pane && (activeType.value === "context" || activeType.value === "heatmap")) {
    const resolved = resolvePaneData(pane, activeType.value);
    return isContextWindowData(resolved) ? resolved : null;
  }
  return isContextWindowData(props.contextWindow) ? props.contextWindow : null;
});

/** 关系星图最终数据 */
const atlasData = computed<ReChartAtlasData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "atlas") {
    const resolved = resolvePaneData(pane, "atlas");
    return isAtlasData(resolved) ? resolved : null;
  }
  return isAtlasData(props.atlas) ? props.atlas : null;
});

/** 权限轨道最终数据 */
const orbitData = computed<ReChartOrbitData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "orbit") {
    const resolved = resolvePaneData(pane, "orbit");
    return isOrbitData(resolved) ? resolved : null;
  }
  return isOrbitData(props.orbit) ? props.orbit : null;
});

/** 热力矩阵最终数据 */
const matrixData = computed<ReChartMatrixData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "matrix") {
    const resolved = resolvePaneData(pane, "matrix");
    return isMatrixData(resolved) ? resolved : null;
  }
  return isMatrixData(props.matrix) ? props.matrix : null;
});

/** 动态竞速条形最终数据 */
const raceData = computed<ReChartRaceData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "race") {
    const resolved = resolvePaneData(pane, "race");
    return isRaceData(resolved) ? resolved : null;
  }
  return isRaceData(props.race) ? props.race : null;
});

/** 矩形树图最终数据 */
const treemapData = computed<ReChartTreemapData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "treemap") {
    const resolved = resolvePaneData(pane, "treemap");
    return isTreemapData(resolved) ? resolved : null;
  }
  return isTreemapData(props.treemap) ? props.treemap : null;
});

/** 立体柱图最终数据 */
const isometricData = computed<ReChartIsometricData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "isometric") {
    const resolved = resolvePaneData(pane, "isometric");
    return isIsometricData(resolved) ? resolved : null;
  }
  return isIsometricData(props.isometric) ? props.isometric : null;
});

/** 小型多指标最终数据 */
const multiplesData = computed<ReChartMultiplesData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "multiples") {
    const resolved = resolvePaneData(pane, "multiples");
    return isMultiplesData(resolved) ? resolved : null;
  }
  return isMultiplesData(props.multiples) ? props.multiples : null;
});

/** 集成生态最终数据 */
const integrationsData = computed<ReChartIntegrationsData | null>(() => {
  const pane = activePane.value;
  if (pane && activeType.value === "integrations") {
    const resolved = resolvePaneData(pane, "integrations");
    return isIntegrationsData(resolved) ? resolved : null;
  }
  return isIntegrationsData(props.integrations) ? props.integrations : null;
});

/** 立体柱图选中：转成统一的 select 载荷 */
function onIsometricSelect(payload: {
  rowKey: string;
  columnKey: string;
  metricKey: string;
  value: number;
}) {
  emit("select", { type: "isometric", ...payload });
}

/** 集成环选中：转成统一的 select 载荷 */
function onIntegrationsSelect(payload: unknown) {
  emit("select", { type: "integrations", ...(payload as Record<string, unknown>) });
}

function switchView(key: string) {
  const pane = viewTabs.value.find((v) => v.key === key);
  if (!pane) return;
  activeViewKey.value = key;
  emit("view-change", { key, type: pane.type ?? props.type });
}

/** 当前视图 key（模板用），空串表示没有视图 */
const activeView = computed(() => activePane.value?.key ?? "");

/** flow 类型固定走「非 echarts」分支（即 ReAsync → G6） */
const isFlow = computed(() => activeType.value === "flow");

/** 视图级覆盖（option / categories / series / 引擎等） */
const paneProps = computed<Partial<ReChartProps>>(() => activePane.value?.options ?? {});

/** 引擎切换需要保留一个可变的当前引擎（flow 时不参与，恒为 d3 语义） */
const activeEngine = ref<ReChartEngine>(props.engine);
const resolvedEngine = computed<ReChartEngine>(() =>
  isFlow.value ? "d3" : (paneProps.value.engine ?? activeEngine.value),
);

const engineOptions: ReChartEngine[] = ["echarts", "d3"];
function switchEngine(e: ReChartEngine) {
  if (!isFlow.value) activeEngine.value = e;
}

/** 父组件动态改 engine prop 时同步当前引擎（切组件前的最后一次仍优先于前台切换） */
watch(
  () => props.engine,
  (e) => {
    if (!isFlow.value) activeEngine.value = e;
  },
);

/** 透传给 ReEcharts 的尺寸/主题 */
const echartsPassthrough = computed(() => ({
  height: props.height,
  width: props.width,
  theme: props.theme,
  autoResize: props.autoResize !== false,
  notMerge: paneProps.value.notMerge ?? props.notMerge,
}));

/** 透传给 ReAsync（最终到达 ReChartFlow / D3Chart）的载荷 */
const fallThrough = computed(() => {
  const out: Record<string, unknown> = {
    height: props.height,
    width: props.width,
    theme: props.theme,
  };
  const data = paneProps.value.data ?? props.data;
  const sankey = paneProps.value.sankey ?? props.sankey;
  const indent = paneProps.value.indent ?? props.indent;
  const collapseDepth = paneProps.value.collapseDepth ?? props.collapseDepth;
  if (data !== undefined) out.data = data;
  if (sankey !== undefined) out.sankey = sankey;
  if (indent !== undefined) out.indent = indent;
  if (collapseDepth !== undefined) out.collapseDepth = collapseDepth;
  return out;
});

/** echarts 引擎的最终 option（视图级 options 覆盖面板同名字段） */
const echartsOption = computed(() =>
  buildEchartsOption(activeType.value, {
    option: paneProps.value.option ?? props.option,
    sankey: paneProps.value.sankey ?? props.sankey,
    simple: {
      categories: paneProps.value.categories ?? props.categories,
      values: paneProps.value.values ?? props.values,
      name: paneProps.value.name ?? props.name,
      series: paneProps.value.series ?? props.series,
    },
  }),
);

const echartsRef = ref<InstanceType<typeof ReEcharts> | null>(null);

function onEchartsReady(chart: unknown) {
  emit("ready", { engine: "echarts", instance: chart });
}

/** 非 echarts 引擎的懒加载 loader（flow → G6；否则 → d3） */
function asyncLoader(): Promise<{ default: unknown }> {
  if (isFlow.value) return import("./flow/ReChartFlow.vue");
  return import("./engines/D3Chart.vue");
}

defineExpose({
  getInstance: () => (echartsRef.value as unknown as { getInstance?: () => unknown })?.getInstance?.(),
  resize: () => (echartsRef.value as unknown as { resize?: () => void })?.resize?.(),
  /** 读取当前生效引擎 */
  getEngine: () => resolvedEngine.value,
  /** 代码切换视图（同点击图标按钮） */
  switchView,
  /** 当前生效的图类型（视图 type 优先） */
  getType: () => activeType.value,
});
/**
 * 子图表（Multiples/Treemap/Integrations）的 `height` 是像素数，而本组件 `height`
 * 缺省是 `"100%"`；直接透传会拼出 `100%px`。这里统一折算成像素，非数字回落 260。
 */
const chartPixelHeight = computed(() => {
  const h = props.height;
  if (typeof h === "number" && Number.isFinite(h)) return h;
  const n = Number.parseFloat(String(h ?? ""));
  return Number.isFinite(n) ? n : 260;
});
</script>

<style scoped>
.re-chart {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.re-chart--selector {
  gap: 8px;
}
.re-chart--views {
  gap: 8px;
}

/* ===== 视图切换栏（图标按钮） ===== */
.re-chart__viewbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  background: var(--el-fill-color-light, #f1f5f9);
  align-self: flex-start;
}
.re-chart__viewtab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--el-text-color-regular, #64748b);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
}
.re-chart__viewtab .el-icon {
  font-size: 16px;
}
.re-chart__viewtab:hover {
  background: var(--el-fill-color, #e8edf3);
  color: var(--el-color-primary, #6366f1);
}
.re-chart__viewtab.is-active {
  background: var(--el-bg-color, #fff);
  color: var(--el-color-primary, #6366f1);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1);
}
.re-chart__viewtab:focus-visible {
  outline: 2px solid var(--el-color-primary, #6366f1);
  outline-offset: 1px;
}
.re-chart__viewtab-text {
  white-space: nowrap;
}
/* 切换动画：换视图时淡入，避免生硬跳变 */
.re-chart--views .re-chart__body {
  animation: re-chart-view-in 0.22s ease;
}
@keyframes re-chart-view-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
.re-chart__body {
  flex: 1 1 auto;
  min-height: 0;
}
.re-chart__selector {
  display: flex;
  align-items: center;
  gap: 4px;
}
.re-chart__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-right: 4px;
}
.re-chart__seg {
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-regular);
  border-radius: 6px;
  font-size: 12px;
  padding: 2px 10px;
  cursor: pointer;
  transition: all 0.2s;
}
.re-chart__seg.is-active {
  background: var(--el-color-primary);
  color: #fff;
  border-color: var(--el-color-primary);
}
.re-chart__error {
  padding: 24px;
  text-align: center;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
