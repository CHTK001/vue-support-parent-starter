/**
 * /v2/logger 后端契约封装。
 *
 * 契约（后端由 spring-support-logger-starter 提供，部署在 194 monitor 8082）：
 *   GET    /apps     应用/实例清单（app、instance、lastSeen、eventCount、errorCount）
 *   GET    /events   cursor 分页日志查询（level 可逗号多值；返回 { items, cursor }，cursor 空 = 没有更多）
 *   GET    /traces   链路追踪摘要（按 traceId 聚合：条数/错误数/起止/耗时/涉及应用实例）
 *   GET    /stats    统计（byLevel 级别分布、eps 吞吐趋势、topLoggers 榜单）
 *   GET    /stream   原生 EventSource 实时流（event: "log" / "heartbeat"，可带 app/level 等服务端过滤）
 *   GET    /stats/stream 统计完整快照 SSE（event: "stats" / "stats-error" / "heartbeat"，按筛选条件共享服务端快照）
 *   DELETE /events   清除日志事件（可带 app / level 过滤）
 *   POST   /ingest   浏览器/JS 日志推送入口（配合 GET /sdk.js 的零依赖 SDK）
 *   GET    /trace/blocked   管理员查看仍处于封锁期的 SDK 身份
 *   POST   /trace/unblock   管理员按应用或用户解除封锁
 *   GET    /trace/providers 当前已安装的链路 SPI 实现名（可选依赖，缺失时为空）
 *   GET    /trace/spans     按所选 SPI 查询后端真实 Span（可选依赖，缺失时降级）
 *   GET/POST /trace/diagnostics 管理员受限方法诊断实现名 / 结构化诊断请求（可选依赖）
 *
 * 信封 { code, message, data }，code === 0 成功（解包见 ./http.ts）。
 */
import { loggerHttp, withLoggerToken } from "./http";

export type LogLevel = string;

export interface LoggerEvent {
  /** 后端事件可能携带未声明的扩展字段；已知字段类型以声明为准 */
  [key: string]: unknown;
  ts: string | number;
  app?: string;
  instance?: string;
  level?: LogLevel;
  thread?: string;
  logger?: string;
  message?: string;
  stacktrace?: string;
  /** 普通事件可带 traceId；SDK ingest 会忽略客户端提交的值，生命周期 trace 由服务端签发。 */
  traceId?: string;
  /** SkyWalking 的真实关联标识，与 Logger traceId 分开保存。 */
  skywalkingTraceId?: string;
  skywalkingSegmentId?: string;
  skywalkingSpanId?: string | number;
  /** OpenTelemetry 的 32 位小写 hex traceId，与 Logger / SkyWalking 标识分开保存。 */
  otelTraceId?: string;
  /** OpenTelemetry 的 16 位小写 hex spanId。 */
  otelSpanId?: string;
  mdc?: Record<string, unknown> | null;
}

export interface LoggerAppInfo {
  /** 后端实例行可能携带未声明的扩展字段；已知字段类型以声明为准 */
  [key: string]: unknown;
  app?: string;
  instance?: string;
  lastSeen?: string | number;
  eventCount?: number;
  errorCount?: number;
}

export interface LoggerEventsPage {
  items?: LoggerEvent[];
  /** 下一页游标：空串 / 缺省 = 没有更多 */
  cursor?: string;
}

export interface LoggerTraceCoverage {
  total?: number;
  traced?: number;
  opentelemetry?: number;
  skywalking?: number;
  logger?: number;
  /** traced / total，0~1 */
  ratio?: number;
}

export interface LoggerStats {
  total?: number;
  byLevel?: Record<string, number>;
  /** 吞吐趋势：兼容 [{ts,count}] 与纯数字数组两种形态 */
  eps?: Array<{ ts?: string | number; count: number } | number>;
  topLoggers?: Array<{ logger?: string; count: number }>;
  /** 链路覆盖率（后端 statsWithTraceCoverage）；旧后端无此字段时前端不展示 */
  traceCoverage?: LoggerTraceCoverage;
}

export interface StatsStreamHandlers {
  app?: string;
  instance?: string;
  onSnapshot: (stats: LoggerStats) => void;
  onStatsError?: (message: string) => void;
  onOpen?: () => void;
  onHeartbeat?: () => void;
  onError?: () => void;
}

