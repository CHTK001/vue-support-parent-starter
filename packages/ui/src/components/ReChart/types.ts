import type { EChartsOption, ECElementEvent } from "echarts";

/**
 * ReChart 统一图表面板类型（与具体渲染引擎解耦）。
 *
 * ReChart 是一层极薄的「面板 + 引擎」门面：
 *  - 面板仅承载 engine / type / option / data 等通用 props，以及 loading / error 骨架；
 *  - 渲染完全交给引擎（echarts / d3），引擎内部决定如何把 data 变成图。
 *
 * 这样调用方既可以用常见图类型的 option 直出（echarts 引擎），
 * 也可以用统一的 {@link ReChartFlowData} 结构让 d3 / G6 引擎直接画流线图。
 */

/** 支持的图表面板类型 */
export type ReChartType =
  | "line" // 折线
  | "area" // 面积（折线 + 渐变填充）
  | "bar" // 柱状
  | "pie" // 饼/环
  | "donut" // 环形（饼 + 内半径）
  | "radar" // 雷达
  | "funnel" // 漏斗
  | "scatter" // 散点
  | "gauge" // 仪表盘（仅 echarts）
  | "sankey" // 桑基（.antv 流线）
  | "heatmap" // 数值热力图（echarts）/ 上下文分类点阵（contextWindow）
  | "custom" // 完全由 option 决定，type 只作标注
  | "flow" // 资金流/流线图（G6，独立于 echarts/d3）
  | "topology" // 链路拓扑（自绘 SVG：活动线高亮 + 松鼠叼不同来源色的数据往返）
  | "context" // 上下文窗口（同一份数据的两种画法：面积图 / 点阵图）
  | "atlas" // 关系星图（自绘：分组聚簇 + 连线，节点大小 = 权重）
  | "orbit" // 权限轨道（自绘：同心弧量表，弧长 = 覆盖率）
  | "matrix" // 热力矩阵（自绘：行 × 列 的强度分档网格）
  | "race" // 动态竞速条形（Bar Chart Race：多帧快照逐帧推进，条长插值 + 名次换位）
  | "treemap" // 矩形树图（自绘：面积 = 数值，点击下钻 + 面包屑 + 圆角块）
  | "isometric" // 立体柱图（自绘 SVG：等距投影的分组柱矩阵 + 口径切换 + 行列联动高亮）
  | "multiples" // 小型多指标（自绘：纵向堆叠的迷你趋势行，共享十字准线 + 对比期 + 事件标）
  | "integrations"; // 集成轨道（自绘：内外双环反向自转 + 中心脉冲，选中节点牵引高亮）

/** 聚合面板使用的渲染引擎 */
export type ReChartEngine = "echarts" | "d3";

/** 流线图（资金流 / 决策流 / 流程图）节点数据结构 */
export interface ReChartFlowNode {
  id: string;
  name: string;
  label?: string;
  currency?: string;
  /** 涨跌占比（0~1），用于百分比着色 */
  variableValue?: number;
  /** 涨幅标记（决定三角形朝向） */
  variableUp?: boolean;
  /** 状态 → 默认调色板 key：B/R/Y/G/DI */
  status?: string;
  /** 自定义节点背景色 */
  color?: string;
  /** 进度条完成度（0~1） */
  rate?: number;
  children?: ReChartFlowNode[];
}

/** 流线图数据：树结构（与 @antv/g6 的 treeToGraphData 期望一致） */
export interface ReChartFlowData {
  root?: ReChartFlowNode;
  /** 直接传入 root 亦可（data.root ?? data） */
  [key: string]: unknown;
}

/** 桑基图数据（echarts / d3 引擎共用） */
export interface ReChartSankeyData {
  nodes: { name: string; [key: string]: unknown }[];
  links: { source: string | number; target: string | number; value: number }[];
}

/**
 * 组件统一 props。
 * 面板只持有描述性配置；echarts 依赖的完整 option 用 {@link option} 透传。
 */
