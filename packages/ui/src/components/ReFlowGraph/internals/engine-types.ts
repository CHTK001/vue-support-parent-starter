/**
 * ReFlowGraph 图引擎共享接口
 *
 * 内核是插拔式的：`internals/engine-svg.ts` 是 SVG.js 内核（缺省，自绘原生 SVG，
 * 体积最轻且不绑第三方主题），`internals/engine.ts` 是 X6 内核，
 * `internals/engine-baklava.ts` 是 BaklavaJS 内核，`internals/engine-25d.ts` 是 Three.js 2.5D 内核。
 * 各内核都必须完整实现本文件里的协定——
 * 主题组件与宿主页面只写一份代码，不感知内核是哪家。
 *
 * 标准分为三层：
 *
 * 1. `FlowGraphEngine`：引擎对外暴露的全部能力。各内核都暴露同一份类型，
 *    宿主用一份类型，`import type { FlowGraphEngine } from "@repo/ui/re-flow-graph"`
 *    的页面不需要因为换内核改一行代码。
 * 2. `FlowEngineGraph`：引擎的 `graph` 属性，即跨内核图面操作接口。X6 内核仍持有
 *    原生 `Graph`，SVG.js / 2.5D 内核暴露轻量事件适配对象；公开契约只保证这里声明的通用方法。
 * 3. `FlowEngineOptions` / `FlowEngineHandlers` / `FlowInteractionPatch`：建图参数、
 *    事件回调与交互补丁，各内核接受同一份结构。
 */
import type { Component } from "vue";
import type {
  FlowEdge,
  FlowEdgeKind,
  FlowGraphData,
  FlowMenuAction,
  FlowMenuItem,
  FlowNode,
  FlowNodeTypeDef,
  FlowSelection,
  FlowStructureIssue,
} from "./types";

/** 可在运行时切换的图引擎标识；`svg` 为缺省内核（SVG.js 自绘）。 */
export type FlowGraphEngineKind = "svg" | "x6" | "25d" | "baklava";

/** 画布事件回调；事件载荷由具体事件名决定。 */
export type FlowEngineHandler = (...args: any[]) => void;

/** `updateNode` 接受的业务参数 patch */
export interface FlowNodeUpdatePatch {
  label?: string;
  data?: Record<string, unknown>;
  color?: string;
  iconPath?: string;
  image?: string;
  strokeColor?: string;
  strokeWidth?: number;
  /** 卡片第二行状态文本（重播时显示「开始时间 · 耗时」）；空串清除 */
  stateText?: string;
  /** 是否「正在循环/当前执行」：卡片渲染蓝色虚线动画边框 */
  looping?: boolean;
}

/** `updateEdge` 接受的业务参数 patch */
export interface FlowEdgeUpdatePatch {
  kind?: FlowEdgeKind;
  label?: string;
  transfer?: boolean;
  data?: Record<string, unknown>;
  /** 重接起点节点（插入步骤等场景） */
  from?: string;
  /** 重接终点节点 */
  to?: string;
  /** 起点端口；不给则按两端相对位置重新选择 */
  fromPort?: string;
  /** 终点端口；不给则按两端相对位置重新选择 */
  toPort?: string;
}

/** `addEdge` 接受的业务参数：只描述两端与业务语义，不含内核图形配置。 */
export interface FlowEdgeCreatePatch {
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
  kind?: FlowEdgeKind;
  label?: string;
  transfer?: boolean;
  data?: Record<string, unknown>;
  /** 指定连线 id；缺省由内核生成（批量重建时用来保持引用稳定） */
  id?: string;
}

/**
 * 图面
 *
 * 两种内核的 `graph` 属性必须同时满足本接口。该接口不承诺把 X6 的全部原生 Graph API
 * 映射到 2.5D；2.5D 仅提供这里列出的常用事件名与链式方法。跨内核代码应优先使用
 * ReFlowGraph 组件事件和 `FlowGraphEngine` 方法，不依赖具体内核的专有图对象。
 */
