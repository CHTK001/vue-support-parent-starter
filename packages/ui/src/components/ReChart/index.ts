/**
 * ReChart —— 聚合图表组件的唯一实现入口。
 *
 * 封装 ECharts / D3 / G6 三种渲染后端，统一「图类型 + 引擎」语法：
 * ```vue
 * <ReChart type="bar" :categories="x" :series="y" />
 * <ReChart type="sankey" :sankey="{ nodes, links }" engine="d3" />
 * <ReChart type="flow" :data="tree" />  <!-- 资金流线图，G6 -->
 * ```
 *
 * - ECharts 引擎同步、轻量（复用 ReEcharts 的主题/暗黑/resize）；
 * - D3 引擎经 ReAsync 异步 import d3-sankey 画桑基/流线；
 * - flow 类型固定走 @antv/g6（复刻官方 fund-flow 示例）。
 *
 * @author CH
 * @since 4.0.0.xx
 */
import { defineThemeComponent } from "../../theme";

const themed = defineThemeComponent("ReChart", {
  default: () => import("./ReChart.vue"),
  koi: () => import("./ReChart.vue"),
});

export const component = themed.component;
export { themed as install };
export default component;
export { ReRouterTopology, routerTopologyPlugin } from './topology';

/** 上下文窗口画法切换图标（拼贴面积 / 点阵密度 / 水位仪表）：宿主面板可单独引用来做自己的切换条 */
export { default as ContextModeIcon } from "./ContextModeIcon.vue";

export type {
  ReChartType,
  ReChartEngine,
  ReChartFlowNode,
  ReChartFlowData,
  ReChartSankeyData,
  ReChartProps,
  ReChartEmit,
  ViewPane,
  TopologyNode,
  TopologyLayout,
  TopologyMotionOptions,
  TopologyEdge,
  TopologyNodeStatus,
  ReChartTopologyData,
  ContextSlice,
  ContextSliceKind,
  ContextViewMode,
  ReChartContextData,
  AtlasNode,
  AtlasNodeState,
  AtlasEdge,
  AtlasGroup,
  ReChartAtlasData,
  OrbitRing,
  OrbitSatellite,
  ReChartOrbitData,
  MatrixAxisItem,
  ReChartMatrixData,
  RaceItem,
  RaceFrame,
  ReChartRaceData,
  IsometricAxisItem,
  IsometricMetric,
  ReChartIsometricData,
  TreemapNode,
  ReChartTreemapData,
  MultiplesValueFormat,
  MultiplesSeries,
  MultiplesEvent,
  ReChartMultiplesData,
  ReChartIntegrationsData,
  ReChartSelectPayload,
} from "./types";
export {
  isTopologyData,
  isContextWindowData,
  isAtlasData,
  isOrbitData,
  isMatrixData,
  isRaceData,
  isTreemapData,
  isIsometricData,
  isMultiplesData,
  isIntegrationsData,
  normalizeContextWindow,
  formatTokens,
  sliceColor,
  sliceKindLabel,
  layoutTreemap,
  layoutTreemapCells,
  assignDots,
} from "./contract";
export type { TreemapRect, TreemapCell } from "./contract";
export type {
  ChartSimpleData,
  ChartSimpleSeries,
  ChartSimpleSeriesItem,
} from "./engines/echarts";
