<!--
  OSGi 架构预览图。

  只读 ReFlowGraph（2.5D 内核）绘制「Spring 宿主 → Felix 框架 → 插件模块 / 服务登记
  → ObjectContext 桥接 → 业务调用」的实时关系：

  - 模块节点按运行状态着色，卡片第二行给出 bundleId / 状态 / 版本；
  - 服务按接口类型聚合（条数 + 最高 ranking），只展开前 3 类，其余数量在面板头交代；
  - 桥接节点取 /osgi/snapshot 的真实定义数与验收入口；
  - 结构（节点集合与坐标）变化才重灌整图并自适应；状态变化只 updateNode
    改颜色与摘要，不重置用户当前的缩放与平移。

  点击模块节点打开模块档案，点击服务节点在下方服务总线里展开该类型。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import ReFlowGraph from "@repo/ui/re-flow-graph";
import ReErrorState from "@repo/ui/re-error-state";
import type {
  FlowEdge,
  FlowEdgeKind,
  FlowGraphData,
  FlowGraphEngine,
  FlowNode,
  FlowNodeTypeDef,
} from "@repo/ui/re-flow-graph";
import type { OsgiBundle, OsgiService, OsgiSnapshot } from "../types/osgi";
import { stateColor, stateText } from "../utils/osgiState";

const props = withDefaults(
  defineProps<{
    /** 框架内全部 bundle（含系统 bundle） */
    bundles?: OsgiBundle[];
    /** 服务注册表登记 */
    services?: OsgiService[];
    /** 容器侧桥接快照 */
    snapshot?: OsgiSnapshot | null;
    /** 框架版本（取系统 bundle 的 version；桥接快照的 frameworkVersion 是内部版本号） */
    frameworkVersion?: string;
    /** 首轮数据读取中 */
    loading?: boolean;
    /** bundle 清单至少成功读取过一次；失败时仍可展示上一次数据 */
    bundlesReady?: boolean;
    /** 服务登记至少成功读取过一次；失败时仍可展示上一次数据 */
    servicesReady?: boolean;
    /** 桥接快照至少成功读取过一次；失败时仍可展示上一次数据 */
    snapshotReady?: boolean;
    /** 架构相关读取失败；有旧数据时保留画布并标记陈旧 */
    error?: string;
    /** 最近成功读取时间；复合状态用最早的可用成功时间 */
    updatedAt?: number;
    /** 架构区域重试中 */
    retryLoading?: boolean;
  }>(),
  {
    bundles: () => [],
    services: () => [],
    snapshot: null,
    frameworkVersion: "",
    loading: false,
    bundlesReady: false,
    servicesReady: false,
    snapshotReady: false,
    error: "",
    updatedAt: 0,
    retryLoading: false,
  },
);

const emit = defineEmits<{
  (e: "open-bundle", symbolicName: string): void;
  (e: "open-service", type: string): void;
  (e: "retry"): void;
}>();

/** 与 ReFlowGraph 卡片尺寸对齐（internals/shapes.ts 的 NODE_WIDTH / NODE_HEIGHT） */
const NODE_H = 64;
/** 同列节点纵向步长：卡片高度 + 连线净空 */
const ROW_H = NODE_H + 20;
/** 四列：宿主/模块 | 服务登记 | 桥接 | 业务调用 */
const COL_GAP = 16;
const COL_X = [0, 216 + COL_GAP, (216 + COL_GAP) * 2, (216 + COL_GAP) * 3];
/** 分支层起点：宿主与框架各占一行 */
const BRANCH_Y = ROW_H * 2;
/** 预览最多展开的模块 / 服务类型数量 */
const MAX_SLOTS = 3;

