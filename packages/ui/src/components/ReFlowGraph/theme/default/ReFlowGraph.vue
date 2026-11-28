<script setup lang="ts">
/**
 * ReFlowGraph —— 可视化流程设计器（X6 / Three.js 2.5D 内核）
 *
 * 一个页面内完成整条流程：左侧调色板（点击或拖拽入板）→ 画布连磁吸出正交彩线 →
 * 点节点/连线后右侧停靠面板直接编辑参数（表单由 #properties 插槽提供，组件不猜业务）。
 *
 * 节点是 216×64 的横向卡片：X6 由 Vue 组件渲染，Three.js 2.5D 由内置 Canvas 卡片绘制。
 *
 * 提供能力：撤销重做、框选、复制粘贴、辅助线、就地改名、右键菜单、结构预检、
 * 缩放/适配/网格/小地图、PNG 导出、JSON 导入导出。
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch } from "vue";
import ReButton from "../../../ReButton/ReButton.vue";
import ReSegmented from "../../../ReSegmented";
import { FlowGraphEngine as X6FlowGraphEngine } from "../../internals/engine";
import type {
  FlowEngineOptions,
  FlowGraphEngine as FlowGraphEngineContract,
  FlowGraphEngineKind,
} from "../../internals/engine-types";
import { resolveFlowIcon } from "../../internals/icons";
import type {
  FlowAlignMode,
  FlowEdge,
  FlowGraphData,
  FlowMenuItem,
  FlowNode,
  FlowNodeTypeDef,
  FlowSelection,
  FlowStructureIssue,
  FlowToolbarPosition,
  FlowToolbarVisibility,
} from "../../internals/types";
import type { Component } from "vue";
import ReDialog from "../../../ReDialog";

defineOptions({ name: "ReFlowGraph" });

const props = withDefaults(
  defineProps<{
    /** 渲染内核；运行时切换会保留当前 FlowGraphData。 */
    engine?: FlowGraphEngineKind;
    /** 整图数据 */
    data?: FlowGraphData;
    /** 调色板节点类型（一般由后端 metas 驱动） */
    nodeTypes?: FlowNodeTypeDef[];
    /** 只读 */
    readonly?: boolean;
    height?: string | number;
    width?: string | number;
    showToolbar?: boolean;
    /** 编辑时常显，只读时悬停显示；hidden 与 showToolbar=false 均完全隐藏。 */
    toolbarVisibility?: FlowToolbarVisibility;
    /** 编辑时位于顶部，只读时在底部悬浮；可显式覆盖。 */
    toolbarPosition?: FlowToolbarPosition;
    showPalette?: boolean;
    /** 右侧属性停靠区，只读视图可关掉 */
    showProperties?: boolean;
    /** 开始 / 结束节点类型名，结构预检用 */
    startType?: string;
    endType?: string;
    /** 面板区标题 */
    propertiesTitle?: string;
    /**
     * 缩略图开关。缺省 false —— 原来只能在工具栏上手动点，宿主控不了初始状态，
     * 这里补成 prop。
     *
     * 语义是「初始值 + 后续变更跟随」：**prop 是初值来源，之后两者平级**。
     * 用户点工具栏的「缩略图」按钮直接写内部 `ui.minimap`，不会回写 prop，
     * 所以宿主若想强制覆盖，得在用户点过之后重新把 prop 设一次。
     * 之所以这样设计：让宿主能控制初始状态即可，把工具栏变成双向绑定的受控组件
     * 会让「宿主只想给个默认值」也变成负担。
     */
    showMinimap?: boolean;
    /** 左键拖动空白区平移，缺省 true */
    panning?: boolean;
    /** 滚轮缩放，缺省 true；是否要求 ctrl/meta 由 wheelZoomRequiresModifier 控制 */
    zoom?: boolean;
    /** 滚轮缩放是否要求 ctrl/meta，缺省 true。 */
    wheelZoomRequiresModifier?: boolean;
    /** 节点能否被拖动，缺省 true；`readonly` 仍然一票否决 */
    nodeDraggable?: boolean;
    /**
     * 当前正在推进的连线 id 集合；命中的连线显示流动虚线。
     *
     * 传空数组即清除动画；图数据重新灌入后会自动重新套用，
     * 宿主不需要自己碰 X6 view / class。
     */
    activeEdgeIds?: string[];
    /** 松鼠路径动画初始值，后续 prop 变化会同步到工具栏。 */
    squirrelAnimation?: boolean;
    /**
     * 右键菜单项，缺省为内置的「重命名 / 定位 / 复制 / 删除」四项。
     *
     * 传空数组即彻底关掉右键菜单。每项给 `action` 走内置实现，或给 `onClick` 自己处理。
     */
    menuItems?: FlowMenuItem[];
    /**
     * 自定义节点体组件，替代内置的 `FlowNodeCard`。
     *
     * 组件会被 `x6-vue-shape` 挂到节点的 `<foreignObject>` 里，收两个 prop：
     * `node`（{@link X6Node}）与 `graph`。**注意拿不到宿主作用域的插槽** ——
     * vue-shape 是自己 `createApp` 起的独立应用，插槽与 provide/inject 都不跨应用。
     * 需要内容就靠 `node.getData()` 读业务数据自己渲染。
     */
    nodeComponent?: Component | null;
    /**
     * 选中节点/连线时自动高亮其上下游链路（链路追踪），缺省关。
     *
     * 打开后：单选节点 → 上游连线染蓝、下游连线染青、其余压暗；
     * 多选或清空选中即恢复。只改视觉（view class），不进撤销栈、不触发 change。
     */
     traceOnSelect?: boolean;
    /** 设计期连线校验钩子；返回 false 时拒绝本次连线。 */
    canConnect?: (ctx: { from: FlowNode; to: FlowNode; fromPort?: string; toPort?: string }) => boolean;
  }>(),
  {
    data: () => ({ nodes: [], edges: [] }),
    engine: "x6",
    nodeTypes: () => [],
    readonly: false,
    height: "100%",
    width: "100%",
    showToolbar: true,
    showPalette: true,
    showProperties: true,
    startType: "start",
    endType: "end",
    propertiesTitle: "属性",
    showMinimap: false,
    panning: true,
    zoom: true,
    wheelZoomRequiresModifier: true,
    nodeDraggable: true,
    activeEdgeIds: () => [],
    squirrelAnimation: false,
    traceOnSelect: false,
  },
);

const emit = defineEmits<{
  (e: "ready", engine: FlowGraphEngineContract): void;
  (e: "engine-error", engine: FlowGraphEngineKind, error: unknown): void;
  (e: "change", data: FlowGraphData): void;
  (e: "select", selection: FlowSelection): void;
  (e: "node-click", node: FlowNode, ev: MouseEvent): void;
  (e: "node-dblclick", node: FlowNode, ev: MouseEvent): void;
  (e: "node-contextmenu", node: FlowNode, ev: MouseEvent): void;
  (e: "edge-contextmenu", edge: FlowEdge, ev: MouseEvent): void;
  (e: "blank-contextmenu", ev: MouseEvent): void;
  (e: "edge-click", edge: FlowEdge, ev: MouseEvent): void;
  (e: "edge-connected", edge: FlowEdge): void;
  (e: "history-change", state: { canUndo: boolean; canRedo: boolean }): void;
}>();

const canvasRef = ref<HTMLDivElement | null>(null);
const minimapRef = ref<HTMLDivElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const engine = shallowRef<FlowGraphEngineContract | null>(null);

const ui = reactive({
  // 缩略图的显示态。prop 是「源」、这里是被工具栏按钮和 v-show 消费的值，
  // 所以两处都要写：watch 负责 prop -> ui，工具栏点击负责 ui -> prop 之外的单向覆盖。
  minimap: props.showMinimap,
  grid: true,
  collapsed: false,
  // 属性面板弹窗：面板被拖窄或收起时，「弹窗」按钮把同一份 #properties 内容放进对话框编辑。
  // 只在打开时才渲染槽（v-if），否则页面上会同时存在两份表单实例，自动化定位与事件都会打架。
  popup: false,
  /** 右侧属性停靠区宽度（px），由左边框热区拖拽调整 */
  propsWidth: 400,
  /** 拖拽调宽过程中为 true：期间关掉宽度过渡，否则面板会「追着鼠标跑」 */
  resizing: false,
  /** 面板是否浮起（脱离右侧停靠）。浮起后可整体拖动到任意位置 */
  floated: false,
  /** 浮起时面板左上角相对外壳的坐标（px） */
  floatX: 0,
  floatY: 0,
  scale: 1,
  canUndo: false,
  canRedo: false,
  nodes: 0,
  edges: 0,
  squirrelAnimation: props.squirrelAnimation,
});
const selection = ref<FlowSelection>(null);
/** 当前框选中的节点数；≥2 时显示对齐/分布工具条（引擎 onSelect 回调里同步） */
const alignCount = ref(0);

