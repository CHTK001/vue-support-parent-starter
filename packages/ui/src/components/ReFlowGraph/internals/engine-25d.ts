/**
 * 轻量 2.5D 流程图内核。
 *
 * 数据、交互回调与 X6 内核共用 ReFlowGraph 契约；图面使用带浅层挤出的卡片、
 * 语义连线和同一套节点尺寸/端口/布局规则。这里不包含任何行业设备或业务语义。
 */
import * as THREE from "three";
import { buildNodeModel, NODE_MODEL_OPTIONS, type NodeModelKind } from "../../ThreeModels";
import { collectTraceEdgeIds, isDagTerminalAllowed } from "./dagRules";
import { checkFlowStructure } from "./structure";
import type {
  FlowEdgeCreatePatch,
  FlowEdgeUpdatePatch,
  FlowEngineGraph,
  FlowEngineHandler,
  FlowEngineHandlers,
  FlowEngineOptions,
  FlowGraphEngine as FlowGraphEngineContract,
  FlowInteractionPatch,
} from "./engine-types";
import { flowLayers } from "./layout";
import { createCourierTrackId, createSquirrelCourier, observeCourierVisibility } from "./squirrelCourier";
import { DEFAULT_FLOW_ICON, resolveFlowIcon } from "./icons";
import {
  DEFAULT_DIAMOND_TYPES,
  DEFAULT_NODE_COLOR,
  DIAMOND_SIZE,
  FLOW_EDGE_COLORS,
  NODE_HEIGHT,
  NODE_WIDTH,
  TIDY_GAP_X,
  TIDY_GAP_Y,
  isDiamondType,
  pickFlowPorts,
  resolveFlowType,
} from "./shapes";
import type {
  FlowAlignMode,
  FlowEdge,
  FlowGraphData,
  FlowNode,
  FlowSelection,
  FlowStructureIssue,
  FlowNodeTypeDef,
} from "./types";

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
type NodeView = { group: THREE.Group; outline: THREE.Line; imageKey: string };
type EdgeView = { line: THREE.Line; arrow: THREE.Line; label?: THREE.Sprite; activeLine?: THREE.Line };
type DragState =
  | { kind: "node"; id: string; offset: { x: number; y: number }; start: EngineSnapshot; moved: boolean }
  | { kind: "pan"; startX: number; startY: number; lastX: number; lastY: number; centerX: number; centerY: number; moved: boolean }
  | { kind: "select"; startX: number; startY: number; startSelection: string[]; moved: boolean }
  | { kind: "connect"; id: string; port: string };
type EngineSnapshot = { data: FlowGraphData; visuals: Map<string, NodeVisual> };
type FlowNodeEventAdapter = {
  id: string;
  getData: () => Record<string, unknown>;
  getPosition: () => { x: number; y: number };
  setPosition: (x: number, y: number) => void;
  getLabel: () => string;
};

const MAX_HISTORY = 100;
/** 层叠块：白色薄板夹一条彩色薄带，读起来是「一沓数据层」而不是实心方块 */
const SLAB_RADIUS = 12;
/** 各层厚度（自下而上：白板 / 彩带 / 顶盖） */
const LAYER_WHITE = 10;
const LAYER_ACCENT = 8;
const LAYER_GAP = 3;
const LAYER_TOP = 12;
/** 层叠块总高（顶盖顶面所在 z），端口与名牌都按它定位 */
const SLAB_TOP_Z = LAYER_WHITE + LAYER_GAP + LAYER_ACCENT + LAYER_GAP + LAYER_TOP;
/** 彩带相对白板的内收量：内收才只在层缝里露出一条细线，外放会变成一圈 U 形框 */
const ACCENT_INSET = 7;
/** 玻璃展台比块体外扩的边距 */
const PLATE_MARGIN = 22;
/** 展台厚度 */
const PLATE_DEPTH = 3;
/** 地面名牌离展台底边的距离 */
const PILL_GAP = 10;

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cssValue(element: HTMLElement, name: string, fallback: string): string {
  return getComputedStyle(element).getPropertyValue(name).trim() || fallback;
}

function toThreeColor(value: string, element: HTMLElement, fallback: string): THREE.Color {
  const resolved = value.startsWith("var(")
    ? cssValue(element, value.slice(4, -1).split(",")[0].trim(), fallback)
    : value;
  try {
    return new THREE.Color(resolved);
  } catch {
    return new THREE.Color(fallback);
  }
}

function roundedShape(width: number, height: number, radius: number, diamond: boolean): THREE.Shape {
  const shape = new THREE.Shape();
  const hw = width / 2;
  const hh = height / 2;
  if (diamond) {
    shape.moveTo(0, hh);
    shape.lineTo(hw, 0);
    shape.lineTo(0, -hh);
    shape.lineTo(-hw, 0);
    shape.closePath();
    return shape;
  }
  const r = Math.min(radius, hw / 2, hh / 2);
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  shape.closePath();
  return shape;
}

/**
 * ReFlowGraph 的 Three.js 内核。宿主只依赖 `FlowGraphEngine` 协定；
 * nodeComponent 是 X6 专属选项，在此内核中忽略并使用内置卡片。
 */
export class FlowGraphEngine25D implements FlowGraphEngineContract {
  readonly graph: FlowEngineGraph;

  private readonly options: FlowEngineOptions;
  private readonly container: HTMLElement;
  private readonly renderer!: THREE.WebGLRenderer;
  private readonly selectionRect = document.createElement("div");
  private readonly scene = new THREE.Scene();
  private readonly camera!: THREE.OrthographicCamera;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly nodeTypes: FlowNodeTypeDef[];
  private readonly diamondTypes: readonly string[];
  private readonly nodeLayer = new THREE.Group();
  private readonly edgeLayer = new THREE.Group();
  private readonly gridLayer = new THREE.Group();
  private readonly nodes = new Map<string, FlowNode>();
  private readonly edges = new Map<string, FlowEdge>();
  private readonly visuals = new Map<string, NodeVisual>();
  private readonly nodeViews = new Map<string, NodeView>();
  private readonly edgeViews = new Map<string, EdgeView>();
  private readonly selected = new Set<string>();
  private readonly listeners = new Map<string, Set<FlowEngineHandler>>();
  private readonly history: EngineSnapshot[] = [];
  private readonly future: EngineSnapshot[] = [];
  private readonly imageCache = new Map<string, HTMLImageElement>();
  private readonly minimap?: HTMLCanvasElement;
  private resizeObserver?: ResizeObserver;
  private themeObserver?: MutationObserver;
  private readonly handlers: FlowEngineHandlers;
  private readonly interaction = { panning: true, zoom: true, wheelZoomRequiresModifier: true, nodeDraggable: true };
  private dragging?: DragState;
  private connectionPreview?: THREE.Line;
  private historyDisabled = false;
  private batchDepth = 0;
  private batchStart?: EngineSnapshot;
  private batchHistoryDisabled = false;
  private positionChangeBatch = 0;
  private readonlyMode = false;
  private gridVisible: boolean;
  private scale = 1;
  /** 首次装图是否已 fit；之后 resize 不再 fit，避免重置用户缩放 */
  private initialFitDone = false;
  private center = { x: 0, y: 0 };
  private traceEnabled = false;
  private traced = { up: new Set<string>(), down: new Set<string>() };
  private activeEdges = new Set<string>();
  private squirrelAnimation = false;
  private squirrelLayer: SVGSVGElement | null = null;
  private squirrelTracks = new Map<string, SVGPathElement>();
  private courierVisibility?: ReturnType<typeof observeCourierVisibility>;
  private pendingInitialFit = true;
  private renderFrame = 0;
  private disposed = false;
  private pointerDownHit?: EntityHit;
  private hoveredNodeId?: string;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private activePointerId?: number;

  constructor(options: FlowEngineOptions) {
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
    this.scale = 1;

    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    try {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.domElement.className = "flow-25d-canvas";
      this.renderer.domElement.setAttribute("aria-label", "流程图画布");
      this.renderer.domElement.tabIndex = 0;
      Object.assign(this.renderer.domElement.style, { display: "block", width: "100%", height: "100%", touchAction: "none" });
      this.container.appendChild(this.renderer.domElement);
      this.courierVisibility = observeCourierVisibility(this.container, () => this.squirrelLayer);
      this.selectionRect.className = "flow-25d-selection";
      Object.assign(this.selectionRect.style, {
        display: "none", position: "absolute", zIndex: "2", pointerEvents: "none",
        border: "1px solid var(--brand-500)",
        background: "color-mix(in srgb, var(--brand-500) 12%, transparent)",
      });
      this.container.appendChild(this.selectionRect);

      const width = Math.max(1, this.container.clientWidth);
      const height = Math.max(1, this.container.clientHeight);
      this.camera = new THREE.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 5000);
      this.camera.up.set(0, 1, 0);
      this.scene.add(new THREE.AmbientLight(0xffffff, 1.7));
      const light = new THREE.DirectionalLight(0xffffff, 1.8);
      light.position.set(-240, 340, 900);
      this.scene.add(light);
      this.scene.add(this.gridLayer, this.edgeLayer, this.nodeLayer);

      if (options.minimapContainer) {
        this.minimap = document.createElement("canvas");
        this.minimap.className = "flow-25d-minimap";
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
        showGrid: () => { this.gridVisible = true; this.buildGrid(); this.render(); return this.graph; },
        hideGrid: () => { this.gridVisible = false; this.clearGroup(this.gridLayer); this.render(); return this.graph; },
        disableHistory: () => { this.historyDisabled = true; return this.graph; },
        enableHistory: () => { this.historyDisabled = false; return this.graph; },
        cleanHistory: () => { this.history.length = 0; this.future.length = 0; this.emitHistory(); return this.graph; },
      };

      this.bindEvents();
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
      this.themeObserver = new MutationObserver(() => {
        if (this.disposed) return;
        this.rebuildAll();
        this.buildGrid();
      });
      const themeAttributes = { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-vxe-ui-theme"] };
      this.themeObserver.observe(document.documentElement, themeAttributes);
      if (document.body && document.body !== document.documentElement) this.themeObserver.observe(document.body, themeAttributes);
      this.themeObserver.observe(this.container, themeAttributes);
      this.resize();
      this.handlers.onReady?.(this);
    } catch (error) {
      this.dispose();
      throw error;
    }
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
  }

  setData(data: FlowGraphData): void {
    const wasHistoryDisabled = this.historyDisabled;
    this.releaseActivePointer();
    this.dragging = undefined;
    this.pointerDownHit = undefined;
    this.historyDisabled = true;
    this.nodes.clear();
    this.edges.clear();
    this.visuals.clear();
    this.selected.clear();
    (data.nodes ?? []).forEach((node) => {
      const def = resolveFlowType(this.nodeTypes, node.type);
      const diamond = isDiamondType(node.type, this.diamondTypes);
      const presentation = (node.data?.presentation ?? {}) as { summary?: string; badges?: string[] };
      this.nodes.set(node.id, { ...copy(node), x: node.x ?? 0, y: node.y ?? 0, data: copy(node.data ?? {}) });
      this.visuals.set(node.id, {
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
      });
    });
    (data.edges ?? []).forEach((edge) => {
      const normalized = copy(edge);
      const from = this.nodes.get(edge.from);
      const to = this.nodes.get(edge.to);
      if (from && to) {
        const fromVisual = this.visuals.get(from.id)!;
        const toVisual = this.visuals.get(to.id)!;
        const ports = pickFlowPorts({ x: from.x, y: from.y }, { x: to.x, y: to.y }, edge.fromPort, edge.toPort, {
          fromType: from.type, toType: to.type, diamondTypes: this.diamondTypes,
          fromSize: { width: fromVisual.width, height: fromVisual.height },
          toSize: { width: toVisual.width, height: toVisual.height },
        });
        normalized.fromPort = ports.fromPort;
        normalized.toPort = ports.toPort;
      }
      this.edges.set(edge.id, normalized);
    });
    this.history.length = 0;
    this.future.length = 0;
    this.activeEdges = new Set([...this.activeEdges].filter((id) => this.edges.has(id)));
    this.refreshTrace();
    this.historyDisabled = wasHistoryDisabled;
    this.rebuildAll();
    this.fitInitialView();
    this.initialFitDone = true;
    this.emitSelection();
    this.emit("cell:added", { cells: [...this.nodes.values(), ...this.edges.values()] });
    this.emit("cell:changed", { cells: [...this.nodes.values(), ...this.edges.values()] });
    this.emitChange();
    this.emitHistory();
  }