export interface ReChartProps {
  /** 图表面板类型 */
  type?: ReChartType;
  /** 渲染引擎（flow 类型忽略此值，固定走 G6） */
  engine?: ReChartEngine;
  /** 当 type="flow" 时的流线图数据（G6） */
  data?: ReChartFlowData | ReChartFlowNode;
  /** flow 缩进像素量 / 初始折叠深度（仅 G6） */
  indent?: number;
  collapseDepth?: number;
  /** echarts 引擎直接透传的完整 option（优先于自动生成的简版 option） */
  option?: EChartsOption;
  /** d3 引擎的桑基数据 */
  sankey?: ReChartSankeyData;
  /** echarts 简版数据：类目 / 数值 / 名称 / 系列 */
  categories?: string[];
  values?: number[] | number[][];
  name?: string;
  series?: import("./engines/echarts").ChartSimpleSeries;
  /** 高度 / 宽度 */
  height?: string;
  width?: string;
  /** 主题（light / dark） */
  theme?: "light" | "dark";
  /** 自动 resize */
  autoResize?: boolean;
  /** ECharts 是否覆盖旧配置，默认 false */
  notMerge?: boolean;
  /** 骨架最小高度 */
  minHeight?: string;
  /** 显示引擎切换 */
  engineSelector?: boolean;
  /** 拓扑、上下文和内置图形的数据契约 */
  topology?: ReChartTopologyData;
  /** 拓扑装饰动画，默认开启；duration 为一次往返秒数，限制 4–30 秒。 */
  topologyMotion?: TopologyMotionOptions;
  topologyLayout?: TopologyLayout;
  contextWindow?: ReChartContextData;
  atlas?: ReChartAtlasData;
  orbit?: ReChartOrbitData;
  matrix?: ReChartMatrixData;
  race?: ReChartRaceData;
  /** 矩形树图（面积 = 数值，可下钻） */
  treemap?: ReChartTreemapData;
  /** 立体柱图（等距投影的行 × 列柱矩阵） */
  isometric?: ReChartIsometricData;
  /** 小型多指标（纵向堆叠的迷你趋势行） */
  multiples?: ReChartMultiplesData;
  /** 集成轨道（内外双环反向自转 + 中心脉冲） */
  integrations?: ReChartIntegrationsData;
  /** 星图是否显示缩放控件，默认 false */
  zoomable?: boolean;
  /** 竞速图是否渲染自带头部 / 进度条，默认 true */
  raceChrome?: boolean;
  /** 竞速图挂载后是否自动播放，默认 true */
  raceAutoplay?: boolean;
  /** 立体柱图是否渲染自带的口径切换 / 图例，默认 true（宿主自带抬头时置 false） */
  isometricChrome?: boolean;
  /** 多视图；每项 data 必须符合各自 type 的契约 */
  views?: ViewPane[];
  /** 初始激活视图；外部更新时同步，未指定取第一项 */
  activeViewKey?: string;
  /**
   * 上下文窗口：点击切片时是否在图下方展开「全部切片」清单（默认 true）。
   * 置 false 则图只读，不响应点击、也不渲染展开区。
   */
  contextClickToExpand?: boolean;
  /** 上下文窗口：画法（受控时配合 `context-mode-change` 写回） */
  contextMode?: ContextViewMode;
  /**
   * 上下文窗口：是否渲染组件自带的头部 / 统计 / 图例（默认 true）。
   * 宿主已经有自己的标题与图例时置 false，只留画布，避免两套抬头叠在一起。
   */
  contextChrome?: boolean;
}

/** 事件：echarts 引擎转发点击 / 悬停 */
export interface ReChartEmit {
  (e: "ready", payload: { engine: ReChartEngine; instance: unknown }): void;
  (e: "click", params: ECElementEvent): void;
  (e: "mouseover", params: ECElementEvent): void;
  (e: "mouseout", params: ECElementEvent): void;
  (e: "globalout"): void;
  (e: "view-change", payload: { key: string; type: ReChartType }): void;
  (e: "context-mode-change", mode: ContextViewMode): void;
  (e: "context-click", slice: ContextSlice): void;
  (e: "select", payload: ReChartSelectPayload): void;
}

/* ==================== 多视图（图标切换） ==================== */

/**
 * 一个视图面板：一个图标按钮 + 一份数据 + 一种图类型。
 *
 * **数据格式强约束**：各视图的 `data` 必须符合自身 `type` 的形状契约。
 * 形状不符且**没有** `transform` 时不渲染（告警 + 空态），本组件不做任何隐式猜测；
 * 上游形状不同时，必须给出 {@link ViewPane.transform} 显式归一。
 *
 * ```ts
 * // 形状一致：直接给
 * { key: "route", type: "topology", icon: Connection, label: "链路", data: routeMap }
 * // 形状不同：显式 transform 归一
 * { key: "route", type: "topology", icon: Connection, data: raw.asIs, transform: toRouteMap }
 * ```
 */