/** 链路追踪摘要行（GET /traces，按 traceId 聚合） */
export interface LoggerTraceSummary {
  traceId?: string;
  /** 链路来源：opentelemetry（APM traceId）或 logger（Logger 请求 traceId） */
  traceProvider?: "opentelemetry" | "logger" | string;
  /** 该链路的事件条数 */
  count?: number;
  /** 其中 ERROR 级别条数 */
  errorCount?: number;
  /** 起始时间（毫秒） */
  firstTs?: number;
  /** 结束时间（毫秒） */
  lastTs?: number;
  /** 浏览器阶段事件提供请求耗时；旧事件无该字段时回退 lastTs - firstTs（毫秒） */
  durationMs?: number;
  /** 涉及的应用列表 */
  apps?: string[];
  /** 涉及的实例列表 */
  instances?: string[];
}

/** 当前仍被持久化频控封锁的用户 / 应用 / 业务类别。 */
export interface LoggerBlockedEntry {
  userId?: string;
  app?: string;
  category?: "trace" | "ingest" | string;
  blockedUntil?: number | string;
}

/** 级别展示顺序（配色见 styles/tokens.css 的 --log-level-*） */
export const LOG_LEVELS: string[] = ["ERROR", "WARN", "INFO", "DEBUG", "TRACE"];

/** 级别归一化：后端可能给小写；未知级别原样保留大写，空值回退 INFO */
export function normLevel(level?: string): string {
  const lv = (level ?? "").toUpperCase();
  return lv || "INFO";
}

export interface FetchEventsParams {
  cursor?: string;
  limit?: number;
  app?: string;
  /** 实例过滤 */
  instance?: string;
  level?: string[];
  keyword?: string;
  /** 链路追踪标识过滤 */
  traceId?: string;
  /** 精确 Logger 名过滤（与 keyword 子串匹配区分；后端参数名 logger） */
  logger?: string;
  /** 只要带有效链路标识的事件；后端参数 hasTrace */
  hasTrace?: boolean;
  startTs?: string | number;
  endTs?: string | number;
}

export function fetchApps(signal?: AbortSignal): Promise<LoggerAppInfo[]> {
  return loggerHttp.get<LoggerAppInfo[]>("/apps", undefined, signal);
}

export function fetchEvents(params: FetchEventsParams, signal?: AbortSignal, timeoutMs?: number): Promise<LoggerEventsPage> {
  const { level, startTs, endTs, ...rest } = params;
  return loggerHttp.get<LoggerEventsPage>("/events", {
    ...rest,
    level: level && level.length > 0 ? level.join(",") : undefined,
    // 后端 /events 的时间窗参数名是 start / end（毫秒，见 LoggerController#events）；
    // 前端内部字段沿用 startTs / endTs 命名，仅在发请求时改名映射
    //（URL 同步用的键仍是 startTs / endTs，与后端参数名解耦）。
    start: startTs === undefined ? undefined : Number(startTs),
    end: endTs === undefined ? undefined : Number(endTs),
  }, signal, false, timeoutMs);
}

/**
 * 统计概览：后端支持按应用 / 实例过滤（空为全部）。
 */
export function fetchStats(app?: string, instance?: string): Promise<LoggerStats> {
  return loggerHttp.get<LoggerStats>("/stats", { app: app || undefined, instance: instance || undefined });
}

/**
 * 打开统计完整快照流；快照由服务端按 app/instance 共享计算，不以日志条数在前端累加。
 */
export function openStatsStream(handlers: StatsStreamHandlers): () => void {
  const search = new URLSearchParams();
  if (handlers.app) search.set("app", handlers.app);
  if (handlers.instance) search.set("instance", handlers.instance);
  const source = new EventSource(withLoggerToken(`/v2/logger/stats/stream?${search.toString()}`));
  source.addEventListener("open", () => handlers.onOpen?.());
  source.addEventListener("heartbeat", () => handlers.onHeartbeat?.());
  source.addEventListener("stats", (event) => {
    try {
      handlers.onSnapshot(JSON.parse((event as MessageEvent<string>).data) as LoggerStats);
    } catch {
      // 单帧坏数据直接忽略，不打断自动重连
    }
  });
  source.addEventListener("stats-error", (event) => {
    handlers.onStatsError?.((event as MessageEvent<string>).data || "统计快照暂不可用");
  });
  source.addEventListener("error", () => handlers.onError?.());
  return () => source.close();
}

