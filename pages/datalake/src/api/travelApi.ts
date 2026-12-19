/**
 * 时间回溯接口客户端（`/v2/travel/**`）。
 *
 * 必须走统一 `getApiHttp()`（createApp 注册的 axios 实例）：它带鉴权头、CSRF 双提交、
 * 428 浏览器挑战自动解答重放与统一信封剥壳。裸 fetch 会被 194 的 bot 挑战闸门挡成 428。
 */
import { getApiHttp } from "@repo/core";
import { unwrapResult } from "@repo/utils";

const BASE = "/v2/travel";

/** 单条原始记录 */
export interface TravelRecord {
  seq: number;
  kind: string;
  sourceId?: string;
  database?: string;
  table?: string;
  op?: string;
  pkHash?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  changed?: Record<string, unknown>;
  payload?: string;
  eventTime?: number;
  ingestTime?: number;
  saveTime?: number;
  expireAt?: number;
  actor?: string;
  traceId?: string;
  position?: string;
  tags?: Record<string, string>;
}

/** 分页结果 */
export interface TravelPage {
  rows: TravelRecord[];
  total: number;
  pageNum: number;
  pageSize: number;
  totalPages: number;
  hasNext: boolean;
}

/** 总览 */
export interface TravelOverview {
  engine: string;
  available: boolean;
  maxSeq: number;
  supportsSharding: boolean;
  shardKey: string | null;
  shardTables: string[];
  total: number;
}

/** 分片盘点 */
export interface TravelShardStat {
  shard: string;
  count: number;
  earliest: number;
  latest: number;
}

/** 查询参数 */
export interface TravelQuery {
  kind?: string;
  database?: string;
  table?: string;
  op?: string;
  pkHash?: string;
  traceId?: string;
  keyword?: string;
  ingestFrom?: number;
  ingestTo?: number;
  seqFrom?: number;
  seqTo?: number;
  pageNum?: number;
  pageSize?: number;
}

/** 热点表（近 N 天行变更次数排行） */
export interface TravelInsightTable {
  database: string;
  table: string;
  count: number;
  insert: number;
  update: number;
  delete: number;
  lastOp?: string;
  lastIngestTime?: number;
}

/** 热点行（同一主键指纹的变更频次排行） */
export interface TravelInsightRow {
  database: string;
  table: string;
  pkHash: string;
  changes: number;
  insert: number;
  update: number;
  delete: number;
  lastOp?: string;
  lastIngestTime?: number;
}

/** 近 N 天变更洞察（GET /v2/travel/insights） */
export interface TravelInsights {
  from: number;
  to: number;
  windowDays: number;
  scanned: number;
  truncated: boolean;
  totals: { total: number; insert: number; update: number; delete: number; event: number };
  tables: TravelInsightTable[];
  hotRows: TravelInsightRow[];
  /** 24 个小时桶的落库量（0~23 时） */
  hourly: number[];
  /** 峰值小时（无数据时为 -1） */
  peakHour: number;
}

/** 启动捕获的配置（字段与后端 CaptureRequest 对齐） */
export interface TravelCaptureStart {
  jdbcUrl?: string;
  username?: string;
  password?: string;
  tables?: string[];
  fromPosition?: string;
  ttlMillis?: number;
  options?: Record<string, unknown>;
}

/** 回滚计划里的单条操作 */
export interface TravelRollbackOperation {
  seq: number;
  op: string;
  database?: string;
  table?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  sql?: string | null;
  params?: unknown[];
  executable?: boolean;
}

/** 回滚预览 */
export interface TravelRollbackPlan {
  database: string;
  table: string;
  pkHash: string;
  versions: number;
  operations: TravelRollbackOperation[];
}

/** 清理预览项 */
export interface TravelCleanPlan {
  provider: string;
  cleanable: number;
  estimatedBytes: number;
}

/** 每日统计行 */
export interface TravelStatsDay {
  date: string;
  total: number;
  insert: number;
  update: number;
  delete: number;
  event: number;
}

/** 近 N 天统计 */
export interface TravelStats {
  from: number;
  to: number;
  truncated: boolean;
  days: TravelStatsDay[];
  totals: { total: number; insert: number; update: number; delete: number; event: number };
}

/** 捕获状态 */
export interface TravelCapture {
  name: string;
  available?: boolean;
  running: boolean;
  position?: string;
  startedAt?: number;
}

/**
 * 统一请求：走 getApiHttp()，由拦截器处理鉴权 / CSRF / 428 挑战 / 信封剥壳。
 *
 * @param method 方法
 * @param path   相对路径（含 query）
 * @param body   请求体
 */
async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const http = getApiHttp();
  const chain = method === "GET"
    ? http.get(BASE + path)
    : http.post(BASE + path).data((body ?? {}) as Record<string, unknown>);
  let response: unknown;
  try {
    response = await chain;
  } catch (error) {
    const err = error as Error & { status?: number; message?: string };
    const wrapped = new Error(err.message || "请求失败") as Error & { status?: number };
    wrapped.status = err.status;
    throw wrapped;
  }
  return unwrapResult<T>(response);
}

/** 拼接查询串（跳过空值） */
function queryString(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") {
      return;
    }
    search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const travelApi = {
  /** 总览 */
  overview: () => request<TravelOverview>("GET", "/overview"),

  /** 分页变更 */
  changes: (query: TravelQuery) =>
    request<TravelPage>("GET", `/changes${queryString(query as Record<string, unknown>)}`),

  /** 按位点取单条 */
  record: (seq: number) => request<TravelRecord>("GET", `/records/${seq}`),

  /** 行版本链 */
  rowVersions: (database: string, table: string, pkHash: string) =>
    request<TravelRecord[]>(
      "GET",
      `/rows/${encodeURIComponent(database || '-')}/${encodeURIComponent(table)}/${encodeURIComponent(pkHash)}`,
    ),

  /** 回滚预览（只读） */
  rollback: (database: string, table: string, pkHash: string) =>
    request<TravelRollbackPlan>(
      "GET",
      `/rows/${encodeURIComponent(database || '-')}/${encodeURIComponent(table)}/${encodeURIComponent(pkHash)}/rollback`,
    ),

  /** 近 N 天变更统计 */
  stats: (days = 30) => request<TravelStats>("GET", `/stats?days=${days}`),

  /** 近 N 天变更洞察（热点表 / 热点行 / 小时分布） */
  insights: (days = 30, limit = 8) => request<TravelInsights>("GET", `/insights?days=${days}&limit=${limit}`),

  /** 分片盘点 */
  shards: () => request<TravelShardStat[]>("GET", "/shards"),

  /** 清理预览 */
  plan: () => request<TravelCleanPlan[]>("GET", "/plan"),

  /** 执行清理（provider 空=全部） */
  clean: (provider?: string) => request<unknown>("POST", `/clean${queryString({ provider })}`),

  /** 可用捕获实现与运行状态 */
  captures: () => request<TravelCapture[]>("GET", "/captures"),

  /** 运行中捕获的状态 */
  captureStatus: () => request<TravelCapture[]>("GET", "/captures/status"),

  /** 启动捕获（写端点，受令牌或回环/私网闸门保护） */
  startCapture: (name: string, body: TravelCaptureStart) =>
    request<Record<string, unknown>>("POST", `/captures/${encodeURIComponent(name)}/start`, body),

  /** 停止捕获（幂等） */
  stopCapture: (name: string) =>
    request<Record<string, unknown>>("POST", `/captures/${encodeURIComponent(name)}/stop`, {}),
};