export interface ViewPane<TData = unknown> {
  /** 视图唯一键 */
  key: string;
  /** 该视图的图类型；不填时沿用面板的 {@link ReChartProps.type} */
  type?: ReChartType;
  /** 图标：可直接给组件（markRaw 包一层），也可给已加载/懒加载组件的 Promise */
  icon?: unknown;
  /** 悬停提示与无障碍标签 */
  label?: string;
  /** 视图数据（形状须与 type 的契约一致） */
  data?: TData;
  /** 上游形状与契约不一致时的显式归一函数；给了就一定是它说了算 */
  transform?: (raw: TData) => unknown;
  /** 面板级覆盖：echarts 完整 option / categories / values / series 等 */
  options?: Partial<ReChartProps>;
}

/* ==================== 链路拓扑（topology） ==================== */

/** 拓扑节点状态：正常 / 正在使用 / 受限 / 离线 */
export type TopologyNodeStatus = "idle" | "active" | "limited" | "offline";

/** 拓扑搬运动画；默认使用棕松鼠，courier/packet 插槽可替换 SVG。 */
export interface TopologyMotionOptions {
  /** 显示活动线路上的搬运动画，默认 true。 */
  enabled?: boolean;
  /** 一次往返秒数，4–30，默认 7。 */
  duration?: number;
  /** 松鼠与叼取物的整体倍率，0.5–2，默认 1。 */
  courierScale?: number;
  /** 叼取物相对嘴部的独立倍率，0.5–3，默认 1.8。 */
  packetScale?: number;
  /** 八帧奔跑循环秒数，0.3–2，默认 0.6；不改变线路往返周期。 */
  runDuration?: number;
}

/** 拓扑节点 */
export interface TopologyNode {
  id: string;
  /** 节点与数据包的来源色，使用系统 CSS 颜色令牌；缺省按 kind 分配。 */
  color?: string;
  /** 主标题 */
  label: string;
  /** 次标题（地址、型号等） */
  detail?: string;
  /** 分组列（相同 kind 的节点放同一列，列序按首次出现） */
  kind?: string;
  /** 节点状态，默认 idle */
  status?: TopologyNodeStatus;
  /** 节点角标（最多展示 2 条） */
  meta?: string[];
  /** 可展开的下级节点；支持递归分组与子节点连线。 */
  children?: TopologyNode[];
  /** 初次展示时收起下级节点。 */
  collapsed?: boolean;
  /** 右侧状态说明。 */
  statusText?: string;
  /** 状态/策略标签。 */
  badge?: string;
}

/** 拓扑连线 */
export interface TopologyEdge {
  /** 起点节点 id */
  from: string;
  /** 终点节点 id */
  to: string;
  /** 是否为当前正在使用的线路；true 时流线高亮 + 松鼠往返搬运 */
  active?: boolean;
  /** 连线状态，默认 idle */
  status?: TopologyNodeStatus;
  /** 连线上的标注 */
  label?: string;
}

/** 链路拓扑数据（type="topology" 的唯一合法形状） */
export interface ReChartTopologyData {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}

/** 拓扑列展示配置；未配置的 kind 按首次出现顺序追加。 */
export interface TopologyLayout {
  columns?: Array<{ key: string; label?: string }>;
}

/* ==================== 上下文窗口（context） ==================== */

/** 上下文切片类别（决定配色） */
export type ContextSliceKind = "file" | "image" | "tool" | "turn" | "prompt" | "free" | "other" | "memory" | "skill" | "history" | "result";

/**
 * 上下文窗口的画法：
 *  - `area`：拼贴面积（treemap，面积 ∝ token）；
 *  - `dots`：点阵密度（等同格点阵，看「碎了还是整着」）；
 *  - `gauge`：水位仪表（竖向罐体 + 读数，看「还剩多少」）。
 */
export type ContextViewMode = "area" | "dots" | "gauge";