export interface FetchTracesParams {
  app?: string;
  limit?: number;
  /** 链路来源：opentelemetry / skywalking / logger */
  provider?: string;
  /** 只保留含错误的链路 */
  errorOnly?: boolean;
  startTs?: string | number;
  endTs?: string | number;
}

/**
 * 链路追踪摘要：按 traceId 聚合近期事件（最近发生的排前）。
 *
 * @param app     应用过滤（兼容旧签名：字符串）
 * @param limit   返回条数上限（1~200，默认 50）
 * @param signal  取消信号
 * @param options 扩展过滤（provider/errorOnly/时间窗）；旧后端不认多余参数时由服务端忽略
 */
export function fetchTraces(
  app?: string,
  limit = 50,
  signal?: AbortSignal,
  options?: Omit<FetchTracesParams, "app" | "limit">,
): Promise<LoggerTraceSummary[]> {
  return loggerHttp.get<LoggerTraceSummary[]>("/traces", {
    app: app || undefined,
    limit,
    provider: options?.provider || undefined,
    errorOnly: options?.errorOnly ? true : undefined,
    start: options?.startTs === undefined ? undefined : Number(options.startTs),
    end: options?.endTs === undefined ? undefined : Number(options.endTs),
  }, signal);
}

export function fetchBlockedTraces(signal?: AbortSignal): Promise<LoggerBlockedEntry[]> {
  return loggerHttp.get<LoggerBlockedEntry[]>("/trace/blocked", undefined, signal);
}

export function unblockTrace(scope: "app" | "user", value: string, signal?: AbortSignal): Promise<number> {
  return loggerHttp.post<number>("/trace/unblock", { scope, value }, signal);
}

/**
 * 通过宿主认证 / codec 传输桥提交浏览器日志；Authorization 由 tokenProvider 注入，
 * x-logger-app 仍必须由调用方明确提供，避免把应用身份混入用户令牌。
 */
export function ingestLoggerEvents(
  app: string,
  events: LoggerEvent[],
  signal?: AbortSignal,
  ingestToken?: string,
): Promise<number> {
  const headers: Record<string, string> = { "x-logger-app": app };
  if (ingestToken) headers["x-logger-token"] = ingestToken;
  return loggerHttp.post<number>("/ingest", { events }, signal, headers);
}

export function clearEvents(params?: { app?: string; instance?: string; level?: string[] }): Promise<unknown> {
  const { level, ...rest } = params ?? {};
  return loggerHttp.del<unknown>("/events", {
    ...rest,
    level: level && level.length > 0 ? level.join(",") : undefined,
  });
}

export interface LogStreamHandlers {
  app?: string;
  /** 实例过滤（服务端过滤） */
  instance?: string;
  level?: string[];
  /** 关键字过滤（服务端过滤，对消息 / logger 匹配） */
  keyword?: string;
  /** 链路追踪标识过滤（服务端过滤，与 /events 同口径） */
  traceId?: string;
  onEvent: (event: LoggerEvent) => void;
  onHeartbeat?: () => void;
  onOpen?: () => void;
  onError?: () => void;
}

/**
 * 打开实时日志流（原生 EventSource，浏览器断线自动重连，无需手工重试逻辑）。
 * 返回关闭函数：组件卸载 / 暂停时调用。
 */
export function openLogStream(handlers: LogStreamHandlers): () => void {
  const search = new URLSearchParams();
  if (handlers.app) search.set("app", handlers.app);
  if (handlers.instance) search.set("instance", handlers.instance);
  if (handlers.level && handlers.level.length > 0) search.set("level", handlers.level.join(","));
  if (handlers.keyword) search.set("keyword", handlers.keyword);
  if (handlers.traceId) search.set("traceId", handlers.traceId);
  // SSE 的 EventSource 带不了自定义请求头：令牌由 withLoggerToken 拼到查询参数
  // （宿主注入 tokenProvider 时生效；独立运行无令牌则与旧版一致）。
  const source = new EventSource(withLoggerToken(`/v2/logger/stream${search.size > 0 ? `?${search.toString()}` : ""}`));
  source.addEventListener("open", () => handlers.onOpen?.());
  source.addEventListener("heartbeat", () => handlers.onHeartbeat?.());
  source.addEventListener("log", (event) => {
    try {
      handlers.onEvent(JSON.parse((event as MessageEvent<string>).data) as LoggerEvent);
    } catch {
      // 单帧坏数据直接忽略，不打断流
    }
  });
  source.addEventListener("error", () => handlers.onError?.());
  return () => source.close();
}
