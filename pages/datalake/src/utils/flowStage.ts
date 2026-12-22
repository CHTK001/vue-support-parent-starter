/**
 * 服务编排的「舞台模型」适配层。
 *
 * 舞台类型（FlowStageModel / FlowStageItem / FlowStageNodeStates / FlowGraphLayout）统一由
 * ReFlowGraph 定义并从 `@repo/ui/re-flow-graph` 引出（R4：一处定义）。这里只把真实数据整理成
 * ReFlowGraph 的原生契约（`data: FlowGraphData` + `nodeTypes: FlowNodeTypeDef[]` + 宿主 `meta`），
 * 渲染与进度引擎都通过同一个 `buildStageFromGraph` 派生，保证节点 id / 状态一一对应。
 */
import type {
  FlowGraphData,
  FlowGraphLayout,
  FlowStageEdge,
  FlowStageGroup,
  FlowStageItem,
  FlowStageMeta,
  FlowStageModel,
  FlowStageNodeState,
  FlowStageNodeStates,
} from "@repo/ui/re-flow-graph";
import { buildStageFromGraph } from "@repo/ui/re-flow-graph";
import { buildServiceGraph, dlNodeTypes } from "./serviceGraph";
import type { DatalakeSink, DlService, DlSubscription } from "../types/datalake";

/** 复用 ReFlowGraph 的舞台类型（宿主沿用旧名，避免大面积改名） */
export type StageItem = FlowStageItem;
export type StageModel = FlowStageModel;
export type StageGroup = FlowStageGroup;
export type StageEdge = FlowStageEdge;
export type StageNodeState = FlowStageNodeState;
export type StageNodeStates = FlowStageNodeStates;
export type StageMeta = FlowStageMeta;

/** ReFlowGraph 的可选布局：原生内核视图 flow + 三种舞台布局（设计探索方案 02 / 04 / 06） */
export type StageLayout = FlowGraphLayout;

export const STAGE_LAYOUTS: Array<{ key: StageLayout; label: string; en: string; hint: string }> = [
  { key: "flow", label: "原生", en: "Flow", hint: "ReFlowGraph 内核视图（数据驱动、只读）" },
  { key: "orbit", label: "星轨", en: "Orbit", hint: "径向同心环：采集 → 处理 → Sink → 订阅卫星" },
  { key: "blueprint", label: "蓝图", en: "Blueprint", hint: "工程图纸：正交折线、零件编号与尺寸标注" },
  { key: "sluice", label: "水闸", en: "Sluice", hint: "水文剖面：闸墩成排、水面随队列水位起伏" },
];

/** 打开 ReDrawer 时回填的初始值（从真实服务 / DSL 条目拆出） */
export interface NodeInitial {
  stage?: string;
  impl?: string;
  collectorKind?: "passive" | "active";
  sources?: string[];
  config?: Record<string, unknown>;
}

/** ReDrawer 提交给宿主的表单载荷 */
export interface NodeDrawerForm {
  kind: "collector" | "stage" | "sink";
  stage: string;
  impl: string;
  sinkType: string;
  collectorKind: "passive" | "active";
  collectorType: string;
  sourcesText: string;
  config: Record<string, unknown>;
}

const QUEUE_MAX = 16;

/**
 * SPI 标识 → 中文显示名（纯展示层，value 仍写后端标识，符合「UI 显示名称不显示 ID」）。
 * 未收录的标识原样回落显示英文 id，绝不臆造。key 统一小写。
 */
const SPI_CN: Record<string, string> = {
  null: "空值过滤",
  field: "字段存在过滤",
  ai: "AI 语义处理",
  json: "JSON 解析",
  trim: "去空白",
  "drop-empty": "丢弃空值",
  timestamp: "时间戳标准化",
  "quality-gate": "质量门",
  "regex-mask": "正则脱敏",
  mask: "脱敏",
  realtime: "实时推送",
  history: "历史归档",
  statistic: "统计汇总",
  statistics: "统计汇总",
  jdbc: "数据库写入",
  log: "日志输出",
  http: "HTTP 推送",
  kafka: "Kafka 投递",
  "mqtt-v5": "MQTT v5",
  modbus: "Modbus",
  udp: "UDP",
  script: "脚本引擎",
  tcp: "TCP",
  chronicle: "Chronicle 队列",
  engine: "内置引擎",
  kcp: "KCP",
  eip: "EIP",
  glue: "胶水脚本",
  "http-active": "HTTP 主动采集",
};

/** SPI 标识的中文显示名（未知回落原值；空值回落占位） */
export function spiDisplayName(id: string): string {
  const key = (id ?? "").trim().toLowerCase();
  if (!key) return "";
  return SPI_CN[key] ?? id;
}

/** 编排画布用的 ReFlowGraph 原生图数据（完整口径，非紧凑脉搏） */
export function stageGraphData(
  service: DlService,
  dsl: string | undefined,
  subscribers: DlSubscription[] = [],
  sinks: DatalakeSink[] = [],
): FlowGraphData {
  return buildServiceGraph(service, dsl, subscribers, sinks, { compact: false }).data;
}

/** 从真实服务态构建 ReFlowGraph 舞台宿主态（运行 / 标识 / 水位 / Sink 注册 / 订阅与采集器启用） */
export function stageMetaFor(
  service: DlService,
  sinks: DatalakeSink[] = [],
  subscribers: DlSubscription[] = [],
): FlowStageMeta {
  const rt = service.runtime;
  const collectorRunningByIndex: Record<number, boolean> = {};
  (rt?.collectors ?? []).forEach((row, i) => { collectorRunningByIndex[i] = row.running !== false; });
  const subscriberEnabled: Record<string, boolean> = {};
  subscribers.forEach((sub) => { subscriberEnabled[sub.subscriberId] = sub.enabled !== false; });
  return {
    serviceId: service.id,
    serviceName: service.name || service.id,
    pipelineId: service.pipelineId || "",
    running: Boolean(rt?.running),
    degraded: Boolean(rt?.degraded),
    queueDepth: Math.max(0, Math.min(QUEUE_MAX, rt?.queueDepth ?? 0)),
    maxQueue: QUEUE_MAX,
    registeredSinkTypes: (sinks ?? []).map((item) => item.type).filter(Boolean),
    subscriberEnabled,
    collectorRunningByIndex,
  };
}

/**
 * 构建服务编排舞台模型（= ReFlowGraph 原生 data + nodeTypes + 宿主态 的派生）。
 * 与画布渲染走同一份 `buildStageFromGraph`，保证进度引擎与节点一一对应。
 */
export function buildStageModel(
  service: DlService,
  dsl: string | undefined,
  subscribers: DlSubscription[] = [],
  sinks: DatalakeSink[] = [],
): StageModel {
  return buildStageFromGraph(
    stageGraphData(service, dsl, subscribers, sinks),
    dlNodeTypes,
    stageMetaFor(service, sinks, subscribers),
  );
}