/**
 * 选中对象徽标文案（UI 稿面板头胶囊「抽取节点」）：节点给「类型 + 节点」
 * （如 {@code 数据库节点}），连线给「连线」。类型文案从 nodeTypes（宿主 meta）查，
 * 查不到回落 flowType 本身；label 已带「节点」后缀时不再叠字。
 */
const selectionBadge = computed(() => {
  const sel = selection.value;
  if (!sel) return "";
  if (sel.kind === "edge") return "连线";
  const label = props.nodeTypes.find((t) => t.type === sel.node.type)?.label ?? sel.node.type;
  return label.endsWith("节点") ? label : `${label}节点`;
});
const issues = ref<FlowStructureIssue[]>([]);
const rename = reactive({ visible: false, value: "", id: "", left: 0, top: 0, width: 120 });
const menu = reactive({
  visible: false, x: 0, y: 0,
  node: null as FlowNode | null,
  edge: null as FlowEdge | null,
  event: null as MouseEvent | null,
});

/**
 * 右键菜单实际渲染的项。
 *
 * 按右键对象分流：连线 → 连线菜单（删除连线 / 定位）；节点 → 节点菜单
 * （重命名 / 定位 / 复制 / 删除）+「添加节点」分组；空白处 → 只有
 * 「添加节点」分组。宿主传 `menuItems` 则整体接管（行为与重构前一致），
 * 传空数组即彻底关掉菜单。
 */
const menuItems = computed<FlowMenuItem[]>(() => {
  if (props.menuItems) {
    return props.menuItems;
  }
  // 连线右键：删除连线 / 定位
  if (menu.edge) {
    return [
      { key: "edge-delete", label: "删除连线", action: "delete-edge", danger: true },
      { key: "edge-locate", label: "定位", action: "locate-edge" },
    ];
  }
  const items: FlowMenuItem[] = [];
  // 节点右键：先列节点自身的四项
  if (menu.node) {
    items.push(
      { key: "rename", label: "重命名", action: "rename" },
      { key: "locate", label: "定位", action: "locate" },
      { key: "copy", label: "复制", action: "copy" },
      { key: "delete", label: "删除", action: "delete", danger: true },
    );
  }
  // 「添加节点」分组：收起为二级菜单，落点取右键处坐标，
  // 添加后选中并通知宿主打开节点配置（右键 → 添加 → 直接配参数）
  if (props.nodeTypes.length) {
    const groups: { name: string; items: FlowNodeTypeDef[] }[] = [];
    props.nodeTypes.forEach((t) => {
      const name = t.group ?? "节点";
      let bucket = groups.find((g) => g.name === name);
      if (!bucket) {
        bucket = { name, items: [] };
        groups.push(bucket);
      }
      bucket.items.push(t);
    });
    const children: FlowMenuItem[] = [];
    groups.forEach((g) => {
      if (groups.length > 1) {
        children.push({ key: `add-g-${g.name}`, label: g.name, header: g.name });
      }
      g.items.forEach((t) => {
        children.push({
          key: `add-${t.type}`,
          label: t.label,
          action: "add",
          addType: t.type,
        });
      });
    });
    items.push({ key: "add-group", label: "添加节点", children });
  }
  return items;
});

/**
 * 右键菜单定位。
 *
 * <p>菜单是 fixed 定位、坐标取右键处（clientX/Y）。贴近右 / 下边缘时
 * 反向展开，避免菜单被视口裁掉一半。高度按项数估算（每项约 30px）。</p>
 */
const menuStyle = computed(() => {
  const W = 188;
  const h = menuItems.value.length * 30 + 10;
  let left = menu.x;
  let top = menu.y;
  if (left + W > window.innerWidth - 8) {
    left = Math.max(8, window.innerWidth - W - 8);
  }
  if (top + h > window.innerHeight - 8) {
    top = Math.max(8, window.innerHeight - h - 8);
  }
  return { left: `${left}px`, top: `${top}px` };
});

const shellStyle = computed(() => ({
  height: typeof props.height === "number" ? `${props.height}px` : props.height,
  width: typeof props.width === "number" ? `${props.width}px` : props.width,
}));

const resolvedToolbarVisibility = computed(() =>
  props.showToolbar ? (props.toolbarVisibility ?? (props.readonly ? "hover" : "always")) : "hidden",
);
const resolvedToolbarPosition = computed(() =>
  props.toolbarPosition ?? (props.readonly ? "bottom" : "top"),
);

/**
 * 属性面板样式。
 *
 * <p>停靠态只有宽度；浮起态换成 absolute 定位的左上角坐标 + 宽度，
 * 由 startPanelDrag 写 floatX/floatY、dockPanel 清回停靠。</p>
 */
const panelStyle = computed(() => {
  const width = ui.collapsed ? "40px" : `${ui.propsWidth}px`;
  if (ui.floated) {
    return { left: `${ui.floatX}px`, top: `${ui.floatY}px`, width };
  }
  return { width };
});

/** 调色板搜索词：按名称 / 类型标识过滤，命中项保留在原分组里，空组整体隐藏 */
const paletteSearch = ref("");

/** 调色板按 group 分段（套用搜索过滤） */
const palette = computed(() => {
  const kw = paletteSearch.value.trim().toLowerCase();
  const groups: { name: string; items: FlowNodeTypeDef[] }[] = [];
  props.nodeTypes.forEach((t) => {
    if (kw && !`${t.label} ${t.type}`.toLowerCase().includes(kw)) {
      return;
    }
    const name = t.group ?? "节点";
    let bucket = groups.find((g) => g.name === name);
    if (!bucket) {
      bucket = { name, items: [] };
      groups.push(bucket);
    }
    bucket.items.push(t);
  });
  return groups.filter((g) => g.items.length > 0);
});

function iconOf(t: FlowNodeTypeDef): string {
  return t.path ?? resolveFlowIcon(t.type);
}

/** 调色板项的主色（CSS 变量） */
function chipStyle(t: FlowNodeTypeDef): Record<string, string> {
  return { "--chip-color": t.color || "var(--brand-500)" };
}

/**
 * 画布结构签名。父级常把 change 事件的数据回写进 props.data，
 * 用它判断是否真的换了一张图，避免自激重载丢掉撤销栈和选中态。
 */
function sigOf(d: FlowGraphData): string {
  return JSON.stringify([
    (d.nodes ?? []).map((n) => [n.id, n.type, n.label, n.x, n.y]),
    (d.edges ?? []).map((e) => [e.id, e.from, e.to, e.kind, e.label, e.transfer]),
  ]);
}

/**
 * 统计画布上的节点/连线数。
 *
 * <p>引擎实例可以直接传进来，因为引擎是在构造函数末尾回调 {@code onReady} 的——
 * 那时外壳自己的 {@code engine.value} 还没被赋值（赋值要等构造函数返回），
 * 只认 {@code engine.value} 的写法在 onReady 里会整段空转，计数永远停在 0，
 * 空态遮罩还会因此盖住画布、节点点不动（实测）。</p>
 *
 * @param eng 目标引擎；缺省用外壳持有的那个
 */
function syncStat(eng: FlowGraphEngineContract | null = engine.value) {
  if (!eng) return;
  const d = eng.getData();
  ui.nodes = d.nodes.length;
  ui.edges = d.edges.length;
}

/** 当前动画补帧定时器：只补一次，避免 activeEdgeIds watcher 自激排队 */
let activeEdgeTimer: number | null = null;

/**
 * 把「当前推进的边」同步到画布：只切容器动画类，不改 flowKind / flowTransfer。
 *
 * @param eng 目标引擎；缺省用外壳持有的实例
 */
function applyActiveEdges(eng: FlowGraphEngineContract | null = engine.value): void {
  if (!eng) return;
  const active = new Set(props.activeEdgeIds ?? []);
  // 有边在推进时给画布挂聚焦类：其余连线压暗，焦点自己浮出来
  canvasRef.value?.classList.toggle("flow-edge-focus", active.size > 0);
  eng.getData().edges.forEach((edge) => {
    eng.setEdgeActive(edge.id, active.has(edge.id));
  });
}

/**
 * 先同步一次，再补一帧。X6 在 setData 后异步创建 edge view，
 * onReady / 数据回灌的同一 tick 里 view 还不存在；只补一次，不循环。
 *
 * @param eng 目标引擎；缺省用外壳持有的实例
 */
function scheduleActiveEdges(eng: FlowGraphEngineContract | null = engine.value): void {
  applyActiveEdges(eng);
  if (!eng || !(props.activeEdgeIds?.length)) return;
  if (activeEdgeTimer != null) {
    window.clearTimeout(activeEdgeTimer);
  }
  activeEdgeTimer = window.setTimeout(() => {
    activeEdgeTimer = null;
    applyActiveEdges(engine.value);
  }, 0);
}

let engineGeneration = 0;
let mounted = false;

