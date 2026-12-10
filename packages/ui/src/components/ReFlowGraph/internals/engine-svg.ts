/**
 * FlowGraphEngineSvg —— ReFlowGraph 的 SVG.js 内核
 *
 * 与 X6 / Three.js 2.5D / BaklavaJS 共用 `FlowGraphEngine` 契约：宿主只看到业务数据
 * 与通用图面事件，不感知渲染层。选 svg.js 的理由是直出原生 SVG DOM——节点、连线、
 * 端口都是可编程元素，体积远小于 X6，且不绑定任何第三方主题：所有视觉走 koi 令牌
 * （CSS 变量），换主题只换变量。
 *
 * 视觉口径与 X6 卡片保持一致（这是本内核的「好看」基线）：
 *   - 卡片：品牌淡彩渐变底 + 1px 同色系细环 + 柔和投影（CSS `filter: drop-shadow`），
 *     左缘 3px 类型色竖条，30px 图标磁贴带内高光，右上角状态环，角标与状态文本胶囊。
 *   - 判断节点：菱形 + 类型色淡底，两行文字居中。
 *   - 连线：正交圆角折线 + 实心三角箭头 + 标签胶囊；语义色分 normal/exception/condition/else。
 *   - 网格：点阵（与 koi 工作台一致），随画布平移缩放。
 *
 * 交互（与其它内核同口径）：节点拖动、空白平移、Ctrl+滚轮缩放、Shift 框选、
 * 端口拖拽连线、右键菜单、Delete/Ctrl+Z 等快捷键。
 */
import { SVG } from "@svgdotjs/svg.js";
import type {
  Circle as SvgCircle,
  G as SvgGroup,
  Path as SvgPath,
  Polygon as SvgPolygon,
  Rect as SvgRect,
  Svg as SvgRoot,
  Text as SvgText,
} from "@svgdotjs/svg.js";
import { collectTraceEdgeIds, isDagTerminalAllowed } from "./dagRules";
import type {
  FlowEdgeCreatePatch,
  FlowEdgeUpdatePatch,
  FlowEngineGraph,
  FlowEngineHandler,
  FlowEngineHandlers,
  FlowEngineOptions,
  FlowGraphEngine,
  FlowInteractionPatch,
  FlowNodeUpdatePatch,
} from "./engine-types";
import { resolveFlowIcon } from "./icons";
import { flowLayers } from "./layout";
import {
  DEFAULT_DIAMOND_TYPES,
  NODE_HEIGHT,
  NODE_WIDTH,
  TIDY_GAP_X,
  TIDY_GAP_Y,
  isDiamondType,
  pickFlowPorts,
} from "./ports";
import { checkFlowStructure } from "./structure";
import type {
  FlowAlignMode,
  FlowEdge,
  FlowGraphData,
  FlowNode,
  FlowNodeTypeDef,
  FlowSelection,
  FlowStructureIssue,
} from "./types";

/** 判断类节点的菱形边长（与 X6 内核同一口径） */
const DIAMOND_SIZE = 96;
/** 缺省主色 */
const DEFAULT_NODE_COLOR = "var(--brand-500)";
/** 卡片带状态文本时增加的高度（与 X6 FlowNodeCard 同口径） */
const STATE_TEXT_HEIGHT = 18;
const MAX_HISTORY = 100;
const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
const STYLE_ELEMENT_ID = "re-flow-svg-engine-style";
/** 卡片圆角 */
const CARD_RADIUS = 13;
/** 图标磁贴尺寸与左边距 */
const TILE_SIZE = 30;
const TILE_LEFT = 10;
/** 文字起始横坐标（磁贴右侧） */
const TEXT_LEFT = TILE_LEFT + TILE_SIZE + 11;
/** 状态环半径与圆心偏移 */
const STATUS_RADIUS = 7;

type EntityHit = { kind: "node" | "edge" | "port"; id: string; port?: string };

type NodeVisual = {
  width: number;
  height: number;
  diamond: boolean;
  color: string;
  icon: string;
  image: string;
  typeLabel: string;
  strokeColor: string;
  strokeWidth: number;
  stateText: string;
  looping: boolean;
  summary: string;
  badges: string[];
};

type NodeView = { group: SvgGroup; body: SvgRect | SvgPolygon };

type EdgeView = { group: SvgGroup; path: SvgPath; labelBg?: SvgRect; label?: SvgText };

type Snapshot = { data: FlowGraphData; visuals: Map<string, NodeVisual> };

type DragState =
  | { kind: "node"; id: string; offset: { x: number; y: number }; start: Snapshot; moved: boolean }
  | { kind: "pan"; startX: number; startY: number; panX: number; panY: number; moved: boolean }
  | { kind: "select"; startX: number; startY: number; selection: string[]; moved: boolean }
  | { kind: "connect"; id: string; port: string };

type FlowNodeEventAdapter = {
  id: string;
  getData: () => Record<string, unknown>;
  getPosition: () => { x: number; y: number };
  setPosition: (x: number, y: number) => void;
  getLabel: () => string;
};

let idSeed = 0;
function makeId(prefix: string): string {
  idSeed += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeed.toString(36)}`;
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 顶点去重（消除折线中的重复点，避免 0 长度拐角） */
function dedupePoints(points: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  points.forEach((point) => {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) out.push(point);
  });
  return out;
}

/** 正交折线 → 带圆角的 SVG path d */
function roundedPath(points: Array<{ x: number; y: number }>, radius = 10): string {
  const list = dedupePoints(points);
  if (list.length < 2) return "";
  let d = `M ${round(list[0].x)} ${round(list[0].y)}`;
  for (let index = 1; index < list.length - 1; index += 1) {
    const prev = list[index - 1];
    const current = list[index];
    const next = list[index + 1];
    const inLength = Math.hypot(current.x - prev.x, current.y - prev.y);
    const outLength = Math.hypot(next.x - current.x, next.y - current.y);
    const corner = Math.min(radius, inLength / 2, outLength / 2);
    if (corner < 0.5) {
      d += ` L ${round(current.x)} ${round(current.y)}`;
      continue;
    }
    const inDir = { x: (current.x - prev.x) / inLength, y: (current.y - prev.y) / inLength };
    const outDir = { x: (next.x - current.x) / outLength, y: (next.y - current.y) / outLength };
    const from = { x: current.x - inDir.x * corner, y: current.y - inDir.y * corner };
    const to = { x: current.x + outDir.x * corner, y: current.y + outDir.y * corner };
    d += ` L ${round(from.x)} ${round(from.y)} Q ${round(current.x)} ${round(current.y)} ${round(to.x)} ${round(to.y)}`;
  }
  const last = list[list.length - 1];
  d += ` L ${round(last.x)} ${round(last.y)}`;
  return d;
}

/** 估算文本宽度：CJK 约 1em，其余约 0.56em */
function estimateWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const char of text) width += char.charCodeAt(0) > 0x2e80 ? fontSize : fontSize * 0.56;
  return width;
}

/**
 * 按可用宽度裁剪文本。
 *
 * <p>优先用 {@code getComputedTextLength} 实测；容器尚未排版（返回 0）时退回按字符估算，
 * 这样首帧不会把整段文字误裁成「…」。</p>
 */
function truncateText(text: SvgText, value: string, maxWidth: number, fontSize: number): void {
  const dom = text.node as SVGTextElement;
  const measure = (): number => {
    const width = typeof dom.getComputedTextLength === "function" ? dom.getComputedTextLength() : 0;
    return width > 0 ? width : estimateWidth(dom.textContent ?? "", fontSize);
  };
  text.text(value);
  if (measure() <= maxWidth) return;
  let out = value;
  while (out.length > 1) {
    out = out.slice(0, -1);
    text.text(`${out}…`);
    if (measure() <= maxWidth) return;
  }
  text.text(`${out}…`);
}

/**
 * 注入引擎样式表（幂等，全局一份）。
 *
 * <p>所有颜色都走 koi 变量或 `color-mix`，不自带任何色值；阴影用 CSS `filter` 而不是
 * `<filter>` 元素，这样同一份样式在导出 PNG 时也能随克隆一起带走。</p>
 */
function ensureEngineStyle(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
.flow-svg-canvas{position:absolute;inset:0;display:block;width:100%;height:100%;overflow:hidden;touch-action:none;user-select:none;background:transparent;font-family:var(--flow-font,"PingFang SC","Microsoft YaHei",system-ui,sans-serif)}
.flow-svg-canvas:focus{outline:none}

/* ---------- 网格：点阵，随画布一起平移缩放 ---------- */
.flow-svg-grid-dot{fill:var(--border-default);opacity:.55}

/* ---------- 节点卡片 ---------- */
.flow-svg-node{cursor:grab}
.flow-svg-node.is-readonly{cursor:pointer}
.flow-svg-node.is-dragging{cursor:grabbing}

/* 卡体：类型色淡彩底 + 同色系细环；投影走 filter，明暗通用。
   color-mix 让同一套规则在明暗主题下都成立（--bg-container 跟随主题）。 */
.flow-svg-node-body{
  fill:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 7%,var(--bg-container));
  stroke:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 34%,var(--border-default));
  stroke-width:1.3;
  filter:drop-shadow(0 1px 1.5px color-mix(in srgb,var(--text-primary) 12%,transparent))
         drop-shadow(0 8px 16px color-mix(in srgb,var(--flow-accent,var(--brand-500)) 14%,transparent));
  transition:stroke .16s var(--ease-out,ease),stroke-width .16s var(--ease-out,ease),filter .16s var(--ease-out,ease);
}
.flow-svg-node:hover .flow-svg-node-body{
  stroke:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 62%,var(--border-default));
  filter:drop-shadow(0 2px 3px color-mix(in srgb,var(--text-primary) 14%,transparent))
         drop-shadow(0 10px 20px color-mix(in srgb,var(--flow-accent,var(--brand-500)) 22%,transparent));
}
.flow-svg-node.is-selected .flow-svg-node-body{
  fill:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 13%,var(--bg-container));
  stroke:var(--flow-accent,var(--brand-500));
  stroke-width:1.9;
  filter:drop-shadow(0 0 0.5px color-mix(in srgb,var(--flow-accent,var(--brand-500)) 70%,transparent))
         drop-shadow(0 8px 18px color-mix(in srgb,var(--flow-accent,var(--brand-500)) 30%,transparent));
}
/* 顶部一层柔和高光，做出「表面」的层次（不依赖具体颜色） */
.flow-svg-node-sheen{fill:url(#re-flow-svg-sheen);pointer-events:none}
/* 左缘类型色竖条，与 2.5D 卡片同款识别符号 */
.flow-svg-node-bar{fill:var(--flow-accent,var(--brand-500));opacity:.92}

.flow-svg-node-icon-tile{fill:var(--flow-accent,var(--brand-500));stroke:none}
.flow-svg-node-icon-sheen{fill:url(#re-flow-svg-tile);pointer-events:none}
.flow-svg-node-icon{fill:none;stroke:var(--text-inverse);stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.flow-svg-node-image{pointer-events:none}

.flow-svg-node-label{fill:var(--text-primary);font-size:13px;font-weight:600;letter-spacing:.1px}
.flow-svg-node-sub{fill:var(--text-tertiary);font-size:10.5px}
.flow-svg-node-state-text{fill:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 55%,var(--text-secondary));font-size:9.5px;font-family:var(--font-family-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-variant-numeric:tabular-nums}

/* 角标：类型色小胶囊（与卡片同色系，避免默认灰底显得脏） */
.flow-svg-node-badge-bg{
  fill:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 13%,var(--bg-container));
  stroke:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 30%,var(--border-subtle));
  stroke-width:.8;
}
.flow-svg-node-badge-text{fill:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 76%,var(--text-primary));font-size:9px;font-weight:600}

/* 状态环：待机空心 / 执行中虚线转圈 / 完成对勾 / 异常感叹号 */
.flow-svg-node-status{
  fill:var(--bg-container);
  stroke:color-mix(in srgb,var(--flow-accent,var(--brand-500)) 52%,var(--border-default));
  stroke-width:1.6;
}
.flow-svg-node.is-done .flow-svg-node-status{fill:var(--status-success);stroke:var(--status-success)}
.flow-svg-node.is-error .flow-svg-node-status{fill:var(--status-error);stroke:var(--status-error)}
.flow-svg-node.is-running .flow-svg-node-status{
  fill:none;stroke:var(--flow-accent,var(--brand-500));stroke-width:2;
  stroke-dasharray:4 3;stroke-linecap:round;
  animation:re-flow-svg-spin 1.4s linear infinite;
  transform-box:fill-box;transform-origin:center;
}
.flow-svg-node-status-mark{fill:none;stroke:var(--text-inverse);stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}

/* 执行中：卡片一道极淡的主色流光掠过 */
.flow-svg-node.is-running .flow-svg-node-sheen{animation:re-flow-svg-sheen 2.4s var(--ease-out,ease) infinite}

/* ---------- 端口 ---------- */
.flow-svg-port{fill:var(--bg-container);stroke:var(--flow-accent,var(--brand-500));stroke-width:2;opacity:0;transition:opacity .14s var(--ease-out,ease);cursor:crosshair}
/* 命中区只比可见圆略大：再大就会把短连线的中段一起吃掉，线选不中 */
.flow-svg-port-hit{fill:transparent;stroke:none;cursor:crosshair}
.flow-svg-node:hover .flow-svg-port,.flow-svg-port.is-hot{opacity:1}

/* ---------- 连线 ---------- */
.flow-svg-edge{cursor:pointer}
.flow-svg-edge-path{
  fill:none;
  stroke:var(--status-success);
  stroke-width:1.8;
  stroke-linecap:round;
  stroke-linejoin:round;
  transition:opacity .18s var(--ease-out,ease),stroke-width .18s var(--ease-out,ease);
}
.flow-svg-edge-hit{fill:none;stroke:transparent;stroke-width:14;pointer-events:stroke}
.flow-svg-edge-arrow{fill:var(--status-success);pointer-events:none}
.flow-svg-edge-label-bg{fill:var(--bg-container);stroke:var(--border-subtle);stroke-width:.8;pointer-events:none}
.flow-svg-edge-label{fill:var(--text-secondary);font-size:11px;pointer-events:none}

.flow-svg-edge.is-exception .flow-svg-edge-path{stroke:var(--status-error)}
.flow-svg-edge.is-exception .flow-svg-edge-arrow{fill:var(--status-error)}
.flow-svg-edge.is-condition .flow-svg-edge-path{stroke:var(--brand-500)}
.flow-svg-edge.is-condition .flow-svg-edge-arrow{fill:var(--brand-500)}
.flow-svg-edge.is-else .flow-svg-edge-path{stroke:var(--text-tertiary)}
.flow-svg-edge.is-else .flow-svg-edge-arrow{fill:var(--text-tertiary)}
.flow-svg-edge.is-dashed .flow-svg-edge-path{stroke-dasharray:6 5}
.flow-svg-edge:hover .flow-svg-edge-path{stroke-width:2.2}
.flow-svg-edge.is-selected .flow-svg-edge-path{
  stroke-width:2.4;
  filter:drop-shadow(0 0 3px color-mix(in srgb,var(--brand-500) 45%,transparent));
}
.flow-svg-edge.is-active .flow-svg-edge-path{
  stroke:var(--brand-500);
  stroke-width:2.3;
  stroke-dasharray:8 5;
  filter:drop-shadow(0 0 4px color-mix(in srgb,var(--brand-500) 50%,transparent));
  animation:re-flow-svg-dash .62s linear infinite;
}
.flow-svg-edge.is-active .flow-svg-edge-arrow{fill:var(--brand-500)}
.flow-svg-edge.is-upstream .flow-svg-edge-path{stroke:var(--brand-500);stroke-width:2.2}
.flow-svg-edge.is-upstream .flow-svg-edge-arrow{fill:var(--brand-500)}
.flow-svg-edge.is-downstream .flow-svg-edge-path{stroke:var(--status-success);stroke-width:2.2}
.flow-svg-edge.is-downstream .flow-svg-edge-arrow{fill:var(--status-success)}
.flow-svg-edge.is-muted .flow-svg-edge-path{opacity:.28}
.flow-svg-edge.is-muted .flow-svg-edge-arrow{opacity:.28}
.flow-svg-edge.is-muted .flow-svg-edge-label-bg,
.flow-svg-edge.is-muted .flow-svg-edge-label{opacity:.28}

.flow-svg-courier{fill:var(--status-warning);stroke:var(--bg-container);stroke-width:1;pointer-events:none}

/* ---------- 连线拖拽预览 ---------- */
.flow-svg-preview{fill:none;stroke:var(--brand-500);stroke-width:2;stroke-dasharray:6 5;stroke-linecap:round;pointer-events:none;filter:drop-shadow(0 0 3px color-mix(in srgb,var(--brand-500) 40%,transparent))}
.flow-svg-preview-dot{fill:var(--brand-500);stroke:var(--bg-container);stroke-width:1.5;pointer-events:none}

/* ---------- 框选 ---------- */
.flow-svg-marquee{position:absolute;z-index:3;display:none;border:1px solid var(--brand-500);background:color-mix(in srgb,var(--brand-500) 10%,transparent);border-radius:4px;pointer-events:none}

@keyframes re-flow-svg-dash{to{stroke-dashoffset:-13}}
@keyframes re-flow-svg-spin{to{transform:rotate(360deg)}}
@keyframes re-flow-svg-sheen{from{transform:translateX(-120%)}to{transform:translateX(120%)}}
@media (prefers-reduced-motion:reduce){
  .flow-svg-edge.is-active .flow-svg-edge-path{animation:none}
  .flow-svg-node.is-running .flow-svg-node-status{animation:none}
  .flow-svg-node.is-running .flow-svg-node-sheen{animation:none}
}
`;
  document.head.appendChild(style);
}