/** 宿主 —— 服务器机箱 */
const ICON_HOST = "M4 5h16v5H4zM4 14h16v5H4zM7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6";
/** Felix 框架 —— 分层 */
const ICON_FRAMEWORK = "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5";
/** bundle —— 包裹 */
const ICON_BUNDLE = "M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8";
/** 服务 —— 插头 */
const ICON_SERVICE = "M9 3v4M15 3v4M7 7h10v4a5 5 0 01-10 0V7zM12 16v5";
/** 桥接 —— 桥拱 */
const ICON_BRIDGE = "M3 19v-7a9 9 0 0118 0v7M3 15h18M7 19v-5M17 19v-5";
/** 业务调用 —— 终端 */
const ICON_CONSUMER = "M4 6h16v12H4zM8 10l3 2-3 2M13 14h3";

const NODE_TYPES: FlowNodeTypeDef[] = [
  {
    type: "host",
    label: "Spring 宿主",
    group: "架构",
    path: ICON_HOST,
    color: "var(--brand-500)",
    tips: "承载 OSGi 框架与业务调用的宿主应用",
  },
  {
    type: "framework",
    label: "OSGi 框架",
    group: "架构",
    path: ICON_FRAMEWORK,
    color: "var(--brand-600)",
    tips: "Apache Felix 框架实例",
  },
  {
    type: "bundle",
    label: "插件模块",
    group: "架构",
    path: ICON_BUNDLE,
    color: "var(--metric-net)",
    tips: "已安装到框架的 bundle",
  },
  {
    type: "service",
    label: "服务接口",
    group: "架构",
    path: ICON_SERVICE,
    color: "var(--status-success)",
    tips: "服务注册表中的接口类型",
  },
  {
    type: "bridge",
    label: "容器桥接",
    group: "架构",
    path: ICON_BRIDGE,
    color: "var(--metric-cpu)",
    tips: "OsgiBeanDefinitionRegister 把服务投影到 ObjectContext",
  },
  {
    type: "consumer",
    label: "业务调用",
    group: "架构",
    path: ICON_CONSUMER,
    color: "var(--brand-400)",
    tips: "业务侧通过 ObjectContext / ServiceProvider 取用服务",
  },
];

/** 非系统 bundle（系统 bundle 单独画成 Felix 框架节点） */
const pluginBundles = computed(() => props.bundles.filter(row => row.bundleId !== 0));

/** 模块选择优先级只用于首次填充 / 发生移除时补位，不参与每次状态刷新。 */
function bundlePriority(row: OsgiBundle): number {
  if (row.state === "STARTING" || row.state === "STOPPING") return 0;
  return row.state === "ACTIVE" ? 1 : 2;
}

/** 已选模块 ID：状态变化不换位，只有模块移除或初次补位才改变。 */
const selectedBundleIds = ref<number[]>([]);

function reconcileBundleSelection(list: OsgiBundle[]): void {
  const available = new Map(list.map(row => [row.bundleId, row]));
  const retained = selectedBundleIds.value.filter(id => available.has(id));
  const candidates = [...list]
    .filter(row => !retained.includes(row.bundleId))
    .sort((a, b) => bundlePriority(a) - bundlePriority(b) || a.bundleId - b.bundleId);
  selectedBundleIds.value = [...retained, ...candidates.map(row => row.bundleId)].slice(0, MAX_SLOTS);
}

watch(pluginBundles, reconcileBundleSelection, { immediate: true });

const moduleSelection = computed(() => {
  const byId = new Map(pluginBundles.value.map(row => [row.bundleId, row]));
  return { shown: selectedBundleIds.value.map(id => byId.get(id)).filter((row): row is OsgiBundle => !!row) };
});

/** 服务按接口类型聚合：条数、最高 ranking */
interface ServiceGroup {
  type: string;
  count: number;
  bestRanking: number;
}

