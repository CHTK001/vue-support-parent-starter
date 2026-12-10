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