/**
 * ReFlowGraph 的 SVG.js 内核。
 *
 * 实现 `FlowGraphEngine` 全部能力；宿主不感知渲染细节。
 */
export class FlowGraphEngineSvg implements FlowGraphEngine {
  readonly graph: FlowEngineGraph;

  private readonly options: FlowEngineOptions;
  private readonly container: HTMLElement;
  private readonly handlers: FlowEngineHandlers;
  private readonly root: SvgRoot;
  private readonly viewport: SvgGroup;
  private readonly gridLayer: SvgGroup;
  private readonly edgeLayer: SvgGroup;
  private readonly nodeLayer: SvgGroup;
  private readonly fxLayer: SvgGroup;
  private readonly minimap?: HTMLCanvasElement;
  private readonly selectionRect = document.createElement("div");

  private readonly nodes = new Map<string, FlowNode>();
  private readonly edges = new Map<string, FlowEdge>();
  private readonly visuals = new Map<string, NodeVisual>();
  private readonly nodeViews = new Map<string, NodeView>();
  private readonly edgeViews = new Map<string, EdgeView>();
  private readonly selected = new Set<string>();
  private readonly listeners = new Map<string, Set<FlowEngineHandler>>();
  private readonly history: Snapshot[] = [];
  private readonly future: Snapshot[] = [];
  private readonly activeEdges = new Set<string>();
  private readonly nodeTypes: FlowNodeTypeDef[];
  private readonly diamondTypes: readonly string[];

  private clipboard?: Snapshot;
  private traced: { up: Set<string>; down: Set<string> } = { up: new Set(), down: new Set() };
  private traceEnabled = false;
  private squirrelAnimation = false;
  private readonlyMode = false;
  private historyDisabled = false;
  private batchDepth = 0;
  private batchStart?: Snapshot;
  private batchHistoryDisabled = false;
  private gridVisible: boolean;
  private gridRect?: SvgRect;

  private pan = { x: 0, y: 0 };
  private scale = 1;
  private dragging?: DragState;
  private preview?: SvgPath;
  private previewDot?: SvgCircle;
  private pointerId?: number;
  private detachDrag?: () => void;
  private lastMoveEvent?: PointerEvent;
  private pendingInitialFit = true;
  private resizeObserver?: ResizeObserver;
  private disposed = false;

  private readonly interaction = { panning: true, zoom: true, wheelZoomRequiresModifier: true, nodeDraggable: true };

  constructor(options: FlowEngineOptions) {
    ensureEngineStyle();
    this.options = options;
    this.container = options.container;
    this.handlers = options.handlers ?? {};
    this.nodeTypes = options.nodeTypes ?? [];
    this.diamondTypes = options.diamondTypes ?? DEFAULT_DIAMOND_TYPES;
    this.readonlyMode = !!options.readonly;
    this.traceEnabled = !!options.traceOnSelect;
    this.squirrelAnimation = options.squirrelAnimation ?? false;
    this.gridVisible = options.grid !== false;
    this.interaction.panning = options.panning !== false;
    this.interaction.zoom = options.zoom !== false;
    this.interaction.wheelZoomRequiresModifier = options.wheelZoomRequiresModifier !== false;
    this.interaction.nodeDraggable = options.nodeDraggable !== false;

    this.root = SVG().addTo(this.container).addClass("flow-svg-canvas").attr({ tabindex: "0", "aria-label": "流程图画布" });
    const rootNode = this.root.node;
    rootNode.style.position = "absolute";
    rootNode.style.inset = "0";
    rootNode.style.width = "100%";
    rootNode.style.height = "100%";

    this.buildDefs();
    this.gridLayer = this.root.group().addClass("flow-svg-grid");
    this.edgeLayer = this.root.group().addClass("flow-svg-edges");
    this.nodeLayer = this.root.group().addClass("flow-svg-nodes");
    this.fxLayer = this.root.group().addClass("flow-svg-fx");
    this.viewport = this.root.group().addClass("flow-svg-viewport");
    // 层序：网格在最底，其后是连线、节点、特效层
    this.viewport.add(this.gridLayer);
    this.viewport.add(this.edgeLayer);
    this.viewport.add(this.nodeLayer);
    this.viewport.add(this.fxLayer);

    this.selectionRect.className = "flow-svg-marquee";
    this.container.appendChild(this.selectionRect);

    if (options.minimapContainer) {
      this.minimap = document.createElement("canvas");
      this.minimap.className = "flow-svg-minimap";
      this.minimap.width = 360;
      this.minimap.height = 220;
      Object.assign(this.minimap.style, { display: "block", width: "180px", height: "110px", cursor: "pointer" });
      options.minimapContainer.appendChild(this.minimap);
      this.minimap.addEventListener("click", this.onMinimapClick);
    }

    this.graph = {
      on: (name, handler) => {
        this.addListeners(name, handler);
        return this.graph;
      },
      off: (name, handler) => {
        if (name == null) this.listeners.clear();
        else this.removeListeners(name, handler);
        return this.graph;
      },
      showGrid: () => { this.gridVisible = true; this.syncGrid(); return this.graph; },
      hideGrid: () => { this.gridVisible = false; this.syncGrid(); return this.graph; },
      disableHistory: () => { this.historyDisabled = true; return this.graph; },
      enableHistory: () => { this.historyDisabled = false; return this.graph; },
      cleanHistory: () => { this.history.length = 0; this.future.length = 0; this.emitHistory(); return this.graph; },
    };

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.applyViewport();
    this.handlers.onReady?.(this);
  }

  // ------------------------------------------------------------
  // 基础设施
  // ------------------------------------------------------------