const serviceGroups = computed<ServiceGroup[]>(() => {
  const groups = new Map<string, ServiceGroup>();
  for (const svc of props.services) {
    const current = groups.get(svc.type);
    if (current) {
      current.count += 1;
      current.bestRanking = Math.max(current.bestRanking, svc.ranking);
    } else {
      groups.set(svc.type, { type: svc.type, count: 1, bestRanking: svc.ranking });
    }
  }
  /**
   * 预览优先展示应用 / 插件侧接口：Felix 与 OSGi 规范自带的平台服务排在后面。
   * 这只是展示顺序，不推断服务归属；完整登记仍在服务总线里。
   */
  const platformRank = (group: ServiceGroup): number =>
    group.type.startsWith("org.osgi.") || group.type.startsWith("org.apache.felix.") ? 1 : 0;
  return [...groups.values()].sort(
    (a, b) =>
      platformRank(a) - platformRank(b) ||
      b.bestRanking - a.bestRanking ||
      b.count - a.count ||
      a.type.localeCompare(b.type),
  );
});

/** 已选服务类型：ranking / 登记数量变化不改变已展示的前三类。 */
const selectedServiceTypes = ref<string[]>([]);

function reconcileServiceSelection(groups: ServiceGroup[]): void {
  const available = new Set(groups.map(group => group.type));
  const retained = selectedServiceTypes.value.filter(type => available.has(type));
  const candidates = groups.filter(group => !retained.includes(group.type));
  selectedServiceTypes.value = [...retained, ...candidates.map(group => group.type)].slice(0, MAX_SLOTS);
}

watch(serviceGroups, reconcileServiceSelection, { immediate: true });

const serviceSelection = computed(() => {
  const byType = new Map(serviceGroups.value.map(group => [group.type, group]));
  return { shown: selectedServiceTypes.value.map(type => byType.get(type)).filter((group): group is ServiceGroup => !!group) };
});

/** 字符串 → 稳定短哈希，用作服务节点 id（接口名含点和 $，不能直接进 id） */
function stableHash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/** 服务接口类型 → 节点 id */
function serviceNodeId(type: string): string {
  return `svc-${stableHash(type)}`;
}

/**
 * 接口全名 → 卡片显示名（保留最后两段，降低不同包同名接口的歧义）。
 *
 * @param type 服务接口全名
 * @return 显示名
 */
function shortType(type: string): string {
  const parts = type.split(".");
  return parts.slice(-2).join(".") || type;
}

/**
 * bundle 符号名的卡片显示名。
 *
 * <p>OSGi 符号名普遍很长（`org.apache.felix.gogo.runtime`），直接画在卡片上会被截成
 * `org.apache...`，等于没显示。取最后两段（`gogo.runtime`）既保留辨识度又能整行放下；
 * 完整符号名仍留在 `data.symbolicName` 里，点击下钻与详情不受影响。</p>
 */
function shortBundleName(symbolicName: string): string {
  const parts = symbolicName.split(".");
  if (parts.length <= 2) {
    return symbolicName;
  }
  return parts.slice(-2).join(".");
}

/** bundle 状态 → 连线语义：运行绿、过渡蓝、其余灰 */
function edgeKindOf(state: string): FlowEdgeKind {
  if (state === "ACTIVE") {
    return "normal";
  }
  if (state === "STARTING" || state === "STOPPING") {
    return "condition";
  }
  return "else";
}

/**
 * 节点摘要的承载方式：ReFlowGraph 的 X6 卡片从 `data.flowData.presentation.summary`
 * 读第二行文本，而 `flowData` 就是宿主传入的 `FlowNode.data` 本体，
 * 因此这里直接放 `presentation`（2.5D 内核同样读 `node.data.presentation`）。
 */
function nodeData(summary: string, extra?: Record<string, unknown>): Record<string, unknown> {
  return { ...extra, presentation: { summary } };
}

/**
 * 取节点的业务标识（模块符号名 / 服务接口名）。
 *
 * <p>updateNode 的 data 是整体替换，必须把标识一起带上，
 * 否则点击回调在刷新后会丢失打开目标。</p>
 *
 * @param node 当前节点
 * @return 只含业务标识的 data；普通节点返回 undefined
 */
