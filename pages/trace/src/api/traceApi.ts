/**
 * 链路追踪 API 客户端。
 *
 * 全部走宿主同源 `/v2/logger/**`（monitor 后端真实端点），不内置任何示例数据。
 */

/** 链路摘要行（后端 `GET /v2/logger/traces` 的 Map 结构）。 */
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

/** 日志事件（后端 `GET /v2/logger/events` 的条目，只取本页用到的字段）。 */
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

/** 链路（OtnlTrace 形状，页面只依赖其中的展示字段）。 */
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

/** 统一响应信封。 */
interface Envelope<T> {
    code?: string;
    success?: boolean;
    message?: string;
    data: T;
}

/** 解包后端 ReturnResult（`success` 字段可能缺省）。 */
function unwrap<T>(payload: Envelope<T>): T {
    if (payload && (payload.success === false || (payload.code && payload.code !== "00000" && payload.code !== "200"))) {
        throw new Error(payload.message || `接口返回失败：${payload.code}`);
    }
    return payload ? payload.data : (undefined as unknown as T);
}

/** 请求同源 JSON。 */
async function getJson<T>(url: string): Promise<T> {
    const response = await fetch(url, { credentials: "include", headers: { Accept: "application/json" } });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}：${url}`);
    }
    return unwrap<T>((await response.json()) as Envelope<T>);
}

/** 应用列表（用于筛选下拉）。 */
export function fetchApps(): Promise<Array<Record<string, unknown>>> {
    return getJson<Array<Record<string, unknown>>>("/v2/logger/apps");
}

/** 链路列表。 */
export function fetchTraces(params: {
    app?: string;
    provider?: string;
    limit?: number;
    errorOnly?: boolean;
    start?: number;
    end?: number;
}): Promise<TraceRow[]> {
    const search = new URLSearchParams();
    if (params.app) {
        search.set("app", params.app);
    }
    if (params.provider) {
        search.set("provider", params.provider);
    }
    search.set("limit", String(params.limit ?? 50));
    if (params.errorOnly) {
        search.set("errorOnly", "true");
    }
    if (params.start) {
        search.set("start", String(params.start));
    }
    if (params.end) {
        search.set("end", String(params.end));
    }
    return getJson<TraceRow[]>(`/v2/logger/traces?${search.toString()}`);
}

/** 链路节点。 */
export function fetchSpans(provider: string, traceId: string): Promise<SpanResult> {
    const search = new URLSearchParams({ provider: provider || "logger", traceId });
    return getJson<SpanResult>(`/v2/logger/trace/spans?${search.toString()}`);
}

/** 链路日志（按 traceId 过滤）。 */
export function fetchEvents(params: {
    traceId?: string;
    app?: string;
    level?: string;
    keyword?: string;
    limit?: number;
    cursor?: string;
}): Promise<TraceEventPage> {
    const search = new URLSearchParams();
    if (params.traceId) {
        search.set("traceId", params.traceId);
    }
    if (params.app) {
        search.set("app", params.app);
    }
    if (params.level) {
        search.set("level", params.level);
    }
    if (params.keyword) {
        search.set("keyword", params.keyword);
    }
    if (params.cursor) {
        search.set("cursor", params.cursor);
    }
    search.set("limit", String(params.limit ?? 50));
    return getJson<TraceEventPage>(`/v2/logger/events?${search.toString()}`);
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
