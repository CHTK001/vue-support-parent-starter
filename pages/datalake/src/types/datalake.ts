/**
 * 数据中台管理类型。
 *
 * 字段与后端 `/v2/datalake/**` 原始出参一一对应（控制器直接返回 List/Map，
 * 前端拿到前已在传输层剥掉统一信封）。
 */

/** 管线清单行：id、DSL 原文、审计时间与运行计数 */
export interface DatalakePipeline {
  /** 管线唯一标识 */
  id: string;
  /** 管线 DSL 原文（JSON 字符串） */
  dsl: string;
  /** 创建时间（毫秒时间戳或 ISO 字符串，随序列化配置；可能为 null） */
  gmtCreate?: number | string | null;
  /** 最近修改时间（同上） */
  gmtModified?: number | string | null;
  /** 该管线累计投递条数（StatisticSink 计数；未注册统计 Sink 时为 0） */
  count?: number;
}

/** 单条管线详情 */
export interface DatalakePipelineDetail {
  /** 管线唯一标识 */
  id: string;
  /** 管线 DSL 原文（JSON 字符串） */
  dsl: string;
  /** 累计投递条数（未注册统计 Sink 时为 0） */
  count?: number;
}

/** 运行统计快照（GET /v2/datalake/stats） */
export interface DatalakeStats {
  /** 累计投递总条数 */
  total: number;
  /** 管线数量 */
  pipelines: number;
  /** 已登记订阅器数量 */
  subscribers: number;
  /** 已注册 Sink 数量 */
  sinks: number;
  /** 单管线计数明细 */
  perPipeline: Array<{ id: string; count: number }>;
}

/** 指标趋势采样点（GET /v2/datalake/metrics/history 的 points 元素，全域聚合值） */
export interface DlMetricsPoint {
  /** 采样时刻（毫秒） */
  at: number;
  /** 运行中服务数 */
  running: number;
  /** 降级服务数 */
  degraded: number;
  /** 采集接收累计 */
  received: number;
  /** 投递累计 */
  delivered: number;
  /** 失败累计 */
  failed: number;
  /** 丢弃累计 */
  dropped: number;
  /** 事件总数累计 */
  eventTotal: number;
  /** 队列深度合计 */
  queueDepth: number;
}

/** 指标趋势（GET /v2/datalake/metrics/history） */
export interface DlMetricsHistory {
  from: number;
  to: number;
  minutes: number;
  intervalMs: number;
  points: DlMetricsPoint[];
}

/** 已登记订阅器 */
export interface DatalakeSubscriber {
  /** 订阅器唯一标识 */
  subscriberId: string;
  /** 订阅主题集合；为空表示接收全部主题 */
  topics?: string[] | null;
}

/** 已注册 Sink */
export interface DatalakeSink {
  /** Sink 类型（如 statistic / jdbc / realtime） */
  type: string;
  /** Sink 是否提供可查询的 EngineDataSource；不代表写入连接已配置或健康 */
  hasDataSource: boolean;
}

/** 可用处理段（GET /v2/datalake/stages） */
export interface DatalakeStage {
  /** 注册键，形如 `filter-null`（段名-实现名） */
  key: string;
  /** 所属段：filter / parser / cleaner / standardizer */
  stage: string;
  /** 实现名，DSL 里写 `{"name": 实现名}` */
  type: string;
  /** 实现类全限定名（排障用） */
  impl?: string;
  /**
   * 当前能否运行；缺省视为可用。
   *
   * `*-ai` 段依赖宿主装配的 `ChatClient`，未装配时后端返回 false——
   * 引用这些段的管线会被 fail-closed 丢弃，编排页据此置灰并提示。
   */
  available?: boolean;
}

/** 被动采集器（GET /v2/datalake/collectors） */
export interface DatalakeCollector {
  /** 协议名，如 HTTP / MYSQL-BINLOG */
  protocol: string;
  /** 底层连接/订阅是否真的在运行 */
  running: boolean;
  /** 源标识 → 管线标识 */
  mappings?: Record<string, string> | null;
  /** 已订阅的源集合 */
  sources?: string[] | null;
  /** 实现自报状态（接收/投递/失败/丢弃计数等） */
  status?: Record<string, unknown> | null;
}