function identityOf(node: FlowNode): Record<string, unknown> | undefined {
  const data = node.data;
  if (!data) {
    return undefined;
  }
  if (typeof data.symbolicName === "string" && data.symbolicName) {
    return { symbolicName: data.symbolicName };
  }
  if (typeof data.serviceType === "string" && data.serviceType) {
    return { serviceType: data.serviceType };
  }
  return undefined;
}

/** 框架是否活跃；快照缺失时保持未知，不替真实接口下结论 */
const frameworkActive = computed<boolean | undefined>(() => props.snapshot?.frameworkActive);

/** 框架节点摘要：快照未到时说等待，不提前宣称运行中 */
const frameworkSummary = computed(() => {
  if (!props.snapshot) {
    return "等待快照";
  }
  const version = props.frameworkVersion || "版本未知";
  if (frameworkActive.value === undefined) return `${version} · 状态未知`;
  return `${version} · ${frameworkActive.value ? "运行中" : "未活跃"}`;
});

/** 框架节点配色：快照未到用中性未知色，已知后按活跃态 */
const frameworkColor = computed(() => {
  if (frameworkActive.value === undefined) {
    return "var(--text-tertiary)";
  }
  return frameworkActive.value ? "var(--status-success)" : "var(--status-error)";
});

/** 桥接是否装配；缺少快照时保持未知 */
const bridgeReady = computed<boolean | undefined>(() => props.snapshot?.bridgeAvailable);

/** 业务调用节点摘要：快照未到时说等待，装配状态明确后再下结论 */
const consumerSummary = computed(() => {
  if (bridgeReady.value === undefined) {
    return "等待桥接快照";
  }
  return bridgeReady.value ? "ObjectContext / ServiceProvider" : "桥接未装配 · 服务不可用";
});

/** 业务调用节点配色：未装配或未知都是弱化色 */
const consumerColor = computed(() =>
  bridgeReady.value === true ? "var(--brand-400)" : "var(--text-tertiary)",
);

/** 桥接节点摘要：快照未到时明确说等待，而不是显示成 0 个定义 */
const bridgeSummary = computed(() => {
  if (!props.snapshot) {
    return "等待快照";
  }
  const definitionText =
    typeof props.snapshot.definitionCount === "number" ? `${props.snapshot.definitionCount} 个定义` : "定义数未知";
  const acceptanceText =
    typeof props.snapshot.acceptanceEnabled === "boolean"
      ? `验收${props.snapshot.acceptanceEnabled ? "开" : "关"}`
      : "验收未知";
  return `${definitionText} · ${acceptanceText}`;
});

/**
 * 与 ReFlowGraph 的整图签名保持一致。
 * 引擎还把连线 kind / label / transfer 纳入签名；这些结构字段变化时要同步 fit。
 */
function graphStructureKey(data: FlowGraphData): string {
  return JSON.stringify([
    (data.nodes ?? []).map(node => [node.id, node.type, node.label, node.x, node.y]),
    (data.edges ?? []).map(edge => [edge.id, edge.from, edge.to, edge.kind, edge.label, edge.transfer]),
  ]);
}