export interface FlowEngineGraph {
  /**
   * 绑定画布事件。
   *
   * 支持 X6 原生事件，以及 2.5D 内核实现的通用事件名。
   *
   * 2.5D 通用事件及载荷：
   *
   * - `node:click` / `node:dblclick` / `node:contextmenu`：载荷 `{ node, e }`；`node`
   *   是适配器，提供 `id`、`getData()`、`getPosition()`、`setPosition()`、`getLabel()`。
   * - `node:change:position`：载荷 `{ node, model, e, position, deltaX, deltaY }`；
   *   位置回调里的 `node` / `model` 是适配器，同步调用 `setPosition(x, y)` 可修正位置。
   * - `node:moved`：位置变化完成时触发；2.5D 包含拖拽、程序化改位、撤销/重做与重排。
   * - `edge:click` / `edge:contextmenu`：载荷 `{ edge, e }`；`edge` 是 `FlowEdge` 业务数据。
   * - `edge:connected`：载荷 `{ edge, isNew: true }`；`edge` 是 `FlowEdge` 业务数据。
   * - `edge:changed`：载荷 `{ edge }`；`edge` 是 `FlowEdge` 业务数据。
   * - `blank:click` / `blank:contextmenu`：载荷 `{ e }`。
   * - `selection:changed`：载荷 `{ selected }`，其中是选中的业务数据数组。
   * - `cell:added` / `cell:removed` / `cell:changed`：单元格载荷；具体字段随操作而异。
   * - `history:change`：载荷包含 `undos`、`redos`、`undoAble`、`redoAble`。
   *
   * X6 下这些事件仍是 X6 原生载荷（例如节点/边对象）；上述 2.5D 载荷形状不构成
   * 对 X6 原生对象 API 的模拟保证。需要跨引擎稳定的业务数据时使用组件事件或引擎方法。
   *
   * @returns this，支持链式调用
   */
  on(name: string, handler: FlowEngineHandler): FlowEngineGraph;

  /**
   * 取消事件绑定。`handler` 缺省则取消该事件名上的全部注册。
   * @returns this，支持链式调用
   */
  off(name?: string, handler?: FlowEngineHandler): FlowEngineGraph;

  /** 显示网格背景 */
  showGrid(): FlowEngineGraph;

  /** 隐藏网格背景 */
  hideGrid(): FlowEngineGraph;

  /** 禁止撤销/重做（会让后续操作不记录到撤销栈里） */
  disableHistory(): FlowEngineGraph;

  /** 启用撤销/重做 */
  enableHistory(): FlowEngineGraph;

  /** 清空撤销/重做栈 */
  cleanHistory(): FlowEngineGraph;
}

/** 两种内核都接受的建图参数。 */
export interface FlowEngineOptions {
  /** 挂载画布的 DOM 节点 */
  container: HTMLElement;
  /** 小地图挂载节点；传 null 则不挂小地图 */
  minimapContainer?: HTMLElement | null;
  /** 调色板节点类型（通常由后端 /designer/metas 驱动） */
  nodeTypes?: FlowNodeTypeDef[];
  /** 只读（不插笔、不连线、不拖节点） */
  readonly?: boolean;
  /** 网格背景 */
  grid?: boolean;
  /** 画布平移，缺省 true */
  panning?: boolean;
  /** 滚轮缩放，缺省 true */
  zoom?: boolean;
  /** 是否要求按 ctrl/meta 再滚轮缩放，缺省 true。 */
  wheelZoomRequiresModifier?: boolean;
  /**
   * 节点能否被拖动，缺省 true。
   *
   * 与 `readonly` 分开是因为真实需求里有「只读但允许挪位置看布局」这一档，
   * 而 `readonly` 是一刀切关掉节点拖动 / 边拖动 / 折点增删七项，粒度太粗。
   */
  nodeDraggable?: boolean;
  /**
   * 宿主自定义节点体组件；给了则所有节点用它渲染。
   *
   * ⚠ 只使用于 X6 内核（`@antv/x6-vue-shape`，框架节点体系）；2.5D 内核
   * 忽略此项并使用内置卡片节点。
   */
  nodeComponent?: Component | null;
  /**
   * 走菱形的节点类型名单，缺省见 `shapes.ts` 里的 DEFAULT_DIAMOND_TYPES。
   * 宿主类型标识不叫 condition/branch/judge/decision 时用这个覆盖。
   */
  diamondTypes?: readonly string[];
  /** 在执行路径上显示松鼠动画，默认关闭。 */
  squirrelAnimation?: boolean;
  /** 选中节点/连线时自动高亮上下游链路。 */
  traceOnSelect?: boolean;
  /** 设计期连线校验钩子；返回 false 时拒绝本次连线。 */
  canConnect?: (ctx: {
    from: FlowNode;
    to: FlowNode;
    fromPort?: string;
    toPort?: string;
  }) => boolean;
  /** 事件回调 */
  handlers?: FlowEngineHandlers;
}