async function mountEngine(kind: FlowGraphEngineKind): Promise<void> {
  const generation = ++engineGeneration;
  let Engine25D: typeof import("../../internals/engine-25d").FlowGraphEngine25D | undefined;
  let loadError: unknown;
  if (kind === "25d") {
    try {
      ({ FlowGraphEngine25D: Engine25D } = await import("../../internals/engine-25d"));
    } catch (error) {
      loadError = error;
    }
  }
  if (generation !== engineGeneration || !canvasRef.value) return;
  if (loadError && engine.value) {
    emit("engine-error", kind, loadError);
    return;
  }

  const initialData = engine.value?.getData() ?? props.data ?? { nodes: [], edges: [] };
  const createStage = (host: HTMLElement | null, className = ""): HTMLDivElement => {
    const element = document.createElement("div");
    element.className = className;
    Object.assign(element.style, { position: "absolute", inset: "0", visibility: "hidden", pointerEvents: "none" });
    host?.appendChild(element);
    return element;
  };
  let stage = createStage(canvasRef.value, "flow-engine-stage");
  let minimapStage = createStage(minimapRef.value);

  let instance: FlowGraphEngineContract | null = null;
  // 候选画布初始化时保持静默；旧画布在新实例提交前仍可正常响应。
  const isLive = () => instance != null && engine.value === instance;
  const options: FlowEngineOptions = {
    container: stage,
    minimapContainer: minimapStage,
    nodeTypes: props.nodeTypes,
    readonly: props.readonly,
    grid: ui.grid,
    panning: props.panning,
    zoom: props.zoom,
    wheelZoomRequiresModifier: props.wheelZoomRequiresModifier,
    nodeDraggable: props.nodeDraggable,
    nodeComponent: props.nodeComponent,
    traceOnSelect: props.traceOnSelect,
    squirrelAnimation: ui.squirrelAnimation,
    canConnect: props.canConnect,
    handlers: {
      onScale: (scale: number) => { if (isLive()) ui.scale = scale; },
      onSelect: (sel: FlowSelection) => {
        if (!isLive()) return;
        selection.value = sel;
        alignCount.value = instance?.getSelectedNodeIds().length ?? 0;
        emit("select", sel);
      },
      onChange: (data: FlowGraphData) => {
        if (!isLive()) return;
        applied = sigOf(data);
        ui.nodes = data.nodes.length;
        ui.edges = data.edges.length;
        emit("change", data);
      },
      onNodeClick: (node: FlowNode, ev: MouseEvent) => { if (isLive()) emit("node-click", node, ev); },
      onNodeDblClick: (node: FlowNode, ev: MouseEvent) => {
        if (!isLive()) return;
        emit("node-dblclick", node, ev);
        startRename(node.id);
      },
      onNodeContextMenu: (node: FlowNode, ev: MouseEvent) => {
        if (!isLive()) return;
        menu.visible = true; menu.x = ev.clientX; menu.y = ev.clientY;
        menu.node = node; menu.edge = null; menu.event = ev;
        emit("node-contextmenu", node, ev);
      },
      onEdgeContextMenu: (edge: FlowEdge, ev: MouseEvent) => {
        if (!isLive()) return;
        menu.visible = true; menu.x = ev.clientX; menu.y = ev.clientY;
        menu.edge = edge; menu.node = null; menu.event = ev;
        emit("edge-contextmenu", edge, ev);
      },
      onBlankContextMenu: (ev: MouseEvent) => {
        if (!isLive()) return;
        menu.visible = true; menu.x = ev.clientX; menu.y = ev.clientY;
        menu.node = null; menu.edge = null; menu.event = ev;
        emit("blank-contextmenu", ev);
      },
      onEdgeClick: (edge: FlowEdge, ev: MouseEvent) => { if (isLive()) emit("edge-click", edge, ev); },
      onEdgeConnected: (edge: FlowEdge) => { if (isLive()) emit("edge-connected", edge); },
      onHistoryChange: (state: { canUndo: boolean; canRedo: boolean }) => {
        if (!isLive()) return;
        ui.canUndo = state.canUndo; ui.canRedo = state.canRedo;
        emit("history-change", state);
      },
    },
  };

  if (loadError) emit("engine-error", kind, loadError);
  if (generation !== engineGeneration || !canvasRef.value) {
    stage.remove();
    minimapStage.remove();
    return;
  }
  try {
    instance = Engine25D ? new Engine25D(options) : new X6FlowGraphEngine(options);
    instance.setData(initialData);
  } catch (error) {
    instance?.dispose();
    instance = null;
    stage.remove();
    minimapStage.remove();
    emit("engine-error", Engine25D ? "25d" : "x6", error);
    if (generation !== engineGeneration || !canvasRef.value) return;
    if (Engine25D && !engine.value) {
      stage = createStage(canvasRef.value, "flow-engine-stage");
      minimapStage = createStage(minimapRef.value);
      try {
        instance = new X6FlowGraphEngine({ ...options, container: stage, minimapContainer: minimapStage });
        instance.setData(initialData);
      } catch (fallbackError) {
        instance?.dispose();
        stage.remove();
        minimapStage.remove();
        emit("engine-error", "x6", fallbackError);
        return;
      }
    } else {
      return;
    }
  }
  if (generation !== engineGeneration || !canvasRef.value || !instance) {
    instance?.dispose();
    stage.remove();
    minimapStage.remove();
    return;
  }
  const previous = engine.value;
  engine.value = instance;
  previous?.dispose();
  canvasRef.value.replaceChildren(stage);
  minimapRef.value?.replaceChildren(minimapStage);
  stage.style.visibility = "visible";
  stage.style.pointerEvents = "auto";
  minimapStage.style.visibility = "visible";
  minimapStage.style.pointerEvents = "auto";
  selection.value = null;
  alignCount.value = 0;
  menu.visible = false;
  menu.node = null;
  menu.edge = null;
  menu.event = null;
  rename.visible = false;
  ui.popup = false;
  ui.canUndo = false;
  ui.canRedo = false;
  ui.scale = instance.getScale();
  issues.value = [];
  applied = sigOf(initialData);
  syncStat(instance);
  emit("select", null);
  emit("history-change", { canUndo: false, canRedo: false });
  emit("change", instance.getData());
  emit("ready", instance);
  // ready 监听方可能同步灌入数据；重新统计并在下一帧补套运行态边高亮。
  syncStat(instance);
  scheduleActiveEdges(instance);
}

onMounted(async () => {
  await nextTick();
  mounted = true;
  void mountEngine(props.engine);
});

watch(() => props.engine, (kind) => {
  if (mounted) void mountEngine(kind);
});

onBeforeUnmount(() => {
  mounted = false;
  engineGeneration += 1;
  if (activeEdgeTimer != null) {
    window.clearTimeout(activeEdgeTimer);
    activeEdgeTimer = null;
  }
  engine.value?.dispose();
  engine.value = null;
});

let applied = sigOf({ nodes: [], edges: [] });

watch(
  () => props.data,
  () => {
    if (!engine.value) return;
    // 计数先刷：签名相同只说明「图没换」，不代表「上一轮灌图的统计已经落过」。
    // 灌图可能发生在 onReady 内部（引擎直写、绕开 prop），那一次统计是在
    // 构造函数里跑的、engine.value 尚未赋值，属于空转，这里必须补一次。
    syncStat();
    const next = sigOf(props.data ?? { nodes: [], edges: [] });
    if (next === applied) return;
    applied = next;
    engine.value.setData(props.data ?? { nodes: [], edges: [] });
    syncStat();
    scheduleActiveEdges();
  },
  { deep: true },
);

// 当前推进边变化：重放动画类；空数组即清除。
watch(
  () => props.activeEdgeIds,
  () => scheduleActiveEdges(),
  { deep: true },
);

watch(() => props.squirrelAnimation, (enabled) => { ui.squirrelAnimation = enabled; });
watch(() => ui.squirrelAnimation, (enabled) => engine.value?.setSquirrelAnimation(enabled));

// 交互开关：prop 变化后引擎可能还没建（首帧），交给 applyInteraction 里的空引用兜住，
// 真正生效的时机是引擎 onReady 之后 —— 那时构造参数已经带上了最新值，无需再补。
watch(
  () => [props.panning, props.zoom, props.wheelZoomRequiresModifier, props.nodeDraggable] as const,
  ([panning, zoom, wheelZoomRequiresModifier, nodeDraggable]) => {
    engine.value?.applyInteraction({ panning, zoom, wheelZoomRequiresModifier, nodeDraggable });
  },
);

// 只读同样要在运行期生效。少了这个 watch，宿主做「查看 / 编辑」切换时 prop 变了
// 但引擎还停在建图那一刻的只读值上，画布照样能拖（实测确认）。
// 顺序有讲究：先同步 readonly 再套交互开关，否则退出只读的那一帧会先用旧的
// readonly=true 把 nodeDraggable 吞掉。
watch(
  () => props.readonly,
  (v) => {
    engine.value?.setReadonly(v);
    engine.value?.applyInteraction({
      panning: props.panning,
      zoom: props.zoom,
      wheelZoomRequiresModifier: props.wheelZoomRequiresModifier,
      nodeDraggable: props.nodeDraggable,
    });
  },
);