/** 整图结构不变时复用对象，避免状态与计数刷新触发 ReFlowGraph 的深度 watcher。 */
const graphData = computed<FlowGraphData>(previous => {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const modules = moduleSelection.value.shown;
  const groups = serviceSelection.value.shown;
  const branchRows = Math.max(modules.length, groups.length, 1);

  nodes.push({
    id: "host",
    type: "host",
    label: "Spring 宿主",
    x: COL_X[0],
    y: 0,
    data: nodeData("宿主概览"),
  });
  nodes.push({
    id: "framework",
    type: "framework",
    label: "OSGi 框架",
    x: COL_X[0],
    y: ROW_H,
    data: nodeData("框架状态"),
  });
  edges.push({
    id: "e-host-framework",
    from: "host",
    to: "framework",
    kind: "normal",
    label: "承载",
  });

  modules.forEach((row, index) => {
    const id = `bundle-${row.bundleId}`;
    nodes.push({
      id,
      type: "bundle",
      label: shortBundleName(row.symbolicName),
      x: COL_X[0],
      y: BRANCH_Y + index * ROW_H,
      data: nodeData("模块状态", {
        symbolicName: row.symbolicName,
      }),
    });
    edges.push({
      id: `e-framework-${id}`,
      from: "framework",
      to: id,
      kind: "normal",
      transfer: true,
    });
  });

  groups.forEach((group, index) => {
    const id = serviceNodeId(group.type);
    nodes.push({
      id,
      type: "service",
      label: shortType(group.type),
      x: COL_X[1],
      y: BRANCH_Y + index * ROW_H,
      data: nodeData("服务登记", { serviceType: group.type }),
    });
    edges.push({
      id: `e-framework-${id}`,
      from: "framework",
      to: id,
      kind: "normal",
      transfer: true,
    });
  });

  // 无服务节点时保持静态关系标签；是否读取成功由独立状态提示表达。
  if (groups.length === 0) {
    edges.push({
      id: "e-framework-bridge-empty",
      from: "framework",
      to: "bridge",
      kind: "else",
      transfer: false,
      label: "登记关系",
    });
  }

  const bridgeY = BRANCH_Y + ((branchRows - 1) * ROW_H) / 2;
  nodes.push({
    id: "bridge",
    type: "bridge",
    label: "ObjectContext 桥接",
    x: COL_X[2],
    y: bridgeY,
    data: nodeData("桥接状态"),
  });

  groups.forEach((group) => {
    const id = serviceNodeId(group.type);
    edges.push({
      id: `e-${id}-bridge`,
      from: id,
      to: "bridge",
      kind: "normal",
      transfer: true,
    });
  });

  nodes.push({
    id: "consumer",
    type: "consumer",
    label: "业务调用",
    x: COL_X[3],
    y: bridgeY,
    data: nodeData("调用状态"),
  });
  edges.push({
    id: "e-bridge-consumer",
    from: "bridge",
    to: "consumer",
    kind: "normal",
    transfer: true,
  });

  const next = { nodes, edges };
  return previous && graphStructureKey(previous) === graphStructureKey(next) ? previous : next;
});

/** 实时连线语义：只通过 updateEdge 修改，不参与结构签名。 */
const edgeStates = computed<Record<string, { kind: FlowEdgeKind; transfer: boolean }>>(() => {
  const result: Record<string, { kind: FlowEdgeKind; transfer: boolean }> = {
    "e-host-framework": {
      kind: frameworkActive.value === undefined ? "else" : frameworkActive.value ? "normal" : "exception",
      transfer: frameworkActive.value === true,
    },
    "e-bridge-consumer": {
      kind: bridgeReady.value === undefined ? "else" : bridgeReady.value ? "normal" : "else",
      transfer: bridgeReady.value === true,
    },
  };
  for (const row of moduleSelection.value.shown) {
    result[`e-framework-bundle-${row.bundleId}`] = {
      kind: edgeKindOf(row.state),
      transfer: row.state === "ACTIVE",
    };
  }
  for (const group of serviceSelection.value.shown) {
    const id = serviceNodeId(group.type);
    result[`e-framework-${id}`] = {
      kind: frameworkActive.value === undefined ? "else" : frameworkActive.value ? "normal" : "else",
      transfer: frameworkActive.value === true,
    };
    result[`e-${id}-bridge`] = {
      kind: bridgeReady.value === undefined ? "else" : bridgeReady.value ? "normal" : "else",
      transfer: bridgeReady.value === true,
    };
  }
  return result;
});

