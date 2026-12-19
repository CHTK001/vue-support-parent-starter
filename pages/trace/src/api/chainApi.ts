/**
 * 链路追踪 API 客户端（鉴权走本包的 loggerHttp，与日志页同一套令牌/CSRF 链路）。
 *
 * <p>链路与日志来自宿主 logger 模块的真实聚合（`/v2/logger/**`）；
 * 服务图谱来自追踪门户端点（`/v2/trace/topology`），宿主未部署该端点时返回空列，
 * 页面按空态呈现，不伪造关系。</p>
 */

import { loggerHttp } from "./http";
import { fetchEvents as fetchLoggerEvents, type LoggerEvent } from "./logger";

/** 链路摘要行（后端 `GET /v2/logger/traces`）。 */
export interface TraceRow {
    traceId: string;
    traceProvider: string;
    count: number;
    errorCount: number;
    firstTs: number;
    lastTs: number;
    requestDurationMs?: number | null;
    apps?: string[] | Set<string>;
    instances?: string[] | Set<string>;
}

/** 日志事件（只取本页用到的字段）。 */
export interface TraceEvent {
    ts: number;
    app: string;
    instance: string;
    level: string;
    logger?: string;
    thread?: string;
    message?: string;
    traceId?: string;
    mdc?: Record<string, string> | null;
}

/** 分页结果。 */
export interface TraceEventPage {
    items: TraceEvent[];
    cursor: string;
}

/** Span 查询结果（后端 `GET /v2/logger/trace/spans`）。 */
export interface SpanResult {
    available: boolean;
    message: string;
    trace: TraceChain | null;
}

/** 链路（页面只依赖其中的展示字段）。 */
export interface TraceChain {
    traceId: string;
    serviceName?: string;
    endpoint?: string;
    durationMs?: number;
    startTime?: number;
    endTime?: number;
    error?: boolean;
    spanCount?: number;
    spans?: ChainSpan[];
}

/** 链路节点。 */
export interface ChainSpan {
    spanId?: string;
    parentSpanId?: string;
    name?: string;
    endpoint?: string;
    kind?: string;
    startTime?: number;
    endTime?: number;
    durationMs?: number;
    error?: boolean;
    peer?: string;
}

/** 服务图谱关系边（后端 `/v2/trace/topology`）。 */
export interface TraceEdge {
    from: string;
    to: string;
    calls: number;
    errors: number;
    avgCostMillis?: number | null;
    errorRate?: number;
}

/**
 * 首次请求可能正撞上浏览器的 428 挑战（解答需等 WASM 加密桥就绪），
 * 这类可重试错误按一次重放处理，其余错误照常抛出。
 */
async function retrying<T>(run: () => Promise<T>): Promise<T> {
    try {
        return await run();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/428|challenge|挑战/i.test(message)) {
            throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
        return run();
    }
}

/**
 * 链路查询后端要按 traceId 聚合日志事件（KV 倒序扫描），带 provider/errorOnly 过滤时
 * 实测 16~29 秒；默认 30 秒超时会被掐成 canceled，这里给足 120 秒。
 */
const TRACE_TIMEOUT_MS = 120000;

/** 链路列表。 */
export function fetchTraces(params: {
    app?: string;
    provider?: string;
    limit?: number;
    errorOnly?: boolean;
    start?: number;
    end?: number;
}): Promise<TraceRow[]> {
    const query = {
        app: params.app,
        provider: params.provider,
        limit: params.limit ?? 50,
        errorOnly: params.errorOnly ? "true" : undefined,
        start: params.start,
        end: params.end,
    };
    return retrying(() => loggerHttp.get<TraceRow[]>("/traces", query, undefined, false, TRACE_TIMEOUT_MS));
}

/** 链路节点。 */
export function fetchSpans(provider: string, traceId: string): Promise<SpanResult> {
    return loggerHttp.get<SpanResult>("/trace/spans", { provider: provider || "logger", traceId }, undefined, false, TRACE_TIMEOUT_MS);
}

/** 链路日志（按 traceId 过滤）。 */
export async function fetchEvents(params: {
    traceId?: string;
    app?: string;
    level?: string;
    keyword?: string;
    limit?: number;
    cursor?: string;
}): Promise<TraceEventPage> {
    const page = await fetchLoggerEvents({
        traceId: params.traceId,
        app: params.app,
        level: params.level ? [params.level] : undefined,
        keyword: params.keyword,
        limit: params.limit ?? 50,
        cursor: params.cursor,
    }, undefined, TRACE_TIMEOUT_MS);
    return { items: (page.items ?? []) as unknown as TraceEvent[], cursor: page.cursor ?? "" };
}

/** 服务链路图谱（来源 → 目标）。端点未部署时返回空列，页面按空态呈现。 */
export async function fetchGraph(limit = 1000): Promise<TraceEdge[]> {
    try {
        const edges = await loggerHttp.get<TraceEdge[]>("/topology", { limit }, undefined, true, 60000);
        return Array.isArray(edges) ? edges : [];
    } catch {
        return [];
    }
}

/** 时间戳格式化为本地时间（空值返回 -）。 */
export function formatTime(value?: number | null): string {
    if (!value) {
        return "-";
    }
    const date = new Date(value);
    const pad = (input: number): string => String(input).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
        + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 毫秒格式化为可读耗时。 */
export function formatDuration(value?: number | null): string {
    if (value === null || value === undefined) {
        return "-";
    }
    return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value} ms`;
}

/** 事件类型别名（供页面按需引用）。 */
export type { LoggerEvent };
