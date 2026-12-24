/**
 * 任务模块类型定义（@pages/task）
 *
 * 覆盖异步任务底座（/v2/asynctask）与 Lazy 聚合任务中心（/v2/task/lazy）。
 * 任务派发的人机管理页已退役（2026-12-18），后端只保留四个机器端点
 * （submit / status / cancel / result），不再有对应的前端类型；
 * 调度中心与调度控制台的类型已迁至 @pages/job。
 */

/** 统一返回结构（后端 ReturnResult） */
export interface ApiResult<T = unknown> {
  code?: string | number;
  msg?: string;
  data?: T;
}

/* ================== 异步任务快照 /v2/asynctask ================== */

/** 异步任务状态（与后端 TaskState 枚举一致） */
export type AsyncTaskState =
  | "CREATED"
  | "QUEUED"
  | "COOLING"
  | "RUNNING"
  | "CANCELLING"
  | "SUCCEEDED"
  | "FAILED"
  | "TIMEOUT"
  | "CANCELLED"
  | "SKIPPED";

/** 异步任务快照（后端 TaskSnapshot record，GET /v2/asynctask/{id}|recent|trace） */
export interface AsyncTaskSnapshot {
  taskId?: string;
  taskTraceId?: string;
  parentTaskId?: string | null;
  /** 处理器名（内联/脚本任务的展示名由后端给出） */
  handler?: string | null;
  /** 业务参数原文 */
  param?: string | null;
  state?: AsyncTaskState | string;
  attempt?: number;
  replay?: number;
  depth?: number;
  /** 计划执行时刻（毫秒，延迟任务用，立即执行为 0） */
  planAt?: number;
  createdAt?: number;
  startAt?: number;
  finishAt?: number;
  costMs?: number;
  error?: string | null;
  /** 结果载荷（JSON 文本） */
  result?: string | null;
  nodeId?: string | null;
  ownerUserId?: number | null;
  tags?: string[] | null;
  [key: string]: unknown;
}

/** 引擎统计（GET /v2/asynctask/stats） */
export interface AsyncTaskStats {
  accepted?: number;
  succeeded?: number;
  failed?: number;
  timedOut?: number;
  cancelled?: number;
  skipped?: number;
  rejected?: number;
  /** 当前执行中 */
  active?: number;
  /** 当前排队（含冷却） */
  queued?: number;
}

/** 处理器指标（GET /v2/asynctask/metrics） */
export interface AsyncTaskHandlerMetric {
  handler?: string;
  total?: number;
  ok?: number;
  fail?: number;
  other?: number;
  avgMs?: number;
  p50Ms?: number;
  p95Ms?: number;
  p99Ms?: number;
  samples?: number;
  /** 后端派生：ok / (ok + fail)，0~1 */
  successRate?: number;
  [key: string]: unknown;
}

/* ================== Lazy 聚合任务 /v2/task/lazy ================== */

/** Lazy 聚合统计快照（后端 LazyTaskStats） */
export interface LazyTaskStats {
  /** 接收的原始输入条数 */
  received?: number;
  /** 事件插件规范化出的记录条数 */
  normalized?: number;
  /** 进入窗口的唯一记录条数（去重后） */
  accepted?: number;
  /** 窗口内因 id + event + 幂等键重复而丢弃的条数 */
  duplicates?: number;
  /** 数据转换/事件规范化失败次数 */
  failed?: number;
  /** 已通过 flush/窗口刷新/溢出轮转输出的记录条数 */
  emitted?: number;
  /** 非空输出批次数 */
  flushes?: number;
  /** 当前窗口内待输出记录数 */
  pending?: number;
  [key: string]: unknown;
}

/** Lazy 聚合输出记录（后端 LazyRecord） */
export interface LazyRecord {
  id?: string;
  event?: string;
  idempotencyKey?: string;
  timestamp?: number;
  source?: string | null;
  attributes?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Lazy 聚合任务视图（GET/POST /v2/task/lazy/tasks） */
export interface LazyTaskView {
  taskId?: string;
  plugin?: string;
  converter?: string;
  windowMillis?: number;
  maxRecords?: number;
  autoFlush?: boolean;
  closed?: boolean;
  createdAt?: number;
  stats?: LazyTaskStats;
  batchCount?: number;
  batchTotal?: number;
  [key: string]: unknown;
}

/** Lazy 窗口记录视图（peek / flush） */
export interface LazyTaskRecordsView {
  taskId?: string;
  records?: LazyRecord[];
  stats?: LazyTaskStats;
  [key: string]: unknown;
}

/** Lazy 输出批次（GET /tasks/{taskId}/batches） */
export interface LazyTaskBatchView {
  seq?: number;
  capturedAt?: number;
  records?: LazyRecord[];
  [key: string]: unknown;
}

/** 创建 Lazy 聚合任务请求体 */
export interface LazyTaskCreatePayload {
  taskId?: string;
  plugin?: string;
  converter?: string;
  windowMillis?: number;
  maxRecords?: number;
  autoFlush?: boolean;
}

/** 一次性 Lazy 聚合请求体 */
export interface LazyTaskAggregatePayload {
  plugin?: string;
  converter?: string;
  windowMillis?: number;
  maxRecords?: number;
  data: unknown;
}