/** 每个节点的实时外观：颜色 + 第二行摘要（结构不变时只应用这一层） */
const nodeStates = computed<Record<string, { summary: string; color: string }>>(() => {
  const bridge = bridgeReady.value;
  const result: Record<string, { summary: string; color: string }> = {
    host: {
      summary: `${props.bundlesReady ? props.bundles.length : "—"} 个 bundle · ${props.servicesReady ? props.services.length : "—"} 条服务`,
      color: "var(--brand-500)",
    },
    framework: {
      summary: frameworkSummary.value,
      color: frameworkColor.value,
    },
    bridge: {
      summary: bridgeSummary.value,
      color: bridge === undefined ? "var(--text-tertiary)" : bridge ? "var(--status-success)" : "var(--status-warning)",
    },
    consumer: {
      summary: consumerSummary.value,
      color: consumerColor.value,
    },
  };

  for (const row of moduleSelection.value.shown) {
    result[`bundle-${row.bundleId}`] = {
      summary: `#${row.bundleId} · ${stateText(row.state)} · v${row.version}`,
      color: stateColor(row.state),
    };
  }
  for (const group of serviceSelection.value.shown) {
    result[serviceNodeId(group.type)] = {
      summary: `${group.count} 条登记 · rank ${group.bestRanking}`,
      color: "var(--status-success)",
    };
  }
  return result;
});

const engine = shallowRef<FlowGraphEngine | null>(null);
const ready = ref(false);
/** 画布真实节点/连线数（与折叠行同口径，共用 graphData；空时显式等待而非假 0） */
const graphCounts = computed(() => ({
  nodes: graphData.value.nodes.length,
  edges: graphData.value.edges.length,
}));
const graphPending = computed(() => firstReadPending.value && graphCounts.value.nodes === 0);
const wrap = ref<HTMLElement | null>(null);
let viewActive = true;

/** 容器宽度变化时重新自适应；高度拖拽不动缩放（宽度不变） */
let resizeObserver: ResizeObserver | null = null;
let resizeFitTimer: number | undefined;
let observedWidth = 0;
let resizeInitialized = false;

onMounted(() => {
  if (typeof ResizeObserver === "undefined" || !wrap.value) {
    return;
  }
  resizeObserver = new ResizeObserver(entries => {
    const width = entries[0]?.contentRect?.width ?? 0;
    if (!width) {
      return;
    }
    // 首帧只记录宽度：初始 fit 交给 ReFlowGraph 的 onReady，避免用未就绪的图面积缩放
    if (!resizeInitialized) {
      resizeInitialized = true;
      observedWidth = width;
      return;
    }
    if (Math.abs(width - observedWidth) < 4) {
      return;
    }
    observedWidth = width;
    if (!engine.value) {
      return;
    }
    // 2.5D 内核自带 ResizeObserver，无需外部 resize；X6 的 autoResize 可能晚于 CSS 布局，
    // 有 resize 方法时先同步图面尺寸，再 fit；延迟补一次（安全处理布局抖动）
    const fitToContainer = (): void => {
      const el = wrap.value;
      const target = engine.value;
      if (!viewActive || !el || !target) {
        return;
      }
      const graph = target.graph as unknown as { resize?: (w: number, h: number) => void };
      if (typeof graph.resize === "function") {
        graph.resize(el.clientWidth, el.clientHeight);
      }
      target.fitCenter();
    };
    fitToContainer();
    if (resizeFitTimer === undefined) {
      resizeFitTimer = window.setTimeout(() => {
        resizeFitTimer = undefined;
        fitToContainer();
      }, 800);
    }
  });
  resizeObserver.observe(wrap.value);
});

/**
 * 把实时外观写回节点。
 *
 * <p>只改 color 与 data.summary，不动坐标，因此不会触发整图重灌；
 * 周期刷新时用户当前的缩放/平移保持原样。</p>
 *
 * @param target 目标引擎
 */
function applyNodeStates(target: FlowGraphEngine): void {
  for (const node of graphData.value.nodes) {
    const state = nodeStates.value[node.id];
    if (!state) {
      continue;
    }
    target.updateNode(node.id, {
      color: state.color,
      data: nodeData(state.summary, identityOf(node)),
    });
  }
}

