/**
 * 自定义大屏 API —— /v2/user/layout 大屏字段读写 + 受限只读 SQL 查询 + 数据源选项。
 *
 * <p><b>为什么不用 core 的 getLayout/saveLayout</b>：那两个函数是 home 形状的
 * cache-aside（读取时会把 home 的 {@code layout} 字段写进 home 的缓存键），
 * 大屏复用会污染 home 的缓存。这里用 {@code @pages/datasource} 的请求客户端
 * 裸 GET/PUT {@code /v2/user/layout}，本地缓存走独立键。</p>
 *
 * <p><b>整行读改写</b>：PUT /v2/user/layout 是整行覆盖，保存大屏配置前必须先
 * GET 整行、仅替换 {@code bigscreen} 字段后整行写回，否则会把 home / 主题等
 * 其它字段抹掉。</p>
 *
 * @author CH
 * @since 4.0.0.53
 */
import { get, post, put, ApiError } from "@pages/datasource/src/api/request";
import { fetchDataSources } from "@pages/datasource/src/api";
import type { DataSourceOption } from "@pages/datasource/src/api";
import type { BigscreenBlockSource, BigscreenConfig } from "./types";

/** 用户布局端点（与 core 的 getConfig().url.layout 同一路径） */
const LAYOUT_URL = "/v2/user/layout";

/** 受限只读查询端点（datapool-starter）：入参只收数据源 id + SQL 文本，不收连接串（连接信息留在后端） */
const BLOCK_QUERY_URL = "/ms/datasource/block-query";

/** 用户布局行（后端 UserLayout；bigscreen 为大屏扩展字段） */
export type LayoutRow = Record<string, unknown>;

/** 受限只读查询结果（与数据源运行时 query 同构） */
export interface BlockQueryResult {
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
}

/** 判断是否为会话失效错误（调用方可据此中断自动保存等后续动作） */
export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ApiError && error.unauthorized;
}

// ==================== /v2/user/layout 大屏字段 ====================

/** 读取整行用户布局；网络失败返回 null（由调用方决定兜底），401 原样上抛 */
export async function fetchLayoutRow(): Promise<LayoutRow | null> {
  try {
    return await get<LayoutRow>(LAYOUT_URL);
  } catch (error) {
    if (isUnauthorizedError(error)) {
      throw error;
    }
    return null;
  }
}

/** 把布局行的 bigscreen 字段解析为配置（兼容 JSON 字符串与对象两种存储形态） */
export function parseBigscreenConfig(raw: unknown): BigscreenConfig | null {
  if (!raw) {
    return null;
  }
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Partial<BigscreenConfig>;
  if (!Array.isArray(candidate.blocks)) {
    return null;
  }
  return {
    version: typeof candidate.version === "number" ? candidate.version : 1,
    title: typeof candidate.title === "string" ? candidate.title : undefined,
    blocks: candidate.blocks,
  };
}

/** 读取当前用户的大屏配置；未保存过返回 null */
export async function loadBigscreenConfig(): Promise<BigscreenConfig | null> {
  const row = await fetchLayoutRow();
  if (!row) {
    return null;
  }
  return parseBigscreenConfig(row.bigscreen);
}

/**
 * 保存大屏配置（整行读改写：先 GET 整行，仅替换 bigscreen 字段后 PUT 整行）。
 *
 * <p>bigscreen 与 layout 字段同款以 JSON 字符串落库；读取侧两种形态都兼容。</p>
 */
export async function persistBigscreenConfig(config: BigscreenConfig): Promise<void> {
  const row = (await fetchLayoutRow()) ?? {};
  row.bigscreen = JSON.stringify(config);
  await put<LayoutRow>(LAYOUT_URL, row);
}

// ==================== 受限只读 SQL 查询 ====================

/**
 * 受限只读查询：后端按数据源 id 取注册表内的连接信息执行 SELECT/WITH 白名单语句，
 * 行数与超时由后端上限约束。查询失败（语法错误 / 超限 / 数据源不可用）直接抛错，
 * 由区块显示错误状态，不做任何兜底数据。
 */
export function queryBlockSql(datasourceId: string, sql: string): Promise<BlockQueryResult> {
  return post<BlockQueryResult>(BLOCK_QUERY_URL, { datasourceId, sql }, undefined, { timeoutMs: 30000 });
}

// ==================== URL 直取 ====================

/** 按区块数据源配置直取 URL（需对方允许跨域或同源代理；失败直接抛错） */
export async function fetchBlockUrl(source: BigscreenBlockSource): Promise<unknown> {
  const method = source.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  for (const [key, value] of Object.entries(source.headers ?? {})) {
    if (key && value !== undefined && value !== null) {
      headers[key] = String(value);
    }
  }
  const init: RequestInit = { method, headers };
  if (method === "POST") {
    headers["Content-Type"] = "application/json;charset=UTF-8";
    init.body = JSON.stringify(source.params ?? {});
  }
  const response = await fetch(source.url ?? "", init);
  if (!response.ok) {
    throw new Error(`请求失败（HTTP ${response.status}）`);
  }
  return response.json();
}

// ==================== 数据源选项（SQL 区块下拉） ====================

/** 已启用数据源下拉选项（value = 数据源 id 字符串） */
export async function fetchDatasourceOptions(): Promise<DataSourceOption[]> {
  const list = await fetchDataSources(false);
  return list
    .filter((item) => item.id !== undefined && item.status !== 0)
    .map((item) => ({ value: String(item.id), label: `${item.name}（${item.type}）` }));
}