// 缩略图是纯 UI 态，不需要引擎配合，直接同步显示
watch(
  () => props.showMinimap,
  (v) => {
    ui.minimap = v;
  },
);

// ------------------------------------------------------------
// 画布动作
// ------------------------------------------------------------
function addAtCenter(type: string) {
  const node = engine.value?.addNode(type);
  if (node) issues.value = [];
}

function onDrop(ev: DragEvent) {
  ev.preventDefault();
  const type = ev.dataTransfer?.getData("application/x-flow-type") || ev.dataTransfer?.getData("text/plain");
  if (!type || !engine.value) return;
  const p = engine.value.toLocalPoint(ev.clientX, ev.clientY);
  engine.value.addNode(type, p.x, p.y);
  issues.value = [];
}

function allowDragOver(ev: DragEvent) {
  ev.preventDefault();
  if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
}

function startRename(id: string) {
  if (!engine.value) return;
  const rect = engine.value.nodeClientRect(id);
  const node = engine.value.getData().nodes.find((n) => n.id === id);
  if (!rect || !node) return;
  rename.visible = true;
  rename.id = id;
  rename.value = node.label;
  rename.left = rect.left + rect.width / 2 - 70;
  rename.top = rect.top + rect.height + 4;
  rename.width = 140;
  nextTick(() => {
    const el = document.getElementById("flow-rename-input") as HTMLInputElement | null;
    el?.focus();
    el?.select();
  });
}

function commitRename() {
  if (rename.visible && engine.value) engine.value.updateNode(rename.id, { label: rename.value.trim() || "未命名" });
  rename.visible = false;
}

function cancelRename() {
  rename.visible = false;
}

function toggleGrid() {
  ui.grid = !ui.grid;
  if (!engine.value) return;
  if (ui.grid) engine.value.graph.showGrid();
  else engine.value.graph.hideGrid();
}

function runCheck(): FlowStructureIssue[] {
  issues.value = engine.value?.checkStructure(props.startType, props.endType) ?? [];
  return issues.value;
}

function zoom(delta: number) {
  engine.value?.zoomBy(delta);
  ui.scale = engine.value?.getScale() ?? 1;
}

function fit() {
  engine.value?.fitCenter();
  ui.scale = engine.value?.getScale() ?? 1;
}

/**
 * 按拓扑分层重排节点（工具条「整理布局」）。
 *
 * <p>重排会改坐标，因此走 change 事件让宿主把新位置写回 DSL；整理完顺带缩放到能看全。</p>
 */
function tidy() {
  engine.value?.tidy();
  ui.scale = engine.value?.getScale() ?? 1;
}

function resetZoom() {
  engine.value?.resetZoom();
  ui.scale = 1;
}

/** 对齐工具条的动作清单（顺序即渲染顺序） */
const alignActions: Array<{ mode: FlowAlignMode; label: string; tip: string }> = [
  { mode: "left", label: "左对齐", tip: "左缘对齐" },
  { mode: "center-x", label: "水平居中", tip: "垂直中线对齐" },
  { mode: "right", label: "右对齐", tip: "右缘对齐" },
  { mode: "top", label: "上对齐", tip: "顶缘对齐" },
  { mode: "center-y", label: "垂直居中", tip: "水平中线对齐" },
  { mode: "bottom", label: "下对齐", tip: "底缘对齐" },
  { mode: "distribute-x", label: "横向等距", tip: "保持首尾，横向等距分布" },
  { mode: "distribute-y", label: "纵向等距", tip: "保持首尾，纵向等距分布" },
];

/** 执行一项对齐 / 等距分布（引擎侧会包 batch，一次撤销整体回滚） */
function alignSelected(mode: FlowAlignMode) {
  engine.value?.alignSelected(mode);
}

/**
 * 导出当前引擎 JSON 并触发下载。
 *
 * 格式依引擎而异：X6 是图形快照，2.5D 是 `{ nodes, edges }` 业务数据。
 * 需要跨引擎持久化时应走 `getData()` 的 FlowGraphData。
 */