/** 上下文窗口的一个切片（一个对象/工具/文件占用的 token） */
export interface ContextSlice {
  key: string;
  label: string;
  /** 占用 token 数 */
  tokens: number;
  /** 类别（决定契约色表）；宿主有自己的分类体系时可只给 color */
  kind?: ContextSliceKind;
  /**
   * 自定义颜色：hex 或 CSS 变量（如 `var(--el-color-primary)`）。
   * 给了就优先于 kind 色表，宿主自带配色时才不会和旁边的图例对不上。
   */
  color?: string;
}

/** 上下文窗口数据（type="context" 的唯一合法形状） */
export interface ReChartContextData {
  /** 已用 token */
  used: number;
  /** 窗口总量 token */
  total: number;
  /** 明细切片；未给出 kind="free" 的切片时由 total - used 自动补出 */
  slices: ContextSlice[];
  /** 数据来源说明 */
  source?: {
    name?: string;
    /** 分组 / 会话名 */
    group?: string;
    /** 状态文案，等于 "实时" 时显示实时徽标 */
    status?: string;
  };
}

/* ==================== 关系星图（atlas） ==================== */

/** 星图节点状态：正常 / 高亮 / 停用 / 只读 */
export type AtlasNodeState = "idle" | "active" | "off" | "readonly";

/** 星图节点：一个对象（角色、主机、服务……）在关系图里的一颗星 */
export interface AtlasNode {
  id: string;
  /** 主标题（节点内第一行） */
  label: string;
  /** 次标题（编码、地址等，节点内第二行） */
  detail?: string;
  /**
   * 分组键：同一个 kind 的节点聚成一簇，并共用一种颜色。
   * 不填时全部归入「默认」簇。
   */
  kind?: string;
  /** 权重（如用户数、菜单数），决定节点直径；不填按同组中位数 */
  weight?: number;
  /** 节点状态，默认 idle */
  state?: AtlasNodeState;
  /** 角标（节点内最多展示 1 条） */
  meta?: string[];
  /** 可选：0~100 的相对坐标；不填由面板按分组自动布局 */
  x?: number;
  /** 可选：0~100 的相对坐标；不填由面板按分组自动布局 */
  y?: number;
}

/** 星图连线：两颗星之间的关系 */
export interface AtlasEdge {
  /** 起点节点 id */
  from: string;
  /** 终点节点 id */
  to: string;
  /** 连线上的标注 */
  label?: string;
  /** 虚线（派生、复制等非直接关系） */
  dashed?: boolean;
  /** 高亮（当前生效的关系） */
  active?: boolean;
}

/** 星图分组：决定图例顺序与编号 */
export interface AtlasGroup {
  key: string;
  label: string;
}

/** 关系星图数据（type="atlas" 的唯一合法形状） */
export interface ReChartAtlasData {
  nodes: AtlasNode[];
  /** 连线；不填只画星 */
  edges?: AtlasEdge[];
  /** 分组定义；不填按节点 kind 首次出现顺序自动生成 */
  groups?: AtlasGroup[];
  /** 图例下方的一行说明 */
  note?: string;
}

/* ==================== 权限轨道（orbit） ==================== */

/** 轨道的一环：一圈弧 = 一个维度的覆盖率 */
export interface OrbitRing {
  key: string;
  /** 环名（图例与弧端读数用） */
  label: string;
  /** 覆盖率 0~100 */
  percent: number;
  /** 弧色，缺省按环序取令牌梯次 */
  color?: string;
  /** 弧尾读数（如 "42 / 91"） */
  value?: string;
  /** 补充说明（图例第二行） */
  detail?: string;
}

/** 轨道外缘的卫星标注：挂在某一环的角度上 */
export interface OrbitSatellite {
  id: string;
  label: string;
  /** 挂在哪一环（OrbitRing.key）；不填按最外环 */
  ring?: string;
  /** 角度，0 = 正上方，顺时针（度） */
  angle?: number;
  /** 读数 */
  value?: string;
}

/** 权限轨道数据（type="orbit" 的唯一合法形状） */
export interface ReChartOrbitData {
  /** 圆心信息 */
  center: { label: string; detail?: string; caption?: string };
  /** 由内到外的环 */
  rings: OrbitRing[];
  /** 外缘卫星标注 */
  satellites?: OrbitSatellite[];
  /** 图例下方的一行说明 */
  note?: string;
}

