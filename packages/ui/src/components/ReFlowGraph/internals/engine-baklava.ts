/**
 * FlowGraphEngineBaklava —— ReFlowGraph 的 BaklavaJS 2.x 内核。
 *
 * BaklavaJS 的视图模型依赖 Vue setup 作用域，因此这里通过 createApp 挂载
 * {@link BaklavaFlowHost}，再把它暴露的 view model 适配成与 X6/2.5D/SVG.js 完全一致的
 * {@link FlowGraphEngine} 契约。宿主页面与主题组件不感知内核差异。
 */
import { createApp, reactive, type App } from "vue";
import {
  Editor,
  NodeInterface,
  defineNode,
  type AbstractNode,
  type Connection,
  type IBaklavaViewModel,
} from "baklavajs";
import BaklavaFlowHost from "./BaklavaFlowHost.vue";
import { collectTraceEdgeIds, isDagTerminalAllowed } from "./dagRules";
import type {
  FlowEdgeCreatePatch,
  FlowEdgeUpdatePatch,
  FlowEngineGraph,
  FlowEngineHandler,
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
import {
  INPUT_PORT_KEYS,
  OUTPUT_PORT_KEYS,
  type BaklavaFlowEdge,
  type BaklavaFlowEdgeFields,
  type BaklavaFlowNode,
  type BaklavaFlowNodeFields,
  type FlowPort,
} from "./baklava-shared";
import type {
  FlowAlignMode,
  FlowEdge,
  FlowGraphData,
  FlowNode,
  FlowNodeTypeDef,
  FlowSelection,
  FlowStructureIssue,
} from "./types";

const DEFAULT_NODE_COLOR = "var(--brand-500)";
const HISTORY_LIMIT = 200;

function cloneData(data: FlowGraphData): FlowGraphData {
  return {
    nodes: data.nodes.map((node) => ({ ...node, data: node.data ? { ...node.data } : undefined })),
    edges: data.edges.map((edge) => ({ ...edge, data: edge.data ? { ...edge.data } : undefined })),
  };
}

function sigOf(data: FlowGraphData): string {
  return JSON.stringify([
    data.nodes.map((node) => [node.id, node.type, node.label, node.x, node.y]),
    data.edges.map((edge) => [edge.id, edge.from, edge.to, edge.kind, edge.label, edge.transfer, edge.fromPort, edge.toPort]),
  ]);
}

let idSeed = 0;
function makeId(prefix: string): string {
  idSeed += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeed.toString(36)}`;
}

function portFromKey(key: string): FlowPort {
  const value = key.replace(/^(in|out)_/, "");
  return value === "top" || value === "right" || value === "bottom" || value === "left" ? value : "left";
}

export class FlowGraphEngineBaklava implements FlowGraphEngine {
  readonly graph: FlowEngineGraph;

  private readonly options: FlowEngineOptions;
  private readonly editor: Editor;
  private readonly app: App;
  private readonly hostState: { readonly: boolean; grid: boolean; nodeDraggable: boolean };
  private vm: IBaklavaViewModel | null = null;
  private setNodeVisual: ((id: string, visual: Partial<BaklavaFlowNodeFields>) => void) | null = null;
  private setEdgeVisual: ((id: string, visual: Partial<BaklavaFlowEdgeFields>) => void) | null = null;

  private readonly nodeTypes: FlowNodeTypeDef[];
  private readonly nodeConstructors = new Map<string, new () => BaklavaFlowNode>();
  private readonly nodeMap = new Map<string, BaklavaFlowNode>();
  private readonly edgeMap = new Map<string, BaklavaFlowEdge>();
  private readonly edgeMeta = new Map<string, FlowEdge>();
  private readonly pendingEdgeMeta = new Map<string, Partial<BaklavaFlowEdgeFields>>();

  private readonly listeners = new Map<string, Set<FlowEngineHandler>>();
  private readonly tokens: symbol[] = [];
  private readonly cleanups: Array<() => void> = [];
  private readonly activeEdges = new Set<string>();

  private selectedEdgeId: string | null = null;
  private creatingEdgeId: string | null = null;
  private traceEnabled = false;
  private squirrelAnimation = false;
  private historyDisabled = false;
  private suspend = 0;
  private disposed = false;

  private panningEnabled: boolean;
  private zoomEnabled: boolean;
  private wheelZoomRequiresModifier: boolean;
  private nodeDraggable: boolean;

  private historyStack: FlowGraphData[] = [];
  private futureStack: FlowGraphData[] = [];
  private lastSnapshot: FlowGraphData = { nodes: [], edges: [] };
  private clipboard: FlowGraphData | null = null;
  private loadingNative = false;

  private minimapCanvas: HTMLCanvasElement | null = null;

  constructor(options: FlowEngineOptions) {
    this.options = options;
    this.nodeTypes = options.nodeTypes ?? [];
    this.panningEnabled = options.panning !== false;
    this.zoomEnabled = options.zoom !== false;
    this.wheelZoomRequiresModifier = options.wheelZoomRequiresModifier !== false;
    this.nodeDraggable = options.nodeDraggable !== false;
    this.hostState = reactive({ readonly: !!options.readonly, grid: options.grid !== false, nodeDraggable: this.nodeDraggable });
    this.editor = new Editor();
    this.registerNodeTypes();
    this.installPersistenceHooks();
    this.graph = this.createGraphAdapter();

    this.app = createApp(BaklavaFlowHost, {
      editor: this.editor,
      state: this.hostState,
      onReady: (
        vm: IBaklavaViewModel,
        api: {
          setNodeVisual: (id: string, visual: Partial<BaklavaFlowNodeFields>) => void;
          setEdgeVisual: (id: string, visual: Partial<BaklavaFlowEdgeFields>) => void;
        },
      ) => {
        this.vm = vm;
        this.setNodeVisual = api.setNodeVisual;
        this.setEdgeVisual = api.setEdgeVisual;
      },
      onSelectionChange: () => this.emitSelection(),
      onScaleChange: (scale: number) => this.options.handlers?.onScale?.(scale),
      onViewChange: () => this.renderMinimap(),
      onPositionsChange: () => this.onPositionsChange(),
    });
    this.app.mount(options.container);
    if (!this.vm) throw new Error("BaklavaJS view model 未初始化");
    this.bindGraphEvents();
    this.bindDomEvents();
    this.setupMinimap();
    this.options.handlers?.onReady?.(this);
  }

  // ------------------------------------------------------------
  // 节点类型与持久化
  // ------------------------------------------------------------

  private ensureNodeType(type: string): new () => BaklavaFlowNode {
    const existing = this.nodeConstructors.get(type);
    if (existing) return existing;
    const def = this.nodeTypes.find((item) => item.type === type);
    const NodeClass = defineNode<Record<string, unknown>, Record<string, unknown>>({
      type: `reflow:${type}`,
      title: def?.label ?? type,
      inputs: {
        in_top: () => new NodeInterface<unknown>("", undefined),
        in_right: () => new NodeInterface<unknown>("", undefined),
        in_bottom: () => new NodeInterface<unknown>("", undefined),
        in_left: () => new NodeInterface<unknown>("", undefined),
      },
      outputs: {
        out_top: () => new NodeInterface<unknown>("", undefined),
        out_right: () => new NodeInterface<unknown>("", undefined),
        out_bottom: () => new NodeInterface<unknown>("", undefined),
        out_left: () => new NodeInterface<unknown>("", undefined),
      },
    }) as new () => BaklavaFlowNode;
    this.nodeConstructors.set(type, NodeClass);
    this.editor.registerNodeType(NodeClass, { category: def?.group ?? "default", title: def?.label ?? type });
    return NodeClass;
  }

  private registerNodeTypes(): void {
    this.nodeTypes.forEach((def) => this.ensureNodeType(def.type));
  }

  private installPersistenceHooks(): void {
    const nodeSave = Symbol("reflow-node-save");
    const nodeLoad = Symbol("reflow-node-load");
    const graphSave = Symbol("reflow-graph-save");
    const graphLoad = Symbol("reflow-graph-load");
    this.tokens.push(nodeSave, nodeLoad, graphSave, graphLoad);

    this.editor.nodeHooks.afterSave.subscribe(nodeSave, (state, node) => {
      const flow = node as BaklavaFlowNode;
      (state as unknown as Record<string, unknown>).flow = {
        flowId: flow.flowId,
        flowType: flow.flowType,
        flowLabel: flow.flowLabel ?? flow.title,
        flowData: flow.flowData,
        flowColor: flow.flowColor,
        flowIconPath: flow.flowIconPath,
        flowImage: flow.flowImage,
        flowStrokeColor: flow.flowStrokeColor,
        flowStrokeWidth: flow.flowStrokeWidth,
        flowStateText: flow.flowStateText,
        flowLooping: flow.flowLooping,
        flowStatus: flow.flowStatus,
        flowFixed: flow.flowFixed,
      };
      return state;
    });
    this.editor.nodeHooks.beforeLoad.subscribe(nodeLoad, (state, node) => {
      const flow = (state as unknown as Record<string, unknown>).flow as Partial<BaklavaFlowNode> | undefined;
      if (flow) {
        // 原生 editor.load 保留业务 id；剪贴板/撤销等内部 load 必须换新 id，避免重号。
        const next = this.loadingNative ? flow : { ...flow, flowId: makeId("node") };
        Object.assign(node, next);
      }
      return state;
    });
    this.editor.graphHooks.save.subscribe(graphSave, (state) => {
      state.connections.forEach((connection) => {
        const edge = this.edgeMap.get(connection.id);
        if (edge) {
          (connection as Record<string, unknown>).flow = {
            flowId: edge.flowId,
            flowKind: edge.flowKind,
            flowLabel: edge.flowLabel,
            flowTransfer: edge.flowTransfer,
            flowFromPort: edge.flowFromPort,
            flowToPort: edge.flowToPort,
            flowData: edge.flowData,
          };
        }
      });
      return state;
    });
    this.editor.graphHooks.load.subscribe(graphLoad, (state) => {
      state.connections.forEach((connection) => {
        const flow = (connection as Record<string, unknown>).flow as Partial<BaklavaFlowEdgeFields> | undefined;
        if (flow) this.pendingEdgeMeta.set(connection.id, flow);
      });
      return state;
    });
  }

  /** 把第三方对象的视觉字段镜像到 Vue 响应式层，保证卡片随 updateNode 重绘。 */
  private pushNodeVisual(node: BaklavaFlowNode): void {
    this.setNodeVisual?.(node.flowId, {
      flowLabel: node.title,
      flowColor: node.flowColor,
      flowIconPath: node.flowIconPath,
      flowImage: node.flowImage,
      flowStrokeColor: node.flowStrokeColor,
      flowStrokeWidth: node.flowStrokeWidth,
      flowStateText: node.flowStateText,
      flowLooping: node.flowLooping,
      flowStatus: node.flowStatus,
    });
  }

  private pushEdgeVisual(edge: BaklavaFlowEdge): void {
    this.setEdgeVisual?.(edge.flowId, {
      flowKind: edge.flowKind,
      flowLabel: edge.flowLabel,
      flowTransfer: edge.flowTransfer,
      flowFromPort: edge.flowFromPort,
      flowToPort: edge.flowToPort,
      flowActive: edge.flowActive,
      flowTrace: edge.flowTrace,
    });
  }

  // ------------------------------------------------------------
  // 图事件
  // ------------------------------------------------------------

  private subscribe(event: any, handler: (...args: any[]) => void): void {
    const token = Symbol("reflow-event");
    event.subscribe(token, handler);
    this.tokens.push(token);
    this.cleanups.push(() => event.unsubscribe(token));
  }

  private bindGraphEvents(): void {
    if (!this.vm) return;
    this.subscribe(this.editor.graphEvents.beforeAddNode, (_node: AbstractNode, prevent: () => void) => {
      if (!this.suspend && this.hostState.readonly) prevent();
    });
    this.subscribe(this.editor.graphEvents.beforeRemoveNode, (_node: AbstractNode, prevent: () => void) => {
      if (!this.suspend && this.hostState.readonly) prevent();
    });
    this.subscribe(this.editor.graphEvents.beforeRemoveConnection, (_connection: Connection, prevent: () => void) => {
      if (!this.suspend && this.hostState.readonly) prevent();
    });
    this.subscribe(this.editor.graphEvents.beforeAddConnection, (data: { from: NodeInterface; to: NodeInterface }, prevent: () => void) => {
      if (!this.suspend && (this.hostState.readonly || !this.canConnectInterfaces(data.from, data.to))) prevent();
    });
    this.subscribe(this.editor.graphEvents.addNode, (node: AbstractNode) => this.onNodeAdded(node));
    this.subscribe(this.editor.graphEvents.removeNode, (node: AbstractNode) => this.onNodeRemoved(node));
    this.subscribe(this.editor.graphEvents.addConnection, (connection: Connection) => this.onConnectionAdded(connection));
    this.subscribe(this.editor.graphEvents.removeConnection, (connection: Connection) => this.onConnectionRemoved(connection));
    this.subscribe(this.editor.nodeEvents.titleChanged, (_title: string, node: AbstractNode) => {
      if (this.suspend) return;
      this.recordIfChanged();
      this.emitGraph("cell:changed", { cell: this.readFlowNode(node as BaklavaFlowNode) });
    });
  }

  private canConnectInterfaces(from: NodeInterface, to: NodeInterface): boolean {
    const source = this.vm?.displayedGraph.findNodeById(from.nodeId) as BaklavaFlowNode | undefined;
    const target = this.vm?.displayedGraph.findNodeById(to.nodeId) as BaklavaFlowNode | undefined;
    if (!source || !target || source.flowId === target.flowId) return false;
    const fromPort = portFromKey(Object.keys(source.outputs).find((key) => source.outputs[key] === from) ?? "out_right");
    const toPort = portFromKey(Object.keys(target.inputs).find((key) => target.inputs[key] === to) ?? "in_left");
    if (!isDagTerminalAllowed(fromPort, toPort)) return false;
    return this.options.canConnect?.({
      from: this.readFlowNode(source),
      to: this.readFlowNode(target),
      fromPort,
      toPort,
    }) ?? true;
  }

  private onNodeAdded(node: AbstractNode): void {
    if (this.suspend) return;
    this.adoptNode(node as BaklavaFlowNode);
    this.recordIfChanged();
    this.emitGraph("cell:added", { cell: this.readFlowNode(node as BaklavaFlowNode) });
  }

  private onNodeRemoved(node: AbstractNode): void {
    const flow = node as BaklavaFlowNode;
    if (flow.flowId) this.nodeMap.delete(flow.flowId);
    if (this.suspend) return;
    this.recordIfChanged();
    this.emitGraph("cell:removed", { id: flow.flowId });
  }

  private onConnectionAdded(connection: Connection): void {
    if (this.suspend) return;
    const edge = this.adoptConnection(connection);
    this.recordIfChanged();
    this.options.handlers?.onEdgeConnected?.(this.readFlowEdge(edge));
    this.emitGraph("edge:connected", { edge: this.readFlowEdge(edge), isNew: true });
    this.emitGraph("cell:added", { cell: this.readFlowEdge(edge) });
  }

  private onConnectionRemoved(connection: Connection): void {
    const flow = connection as BaklavaFlowEdge;
    if (flow.flowId) {
      this.edgeMap.delete(flow.flowId);
      this.edgeMeta.delete(flow.flowId);
      this.activeEdges.delete(flow.flowId);
      if (this.selectedEdgeId === flow.flowId) this.selectedEdgeId = null;
    }
    if (this.suspend) return;
    this.recordIfChanged();
    this.emitGraph("cell:removed", { cell: this.readFlowEdge(flow) });
  }

  private adoptNode(node: BaklavaFlowNode): BaklavaFlowNode {
    if (!node.flowId) {
      const type = node.type.replace(/^reflow:/, "");
      const def = this.nodeTypes.find((item) => item.type === type);
      Object.assign(node, {
        flowId: makeId("node"),
        flowType: type,
        flowLabel: node.title,
        flowData: {},
        flowColor: def?.color ?? DEFAULT_NODE_COLOR,
        flowIconPath: def?.path ?? resolveFlowIcon(type),
        flowImage: def?.image ?? "",
        flowStrokeColor: "",
        flowStrokeWidth: 1.5,
        flowStateText: "",
        flowLooping: false,
        flowStatus: "idle",
        flowFixed: !!def?.fixed,
      } satisfies Partial<BaklavaFlowNode>);
      node.width = node.width ?? NODE_WIDTH;
    }
    this.nodeMap.set(node.flowId, node);
    this.pushNodeVisual(node);
    return node;
  }

  private adoptConnection(connection: Connection): BaklavaFlowEdge {
    const edge = connection as BaklavaFlowEdge;
    if (!edge.flowId) {
      const source = this.vm?.displayedGraph.findNodeById(edge.from.nodeId) as BaklavaFlowNode | undefined;
      const target = this.vm?.displayedGraph.findNodeById(edge.to.nodeId) as BaklavaFlowNode | undefined;
      const fromPort = source
        ? portFromKey(Object.keys(source.outputs).find((key) => source.outputs[key] === edge.from) ?? "out_right")
        : "right";
      const toPort = target
        ? portFromKey(Object.keys(target.inputs).find((key) => target.inputs[key] === edge.to) ?? "in_left")
        : "left";
      const originalId = edge.id;
      const pending = this.pendingEdgeMeta.get(originalId);
      Object.assign(edge, {
        flowId: this.creatingEdgeId ?? pending?.flowId ?? makeId("edge"),
        flowKind: pending?.flowKind ?? "normal",
        flowLabel: pending?.flowLabel ?? "",
        flowTransfer: pending?.flowTransfer ?? true,
        flowFromPort: pending?.flowFromPort ?? fromPort,
        flowToPort: pending?.flowToPort ?? toPort,
        flowData: pending?.flowData ?? {},
        flowActive: false,
        flowTrace: "",
      } satisfies Partial<BaklavaFlowEdge>);
      edge.id = edge.flowId;
      this.pendingEdgeMeta.delete(originalId);
    }
    this.edgeMap.set(edge.flowId, edge);
    this.edgeMeta.set(edge.flowId, this.readFlowEdge(edge));
    this.pushEdgeVisual(edge);
    return edge;
  }

  private syncMaps(): void {
    if (!this.vm) return;
    const graph = this.vm.displayedGraph;
    const nodeIds = new Set<string>();
    graph.nodes.forEach((node) => {
      const flow = this.adoptNode(node as BaklavaFlowNode);
      nodeIds.add(flow.flowId);
    });
    [...this.nodeMap.keys()].forEach((id) => { if (!nodeIds.has(id)) this.nodeMap.delete(id); });
    const edgeIds = new Set<string>();
    graph.connections.forEach((connection) => {
      const flow = this.adoptConnection(connection);
      edgeIds.add(flow.flowId);
    });
    [...this.edgeMap.keys()].forEach((id) => { if (!edgeIds.has(id)) this.edgeMap.delete(id); });
  }

  // ------------------------------------------------------------
  // DOM 事件与选择
  // ------------------------------------------------------------

  private bindDomEvents(): void {
    const container = this.options.container;
    const onClick = (ev: MouseEvent) => this.onCanvasClick(ev);
    const onDblClick = (ev: MouseEvent) => this.onCanvasDblClick(ev);
    const onContextMenu = (ev: MouseEvent) => this.onCanvasContextMenu(ev);
    const onKeyDown = (ev: KeyboardEvent) => this.onKeyDown(ev);
    const onWheel = (ev: WheelEvent) => this.onWheel(ev);
    const onPointerDown = (ev: PointerEvent) => this.onPointerDown(ev);
    container.addEventListener("click", onClick);
    container.addEventListener("dblclick", onDblClick);
    container.addEventListener("contextmenu", onContextMenu);
    container.addEventListener("keydown", onKeyDown, true);
    container.addEventListener("wheel", onWheel, { capture: true, passive: false });
    container.addEventListener("pointerdown", onPointerDown, true);
    this.cleanups.push(() => {
      container.removeEventListener("click", onClick);
      container.removeEventListener("dblclick", onDblClick);
      container.removeEventListener("contextmenu", onContextMenu);
      container.removeEventListener("keydown", onKeyDown, true);
      container.removeEventListener("wheel", onWheel, true);
      container.removeEventListener("pointerdown", onPointerDown, true);
    });
  }

  private closestFlowNode(target: EventTarget | null): BaklavaFlowNode | null {
    const el = target as HTMLElement | null;
    const nodeEl = el?.closest<HTMLElement>(".baklava-node");
    const id = nodeEl?.dataset.nodeId;
    return id ? this.nodeMap.get(id) ?? null : null;
  }

  private closestFlowEdge(target: EventTarget | null): BaklavaFlowEdge | null {
    const el = target as HTMLElement | null;
    const edgeEl = el?.closest<SVGGElement>(".re-flow-baklava__edge");
    const id = edgeEl?.dataset.edgeId;
    return id ? this.edgeMap.get(id) ?? null : null;
  }

  private onCanvasClick(ev: MouseEvent): void {
    const edge = this.closestFlowEdge(ev.target);
    if (edge) {
      this.selectedEdgeId = edge.flowId;
      this.vm?.displayedGraph.selectedNodes.splice(0);
      this.emitSelection();
      this.options.handlers?.onEdgeClick?.(this.readFlowEdge(edge), ev);
      this.emitGraph("edge:click", { edge: this.readFlowEdge(edge), e: ev });
      return;
    }
    const node = this.closestFlowNode(ev.target);
    if (node) {
      this.selectedEdgeId = null;
      this.options.handlers?.onNodeClick?.(this.readFlowNode(node), ev);
      this.emitGraph("node:click", { node: this.readFlowNode(node), e: ev });
      return;
    }
    this.selectedEdgeId = null;
    this.emitGraph("blank:click", { e: ev });
  }

  private onCanvasDblClick(ev: MouseEvent): void {
    const node = this.closestFlowNode(ev.target);
    if (!node) return;
    this.options.handlers?.onNodeDblClick?.(this.readFlowNode(node), ev);
    this.emitGraph("node:dblclick", { node: this.readFlowNode(node), e: ev });
  }

  private onCanvasContextMenu(ev: MouseEvent): void {
    ev.preventDefault();
    const edge = this.closestFlowEdge(ev.target);
    if (edge) {
      this.options.handlers?.onEdgeContextMenu?.(this.readFlowEdge(edge), ev);
      this.emitGraph("edge:contextmenu", { edge: this.readFlowEdge(edge), e: ev });
      return;
    }
    const node = this.closestFlowNode(ev.target);
    if (node) {
      this.options.handlers?.onNodeContextMenu?.(this.readFlowNode(node), ev);
      this.emitGraph("node:contextmenu", { node: this.readFlowNode(node), e: ev });
      return;
    }
    this.options.handlers?.onBlankContextMenu?.(ev);
    this.emitGraph("blank:contextmenu", { e: ev });
  }

  private onKeyDown(ev: KeyboardEvent): void {
    const target = ev.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      ev.stopPropagation();
      ev.shiftKey ? this.redo() : this.undo();
    } else if (mod && ev.key.toLowerCase() === "y") {
      ev.preventDefault();
      ev.stopPropagation();
      this.redo();
    } else if (mod && ev.key.toLowerCase() === "c") {
      ev.preventDefault();
      ev.stopPropagation();
      this.copySelected(false);
    } else if (mod && ev.key.toLowerCase() === "v") {
      ev.preventDefault();
      ev.stopPropagation();
      this.paste();
    } else if (mod && ev.key.toLowerCase() === "a") {
      ev.preventDefault();
      ev.stopPropagation();
      if (this.vm) this.vm.displayedGraph.selectedNodes.splice(0, this.vm.displayedGraph.selectedNodes.length, ...this.vm.displayedGraph.nodes);
      this.selectedEdgeId = null;
      this.emitSelection();
    } else if (ev.key === "Delete" || ev.key === "Backspace") {
      ev.preventDefault();
      ev.stopPropagation();
      this.removeSelected();
    }
  }

  private onWheel(ev: WheelEvent): void {
    if (!this.zoomEnabled || (this.wheelZoomRequiresModifier && !ev.ctrlKey && !ev.metaKey)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }

  private onPointerDown(ev: PointerEvent): void {
    if (this.panningEnabled || ev.button !== 0) return;
    const target = ev.target as HTMLElement | null;
    if (target?.closest(".baklava-node") || target?.closest(".re-flow-baklava__edge")) return;
    ev.stopPropagation();
  }

  private emitSelection(): void {
    if (!this.vm) return;
    const graph = this.vm.displayedGraph;
    let selection: FlowSelection = null;
    if (this.selectedEdgeId) {
      const edge = this.edgeMap.get(this.selectedEdgeId);
      if (edge) selection = { kind: "edge", edge: this.readFlowEdge(edge) };
    } else if (graph.selectedNodes.length === 1) {
      selection = { kind: "node", node: this.readFlowNode(graph.selectedNodes[0] as BaklavaFlowNode) };
    }
    this.options.handlers?.onSelect?.(selection);
    this.emitGraph("selection:changed", {
      selected: [
        ...graph.selectedNodes.map((node) => this.readFlowNode(node as BaklavaFlowNode)),
        ...(this.selectedEdgeId && this.edgeMap.has(this.selectedEdgeId) ? [this.readFlowEdge(this.edgeMap.get(this.selectedEdgeId)!)] : []),
      ],
    });
    this.refreshTrace();
  }

  private refreshTrace(): void {
    if (!this.vm) return;
    const edges = this.getData().edges;
    this.edgeMap.forEach((edge) => {
      edge.flowTrace = "";
      this.pushEdgeVisual(edge);
    });
    if (!this.traceEnabled) return;
    const focusId = this.selectedEdgeId ?? (this.vm.displayedGraph.selectedNodes.length === 1
      ? (this.vm.displayedGraph.selectedNodes[0] as BaklavaFlowNode).flowId
      : null);
    if (!focusId) return;
    const trace = collectTraceEdgeIds(edges, focusId, !!this.selectedEdgeId);
    const up = new Set(trace.up);
    const down = new Set(trace.down);
    edges.forEach((edge) => {
      const view = this.edgeMap.get(edge.id);
      if (!view) return;
      view.flowTrace = down.has(edge.id) ? "downstream" : up.has(edge.id) ? "upstream" : "muted";
      this.pushEdgeVisual(view);
    });
  }

  // ------------------------------------------------------------
  // 数据读写
  // ------------------------------------------------------------

  private readFlowNode(node: BaklavaFlowNode): FlowNode {
    return {
      id: node.flowId,
      type: node.flowType,
      label: node.flowLabel ?? node.title,
      x: Math.round(node.position?.x ?? 0),
      y: Math.round(node.position?.y ?? 0),
      data: node.flowData ? { ...node.flowData } : undefined,
    };
  }

  private readFlowEdge(edge: BaklavaFlowEdge): FlowEdge {
    const source = this.vm?.displayedGraph.findNodeById(edge.from.nodeId) as BaklavaFlowNode | undefined;
    const target = this.vm?.displayedGraph.findNodeById(edge.to.nodeId) as BaklavaFlowNode | undefined;
    return {
      id: edge.flowId,
      from: source?.flowId ?? "",
      to: target?.flowId ?? "",
      fromPort: edge.flowFromPort,
      toPort: edge.flowToPort,
      kind: edge.flowKind,
      label: edge.flowLabel || undefined,
      transfer: edge.flowTransfer,
      data: edge.flowData ? { ...edge.flowData } : undefined,
    };
  }

  private createNodeInternal(node: FlowNode): BaklavaFlowNode {
    const NodeClass = this.ensureNodeType(node.type);
    const instance = new NodeClass();
    const def = this.nodeTypes.find((item) => item.type === node.type);
    Object.assign(instance, {
      flowId: node.id,
      flowType: node.type,
      flowLabel: node.label,
      flowData: node.data ? { ...node.data } : {},
      flowColor: def?.color ?? DEFAULT_NODE_COLOR,
      flowIconPath: def?.path ?? resolveFlowIcon(node.type),
      flowImage: def?.image ?? "",
      flowStrokeColor: "",
      flowStrokeWidth: 1.5,
      flowStateText: "",
      flowLooping: false,
      flowStatus: "idle",
      flowFixed: !!def?.fixed,
    } satisfies Partial<BaklavaFlowNode>);
    instance.title = node.label;
    instance.position = { x: node.x, y: node.y };
    instance.width = NODE_WIDTH;
    this.vm!.displayedGraph.addNode(instance);
    this.nodeMap.set(node.id, instance);
    this.pushNodeVisual(instance);
    return instance;
  }

  private createEdgeInternal(edge: FlowEdge): BaklavaFlowEdge | null {
    const source = this.nodeMap.get(edge.from);
    const target = this.nodeMap.get(edge.to);
    if (!source || !target || edge.from === edge.to) return null;
    const ports = pickFlowPorts(
      { x: source.position.x, y: source.position.y },
      { x: target.position.x, y: target.position.y },
      edge.fromPort,
      edge.toPort,
      {
        fromType: source.flowType,
        toType: target.flowType,
        diamondTypes: this.options.diamondTypes ?? DEFAULT_DIAMOND_TYPES,
        fromSize: { width: NODE_WIDTH, height: NODE_HEIGHT },
        toSize: { width: NODE_WIDTH, height: NODE_HEIGHT },
      },
    );
    if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) return null;
    const from = source.outputs[OUTPUT_PORT_KEYS[ports.fromPort as FlowPort]];
    const to = target.inputs[INPUT_PORT_KEYS[ports.toPort as FlowPort]];
    if (!from || !to) return null;
    this.creatingEdgeId = edge.id;
    const connection = this.vm!.displayedGraph.addConnection(from, to);
    this.creatingEdgeId = null;
    if (!connection) return null;
    const view = connection as BaklavaFlowEdge;
    Object.assign(view, {
      flowId: edge.id,
      flowKind: edge.kind ?? "normal",
      flowLabel: edge.label ?? "",
      flowTransfer: edge.transfer !== false,
      flowFromPort: ports.fromPort as FlowPort,
      flowToPort: ports.toPort as FlowPort,
      flowData: edge.data ? { ...edge.data } : {},
      flowActive: this.activeEdges.has(edge.id),
      flowTrace: "",
    } satisfies Partial<BaklavaFlowEdge>);
    view.id = edge.id;
    this.edgeMap.set(edge.id, view);
    this.edgeMeta.set(edge.id, this.readFlowEdge(view));
    this.pushEdgeVisual(view);
    return view;
  }

  private replaceData(data: FlowGraphData, clearHistory: boolean): void {
    if (!this.vm) return;
    this.suspend += 1;
    try {
      const graph = this.vm.displayedGraph;
      [...graph.nodes].forEach((node) => graph.removeNode(node));
      [...graph.connections].forEach((connection) => graph.removeConnection(connection));
      this.nodeMap.clear();
      this.edgeMap.clear();
      this.edgeMeta.clear();
      this.selectedEdgeId = null;
      data.nodes.forEach((node) => this.createNodeInternal(node));
      data.edges.forEach((edge) => this.createEdgeInternal(edge));
      this.lastSnapshot = cloneData(this.getData());
      if (clearHistory) {
        this.historyStack = [];
        this.futureStack = [];
      }
    } finally {
      this.suspend -= 1;
    }
    this.emitChange();
    this.emitSelection();
    this.emitHistory();
  }

  setData(data: FlowGraphData): void {
    this.replaceData(data, true);
  }

  getData(): FlowGraphData {
    if (!this.vm) return { nodes: [], edges: [] };
    this.syncMaps();
    return {
      nodes: this.vm.displayedGraph.nodes.map((node) => this.readFlowNode(node as BaklavaFlowNode)),
      edges: this.vm.displayedGraph.connections.map((connection) => this.readFlowEdge(connection as BaklavaFlowEdge)),
    };
  }

  // ------------------------------------------------------------
  // 增删改
  // ------------------------------------------------------------

  addNode(type: string, x?: number, y?: number): FlowNode | null {
    if (this.hostState.readonly || !this.vm) return null;
    const rect = this.options.container.getBoundingClientRect();
    const px = x ?? this.toLocalPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).x - NODE_WIDTH / 2;
    const py = y ?? this.toLocalPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).y - NODE_HEIGHT / 2;
    const node: FlowNode = { id: makeId("node"), type, label: this.nodeTypes.find((item) => item.type === type)?.label ?? type, x: Math.round(px), y: Math.round(py) };
    this.suspend += 1;
    try { this.createNodeInternal(node); } finally { this.suspend -= 1; }
    this.recordIfChanged();
    this.emitGraph("cell:added", { cell: node });
    return node;
  }

  addEdge(patch: FlowEdgeCreatePatch): FlowEdge | null {
    if (this.hostState.readonly || !this.vm) return null;
    const source = this.nodeMap.get(patch.from);
    const target = this.nodeMap.get(patch.to);
    if (!source || !target || patch.from === patch.to) return null;
    const edge: FlowEdge = {
      id: patch.id ?? makeId("edge"),
      from: patch.from,
      to: patch.to,
      fromPort: patch.fromPort,
      toPort: patch.toPort,
      kind: patch.kind,
      label: patch.label,
      transfer: patch.transfer,
      data: patch.data,
    };
    const ports = pickFlowPorts(
      { x: source.position.x, y: source.position.y },
      { x: target.position.x, y: target.position.y },
      patch.fromPort,
      patch.toPort,
      { fromType: source.flowType, toType: target.flowType, diamondTypes: this.options.diamondTypes ?? DEFAULT_DIAMOND_TYPES },
    );
    if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) return null;
    if (this.options.canConnect && !this.options.canConnect({ from: this.readFlowNode(source), to: this.readFlowNode(target), fromPort: ports.fromPort, toPort: ports.toPort })) return null;
    this.suspend += 1;
    try {
      const created = this.createEdgeInternal(edge);
      if (!created) return null;
    } finally { this.suspend -= 1; }
    const result = this.edgeMeta.get(edge.id) ?? edge;
    this.recordIfChanged();
    this.emitGraph("cell:added", { cell: result });
    return result;
  }

  updateNode(id: string, patch: FlowNodeUpdatePatch): void {
    const node = this.nodeMap.get(id);
    if (!node) return;
    this.suspend += 1;
    try {
      if (patch.label != null) {
        node.title = patch.label;
        node.flowLabel = patch.label;
      }
      if (patch.data) node.flowData = { ...patch.data };
      if (patch.color != null) node.flowColor = patch.color;
      if (patch.iconPath != null) node.flowIconPath = patch.iconPath;
      if (patch.image != null) node.flowImage = patch.image;
      if (patch.strokeColor != null) node.flowStrokeColor = patch.strokeColor;
      if (patch.strokeWidth != null) node.flowStrokeWidth = patch.strokeWidth;
      if (patch.stateText != null) node.flowStateText = patch.stateText;
      if (patch.looping != null) node.flowLooping = patch.looping;
    } finally { this.suspend -= 1; }
    this.pushNodeVisual(node);
    this.recordIfChanged();
    this.emitGraph("cell:changed", { cell: this.readFlowNode(node) });
  }

  updateEdge(id: string, patch: FlowEdgeUpdatePatch): void {
    const current = this.edgeMap.get(id);
    if (!current) return;
    const meta = this.edgeMeta.get(id);
    const fromId = patch.from ?? meta?.from ?? "";
    const toId = patch.to ?? meta?.to ?? "";
    const nextEdge: FlowEdge = {
      ...meta!,
      id,
      from: fromId,
      to: toId,
      fromPort: patch.fromPort ?? meta?.fromPort,
      toPort: patch.toPort ?? meta?.toPort,
      kind: patch.kind ?? meta?.kind,
      label: patch.label ?? meta?.label,
      transfer: patch.transfer ?? meta?.transfer,
      data: patch.data ?? meta?.data,
    };
    this.suspend += 1;
    try {
      if (patch.from != null || patch.to != null || patch.fromPort != null || patch.toPort != null) {
        this.vm!.displayedGraph.removeConnection(current);
        this.edgeMap.delete(id);
        this.edgeMeta.delete(id);
        this.createEdgeInternal(nextEdge);
      } else {
        if (patch.kind != null) current.flowKind = patch.kind;
        if (patch.label != null) current.flowLabel = patch.label;
        if (patch.transfer != null) current.flowTransfer = patch.transfer;
        if (patch.data) current.flowData = { ...patch.data };
        this.edgeMeta.set(id, this.readFlowEdge(current));
      }
    } finally { this.suspend -= 1; }
    const updated = this.edgeMap.get(id);
    if (updated) this.pushEdgeVisual(updated);
    this.recordIfChanged();
    this.emitGraph("edge:changed", { edge: this.edgeMeta.get(id) ?? nextEdge });
    this.emitGraph("cell:changed", { cell: this.edgeMeta.get(id) ?? nextEdge });
  }

  // ------------------------------------------------------------
  // 历史与变更
  // ------------------------------------------------------------

  private recordIfChanged(): void {
    if (this.suspend || this.historyDisabled) return;
    const current = this.getData();
    if (sigOf(current) === sigOf(this.lastSnapshot)) return;
    this.historyStack.push(cloneData(this.lastSnapshot));
    if (this.historyStack.length > HISTORY_LIMIT) this.historyStack.shift();
    this.futureStack = [];
    this.lastSnapshot = cloneData(current);
    this.emitChange();
    this.emitHistory();
  }

  private onPositionsChange(): void {
    if (this.suspend) return;
    this.recordIfChanged();
    this.emitGraph("node:moved", {});
  }

  private emitChange(): void {
    const data = this.getData();
    this.lastSnapshot = cloneData(data);
    this.options.handlers?.onChange?.(data);
    this.emitGraph("cell:changed", { data });
    this.renderMinimap();
  }

  private emitHistory(): void {
    const state = { canUndo: this.canUndo(), canRedo: this.canRedo() };
    this.options.handlers?.onHistoryChange?.(state);
    this.emitGraph("history:change", { ...state, undoAble: state.canUndo, redoAble: state.canRedo });
  }

  batchUpdate(name: string, fn: () => void): void {
    void name;
    this.suspend += 1;
    try { fn(); } finally { this.suspend -= 1; }
    this.recordIfChanged();
  }

  undo(): void {
    if (this.hostState.readonly || this.historyDisabled || !this.historyStack.length) return;
    this.futureStack.push(cloneData(this.getData()));
    const previous = this.historyStack.pop()!;
    this.replaceData(previous, false);
    this.lastSnapshot = cloneData(previous);
    this.emitHistory();
  }

  redo(): void {
    if (this.hostState.readonly || this.historyDisabled || !this.futureStack.length) return;
    this.historyStack.push(cloneData(this.getData()));
    const next = this.futureStack.pop()!;
    this.replaceData(next, false);
    this.lastSnapshot = cloneData(next);
    this.emitHistory();
  }

  canUndo(): boolean { return !this.historyDisabled && this.historyStack.length > 0; }
  canRedo(): boolean { return !this.historyDisabled && this.futureStack.length > 0; }

  // ------------------------------------------------------------
  // 选择、复制、删除、对齐
  // ------------------------------------------------------------

  removeNodes(ids: string[]): number {
    if (this.hostState.readonly || !this.vm) return 0;
    const deletable = [...new Set(ids)].filter((id) => {
      const node = this.nodeMap.get(id);
      return !!node && !node.flowFixed;
    });
    if (!deletable.length) return 0;
    this.suspend += 1;
    try {
      deletable.forEach((id) => {
        const node = this.nodeMap.get(id);
        if (node) this.vm!.displayedGraph.removeNode(node);
      });
      this.syncMaps();
    } finally { this.suspend -= 1; }
    this.recordIfChanged();
    return deletable.length;
  }

  removeEdges(ids: string[]): number {
    if (this.hostState.readonly || !this.vm) return 0;
    const removed = [...new Set(ids)].filter((id) => this.edgeMap.has(id));
    if (!removed.length) return 0;
    this.suspend += 1;
    try {
      removed.forEach((id) => {
        const edge = this.edgeMap.get(id);
        if (edge) this.vm!.displayedGraph.removeConnection(edge);
      });
      this.syncMaps();
    } finally { this.suspend -= 1; }
    this.recordIfChanged();
    return removed.length;
  }

  removeSelected(): number {
    const nodeIds = this.getSelectedNodeIds();
    const edgeIds = this.selectedEdgeId ? [this.selectedEdgeId] : [];
    return this.removeNodes(nodeIds) + this.removeEdges(edgeIds);
  }

  copySelected(cut: boolean): void {
    if (!this.vm) return;
    const selected = this.getSelectedNodeIds();
    const nodes = this.getData().nodes.filter((node) => selected.includes(node.id));
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edges = this.getData().edges.filter((edge) => nodeIds.has(edge.from) || nodeIds.has(edge.to));
    this.clipboard = cloneData({ nodes, edges });
    if (cut) this.removeSelected();
  }

  paste(): void {
    if (this.hostState.readonly || !this.vm || !this.clipboard?.nodes.length) return;
    const idMap = new Map<string, string>();
    const copiedNodes = this.clipboard.nodes.map((node) => {
      const id = makeId("node");
      idMap.set(node.id, id);
      return { ...node, id, x: node.x + 24, y: node.y + 24, data: node.data ? { ...node.data } : undefined };
    });
    const copiedEdges = this.clipboard.edges.map((edge) => ({
      ...edge,
      id: makeId("edge"),
      from: idMap.get(edge.from) ?? edge.from,
      to: idMap.get(edge.to) ?? edge.to,
      data: edge.data ? { ...edge.data } : undefined,
    }));
    this.suspend += 1;
    try {
      copiedNodes.forEach((node) => this.createNodeInternal(node));
      copiedEdges.forEach((edge) => this.createEdgeInternal(edge));
      if (this.vm) this.vm.displayedGraph.selectedNodes.splice(0, this.vm.displayedGraph.selectedNodes.length, ...copiedNodes.map((node) => this.nodeMap.get(node.id)!));
      this.selectedEdgeId = null;
    } finally { this.suspend -= 1; }
    this.recordIfChanged();
    this.emitSelection();
  }

  selectNode(id: string): void {
    const node = this.nodeMap.get(id);
    if (!node || !this.vm) return;
    this.vm.displayedGraph.selectedNodes.splice(0, this.vm.displayedGraph.selectedNodes.length, node);
    this.selectedEdgeId = null;
    this.emitSelection();
  }

  getSelectedNodeIds(): string[] {
    return this.vm?.displayedGraph.selectedNodes.map((node) => (node as BaklavaFlowNode).flowId).filter(Boolean) ?? [];
  }

  clearSelection(): void {
    if (this.vm) this.vm.displayedGraph.selectedNodes.splice(0);
    this.selectedEdgeId = null;
    this.emitSelection();
  }

  alignSelected(mode: FlowAlignMode): void {
    if (this.hostState.readonly || !this.vm) return;
    const nodes = this.vm.displayedGraph.selectedNodes as BaklavaFlowNode[];
    if (nodes.length < 2) return;
    const minX = Math.min(...nodes.map((node) => node.position.x));
    const maxX = Math.max(...nodes.map((node) => node.position.x + NODE_WIDTH));
    const minY = Math.min(...nodes.map((node) => node.position.y));
    const maxY = Math.max(...nodes.map((node) => node.position.y + NODE_HEIGHT));
    this.suspend += 1;
    try {
      nodes.forEach((node) => {
        if (mode === "left") node.position.x = minX;
        if (mode === "right") node.position.x = maxX - NODE_WIDTH;
        if (mode === "center-x") node.position.x = (minX + maxX - NODE_WIDTH) / 2;
        if (mode === "top") node.position.y = minY;
        if (mode === "bottom") node.position.y = maxY - NODE_HEIGHT;
        if (mode === "center-y") node.position.y = (minY + maxY - NODE_HEIGHT) / 2;
      });
      if (mode === "distribute-x") {
        const sorted = [...nodes].sort((a, b) => a.position.x - b.position.x);
        const first = sorted[0].position.x;
        const last = sorted[sorted.length - 1].position.x;
        sorted.forEach((node, index) => { node.position.x = first + (last - first) * index / (sorted.length - 1); });
      }
      if (mode === "distribute-y") {
        const sorted = [...nodes].sort((a, b) => a.position.y - b.position.y);
        const first = sorted[0].position.y;
        const last = sorted[sorted.length - 1].position.y;
        sorted.forEach((node, index) => { node.position.y = first + (last - first) * index / (sorted.length - 1); });
      }
      nodes.forEach((node) => { node.position.x = Math.round(node.position.x); node.position.y = Math.round(node.position.y); });
    } finally { this.suspend -= 1; }
    this.recordIfChanged();
  }

  // ------------------------------------------------------------
  // 视图与布局
  // ------------------------------------------------------------

  applyInteraction(patch: FlowInteractionPatch): void {
    if (patch.panning != null) this.panningEnabled = patch.panning;
    if (patch.zoom != null) this.zoomEnabled = patch.zoom;
    if (patch.wheelZoomRequiresModifier != null) this.wheelZoomRequiresModifier = patch.wheelZoomRequiresModifier;
    if (patch.nodeDraggable != null) {
      this.nodeDraggable = patch.nodeDraggable;
      this.hostState.nodeDraggable = patch.nodeDraggable;
    }
  }

  setReadonly(readonly: boolean): void {
    this.hostState.readonly = readonly;
  }

  setEdgeActive(id: string | null, active = false): void {
    if (id == null) {
      this.activeEdges.clear();
      this.edgeMap.forEach((edge) => {
        edge.flowActive = false;
        this.pushEdgeVisual(edge);
      });
      return;
    }
    active ? this.activeEdges.add(id) : this.activeEdges.delete(id);
    const edge = this.edgeMap.get(id);
    if (edge) {
      edge.flowActive = active;
      this.pushEdgeVisual(edge);
    }
  }

  setSquirrelAnimation(enabled: boolean): void {
    // BaklavaJS 没有 X6 的松鼠路径动画；保留开关状态，执行态虚线由 setEdgeActive 承担。
    this.squirrelAnimation = enabled;
  }

  setTraceEnabled(enabled: boolean): void {
    this.traceEnabled = enabled;
    this.refreshTrace();
  }

  focusNode(id: string): void {
    const node = this.nodeMap.get(id);
    if (!node || !this.vm) return;
    this.selectNode(id);
    const graph = this.vm.displayedGraph;
    const width = Math.max(1, this.options.container.clientWidth);
    const height = Math.max(1, this.options.container.clientHeight);
    graph.panning.x = width / 2 / graph.scaling - (node.position.x + NODE_WIDTH / 2);
    graph.panning.y = height / 2 / graph.scaling - (node.position.y + NODE_HEIGHT / 2);
  }

  nodeClientRect(id: string): { left: number; top: number; width: number; height: number } | null {
    const node = this.nodeMap.get(id);
    if (!node) return null;
    const el = document.getElementById(node.id);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  showEdgeTools(id: string): void {
    if (!this.edgeMap.has(id)) return;
    if (this.vm) this.vm.displayedGraph.selectedNodes.splice(0);
    this.selectedEdgeId = id;
    this.emitSelection();
  }

  clearEdgeTools(): void {
    if (!this.selectedEdgeId) return;
    this.selectedEdgeId = null;
    this.emitSelection();
  }

  toLocalPoint(clientX: number, clientY: number): { x: number; y: number } {
    const graph = this.vm!.displayedGraph;
    const rect = this.options.container.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / graph.scaling - graph.panning.x,
      y: (clientY - rect.top) / graph.scaling - graph.panning.y,
    };
  }

  zoomBy(delta: number): void {
    if (!this.vm) return;
    const graph = this.vm.displayedGraph;
    graph.scaling = Math.max(graph.scaling * (1 + delta), this.vm.settings.panZoom.minScale);
  }

  resetZoom(): void {
    if (this.vm) this.vm.displayedGraph.scaling = 1;
  }

  getScale(): number { return this.vm?.displayedGraph.scaling ?? 1; }

  fit(): void {
    if (!this.vm) return;
    const nodes = this.vm.displayedGraph.nodes as BaklavaFlowNode[];
    if (!nodes.length) return;
    const left = Math.min(...nodes.map((node) => node.position.x));
    const right = Math.max(...nodes.map((node) => node.position.x + NODE_WIDTH));
    const top = Math.min(...nodes.map((node) => node.position.y));
    const bottom = Math.max(...nodes.map((node) => node.position.y + NODE_HEIGHT));
    const width = Math.max(1, this.options.container.clientWidth);
    const height = Math.max(1, this.options.container.clientHeight);
    const scale = Math.max(0.05, Math.min(1.2, (width - 96) / Math.max(1, right - left), (height - 96) / Math.max(1, bottom - top)));
    const graph = this.vm.displayedGraph;
    graph.scaling = scale;
    graph.panning.x = width / 2 / scale - (left + right) / 2;
    graph.panning.y = height / 2 / scale - (top + bottom) / 2;
  }

  fitCenter(): void { this.fit(); }

  tidy(): number {
    if (!this.vm) return 0;
    const nodes = this.vm.displayedGraph.nodes as BaklavaFlowNode[];
    if (nodes.length < 2) return 0;
    const edges = this.getData().edges;
    const layers = flowLayers(nodes.map((node) => ({ id: node.flowId, x: node.position.x })), edges);
    const first = layers[0] ?? [];
    const anchorX = Math.min(...first.map((id) => this.nodeMap.get(id)!.position.x + NODE_WIDTH / 2));
    const anchorY = Math.min(...first.map((id) => this.nodeMap.get(id)!.position.y));
    this.suspend += 1;
    try {
      layers.forEach((layer, row) => layer.forEach((id, col) => {
        const node = this.nodeMap.get(id);
        if (!node) return;
        node.position.x = Math.round(anchorX + (col - (layer.length - 1) / 2) * (NODE_WIDTH + TIDY_GAP_X) - NODE_WIDTH / 2);
        node.position.y = Math.round(anchorY + row * (NODE_HEIGHT + TIDY_GAP_Y));
      }));
    } finally { this.suspend -= 1; }
    this.recordIfChanged();
    this.fit();
    return nodes.length;
  }

  checkStructure(startType = "start", endType = "end"): FlowStructureIssue[] {
    return checkFlowStructure(this.getData(), startType, endType);
  }

  // ------------------------------------------------------------
  // JSON / PNG / 小地图
  // ------------------------------------------------------------

  toJSON(): Record<string, unknown> {
    return { ...this.editor.save(), reflow: this.getData() };
  }

  fromJSON(json: unknown): void {
    if (!json || typeof json !== "object") return;
    const value = json as Record<string, unknown>;
    if (value.reflow && typeof value.reflow === "object") {
      this.setData(value.reflow as FlowGraphData);
      return;
    }
    this.suspend += 1;
    this.loadingNative = true;
    try { this.editor.load(json as any); } finally {
      this.loadingNative = false;
      this.suspend -= 1;
    }
    this.syncMaps();
    this.lastSnapshot = cloneData(this.getData());
    this.historyStack = [];
    this.futureStack = [];
    this.emitChange();
    this.emitSelection();
    this.emitHistory();
  }

  exportPNG(filename = "flow.png"): void {
    const host = this.options.container.querySelector<HTMLElement>(".re-flow-baklava-host") ?? this.options.container;
    const width = Math.max(1, host.scrollWidth);
    const height = Math.max(1, host.scrollHeight);
    const clone = host.cloneNode(true) as HTMLElement;
    clone.style.width = `${width}px`;
    clone.style.height = `${height}px`;
    let css = "";
    try {
      for (const sheet of Array.from(document.styleSheets)) {
        try { css += Array.from(sheet.cssRules).map((rule) => rule.cssText).join("\n"); } catch { /* 跨域样式表跳过 */ }
      }
    } catch { /* 忽略 */ }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px"><style>${css}</style>${clone.outerHTML}</div></foreignObject></svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = getComputedStyle(host).getPropertyValue("--bg-page") || getComputedStyle(document.documentElement).getPropertyValue("--bg-page");
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0);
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

  private setupMinimap(): void {
    if (!this.options.minimapContainer) return;
    this.minimapCanvas = document.createElement("canvas");
    this.minimapCanvas.className = "baklava-minimap";
    this.minimapCanvas.width = 360;
    this.minimapCanvas.height = 220;
    Object.assign(this.minimapCanvas.style, { display: "block", width: "180px", height: "110px" });
    this.options.minimapContainer.appendChild(this.minimapCanvas);
    this.renderMinimap();
  }

  private renderMinimap(): void {
    const canvas = this.minimapCanvas;
    if (!canvas || !this.vm) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const nodes = this.getData().nodes;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!nodes.length) return;
    const margin = 20;
    const minX = Math.min(...nodes.map((n) => n.x));
    const maxX = Math.max(...nodes.map((n) => n.x + NODE_WIDTH));
    const minY = Math.min(...nodes.map((n) => n.y));
    const maxY = Math.max(...nodes.map((n) => n.y + NODE_HEIGHT));
    const scale = Math.min((w - margin * 2) / Math.max(1, maxX - minX), (h - margin * 2) / Math.max(1, maxY - minY));
    const ox = (w - (maxX - minX) * scale) / 2;
    const oy = (h - (maxY - minY) * scale) / 2;
    const edges = this.getData().edges;
    ctx.strokeStyle = "rgba(125,140,170,0.6)";
    ctx.lineWidth = 1;
    edges.forEach((edge) => {
      const a = nodes.find((n) => n.id === edge.from);
      const b = nodes.find((n) => n.id === edge.to);
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo(ox + (a.x + NODE_WIDTH / 2 - minX) * scale, oy + (a.y + NODE_HEIGHT / 2 - minY) * scale);
      ctx.lineTo(ox + (b.x + NODE_WIDTH / 2 - minX) * scale, oy + (b.y + NODE_HEIGHT / 2 - minY) * scale);
      ctx.stroke();
    });
    nodes.forEach((node) => {
      const selected = this.vm!.displayedGraph.selectedNodes.some((sel) => (sel as BaklavaFlowNode).flowId === node.id);
      ctx.fillStyle = selected ? "#6d5dfc" : "rgba(125,140,170,0.9)";
      ctx.fillRect(ox + (node.x - minX) * scale, oy + (node.y - minY) * scale, Math.max(3, NODE_WIDTH * scale), Math.max(3, NODE_HEIGHT * scale));
    });
  }

  private emitGraph(name: string, payload: unknown): void {
    this.listeners.get(name)?.forEach((handler) => handler(payload));
  }

  private createGraphAdapter(): FlowEngineGraph {
    return {
      on: (name: string, handler: FlowEngineHandler) => {
        name.split(",").map((p) => p.trim()).filter(Boolean).forEach((eventName) => {
          const set = this.listeners.get(eventName) ?? new Set<FlowEngineHandler>();
          set.add(handler);
          this.listeners.set(eventName, set);
        });
        return this.graph;
      },
      off: (name?: string, handler?: FlowEngineHandler) => {
        if (name == null) this.listeners.clear();
        else {
          name.split(",").map((p) => p.trim()).filter(Boolean).forEach((eventName) => {
            if (!handler) this.listeners.delete(eventName);
            else {
              const set = this.listeners.get(eventName);
              set?.delete(handler);
              if (!set?.size) this.listeners.delete(eventName);
            }
          });
        }
        return this.graph;
      },
      showGrid: () => { this.hostState.grid = true; return this.graph; },
      hideGrid: () => { this.hostState.grid = false; return this.graph; },
      disableHistory: () => { this.historyDisabled = true; return this.graph; },
      enableHistory: () => { this.historyDisabled = false; return this.graph; },
      cleanHistory: () => { this.historyStack = []; this.futureStack = []; this.emitHistory(); return this.graph; },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cleanups.forEach((cleanup) => cleanup());
    this.tokens.length = 0;
    this.minimapCanvas?.remove();
    this.app.unmount();
  }
}