function exportJson() {
  const data = engine.value?.toJSON();
  if (!data) {
    return;
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "flow.json";
  a.click();
  URL.revokeObjectURL(url);
}

// 链路追踪开关：初值在引擎构造时已传入，这里只负责后续变化跟随
watch(
  () => props.traceOnSelect,
  (v) => engine.value?.setTraceEnabled(!!v),
);

function removeSelected() {
  engine.value?.removeSelected();
}

function copySelected() {
  engine.value?.copySelected(false);
}

function pasteCells() {
  engine.value?.paste();
}

/**
 * 执行一项右键菜单。
 *
 * 按 `item.action` 分派：节点四项（重命名 / 定位 / 复制 / 删除）、
 * 连线两项（删除连线 / 定位）、添加节点（落点取右键处坐标，添加后
 * 选中并通知宿主打开节点配置）。自定义 `onClick` 同时拿到 node 与
 * edge，随菜单上下文而定。
 *
 * @param item  被点击的菜单项
 * @param event 触发点击的原始鼠标事件，透传给自定义 `onClick`
 */
function menuAction(item: FlowMenuItem, event: MouseEvent) {
  const node = menu.node;
  const edge = menu.edge;
  menu.visible = false;
  // 分组标题项：不可点
  if (item.header) {
    return;
  }
  if (item.disabled) {
    return;
  }
  if (!item.action) {
    item.onClick?.({ node, edge, event });
    return;
  }
  if (!engine.value) return;
  // 添加节点：右键处落点，选中后通知宿主打开节点配置
  if (item.action === "add") {
    if (!item.addType || !menu.event) return;
    const p = engine.value.toLocalPoint(menu.event.clientX, menu.event.clientY);
    const created = engine.value.addNode(item.addType, p.x, p.y);
    if (created) {
      engine.value.selectNode(created.id);
      issues.value = [];
      emit("select", { kind: "node", node: created });
    }
    return;
  }
  // 连线菜单
  if (item.action === "delete-edge") {
    if (edge) {
      engine.value.removeEdges([edge.id]);
      syncStat();
    }
    return;
  }
  if (item.action === "locate-edge") {
    if (edge) {
      engine.value.focusNode(edge.to);
    }
    return;
  }
  // 节点菜单
  if (!node) return;
  if (item.action === "rename") startRename(node.id);
  if (item.action === "locate") engine.value.focusNode(node.id);
  if (item.action === "copy") {
    engine.value.selectNode(node.id);
    copySelected();
  }
  if (item.action === "delete") {
    engine.value.removeNodes([node.id]);
    syncStat();
  }
}

/** 属性面板宽度下限 / 上限（px） */
const PROPS_MIN_WIDTH = 300;
const PROPS_MAX_WIDTH = 640;

/**
 * 面板区拖宽。
 *
 * 拖拽热区是面板左边框那条 6px 宽的竖条（.flow-props-resizer），不是整个头部：
 * 头部有标题、徽标、按钮，在上面按下会误伤点击（原来整行 head 都能拖，
 * 按钮周围没有 4px 让位，点按钮容易被当成拖拽起点）。
 *
 * <p>面板停靠在右侧、右缘固定在视口边，所以分隔条<b>往右拖 → 面板变窄</b>
 * （左缘右移）、往左拖 → 变宽。增量取负向差值；上下限按「画布至少还剩
 * 320px、面板不窄于 300px、不宽于 640px」来卡。</p>
 */
function startResize(ev: MouseEvent) {
  ev.preventDefault();
  const startX = ev.clientX;
  const startW = ui.propsWidth;
  // 浮起态起点：调宽时同步平移 left，保持「抓手跟手、右缘不动」
  const startFloatX = ui.floatX;
  ui.resizing = true;
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  const move = (e: MouseEvent) => {
    const max = Math.max(PROPS_MIN_WIDTH, Math.min(PROPS_MAX_WIDTH, window.innerWidth - 320));
    const delta = e.clientX - startX;
    const nextW = Math.round(Math.min(max, Math.max(PROPS_MIN_WIDTH, startW - delta)));
    ui.propsWidth = nextW;
    // 浮起态：left 是显式坐标，只改 width 会让左缘钉死、右缘反向收缩，
    // 抓手与鼠标脱节（用户反馈的「拖拽方向相反」）。用同样的 delta 平移 left，
    // 使左缘跟手、右缘保持不动，与停靠态手感一致。
    if (ui.floated) {
      const shell = panelRef.value?.closest(".flow-shell") as HTMLElement | null;
      const shellW = shell?.getBoundingClientRect().width ?? window.innerWidth;
      const maxX = Math.max(0, shellW - 120);
      ui.floatX = Math.round(Math.min(maxX, Math.max(0, startFloatX + delta)));
    }
  };
  const up = () => {
    ui.resizing = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

function closeMenu() {
  menu.visible = false;
}

/**
 * 面板整体拖动（浮起模式）。
 *
 * <p>原来面板只有左边框那条 6px 竖边能拖、且只能改宽，整块面板
 * 挪不走 —— 需求是「面板没法整体拖动」。这里在标题栏按下即把面板
 * 从右侧停靠<b>浮起</b>（absolute 定位、脱离 flex 流，画布随之铺满），
 * 之后整块跟手平移；双击标题栏或点图钉按钮复位回停靠位。</p>
 *
 * <p>按在标题栏的按钮上不算拖面板（closest('button') 命中即放行），
 * 否则点「弹窗 / 收起」会被当成拖拽起点。浮起位置钳在外壳内，
 * 不会拖出可视区。</p>
 *
 * @param ev 标题栏上的 mousemove
 */
function startPanelDrag(ev: MouseEvent) {
  if (ui.collapsed) {
    return;
  }
  // 排除交互元素：按钮、输入框、下拉、链接等不可拖拽
  const target = ev.target as HTMLElement;
  if (target.closest("button, input, textarea, select, a, [role='button'], .flow-props-resizer")) {
    return;
  }
  ev.preventDefault();
  const shell = panelRef.value?.closest(".flow-shell") as HTMLElement | null;
  const shellRect = shell?.getBoundingClientRect();
  const panelRect = panelRef.value?.getBoundingClientRect();
  if (!shellRect || !panelRect) {
    return;
  }
  const startX = ev.clientX;
  const startY = ev.clientY;
  const startFX = panelRect.left - shellRect.left;
  const startFY = panelRect.top - shellRect.top;
  ui.floated = true;
  ui.floatX = startFX;
  ui.floatY = startFY;
  document.body.style.userSelect = "none";
  const move = (e: MouseEvent) => {
    const maxX = Math.max(0, shellRect.width - 120);
    const maxY = Math.max(0, shellRect.height - 80);
    ui.floatX = Math.round(Math.min(maxX, Math.max(0, startFX + (e.clientX - startX))));
    ui.floatY = Math.round(Math.min(maxY, Math.max(0, startFY + (e.clientY - startY))));
  };
  const up = () => {
    document.body.style.userSelect = "";
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

/** 浮起的面板复位回右侧停靠位。 */
function dockPanel() {
  ui.floated = false;
  ui.floatX = 0;
  ui.floatY = 0;
}

onMounted(() => window.addEventListener("click", closeMenu));
onBeforeUnmount(() => window.removeEventListener("click", closeMenu));

defineExpose({
  engine,
  addNode: (type: string) => engine.value?.addNode(type) ?? null,
  check: runCheck,
  getData: (): FlowGraphData => engine.value?.getData() ?? { nodes: [], edges: [] },
  exportPNG: (name?: string) => engine.value?.exportPNG(name),
  focus: (id: string) => engine.value?.focusNode(id),
  // 走本组件的 tidy / fit，而不是 engine 的同名方法：
  // 那两个包装除了调引擎还负责同步工具条倍率，绕过它倍率显示就停在旧值。
  tidy: () => {
    tidy();
    return engine.value?.getScale() ?? 1;
  },
  fit: () => {
    fit();
    return engine.value?.getScale() ?? 1;
  },
  issues,
});
</script>

<template>
  <div
    class="flow-shell"
    :class="{
      'is-toolbar-hover': resolvedToolbarVisibility === 'hover',
      'is-toolbar-bottom': resolvedToolbarPosition === 'bottom',
    }"
    :style="shellStyle"
    :tabindex="resolvedToolbarVisibility === 'hover' ? 0 : undefined"
    role="region"
    aria-label="流程画布"
  >
    <!-- 工具条 -->
    <div v-if="resolvedToolbarVisibility !== 'hidden'" class="flow-toolbar" role="group" aria-label="画布操作">
      <div v-if="!readonly" class="flow-tb-group">
        <ReButton layout="square" icon="RefreshLeft" :disabled="!ui.canUndo" @click="engine?.undo()">撤销</ReButton>
        <ReButton layout="square" icon="RefreshRight" :disabled="!ui.canRedo" @click="engine?.redo()">重做</ReButton>
      </div>
      <i v-if="!readonly" class="flow-tb-sep" />
      <div class="flow-tb-group">
        <ReButton layout="square" icon="ZoomIn" @click="zoom(0.15)">放大</ReButton>
        <ReButton layout="square" icon="ZoomOut" @click="zoom(-0.15)">缩小</ReButton>
        <ReButton layout="square" icon="Aim" @click="resetZoom">1:1</ReButton>
        <ReButton layout="square" icon="FullScreen" @click="fit">适应画布</ReButton>
        <ReButton v-if="!readonly" layout="square" icon="Rank" tip="按连线方向分层重排节点，修正节点挤在一行、间距过窄的问题" @click="tidy">整理布局</ReButton>
      </div>
      <i class="flow-tb-sep" />
      <div class="flow-tb-group">
        <ReButton layout="square" icon="Grid" :type="ui.grid ? 'primary' : ''" @click="toggleGrid">网格</ReButton>
        <ReButton layout="square" icon="Histogram" :type="ui.minimap ? 'primary' : ''" @click="ui.minimap = !ui.minimap">缩略图</ReButton>
        <div class="flow-squirrel-setting">
          <span>路径动画</span>
          <ReSegmented v-model="ui.squirrelAnimation" :options="[{ label: '常规', value: false }, { label: '松鼠', value: true }]" size="small" aria-label="执行路径动画" />
        </div>
        <ReButton v-if="!readonly" layout="square" icon="CircleCheck" @click="runCheck">结构校验</ReButton>
      </div>
      <i class="flow-tb-sep" />
      <div class="flow-tb-group">
        <ReButton layout="square" icon="Download" tip="把当前画布导出为 PNG 图片" @click="engine?.exportPNG()">导出 PNG</ReButton>
        <ReButton layout="square" icon="Download" tip="导出当前引擎 JSON；跨引擎持久化请使用 FlowGraphData" @click="exportJson">导出 JSON</ReButton>
      </div>
      <div class="flow-tb-spacer" />
      <div class="flow-tb-stat">
        <span>{{ ui.nodes }} 节点</span><i>/</i><span>{{ ui.edges }} 连线</span><i>/</i>
        <span>{{ Math.round(ui.scale * 100) }}%</span>
      </div>
      <div class="flow-tb-group"><slot name="toolbar" :engine="engine" /></div>
    </div>

    <!-- 主体 -->
    <div class="flow-main">
      <aside v-if="showPalette && !readonly" class="flow-palette">
        <div class="flow-palette-search">
          <input v-model="paletteSearch" class="flow-palette-search-input" type="text"
                 placeholder="搜索节点名称 / 类型" />
          <span v-if="paletteSearch" class="flow-palette-search-clear" title="清空搜索"
                @click="paletteSearch = ''">&#215;</span>
        </div>
        <div v-if="!palette.length" class="flow-palette-empty">没有匹配「{{ paletteSearch }}」的节点</div>
        <div v-for="g in palette" :key="g.name" class="flow-palette-group">
          <div class="flow-palette-title">{{ g.name }}</div>
          <div class="flow-palette-items">
            <div
              v-for="t in g.items"
              :key="t.type"
              class="flow-chip"
              :style="chipStyle(t)"
              :title="t.tips || t.label"
              draggable="true"
              @dragstart="
                $event.dataTransfer?.setData('application/x-flow-type', t.type);
                $event.dataTransfer?.setData('text/plain', t.type);
              "
              @click="addAtCenter(t.type)"
            >
              <span class="flow-chip-badge">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7"
                     stroke-linecap="round" stroke-linejoin="round">
                  <path :d="iconOf(t)" />
                </svg>
              </span>
              <span class="flow-chip-label">{{ t.label }}</span>
            </div>
          </div>
        </div>
      </aside>

      <div class="flow-canvas-wrap">
        <div
          ref="canvasRef"
          class="flow-canvas"
          
          @dragover="allowDragOver"
          @drop="onDrop"
        />
        <div v-show="ui.minimap" class="flow-minimap">
          <div ref="minimapRef" />
        </div>
        <div v-if="!ui.nodes && !readonly" class="flow-empty">
          <div class="flow-empty-title">从左侧拖入节点开始编排</div>
          <div class="flow-empty-sub">拖动节点边缘的圆点可连线，空格 + 拖拽平移画布，Ctrl + 滚轮缩放</div>
        </div>
        <!-- 多选对齐 / 等距分布工具条：框选 ≥2 个节点时浮出 -->
        <div v-if="alignCount >= 2" class="flow-align-bar">
          <span class="flow-align-bar-label">已选 {{ alignCount }} 个节点</span>
          <i class="flow-align-bar-sep" />
          <button v-for="a in alignActions" :key="a.mode" class="flow-align-bar-btn"
                  :title="a.tip" @click="alignSelected(a.mode)">{{ a.label }}</button>
          <i class="flow-align-bar-sep" />
          <button class="flow-align-bar-btn flow-align-bar-btn--dim" title="退出多选（Esc）"
                  @click="engine?.clearSelection()">&#215;</button>
        </div>
      </div>

      <!-- 停靠属性面板：与调色板、画布同处一行，固定在画布右侧；左边框可拖拽调宽 -->
      <section
        v-if="showProperties"
        ref="panelRef"
        class="flow-props"
        :class="{ 'is-resizing': ui.resizing, 'is-collapsed': ui.collapsed, 'is-floated': ui.floated }"
        :style="panelStyle"
      >
        <!-- 左边框拖拽热区：6px 宽的透明竖条，hover 时亮出主色抓手 -->
        <span
          class="flow-props-resizer"
          role="separator"
          aria-orientation="vertical"
          title="拖拽调整面板宽度"
          @mousedown="startResize"
        />

        <header
          class="flow-props-head"
          title="配置面板固定于右侧"
        >
          <span class="flow-props-icon">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"
                 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="8" height="6" rx="1.5" />
              <rect x="13" y="13" width="8" height="6" rx="1.5" />
              <path d="M11 8h2a2 2 0 0 1 2 2v3" />
            </svg>
          </span>
          <span class="flow-props-heading">
            <span class="flow-props-name">{{ propertiesTitle }}</span>
            <span class="flow-props-sub">
              <i class="flow-props-dot" :class="{ 'is-on': !!selection }" />
              {{ selection ? selectionBadge : '未选中节点' }}
            </span>
          </span>
          <span class="flow-props-actions">
            <ReButton
              v-if="ui.floated"
              layout="square"
              icon="Pin"
              tip="复位回右侧停靠"
              @click="dockPanel"
            />
            <ReButton
              layout="square"
              icon="Grid"
              tip="弹窗配置（面板被拖窄或收起时用）"
              @click="ui.popup = true"
            />
            <ReButton
              layout="square"
              :icon="ui.collapsed ? 'ArrowLeft' : 'ArrowRight'"
              :tip="ui.collapsed ? '展开面板' : '收起面板'"
              @click="ui.collapsed = !ui.collapsed"
            />
          </span>
        </header>

        <div v-show="!ui.collapsed" class="flow-props-body">
          <slot name="properties" :selection="selection" :node="selection?.kind === 'node' ? selection.node : null"
                :edge="selection?.kind === 'edge' ? selection.edge : null" :node-types="nodeTypes" :engine="engine">
            <div class="flow-props-hint">选中节点或连线后在此编辑参数</div>
          </slot>
        </div>

        <!-- 底部概览：与滚动表单区分离，常驻可见；宿主可用 properties-footer 覆盖 -->
        <footer v-show="!ui.collapsed" class="flow-props-foot">
          <slot name="properties-footer" :nodes="ui.nodes" :edges="ui.edges">
            <div class="flow-props-foot-title">本流程概览</div>
            <div class="flow-props-stats">
              <div class="flow-props-stat">
                <b>{{ ui.nodes }}</b>
                <span>流程节点</span>
              </div>
              <div class="flow-props-stat">
                <b>{{ ui.edges }}</b>
                <span>连线</span>
              </div>
            </div>
          </slot>
        </footer>
      </section>

      <!-- 属性面板弹窗：面板窄/收起时把同一份内容放大编辑；只在打开时渲染，避免两份表单实例 -->
      <ReDialog
        v-if="ui.popup"
        v-model="ui.popup"
        title="节点参数"
        width="880px"
        append-to-body
      >
        <div class="flow-props-body flow-props-body--popup" style="max-height: 66vh; overflow: auto;">
          <slot name="properties" :selection="selection" :node="selection?.kind === 'node' ? selection.node : null"
                :edge="selection?.kind === 'edge' ? selection.edge : null" :node-types="nodeTypes" :engine="engine">
            <div class="flow-props-hint">选中节点或连线后在此编辑参数</div>
          </slot>
        </div>
      </ReDialog>
    </div>

    <!-- 结构问题 -->
    <div v-if="issues.length" class="flow-issues">
      <div v-for="(it, i) in issues" :key="i" class="flow-issue" :class="it.level" @click="it.cellId && engine?.focusNode(it.cellId)">
        {{ it.message }}
      </div>
    </div>

    <!-- 就地改名 -->
    <input v-if="rename.visible" id="flow-rename-input" v-model="rename.value" class="flow-rename"
           :style="{ left: rename.left + 'px', top: rename.top + 'px', width: rename.width + 'px' }"
           @keyup.enter="commitRename" @keyup.esc="cancelRename" @blur="commitRename" />

    <!--
      右键菜单。
      menuItems.length 也要判：传空数组等于「关掉菜单」，若只判 menu.visible 会
      留下一个空的 <ul> 浮在画布上（点它还会吃掉一次点击）。
    -->
    <ul
      v-if="menu.visible && menuItems.length"
      class="flow-menu"
      :style="menuStyle"
      @click.stop
    >
      <template v-for="item in menuItems" :key="item.key">
        <li
          v-if="item.children?.length"
          class="flow-menu-parent"
        >
          {{ item.label }}
          <ul class="flow-menu-sub">
            <template v-for="child in item.children" :key="child.key">
              <li
                v-if="!child.header"
                :class="{ danger: child.danger, disabled: child.disabled }"
                @click="menuAction(child, $event)"
              >
                {{ child.label }}
              </li>
              <li v-else class="flow-menu-head">{{ child.header }}</li>
            </template>
          </ul>
        </li>
        <li
          v-else-if="!item.header"
          :class="{ danger: item.danger, disabled: item.disabled }"
          @click="menuAction(item, $event)"
        >
          {{ item.label }}
        </li>
        <li v-else class="flow-menu-head">{{ item.header }}</li>
      </template>
    </ul>
  </div>
</template>

<style scoped>
.flow-shell {
  --flow-accent: var(--brand-500);
  --flow-chrome: var(--bg-container);
  --flow-chrome-2: var(--bg-container);
  --flow-line: var(--border-default);
  --flow-font: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-page);
  border: 1px solid var(--flow-line);
  border-radius: var(--radius-md);
  font-family: var(--flow-font);
}
.flow-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 42px;
  flex: none;
  padding: 0 10px;
  background: linear-gradient(180deg, var(--flow-chrome-2), var(--flow-chrome));
  border-bottom: 1px solid var(--border-subtle);
  overflow-x: auto;
}
.flow-tb-group { display: flex; flex: none; align-items: center; gap: 4px; }
.flow-squirrel-setting { display: inline-flex; align-items: center; gap: 6px; padding: 0 4px; color: var(--text-secondary); font-size: 12px; white-space: nowrap; }
.flow-tb-sep { width: 1px; flex: none; height: 18px; margin: 0 4px; background: var(--border-default); }
.flow-tb-spacer { flex: 1; }
.flow-tb-stat { display: flex; flex: none; gap: 6px; font-size: 12px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.flow-tb-stat i { font-style: normal; opacity: 0.4; }
/* 预览操作栏悬浮于外壳内，出现/消失均不挤动画布。 */
.is-toolbar-hover > .flow-toolbar,
.is-toolbar-bottom > .flow-toolbar {
  position: absolute;
  z-index: 30;
  top: 10px;
  right: 10px;
  left: 10px;
  box-sizing: border-box;
  max-width: calc(100% - 20px);
  overflow-x: auto;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}
.is-toolbar-bottom > .flow-toolbar { top: auto; bottom: 10px; }
.is-toolbar-hover > .flow-toolbar .flow-tb-group,
.is-toolbar-bottom > .flow-toolbar .flow-tb-group { flex: none; }
.is-toolbar-hover > .flow-toolbar .flow-tb-sep,
.is-toolbar-bottom > .flow-toolbar .flow-tb-sep {
  flex: none;
  background: var(--el-border-color-light);
}
.is-toolbar-hover > .flow-toolbar .flow-tb-stat,
.is-toolbar-bottom > .flow-toolbar .flow-tb-stat {
  flex: none;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}
.is-toolbar-hover > .flow-toolbar {
  opacity: 0;
  pointer-events: none;
  transform: translateY(-4px);
  transition: opacity var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
}
.is-toolbar-hover.is-toolbar-bottom > .flow-toolbar { transform: translateY(4px); }
.is-toolbar-hover:hover > .flow-toolbar,
.is-toolbar-hover:focus-within > .flow-toolbar {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}
.flow-shell:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
@media (hover: none), (pointer: coarse) {
  .is-toolbar-hover > .flow-toolbar {
    opacity: 1;
    pointer-events: auto;
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .is-toolbar-hover > .flow-toolbar { transition: none; }
}
@media print {
  .is-toolbar-hover > .flow-toolbar { display: none; }
}
.flow-main { display: flex; flex: 1; min-height: 0; }
.flow-palette {
  width: 148px;
  flex: none;
  overflow-y: auto;
  padding: 8px;
  background: var(--bg-container);
  border-right: 1px solid var(--flow-line);
}
.flow-palette-title { margin: 6px 2px; font-size: 11px; letter-spacing: 0.5px; color: var(--text-tertiary); }
.flow-palette-search { position: relative; margin-bottom: 8px; }
.flow-palette-search-input {
  width: 100%;
  box-sizing: border-box;
  padding: 5px 22px 5px 8px;
  font-size: 12px;
  color: var(--text-primary);
  background: var(--bg-fill);
  border: 1px solid var(--flow-line);
  border-radius: var(--radius-sm);
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-out), background-color var(--duration-fast) var(--ease-out);
}
.flow-palette-search-input::placeholder { color: var(--text-tertiary); }
.flow-palette-search-input:focus { border-color: var(--flow-accent); background: var(--bg-container); }
.flow-palette-search-clear {
  position: absolute;
  top: 50%;
  right: 6px;
  font-size: 14px;
  line-height: 1;
  color: var(--text-tertiary);
  cursor: pointer;
  transform: translateY(-50%);
  user-select: none;
}
.flow-palette-search-clear:hover { color: var(--text-primary); }
.flow-palette-empty { padding: 14px 4px; font-size: 12px; color: var(--text-tertiary); text-align: center; }
.flow-palette-items { display: flex; flex-direction: column; gap: 4px; }
.flow-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 7px;
  font-size: 12px;
  color: var(--text-primary);
  cursor: grab;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  transition: color var(--duration-fast) var(--ease-out), background-color var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
}
.flow-chip:hover { color: var(--chip-color); background: color-mix(in srgb, var(--chip-color) 8%, var(--bg-container)); border-color: color-mix(in srgb, var(--chip-color) 32%, var(--bg-container)); }
.flow-chip:active { cursor: grabbing; transform: scale(0.98); }
.flow-chip-badge {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  color: var(--text-inverse);
  background: var(--chip-color);
  border-radius: var(--radius-sm);
}
.flow-chip-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.flow-canvas-wrap { position: relative; flex: 1; min-width: 0; }
.flow-canvas { position: absolute; inset: 0; }

/* 多选对齐 / 等距分布工具条：框选 ≥2 节点时浮在画布顶部居中 */
.flow-align-bar {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 5px 8px;
  background: var(--bg-elevated);
  border: 1px solid var(--flow-line);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-lg);
  transform: translateX(-50%);
}
.flow-align-bar-label { padding: 0 6px; font-size: 12px; color: var(--text-primary); white-space: nowrap; }
.flow-align-bar-sep { width: 1px; height: 14px; margin: 0 4px; background: var(--flow-line); }
.flow-align-bar-btn {
  padding: 3px 8px;
  font-size: 12px;
  color: var(--text-primary);
  white-space: nowrap;
  cursor: pointer;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  transition: color var(--duration-fast) var(--ease-out), background-color var(--duration-fast) var(--ease-out);
}
.flow-align-bar-btn:hover {
  color: var(--flow-accent);
  background: color-mix(in srgb, var(--flow-accent) 8%, var(--bg-container));
  border-color: color-mix(in srgb, var(--flow-accent) 30%, var(--bg-container));
}
.flow-align-bar-btn--dim { color: var(--text-tertiary); }
.flow-minimap {
  position: absolute;
  right: 12px;
  bottom: 12px;
  padding: 6px;
  background: var(--bg-elevated);
  border: 1px solid var(--flow-line);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}
.flow-minimap :deep(.x6-widget-minimap) { background-color: var(--bg-container); }
.flow-minimap :deep(.x6-graph) { box-shadow: var(--shadow-sm); }
.flow-minimap :deep(.x6-widget-minimap-viewport) { border-color: var(--brand-500); }
.flow-minimap :deep(.x6-widget-minimap-viewport-zoom) { background-color: var(--bg-container); border-color: var(--brand-500); }
.flow-empty { position: absolute; inset: 0; display: grid; place-content: center; gap: 6px; text-align: center; pointer-events: none; }
.flow-empty-title { font-size: 14px; color: var(--text-secondary); }
.flow-empty-sub { font-size: 12px; color: var(--text-tertiary); }
.flow-props {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: none;
  height: 100%;
  overflow: hidden;
  background: var(--el-bg-color);
  border-left: 1px solid var(--el-border-color-lighter);
  /* 宽度过渡只在非拖拽时生效：拖拽中会「追着鼠标跑」，手感发飘 */
  transition: width var(--duration-normal) var(--ease-out);
}
.flow-props.is-resizing {
  transition: none;
  user-select: none;
}
/*
 * 左边框拖拽热区：6px 宽、上下拉满的透明竖条，压在面板左沿外侧一点，
 * hover / 拖拽时亮出一条 3px 的主色抓手（UI 稿右侧栏可拖宽的视觉暗示）。
 * 放在这里而不是头部：头部有标题、徽标、按钮，在那按下会误伤点击。
 */
.flow-props-resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -3px;
  z-index: 3;
  width: 6px;
  cursor: col-resize;
  background: transparent;
  transition: background-color var(--duration-normal) var(--ease-out);
}
.flow-props-resizer::after {
  content: "";
  position: absolute;
  top: 50%;
  left: 1px;
  width: 3px;
  height: 36px;
  margin-top: -18px;
  background: transparent;
  border-radius: var(--radius-sm);
  transition: background-color var(--duration-normal) var(--ease-out);
}
.flow-props-resizer:hover::after,
.flow-props.is-resizing .flow-props-resizer::after {
  background: var(--el-color-primary);
}
/* 收起态：只剩一条竖向标题栏（图标 + 竖排文字） */
.flow-props.is-collapsed .flow-props-head {
  flex-direction: column;
  gap: 10px;
  padding: 10px 4px;
}
.flow-props.is-collapsed .flow-props-heading {
  display: none;
}
.flow-props.is-collapsed .flow-props-actions {
  flex-direction: column;
}