/** 两种内核都接受的回调 */
export interface FlowEngineHandlers {
  /** 画布建成、准备就绪 */
  onReady?: (engine: FlowGraphEngine) => void;
  /** 任意来源的画布缩放，参数为实际倍率。 */
  onScale?: (scale: number) => void;
  /** 选中对象变化 */
  onSelect?: (selection: FlowSelection) => void;
  /** 图数据变化（`getData()` 的结果） */
  onChange?: (data: FlowGraphData) => void;
  /** 节点点击 */
  onNodeClick?: (node: FlowNode, e: MouseEvent) => void;
  /** 节点双击 */
  onNodeDblClick?: (node: FlowNode, e: MouseEvent) => void;
  /** 节点右键 */
  onNodeContextMenu?: (node: FlowNode, e: MouseEvent) => void;
  /** 连线点击 */
  onEdgeClick?: (edge: FlowEdge, e: MouseEvent) => void;
  /** 连线右键 */
  onEdgeContextMenu?: (edge: FlowEdge, e: MouseEvent) => void;
  /** 画布空白处右键 */
  onBlankContextMenu?: (e: MouseEvent) => void;
  /** 连线爬行完成（拖拽出新的连线松手时） */
  onEdgeConnected?: (edge: FlowEdge) => void;
  /** 撤销/重做态变化 */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
}

/**
 * 交互开关的补丁，供运行时改 prop 用。
 *
 * 各内核按自身 API 落地这些交互开关，主题与宿主只依赖本契约。
 */
export interface FlowInteractionPatch {
  panning?: boolean;
  zoom?: boolean;
  wheelZoomRequiresModifier?: boolean;
  nodeDraggable?: boolean;
}

/**
 * 图引擎协定
 *
 * “图面”由 `graph` 暴露，其余全部是图引擎式的调度操作。两种内核：
 * - X6 内核把 `this.graph` 拼上层 `FlowEngineGraph` 后使用
 * - 2.5D 内核使用自身的轻量事件适配对象，不暴露 Three.js 场景内部结构。
 *
 * 宿主（主题/页面）通过它使用两种内核。
 */
export interface FlowGraphEngine {
  /** 图面：`FlowEngineGraph` 是两种内核->core的同一层 */
  graph: FlowEngineGraph;

  /** 运行时改交互开关（`props` 变化时由主题调用） */
  applyInteraction(patch: FlowInteractionPatch): void;

  /** 切换只读/可编辑状态。 */
  setReadonly(readonly: boolean): void;

  /** 用业务数据整体覆盖画布 */
  setData(data: FlowGraphData): void;

  /** 读当前图数据（与建图时灌入的 `data` 同口径） */
  getData(): FlowGraphData;

  /** 在画布中心添加一个节点（如果 x/y 缺省，自动落点） */
  addNode(type: string, x?: number, y?: number): FlowNode | null;