  /**
   * 定义共享渐变与点阵图案。
   *
   * <p>卡片高光、图标磁贴高光与网格点阵都放在 defs 里，全部引用 koi 令牌，
   * 因此一份样式在明暗主题下都成立。</p>
   */
  private buildDefs(): void {
    const defs = this.root.defs().node;

    // 卡片顶部柔光（白 → 透明），给平面卡一张「表面」
    const sheen = document.createElementNS(SVG_NS, "linearGradient");
    sheen.setAttribute("id", "re-flow-svg-sheen");
    sheen.setAttribute("x1", "0");
    sheen.setAttribute("y1", "0");
    sheen.setAttribute("x2", "0");
    sheen.setAttribute("y2", "1");
    [
      { offset: "0", color: "var(--text-inverse)", opacity: "0.22" },
      { offset: "0.5", color: "var(--text-inverse)", opacity: "0.04" },
      { offset: "1", color: "var(--text-inverse)", opacity: "0" },
    ].forEach((stop) => {
      const el = document.createElementNS(SVG_NS, "stop");
      el.setAttribute("offset", stop.offset);
      el.setAttribute("stop-color", stop.color);
      el.setAttribute("stop-opacity", stop.opacity);
      sheen.appendChild(el);
    });
    defs.appendChild(sheen);

    // 图标磁贴高光：只做白色柔光，磁贴底色由节点自己的 --flow-accent 决定。
    // 共享 gradient 无法读到节点上的 --flow-accent（defs 里继承根节点变量），
    // 因此底色不进 gradient，避免所有磁贴被染成同一个品牌色。
    const tile = document.createElementNS(SVG_NS, "linearGradient");
    tile.setAttribute("id", "re-flow-svg-tile");
    tile.setAttribute("x1", "0");
    tile.setAttribute("y1", "0");
    tile.setAttribute("x2", "0.35");
    tile.setAttribute("y2", "1");
    [
      { offset: "0", opacity: "0.24" },
      { offset: "0.55", opacity: "0.04" },
      { offset: "1", opacity: "0" },
    ].forEach((stop) => {
      const el = document.createElementNS(SVG_NS, "stop");
      el.setAttribute("offset", stop.offset);
      el.setAttribute("stop-color", "var(--text-inverse)");
      el.setAttribute("stop-opacity", stop.opacity);
      tile.appendChild(el);
    });
    defs.appendChild(tile);

    // 点阵网格
    const pattern = document.createElementNS(SVG_NS, "pattern");
    pattern.setAttribute("id", "re-flow-svg-grid");
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", "20");
    pattern.setAttribute("height", "20");
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("class", "flow-svg-grid-dot");
    dot.setAttribute("cx", "1");
    dot.setAttribute("cy", "1");
    dot.setAttribute("r", "1.1");
    pattern.appendChild(dot);
    defs.appendChild(pattern);
  }

  private syncGrid(): void {
    if (!this.gridRect) {
      this.gridRect = this.gridLayer.rect(1, 1).attr({ fill: "url(#re-flow-svg-grid)", stroke: "none" });
    }
    this.gridRect.attr({ x: -8000, y: -8000, width: 16000, height: 16000 });
    this.gridRect.attr("display", this.gridVisible ? "" : "none");
  }