.flow-props-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  padding: 12px 12px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  user-select: none;
}
/* 图标磁贴（UI 稿头部）：主色浅底圆角方块 + 主色节点连线图标 */
.flow-props-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex: none;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: var(--radius-lg);
}
.flow-props-heading {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}
.flow-props-name {
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 副标题：圆点 + 当前选中态文案（UI 稿头部第二行「● 未选中节点」） */
.flow-props-sub {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.flow-props-dot {
  width: 6px;
  height: 6px;
  flex: none;
  background: var(--el-text-color-placeholder);
  border-radius: var(--el-radius-full, 9999px);
}
.flow-props-dot.is-on {
  background: var(--el-color-primary);
}
.flow-props-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 4px;
}
.flow-props-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  /* 始终预留滚动条槽位：点选表单控件触发滚动时，滚动条出没会造成
     整栏宽度 8px 级抖动（「点一下参数会移动一点」的根因） */
  scrollbar-gutter: stable;
  padding: 14px;
}
/* 底部概览：与滚动表单区分离的一条，上边框分隔，常驻可见 */
.flow-props-foot {
  flex: none;
  padding: 12px 14px 14px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.flow-props-foot-title {
  margin-bottom: 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-regular);
}
.flow-props-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  gap: 8px;
}
.flow-props-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 6px;
  text-align: center;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-lg);
}
.flow-props-stat b {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--el-text-color-primary);
  font-variant-numeric: tabular-nums;
}
.flow-props-stat span {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.flow-props-hint { font-size: 12px; color: var(--el-text-color-secondary); }
.flow-issues {
  position: absolute;
  left: 50%;
  bottom: 12px;
  z-index: 6;
  display: grid;
  gap: 4px;
  width: min(560px, 82%);
  transform: translateX(-50%);
}
.flow-issue {
  padding: 6px 10px;
  font-size: 12px;
  color: var(--sev-p2-text);
  cursor: pointer;
  background: var(--sev-p2-bg);
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--radius-sm);
}
.flow-issue.error { color: var(--status-error-text); background: var(--status-error-bg); border-color: var(--status-error-border); }
.flow-rename {
  position: fixed;
  z-index: 20;
  padding: 3px 6px;
  font-size: 12px;
  text-align: center;
  border: 1px solid var(--flow-accent);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-brand);
}
.flow-menu {
  position: fixed;
  z-index: 30;
  min-width: 128px;
  margin: 0;
  padding: 4px;
  font-size: 12px;
  list-style: none;
  background: var(--bg-container);
  border: 1px solid var(--flow-line);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
}
.flow-menu li { padding: 6px 10px; color: var(--text-primary); cursor: pointer; border-radius: var(--radius-sm); }
.flow-menu li:hover { background: var(--bg-hover); color: var(--flow-accent); }
.flow-menu li.danger:hover { background: var(--status-error-bg); color: var(--status-error-text); }
/* 禁用项：置灰且不响应 hover 反馈，光靠 onClick 里 return 拦截的话用户看不出为什么点不动 */
.flow-menu li.disabled { color: var(--text-tertiary); cursor: not-allowed; }
.flow-menu li.disabled:hover { background: none; color: var(--text-tertiary); }
/* 分组标题：不可点，视觉上把「添加节点」等同名分组隔开 */
.flow-menu-head {
  padding: 5px 10px 3px;
  font-size: 11px;
  letter-spacing: 0.5px;
  color: var(--text-tertiary);
  user-select: none;
}
/* 二级菜单：父项 hover 时在右侧展开 */
.flow-menu-parent {
  position: relative;
}
.flow-menu-parent::after {
  content: "›";
  position: absolute;
  right: 10px;
  top: 4px;
  color: var(--text-tertiary);
  font-size: 14px;
}
.flow-menu-sub {
  display: none;
  position: absolute;
  left: calc(100% - 4px);
  top: -4px;
  z-index: 31;
  min-width: 156px;
  max-height: 430px;
  overflow-y: auto;
  margin: 0;
  padding: 4px;
  list-style: none;
  font-size: 12px;
  background: var(--bg-container);
  border: 1px solid var(--flow-line);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
}
.flow-menu-parent:hover .flow-menu-sub {
  display: block;
}
.flow-menu-sub li { padding: 6px 10px; color: var(--text-primary); cursor: pointer; border-radius: var(--radius-sm); }
.flow-menu-sub li:hover { background: var(--bg-hover); color: var(--flow-accent); }
.flow-menu-sub li.danger:hover { background: var(--status-error-bg); color: var(--status-error-text); }
.flow-menu-sub li.disabled { color: var(--text-tertiary); cursor: not-allowed; }
.flow-menu-sub li.disabled:hover { background: none; color: var(--text-tertiary); }
.flow-menu-sub .flow-menu-head { cursor: default; }
/* 浮起态：脱离 flex 流、absolute 定位于外壳内，整块可拖动。
 * 高度取外壳高度 - 上下边距（定值才能让 body 的 flex:1 + overflow 生效，
 * height:auto 配合 max-height 时 flex 子项不会触发滚动）。 */