/** 服务里的单个采集器配置 */
export interface DlCollectorSpec {
  /** passive（默认）或 active */
  kind?: string;
  /** 内置协议名（HTTP）或 SPI 实现名（script / glue / ...） */
  type: string;
  /** 实现参数（capacity / engine / script / interval ...） */
  config?: Record<string, unknown>;
  /** 绑定的源标识 */
  sources?: string[];
}

/** 服务运行时快照（GET /v2/datalake/services 的 runtime 字段） */
export interface DlServiceRuntime {
  running: boolean;
  /** 至少一个采集器没起来/掉线时为 true（整体文案应为「部分失败」而非运行中） */
  degraded?: boolean;
  /** running && !degraded */
  healthy?: boolean;
  collectors?: Array<{
    kind?: string;
    type?: string;
    protocol?: string;
    running?: boolean;
    mappings?: Record<string, string>;
    status?: Record<string, unknown>;
  }>;
  received?: number;
  delivered?: number;
  failed?: number;
  dropped?: number;
  queueDepth?: number;
  eventTotal?: number;
  lastTraceId?: string | null;
  lastEventAt?: number;
  pipelineId?: string;
}

/** 数据湖服务（GET /v2/datalake/services） */
export interface DlService {
  id: string;
  name?: string | null;
  pipelineId: string;
  collectors: DlCollectorSpec[];
  enabled: boolean;
  gmtCreate?: number;
  gmtModified?: number;
  runtime?: DlServiceRuntime;
}

/** SPI 目录里的一个实现 */
export interface DlSpiItem {
  name: string;
  source: string;
  note?: string;
}

/** SPI 目录（GET /v2/datalake/spi） */
export interface DlSpiCatalog {
  collectors?: DlSpiItem[];
  sinks?: DlSpiItem[];
  scripts?: DlSpiItem[];
  stages?: string[];
}

/** 订阅明细（GET /v2/datalake/subscriptions） */
export interface DlSubscription {
  subscriberId: string;
  topics?: string[] | null;
  enabled: boolean;
  offset?: number | null;
  type?: string;
}

/** 历史总览（GET /v2/delta-history/overview） */
export interface DeltaOverview {
  maxSeq: number;
  /** 分片粒度：DAY / MONTH / HOUR / NUMBER */
  shardKey: string;
  /** 已建物理分片表清单 */
  shardTables?: string[];
  total: number;
}

/** 历史事件行（GET /v2/delta-history/**） */
export interface DeltaEventRow {
  seq: number;
  traceId?: string | null;
  pipelineId?: string | null;
  serviceId?: string | null;
  source?: string | null;
  topics?: string[] | null;
  eventTime?: string | null;
  ingestTime?: string | null;
  payload?: Record<string, unknown> | null;
  raw?: Record<string, unknown> | null;
}

/** 分页区间读（GET /v2/delta-history/range-page） */
export interface DeltaPage {
  rows: DeltaEventRow[];
  total: number;
  pageNum: number;
  pageSize: number;
  totalPages: number;
  hasNext: boolean;
}

/** 物理分片盘点行（GET /v2/delta-history/shards） */
export interface DeltaShardStat {
  tableName: string;
  rowCount: number;
  earliest?: string | null;
  latest?: string | null;
}

/** 配置版本行（GET /v2/delta-history/config/{bizKey}/versions） */
export interface DeltaConfigRow {
  bizKey: string;
  version: number;
  content?: string | null;
  operator?: string | null;
  createdAt?: string | null;
}

/** 分片粒度选项（UI 与后端同口径） */
export const SHARD_KEY_OPTIONS = [
  { label: "按天（默认）", value: "DAY" },
  { label: "按月", value: "MONTH" },
  { label: "按小时", value: "HOUR" },
  { label: "按主键数值", value: "NUMBER" },
] as const;


