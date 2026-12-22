/**
 * ReFlowGraph · 舞台布局（Stage Layout）数据契约
 *
 * 星轨（orbit）/ 蓝图（blueprint）/ 水闸（sluice）三种「显示布局」共用的一份与布局无关的模型，
 * 由宿主（如数据湖服务编排）把真实数据整理好传入；ReFlowGraph 在 `layout` 为这三种时接管画布，
 * 并按 `layouts` 渲染布局切换器（切换也属于组件属性，宿主可 v-model:layout）。
 *
 * 说明：这里刻意保持「展示层」语义，不含任何后端业务规则——角色词、字形、可用性由宿主决定。
 */
import type { FlowGraphData, FlowNode, FlowNodeTypeDef } from "../types";

/** ReFlowGraph 的画布模式：flow = 内核设计器（缺省）；其余为舞台布局。 */
export type FlowGraphLayout = "flow" | "orbit" | "blueprint" | "sluice";

/** 舞台节点类别 */
export type FlowStageKind = "collector" | "stage" | "sink" | "subscriber";

/**
 * 节点实时进度状态（布局只消费结论，不自己推导）：
 *  - passed 已经过（绿）/ active 进行中（橙）/ failed 失败（红）/ warn 有异常（黄）
 */
export type FlowStageNodeState = "passed" | "active" | "failed" | "warn";

/** 节点 id → 进度状态；缺省表示空闲 / 未经过 */
export type FlowStageNodeStates = Record<string, FlowStageNodeState | undefined>;

export interface FlowStageItem {
  /** 节点 id（宿主保证唯一，如 collector-0 / stage-filter-0 / sink-0 / sub-xxx） */
  id: string;
  kind: FlowStageKind;
  /** 处理段 key（宿主语义，ReFlowGraph 不解释） */
  stage?: string;
  /** 处理段中文标签（宿主提供，如「过滤 / 解析 / 清洗」） */
  stageLabel?: string;
  /** 原始下标（采集器 / Sink 的配置 index，处理器的段内序号） */
  index: number;
  /** 主标签（节点上最大的一行字） */
  label: string;
  /** 副标签（实现 / 类型） */
  impl: string;
  /** 状态摘要（tooltip / 说明用） */
  summary: string;
  /** 单字字形（布局里的圆形 / 方块徽标） */
  glyph: string;
  /** 角色词（如「采集器 / 处理段 / 投递端 / 订阅端」，缺省按 kind 兜底） */
  role?: string;
  /** 是否启用 */
  enabled: boolean;
  /** 是否已注册到运行时（Sink） */
  registered: boolean;
  /** 占位节点（无采集器 / 直通 / 无投递目标 / 无订阅客户端） */
  placeholder: boolean;
  /** 订阅客户端 id（仅 subscriber） */
  subscriberId?: string;
}

export interface FlowStageGroup {
  key: string;
  label: string;
  items: FlowStageItem[];
}

export interface FlowStageEdge {
  from: string;
  to: string;
  /** 订阅连线（realtime → subscriber） */
  subscriber?: boolean;
}

export interface FlowStageModel {
  serviceId: string;
  serviceName: string;
  pipelineId: string;
  running: boolean;
  degraded: boolean;
  /** 队列水位（0 ~ maxQueue，水闸布局的水面高度据此实时起伏；缺省用 degraded/running 兜底） */
  queueDepth?: number;
  /** 水位满量程，缺省 16 */
  maxQueue?: number;
  collectors: FlowStageItem[];
  stages: FlowStageGroup[];
  /** 全部处理段节点（按管线顺序；含直通占位） */
  stageItems: FlowStageItem[];
  sinks: FlowStageItem[];
  subscribers: FlowStageItem[];
  all: FlowStageItem[];
  edges: FlowStageEdge[];
}

/** 布局切换器一项（宿主提供标签，ReFlowGraph 只负责渲染与切换） */
export interface FlowStageLayoutOption {
  key: FlowGraphLayout;
  label: string;
  en?: string;
  hint?: string;
}

/** 舞台布局节点点击 / 添加事件载荷 */
export interface FlowStageEvents {
  nodeClick: (item: FlowStageItem) => void;
  add: (stage?: string) => void;
}