.flow-props.is-floated {
  position: absolute;
  z-index: 40;
  height: calc(100% - 16px);
  box-shadow: var(--shadow-lg);
  border-radius: var(--radius-md);
}
.flow-props.is-floated .flow-props-head { cursor: move; }
/*
 * 磁吸端口：静止时隐藏、节点 hover 淡入。
 *
 * 之前只有 `opacity: 0` 没有任何一条规则把它放回 1，等于端口全程不可见 ——
 * 注释写着「hover 时由 CSS 淡入」，但那条规则从来没写。40×40 徽章时代端口贴在
 * 节点四边中点、用户摸得到；换成 216×64 卡片后 left/right 端口在长边中点，
 * 更需要显形，否则用户根本不知道从哪往外拉线。
 */
:deep(.x6-port-body) { opacity: 0; transition: opacity var(--duration-fast) var(--ease-out); }
:deep(.x6-node:hover .x6-port-body) { opacity: 1; }
:deep(.x6-node:hover .x6-edge),
:deep(.x6-edge:hover) { cursor: pointer; }

/* 回放/轨迹推进：当前节点到上一个节点之间的连线显示流动虚线 */
:deep(.flow-edge-active .flow-edge-line) {
  stroke: var(--el-color-primary);
  stroke-width: 2;
  stroke-dasharray: 6 4;
  animation: re-flow-edge-dash 0.55s linear infinite;
}
@keyframes re-flow-edge-dash {
  to { stroke-dashoffset: -10; }
}