/** 把实时连线状态写回画布，保留节点位置与用户视口。 */
function applyEdgeStates(target: FlowGraphEngine): void {
  for (const edge of graphData.value.edges) {
    const state = edgeStates.value[edge.id];
    if (state) {
      target.updateEdge(edge.id, state);
    }
  }
}

/** 结构签名与 ReFlowGraph 内部保持一致；实时状态仍独立走增量接口。 */
function structureKey(): string {
  return graphStructureKey(graphData.value);
}

let lastStructure = "";

/** 引擎就绪：先应用实时外观，再自适应一次 */
function onReady(instance: FlowGraphEngine): void {
  if (!viewActive) return;
  engine.value = instance;
  ready.value = true;
  lastStructure = structureKey();
  nextTick(() => {
    if (!viewActive || engine.value !== instance) {
      return;
    }
    applyNodeStates(instance);
    applyEdgeStates(instance);
    instance.fitCenter();
  });
}

/**
 * 数据变化：先应用外观；结构真的变了才重新自适应。
 *
 * <p>ReFlowGraph 自己的 data watcher 在本轮 flush 内完成 setData，
 * 这里等 nextTick 之后再做 updateNode / fitCenter。</p>
 */
watch(
  graphData,
  async () => {
    await nextTick();
    const instance = engine.value;
    if (!viewActive || !instance) {
      return;
    }
    const key = structureKey();
    if (key !== lastStructure) {
      lastStructure = key;
      applyNodeStates(instance);
      applyEdgeStates(instance);
      await nextTick();
      if (!viewActive || engine.value !== instance || structureKey() !== key) return;
      instance.fitCenter();
    }
  },
  { deep: true },
);

watch(
  [nodeStates, edgeStates],
  async () => {
    await nextTick();
    const instance = engine.value;
    if (!viewActive || !instance) return;
    applyNodeStates(instance);
    applyEdgeStates(instance);
  },
  { deep: true },
);

/** 点击节点：模块打开档案，服务展开服务总线；其余节点只做链路高亮 */
function onNodeClick(node: FlowNode): void {
  const symbolicName = node.data?.symbolicName;
  if (typeof symbolicName === "string" && symbolicName) {
    emit("open-bundle", symbolicName);
    return;
  }
  const serviceType = node.data?.serviceType;
  if (typeof serviceType === "string" && serviceType) {
    emit("open-service", serviceType);
  }
}

/** 是否已有可保留的最近成功数据 */
const hasGraphData = computed(
  () => props.bundlesReady || props.servicesReady || props.snapshotReady,
);

const firstReadPending = computed(
  () => props.loading && !hasGraphData.value,
);

const readNote = computed(() => {
  const missing = [
    !props.bundlesReady && "模块清单",
    !props.servicesReady && "服务登记",
    !props.snapshotReady && "桥接快照",
  ].filter(Boolean);
  const time = props.updatedAt ? ` · 数据截至 ${formatUpdatedAt(props.updatedAt)}` : "";
  if (missing.length) return `等待读取${missing.join("、")}${time}`;
  return `${props.loading ? "更新中" : "读取完成"}${time}`;
});