/* ==================== 热力矩阵（matrix） ==================== */

/** 矩阵的行 / 列轴项 */
export interface MatrixAxisItem {
  key: string;
  label: string;
  /** 次标题（编码等） */
  detail?: string;
}

/** 热力矩阵数据（type="matrix" 的唯一合法形状） */
export interface ReChartMatrixData {
  rows: MatrixAxisItem[];
  columns: MatrixAxisItem[];
  /**
   * 强度矩阵：`values[行下标][列下标]`，取值 0~levels。
   * `null` 表示不适用（画斜纹底，不参与图例统计）。
   */
  values: (number | null)[][];
  /** 分档上限，默认 4（0 = 无权限，4 = 完全） */
  levels?: number;
  /** 高亮列（如当前选中的对象） */
  activeColumn?: string;
  /** 高亮行 */
  activeRow?: string;
  /** 左上角轴名 */
  cornerLabel?: string;
  /** 图例下方的一行说明 */
  note?: string;
}

/* ==================== 矩形树图（treemap） ==================== */

/** 树图节点：有 children 时可继续下钻，value 缺省取子节点之和 */
export interface TreemapNode {
  /** 稳定 id（下钻路径与配色都跟着它走） */
  key: string;
  /** 块内主标签 */
  label: string;
  /** 数值：面积按它分配；含 children 时可省略，由子节点累加 */
  value?: number;
  /** 块内副标题（已格式化好的文本，如 "12 GB"）；缺省用 value + unit 生成 */
  detail?: string;
  /** 块色：CSS 变量或色值；缺省按顶层分支取 koi 调色 */
  color?: string;
  /** 子节点：非空则点击下钻 */
  children?: TreemapNode[];
}

/**
 * 矩形树图数据（type="treemap" 的唯一合法形状）。
 *
 * 面积严格按 value 分配（slice & dice，大块落在左上），有 children 的块可点击
 * 下钻一层，顶部面包屑 + 返回按钮回到上一级。
 */
export interface ReChartTreemapData {
  /** 根层节点 */
  nodes: TreemapNode[];
  /** 面包屑根名，默认「全部」 */
  rootLabel?: string;
  /** 数值后缀（如 GB / 人 / 次），与 value 拼成块内副标题 */
  unit?: string;
  /** 右上角补充说明（如统计口径） */
  note?: string;
}

/* ==================== 动态竞速条形（race） ==================== */

/** 竞速图的一个参赛条目 */
export interface RaceItem {
  /** 稳定 id：帧里按它取数，颜色与名次跟着它走 */
  id: string;
  /** 轴标签（条左端的名字） */
  label: string;
  /** 条色：hex / rgb / CSS 变量（如 `var(--brand-500)`）；不填按序取 koi 令牌 */
  color?: string;
  /** 悬停提示里的补充说明（如所属分组、口径） */
  detail?: string;
}

/** 竞速图的一帧：某个时刻所有条目的数值快照 */
export interface RaceFrame {
  /** 帧标签（年份、期数、时间），显示在画布左上角 */
  label?: string;
  /** 条目 id → 数值；缺项按 0 处理（该条目此帧尚未出现） */
  values: Record<string, number>;
}

/**
 * 动态竞速条形数据（type="race" 的唯一合法形状）。
 *
 * 数据是「多帧快照」而不是单帧：面板按 {@link duration} 逐帧推进，每帧一次
 * `setOption`，由 ECharts 官方的 `realtimeSort` 负责条长插值与名次换位。
 * 所以这里只描述「每一帧各条目是多少」，不描述动画曲线。
 */
export interface ReChartRaceData {
  /** 条目定义（顺序只影响默认配色，不影响名次） */
  items: RaceItem[];
  /** 帧序列，至少 1 帧 */
  frames: RaceFrame[];
  /** 显示前 N 名，默认 10 */
  top?: number;
  /** 单帧动画时长 ms（条长插值 + 名次换位），默认 900 */
  duration?: number;
  /** 动画结束后停留 ms，默认 300 */
  hold?: number;
  /** 播完是否回到第一帧重播，默认 true */
  loop?: boolean;
  /** 面板标题（左上角），不填不占位 */
  title?: string;
  /** 数值格式化（轴右端读数与悬停提示共用），默认千分位 */
  valueFormat?: (value: number) => string;
  /** 数值单位后缀（如 " 万" / " 次"），拼在读数后面 */
  unit?: string;
}