  getData(): FlowGraphData {
    return { nodes: [...this.nodes.values()].map(copy), edges: [...this.edges.values()].map(copy) };
  }

  addNode(type: string, x?: number, y?: number): FlowNode | null {
    if (this.readonlyMode) return null;
    const def = resolveFlowType(this.nodeTypes, type);
    const same = [...this.nodes.values()].filter((node) => node.type === type).length;
    const diamond = isDiamondType(type, this.diamondTypes);
    const width = diamond ? DIAMOND_SIZE : NODE_WIDTH;
    const height = diamond ? DIAMOND_SIZE : NODE_HEIGHT;
    const center = x == null || y == null ? this.findOpenSpot(width, height) : { x, y };
    const node: FlowNode = {
      id: makeId("node"), type, label: same ? `${def.label} ${same + 1}` : def.label,
      x: Math.round(center.x - width / 2), y: Math.round(center.y - height / 2), data: {},
    };
    const before = this.captureSnapshot();
    this.nodes.set(node.id, node);
    this.visuals.set(node.id, {
      width, height, diamond, color: def.color ?? DEFAULT_NODE_COLOR,
      icon: def.path ?? resolveFlowIcon(type), image: def.image ?? "", typeLabel: def.label,
      strokeColor: "", strokeWidth: 1.5, stateText: "", looping: false, summary: "", badges: [],
    });
    this.rebuildAll();
    this.record(before);
    this.emit("cell:added", { cell: copy(node) });
    this.emitChange();
    this.setSelection([node.id]);
    return copy(node);
  }