  /** 在已有节点之间建立一条连线；端点缺失或方向不合规则返回 null。 */
  addEdge(patch: FlowEdgeCreatePatch): FlowEdge | null;

  /**
   * 把一组操作并入同一次撤销记录。
   *
   * <p>X6 直接走 `graph.batchUpdate` 的历史分组；2.5D 在回调期间暂停逐条记录，
   * 结束时只落一条快照，宿主可继续按「一次撤销退回整步」使用。</p>
   */
  batchUpdate(name: string, fn: () => void): void;

  /** 把 clientX/clientY 换算成画布（图面）坐标 */
  toLocalPoint(clientX: number, clientY: number): { x: number; y: number };

  /** 局部更新一个节点 */
  updateNode(id: string, patch: FlowNodeUpdatePatch): void;

  /** 局部更新一条连线 */
  updateEdge(id: string, patch: FlowEdgeUpdatePatch): void;

  /** 点亮/熄灭一条连线的执行轨迹 */
  setEdgeActive(id: string | null, active?: boolean): void;

  /** 显示或隐藏沿执行路径移动的松鼠动画。 */
  setSquirrelAnimation(enabled: boolean): void;

  /** 按 ids 一次删节点，返回实际删除数 */
  removeNodes(ids: string[]): number;

  /** 按 ids 一次删连线，返回实际删除数 */
  removeEdges(ids: string[]): number;

  /** 一次删选区 */
  removeSelected(): number;

  /** 复制（cut=false）或剪切（cut=true）选区 */
  copySelected(cut: boolean): void;

  /** 粘贴剪贴板（如果没有内容则静默） */
  paste(): void;

  /** 选中一个节点 */
  selectNode(id: string): void;

  /** 当前选中的节点 id；多选时返回所有节点。 */
  getSelectedNodeIds(): string[];

  /** 清空选区。 */
  clearSelection(): void;

  /** 对齐或等距分布当前选中的节点。 */
  alignSelected(mode: import("./types").FlowAlignMode): void;

  /** 开关选中节点上下游链路高亮。 */
  setTraceEnabled(enabled: boolean): void;

  /** 缩放画布让节点居于视口中心 */
  focusNode(id: string): void;

  /** 节点在画布上的矩形（图面坐标，含缩放） */
  nodeClientRect(id: string): { left: number; top: number; width: number; height: number } | null;

  /** 显示一条连线的操作工具（编辑线/添折点/删除等） */
  showEdgeTools(id: string): void;

  /** 隐藏所有连线的工具 */
  clearEdgeTools(): void;

  /** 按 delta 缩放（正数放大，负数缩小） */
  zoomBy(delta: number): void;

  /** 缩放回 1 */
  resetZoom(): void;

  /** 当前缩放倍率 */
  getScale(): number;

  /** 最小缩放填充整个画布（加 padding） */
  fit(): void;

  /** 最后的缩放/平移，让所有单元格都落在视口内 */
  fitCenter(): void;

  /** 按拓扑分层重排节点；返回被重排的节点数 */
  tidy(): number;

  /** 结构自检：唯一开始、末端必须结束、无自环、无悬空/孤立节点 */
  checkStructure(startType?: string, endType?: string): FlowStructureIssue[];

  /** 撤销（栈空时静默返回） */
  undo(): void;

  /** 重做（栈空时静默返回） */
  redo(): void;

  /** 撤销栈是否可用 */
  canUndo(): boolean;

  /** 重做栈是否可用 */
  canRedo(): boolean;

  /** 导出当前内核 JSON；跨内核持久化请使用 getData()。 */
  toJSON(): Record<string, unknown>;

  /** 用当前内核对应的 JSON 覆盖画布并清空撤销栈。 */
  fromJSON(json: unknown): void;

  /** 导出 PNG 并触发下载 */
  exportPNG(filename?: string): void;

  /** 卸载画布：解绑快捷键并释放全部内部资源 */
  dispose(): void;
}
