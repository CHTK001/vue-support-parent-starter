/**
 * 任务派发模块类型定义（@pages/task）
 *
 * 只覆盖任务派发服务（/v2/taskdistribution）。
 * 调度中心与调度控制台的类型已迁至 @pages/job。
 */

/** 统一返回结构（后端 ReturnResult） */
export interface ApiResult<T = unknown> {
  code?: string | number;
  msg?: string;
  data?: T;
}

/* ================== 任务派发 ================== */

/** 派发任务（字段与后端 TaskDistributionController.listTasks 对齐：status + 毫秒时间戳） */
export interface DispatchTask {
  taskId?: string;
  /** 任务类型 */
  taskType?: string;
  /** 任务状态（PENDING/RUNNING/SUCCESS/FAILED/CANCELLED/PAUSED） */
  status?: string;
  /** 任务内容（JSON 字符串） */
  taskJson?: string;
  /** 任务结果（JSON 字符串） */
  resultJson?: string;
  /** 重试次数 */
  retryCount?: number;
  /** 创建时间（毫秒时间戳） */
  createdAt?: number;
  /** 完成时间（毫秒时间戳） */
  completedAt?: number;
  [key: string]: unknown;
}

/** 派发任务详情（GET /v2/taskdistribution/task/{id} 的 data） */
export interface DispatchTaskDetail {
  taskId?: string;
  task?: {
    taskId?: string;
    traceId?: string;
    taskType?: string;
    payload?: string;
    tags?: Record<string, string>;
    shardCount?: number;
    shardIndex?: number;
    timeoutMs?: number;
    maxRetries?: number;
    priority?: string;
    paused?: boolean;
    sourceNodeId?: string;
    [key: string]: unknown;
  };
  status?: string;
  result?: {
    taskId?: string;
    success?: boolean;
    /** 执行结果载荷（任意 JSON） */
    data?: unknown;
    errorMessage?: string;
    workerNodeId?: string;
    durationMs?: number;
    [key: string]: unknown;
  };
  /** 状态流转记录（后端 TaskManager 记录） */
  history?: Array<{ status?: string; at?: number }>;
  [key: string]: unknown;
}

/** 管理端元信息（GET /v2/taskdistribution/meta） */
export interface DispatchMeta {
  executorTypes?: string[];
  tokenConfigured?: boolean;
  localNodeId?: string;
  [key: string]: unknown;
}

/** 管理端新建派发请求（POST /v2/taskdistribution/task/create） */
export interface DispatchCreateRequest {
  taskType: string;
  payload?: string;
  tags?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  priority?: string;
  strategy?: string;
  remote?: boolean;
  targetNodeId?: string;
  traceId?: string;
  idempotencyKey?: string;
  [key: string]: unknown;
}

/** 派发节点 */
export interface DispatchNode {
  nodeId?: string;
  /** 节点标签 */
  tags?: string[];
  /** 节点权重 */
  weight?: number;
  /** 主机 */
  host?: string;
  /** 端口 */
  port?: number;
  /** 是否在线 */
  online?: boolean;
  /** 最后心跳时间 */
  lastHeartbeat?: string;
  /** 归属中间件ID */
  homeMiddlewareId?: string;
  [key: string]: unknown;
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