  /**
   * 在两个已有节点之间建立一条连线（脚本化建图，供「追加步骤 / 插入步骤」用）。
   *
   * <p>端口缺省时按两端相对位置与节点形状选择；方向不合法或端点不存在时返回 null。
   * 与交互连线不同，这里不触发 `edge:connected`，避免宿主的「新连线」处理器
   * 覆盖调用方刚设好的语义（异常边 / 条件边）。</p>
   *
   * @param patch 连线业务参数
   * @returns 新建连线的业务数据
   */
  addEdge(patch: FlowEdgeCreatePatch): FlowEdge | null {
    if (this.readonlyMode || patch.from === patch.to) return null;
    const from = this.nodes.get(patch.from);
    const to = this.nodes.get(patch.to);
    if (!from || !to) return null;
    const fromVisual = this.visuals.get(patch.from)!;
    const toVisual = this.visuals.get(patch.to)!;
    const ports = pickFlowPorts({ x: from.x, y: from.y }, { x: to.x, y: to.y }, patch.fromPort, patch.toPort, {
      fromType: from.type, toType: to.type, diamondTypes: this.diamondTypes,
      fromSize: { width: fromVisual.width, height: fromVisual.height },
      toSize: { width: toVisual.width, height: toVisual.height },
    });
    if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) return null;
    const id = patch.id ?? makeId("edge");
    if (this.edges.has(id)) return null;
    const before = this.captureSnapshot();
    const edge: FlowEdge = {
      id, from: patch.from, to: patch.to, fromPort: ports.fromPort, toPort: ports.toPort,
      kind: patch.kind ?? "normal", label: patch.label ?? "", transfer: patch.transfer !== false,
      data: copy(patch.data ?? {}),
    };
    this.edges.set(id, edge);
    this.rebuildEdges();
    this.record(before);
    this.emit("cell:added", { cell: copy(edge) });
    this.emitChange();
    return copy(edge);
  }

  /**
   * 把一组操作并入同一次撤销记录。
   *
   * <p>2.5D 没有 X6 的 History 分组，改为回调期间暂停逐条记录、结束时只落一条快照。
   * 嵌套调用只由最外层收尾，保证「插入步骤 + 自动布局」仍是一次撤销。</p>
   *
   * @param _name 批次名（X6 用于历史面板展示；2.5D 不区分）
   * @param fn 批量操作
   */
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
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.plane, hit)) return { x: 0, y: 0 };
    return { x: hit.x, y: -hit.y };
  }

  updateNode(id: string, patch: {
    label?: string; data?: Record<string, unknown>; color?: string; iconPath?: string; image?: string;
    strokeColor?: string; strokeWidth?: number; stateText?: string; looping?: boolean;
  }): void {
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
      const fromVisual = this.visuals.get(nextFrom)!;
      const toVisual = this.visuals.get(nextTo)!;
      const ports = pickFlowPorts({ x: from.x, y: from.y }, { x: to.x, y: to.y }, patch.fromPort ?? fromPort, patch.toPort ?? toPort, {
        fromType: from.type, toType: to.type, diamondTypes: this.diamondTypes,
        fromSize: { width: fromVisual.width, height: fromVisual.height },
        toSize: { width: toVisual.width, height: toVisual.height },
      });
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
    if (!id) {
      if (!this.activeEdges.size) return;
      this.activeEdges.clear();
      this.rebuildEdges();
      return;
    }
    if (!this.edges.has(id) || this.activeEdges.has(id) === active) return;
    active ? this.activeEdges.add(id) : this.activeEdges.delete(id);
    this.rebuildEdges();
  }

  setSquirrelAnimation(enabled: boolean): void {
    if (this.squirrelAnimation === enabled) return;
    this.squirrelAnimation = enabled;
    this.render();
  }

  setTraceEnabled(on: boolean): void {
    this.traceEnabled = on;
    this.refreshTrace();
    this.rebuildEdges();
  }

  removeNodes(ids: string[]): number {
    if (this.readonlyMode) return 0;
    const deletable = [...new Set(ids)].filter((id) => {
      const node = this.nodes.get(id);
      return !!node && !resolveFlowType(this.nodeTypes, node.type).fixed;
    });
    if (!deletable.length) return 0;
    const before = this.captureSnapshot();
    const edgesToRemove = [...this.edges.values()].filter((edge) => deletable.includes(edge.from) || deletable.includes(edge.to));
    deletable.forEach((id) => { this.nodes.delete(id); this.visuals.delete(id); this.selected.delete(id); });
    edgesToRemove.forEach((edge) => {
      this.edges.delete(edge.id);
      this.selected.delete(edge.id);
      this.activeEdges.delete(edge.id);
    });
    this.rebuildAll();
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
    const cells = removed.map((id) => this.edges.get(id)!).map(copy);
    removed.forEach((id) => { this.edges.delete(id); this.selected.delete(id); this.activeEdges.delete(id); });
    this.rebuildEdges();
    this.record(before);
    cells.forEach((cell) => this.emit("cell:removed", { cell }));
    this.emitChange();
    this.emitSelection();
    return removed.length;
  }

  removeSelected(): number {
    const ids = [...this.selected];
    const nodeIds = ids.filter((id) => this.nodes.has(id));
    const edgeIds = ids.filter((id) => this.edges.has(id));
    return this.removeNodes(nodeIds) + this.removeEdges(edgeIds);
  }

  copySelected(cut: boolean): void {
    const ids = [...this.selected];
    const selectedNodes = [...this.nodes.values()].filter((node) => ids.includes(node.id));
    const nodeIds = new Set(selectedNodes.map((node) => node.id));
    const selectedEdges = [...this.edges.values()].filter((edge) =>
      ids.includes(edge.id) || nodeIds.has(edge.from) || nodeIds.has(edge.to));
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
    const copiedVisuals = new Map<string, NodeVisual>();
    const copiedNodes = clipboard.data.nodes.map((node) => {
      const id = makeId("node");
      idMap.set(node.id, id);
      const copiedVisual = clipboard.visuals.get(node.id);
      if (copiedVisual) copiedVisuals.set(id, { ...copiedVisual, badges: [...copiedVisual.badges] });
      return { ...copy(node), id, x: node.x + 24, y: node.y + 24 };
    });
    copiedNodes.forEach((node) => {
      const def = resolveFlowType(this.nodeTypes, node.type);
      const diamond = isDiamondType(node.type, this.diamondTypes);
      this.nodes.set(node.id, node);
      const copiedVisual = copiedVisuals.get(node.id);
      this.visuals.set(node.id, copiedVisual ? { ...copiedVisual, badges: [...copiedVisual.badges] } : {
        width: diamond ? DIAMOND_SIZE : NODE_WIDTH, height: diamond ? DIAMOND_SIZE : NODE_HEIGHT, diamond,
        color: def.color ?? DEFAULT_NODE_COLOR, icon: def.path ?? resolveFlowIcon(node.type), image: def.image ?? "",
        typeLabel: def.label, strokeColor: "", strokeWidth: 1.5, stateText: "", looping: false,
        summary: "", badges: [],
      });
    });
    const copiedEdges = clipboard.data.edges.map((edge) => ({
      ...copy(edge), id: makeId("edge"), from: idMap.get(edge.from) ?? edge.from, to: idMap.get(edge.to) ?? edge.to,
    }));
    copiedEdges.forEach((edge) => this.edges.set(edge.id, edge));
    this.rebuildAll();
    this.record(before);
    copiedNodes.forEach((node) => this.emit("cell:added", { cell: copy(node) }));
    copiedEdges.forEach((edge) => this.emit("cell:added", { cell: copy(edge) }));
    this.emitChange();
    this.setSelection([...copiedNodes.map((node) => node.id), ...copiedEdges.map((edge) => edge.id)]);
  }

  private clipboard?: EngineSnapshot;

  selectNode(id: string): void {
    if (!this.nodes.has(id)) return;
    this.setSelection([id]);
  }

  getSelectedNodeIds(): string[] { return [...this.selected].filter((id) => this.nodes.has(id)); }
  clearSelection(): void { this.setSelection([]); }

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
      const first = sorted[0].node.x; const last = sorted[sorted.length - 1].node.x;
      sorted.forEach((b, i) => { b.node.x = first + (last - first) * i / (sorted.length - 1); });
    }
    if (mode === "distribute-y") {
      const sorted = [...bounds].sort((a, b) => a.node.y - b.node.y);
      const first = sorted[0].node.y; const last = sorted[sorted.length - 1].node.y;
      sorted.forEach((b, i) => { b.node.y = first + (last - first) * i / (sorted.length - 1); });
    }
    bounds.forEach(({ node }) => { node.x = Math.round(node.x); node.y = Math.round(node.y); });
    this.rebuildAll();
    this.emitPositionChanges(before.data);
    this.record(before);
    this.emitChange();
  }

  focusNode(id: string): void {
    const node = this.nodes.get(id); const visual = this.visuals.get(id);
    if (!node || !visual) return;
    this.center = { x: node.x + visual.width / 2, y: node.y + visual.height / 2 };
    this.selectNode(id);
    this.updateCamera();
    this.render();
  }

  nodeClientRect(id: string): { left: number; top: number; width: number; height: number } | null {
    const node = this.nodes.get(id); const visual = this.visuals.get(id);
    if (!node || !visual) return null;
    const points = [
      this.project(node.x, node.y), this.project(node.x + visual.width, node.y),
      this.project(node.x, node.y + visual.height), this.project(node.x + visual.width, node.y + visual.height),
    ];
    const rect = this.renderer.domElement.getBoundingClientRect();
    const xs = points.map((point) => point.x + rect.left); const ys = points.map((point) => point.y + rect.top);
    const left = Math.min(...xs); const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }

  showEdgeTools(id: string): void { if (this.edges.has(id)) this.setSelection([id]); }
  clearEdgeTools(): void { /* 2.5D 内核使用选中态提供连线编辑入口，不额外挂载 X6 工具组。 */ }

  zoomBy(delta: number): void { this.setScale(this.scale * (1 + delta)); }
  resetZoom(): void { this.setScale(1); }
  getScale(): number { return this.scale; }

  fit(): void {
    // 层叠块垫了玻璃展台、正下方还有贴地名牌，取景必须把这两者也算进画面，否则边缘节点被裁掉
    const inset = PLATE_MARGIN + 14;
    const all = [...this.nodes.values()].map((node) => {
      const visual = this.visuals.get(node.id)!;
      return { left: node.x - inset, top: node.y - inset, right: node.x + visual.width + inset, bottom: node.y + visual.height + inset };
    });
    if (!all.length) return;
    const left = Math.min(...all.map((box) => box.left)); const right = Math.max(...all.map((box) => box.right));
    const top = Math.min(...all.map((box) => box.top)); const bottom = Math.max(...all.map((box) => box.bottom));
    const width = Math.max(1, this.container.clientWidth); const height = Math.max(1, this.container.clientHeight);
    this.center = { x: (left + right) / 2, y: (top + bottom) / 2 };
    this.updateCamera();
    const projected = all.flatMap((box) => [
      this.project(box.left, box.top), this.project(box.right, box.top),
      this.project(box.left, box.bottom), this.project(box.right, box.bottom),
    ]);
    const xs = projected.map((point) => point.x); const ys = projected.map((point) => point.y);
    const viewWidth = Math.max(...xs) - Math.min(...xs);
    const viewHeight = Math.max(...ys) - Math.min(...ys);
    const ratio = Math.min((width - 96) / Math.max(1, viewWidth), (height - 96) / Math.max(1, viewHeight));
    const rect = this.renderer.domElement.getBoundingClientRect();
    const midpoint = this.toLocalPoint(rect.left + (Math.min(...xs) + Math.max(...xs)) / 2, rect.top + (Math.min(...ys) + Math.max(...ys)) / 2);
    this.center = midpoint;
    this.setScale(Math.min(1.2, this.scale * Math.max(0, ratio)));
  }

  fitCenter(): void { if (!this.nodes.size && !this.edges.size) return; this.fit(); }

  /**
   * 首次有数据时把相机对准全图。
   *
   * <p>2.5D 的世界原点是画布中心，而 X6 以左上角为原点：同一份 `FlowGraphData`
   * 在切换内核或首次挂载后若不重新取景，节点会整体偏出可视区。只在首次灌图
   * （含切换内核后重建实例）时执行一次，之后尊重宿主的缩放与平移。</p>
   */
  private fitInitialView(): void {
    if (!this.pendingInitialFit || !this.nodes.size) return;
    if (this.container.clientWidth <= 0 || this.container.clientHeight <= 0) return;
    this.pendingInitialFit = false;
    this.fit();
  }

  tidy(): number {
    const nodes = [...this.nodes.values()];
    if (nodes.length < 2) return 0;
    const layers = flowLayers(nodes.map((node) => ({ id: node.id, x: node.x })), [...this.edges.values()]);
    const firstLayer = layers[0] ?? [];
    const anchorX = Math.min(...firstLayer.map((id) => {
      const node = this.nodes.get(id)!; return node.x + this.visuals.get(id)!.width / 2;
    }));
    const anchorY = Math.min(...firstLayer.map((id) => this.nodes.get(id)!.y));
    const stepX = NODE_WIDTH + TIDY_GAP_X;
    const stepY = Math.max(...nodes.map((node) => this.visuals.get(node.id)!.height)) + TIDY_GAP_Y;
    const before = this.captureSnapshot();
    layers.forEach((layer, row) => layer.forEach((id, col) => {
      const node = this.nodes.get(id)!; const visual = this.visuals.get(id)!;
      node.x = Math.round(anchorX + (col - (layer.length - 1) / 2) * stepX - visual.width / 2);
      node.y = Math.round(anchorY + row * stepY);
    }));
    this.rebuildAll();
    this.emitPositionChanges(before.data);
    this.record(before);
    this.emitChange();
    this.fit();
    return nodes.length;
  }

  checkStructure(startType = "start", endType = "end"): FlowStructureIssue[] {
    return checkFlowStructure(this.getData(), startType, endType);
  }

  undo(): void {
    if (this.readonlyMode || !this.history.length) return;
    this.future.push(this.captureSnapshot());
    const previous = this.getData();
    this.loadSnapshot(this.history.pop()!);
    this.emitSnapshotChanges(previous);
    this.emitSelection(); this.emitChange(); this.emitHistory();
  }

  redo(): void {
    if (this.readonlyMode || !this.future.length) return;
    this.history.push(this.captureSnapshot());
    const previous = this.getData();
    this.loadSnapshot(this.future.pop()!);
    this.emitSnapshotChanges(previous);
    this.emitSelection(); this.emitChange(); this.emitHistory();
  }

  canUndo(): boolean { return this.history.length > 0; }
  canRedo(): boolean { return this.future.length > 0; }

  toJSON(): Record<string, unknown> {
    const data = this.getData();
    return { nodes: copy(data.nodes), edges: copy(data.edges) };
  }

  fromJSON(json: unknown): void {
    if (!json || typeof json !== "object" || !Array.isArray((json as FlowGraphData).nodes) || !Array.isArray((json as FlowGraphData).edges)) return;
    this.setData(json as FlowGraphData);
  }

  exportPNG(filename = "flow.png"): void {
    this.render();
    this.renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob); const link = document.createElement("a");
      link.href = url; link.download = filename.endsWith(".png") ? filename : `${filename}.png`;
      link.click(); URL.revokeObjectURL(url);
    }, "image/png");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.renderFrame);
    this.resizeObserver?.disconnect();
    this.themeObserver?.disconnect();
    this.unbindEvents();
    this.releaseActivePointer();
    this.minimap?.removeEventListener("click", this.onMinimapClick);
    this.minimap?.remove();
    this.clearGroup(this.nodeLayer); this.clearGroup(this.edgeLayer); this.clearGroup(this.gridLayer);
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.selectionRect.remove();
    this.squirrelLayer?.remove();
    this.squirrelLayer = null;
    this.squirrelTracks.clear();
    this.courierVisibility?.disconnect();
    this.listeners.clear();
    this.imageCache.forEach((image) => {
      image.onload = null;
      image.onerror = null;
      if (!image.complete) image.src = "";
    });
    this.imageCache.clear();
  }

  private addListeners(name: string, handler: FlowEngineHandler): void {
    name.split(",").map((part) => part.trim()).filter(Boolean).forEach((eventName) => {
      const set = this.listeners.get(eventName) ?? new Set<FlowEngineHandler>();
      set.add(handler); this.listeners.set(eventName, set);
    });
  }

  private removeListeners(name: string, handler?: FlowEngineHandler): void {
    name.split(",").map((part) => part.trim()).filter(Boolean).forEach((eventName) => {
      if (!handler) this.listeners.delete(eventName);
      else {
        const set = this.listeners.get(eventName); set?.delete(handler);
        if (!set?.size) this.listeners.delete(eventName);
      }
    });
  }

  private emit(name: string, ...args: unknown[]): void {
    this.listeners.get(name)?.forEach((handler) => handler(...args));
  }

  private emitChange(): void {
    const data = this.getData();
    this.handlers.onChange?.(data);
    this.emit("change", data);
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
    this.rebuildEdges();
    this.refreshSelectionStyle();
  }

  private emitSnapshotChanges(previous: FlowGraphData): void {
    const next = this.getData();
    const previousNodes = new Map(previous.nodes.map((node) => [node.id, node]));
    const nextNodes = new Map(next.nodes.map((node) => [node.id, node]));
    const previousEdges = new Map(previous.edges.map((edge) => [edge.id, edge]));
    const nextEdges = new Map(next.edges.map((edge) => [edge.id, edge]));
    this.positionChangeBatch += 1;
    try {
      previousNodes.forEach((node, id) => { if (!nextNodes.has(id)) this.emit("cell:removed", { cell: copy(node) }); });
      previousEdges.forEach((edge, id) => { if (!nextEdges.has(id)) this.emit("cell:removed", { cell: copy(edge) }); });
      nextNodes.forEach((node, id) => {
        const before = previousNodes.get(id);
        const current = this.nodes.get(id)!;
        if (!before) {
          this.emit("cell:added", { cell: copy(current) });
          return;
        }
        if (before.x !== node.x || before.y !== node.y) {
          const adapter = this.nodeEventAdapter(current);
          this.emit("node:change:position", {
            node: adapter, model: adapter, e: undefined,
            position: { x: node.x, y: node.y }, deltaX: node.x - before.x, deltaY: node.y - before.y,
          });
          if (before.x !== current.x || before.y !== current.y) this.emit("node:moved", { node: adapter, e: undefined });
        }
        if (JSON.stringify(before) !== JSON.stringify(current)) this.emit("cell:changed", { cell: copy(current) });
      });
      nextEdges.forEach((edge, id) => {
        const before = previousEdges.get(id);
        const current = this.edges.get(id)!;
        if (!before) this.emit("cell:added", { cell: copy(current) });
        else if (JSON.stringify(before) !== JSON.stringify(current)) this.emit("cell:changed", { cell: copy(current) });
      });
    } finally {
      this.positionChangeBatch -= 1;
    }
  }

  private emitPositionChanges(previous: FlowGraphData, event?: Event, completed = true): void {
    const previousNodes = new Map(previous.nodes.map((node) => [node.id, node]));
    this.positionChangeBatch += 1;
    try {
      this.nodes.forEach((node, id) => {
        const before = previousNodes.get(id);
        if (!before || (before.x === node.x && before.y === node.y)) return;
        const adapter = this.nodeEventAdapter(node);
        this.emit("node:change:position", {
          node: adapter, model: adapter, e: event,
          position: { x: node.x, y: node.y }, deltaX: node.x - before.x, deltaY: node.y - before.y,
        });
        const moved = before.x !== node.x || before.y !== node.y;
        if (completed && moved) this.emit("node:moved", { node: adapter, e: event });
        if (JSON.stringify(before) !== JSON.stringify(node)) this.emit("cell:changed", { cell: copy(node) });
      });
    } finally {
      this.positionChangeBatch -= 1;
    }
  }

  private setSelection(ids: string[]): void {
    this.selected.clear();
    ids.forEach((id) => { if (this.nodes.has(id) || this.edges.has(id)) this.selected.add(id); });
    this.emitSelection();
  }

  private record(before: EngineSnapshot): void {
    if (this.historyDisabled) return;
    const previous = JSON.stringify({ data: before.data, visuals: [...before.visuals] });
    const currentSnapshot = this.captureSnapshot();
    const current = JSON.stringify({ data: currentSnapshot.data, visuals: [...currentSnapshot.visuals] });
    if (previous === current) return;
    this.history.push(before);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.future.length = 0;
    this.emitHistory();
  }

  private captureSnapshot(): EngineSnapshot {
    return {
      data: this.getData(),
      visuals: new Map([...this.visuals].map(([id, visual]) => [id, { ...visual, badges: [...visual.badges] }])),
    };
  }

  private loadSnapshot(snapshot: EngineSnapshot): void {
    const historyDisabled = this.historyDisabled;
    this.historyDisabled = true;
    this.nodes.clear(); this.edges.clear(); this.visuals.clear();
    snapshot.data.nodes.forEach((node) => {
      const def = resolveFlowType(this.nodeTypes, node.type); const diamond = isDiamondType(node.type, this.diamondTypes);
      this.nodes.set(node.id, copy(node));
      const visual = snapshot.visuals.get(node.id);
      this.visuals.set(node.id, visual ? { ...visual, badges: [...visual.badges] } : {
        width: diamond ? DIAMOND_SIZE : NODE_WIDTH, height: diamond ? DIAMOND_SIZE : NODE_HEIGHT, diamond,
        color: def.color ?? DEFAULT_NODE_COLOR, icon: def.path ?? resolveFlowIcon(node.type), image: def.image ?? "",
        typeLabel: def.label, strokeColor: "", strokeWidth: 1.5, stateText: "", looping: false,
        summary: "", badges: [],
      });
    });
    snapshot.data.edges.forEach((edge) => this.edges.set(edge.id, copy(edge)));
    this.activeEdges = new Set([...this.activeEdges].filter((id) => this.edges.has(id)));
    for (const id of this.selected) {
      if (!this.nodes.has(id) && !this.edges.has(id)) this.selected.delete(id);
    }
    this.refreshTrace();
    this.historyDisabled = historyDisabled;
    this.rebuildAll();
  }

  private rebuildAll(): void {
    this.clearGroup(this.nodeLayer);
    this.nodeViews.clear();
    this.nodes.forEach((_, id) => this.rebuildNode(id));
    this.rebuildEdges();
    this.refreshSelectionStyle();
    this.render();
  }

  private rebuildNode(id: string): void {
    const node = this.nodes.get(id); const visual = this.visuals.get(id);
    if (!node || !visual) return;
    const old = this.nodeViews.get(id);
    if (old) { this.disposeObject(old.group); this.nodeLayer.remove(old.group); this.nodeViews.delete(id); }
    const group = new THREE.Group();
    group.position.set(node.x + visual.width / 2, -(node.y + visual.height / 2), 0);
    group.userData = { kind: "node", id } satisfies EntityHit;
    const color = toThreeColor(visual.color, this.container, "#4f7cff");
    const modelKind = this.nodeModelKind(node);
    if (modelKind === "slab") {
      /*
       * 等距展台造型：玻璃托板 + 白/彩交替层叠块 + 贴地渐变名牌。
       * 参考图的语言是「浅色平台 → 层叠数据块 → 地面彩色标签」，这里一一对应；
       * 块体本身不带文字，信息全部交给地面名牌，避免在斜面上压字。
       */
      this.addSlabStack(group, visual, color, id);
      const pill = this.makeNodePill(node, visual);
      pill.userData = { kind: "node", id } satisfies EntityHit;
      group.add(pill);
    } else {
      // 非卡片模型：立体造型 + 顶部浮动标签（造型信息量小，文字单独承载）
      // visual.color 可能是 `var(--status-success)` 这类 CSS 变量串，three 不认；
      // 必须先用容器上下文解析成真实色值（与卡片路径的 toThreeColor 同口径）。
      const built = buildNodeModel(modelKind, {
        color: toThreeColor(visual.color, this.container, "#4f7cff").getStyle(),
        width: visual.width,
        height: visual.height,
      });
      built.group.traverse((object) => {
        if ((object as THREE.Mesh).isMesh) object.userData = { kind: "node", id } satisfies EntityHit;
      });
      group.add(built.group);
      const label = this.makeNodePill(node, visual);
      label.userData = { kind: "node", id } satisfies EntityHit;
      group.add(label);
    }

    const outlineGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-visual.width / 2 - 3, -visual.height / 2 - 3, SLAB_TOP_Z + 2),
      new THREE.Vector3(visual.width / 2 + 3, -visual.height / 2 - 3, SLAB_TOP_Z + 2),
      new THREE.Vector3(visual.width / 2 + 3, visual.height / 2 + 3, SLAB_TOP_Z + 2),
      new THREE.Vector3(-visual.width / 2 - 3, visual.height / 2 + 3, SLAB_TOP_Z + 2),
      new THREE.Vector3(-visual.width / 2 - 3, -visual.height / 2 - 3, SLAB_TOP_Z + 2),
    ]);
    const outline = new THREE.Line(outlineGeometry, new THREE.LineDashedMaterial({ color: toThreeColor("var(--brand-500)", this.container, "#4f7cff"), dashSize: 7, gapSize: 4, linewidth: 2 }));
    outline.computeLineDistances(); outline.visible = this.selected.has(id); group.add(outline);
    if (visual.strokeColor) {
      const statusOutline = new THREE.Line(outlineGeometry.clone(), new THREE.LineBasicMaterial({ color: toThreeColor(visual.strokeColor, this.container, "#4f7cff"), linewidth: visual.strokeWidth }));
      statusOutline.position.z = 0.5; group.add(statusOutline);
    }
    if (visual.looping) {
      const loopLine = new THREE.Line(outlineGeometry.clone(), new THREE.LineDashedMaterial({ color: toThreeColor("var(--brand-500)", this.container, "#4f7cff"), dashSize: 6, gapSize: 4 }));
      loopLine.computeLineDistances(); loopLine.position.z = 1; group.add(loopLine);
    }
    /*
     * 端口只在悬停 / 选中时出现：参考图是「干净的展台图」，常驻四颗小球会把它变成编辑器截图。
     * 但命中体不能跟着隐藏——否则连线拖拽会失效，所以用透明球占位、可见球做提示。
     */
    const ports = visual.diamond ? ["top", "right", "bottom"] : ["top", "right", "bottom", "left"];
    const showPorts = this.selected.has(id) || this.hoveredNodeId === id;
    ports.forEach((port) => {
      const point = this.portLocalPoint(port, visual.width, visual.height);
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(3.4, 12, 10),
        new THREE.MeshStandardMaterial({
          color: toThreeColor("var(--brand-500)", this.container, "#4f7cff"),
          roughness: 0.35,
          transparent: true,
          opacity: showPorts ? 1 : 0,
          depthWrite: showPorts,
        }),
      );
      sphere.position.set(point.x, point.y, 2);
      sphere.userData = { kind: "port", id, port } satisfies EntityHit;
      group.add(sphere);
    });
    this.nodeLayer.add(group);
    this.nodeViews.set(id, { group, outline, imageKey: visual.image });
    if (visual.image) this.loadNodeImage(visual.image, id);
  }

  /**
   * 节点模型种类：`node.data.model` 优先，其次类型定义上的缺省值；非法值回落卡片。
   */
  private nodeModelKind(node: FlowNode): NodeModelKind {
    const fromData = node.data?.model;
    const fromType = resolveFlowType(this.nodeTypes, node.type)?.model;
    const raw = String(fromData ?? fromType ?? "").trim();
    const hit = NODE_MODEL_OPTIONS.find((item) => item.value === raw);
    return (hit?.value ?? "slab") as NodeModelKind;
  }

  /**
   * 层叠块 + 玻璃展台。
   *
   * <p>参考图里每块数据都是「几层薄板摞起来」，层间露出下一层的边，侧面看是条纹而不是实心墙；
   * 底下垫一块比块体稍大的半透明玻璃托板承载。自下而上：白板 → 彩带 → 顶盖，
   * 白板与顶盖同宽，彩带四周内收，只在层缝里露出一条细色带。</p>
   */
  private addSlabStack(group: THREE.Group, visual: NodeVisual, accent: THREE.Color, id: string): void {
    const surface = toThreeColor("var(--bg-container)", this.container, "#ffffff");
    const white = surface.clone().lerp(new THREE.Color("#ffffff"), 0.5);
    const plate = (width: number, height: number, z: number, depth: number, color: THREE.Color) => {
      const geometry = new THREE.ExtrudeGeometry(
        roundedShape(width, height, SLAB_RADIUS, visual.diamond),
        { depth, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.8, bevelThickness: 0.8, curveSegments: 10 },
      );
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.02 }));
      mesh.position.z = z;
      mesh.userData = { kind: "node", id } satisfies EntityHit;
      group.add(mesh);
      return mesh;
    };

    // 玻璃托板：比块体大一圈的半透明浅色板，托住整个层叠块（参考图里那块浅色平台）
    const plateWidth = visual.width + PLATE_MARGIN * 2;
    const plateHeight = visual.height + PLATE_MARGIN * 2;
    const trayGeometry = new THREE.ExtrudeGeometry(
      roundedShape(plateWidth, plateHeight, SLAB_RADIUS + 6, visual.diamond),
      { depth: PLATE_DEPTH, bevelEnabled: true, bevelSegments: 1, bevelSize: 1, bevelThickness: 1, curveSegments: 12 },
    );
    const tray = new THREE.Mesh(
      trayGeometry,
      new THREE.MeshStandardMaterial({
        color: surface.clone().lerp(accent, 0.08),
        roughness: 0.5,
        metalness: 0.0,
        transparent: true,
        opacity: 0.66,
      }),
    );
    tray.position.z = -PLATE_DEPTH - 4;
    tray.userData = { kind: "node", id } satisfies EntityHit;
    group.add(tray);

    // 托板四角 L 形托架（参考图平台的勾边）
    const armColor = toThreeColor("var(--border-default)", this.container, "#d7dce5");
    const armLength = Math.min(22, plateWidth * 0.1);
    const hw = plateWidth / 2;
    const hh = plateHeight / 2;
    const corners: Array<[number, number, number, number]> = [
      [-hw, -hh, 1, 1], [hw, -hh, -1, 1], [-hw, hh, 1, -1], [hw, hh, -1, -1],
    ];
    corners.forEach(([x, y, sx, sy]) => {
      const arm = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x + armLength * sx, y, -PLATE_DEPTH - 4.4),
          new THREE.Vector3(x, y, -PLATE_DEPTH - 4.4),
          new THREE.Vector3(x, y + armLength * sy, -PLATE_DEPTH - 4.4),
        ]),
        new THREE.LineBasicMaterial({ color: armColor, transparent: true, opacity: 0.8 }),
      );
      arm.userData = { kind: "node", id } satisfies EntityHit;
      group.add(arm);
    });

    // 自下而上：白板 → 彩带（四周内收）→ 顶盖
    let z = 0;
    plate(visual.width, visual.height, z, LAYER_WHITE, white); z += LAYER_WHITE + LAYER_GAP;
    plate(visual.width - ACCENT_INSET * 2, visual.height - ACCENT_INSET * 2, z, LAYER_ACCENT, accent.clone()); z += LAYER_ACCENT + LAYER_GAP;
    plate(visual.width, visual.height, z, LAYER_TOP, white.clone().lerp(accent, 0.05));

    // 顶面高光 + 状态环
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 176;
    this.drawPlateFace(canvas, visual);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(visual.width - 4, visual.height - 4),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    face.position.z = SLAB_TOP_Z + 0.4;
    face.userData = { kind: "node", id } satisfies EntityHit;
    group.add(face);
  }

  /**
   * 地面名牌：斜置的渐变平行四边形 + 白字，压在层叠块正下方（参考图里贴地的彩色标签）。
   *
   * <p>名牌画成平行四边形而不是胶囊，是为了跟等距投影的块体同向——胶囊在 45° 视角下会显得歪。
   * 文字沿块体方向排布，块体本身保持纯几何，两类信息不挤同一张卡面。</p>
   */
  private makeNodePill(node: FlowNode, visual: NodeVisual): THREE.Mesh {
    const label = node.label || "";
    const second = visual.stateText || visual.summary;
    const lines = second ? [label, second] : [label];
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = lines.length > 1 ? 300 : 200;
    const skew = 26;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const accent = toThreeColor(visual.color, this.container, "#4f7cff");
      const light = accent.clone().lerp(new THREE.Color("#ffffff"), 0.28).getStyle();
      const deep = accent.clone().multiplyScalar(0.86).getStyle();
      const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      gradient.addColorStop(0, light);
      gradient.addColorStop(1, deep);
      // 平行四边形：左右两边同向斜切，与等距块体的侧壁平行
      ctx.beginPath();
      ctx.moveTo(skew + 8, 8);
      ctx.lineTo(canvas.width - 8, 8);
      ctx.lineTo(canvas.width - skew - 8, canvas.height - 8);
      ctx.lineTo(8, canvas.height - 8);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      const ink = cssValue(this.container, "--text-inverse", "#ffffff");
      const font = cssValue(this.container, "--font-family-base", "sans-serif");
      const textLeft = skew + 42;
      ctx.fillStyle = ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      if (lines.length > 1) {
        ctx.font = `600 62px ${font}`;
        this.drawEllipsis(ctx, lines[0], textLeft, canvas.height / 2 - 34, canvas.width - textLeft - 46);
        ctx.globalAlpha = 0.86;
        ctx.font = `400 44px ${font}`;
        this.drawEllipsis(ctx, lines[1], textLeft, canvas.height / 2 + 42, canvas.width - textLeft - 46);
        ctx.globalAlpha = 1;
      } else {
        ctx.font = `600 68px ${font}`;
        this.drawEllipsis(ctx, lines[0], textLeft, canvas.height / 2, canvas.width - textLeft - 46);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const pillWidth = Math.max(96, visual.width * 1.02);
    const pillHeight = pillWidth * (canvas.height / canvas.width);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(pillWidth, pillHeight),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    // 贴到块体下方的地面上（z 压到展台以下，读起来是「落在平台上」而不是「浮在半空」）
    mesh.position.set(0, -visual.height / 2 - PLATE_MARGIN - pillHeight / 2 - PILL_GAP + 6, -PLATE_DEPTH - 4);
    return mesh;
  }

  /** 顶面纹理：斜向高光 + 执行状态环（文字已挪到栈体下方的名牌） */
  private drawPlateFace(canvas: HTMLCanvasElement, visual: NodeVisual): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const ink = cssValue(this.container, "--text-inverse", "#ffffff");
    // 斜向高光：白 → 透明，顶面读作硬质塑料而不是纸片
    ctx.save();
    ctx.globalAlpha = 0.5;
    const sheen = ctx.createLinearGradient(0, 0, w * 0.9, h);
    sheen.addColorStop(0, ink);
    sheen.addColorStop(1, "transparent");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    /*
     * 状态环：执行中 / 回放完成时右上角一枚状态色圆点 + 白色对勾。
     * 与 X6 卡片同一套语言；2.5D 是 Canvas 贴图，画不了 CSS 环。
     */
    const statusColor = visual.strokeColor || (visual.looping ? cssValue(this.container, "--brand-500", "#4f7cff") : "");
    if (!statusColor) return;
    const resolved = statusColor.startsWith("var(")
      ? cssValue(this.container, statusColor.slice(4, -1).split(",")[0].trim(), "#4f7cff")
      : statusColor;
    const cx = w - 44;
    const cy = 44;
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.fillStyle = resolved;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 6.5, cy + 1);
    ctx.lineTo(cx - 1.5, cy + 6.5);
    ctx.lineTo(cx + 7.5, cy - 6);
    ctx.stroke();
  }

  private drawEllipsis(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number): void {
    if (ctx.measureText(text).width <= maxWidth) { ctx.fillText(text, x, y, maxWidth); return; }
    let output = text;
    while (output.length > 1 && ctx.measureText(`${output}…`).width > maxWidth) output = output.slice(0, -1);
    ctx.fillText(`${output}…`, x, y, maxWidth);
  }

  private drawIcon(ctx: CanvasRenderingContext2D, path: string, x: number, y: number, size: number, color: string): void {
    try {
      const p = new Path2D(path); ctx.save(); ctx.translate(x, y); ctx.scale(size / 24, size / 24);
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(p); ctx.restore();
    } catch { /* malformed custom icon: leave the icon well empty, but keep the node usable */ }
  }

  private loadNodeImage(url: string, id: string): void {
    if (this.imageCache.has(url)) return;
    const image = new Image(); image.crossOrigin = "anonymous";
    image.onload = () => {
      if (this.disposed) return;
      this.visuals.forEach((visual, nodeId) => {
        if (visual.image === url) this.rebuildNode(nodeId);
      });
      this.render();
    };
    image.onerror = () => {
      if (this.disposed) return;
      this.visuals.forEach((visual, nodeId) => {
        if (visual.image === url) this.rebuildNode(nodeId);
      });
      this.render();
    };
    this.imageCache.set(url, image);
    image.src = url;
  }

  /** 折线倒圆角：每个拐角用一段二次贝塞尔替换，返回加密后的采样点 */
  private roundedPath(corners: THREE.Vector3[], radius: number): THREE.Vector3[] {
    if (corners.length < 3 || radius <= 0) return corners;
    const output: THREE.Vector3[] = [corners[0]];
    for (let i = 1; i < corners.length - 1; i++) {
      const prev = corners[i - 1];
      const corner = corners[i];
      const next = corners[i + 1];
      const toPrev = prev.clone().sub(corner);
      const toNext = next.clone().sub(corner);
      const lenPrev = toPrev.length();
      const lenNext = toNext.length();
      if (lenPrev < 1e-3 || lenNext < 1e-3) { output.push(corner); continue; }
      const r = Math.min(radius, lenPrev / 2, lenNext / 2);
      const start = corner.clone().addScaledVector(toPrev.normalize(), r);
      const end = corner.clone().addScaledVector(toNext.normalize(), r);
      const steps = 8;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const oneMinusT = 1 - t;
        output.push(new THREE.Vector3(
          oneMinusT * oneMinusT * start.x + 2 * oneMinusT * t * corner.x + t * t * end.x,
          oneMinusT * oneMinusT * start.y + 2 * oneMinusT * t * corner.y + t * t * end.y,
          oneMinusT * oneMinusT * start.z + 2 * oneMinusT * t * corner.z + t * t * end.z,
        ));
      }
    }
    output.push(corners[corners.length - 1]);
    return output;
  }

  private rebuildEdges(): void {
    // Edge redraws can happen while a port drag is active (for example, selection or
    // trace updates). Keep the live preview out of the disposable edge group, then
    // attach it again after rebuilding the persistent edges.
    const preview = this.connectionPreview;
    if (preview) this.edgeLayer.remove(preview);
    this.clearGroup(this.edgeLayer);
    this.edgeViews.clear();
    const trace = this.traceEnabled ? this.traced : { up: new Set<string>(), down: new Set<string>() };
    this.edges.forEach((edge) => {
      const from = this.nodes.get(edge.from); const to = this.nodes.get(edge.to);
      const fv = this.visuals.get(edge.from); const tv = this.visuals.get(edge.to);
      if (!from || !to || !fv || !tv) return;
      const ports = pickFlowPorts({ x: from.x, y: from.y }, { x: to.x, y: to.y }, edge.fromPort, edge.toPort, {
        fromType: from.type, toType: to.type, diamondTypes: this.diamondTypes,
        fromSize: { width: fv.width, height: fv.height }, toSize: { width: tv.width, height: tv.height },
      });
      const a = this.portWorldPoint(from, fv, ports.fromPort); const b = this.portWorldPoint(to, tv, ports.toPort);
      /*
       * 正交折线（先横后竖 / 先竖后横）贴在网格平面上：参考图的连线是细线 + 开口 V 箭头，
       * 折点用二次贝塞尔倒圆角，避免直角处出现「断线感」。z 压到展台以下，线从块体底下穿过。
       */
      const LINE_Z = -PLATE_DEPTH - 5;
      const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      const mid = horizontal ? (a.x + b.x) / 2 : (a.y + b.y) / 2;
      const corner1 = horizontal ? new THREE.Vector3(mid, a.y, LINE_Z) : new THREE.Vector3(a.x, mid, LINE_Z);
      const corner2 = horizontal ? new THREE.Vector3(mid, b.y, LINE_Z) : new THREE.Vector3(b.x, mid, LINE_Z);
      const points = this.roundedPath(
        [new THREE.Vector3(a.x, a.y, LINE_Z), corner1, corner2, new THREE.Vector3(b.x, b.y, LINE_Z)],
        Math.min(14, Math.abs(corner2.y - corner1.y) / 2 || 14),
      );
      const colorToken = FLOW_EDGE_COLORS[edge.kind ?? "normal"];
      const isTraceUp = trace.up.has(edge.id); const isTraceDown = trace.down.has(edge.id);
      let color = toThreeColor(colorToken, this.container, "#4f7cff");
      if (isTraceUp) color = toThreeColor("var(--brand-500)", this.container, "#4f7cff");
      if (isTraceDown) color = toThreeColor("var(--status-info)", this.container, "#1b9aaa");
      const active = this.activeEdges.has(edge.id);
      const faded = this.traceEnabled && (trace.up.size > 0 || trace.down.size > 0) && !isTraceUp && !isTraceDown && !active;
      const material = edge.transfer === false
        ? new THREE.LineDashedMaterial({ color, dashSize: 8, gapSize: 5, transparent: faded, opacity: faded ? 0.24 : 1 })
        : new THREE.LineBasicMaterial({ color, transparent: faded, opacity: faded ? 0.24 : 1 });
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
      line.userData = { kind: "edge", id: edge.id } satisfies EntityHit;
      if (edge.transfer === false) line.computeLineDistances();
      this.edgeLayer.add(line);
      let activeLine: THREE.Line | undefined;
      if (active) {
        const activePoints = points.map((point) => new THREE.Vector3(point.x, point.y, point.z + 0.35));
        activeLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(activePoints),
          new THREE.LineDashedMaterial({
            color: toThreeColor("var(--brand-500)", this.container, "#4f7cff"),
            dashSize: 7,
            gapSize: 4,
            transparent: true,
            opacity: 0.95,
          }),
        );
        activeLine.userData = { kind: "edge", id: edge.id } satisfies EntityHit;
        activeLine.computeLineDistances();
        this.edgeLayer.add(activeLine);
      }
      // 开口 V 箭头：两条短线，不带填充三角，与参考图的细线箭头一致
      const tip = points[points.length - 1];
      const prev = points[points.length - 2] ?? tip;
      const direction = new THREE.Vector2(tip.x - prev.x, tip.y - prev.y);
      if (direction.lengthSq() < 1e-6) direction.set(0, -1);
      direction.normalize();
      const arrowSize = 13;
      const spread = Math.PI / 7;
      const wing = (angle: number) => {
        const dx = direction.x * Math.cos(angle) - direction.y * Math.sin(angle);
        const dy = direction.x * Math.sin(angle) + direction.y * Math.cos(angle);
        return new THREE.Vector3(tip.x - dx * arrowSize, tip.y - dy * arrowSize, LINE_Z);
      };
      const arrowGeometry = new THREE.BufferGeometry().setFromPoints([wing(spread), tip, wing(-spread)]);
      const arrow = new THREE.Line(
        arrowGeometry,
        new THREE.LineBasicMaterial({ color, transparent: faded, opacity: faded ? 0.24 : 1 }),
      );
      arrow.userData = { kind: "edge", id: edge.id } satisfies EntityHit;
      this.edgeLayer.add(arrow);
      let label: THREE.Sprite | undefined;
      if (edge.label) {
        const canvas = document.createElement("canvas"); canvas.width = 384; canvas.height = 72;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = cssValue(this.container, "--bg-container", "#ffffff"); ctx.beginPath(); ctx.roundRect(2, 2, 380, 68, 14); ctx.fill();
          ctx.fillStyle = cssValue(this.container, "--text-secondary", "#596273"); ctx.font = "26px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(edge.label, 192, 36, 360);
        }
        const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
        label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
        label.scale.set(Math.max(45, Math.min(160, edge.label.length * 9 + 20)), 22, 1);
        label.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 3);
        label.userData = { kind: "edge", id: edge.id } satisfies EntityHit;
        this.edgeLayer.add(label);
      }
      this.edgeViews.set(edge.id, { line, arrow, label, activeLine });
    });
    if (preview) this.edgeLayer.add(preview);
    this.updateActiveAnimation();
    this.render();
  }

  private updateActiveAnimation(): void {
    const hasActiveLine = [...this.edgeViews.values()].some((view) => view.activeLine);
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!hasActiveLine || reduceMotion) {
      if (this.renderFrame) cancelAnimationFrame(this.renderFrame);
      this.renderFrame = 0;
      return;
    }
    if (this.renderFrame) return;
    const animate = () => {
      this.renderFrame = 0;
      if (this.disposed || !this.container.isConnected) return;
      if (this.container.getClientRects().length && getComputedStyle(this.container).visibility !== "hidden" &&
        !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      this.edgeViews.forEach((view) => {
        if (!view.activeLine) return;
        const distance = view.activeLine.geometry.getAttribute("lineDistance") as THREE.BufferAttribute;
        let step = 0.7;
        if (distance.getX(0) + step >= 11) step -= 11;
        const values = distance.array as Float32Array;
        for (let index = 0; index < values.length; index += 1) values[index] += step;
        distance.needsUpdate = true;
      });
      this.render();
      }
      this.renderFrame = requestAnimationFrame(animate);
    };
    this.renderFrame = requestAnimationFrame(animate);
  }

  private refreshTrace(): void {
    this.traced = { up: new Set(), down: new Set() };
    if (!this.traceEnabled || this.selected.size !== 1) return;
    const id = [...this.selected][0];
    if (!this.nodes.has(id) && !this.edges.has(id)) return;
    const trace = collectTraceEdgeIds([...this.edges.values()], id, this.edges.has(id));
    this.traced = { up: new Set(trace.up), down: new Set(trace.down) };
  }

  private refreshSelectionStyle(): void {
    this.nodeViews.forEach((view, id) => { view.outline.visible = this.selected.has(id); });
    this.render();
  }

  private portLocalPoint(port: string, width: number, height: number): { x: number; y: number } {
    if (port === "top") return { x: 0, y: height / 2 };
    if (port === "right") return { x: width / 2, y: 0 };
    if (port === "left") return { x: -width / 2, y: 0 };
    return { x: 0, y: -height / 2 };
  }

  private portWorldPoint(node: FlowNode, visual: NodeVisual, port: string): THREE.Vector3 {
    const point = this.portLocalPoint(port, visual.width, visual.height);
    /*
     * 端口锚点落在块体的**地面投影**上（z 与连线同层），这样连线是贴地走的，
     * 视觉上从展台底下穿出来，与参考图里「线在地面网格上」一致。
     * y 方向按块高收进 14%，避免线头正好压在展台四角托架上。
     */
    const sideInset = visual.height * 0.14;
    const y = port === "top" ? point.y - sideInset : port === "bottom" ? point.y + sideInset : point.y;
    return new THREE.Vector3(node.x + visual.width / 2 + point.x, -(node.y + visual.height / 2) + y, -PLATE_DEPTH - 5);
  }

  private findOpenSpot(width: number, height: number): { x: number; y: number } {
    const base = { ...this.center };
    const occupied = [...this.nodes.values()].map((node) => ({ node, visual: this.visuals.get(node.id)! }));
    const fits = (x: number, y: number) => !occupied.some(({ node, visual }) =>
      Math.abs(node.x + visual.width / 2 - x) < (visual.width + width) / 2 + 24 &&
      Math.abs(node.y + visual.height / 2 - y) < (visual.height + height) / 2 + 24);
    const stepX = Math.max(NODE_WIDTH, width) + 60; const stepY = Math.max(NODE_HEIGHT, height) + 70;
    for (let ring = 0; ring < 8; ring += 1) {
      const points = ring === 0 ? [{ x: base.x, y: base.y }] : Array.from({ length: 8 }, (_, i) => ({
        x: base.x + Math.cos(Math.PI / 4 * i) * stepX * ring,
        y: base.y + Math.sin(Math.PI / 4 * i) * stepY * ring,
      }));
      const open = points.find((point) => fits(point.x, point.y)); if (open) return open;
    }
    return base;
  }

  private setScale(value: number): void {
    this.scale = Math.max(0.5, Math.min(1.5, value));
    this.updateCamera(); this.handlers.onScale?.(this.scale); this.render();
  }

  /**
   * 容器尺寸变化：只同步渲染尺寸与网格。
   *
   * <p>首次挂载才做一次 fit（此时还没有用户缩放意图）；之后的 resize 若再 fit，
   * 会把用户刚点的「放大/缩小/1:1」立刻重置回 fit 倍率——实测在 OSGi 页表现为
   * 六个工具钮点了读数恒 60%。因此后续 resize 保留当前 scale 与 center。</p>
   */
  private resize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth); const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.left = -width / 2; this.camera.right = width / 2;
    this.camera.top = height / 2; this.camera.bottom = -height / 2;
    this.camera.updateProjectionMatrix(); this.updateCamera(); this.buildGrid();
    if (!this.initialFitDone) {
      this.initialFitDone = true;
      this.fitInitialView();
    }
    this.render();
  }

  private updateCamera(): void {
    const width = Math.max(1, this.container.clientWidth); const height = Math.max(1, this.container.clientHeight);
    this.camera.zoom = this.scale;
    /*
     * 等距视角：方位 40°、仰角 45°（原先是 360/-300/1500，几乎俯视，卡面读起来是正视图）。
     * 压到 45° 后盘片栈的侧壁露出来，才像参考图里立在地面上的数据块。
     */
    this.camera.position.set(this.center.x + 660, -this.center.y - 540, 840);
    this.camera.lookAt(this.center.x, -this.center.y, 0);
    this.camera.left = -width / 2; this.camera.right = width / 2; this.camera.top = height / 2; this.camera.bottom = -height / 2;
    this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }

  private buildGrid(): void {
    this.clearGroup(this.gridLayer);
    if (!this.gridVisible) { this.render(); return; }
    /*
     * 等距网格：参考图的背景是极淡的细线格，压在块体下方当「桌面」。
     * 步长 40、透明度 0.28，太亮会抢主体，太暗又看不出透视关系。
     */
    const vertices: number[] = []; const extent = 5000; const step = 40;
    for (let i = -extent; i <= extent; i += step) {
      vertices.push(-extent, i, -40, extent, i, -40, i, -extent, -40, i, extent, -40);
    }
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    const material = new THREE.LineBasicMaterial({ color: toThreeColor("var(--border-subtle)", this.container, "#e3e7ee"), transparent: true, opacity: 0.28 });
    this.gridLayer.add(new THREE.LineSegments(geometry, material));
    this.render();
  }

  private project(x: number, y: number): THREE.Vector2 {
    const point = new THREE.Vector3(x, -y, 0).project(this.camera);
    return new THREE.Vector2((point.x + 1) * this.container.clientWidth / 2, (1 - point.y) * this.container.clientHeight / 2);
  }

  private render(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
    this.syncSquirrelOverlay();
    this.drawMinimap();
  }

  /** Keep a lightweight SVG courier overlay aligned with the active Three.js edge geometry. */
  private syncSquirrelOverlay(): void {
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!this.squirrelAnimation || reduceMotion || !this.activeEdges.size) {
      this.squirrelLayer?.remove();
      this.squirrelLayer = null;
      this.squirrelTracks.clear();
      return;
    }
    if (!this.squirrelLayer) {
      const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      layer.setAttribute("class", "flow-25d-squirrel-layer");
      layer.setAttribute("aria-hidden", "true");
      Object.assign(layer.style, {
        position: "absolute", inset: "0", width: "100%", height: "100%",
        overflow: "visible", pointerEvents: "none", zIndex: "1",
      });
      this.container.appendChild(layer);
      this.squirrelLayer = layer;
      this.courierVisibility?.apply();
    }
    const layer = this.squirrelLayer;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    layer.setAttribute("width", String(width));
    layer.setAttribute("height", String(height));
    this.squirrelTracks.forEach((track, id) => {
      if (!this.activeEdges.has(id) || !this.edgeViews.has(id)) {
        track.parentElement?.remove();
        this.squirrelTracks.delete(id);
      }
    });
    this.activeEdges.forEach((id) => {
      const view = this.edgeViews.get(id);
      const positions = (view?.activeLine ?? view?.line)?.geometry.getAttribute("position");
      if (!positions || positions.count < 2) return;
      let track = this.squirrelTracks.get(id);
      if (!track) {
        const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
        const trackId = createCourierTrackId();
        track = document.createElementNS("http://www.w3.org/2000/svg", "path");
        track.setAttribute("id", trackId);
        track.setAttribute("fill", "none");
        track.setAttribute("stroke", "none");
        group.appendChild(track);
        group.appendChild(createSquirrelCourier(trackId, id));
        group.setAttribute("data-edge", id);
        layer.appendChild(group);
        this.squirrelTracks.set(id, track);
      }
      const points: string[] = [];
      for (let index = 0; index < positions.count; index += 1) {
        const point = new THREE.Vector3(positions.getX(index), positions.getY(index), positions.getZ(index)).project(this.camera);
        const x = (point.x + 1) * width / 2;
        const y = (1 - point.y) * height / 2;
        points.push(`${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      const path = points.join(" ");
      if (track.getAttribute("d") !== path) track.setAttribute("d", path);
    });
  }

  private drawMinimap(): void {
    if (!this.minimap) return;
    const ctx = this.minimap.getContext("2d"); if (!ctx) return;
    const w = this.minimap.width; const h = this.minimap.height;
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = cssValue(this.container, "--bg-container", "#ffffff"); ctx.fillRect(0, 0, w, h);
    const nodes = [...this.nodes.values()]; if (!nodes.length) return;
    const all = nodes.map((node) => { const v = this.visuals.get(node.id)!; return { left: node.x, top: node.y, right: node.x + v.width, bottom: node.y + v.height }; });
    const minX = Math.min(...all.map((box) => box.left)); const maxX = Math.max(...all.map((box) => box.right));
    const minY = Math.min(...all.map((box) => box.top)); const maxY = Math.max(...all.map((box) => box.bottom));
    const scale = Math.min((w - 20) / Math.max(1, maxX - minX), (h - 20) / Math.max(1, maxY - minY));
    const ox = (w - (maxX - minX) * scale) / 2; const oy = (h - (maxY - minY) * scale) / 2;
    ctx.strokeStyle = cssValue(this.container, "--border-subtle", "#d7dce5"); ctx.lineWidth = 2;
    this.edges.forEach((edge) => {
      const a = this.nodes.get(edge.from); const b = this.nodes.get(edge.to); if (!a || !b) return;
      ctx.beginPath(); ctx.moveTo(ox + (a.x - minX) * scale, oy + (a.y - minY) * scale);
      ctx.lineTo(ox + (b.x - minX) * scale, oy + (b.y - minY) * scale); ctx.stroke();
    });
    nodes.forEach((node) => {
      const v = this.visuals.get(node.id)!; ctx.fillStyle = this.selected.has(node.id)
        ? cssValue(this.container, "--brand-500", "#4f7cff") : toThreeColor(v.color, this.container, "#4f7cff").getStyle();
      ctx.fillRect(ox + (node.x - minX) * scale, oy + (node.y - minY) * scale, Math.max(3, v.width * scale), Math.max(3, v.height * scale));
    });
    const rect = this.renderer.domElement.getBoundingClientRect();
    const viewport = [
      this.toLocalPoint(rect.left, rect.top), this.toLocalPoint(rect.right, rect.top),
      this.toLocalPoint(rect.right, rect.bottom), this.toLocalPoint(rect.left, rect.bottom),
    ];
    ctx.strokeStyle = cssValue(this.container, "--brand-500", "#4f7cff"); ctx.lineWidth = 2;
    ctx.beginPath();
    viewport.forEach((point, index) => {
      const x = ox + (point.x - minX) * scale; const y = oy + (point.y - minY) * scale;
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath(); ctx.stroke();
  }

  private readonly onMinimapClick = (event: MouseEvent): void => {
    if (!this.minimap) return;
    const rect = this.minimap.getBoundingClientRect();
    const nodes = [...this.nodes.values()]; if (!nodes.length) return;
    const minX = Math.min(...nodes.map((node) => node.x)); const maxX = Math.max(...nodes.map((node) => node.x + this.visuals.get(node.id)!.width));
    const minY = Math.min(...nodes.map((node) => node.y)); const maxY = Math.max(...nodes.map((node) => node.y + this.visuals.get(node.id)!.height));
    const scale = Math.min((this.minimap.width - 20) / Math.max(1, maxX - minX), (this.minimap.height - 20) / Math.max(1, maxY - minY));
    const ox = (this.minimap.width - (maxX - minX) * scale) / 2; const oy = (this.minimap.height - (maxY - minY) * scale) / 2;
    const px = (event.clientX - rect.left) * this.minimap.width / rect.width;
    const py = (event.clientY - rect.top) * this.minimap.height / rect.height;
    this.center = { x: minX + (px - ox) / scale, y: minY + (py - oy) / scale };
    this.updateCamera(); this.render();
  };

  private bindEvents(): void {
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerCancel);
    canvas.addEventListener("lostpointercapture", this.onLostPointerCapture);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("dblclick", this.onDoubleClick);
    canvas.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("keydown", this.onKeyDown);
  }

  private unbindEvents(): void {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerCancel);
    canvas.removeEventListener("lostpointercapture", this.onLostPointerCapture);
    canvas.removeEventListener("wheel", this.onWheel);
    canvas.removeEventListener("dblclick", this.onDoubleClick);
    canvas.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("keydown", this.onKeyDown);
  }

  private hitTest(event: PointerEvent | MouseEvent): EntityHit | undefined {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.params.Line = { threshold: Math.max(5, 8 / this.scale) };
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const objects = [...this.nodeLayer.children, ...this.edgeLayer.children];
    const hit = this.raycaster.intersectObjects(objects, true).find((item) => item.object.userData.kind);
    return hit?.object.userData as EntityHit | undefined;
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.activePointerId != null) return;
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.activePointerId = event.pointerId;
    const hit = this.hitTest(event);
    this.pointerDownHit = hit;
    this.pointerDownX = event.clientX;
    this.pointerDownY = event.clientY;
    this.renderer.domElement.focus({ preventScroll: true });
    if (hit?.kind === "port" && !this.readonlyMode) {
      this.dragging = { kind: "connect", id: hit.id, port: hit.port ?? "bottom" };
      this.updateConnectionPreview(this.dragging, event.clientX, event.clientY);
      return;
    }
    if (hit?.kind === "node") {
      if (event.shiftKey) {
        const next = new Set(this.selected); next.has(hit.id) ? next.delete(hit.id) : next.add(hit.id); this.setSelection([...next]);
      } else if (!this.selected.has(hit.id)) this.setSelection([hit.id]);
      const local = this.toLocalPoint(event.clientX, event.clientY); const node = this.nodes.get(hit.id)!;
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
      this.dragging = { kind: "select", startX: event.clientX, startY: event.clientY, startSelection: [...this.selected], moved: false };
      this.selectionRect.style.display = "none";
      return;
    }
    this.setSelection([]);
    if (this.interaction.panning) {
      this.dragging = {
        kind: "pan", startX: event.clientX, startY: event.clientY,
        lastX: event.clientX, lastY: event.clientY,
        centerX: this.center.x, centerY: this.center.y, moved: false,
      };
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.activePointerId != null && event.pointerId !== this.activePointerId) return;
    const drag = this.dragging;
    if (drag?.kind === "node") {
      const point = this.toLocalPoint(event.clientX, event.clientY); const node = this.nodes.get(drag.id);
      if (!node) return;
      const x = Math.round(point.x + drag.offset.x); const y = Math.round(point.y + drag.offset.y);
      if (x === node.x && y === node.y) return;
      const deltaX = x - node.x; const deltaY = y - node.y;
      node.x = x; node.y = y; drag.moved = true;
      const view = this.nodeViews.get(drag.id); if (view) view.group.position.set(x + this.visuals.get(drag.id)!.width / 2, -(y + this.visuals.get(drag.id)!.height / 2), 0);
      this.rebuildEdges();
      const payload = this.nodeEventAdapter(node);
      this.emit("node:change:position", { node: payload, model: payload, e: event, position: { x, y }, deltaX, deltaY });
      this.render();
      return;
    }
    if (drag?.kind === "pan") {
      const previous = this.toLocalPoint(drag.lastX, drag.lastY);
      const current = this.toLocalPoint(event.clientX, event.clientY);
      this.center.x += previous.x - current.x;
      this.center.y += previous.y - current.y;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      drag.moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3;
      this.updateCamera(); this.render();
      this.renderer.domElement.style.cursor = "grabbing";
      return;
    }
    if (drag?.kind === "select") {
      drag.moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3;
      this.updateSelectionRect(drag, event.clientX, event.clientY);
      return;
    }
    if (drag?.kind === "connect") {
      this.updateConnectionPreview(drag, event.clientX, event.clientY);
      this.render(); return;
    }
    const hit = this.hitTest(event);
    const hovered = hit?.kind === "node" || hit?.kind === "port" ? hit.id : undefined;
    if (hovered !== this.hoveredNodeId) {
      const previous = this.hoveredNodeId;
      this.hoveredNodeId = hovered;
      // 端口小球只在悬停/选中时可见，切换悬停要重绘涉及的两个节点
      if (previous) this.refreshPortVisibility(previous);
      if (hovered) this.refreshPortVisibility(hovered);
    }
    this.renderer.domElement.style.cursor = hit?.kind === "port" ? "crosshair" : hit?.kind === "node" ? (this.readonlyMode || !this.interaction.nodeDraggable ? "pointer" : "grab") : "default";
  };

  /** 端口可见性跟随「悬停或选中」，只改材质不重建几何 */
  private refreshPortVisibility(id: string): void {
    const view = this.nodeViews.get(id);
    if (!view) return;
    const show = this.selected.has(id) || this.hoveredNodeId === id;
    view.group.traverse((object) => {
      if (object.userData?.kind !== "port") return;
      const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (!material) return;
      material.opacity = show ? 1 : 0;
      material.depthWrite = show;
      material.needsUpdate = true;
    });
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.activePointerId) return;
    const downHit = this.pointerDownHit;
    const downX = this.pointerDownX;
    const downY = this.pointerDownY;
    this.pointerDownHit = undefined;
    const drag = this.dragging; this.dragging = undefined;
    if (this.renderer.domElement.hasPointerCapture(event.pointerId)) this.renderer.domElement.releasePointerCapture(event.pointerId);
    this.activePointerId = undefined;
    this.renderer.domElement.style.cursor = "default";
    if (drag?.kind === "node" && drag.moved) {
      const node = this.nodes.get(drag.id); if (!node) return;
      const original = drag.start.data.nodes.find((item) => item.id === drag.id);
      if (original && original.x === node.x && original.y === node.y) return;
      this.record(drag.start);
      const payload = copy(node); const adapter = this.nodeEventAdapter(node);
      this.emit("node:moved", { node: adapter, e: event }); this.emit("cell:changed", { cell: payload });
      this.emitChange();
      return;
    }
    if (drag?.kind === "select") {
      this.selectionRect.style.display = "none";
      if (drag.moved) {
        const canvasRect = this.renderer.domElement.getBoundingClientRect();
        const bounds = {
          left: Math.min(drag.startX, event.clientX) - canvasRect.left,
          top: Math.min(drag.startY, event.clientY) - canvasRect.top,
          right: Math.max(drag.startX, event.clientX) - canvasRect.left,
          bottom: Math.max(drag.startY, event.clientY) - canvasRect.top,
        };
        const selected = new Set(drag.startSelection);
        this.nodes.forEach((_, id) => {
          const rect = this.nodeClientRect(id);
          if (rect && this.rectsIntersect(bounds, {
            left: rect.left - canvasRect.left, top: rect.top - canvasRect.top,
            right: rect.left + rect.width - canvasRect.left, bottom: rect.top + rect.height - canvasRect.top,
          })) selected.add(id);
        });
        this.edges.forEach((_, id) => {
          if (this.edgeIntersectsRect(id, bounds)) selected.add(id);
        });
        this.setSelection([...selected]);
      }
      return;
    }
    if (drag?.kind === "connect") {
      this.removeConnectionPreview();
      const hit = this.hitTest(event);
      const targetId = hit?.kind === "node" || hit?.kind === "port" ? hit.id : undefined;
      const targetPort = hit?.kind === "port" ? hit.port : undefined;
      if (targetId && targetId !== drag.id) this.connectNodes(drag.id, targetId, drag.port, targetPort, event);
      return;
    }
    const hit = this.hitTest(event);
    const sameTarget = !!hit && !!downHit && hit.kind === downHit.kind && hit.id === downHit.id;
    const moved = Math.hypot(event.clientX - downX, event.clientY - downY) > 4 || (drag?.kind === "node" && drag.moved) || (drag?.kind === "pan" && drag.moved);
    if (sameTarget && !moved && event.detail < 2) {
      if (hit.kind === "node") {
        const node = this.nodes.get(hit.id);
        if (node) {
          const payload = copy(node);
          this.handlers.onNodeClick?.(payload, event);
          this.emit("node:click", { node: this.nodeEventAdapter(node), e: event });
        }
      } else if (hit.kind === "edge") {
        const edge = this.edges.get(hit.id);
        if (edge) {
          const payload = copy(edge);
          this.handlers.onEdgeClick?.(payload, event);
          this.emit("edge:click", { edge: payload, e: event });
        }
      }
    } else if (!hit && !moved && event.detail < 2) {
      this.emit("blank:click", { e: event });
    }
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId !== this.activePointerId) return;
    this.pointerDownHit = undefined;
    this.cancelDrag(event);
  };

  private readonly onLostPointerCapture = (event: PointerEvent): void => {
    if (event.pointerId === this.activePointerId) this.cancelDrag(event);
  };

  private updateSelectionRect(drag: Extract<DragState, { kind: "select" }>, clientX: number, clientY: number): void {
    if (!drag.moved) {
      this.selectionRect.style.display = "none";
      return;
    }
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    const left = Math.min(drag.startX, clientX) - canvasRect.left;
    const top = Math.min(drag.startY, clientY) - canvasRect.top;
    Object.assign(this.selectionRect.style, {
      display: "block", left: `${left}px`, top: `${top}px`,
      width: `${Math.abs(clientX - drag.startX)}px`, height: `${Math.abs(clientY - drag.startY)}px`,
    });
  }

  private rectsIntersect(a: { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }): boolean {
    return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
  }

  private edgeIntersectsRect(id: string, rect: { left: number; top: number; right: number; bottom: number }): boolean {
    const geometry = this.edgeViews.get(id)?.line.geometry;
    const positions = geometry?.getAttribute("position");
    if (!positions || positions.count < 2) return false;
    for (let index = 1; index < positions.count; index += 1) {
      const start = this.project(positions.getX(index - 1), -positions.getY(index - 1));
      const end = this.project(positions.getX(index), -positions.getY(index));
      if (this.segmentIntersectsRect(start.x, start.y, end.x, end.y, rect)) return true;
    }
    return false;
  }

  private segmentIntersectsRect(x1: number, y1: number, x2: number, y2: number, rect: { left: number; top: number; right: number; bottom: number }): boolean {
    let min = 0;
    let max = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const p = [-dx, dx, -dy, dy];
    const q = [x1 - rect.left, rect.right - x1, y1 - rect.top, rect.bottom - y1];
    for (let index = 0; index < 4; index += 1) {
      if (p[index] === 0) {
        if (q[index] < 0) return false;
        continue;
      }
      const ratio = q[index] / p[index];
      if (p[index] < 0) min = Math.max(min, ratio);
      else max = Math.min(max, ratio);
      if (min > max) return false;
    }
    return true;
  }

  private cancelDrag(event?: PointerEvent): void {
    const drag = this.dragging;
    this.dragging = undefined;
    this.pointerDownHit = undefined;
    const canvas = this.renderer.domElement;
    this.removeConnectionPreview();
    const pointerId = event?.pointerId ?? this.activePointerId;
    if (pointerId != null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    this.activePointerId = undefined;
    this.selectionRect.style.display = "none";
    canvas.style.cursor = "default";
    if (drag?.kind === "node" && drag.moved) {
      const previous = this.getData();
      this.loadSnapshot(drag.start);
      this.emitPositionChanges(previous, event, false);
      this.emitSelection();
      this.emitChange();
    } else if (drag?.kind === "pan" && drag.moved) {
      this.center = { x: drag.centerX, y: drag.centerY };
      this.updateCamera();
      this.render();
    }
  }

  private readonly onDoubleClick = (event: MouseEvent): void => {
    const hit = this.hitTest(event);
    if (hit?.kind === "node") {
      const node = this.nodes.get(hit.id); if (!node) return;
      const payload = copy(node);
      this.handlers.onNodeDblClick?.(payload, event);
      this.emit("node:dblclick", { node: this.nodeEventAdapter(node), e: event });
    }
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault(); const hit = this.hitTest(event);
    if (hit?.kind === "node") {
      const node = this.nodes.get(hit.id); if (!node) return;
      const payload = copy(node);
      this.handlers.onNodeContextMenu?.(payload, event);
      this.emit("node:contextmenu", { node: this.nodeEventAdapter(node), e: event });
    } else if (hit?.kind === "edge") {
      const edge = this.edges.get(hit.id); if (!edge) return;
      const payload = copy(edge);
      this.handlers.onEdgeContextMenu?.(payload, event);
      this.emit("edge:contextmenu", { edge: payload, e: event });
    } else {
      this.handlers.onBlankContextMenu?.(event);
      this.emit("blank:contextmenu", { e: event });
    }
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (!this.interaction.zoom || (this.interaction.wheelZoomRequiresModifier && !event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    const point = this.toLocalPoint(event.clientX, event.clientY); const previous = this.scale;
    const next = Math.max(0.5, Math.min(1.5, previous * (event.deltaY < 0 ? 1.1 : 1 / 1.1)));
    if (next === previous) return;
    this.scale = next;
    this.updateCamera();
    const zoomedPoint = this.toLocalPoint(event.clientX, event.clientY);
    this.center.x += point.x - zoomedPoint.x;
    this.center.y += point.y - zoomedPoint.y;
    this.updateCamera(); this.handlers.onScale?.(next); this.render();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target !== this.renderer.domElement) return;
    if (target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "")) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "z") { event.preventDefault(); if (!this.readonlyMode) event.shiftKey ? this.redo() : this.undo(); }
    else if (mod && event.key.toLowerCase() === "y") { event.preventDefault(); if (!this.readonlyMode) this.redo(); }
    else if (mod && event.key.toLowerCase() === "c") { event.preventDefault(); this.copySelected(false); }
    else if (mod && event.key.toLowerCase() === "x" && !this.readonlyMode) { event.preventDefault(); this.copySelected(true); }
    else if (mod && event.key.toLowerCase() === "v" && !this.readonlyMode) { event.preventDefault(); this.paste(); }
    else if (mod && event.key.toLowerCase() === "d" && !this.readonlyMode) { event.preventDefault(); this.copySelected(false); this.paste(); }
    else if (mod && event.key.toLowerCase() === "a") { event.preventDefault(); this.setSelection([...this.nodes.keys(), ...this.edges.keys()]); }
    else if ((event.key === "Delete" || event.key === "Backspace") && !this.readonlyMode) { event.preventDefault(); this.removeSelected(); }
    else if (event.key === "Escape") this.clearSelection();
    else if (!mod && !this.readonlyMode && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      const selected = this.getSelectedNodeIds();
      if (!selected.length) return;
      event.preventDefault();
      const step = event.shiftKey ? 40 : 10;
      const before = this.captureSnapshot();
      selected.forEach((id) => {
        const node = this.nodes.get(id)!;
        if (event.key === "ArrowLeft") node.x -= step;
        if (event.key === "ArrowRight") node.x += step;
        if (event.key === "ArrowUp") node.y -= step;
        if (event.key === "ArrowDown") node.y += step;
      });
      this.rebuildAll(); this.emitPositionChanges(before.data, event); this.record(before); this.emitChange();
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
          flowIcon: visual?.icon ?? DEFAULT_FLOW_ICON,
          flowImage: visual?.image ?? "",
          flowData: copy(node.data ?? {}),
        };
      },
      getPosition: () => ({ x: node.x, y: node.y }),
      setPosition: (x: number, y: number) => {
        if (this.readonlyMode || this.nodes.get(node.id) !== node || !Number.isFinite(x) || !Number.isFinite(y) || (node.x === x && node.y === y)) return;
        const before = this.captureSnapshot();
        const deltaX = x - node.x; const deltaY = y - node.y;
        node.x = x; node.y = y;
        this.rebuildNode(node.id); this.rebuildEdges();
        const adapter = this.nodeEventAdapter(node);
        const batched = this.positionChangeBatch > 0;
        this.positionChangeBatch += 1;
        try {
          this.emit("node:change:position", { node: adapter, model: adapter, e: undefined, position: { x, y }, deltaX, deltaY });
        } finally {
          this.positionChangeBatch -= 1;
        }
        if (batched || this.dragging?.kind === "node") return;
        const original = before.data.nodes.find((item) => item.id === node.id);
        if (!original || (original.x === node.x && original.y === node.y)) return;
        this.record(before);
        this.emit("node:moved", { node: adapter, e: undefined });
        this.emit("cell:changed", { cell: copy(node) });
        this.emitChange();
      },
      getLabel: () => node.label,
    };
  }

  private connectNodes(fromId: string, toId: string, fromPort: string, toPort: string | undefined, event: MouseEvent): void {
    if (this.readonlyMode || !isDagTerminalAllowed(fromPort, undefined)) return;
    const from = this.nodes.get(fromId); const to = this.nodes.get(toId); if (!from || !to || fromId === toId) return;
    const fromVisual = this.visuals.get(fromId)!; const toVisual = this.visuals.get(toId)!;
    const ports = pickFlowPorts({ x: from.x, y: from.y }, { x: to.x, y: to.y }, fromPort, toPort, {
      fromType: from.type, toType: to.type, diamondTypes: this.diamondTypes,
      fromSize: { width: fromVisual.width, height: fromVisual.height }, toSize: { width: toVisual.width, height: toVisual.height },
    });
    if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) return;
    const duplicate = [...this.edges.values()].some((edge) => edge.from === fromId && edge.to === toId);
    if (duplicate) return;
    if (isDiamondType(from.type, this.diamondTypes) && [...this.edges.values()].some((edge) => edge.from === fromId && edge.fromPort === ports.fromPort)) return;
    const fromNode = copy(from); const toNode = copy(to);
    const accepted = this.options.canConnect?.({ from: fromNode, to: toNode, fromPort: ports.fromPort, toPort: ports.toPort });
    if (this.options.canConnect && !accepted) return;
    const before = this.captureSnapshot();
    const edge: FlowEdge = { id: makeId("edge"), from: fromId, to: toId, fromPort: ports.fromPort, toPort: ports.toPort, kind: "normal", transfer: true, data: {} };
    this.edges.set(edge.id, edge); this.rebuildEdges(); this.record(before);
    const payload = copy(edge); this.handlers.onEdgeConnected?.(payload);
    this.emit("edge:connected", { edge: payload, isNew: true });
    this.emit("cell:added", { cell: payload }); this.emitChange();
    this.setSelection([edge.id]);
  }

  private updateConnectionPreview(drag: Extract<DragState, { kind: "connect" }>, clientX: number, clientY: number): void {
    const node = this.nodes.get(drag.id); const visual = this.visuals.get(drag.id);
    if (!node || !visual) return;
    const start = this.portWorldPoint(node, visual, drag.port);
    const point = this.toLocalPoint(clientX, clientY);
    const geometry = new THREE.BufferGeometry().setFromPoints([start, new THREE.Vector3(point.x, -point.y, 4)]);
    if (this.connectionPreview) {
      this.connectionPreview.geometry.dispose();
      this.connectionPreview.geometry = geometry;
      this.connectionPreview.computeLineDistances();
      return;
    }
    const material = new THREE.LineDashedMaterial({
      color: toThreeColor("var(--brand-500)", this.container, "#4f7cff"),
      dashSize: 7,
      gapSize: 4,
    });
    this.connectionPreview = new THREE.Line(geometry, material);
    this.connectionPreview.computeLineDistances();
    this.edgeLayer.add(this.connectionPreview);
  }

  private removeConnectionPreview(): void {
    if (!this.connectionPreview) return;
    this.disposeObject(this.connectionPreview);
    this.edgeLayer.remove(this.connectionPreview);
    this.connectionPreview = undefined;
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length) {
      const child = group.children[group.children.length - 1]; this.disposeObject(child); group.remove(child);
    }
  }

  private releaseActivePointer(): void {
    this.removeConnectionPreview();
    const canvas = this.renderer.domElement;
    if (this.activePointerId != null && canvas.hasPointerCapture(this.activePointerId)) {
      canvas.releasePointerCapture(this.activePointerId);
    }
    this.activePointerId = undefined;
    this.pointerDownHit = undefined;
    this.dragging = undefined;
    this.selectionRect.style.display = "none";
    canvas.style.cursor = "default";
  }

  private disposeObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      materials.forEach((material) => { const map = (material as THREE.Material & { map?: THREE.Texture }).map; map?.dispose(); material.dispose(); });
    });
  }
}
