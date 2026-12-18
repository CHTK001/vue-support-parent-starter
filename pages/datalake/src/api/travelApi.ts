/**
 * 时间回溯接口客户端（`/v2/travel/**`）。
 *
 * 端点返回裸 JSON（无 ReturnResult 信封），写端点（clean）受后端令牌/回环闸门保护；
 * 403 时把后端文案透出，便于提示「需 X-Travel-Token 或本机/私网」。
 */
import { getAccessToken } from "@repo/utils";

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
 * 发一次请求并剥掉错误外壳。
 *
 * @param method 方法
 * @param path   相对路径（含 query）
 * @param body   请求体
 */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = text || response.statusText;
    try {
      const parsed = JSON.parse(text) as { error?: string; message?: string };
      message = parsed.error || parsed.message || message;
    } catch {
      // 非 JSON 错误体保留原文
    }
    const error = new Error(message) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * 拼查询串（跳过空值）。
 *
 * @param params 参数
 */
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
  /**
   * 总览。
   */
  overview: () => request<TravelOverview>("GET", "/overview"),

  /**
   * 分页变更。
   *
   * @param query 查询条件
   */
  changes: (query: TravelQuery) =>
    request<TravelPage>("GET", `/changes${queryString(query as Record<string, unknown>)}`),

  /**
   * 按位点取单条。
   *
   * @param seq 位点
   */
  record: (seq: number) => request<TravelRecord>("GET", `/records/${seq}`),

  /**
   * 行版本链。
   *
   * @param database 库名
   * @param table    表名
   * @param pkHash   主键指纹
   */
  rowVersions: (database: string, table: string, pkHash: string) =>
    request<TravelRecord[]>(
      "GET",
      `/rows/${encodeURIComponent(database)}/${encodeURIComponent(table)}/${encodeURIComponent(pkHash)}`,
    ),

  /**
   * 回滚预览（只读）。
   *
   * @param database 库名
   * @param table    表名
   * @param pkHash   主键指纹
   */
  rollback: (database: string, table: string, pkHash: string) =>
    request<TravelRollbackPlan>(
      "GET",
      `/rows/${encodeURIComponent(database)}/${encodeURIComponent(table)}/${encodeURIComponent(pkHash)}/rollback`,
    ),

  /**
   * 近 N 天变更统计（按天聚合）。
   *
   * @param days 天数（默认 30）
   */
  stats: (days = 30) => request<TravelStats>("GET", `/stats?days=${days}`),

  /**
   * 分片盘点。
   */
  shards: () => request<TravelShardStat[]>("GET", "/shards"),

  /**
   * 清理预览。
   */
  plan: () => request<TravelCleanPlan[]>("GET", "/plan"),

  /**
   * 执行清理。
   *
   * @param provider 提供方（空=全部）
   */
  clean: (provider?: string) =>
    request<unknown>("POST", `/clean${queryString({ provider })}`),

  /**
   * 可用捕获实现与运行状态。
   */
  captures: () => request<TravelCapture[]>("GET", "/captures"),

  /**
   * 运行中捕获的状态。
   */
  captureStatus: () => request<TravelCapture[]>("GET", "/captures/status"),
};