/* ==================== 立体柱图（isometric） ==================== */

/** 立体柱图的一个轴向项（横向轴的一列 / 深度轴的一组） */
export interface IsometricAxisItem {
  /** 稳定键：选中事件与数值矩阵都按它取数 */
  key: string;
  /** 轴标签（列显示在轴下，行显示在图例） */
  label: string;
  /**
   * 柱色：hex / rgb / CSS 变量（如 `var(--graph-group-1)`）。
   * 不填时按行序取 koi 分类令牌，行数超过令牌数时循环取用。
   */
  color?: string;
  /** 图例第二行（如「12 人」这类口径说明），可选 */
  meta?: string;
}

/**
 * 立体柱图的一个数值口径。
 *
 * <p>同一份「行 × 列」上可以有多个口径（登录次数 / 成功 / 失败），
 * 面板顶部渲染切换条，切换时柱高按新口径重算并做高度插值；
 * 只有 1 个口径时不渲染切换条。</p>
 */
export interface IsometricMetric {
  /** 口径键（切换与选中事件用） */
  key: string;
  /** 切换条文案 */
  label: string;
  /** `values[行下标][列下标]`；越界或非数字按 0 处理 */
  values: number[][];
}

/**
 * 立体柱图数据（type="isometric" 的唯一合法形状）。
 *
 * <p>等距投影（isometric）的分组柱矩阵：横向轴是时间 / 类目，深度轴是分组，
 * 每根柱子是「某组 × 某列」的一个值。悬停时整行整列联动高亮并浮出读数，
 * 适合「多个分组 × 多个时间点」的横向比较（比堆叠柱更容易看出行内趋势）。</p>
 */
export interface ReChartIsometricData {
  /** 横向轴（时间 / 类目），建议 4~10 列 */
  columns: IsometricAxisItem[];
  /** 深度轴（分组 / 系列），建议不超过 6 行 */
  rows: IsometricAxisItem[];
  /** 可切换口径，首项为默认；至少 1 项 */
  metrics: IsometricMetric[];
  /** 数值单位（悬停读数用），如「次」 */
  unit?: string;
  /** 图例下方一行说明（统计口径、数据来源） */
  note?: string;
}

/* ==================== 小型多指标（multiples） ==================== */

/** 指标行的读数格式（决定右侧数值与悬停提示的写法） */
export type MultiplesValueFormat =
  | "number" // 千分位
  | "integer" // 整数
  | "decimal" // 固定小数位
  | "percent" // 0~1 的比例 → 百分比
  | "ms" // 毫秒
  | "duration" // 秒 → m:ss
  | "bytes";

/**
 * 小型多指标的一行。
 *
 * 一行只描述「同一个指标随时间怎么变」：数值序列、画法、好坏方向与读数格式。
 * 面板不猜单位，也不把缺失值补 0 —— `null` 在折线上是断点、在柱图上是缺格，
 * 悬停提示显示 `nullLabel`，与「真的是 0」区分开。
 */
export interface MultiplesSeries {
  /** 稳定键（选中事件与图例都用它） */
  key: string;
  /** 行名（左上角） */
  label: string;
  /** 当前期数值，长度应与 {@link ReChartMultiplesData.labels} 一致；null = 缺测 */
  values: (number | null)[];
  /** 对比期数值（同一时间刻度）；给了才允许打开对比 */
  previous?: (number | null)[];
  /** 线色：hex / rgb / CSS 变量；不填按行序取 koi 令牌 */
  color?: string;
  /** 画法：面积 / 折线 / 柱（默认 line） */
  kind?: "line" | "area" | "bar";
  /** 数值变大的含义："up" = 越大越好（默认），"down" = 越小越好（延迟类） */
  goodWhen?: "up" | "down";
  /** 读数格式，默认 number */
  format?: MultiplesValueFormat;
  /** decimal / percent 的小数位，默认 0 / 1 */
  precision?: number;
  /** 读数后缀（如 " 个" / " %"），在 format 之后追加 */
  unit?: string;
  /** 缺测时悬停提示的文案，默认「未采集」 */
  nullLabel?: string;
  /** 纵轴从 0 起（柱图恒为 true）；延迟这类「0 有意义」的量建议打开，避免截断轴夸大波动 */
  zeroBased?: boolean;
}