  private resize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.root.attr({ width, height });
    this.fitInitialView();
    this.drawMinimap();
  }

  private applyViewport(): void {
    this.viewport.attr("transform", `translate(${round(this.pan.x)} ${round(this.pan.y)}) scale(${this.scale})`);
  }

  /** 首屏把相机对准全图；只在首次灌图（含切换内核后重建）执行一次 */
  private fitInitialView(): void {
    if (!this.pendingInitialFit || !this.nodes.size) return;
    if (this.container.clientWidth <= 0 || this.container.clientHeight <= 0) return;
    this.pendingInitialFit = false;
    this.fit();
  }

  private addListeners(name: string, handler: FlowEngineHandler): void {
    name.split(",").map((part) => part.trim()).filter(Boolean).forEach((eventName) => {
      const set = this.listeners.get(eventName) ?? new Set<FlowEngineHandler>();
      set.add(handler);
      this.listeners.set(eventName, set);
    });
  }

  private removeListeners(name: string, handler?: FlowEngineHandler): void {
    name.split(",").map((part) => part.trim()).filter(Boolean).forEach((eventName) => {
      if (!handler) {
        this.listeners.delete(eventName);
        return;
      }
      const set = this.listeners.get(eventName);
      set?.delete(handler);
      if (!set?.size) this.listeners.delete(eventName);
    });
  }

  private emit(name: string, ...args: unknown[]): void {
    this.listeners.get(name)?.forEach((handler) => handler(...args));
  }

  private emitChange(): void {
    const data = this.getData();
    this.handlers.onChange?.(data);
    this.emit("cell:changed", { data });
    this.drawMinimap();
  }

  private emitHistory(): void {
    const state = { canUndo: this.canUndo(), canRedo: this.canRedo() };
    this.handlers.onHistoryChange?.(state);
    this.emit("history:change", { undos: this.history.length, redos: this.future.length, undoAble: state.canUndo, redoAble: state.canRedo });
  }

  private emitSelection(): void {
    const ids = [...this.selected];
    const selected = ids.map((id) => this.nodes.get(id) ?? this.edges.get(id)).filter(Boolean);
    let value: FlowSelection = null;
    if (ids.length === 1 && this.nodes.has(ids[0])) value = { kind: "node", node: copy(this.nodes.get(ids[0])!) };
    if (ids.length === 1 && this.edges.has(ids[0])) value = { kind: "edge", edge: copy(this.edges.get(ids[0])!) };
    this.handlers.onSelect?.(value);
    this.emit("selection:changed", { selected });
    this.refreshTrace();
    // 追踪高亮是连线级类名，必须重绘连线；选中态本身始终要刷新
    if (this.traceEnabled) this.rebuildEdges();
    this.refreshSelection();
  }

  // ------------------------------------------------------------
  // 数据
  // ------------------------------------------------------------

  setData(data: FlowGraphData): void {
    const wasHistoryDisabled = this.historyDisabled;
    this.historyDisabled = true;
    this.releasePointer();
    this.nodes.clear();
    this.edges.clear();
    this.visuals.clear();
    this.selected.clear();
    (data.nodes ?? []).forEach((node) => {
      const value = { ...copy(node), x: node.x ?? 0, y: node.y ?? 0, data: copy(node.data ?? {}) };
      this.nodes.set(value.id, value);
      this.visuals.set(value.id, this.defaultVisual(value));
    });
    (data.edges ?? []).forEach((edge) => this.edges.set(edge.id, copy(edge)));
    this.activeEdges.forEach((id) => { if (!this.edges.has(id)) this.activeEdges.delete(id); });
    this.history.length = 0;
    this.future.length = 0;
    this.historyDisabled = wasHistoryDisabled;
    this.rebuildAll();
    this.fitInitialView();
    this.emitSelection();
    this.emitChange();
    this.emitHistory();
  }

  getData(): FlowGraphData {
    return { nodes: [...this.nodes.values()].map(copy), edges: [...this.edges.values()].map(copy) };
  }

  addNode(type: string, x?: number, y?: number): FlowNode | null {
    if (this.readonlyMode) return null;
    const def = this.resolveType(type);
    const diamond = isDiamondType(type, this.diamondTypes);
    const width = diamond ? DIAMOND_SIZE : NODE_WIDTH;
    const height = diamond ? DIAMOND_SIZE : NODE_HEIGHT;
    const same = [...this.nodes.values()].filter((node) => node.type === type).length;
    const center = x == null || y == null ? this.findOpenSpot(width, height) : { x, y };
    const node: FlowNode = {
      id: makeId("node"),
      type,
      label: same ? `${def.label} ${same + 1}` : def.label,
      x: Math.round(center.x - width / 2),
      y: Math.round(center.y - height / 2),
      data: {},
    };
    const before = this.captureSnapshot();
    this.nodes.set(node.id, node);
    // 必须先建视觉记录：rebuildNode / 小地图 / 连线取尺寸都要读它
    this.visuals.set(node.id, this.defaultVisual(node));
    this.rebuildNode(node.id);
    this.rebuildEdges();
    this.record(before);
    this.emit("cell:added", { cell: copy(node) });
    this.emitChange();
    this.setSelection([node.id]);
    return copy(node);
  }

  addEdge(patch: FlowEdgeCreatePatch): FlowEdge | null {
    if (this.readonlyMode || patch.from === patch.to) return null;
    const from = this.nodes.get(patch.from);
    const to = this.nodes.get(patch.to);
    if (!from || !to) return null;
    const ports = this.resolvePorts(from, to, patch.fromPort, patch.toPort);
    if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) return null;
    if (this.options.canConnect && !this.options.canConnect({ from: copy(from), to: copy(to), fromPort: ports.fromPort, toPort: ports.toPort })) return null;
    const id = patch.id ?? makeId("edge");
    if (this.edges.has(id)) return null;
    const before = this.captureSnapshot();
    const edge: FlowEdge = {
      id,
      from: patch.from,
      to: patch.to,
      fromPort: ports.fromPort,
      toPort: ports.toPort,
      kind: patch.kind ?? "normal",
      label: patch.label ?? "",
      transfer: patch.transfer !== false,
      data: copy(patch.data ?? {}),
    };
    this.edges.set(id, edge);
    this.rebuildEdges();
    this.record(before);
    this.emit("cell:added", { cell: copy(edge) });
    this.emitChange();
    return copy(edge);
  }

  batchUpdate(_name: string, fn: () => void): void {
    if (this.batchDepth === 0) {
      this.batchStart = this.captureSnapshot();
      this.batchHistoryDisabled = this.historyDisabled;
      this.historyDisabled = true;
    }
    this.batchDepth += 1;
    try {
      fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0) {
        const start = this.batchStart;
        this.batchStart = undefined;
        this.historyDisabled = this.batchHistoryDisabled;
        if (start) this.record(start);
      }
    }
  }

  toLocalPoint(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.root.node.getBoundingClientRect();
    return { x: (clientX - rect.left - this.pan.x) / this.scale, y: (clientY - rect.top - this.pan.y) / this.scale };
  }

  updateNode(id: string, patch: FlowNodeUpdatePatch): void {
    const node = this.nodes.get(id);
    const visual = this.visuals.get(id);
    if (!node || !visual) return;
    const before = this.captureSnapshot();
    if (patch.label != null) node.label = patch.label;
    if (patch.data) node.data = copy(patch.data);
    if (patch.color) visual.color = patch.color;
    if (patch.iconPath) visual.icon = patch.iconPath;
    if (patch.image != null) visual.image = patch.image;
    if (patch.strokeColor != null) visual.strokeColor = patch.strokeColor;
    if (patch.strokeWidth != null) visual.strokeWidth = patch.strokeWidth;
    if (patch.stateText != null) visual.stateText = patch.stateText;
    if (patch.looping != null) visual.looping = patch.looping;
    this.rebuildNode(id);
    this.rebuildEdges();
    this.record(before);
    this.emit("cell:changed", { cell: copy(node) });
    this.emitChange();
  }

  updateEdge(id: string, patch: FlowEdgeUpdatePatch): void {
    const edge = this.edges.get(id);
    if (!edge) return;
    const nextFrom = patch.from ?? edge.from;
    const nextTo = patch.to ?? edge.to;
    const from = this.nodes.get(nextFrom);
    const to = this.nodes.get(nextTo);
    if (!from || !to || nextFrom === nextTo) return;
    let fromPort = edge.fromPort;
    let toPort = edge.toPort;
    if (patch.from != null || patch.to != null || patch.fromPort != null || patch.toPort != null) {
      const ports = this.resolvePorts(from, to, patch.fromPort ?? fromPort, patch.toPort ?? toPort);
      if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) return;
      fromPort = ports.fromPort;
      toPort = ports.toPort;
    }
    const before = this.captureSnapshot();
    if (patch.kind != null) edge.kind = patch.kind;
    if (patch.label != null) edge.label = patch.label;
    if (patch.transfer != null) edge.transfer = patch.transfer;
    if (patch.data) edge.data = copy(patch.data);
    edge.from = nextFrom;
    edge.to = nextTo;
    edge.fromPort = fromPort;
    edge.toPort = toPort;
    this.rebuildEdges();
    this.record(before);
    this.emit("edge:changed", { edge: copy(edge) });
    this.emit("cell:changed", { cell: copy(edge) });
    this.emitChange();
  }

  setEdgeActive(id: string | null, active = false): void {
    if (id == null) {
      if (!this.activeEdges.size) return;
      this.activeEdges.clear();
      this.edgeViews.forEach((view, edgeId) => {
        view.group.removeClass("is-active");
        this.syncCourier(edgeId, view);
      });
      return;
    }
    if (!this.edges.has(id) || this.activeEdges.has(id) === active) return;
    if (active) this.activeEdges.add(id);
    else this.activeEdges.delete(id);
    const view = this.edgeViews.get(id);
    if (!view) return;
    if (active) view.group.addClass("is-active");
    else view.group.removeClass("is-active");
    this.syncCourier(id, view);
  }

  setSquirrelAnimation(enabled: boolean): void {
    if (this.squirrelAnimation === enabled) return;
    this.squirrelAnimation = enabled;
    this.edgeViews.forEach((view, id) => this.syncCourier(id, view));
  }

  setTraceEnabled(enabled: boolean): void {
    this.traceEnabled = enabled;
    this.refreshTrace();
    this.rebuildEdges();
  }

  applyInteraction(patch: FlowInteractionPatch): void {
    if (patch.panning != null) {
      this.interaction.panning = patch.panning;
      if (!patch.panning && this.dragging?.kind === "pan") this.cancelDrag();
    }
    if (patch.zoom != null) this.interaction.zoom = patch.zoom;
    if (patch.wheelZoomRequiresModifier != null) this.interaction.wheelZoomRequiresModifier = patch.wheelZoomRequiresModifier;
    if (patch.nodeDraggable != null) {
      this.interaction.nodeDraggable = patch.nodeDraggable;
      if (!patch.nodeDraggable && this.dragging?.kind === "node") this.cancelDrag();
    }
  }

  setReadonly(readonly: boolean): void {
    if (this.readonlyMode === readonly) return;
    this.readonlyMode = readonly;
    if (readonly && (this.dragging?.kind === "node" || this.dragging?.kind === "connect" || this.dragging?.kind === "select")) this.cancelDrag();
    this.nodeViews.forEach((view) => {
      if (readonly) view.group.addClass("is-readonly");
      else view.group.removeClass("is-readonly");
    });
  }

  // ------------------------------------------------------------
  // 渲染
  // ------------------------------------------------------------

  private resolveType(type?: string): FlowNodeTypeDef {
    return this.nodeTypes.find((item) => item.type === type) ?? { type: type ?? "default", label: type ?? "节点" };
  }

  private defaultVisual(node: FlowNode): NodeVisual {
    const def = this.resolveType(node.type);
    const diamond = isDiamondType(node.type, this.diamondTypes);
    const presentation = (node.data?.presentation ?? {}) as { summary?: string; badges?: string[] };
    return {
      width: diamond ? DIAMOND_SIZE : NODE_WIDTH,
      height: diamond ? DIAMOND_SIZE : NODE_HEIGHT,
      diamond,
      color: def.color ?? DEFAULT_NODE_COLOR,
      icon: def.path ?? resolveFlowIcon(node.type),
      image: def.image ?? "",
      typeLabel: def.label,
      strokeColor: "",
      strokeWidth: 1.5,
      stateText: "",
      looping: false,
      summary: presentation.summary ?? "",
      badges: Array.isArray(presentation.badges) ? [...presentation.badges] : [],
    };
  }

  /**
   * 整图重绘。
   *
   * <p>不重建视觉缓存：节点的颜色/图标/状态描边属于运行态（回放、校验），
   * 只有 `setData` 换图时才由调用方按新数据重新生成；这里只给新出现、尚无视觉记录的
   * 节点补一份缺省值，并清掉已删除节点的残留。</p>
   */
  private rebuildAll(): void {
    this.nodeLayer.clear();
    this.edgeLayer.clear();
    this.nodeViews.clear();
    this.edgeViews.clear();
    const alive = new Set(this.nodes.keys());
    [...this.visuals.keys()].forEach((id) => { if (!alive.has(id)) this.visuals.delete(id); });
    this.nodes.forEach((node) => {
      if (!this.visuals.has(node.id)) this.visuals.set(node.id, this.defaultVisual(node));
    });
    this.syncGrid();
    this.nodes.forEach((node) => this.rebuildNode(node.id));
    this.rebuildEdges();
    this.drawMinimap();
  }

  private statusKindOf(visual: NodeVisual): "error" | "done" | "running" | "idle" {
    const raw = visual.strokeColor.toLowerCase();
    if (raw) return /error|danger|alarm|fail|red|p0|p1/.test(raw) ? "error" : "done";
    return visual.looping ? "running" : "idle";
  }

  private rebuildNode(id: string): void {
    const node = this.nodes.get(id);
    const visual = this.visuals.get(id);
    if (!node || !visual) return;
    this.nodeViews.get(id)?.group.remove();
    const width = visual.width;
    const height = visual.height + (visual.stateText ? STATE_TEXT_HEIGHT : 0);
    const status = this.statusKindOf(visual);

    const group = this.nodeLayer.group().addClass("flow-svg-node").addClass(`is-${status}`);
    group.attr({ "data-kind": "node", "data-node-id": id, transform: `translate(${round(node.x)} ${round(node.y)})` });
    if (visual.diamond) group.attr("data-diamond", "true");
    group.node.style.setProperty("--flow-accent", visual.color || DEFAULT_NODE_COLOR);
    if (this.selected.has(id)) group.addClass("is-selected");
    if (this.readonlyMode) group.addClass("is-readonly");

    let body: SvgRect | SvgPolygon;
    if (visual.diamond) {
      body = group
        .polygon([width / 2, 0, width, height / 2, width / 2, height, 0, height / 2])
        .addClass("flow-svg-node-body")
        .attr({ "stroke-linejoin": "round" });
    } else {
      body = group.rect(width, height).addClass("flow-svg-node-body").radius(CARD_RADIUS);
      // 顶部柔光 + 左缘类型色竖条：卡片有「层次」和类型识别色
      group.rect(width - 2, height - 2).addClass("flow-svg-node-sheen").radius(CARD_RADIUS - 1).move(1, 1);
      group.rect(3.5, height - 12).addClass("flow-svg-node-bar").radius(1.75).move(1, 6);
    }
    if (visual.strokeColor) {
      body.node.style.setProperty("stroke", visual.strokeColor);
      body.node.style.setProperty("stroke-width", String(Math.max(1, visual.strokeWidth)));
    }

    if (visual.diamond) {
      const label = group
        .text("")
        .addClass("flow-svg-node-label")
        .attr({ x: width / 2, y: height / 2 - 6, "text-anchor": "middle", "dominant-baseline": "middle" });
      truncateText(label, node.label, width * 0.78, 12.5);
      if (visual.typeLabel && visual.typeLabel !== node.label) {
        const sub = group
          .text("")
          .addClass("flow-svg-node-sub")
          .attr({ x: width / 2, y: height / 2 + 12, "text-anchor": "middle", "dominant-baseline": "middle" });
        truncateText(sub, visual.typeLabel, width * 0.68, 10.5);
      }
    } else {
      // 图标磁贴：类型色实底 + 柔和高光 + 白色描边图标（有图片时用 <image> 覆盖）
      group.rect(TILE_SIZE, TILE_SIZE).addClass("flow-svg-node-icon-tile").radius(9).move(TILE_LEFT, (height - TILE_SIZE) / 2);
      group.rect(TILE_SIZE, TILE_SIZE).addClass("flow-svg-node-icon-sheen").radius(9).move(TILE_LEFT, (height - TILE_SIZE) / 2);
      if (visual.image) {
        group
          .image(visual.image)
          .addClass("flow-svg-node-image")
          .size(20, 20)
          .move(TILE_LEFT + 5, (height - 20) / 2)
          .attr({ preserveAspectRatio: "xMidYMid meet" });
      } else {
        const icon = group
          .group()
          .addClass("flow-svg-node-icon")
          .attr({ transform: `translate(${TILE_LEFT + 7} ${(height - 16) / 2}) scale(0.667)` });
        icon.path(visual.icon || resolveFlowIcon(node.type));
      }

      const twoLine = !!visual.stateText || !!(visual.summary || (visual.typeLabel !== node.label ? visual.typeLabel : ""));
      const labelY = twoLine ? height / 2 - 8 : height / 2;
      const label = group
        .text("")
        .addClass("flow-svg-node-label")
        .attr({ x: TEXT_LEFT, y: labelY, "dominant-baseline": "middle" });
      truncateText(label, node.label, width - TEXT_LEFT - 40, 13);
      const subline = visual.stateText
        ? ""
        : (visual.summary || (visual.typeLabel !== node.label ? visual.typeLabel : ""));
      if (subline) {
        const sub = group
          .text("")
          .addClass("flow-svg-node-sub")
          .attr({ x: TEXT_LEFT, y: height / 2 + 10, "dominant-baseline": "middle" });
        truncateText(sub, subline, width - TEXT_LEFT - 40, 10.5);
      }
      if (visual.stateText) {
        group
          .rect(Math.min(width - 24, estimateWidth(visual.stateText, 9.5) + 12), 15)
          .addClass("flow-svg-node-badge-bg")
          .radius(5)
          .move(12, height - 19);
        const stateText = group
          .text("")
          .addClass("flow-svg-node-state-text")
          .attr({ x: 18, y: height - 11.5, "dominant-baseline": "middle" });
        truncateText(stateText, visual.stateText, width - 40, 9.5);
      } else if (visual.badges.length) {
        // 角标画在卡片右下，最多两个
        let cursorX = width - 12;
        visual.badges.slice(0, 2).reverse().forEach((badge) => {
          const text = String(badge);
          const badgeWidth = Math.min(72, estimateWidth(text, 9) + 10);
          group.rect(badgeWidth, 15).addClass("flow-svg-node-badge-bg").radius(5).move(cursorX - badgeWidth, height - 19);
          const el = group
            .text("")
            .addClass("flow-svg-node-badge-text")
            .attr({ x: cursorX - badgeWidth / 2, y: height - 11.5, "text-anchor": "middle", "dominant-baseline": "middle" });
          truncateText(el, text, badgeWidth - 8, 9);
          cursorX -= badgeWidth + 4;
        });
      }

      // 状态环：待执行空心、执行中虚线转圈、完成对勾、异常感叹号
      group.circle(STATUS_RADIUS * 2).addClass("flow-svg-node-status").center(width - 18, 18);
      if (status === "done") {
        group
          .path(`M ${width - 21.6} 18 l 2.3 2.5 l 4.1 -4.8`)
          .addClass("flow-svg-node-status-mark");
      } else if (status === "error") {
        group.path(`M ${width - 18} 14.6 v 4 M ${width - 18} 21.4 v 0.2`).addClass("flow-svg-node-status-mark");
      }
    }

    // 端口：可见圆 + 透明命中圆（hover 才显形，命中区始终在）
    // 命中圆直径 14px（可见圆 9px）：再大就会把短连线的中段一起吃掉，线点不中。
    const ports = visual.diamond ? ["top", "right", "bottom"] : ["top", "right", "bottom", "left"];
    ports.forEach((port) => {
      const point = this.portLocalPoint(port, width, height);
      const hit = group.circle(14).addClass("flow-svg-port-hit").center(point.x, point.y);
      hit.attr({ "data-kind": "port", "data-node-id": id, "data-port": port });
      const dot = group.circle(9).addClass("flow-svg-port").center(point.x, point.y);
      dot.attr({ "data-kind": "port", "data-node-id": id, "data-port": port });
    });

    this.nodeViews.set(id, { group, body });
  }

  private portLocalPoint(port: string, width: number, height: number): { x: number; y: number } {
    if (port === "top") return { x: width / 2, y: 0 };
    if (port === "right") return { x: width, y: height / 2 };
    if (port === "left") return { x: 0, y: height / 2 };
    return { x: width / 2, y: height };
  }

  private portPosition(nodeId: string, port: string): { x: number; y: number } | null {
    const node = this.nodes.get(nodeId);
    const visual = this.visuals.get(nodeId);
    if (!node || !visual) return null;
    const height = visual.height + (visual.stateText ? STATE_TEXT_HEIGHT : 0);
    const local = this.portLocalPoint(port, visual.width, height);
    return { x: node.x + local.x, y: node.y + local.y };
  }

  private resolvePorts(
    from: FlowNode,
    to: FlowNode,
    fromPort?: string | null,
    toPort?: string | null,
  ): { fromPort: string; toPort: string } {
    const fromVisual = this.visuals.get(from.id);
    const toVisual = this.visuals.get(to.id);
    return pickFlowPorts({ x: from.x, y: from.y }, { x: to.x, y: to.y }, fromPort, toPort, {
      fromType: from.type,
      toType: to.type,
      diamondTypes: this.diamondTypes,
      fromSize: fromVisual ? { width: fromVisual.width, height: fromVisual.height } : undefined,
      toSize: toVisual ? { width: toVisual.width, height: toVisual.height } : undefined,
    });
  }

  private rebuildEdges(): void {
    this.edgeLayer.clear();
    this.edgeViews.clear();
    const trace = this.traceEnabled ? this.traced : { up: new Set<string>(), down: new Set<string>() };
    const hasTrace = trace.up.size > 0 || trace.down.size > 0;
    this.edges.forEach((edge) => {
      const from = this.nodes.get(edge.from);
      const to = this.nodes.get(edge.to);
      if (!from || !to) return;
      const ports = this.resolvePorts(from, to, edge.fromPort, edge.toPort);
      const start = this.portPosition(edge.from, ports.fromPort);
      const end = this.portPosition(edge.to, ports.toPort);
      if (!start || !end) return;
      const horizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
      const mid = horizontal ? (start.x + end.x) / 2 : (start.y + end.y) / 2;
      const points = horizontal
        ? [start, { x: mid, y: start.y }, { x: mid, y: end.y }, end]
        : [start, { x: start.x, y: mid }, { x: end.x, y: mid }, end];
      const list = dedupePoints(points);
      const pathId = `re-flow-svg-edge-${String(edge.id).replace(/[^A-Za-z0-9_-]/g, "_")}`;

      const group = this.edgeLayer.group().addClass("flow-svg-edge").addClass(`is-${edge.kind ?? "normal"}`);
      group.attr({ "data-kind": "edge", "data-edge-id": edge.id });
      if (edge.transfer === false) group.addClass("is-dashed");
      if (this.activeEdges.has(edge.id)) group.addClass("is-active");
      if (this.selected.has(edge.id)) group.addClass("is-selected");
      if (hasTrace) {
        if (trace.up.has(edge.id)) group.addClass("is-upstream");
        else if (trace.down.has(edge.id)) group.addClass("is-downstream");
        else group.addClass("is-muted");
      }

      // 命中层（14px 宽带，压在视觉线下面）
      group.path(roundedPath(list)).addClass("flow-svg-edge-hit");

      // 箭头先画、连线后画：箭头位于末端，画在线上会抢掉线的命中区
      const tail = list[Math.max(0, list.length - 2)];
      const head = list[list.length - 1];
      const dx = head.x - tail.x;
      const dy = head.y - tail.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      const size = 9;
      const half = 3.6;
      const backX = head.x - ux * size;
      const backY = head.y - uy * size;
      group
        .polygon([head.x, head.y, backX + uy * half, backY - ux * half, backX - uy * half, backY + ux * half])
        .addClass("flow-svg-edge-arrow")
        .attr({ "stroke-linejoin": "round" });

      const path = group.path(roundedPath(list)).addClass("flow-svg-edge-path").id(pathId);

      let labelBg: SvgRect | undefined;
      let label: SvgText | undefined;
      if (edge.label) {
        const midPoint = list.length >= 4
          ? { x: (list[1].x + list[2].x) / 2, y: (list[1].y + list[2].y) / 2 }
          : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
        const labelWidth = Math.min(160, estimateWidth(edge.label, 11) + 14);
        labelBg = group.rect(labelWidth, 18).addClass("flow-svg-edge-label-bg").radius(9).move(midPoint.x - labelWidth / 2, midPoint.y - 9);
        label = group
          .text("")
          .addClass("flow-svg-edge-label")
          .attr({ x: midPoint.x, y: midPoint.y, "text-anchor": "middle", "dominant-baseline": "middle" });
        truncateText(label, edge.label, labelWidth - 10, 11);
      }

      this.edgeViews.set(edge.id, { group, path, labelBg, label });
      this.syncCourier(edge.id, this.edgeViews.get(edge.id)!);
    });
    this.drawMinimap();
  }

  /**
   * 同步连线上沿路径移动的快递点。
   *
   * <p>只在「松鼠动画开启 + 该边处于推进态」时挂载；{@code animateMotion} 引用连线自身的
   * path id，节点拖动导致路径重算时无需重建。</p>
   */
  private syncCourier(id: string, view: EdgeView): void {
    const existing = view.group.find(".flow-svg-courier") as unknown as SvgCircle[];
    const needed = this.squirrelAnimation && this.activeEdges.has(id);
    if (!needed) {
      existing.forEach((element) => element.remove());
      return;
    }
    if (existing.length) return;
    const courier = view.group.circle(7).addClass("flow-svg-courier");
    const motion = document.createElementNS(SVG_NS, "animateMotion");
    motion.setAttribute("dur", "2.4s");
    motion.setAttribute("repeatCount", "indefinite");
    motion.setAttribute("rotate", "auto");
    const mpath = document.createElementNS(SVG_NS, "mpath");
    mpath.setAttribute("href", `#${view.path.id()}`);
    mpath.setAttributeNS(XLINK_NS, "xlink:href", `#${view.path.id()}`);
    motion.appendChild(mpath);
    courier.node.appendChild(motion);
  }

  private refreshSelection(): void {
    this.nodeViews.forEach((view, id) => {
      if (this.selected.has(id)) view.group.addClass("is-selected");
      else view.group.removeClass("is-selected");
    });
    this.edgeViews.forEach((view, id) => {
      if (this.selected.has(id)) view.group.addClass("is-selected");
      else view.group.removeClass("is-selected");
    });
    this.drawMinimap();
  }

  private refreshTrace(): void {
    this.traced = { up: new Set(), down: new Set() };
    if (!this.traceEnabled || this.selected.size !== 1) return;
    const id = [...this.selected][0];
    if (!this.nodes.has(id) && !this.edges.has(id)) return;
    const trace = collectTraceEdgeIds([...this.edges.values()], id, this.edges.has(id));
    this.traced = { up: new Set(trace.up), down: new Set(trace.down) };
  }

  // ------------------------------------------------------------
  // 选择与编辑
  // ------------------------------------------------------------

  private setSelection(ids: string[]): void {
    this.selected.clear();
    ids.forEach((id) => { if (this.nodes.has(id) || this.edges.has(id)) this.selected.add(id); });
    this.emitSelection();
  }

  selectNode(id: string): void {
    if (!this.nodes.has(id)) return;
    this.setSelection([id]);
  }

  getSelectedNodeIds(): string[] {
    return [...this.selected].filter((id) => this.nodes.has(id));
  }

  clearSelection(): void {
    this.setSelection([]);
  }

  removeNodes(ids: string[]): number {
    if (this.readonlyMode) return 0;
    const deletable = [...new Set(ids)].filter((id) => {
      const node = this.nodes.get(id);
      return !!node && !this.resolveType(node.type).fixed;
    });
    if (!deletable.length) return 0;
    const before = this.captureSnapshot();
    const edgesToRemove = [...this.edges.values()].filter((edge) => deletable.includes(edge.from) || deletable.includes(edge.to));
    deletable.forEach((id) => {
      this.nodes.delete(id);
      this.visuals.delete(id);
      this.selected.delete(id);
      this.nodeViews.get(id)?.group.remove();
      this.nodeViews.delete(id);
    });
    edgesToRemove.forEach((edge) => {
      this.edges.delete(edge.id);
      this.selected.delete(edge.id);
      this.activeEdges.delete(edge.id);
    });
    this.rebuildEdges();
    this.record(before);
    deletable.forEach((id) => this.emit("cell:removed", { id }));
    edgesToRemove.forEach((edge) => this.emit("cell:removed", { cell: copy(edge) }));
    this.emitChange();
    this.emitSelection();
    return deletable.length;
  }

  removeEdges(ids: string[]): number {
    if (this.readonlyMode) return 0;
    const removed = [...new Set(ids)].filter((id) => this.edges.has(id));
    if (!removed.length) return 0;
    const before = this.captureSnapshot();
    const cells = removed.map((id) => copy(this.edges.get(id)!));
    removed.forEach((id) => {
      this.edges.delete(id);
      this.selected.delete(id);
      this.activeEdges.delete(id);
    });
    this.rebuildEdges();
    this.record(before);
    cells.forEach((cell) => this.emit("cell:removed", { cell }));
    this.emitChange();
    this.emitSelection();
    return removed.length;
  }

  removeSelected(): number {
    const ids = [...this.selected];
    return this.removeNodes(ids.filter((id) => this.nodes.has(id))) + this.removeEdges(ids.filter((id) => this.edges.has(id)));
  }

  copySelected(cut: boolean): void {
    const ids = [...this.selected];
    const selectedNodes = [...this.nodes.values()].filter((node) => ids.includes(node.id));
    const nodeIds = new Set(selectedNodes.map((node) => node.id));
    const selectedEdges = [...this.edges.values()].filter((edge) => ids.includes(edge.id) || nodeIds.has(edge.from) || nodeIds.has(edge.to));
    this.clipboard = {
      data: { nodes: selectedNodes.map(copy), edges: selectedEdges.map(copy) },
      visuals: new Map(selectedNodes.flatMap((node) => {
        const visual = this.visuals.get(node.id);
        return visual ? [[node.id, { ...visual, badges: [...visual.badges] }] as const] : [];
      })),
    };
    if (cut) {
      this.removeNodes(selectedNodes.map((node) => node.id));
      this.removeEdges(selectedEdges.map((edge) => edge.id));
    }
  }

  paste(): void {
    const clipboard = this.clipboard;
    if ((!clipboard?.data.nodes.length && !clipboard?.data.edges.length) || this.readonlyMode) return;
    const before = this.captureSnapshot();
    const idMap = new Map<string, string>();
    const clipboardVisuals = new Map<string, NodeVisual>();
    const copiedNodes = clipboard.data.nodes.map((node) => {
      const id = makeId("node");
      idMap.set(node.id, id);
      const visual = clipboard.visuals.get(node.id);
      if (visual) clipboardVisuals.set(id, { ...visual, badges: [...visual.badges] });
      return { ...copy(node), id, x: node.x + 24, y: node.y + 24 };
    });
    copiedNodes.forEach((node) => {
      this.nodes.set(node.id, node);
      const visual = clipboardVisuals.get(node.id);
      this.visuals.set(node.id, visual ?? this.defaultVisual(node));
    });
    const copiedEdges = clipboard.data.edges.map((edge) => ({
      ...copy(edge),
      id: makeId("edge"),
      from: idMap.get(edge.from) ?? edge.from,
      to: idMap.get(edge.to) ?? edge.to,
    }));
    copiedEdges.forEach((edge) => this.edges.set(edge.id, edge));
    this.rebuildAll();
    this.record(before);
    copiedNodes.forEach((node) => this.emit("cell:added", { cell: copy(node) }));
    copiedEdges.forEach((edge) => this.emit("cell:added", { cell: copy(edge) }));
    this.emitChange();
    this.setSelection([...copiedNodes.map((node) => node.id), ...copiedEdges.map((edge) => edge.id)]);
  }

  alignSelected(mode: FlowAlignMode): void {
    if (this.readonlyMode) return;
    const nodes = this.getSelectedNodeIds().map((id) => ({ node: this.nodes.get(id)!, visual: this.visuals.get(id)! }));
    if (nodes.length < 2) return;
    const before = this.captureSnapshot();
    const bounds = nodes.map(({ node, visual }) => ({ node, visual, right: node.x + visual.width, bottom: node.y + visual.height }));
    const minX = Math.min(...bounds.map((box) => box.node.x));
    const maxX = Math.max(...bounds.map((box) => box.right));
    const minY = Math.min(...bounds.map((box) => box.node.y));
    const maxY = Math.max(...bounds.map((box) => box.bottom));
    if (mode === "left") bounds.forEach((b) => { b.node.x = minX; });
    if (mode === "right") bounds.forEach((b) => { b.node.x = maxX - b.visual.width; });
    if (mode === "center-x") bounds.forEach((b) => { b.node.x = (minX + maxX - b.visual.width) / 2; });
    if (mode === "top") bounds.forEach((b) => { b.node.y = minY; });
    if (mode === "bottom") bounds.forEach((b) => { b.node.y = maxY - b.visual.height; });
    if (mode === "center-y") bounds.forEach((b) => { b.node.y = (minY + maxY - b.visual.height) / 2; });
    if (mode === "distribute-x") {
      const sorted = [...bounds].sort((a, b) => a.node.x - b.node.x);
      const first = sorted[0].node.x;
      const last = sorted[sorted.length - 1].node.x;
      sorted.forEach((b, index) => { b.node.x = first + (last - first) * index / (sorted.length - 1); });
    }
    if (mode === "distribute-y") {
      const sorted = [...bounds].sort((a, b) => a.node.y - b.node.y);
      const first = sorted[0].node.y;
      const last = sorted[sorted.length - 1].node.y;
      sorted.forEach((b, index) => { b.node.y = first + (last - first) * index / (sorted.length - 1); });
    }
    bounds.forEach(({ node }) => { node.x = Math.round(node.x); node.y = Math.round(node.y); });
    this.rebuildAll();
    this.record(before);
    this.emitPositionChanges(before.data);
    this.emitChange();
  }

  // ------------------------------------------------------------
  // 视图
  // ------------------------------------------------------------

  focusNode(id: string): void {
    const node = this.nodes.get(id);
    const visual = this.visuals.get(id);
    if (!node || !visual) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.pan = {
      x: width / 2 - (node.x + visual.width / 2) * this.scale,
      y: height / 2 - (node.y + visual.height / 2) * this.scale,
    };
    this.applyViewport();
    this.selectNode(id);
    this.drawMinimap();
  }

  nodeClientRect(id: string): { left: number; top: number; width: number; height: number } | null {
    const node = this.nodes.get(id);
    const visual = this.visuals.get(id);
    if (!node || !visual) return null;
    const rect = this.root.node.getBoundingClientRect();
    const height = visual.height + (visual.stateText ? STATE_TEXT_HEIGHT : 0);
    return {
      left: rect.left + this.pan.x + node.x * this.scale,
      top: rect.top + this.pan.y + node.y * this.scale,
      width: visual.width * this.scale,
      height: height * this.scale,
    };
  }

  showEdgeTools(id: string): void {
    if (this.edges.has(id)) this.setSelection([id]);
  }

  clearEdgeTools(): void {
    if (this.selected.size && [...this.selected].every((id) => this.edges.has(id))) this.clearSelection();
  }

  zoomBy(delta: number): void {
    this.setScale(this.scale * (1 + delta));
  }

  resetZoom(): void {
    this.setScale(1);
  }

  getScale(): number {
    return this.scale;
  }

  private setScale(value: number): void {
    const next = Math.max(0.2, Math.min(3, value));
    if (Math.abs(next - this.scale) < 0.0001) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    // 以视口中心为锚点缩放，避免画布向一侧跑
    const center = { x: (width / 2 - this.pan.x) / this.scale, y: (height / 2 - this.pan.y) / this.scale };
    this.scale = next;
    this.pan = { x: width / 2 - center.x * next, y: height / 2 - center.y * next };
    this.applyViewport();
    this.handlers.onScale?.(this.scale);
    this.drawMinimap();
  }

  fit(): void {
    if (!this.nodes.size) return;
    const boxes = [...this.nodes.values()].map((node) => {
      const visual = this.visuals.get(node.id)!;
      return {
        left: node.x,
        top: node.y,
        right: node.x + visual.width,
        bottom: node.y + visual.height + (visual.stateText ? STATE_TEXT_HEIGHT : 0),
      };
    });
    const left = Math.min(...boxes.map((box) => box.left));
    const right = Math.max(...boxes.map((box) => box.right));
    const top = Math.min(...boxes.map((box) => box.top));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const next = Math.max(0.1, Math.min(1.2, Math.min((width - 96) / Math.max(1, right - left), (height - 96) / Math.max(1, bottom - top))));
    this.scale = next;
    this.pan = {
      x: width / 2 - ((left + right) / 2) * next,
      y: height / 2 - ((top + bottom) / 2) * next,
    };
    this.applyViewport();
    this.handlers.onScale?.(this.scale);
    this.drawMinimap();
  }

  fitCenter(): void {
    if (!this.nodes.size && !this.edges.size) return;
    this.fit();
  }

  tidy(): number {
    const nodes = [...this.nodes.values()];
    if (nodes.length < 2) return 0;
    const layers = flowLayers(nodes.map((node) => ({ id: node.id, x: node.x })), [...this.edges.values()]);
    const first = layers[0] ?? [];
    const anchorX = Math.min(...first.map((id) => this.nodes.get(id)!.x + this.visuals.get(id)!.width / 2));
    const anchorY = Math.min(...first.map((id) => this.nodes.get(id)!.y));
    const stepY = Math.max(...nodes.map((node) => this.visuals.get(node.id)!.height)) + TIDY_GAP_Y;
    const before = this.captureSnapshot();
    layers.forEach((layer, row) => layer.forEach((id, col) => {
      const node = this.nodes.get(id);
      const visual = this.visuals.get(id);
      if (!node || !visual) return;
      node.x = Math.round(anchorX + (col - (layer.length - 1) / 2) * (NODE_WIDTH + TIDY_GAP_X) - visual.width / 2);
      node.y = Math.round(anchorY + row * stepY);
    }));
    this.rebuildAll();
    this.record(before);
    this.emitPositionChanges(before.data);
    this.emitChange();
    this.fit();
    return nodes.length;
  }

  checkStructure(startType = "start", endType = "end"): FlowStructureIssue[] {
    return checkFlowStructure(this.getData(), startType, endType);
  }

  // ------------------------------------------------------------
  // 历史
  // ------------------------------------------------------------

  undo(): void {
    if (this.readonlyMode || !this.history.length) return;
    this.future.push(this.captureSnapshot());
    const previous = this.getData();
    this.loadSnapshot(this.history.pop()!);
    this.emitSnapshotChanges(previous);
    this.emitSelection();
    this.emitChange();
    this.emitHistory();
  }

  redo(): void {
    if (this.readonlyMode || !this.future.length) return;
    this.history.push(this.captureSnapshot());
    const previous = this.getData();
    this.loadSnapshot(this.future.pop()!);
    this.emitSnapshotChanges(previous);
    this.emitSelection();
    this.emitChange();
    this.emitHistory();
  }

  canUndo(): boolean {
    return !this.historyDisabled && this.history.length > 0;
  }

  canRedo(): boolean {
    return !this.historyDisabled && this.future.length > 0;
  }

  private record(before: Snapshot): void {
    if (this.historyDisabled) return;
    const previous = JSON.stringify({ data: before.data, visuals: [...before.visuals] });
    const current = this.captureSnapshot();
    if (previous === JSON.stringify({ data: current.data, visuals: [...current.visuals] })) return;
    this.history.push(before);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.future.length = 0;
    this.emitHistory();
  }

  private captureSnapshot(): Snapshot {
    return {
      data: this.getData(),
      visuals: new Map([...this.visuals].map(([id, visual]) => [id, { ...visual, badges: [...visual.badges] }])),
    };
  }

  private loadSnapshot(snapshot: Snapshot): void {
    const historyDisabled = this.historyDisabled;
    this.historyDisabled = true;
    this.nodes.clear();
    this.edges.clear();
    this.visuals.clear();
    snapshot.data.nodes.forEach((node) => this.nodes.set(node.id, copy(node)));
    snapshot.data.edges.forEach((edge) => this.edges.set(edge.id, copy(edge)));
    snapshot.data.nodes.forEach((node) => {
      const visual = snapshot.visuals.get(node.id);
      this.visuals.set(node.id, visual ? { ...visual, badges: [...visual.badges] } : this.defaultVisual(node));
    });
    this.activeEdges.forEach((id) => { if (!this.edges.has(id)) this.activeEdges.delete(id); });
    [...this.selected].forEach((id) => { if (!this.nodes.has(id) && !this.edges.has(id)) this.selected.delete(id); });
    this.refreshTrace();
    this.historyDisabled = historyDisabled;
    this.rebuildAll();
  }

  private emitPositionChanges(previous: FlowGraphData): void {
    const previousNodes = new Map(previous.nodes.map((node) => [node.id, node]));
    this.nodes.forEach((node, id) => {
      const before = previousNodes.get(id);
      if (!before || (before.x === node.x && before.y === node.y)) return;
      const adapter = this.nodeEventAdapter(node);
      this.emit("node:change:position", {
        node: adapter,
        model: adapter,
        e: undefined,
        position: { x: node.x, y: node.y },
        deltaX: node.x - before.x,
        deltaY: node.y - before.y,
      });
      this.emit("node:moved", { node: adapter, e: undefined });
    });
  }

  private emitSnapshotChanges(previous: FlowGraphData): void {
    const next = this.getData();
    const previousNodes = new Map(previous.nodes.map((node) => [node.id, node]));
    const nextNodes = new Map(next.nodes.map((node) => [node.id, node]));
    const previousEdges = new Map(previous.edges.map((edge) => [edge.id, edge]));
    const nextEdges = new Map(next.edges.map((edge) => [edge.id, edge]));
    previousNodes.forEach((node, id) => { if (!nextNodes.has(id)) this.emit("cell:removed", { cell: copy(node) }); });
    previousEdges.forEach((edge, id) => { if (!nextEdges.has(id)) this.emit("cell:removed", { cell: copy(edge) }); });
    nextNodes.forEach((node, id) => {
      const before = previousNodes.get(id);
      if (!before) {
        this.emit("cell:added", { cell: copy(node) });
        return;
      }
      if (before.x !== node.x || before.y !== node.y) {
        const adapter = this.nodeEventAdapter(node);
        this.emit("node:change:position", {
          node: adapter,
          model: adapter,
          e: undefined,
          position: { x: node.x, y: node.y },
          deltaX: node.x - before.x,
          deltaY: node.y - before.y,
        });
        this.emit("node:moved", { node: adapter, e: undefined });
      }
      if (JSON.stringify(before) !== JSON.stringify(node)) this.emit("cell:changed", { cell: copy(node) });
    });
    nextEdges.forEach((edge, id) => {
      if (!previousEdges.has(id)) this.emit("cell:added", { cell: copy(edge) });
      else if (JSON.stringify(previousEdges.get(id)) !== JSON.stringify(edge)) this.emit("cell:changed", { cell: copy(edge) });
    });
  }

  // ------------------------------------------------------------
  // JSON / PNG / 小地图
  // ------------------------------------------------------------

  toJSON(): Record<string, unknown> {
    return { ...this.getData() };
  }

  fromJSON(json: unknown): void {
    if (!json || typeof json !== "object") return;
    const value = json as Partial<FlowGraphData>;
    if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) return;
    this.setData(value as FlowGraphData);
  }

  /**
   * 导出 PNG。
   *
   * <p>画布配色全在注入到 document head 的 `flow-svg-*` 样式表里，克隆出来的 SVG
   * 脱离文档就没了样式。所以这里把同一份 CSS 文本连同解析后的 koi 变量值一起塞进克隆，
   * 导出图才和屏幕上一致。</p>
   */
  exportPNG(filename = "flow.png"): void {
    const clone = this.root.node.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", SVG_NS);
    const computed = getComputedStyle(this.container);
    const tokens = [
      "--bg-container", "--bg-page", "--bg-fill", "--text-primary", "--text-secondary",
      "--text-tertiary", "--text-inverse", "--border-subtle", "--border-default",
      "--brand-500", "--status-success", "--status-error", "--status-warning",
    ];
    const declarations = tokens
      .map((name) => `${name}:${computed.getPropertyValue(name).trim() || "transparent"}`)
      .join(";");
    const engineCss = document.getElementById(STYLE_ELEMENT_ID)?.textContent ?? "";
    const style = document.createElementNS(SVG_NS, "style");
    style.textContent = `svg{${declarations};font-family:${computed.getPropertyValue("--flow-font") || "sans-serif"}}${engineCss}`;
    clone.insertBefore(style, clone.firstChild);
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    clone.setAttribute("width", String(width));
    clone.setAttribute("height", String(height));
    const xml = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = computed.getPropertyValue("--bg-page").trim() || "transparent";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const png = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = png;
        link.download = filename.endsWith(".png") ? filename : `${filename}.png`;
        link.click();
        URL.revokeObjectURL(png);
      }, "image/png");
    };
    image.src = url;
  }

  private drawMinimap(): void {
    if (!this.minimap) return;
    const ctx = this.minimap.getContext("2d");
    if (!ctx) return;
    const w = this.minimap.width;
    const h = this.minimap.height;
    const computed = getComputedStyle(this.container);
    const token = (name: string, fallback: string) => computed.getPropertyValue(name).trim() || fallback;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = token("--bg-container", "#ffffff");
    ctx.fillRect(0, 0, w, h);
    const nodes = [...this.nodes.values()];
    if (!nodes.length) return;
    const boxes = nodes
      .map((node) => {
        const visual = this.visuals.get(node.id);
        return visual ? { node, visual, right: node.x + visual.width, bottom: node.y + visual.height } : null;
      })
      .filter((box): box is { node: FlowNode; visual: NodeVisual; right: number; bottom: number } => box !== null);
    if (!boxes.length) return;
    const minX = Math.min(...boxes.map((box) => box.node.x));
    const maxX = Math.max(...boxes.map((box) => box.right));
    const minY = Math.min(...boxes.map((box) => box.node.y));
    const maxY = Math.max(...boxes.map((box) => box.bottom));
    const scale = Math.min((w - 20) / Math.max(1, maxX - minX), (h - 20) / Math.max(1, maxY - minY));
    const ox = (w - (maxX - minX) * scale) / 2;
    const oy = (h - (maxY - minY) * scale) / 2;
    ctx.strokeStyle = token("--border-subtle", "#d7dce5");
    ctx.lineWidth = 1;
    this.edges.forEach((edge) => {
      const a = this.nodes.get(edge.from);
      const b = this.nodes.get(edge.to);
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo(ox + (a.x - minX) * scale, oy + (a.y - minY) * scale);
      ctx.lineTo(ox + (b.x - minX) * scale, oy + (b.y - minY) * scale);
      ctx.stroke();
    });
    boxes.forEach(({ node, visual }) => {
      ctx.fillStyle = this.selected.has(node.id)
        ? token("--brand-500", "#4f7cff")
        : resolveCssColor(visual.color, computed, token("--brand-500", "#4f7cff"));
      ctx.fillRect(ox + (node.x - minX) * scale, oy + (node.y - minY) * scale, Math.max(3, visual.width * scale), Math.max(3, visual.height * scale));
    });
    // 视口矩形
    const view = {
      left: (-this.pan.x) / this.scale,
      top: (-this.pan.y) / this.scale,
      right: (this.container.clientWidth - this.pan.x) / this.scale,
      bottom: (this.container.clientHeight - this.pan.y) / this.scale,
    };
    ctx.strokeStyle = token("--brand-500", "#4f7cff");
    ctx.lineWidth = 2;
    ctx.strokeRect(
      ox + (view.left - minX) * scale,
      oy + (view.top - minY) * scale,
      (view.right - view.left) * scale,
      (view.bottom - view.top) * scale,
    );
  }

  private readonly onMinimapClick = (event: MouseEvent): void => {
    if (!this.minimap) return;
    const rect = this.minimap.getBoundingClientRect();
    const nodes = [...this.nodes.values()];
    if (!nodes.length) return;
    const minX = Math.min(...nodes.map((node) => node.x));
    const maxX = Math.max(...nodes.map((node) => node.x + this.visuals.get(node.id)!.width));
    const minY = Math.min(...nodes.map((node) => node.y));
    const maxY = Math.max(...nodes.map((node) => node.y + this.visuals.get(node.id)!.height));
    const scale = Math.min((this.minimap.width - 20) / Math.max(1, maxX - minX), (this.minimap.height - 20) / Math.max(1, maxY - minY));
    const ox = (this.minimap.width - (maxX - minX) * scale) / 2;
    const oy = (this.minimap.height - (maxY - minY) * scale) / 2;
    const px = (event.clientX - rect.left) * this.minimap.width / rect.width;
    const py = (event.clientY - rect.top) * this.minimap.height / rect.height;
    const center = { x: minX + (px - ox) / scale, y: minY + (py - oy) / scale };
    this.pan = {
      x: this.container.clientWidth / 2 - center.x * this.scale,
      y: this.container.clientHeight / 2 - center.y * this.scale,
    };
    this.applyViewport();
    this.drawMinimap();
  };

  // ------------------------------------------------------------
  // 交互
  // ------------------------------------------------------------

  private bindEvents(): void {
    const node = this.root.node;
    node.addEventListener("pointerdown", this.onPointerDown);
    node.addEventListener("pointermove", this.onPointerMove);
    node.addEventListener("pointerup", this.onPointerUp);
    node.addEventListener("pointercancel", this.onPointerCancel);
    node.addEventListener("wheel", this.onWheel, { passive: false });
    node.addEventListener("contextmenu", this.onContextMenu);
    node.addEventListener("dblclick", this.onDoubleClick);
    node.addEventListener("keydown", this.onKeyDown);
  }

  private unbindEvents(): void {
    const node = this.root.node;
    node.removeEventListener("pointerdown", this.onPointerDown);
    node.removeEventListener("pointermove", this.onPointerMove);
    node.removeEventListener("pointerup", this.onPointerUp);
    node.removeEventListener("pointercancel", this.onPointerCancel);
    node.removeEventListener("wheel", this.onWheel);
    node.removeEventListener("contextmenu", this.onContextMenu);
    node.removeEventListener("dblclick", this.onDoubleClick);
    node.removeEventListener("keydown", this.onKeyDown);
  }

  private hitOf(target: EventTarget | null): EntityHit | null {
    const element = target as Element | null;
    if (!element || typeof element.closest !== "function") return null;
    const portEl = element.closest("[data-kind='port']") as Element | null;
    if (portEl) {
      return { kind: "port", id: portEl.getAttribute("data-node-id") ?? "", port: portEl.getAttribute("data-port") ?? "bottom" };
    }
    const edgeEl = element.closest("[data-kind='edge']") as Element | null;
    if (edgeEl) return { kind: "edge", id: edgeEl.getAttribute("data-edge-id") ?? "" };
    const nodeEl = element.closest("[data-kind='node']") as Element | null;
    if (nodeEl) return { kind: "node", id: nodeEl.getAttribute("data-node-id") ?? "" };
    return null;
  }

  /**
   * 按视口坐标命中元素。
   *
   * <p>拖拽期间在 document 上监听，松手的 {@code event.target} 不一定是落点，
   * 连线松手必须按坐标重测。</p>
   */
  private hitAtPoint(clientX: number, clientY: number): EntityHit | null {
    return this.hitOf(document.elementFromPoint(clientX, clientY));
  }

  /**
   * 拖拽期间在 document 上监听 move / up。
   *
   * <p>刻意不用 `setPointerCapture`：捕获会把随后的 `click` / `dblclick` 的
   * {@code target} 变成捕获元素，双击命中判定与连线右键全部失效；挂在 document 上
   * 同样能收到拖出画布后的移动与松手。</p>
   *
   * @returns 解绑函数
   */
  private attachDragListeners(): () => void {
    const move = (e: PointerEvent) => this.onPointerMove(e);
    const up = (e: PointerEvent) => this.onPointerUp(e);
    const cancel = (e: PointerEvent) => this.onPointerCancel(e);
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", cancel, true);
    return () => {
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", cancel, true);
    };
  }

  private detachDragListeners(): void {
    this.detachDrag?.();
    this.detachDrag = undefined;
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.pointerId != null) return;
    this.root.node.focus({ preventScroll: true });
    this.pointerId = event.pointerId;
    this.detachDrag = this.attachDragListeners();
    const hit = this.hitOf(event.target);
    if (hit?.kind === "port" && !this.readonlyMode) {
      this.dragging = { kind: "connect", id: hit.id, port: hit.port ?? "bottom" };
      this.showPreview(hit.id, hit.port ?? "bottom", event.clientX, event.clientY);
      return;
    }
    if (hit?.kind === "node") {
      if (event.shiftKey) {
        const next = new Set(this.selected);
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
        this.setSelection([...next]);
      } else if (!this.selected.has(hit.id)) {
        this.setSelection([hit.id]);
      }
      const node = this.nodes.get(hit.id);
      if (!node) return;
      const local = this.toLocalPoint(event.clientX, event.clientY);
      if (!this.readonlyMode && this.interaction.nodeDraggable) {
        this.dragging = { kind: "node", id: hit.id, offset: { x: node.x - local.x, y: node.y - local.y }, start: this.captureSnapshot(), moved: false };
      }
      return;
    }
    if (hit?.kind === "edge") {
      this.setSelection([hit.id]);
      return;
    }
    if (event.shiftKey && !this.readonlyMode) {
      this.dragging = { kind: "select", startX: event.clientX, startY: event.clientY, selection: [...this.selected], moved: false };
      return;
    }
    this.setSelection([]);
    if (this.interaction.panning) {
      this.dragging = { kind: "pan", startX: event.clientX, startY: event.clientY, panX: this.pan.x, panY: this.pan.y, moved: false };
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.pointerId != null && event.pointerId !== this.pointerId) return;
    const drag = this.dragging;
    // 拖拽期间 document 与容器都会收到同一次 move；只在有拖拽时按事件对象去重
    if (drag && this.lastMoveEvent === event) return;
    this.lastMoveEvent = event;
    if (drag?.kind === "node") {
      const point = this.toLocalPoint(event.clientX, event.clientY);
      const node = this.nodes.get(drag.id);
      if (!node) return;
      const x = Math.round(point.x + drag.offset.x);
      const y = Math.round(point.y + drag.offset.y);
      if (x === node.x && y === node.y) return;
      const deltaX = x - node.x;
      const deltaY = y - node.y;
      node.x = x;
      node.y = y;
      drag.moved = true;
      this.nodeViews.get(drag.id)?.group.attr("transform", `translate(${x} ${y})`);
      this.rebuildEdges();
      const adapter = this.nodeEventAdapter(node);
      this.emit("node:change:position", { node: adapter, model: adapter, e: event, position: { x, y }, deltaX, deltaY });
      return;
    }
    if (drag?.kind === "pan") {
      this.pan = { x: drag.panX + (event.clientX - drag.startX), y: drag.panY + (event.clientY - drag.startY) };
      drag.moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3;
      this.applyViewport();
      this.drawMinimap();
      return;
    }
    if (drag?.kind === "select") {
      drag.moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3;
      if (!drag.moved) return;
      const rect = this.container.getBoundingClientRect();
      const left = Math.min(drag.startX, event.clientX) - rect.left;
      const top = Math.min(drag.startY, event.clientY) - rect.top;
      Object.assign(this.selectionRect.style, {
        display: "block",
        left: `${left}px`,
        top: `${top}px`,
        width: `${Math.abs(event.clientX - drag.startX)}px`,
        height: `${Math.abs(event.clientY - drag.startY)}px`,
      });
      return;
    }
    if (drag?.kind === "connect") {
      this.showPreview(drag.id, drag.port, event.clientX, event.clientY);
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointerId) return;
    this.pointerId = undefined;
    this.detachDragListeners();
    const drag = this.dragging;
    this.dragging = undefined;
    if (drag?.kind === "node" && drag.moved) {
      const node = this.nodes.get(drag.id);
      const original = drag.start.data.nodes.find((item) => item.id === drag.id);
      if (node && (!original || original.x !== node.x || original.y !== node.y)) {
        this.record(drag.start);
        const adapter = this.nodeEventAdapter(node);
        this.emit("node:moved", { node: adapter, e: event });
        this.emit("cell:changed", { cell: copy(node) });
        this.emitChange();
      }
      return;
    }
    if (drag?.kind === "select") {
      this.selectionRect.style.display = "none";
      if (drag.moved) {
        const next = new Set(drag.selection);
        const rect = {
          left: Math.min(drag.startX, event.clientX),
          top: Math.min(drag.startY, event.clientY),
          right: Math.max(drag.startX, event.clientX),
          bottom: Math.max(drag.startY, event.clientY),
        };
        this.nodes.forEach((_, id) => {
          const box = this.nodeClientRect(id);
          if (box && box.left <= rect.right && box.left + box.width >= rect.left && box.top <= rect.bottom && box.top + box.height >= rect.top) next.add(id);
        });
        this.setSelection([...next]);
      }
      return;
    }
    if (drag?.kind === "pan" && drag.moved) return;
    if (drag?.kind === "connect") {
      this.clearPreview();
      const hit = this.hitAtPoint(event.clientX, event.clientY);
      const targetId = hit && (hit.kind === "node" || hit.kind === "port") ? hit.id : undefined;
      const targetPort = hit?.kind === "port" ? hit.port : undefined;
      if (targetId && targetId !== drag.id) this.connectNodes(drag.id, targetId, drag.port, targetPort);
      return;
    }
    // 没有拖动：按落点派发点击事件（X6 / 2.5D 内核同口径）
    const hit = this.hitAtPoint(event.clientX, event.clientY);
    if (hit?.kind === "node" || hit?.kind === "port") {
      const node = this.nodes.get(hit.id);
      if (!node) return;
      const payload = copy(node);
      this.handlers.onNodeClick?.(payload, event);
      this.emit("node:click", { node: this.nodeEventAdapter(node), e: event });
      return;
    }
    if (hit?.kind === "edge") {
      const edge = this.edges.get(hit.id);
      if (!edge) return;
      const payload = copy(edge);
      this.handlers.onEdgeClick?.(payload, event);
      this.emit("edge:click", { edge: payload, e: event });
      return;
    }
    this.emit("blank:click", { e: event });
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.pointerId) this.cancelDrag();
  };

  private cancelDrag(): void {
    const drag = this.dragging;
    this.dragging = undefined;
    this.pointerId = undefined;
    this.detachDragListeners();
    this.selectionRect.style.display = "none";
    this.clearPreview();
    if (drag?.kind === "node" && drag.moved) {
      const previous = this.getData();
      this.loadSnapshot(drag.start);
      this.emitSnapshotChanges(previous);
      this.emitSelection();
      this.emitChange();
    }
  }

  private releasePointer(): void {
    this.detachDragListeners();
    this.pointerId = undefined;
    this.dragging = undefined;
    this.selectionRect.style.display = "none";
    this.clearPreview();
  }

  private showPreview(nodeId: string, port: string, clientX: number, clientY: number): void {
    const start = this.portPosition(nodeId, port);
    if (!start) return;
    const end = this.toLocalPoint(clientX, clientY);
    const d = roundedPath(
      [start, { x: (start.x + end.x) / 2, y: start.y }, { x: (start.x + end.x) / 2, y: end.y }, end],
      8,
    );
    if (!this.preview) {
      this.preview = this.fxLayer.path("").addClass("flow-svg-preview");
      this.previewDot = this.fxLayer.circle(9).addClass("flow-svg-preview-dot");
    }
    this.preview.attr("d", d);
    this.previewDot?.center(end.x, end.y);
  }

  private clearPreview(): void {
    this.preview?.remove();
    this.previewDot?.remove();
    this.preview = undefined;
    this.previewDot = undefined;
  }

  private connectNodes(fromId: string, toId: string, fromPort: string, toPort?: string): void {
    if (this.readonlyMode || !isDagTerminalAllowed(fromPort, undefined)) return;
    const from = this.nodes.get(fromId);
    const to = this.nodes.get(toId);
    if (!from || !to || fromId === toId) return;
    const ports = this.resolvePorts(from, to, fromPort, toPort);
    if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) return;
    if ([...this.edges.values()].some((edge) => edge.from === fromId && edge.to === toId)) return;
    if (isDiamondType(from.type, this.diamondTypes) && [...this.edges.values()].some((edge) => edge.from === fromId && edge.fromPort === ports.fromPort)) return;
    const accepted = this.options.canConnect?.({ from: copy(from), to: copy(to), fromPort: ports.fromPort, toPort: ports.toPort });
    if (this.options.canConnect && !accepted) return;
    const before = this.captureSnapshot();
    const edge: FlowEdge = { id: makeId("edge"), from: fromId, to: toId, fromPort: ports.fromPort, toPort: ports.toPort, kind: "normal", transfer: true, data: {} };
    this.edges.set(edge.id, edge);
    this.rebuildEdges();
    this.record(before);
    const payload = copy(edge);
    this.handlers.onEdgeConnected?.(payload);
    this.emit("edge:connected", { edge: payload, isNew: true });
    this.emit("cell:added", { cell: payload });
    this.emitChange();
    this.setSelection([edge.id]);
  }

  private readonly onWheel = (event: WheelEvent): void => {
    if (!this.interaction.zoom || (this.interaction.wheelZoomRequiresModifier && !event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    const before = this.toLocalPoint(event.clientX, event.clientY);
    const next = Math.max(0.2, Math.min(3, this.scale * (event.deltaY < 0 ? 1.1 : 1 / 1.1)));
    if (Math.abs(next - this.scale) < 0.0001) return;
    const rect = this.root.node.getBoundingClientRect();
    this.scale = next;
    this.pan = {
      x: event.clientX - rect.left - before.x * next,
      y: event.clientY - rect.top - before.y * next,
    };
    this.applyViewport();
    this.handlers.onScale?.(this.scale);
    this.drawMinimap();
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    const hit = this.hitOf(event.target);
    if (hit?.kind === "node") {
      const node = this.nodes.get(hit.id);
      if (!node) return;
      const payload = copy(node);
      this.handlers.onNodeContextMenu?.(payload, event);
      this.emit("node:contextmenu", { node: this.nodeEventAdapter(node), e: event });
      return;
    }
    if (hit?.kind === "edge") {
      const edge = this.edges.get(hit.id);
      if (!edge) return;
      const payload = copy(edge);
      this.handlers.onEdgeContextMenu?.(payload, event);
      this.emit("edge:contextmenu", { edge: payload, e: event });
      return;
    }
    this.handlers.onBlankContextMenu?.(event);
    this.emit("blank:contextmenu", { e: event });
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    const hit = this.hitOf(event.target);
    if (hit?.kind !== "node") return;
    const node = this.nodes.get(hit.id);
    if (!node) return;
    const payload = copy(node);
    this.handlers.onNodeDblClick?.(payload, event);
    this.emit("node:dblclick", { node: this.nodeEventAdapter(node), e: event });
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (target?.isContentEditable) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (this.readonlyMode) return;
      event.shiftKey ? this.redo() : this.undo();
    } else if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      if (!this.readonlyMode) this.redo();
    } else if (mod && event.key.toLowerCase() === "c") {
      event.preventDefault();
      this.copySelected(false);
    } else if (mod && event.key.toLowerCase() === "x" && !this.readonlyMode) {
      event.preventDefault();
      this.copySelected(true);
    } else if (mod && event.key.toLowerCase() === "v" && !this.readonlyMode) {
      event.preventDefault();
      this.paste();
    } else if (mod && event.key.toLowerCase() === "d" && !this.readonlyMode) {
      event.preventDefault();
      this.copySelected(false);
      this.paste();
    } else if (mod && event.key.toLowerCase() === "a") {
      event.preventDefault();
      this.setSelection([...this.nodes.keys(), ...this.edges.keys()]);
    } else if ((event.key === "Delete" || event.key === "Backspace") && !this.readonlyMode) {
      event.preventDefault();
      this.removeSelected();
    } else if (event.key === "Escape") {
      this.clearSelection();
    }
  };

  private nodeEventAdapter(node: FlowNode): FlowNodeEventAdapter {
    return {
      id: node.id,
      getData: () => {
        const visual = this.visuals.get(node.id);
        return {
          flowType: node.type,
          flowLabel: node.label,
          flowTypeLabel: visual?.typeLabel ?? node.type,
          flowColor: visual?.color ?? DEFAULT_NODE_COLOR,
          flowIcon: visual?.icon ?? resolveFlowIcon(node.type),
          flowImage: visual?.image ?? "",
          flowData: copy(node.data ?? {}),
        };
      },
      getPosition: () => ({ x: node.x, y: node.y }),
      setPosition: (x: number, y: number) => {
        if (this.readonlyMode || this.nodes.get(node.id) !== node || !Number.isFinite(x) || !Number.isFinite(y) || (node.x === x && node.y === y)) return;
        const before = this.captureSnapshot();
        const deltaX = x - node.x;
        const deltaY = y - node.y;
        node.x = x;
        node.y = y;
        this.nodeViews.get(node.id)?.group.attr("transform", `translate(${x} ${y})`);
        this.rebuildEdges();
        const adapter = this.nodeEventAdapter(node);
        this.emit("node:change:position", { node: adapter, model: adapter, e: undefined, position: { x, y }, deltaX, deltaY });
        if (this.dragging?.kind === "node") return;
        this.record(before);
        this.emit("node:moved", { node: adapter, e: undefined });
        this.emit("cell:changed", { cell: copy(node) });
        this.emitChange();
      },
      getLabel: () => node.label,
    };
  }

  private findOpenSpot(width: number, height: number): { x: number; y: number } {
    const rect = this.root.node.getBoundingClientRect();
    const base = this.toLocalPoint(
      rect.left + Math.max(1, this.container.clientWidth) / 2,
      rect.top + Math.max(1, this.container.clientHeight) / 2,
    );
    const occupied = [...this.nodes.values()].map((node) => ({ node, visual: this.visuals.get(node.id)! }));
    const fits = (x: number, y: number) => !occupied.some(({ node, visual }) => (
      Math.abs(node.x + visual.width / 2 - x) < (visual.width + width) / 2 + 24
      && Math.abs(node.y + visual.height / 2 - y) < (visual.height + height) / 2 + 24
    ));
    const stepX = Math.max(NODE_WIDTH, width) + TIDY_GAP_X;
    const stepY = Math.max(NODE_HEIGHT, height) + TIDY_GAP_Y;
    for (let ring = 0; ring < 8; ring += 1) {
      const points = ring === 0
        ? [base]
        : Array.from({ length: 8 }, (_, index) => ({
            x: base.x + Math.cos(Math.PI / 4 * index) * stepX * ring,
            y: base.y + Math.sin(Math.PI / 4 * index) * stepY * ring,
          }));
      const open = points.find((point) => fits(point.x, point.y));
      if (open) return open;
    }
    return base;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.unbindEvents();
    this.releasePointer();
    this.minimap?.removeEventListener("click", this.onMinimapClick);
    this.minimap?.remove();
    this.selectionRect.remove();
    this.root.remove();
    this.listeners.clear();
    this.nodeViews.clear();
    this.edgeViews.clear();
    this.nodes.clear();
    this.edges.clear();
    this.visuals.clear();
  }
}

/** 把 `var(--x)` 解析成具体色值（画布/小地图这类 Canvas 场景不认 CSS 变量） */
function resolveCssColor(value: string, computed: CSSStyleDeclaration, fallback: string): string {
  if (!value) return fallback;
  const match = /^var\(\s*(--[^,)]+)/.exec(value.trim());
  if (!match) return value;
  return computed.getPropertyValue(match[1]).trim() || fallback;
}