function formatUpdatedAt(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

/** 首轮读取成功且确实为空时才显示真实空态 */
const empty = computed(
  () =>
    !props.error &&
    props.bundlesReady &&
    props.servicesReady &&
    props.bundles.length === 0 &&
    props.services.length === 0,
);

function retry(): void {
  emit("retry");
}

// 卸载时丢掉引擎引用：异步 watcher 若在卸载后才恢复，不再对已销毁的画布发指令
onBeforeUnmount(() => {
  viewActive = false;
  resizeObserver?.disconnect();
  resizeObserver = null;
  window.clearTimeout(resizeFitTimer);
  engine.value = null;
  ready.value = false;
});
</script>

<template>
  <div ref="wrap" class="oa">
    <ReFlowGraph
      class="oa__canvas"
      :data="graphData"
      :node-types="NODE_TYPES"
      engine="25d"
      height="100%"
      :editable="false"
      :readonly="true"
      :show-palette="false"
      :show-properties="false"
      toolbar-visibility="hover"
      toolbar-position="bottom"
      :show-minimap="false"
      :panning="true"
      :zoom="true"
      :node-draggable="false"
      :trace-on-select="true"
      :menu-items="[]"
      @ready="onReady"
      @node-click="onNodeClick"
    />

    <div class="oa__legend" aria-hidden="true">
      <span><i class="oa__dot" style="background: var(--status-success)"></i>运行中</span>
      <span><i class="oa__dot" style="background: var(--brand-500)"></i>已解析 / 停止</span>
      <span><i class="oa__dot" style="background: var(--text-tertiary)"></i>未运行 / 未装配</span>
      <span class="oa__hint">点击节点下钻</span>
      <span class="oa__counts cr-mono" role="status">
        <template v-if="graphPending">等待数据 · {{ graphCounts.nodes }} 节点 / {{ graphCounts.edges }} 连线</template>
        <template v-else>{{ graphCounts.nodes }} 节点 · {{ graphCounts.edges }} 连线</template>
      </span>
    </div>

    <div v-if="firstReadPending && !props.error" class="oa__empty">
      <strong>正在读取框架快照，暂无可绘制节点</strong>
      <span>/osgi/bundles · /osgi/services · /osgi/snapshot 就绪后自动绘制；导出在数据就绪前不可用</span>
    </div>
    <ReErrorState
      v-else-if="props.error && !hasGraphData"
      class="oa__error"
      size="compact"
      title="架构数据读取失败"
      :description="`${props.error}${props.updatedAt ? ` · 最近成功数据 ${formatUpdatedAt(props.updatedAt)}` : ''}`"
      :loading="props.retryLoading"
      retry-text="重试读取"
      @retry="retry"
    />
    <ReErrorState
      v-else-if="props.error"
      class="oa__error oa__error--stale"
      size="compact"
      title="架构数据已陈旧"
      :description="`本次读取失败，当前仍展示最近成功数据${props.updatedAt ? `（${formatUpdatedAt(props.updatedAt)}）` : ''}：${props.error}`"
      :loading="props.retryLoading"
      retry-text="重新读取"
      @retry="retry"
    />
    <div v-else-if="empty" class="oa__empty">
      <strong>尚无可绘制的模块</strong>
      <span>框架返回 0 个 bundle、0 条服务登记</span>
    </div>
    <div v-if="hasGraphData && !props.error && !empty" class="oa__read-note" role="status">{{ readNote }}</div>
  </div>
</template>

<style scoped>
.oa {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-container);
}

.oa__canvas {
  width: 100%;
  height: 100%;
}

/* 图例贴在左上角，不挡工具栏；纯说明不可点 */
.oa__legend {
  position: absolute;
  top: 8px;
  left: 10px;
  z-index: 3;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  max-width: calc(100% - 20px);
  padding: 3px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  color: var(--text-tertiary);
  font-size: 10px;
  line-height: 1.5;
  pointer-events: none;
}

.oa__dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 4px;
  border-radius: 50%;
  vertical-align: middle;
}

.oa__hint {
  padding-left: 8px;
  border-left: 1px solid var(--border-subtle);
  color: var(--text-tertiary);
}

/* 首轮读取 / 真空态：只盖住画布中央，不拦截画布平移 */
.oa__empty {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 12px 18px;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  color: var(--text-tertiary);
  font-size: 11px;
  text-align: center;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.oa__error {
  position: absolute;
  inset: 20px 12px auto;
  z-index: 4;
  min-height: 0;
  border: 1px solid var(--status-error-border);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
}

.oa__error--stale {
  inset: auto 12px 12px;
}

.oa__read-note {
  position: absolute;
  right: 10px;
  bottom: 8px;
  z-index: 3;
  max-width: calc(100% - 20px);
  color: var(--text-tertiary);
  background: var(--bg-container);
  font-size: 10px;
  pointer-events: none;
}

.oa__empty strong {
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}
</style>