/** kind 缺省角色词兜底（宿主可传 item.role 覆盖，避免通用组件硬编码业务措辞） */
export function flowStageRole(item: FlowStageItem): string {
  if (item.role) return item.role;
  switch (item.kind) {
    case "collector": return "采集器";
    case "sink": return "投递端";
    case "subscriber": return "订阅端";
    default: return item.placeholder ? "直通" : "处理段";
  }
}

/** kind → 字母分组（蓝图列号 / 水闸编号用） */
export function flowStageLetter(kind: FlowStageKind): string {
  return kind === "collector" ? "A" : kind === "stage" ? "B" : kind === "sink" ? "C" : "D";
}

/** 从 `data` 构建舞台模型所需的宿主态（运行态 / 服务标识 / 水位 / 注册与启用集合） */
export interface FlowStageMeta {
  serviceId?: string;
  serviceName?: string;
  pipelineId?: string;
  running?: boolean;
  degraded?: boolean;
  queueDepth?: number;
  maxQueue?: number;
  /** 已注册到运行期的 Sink type（判定 Sink 启用 / 未注册） */
  registeredSinkTypes?: string[];
  /** 订阅客户端启用态（subscriberId → enabled）；缺省按已启用处理 */
  subscriberEnabled?: Record<string, boolean>;
  /** 采集器运行态（配置 index → running）；缺省按已运行处理 */
  collectorRunningByIndex?: Record<number, boolean>;
}

/** 节点字形兜底（当 nodeTypes 未给字形时按 stage / sinkType / kind 取） */
const STAGE_GLYPH: Record<string, string> = { filter: "滤", parser: "析", cleaner: "洗", standardizer: "标", decision: "决", pass: "过" };
const SINK_GLYPH: Record<string, string> = { realtime: "播", history: "史", statistic: "统", jdbc: "仓", log: "志", http: "推", kafka: "流" };

function nodeKind(node: FlowNode): FlowStageKind {
  const data = (node.data ?? {}) as Record<string, unknown>;
  const k = String(data.nodeKind ?? "");
  if (k === "collector" || k === "stage" || k === "sink" || k === "subscriber") return k;
  if (node.type.startsWith("stage")) return "stage";
  if (node.type === "collector" || node.type === "sink" || node.type === "subscriber") return node.type as FlowStageKind;
  return "stage";
}

function summaryOf(node: FlowNode): string {
  const data = (node.data ?? {}) as Record<string, unknown>;
  return String((data.presentation as { summary?: string } | undefined)?.summary ?? "");
}

/**
 * 用 ReFlowGraph 原生契约（`data: FlowGraphData` + `nodeTypes: FlowNodeTypeDef[]`）构建舞台模型。
 *
 * 布局渲染仍吃内部 FlowStageModel，但那份模型完全来自原生类型：
 *  - 节点主标签 = `FlowNode.label`；副标签 / 角色 = 节点业务元信息 + `FlowNodeTypeDef.label`；
 *  - 类型配色 / 字形取自 `FlowNodeTypeDef`（color / label），不再在通用组件里硬编码业务措辞。
 */