/*
 * 当前推进的连线上：小鸟把数据包从起点「叼取 → 运送 → 放入」终点。
 *
 * 元素由 engine.ts 用原生 DOM 造（连线是 X6 运行时建的，模板里没有位置），
 * 所以这里只能用 :deep 选中。几何与 ReChart 拓扑图里那套保持一致。
 *
 * wing 的 transform-origin 必须配 transform-box: fill-box：SVG 元素默认按
 * view-box 定位原点，直接写 -2px -1px 会让翅膀绕着画布左上角甩，整只鸟看着在抽搐。
 */
:deep(.flow-edge-bird) { pointer-events: none; }
:deep(.flow-edge-squirrel) { pointer-events: none; }

:deep(.flow-bird-body) { fill: var(--el-color-primary); }
:deep(.flow-bird-torso),
:deep(.flow-bird-head) { fill: var(--el-color-primary); }
/* 尾羽比身体深一档，分叉燕尾才有层次 */
:deep(.flow-bird-tail) {
  fill: color-mix(in srgb, var(--el-color-primary) 72%, var(--text-primary));
}
/* 肚皮用固定浅色：主题的 light-8 在暗色下会混成近黑，看起来像身体破了个洞 */
:deep(.flow-bird-belly) { fill: var(--brand-100); }
:deep(.flow-bird-beak) { fill: var(--el-color-warning); }
:deep(.flow-bird-eye) { fill: var(--text-inverse); }
:deep(.flow-bird-pupil) { fill: var(--text-primary); }
:deep(.flow-bird-glint) { fill: var(--text-inverse); }

/* 翅膀：以肩部翼根为轴扇动，0.3s 一个来回，肉眼能明确看出在扑 */
:deep(.flow-bird-wing) {
  fill: var(--el-color-primary-light-3);
  transform-box: fill-box;
  transform-origin: 88% 88%;
  animation: re-flow-bird-flap 0.3s var(--ease-out) infinite alternate;
}
@keyframes re-flow-bird-flap {
  from { transform: rotate(-26deg) scaleY(0.86); }
  to { transform: rotate(30deg) scaleY(1.08); }
}

/* 数据包裹（信封）：起点躺着的那份、鸟叼着的那份、放入终点的那份共用同一套配色 */
:deep(.flow-parcel-fill) {
  fill: var(--el-color-warning);
  stroke: var(--bg-container);
  stroke-width: 0.9;
}
:deep(.flow-parcel-flap) {
  fill: none;
  stroke: var(--bg-container);
  stroke-width: 0.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}
:deep(.flow-parcel-seal) {
  fill: var(--el-color-danger);
  stroke: var(--bg-container);
  stroke-width: 0.6;
}

/*
 * 送达涟漪：包裹落到目标端时扩散一圈，明确「东西已经放进去了」。
 *
 * 用描边而不是填充：填充会盖住目标端口，描边只在端口外扩散，不挡视线。
 */
:deep(.flow-edge-landing) { pointer-events: none; }
:deep(.flow-edge-landing-ring) {
  fill: none;
  stroke: var(--el-color-warning);
  stroke-width: 1.4;
}

/*
 * 回放聚焦：只要有一条边在推进，其余连线压暗。
 *
 * 不压暗的话，一张几十条边的图上「当前走到哪一段」要靠找那条流动虚线，
 * 眼睛得扫全图；压暗之后焦点自己浮出来。
 */
:deep(.flow-edge-focus .x6-edge:not(.flow-edge-active) .flow-edge-line) {
  opacity: 0.42;
  transition: opacity var(--duration-normal) var(--ease-out);
}
:deep(.flow-edge-focus .x6-edge.flow-edge-active .flow-edge-line) {
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--el-color-primary) 55%, transparent));
}

/*
 * 链路追踪：选中节点/连线后，上游连线染主蓝、下游染青，其余连线压暗。
 *
 * 颜色通道走 view class（engine.applyTrace 打的标记），不进撤销栈；
 * 压暗用画布级 .flow-tracing + :not() 选择器，不必逐边记类名。
 */
:deep(.flow-edge-trace-up .flow-edge-line) {
  stroke: var(--el-color-primary);
  stroke-width: 2;
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--el-color-primary) 45%, transparent));
}
:deep(.flow-edge-trace-down .flow-edge-line) {
  stroke: var(--el-color-success);
  stroke-width: 2;
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--el-color-success) 45%, transparent));
}
:deep(.flow-tracing .x6-edge:not(.flow-edge-trace-up):not(.flow-edge-trace-down) .flow-edge-line) {
  opacity: 0.3;
  transition: opacity var(--duration-normal) var(--ease-out);
}

/* 无障碍：用户要求减少动态效果时，去掉虚线流动与翅膀扇动，只保留静态高亮 */
@media (prefers-reduced-motion: reduce) {
  :deep(.flow-edge-active .flow-edge-line) { animation: none; }
  :deep(.flow-bird-wing) { animation: none; }
}

/*
 * 节点体是 foreignObject 里的真实 DOM，`cursor` 要显式给到卡片上：
 * 外层 `<g class="x6-node">` 上的 cursor 管不到 foreignObject 内部。
 */
:deep(.flow-node-card) { cursor: grab; }
:deep(.x6-node-selected .flow-node-card) {
  border-color: var(--flow-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--flow-accent) 22%, transparent);
}
</style>