/** 事件标：某一时刻发生过的事（发布、故障、切换），画一条贯穿所有行的虚线 */
export interface MultiplesEvent {
  /** 时间刻度下标（对应 labels 的第几项） */
  index: number;
  /** 标记文案 */
  label: string;
  /** 标记颜色；不填用 --status-warning */
  color?: string;
}

/**
 * 小型多指标数据（type="multiples" 的唯一合法形状）。
 *
 * 适合「一屏看多个相关指标」：每行一个迷你趋势，共享同一条悬停十字准线，
 * 读数与涨跌集中在行首，事件以竖线贯穿，避免多张图各自一套坐标轴。
 */
export interface ReChartMultiplesData {
  /** 标题（面板左上角），不填显示「最近 N 项」 */
  title?: string;
  /** 标题下的副标题；不填时悬停显示当前时刻标签 */
  subtitle?: string;
  /** 时间刻度：与每行 values 等长，悬停时显示对应项 */
  labels: string[];
  /** 指标行（至少 1 行） */
  series: MultiplesSeries[];
  /** 事件标 */
  events?: MultiplesEvent[];
  /** 对比开关的初始状态（存在至少一行 previous 时才生效） */
  compare?: boolean;
  /** 对比开关文案，默认「对比」 */
  compareLabel?: string;
  /** 无对比数据时悬停提示的兜底文案 */
  emptyText?: string;
}

/**
 * 集成生态数据（type="integrations" 的唯一合法形状）。
 *
 * 适合「一屏看集成枢纽」：中心为脉冲渐变核心，内外两圈图标反向自转，
 * 悬停/选中时以虚线辐条动画连向中心；环内条目按顺序落位，超过两圈只取前两圈。
 */
export interface ReChartIntegrationsData {
  /** 中心核心：标题 + 可选说明/角标 */
  center: {
    /** 中心主文案，默认「一键连接 40+ 工具」 */
    label?: string;
    /** 中心副文案 */
    detail?: string;
    /** 中心底部角标 */
    caption?: string;
    /** 中心图标名（Iconify）；缺省用主文案首字兜底 */
    icon?: string;
  };
  /** 环：第一个为内圈、第二个为外圈，环内条目按顺序排布 */
  rings: Array<{
    /** 环标识，缺省按圈序生成 */
    key?: string;
    /** 环内条目（至少 1 个） */
    items: IntegrationsItem[];
  }>;
  /** 底部说明文案 */
  note?: string;
}

/** 集成环上的单个条目 */
export interface IntegrationsItem {
  /** 条目唯一标识，选中事件以此为准 */
  id: string;
  /** 条目名称 */
  label: string;
  /** 图标名（Iconify 图标集内的名称） */
  icon?: string;
  /** 条目副文案 */
  caption?: string;
  /** 条目强调色（koi 令牌名或 CSS 色值），缺省按环序分色 */
  color?: string;
}

/** 内置图形（星图 / 轨道 / 矩阵 / 竞速 / 集成 / 树图）选中事件载荷 */
export interface ReChartSelectPayload {
  /** 来自哪个内置图形 */
  type: "atlas" | "orbit" | "matrix" | "race" | "isometric" | "integrations" | "treemap";
  /** 星图节点 id / 轨道环 key / 竞速条目 id / 树图节点 key */
  id?: string;
  /** 矩阵命中的行 key / 立体柱命中的分组 key */
  rowKey?: string;
  /** 矩阵命中的列 key / 立体柱命中的列 key */
  columnKey?: string;
  /** 竞速条目名称 / 立体柱命中的分组名 / 树图节点标签 */
  label?: string;
  /** 竞速条目当前帧数值 / 立体柱命中格的数值 / 树图节点数值 */
  value?: number;
  /** 立体柱命中格所属口径 key */
  metricKey?: string;
  /** 树图：命中的节点（含 children 时可用于继续下钻） */
  node?: TreemapNode;
  /** 树图：从根到该节点的 key 路径 */
  path?: string[];
  /** 树图：命中所在层级（0 = 根层） */
  depth?: number;
  /** 树图：本次点击是否触发了下钻（true 表示只是钻进子层，不是最终选择） */
  drill?: boolean;
}