export function buildStageFromGraph(
  data: FlowGraphData,
  nodeTypes: FlowNodeTypeDef[],
  meta: FlowStageMeta = {},
): FlowStageModel {
  const typeMap = new Map<string, FlowNodeTypeDef>();
  for (const t of nodeTypes ?? []) {
    if (t && t.type && !typeMap.has(t.type)) typeMap.set(t.type, t);
  }
  const registeredSinks = new Set((meta.registeredSinkTypes ?? []).map((s) => String(s).toLowerCase()));
  const hasSinkRegistry = Boolean(meta.registeredSinkTypes);
  const running = Boolean(meta.running);

  const items: FlowStageItem[] = (data?.nodes ?? []).map((node) => {
    const nd = (node.data ?? {}) as Record<string, unknown>;
    const kind = nodeKind(node);
    const typeDef = typeMap.get(node.type);
    const index = typeof nd.index === "number" ? nd.index : 0;
    const summary = summaryOf(node);
    const stage = typeof nd.stage === "string" ? nd.stage : undefined;
    const sinkType = typeof nd.sinkType === "string" ? nd.sinkType : "";
    const subscriberId = typeof nd.subscriberId === "string" ? nd.subscriberId : "";
    const item: FlowStageItem = {
      id: node.id,
      kind,
      stage,
      index,
      label: node.label,
      impl: "",
      summary,
      glyph: (typeDef?.label ?? "").slice(0, 1) || "·",
      enabled: true,
      registered: true,
      placeholder: false,
      role: undefined,
    };
    if (kind === "collector") {
      item.placeholder = index < 0;
      item.impl = "采集器";
      item.role = typeDef?.label ?? "采集器";
      item.glyph = node.label.includes("HTTP") ? "入" : "采";
      const row = meta.collectorRunningByIndex?.[index];
      item.enabled = row !== undefined ? row : true;
    } else if (kind === "stage") {
      const key = stage ?? "filter";
      if (key === "pass") {
        item.label = "直通";
        item.impl = "全部通过";
        item.placeholder = true;
      } else {
        const impl = node.label.includes(" · ") ? node.label.split(" · ").slice(1).join(" · ") : node.label;
        item.label = impl;
        item.impl = typeDef?.label ?? (stage ? stage : "处理段");
        item.stageLabel = typeDef?.label;
      }
      item.glyph = STAGE_GLYPH[key] ?? item.glyph;
    } else if (kind === "sink") {
      item.placeholder = index < 0 || !sinkType;
      item.label = sinkType || "Sink";
      item.impl = sinkType || "sink";
      item.registered = hasSinkRegistry ? registeredSinks.has(sinkType.toLowerCase()) : true;
      item.enabled = item.placeholder ? true : item.registered;
      item.glyph = SINK_GLYPH[sinkType] ?? item.glyph;
      item.role = typeDef?.label ?? "投递端";
    } else {
      item.subscriberId = subscriberId;
      item.placeholder = !subscriberId;
      item.label = subscriberId || "订阅客户端";
      const enabled = meta.subscriberEnabled ? meta.subscriberEnabled[subscriberId] : undefined;
      item.enabled = enabled !== undefined ? enabled : !item.placeholder;
      item.impl = item.placeholder ? "等待 SPI 注册" : item.enabled ? "启用" : "已禁用";
      item.glyph = "◦";
      item.role = typeDef?.label ?? "订阅端";
    }
    if (!item.role) item.role = flowStageRole(item);
    return item;
  });

  const byId = new Map(items.map((it) => [it.id, it]));
  const collectors = items.filter((it) => it.kind === "collector");
  const stageItems = items.filter((it) => it.kind === "stage");
  const sinks = items.filter((it) => it.kind === "sink");
  const subscribers = items.filter((it) => it.kind === "subscriber");
  const groups: Record<string, FlowStageItem[]> = {};
  for (const it of stageItems) {
    const key = it.stage ?? "other";
    (groups[key] ??= []).push(it);
  }
  const stageOrder: string[] = [];
  for (const it of stageItems) {
    const key = it.stage ?? "other";
    if (!stageOrder.includes(key)) stageOrder.push(key);
  }
  const stages: FlowStageGroup[] = stageOrder
    .filter((key) => groups[key]?.length)
    .map((key) => ({ key, label: typeMap.get(`stage-${key}`)?.label ?? groups[key][0]?.stageLabel ?? key, items: groups[key] }));

  const edges: FlowStageEdge[] = (data?.edges ?? [])
    .filter((e) => byId.has(e.from) && byId.has(e.to))
    .map((e) => ({ from: e.from, to: e.to, subscriber: byId.get(e.to)?.kind === "subscriber" }));

  return {
    serviceId: meta.serviceId ?? "",
    serviceName: meta.serviceName ?? (meta.serviceId ?? ""),
    pipelineId: meta.pipelineId ?? "",
    running,
    degraded: Boolean(meta.degraded),
    queueDepth: meta.queueDepth,
    maxQueue: meta.maxQueue,
    collectors,
    stages,
    stageItems,
    sinks,
    subscribers,
    all: items,
    edges,
  };
}
