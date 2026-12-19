/**
 * 数据中台管理接口。
 *
 * 端点由 spring-support-datalake-starter 提供（`/v2/datalake/**`），走宿主统一
 * 接口鉴权（Bearer accessToken，无免鉴权白名单）。仅当宿主 datalake.enabled=true
 * 时控制器才装配；未启用时端点整体 404，调用方据 DatalakeError.status === 404
 * 呈现「数据中台未启用」空态。
 *
 * 路径为相对路径：dev 由 vite 的 `/v2` 代理转发到后端，生产同源直出，
 * 与 @pages/logger 的 `/v2/logger` 同款接法。
 *
 * 响应会经过统一 ReturnResult 信封，这里在传输层剥壳后返回业务数据。
 */
import { getRouter } from "@repo/core";
import { clearAllAuthData, getAccessToken } from "@repo/utils";
import type {
  DatalakeCollector,
  DatalakePipeline,
  DatalakePipelineDetail,
  DatalakeSink,
  DatalakeStage,
  DatalakeStats,
  DatalakeSubscriber,
  DeltaConfigRow,
  DeltaEventRow,
  DeltaOverview,
  DeltaPage,
  DeltaShardStat,
  DlCollectorSpec,
  DlMetricsHistory,
  DlService,
  DlSpiCatalog,
  DlSubscription,
} from "../types/datalake";

/** 数据中台接口基址 */
const BASE = "/v2/datalake";

/** 数据中台接口错误，携带 HTTP 状态供页面区分「未启用(404)」与业务失败 */
export class DatalakeError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "DatalakeError";
    this.status = status;
  }
}

/** 统一请求头：登录态交给框架，不在这里维护第二份令牌 */
function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/** 令牌失效时清态并回登录页，语义与宿主传输层一致 */
function handleSessionExpired(): void {
  const loginPath = "/login";
  const router = getRouter();
  clearAllAuthData();
  if (router.currentRoute.value.path !== loginPath) {
    void router.replace(loginPath);
  }
}

/**
 * 把非 2xx 响应转成可展示的错误。
 *
 * 后端参数/状态类错误返回 400 + `{error: "..."}`（见 DatalakeManageController）。
 *
 * @param response 响应
 * @return 错误对象
 */
async function toError(response: Response): Promise<DatalakeError> {
  const payload = (await response.json().catch(() => null)) as
    | { msg?: string; message?: string; error?: string }
    | null;
  const message = payload?.msg || payload?.message || payload?.error || `请求失败（HTTP ${response.status}）`;
  return new DatalakeError(message, response.status);
}

/** 统一响应信封（后端 ResponseAdvice 会把原始返回值再包一层） */
interface Envelope {
  code?: string | number;
  msg?: string;
  message?: string;
  data?: unknown;
  ok?: boolean;
  success?: boolean;
}

/** 成功业务码 */
const SUCCESS_CODES: unknown[] = ["00000", "200", 0, "0"];

/**
 * 剥掉统一响应信封，返回业务数据。
 *
 * 后端控制器虽然直接返回 List/Map，但 ResponseAdvice 会统一包成
 * `{code,msg,data,ok,success}`；前端不能假设拿到的是原始数组。
 *
 * @param value 响应体
 * @return 业务数据
 */
function unwrap(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const env = value as Envelope;
  const enveloped = env.code !== undefined || env.ok !== undefined || env.success !== undefined;
  if (!enveloped) {
    return value;
  }
  if (env.ok === false || env.success === false) {
    throw new DatalakeError(env.msg || env.message || "请求失败");
  }
  if (env.code !== undefined && !SUCCESS_CODES.includes(env.code)) {
    throw new DatalakeError(env.msg || env.message || "请求失败");
  }
  return env.data;
}

/**
 * 发送 JSON 请求（GET/POST/DELETE 统一入口），复用信封剥壳与错误处理。
 *
 * @param method HTTP 方法
 * @param path   相对路径（不含 BASE）
 * @param body   请求体（序列化为 JSON；GET/DELETE 不传）
 * @return 业务数据
 */
async function request<T>(method: string, path: string, body?: unknown, apiBase = "", extraHeaders?: Record<string, string>, pathBase = BASE): Promise<T> {
  const headers = { ...authHeaders(), ...(extraHeaders ?? {}) };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(apiBase.replace(/\/+$/, "") + pathBase + path, {
      method,
      headers,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new DatalakeError("无法连接后端服务，请确认已启动");
  }
  if (response.status === 401) {
    handleSessionExpired();
    throw new DatalakeError("请先登录", 401);
  }
  if (!response.ok) {
    throw await toError(response);
  }
  return unwrap(await response.json()) as T;
}

/** 嵌入宿主可明确指定其后端前缀；不改变独立数据中台的同源默认值。 */
export function createDatalakeApi(apiBase = "") {
  return {
    listPipelines: () => request<DatalakePipeline[]>("GET", "/pipelines", undefined, apiBase),
    getPipeline: (id: string) => request<DatalakePipelineDetail>("GET", `/pipelines/${encodeURIComponent(id)}`, undefined, apiBase),
    savePipeline: (id: string, dsl: string) => request<{ id: string }>("POST", "/pipelines", { id, dsl }, apiBase),
    deletePipeline: (id: string) => request<{ id: string; deleted: boolean }>("DELETE", `/pipelines/${encodeURIComponent(id)}`, undefined, apiBase),
    getStats: () => request<DatalakeStats>("GET", "/stats", undefined, apiBase),
    listSubscribers: () => request<DatalakeSubscriber[]>("GET", "/subscribers", undefined, apiBase),
    listSinks: () => request<DatalakeSink[]>("GET", "/sinks", undefined, apiBase),
    listStages: () => request<DatalakeStage[]>("GET", "/stages", undefined, apiBase),
    listCollectors: () => request<DatalakeCollector[]>("GET", "/collectors", undefined, apiBase),
    bindCollector: (protocol: string, source: string, pipelineId: string) =>
      request<{ protocol: string; source: string; pipelineId: string }>("POST", `/collectors/${encodeURIComponent(protocol)}/bindings`, { source, pipelineId }, apiBase),
    unbindCollector: (protocol: string, source: string) =>
      request<{ protocol: string; source: string }>("DELETE", `/collectors/${encodeURIComponent(protocol)}/bindings?source=${encodeURIComponent(source)}`, undefined, apiBase),
    refreshCollectors: () => request<{ count: number; protocols: string[] }>("POST", "/collectors/refresh", undefined, apiBase),
    createSubscriber: (body: { id: string; url: string; topics?: string[]; secret?: string; timeoutMillis?: number }) =>
      request<{ subscriberId: string; url: string; topics: string[] }>("POST", "/subscribers", body, apiBase),
    deleteSubscriber: (id: string) =>
      request<{ subscriberId: string; deleted: boolean }>("DELETE", `/subscribers/${encodeURIComponent(id)}`, undefined, apiBase),
    listServices: () => request<DlService[]>("GET", "/services", undefined, apiBase),
    saveService: (body: { id: string; name: string; pipelineId: string; collectors: DlCollectorSpec[]; enabled: boolean }) =>
      request<{ id: string; enabled: boolean; running: boolean; error?: string }>("POST", "/services", body, apiBase)
        .then((data) => {
          // 后端「保存并启动」失败时仍回 200 + data.error（如管线不存在、采集器启动失败），
          // 不转成异常会让界面提示「已保存并启动」而服务实际是停止态。
          if (data && typeof data === "object" && data.error) {
            throw new DatalakeError(String(data.error));
          }
          return data;
        }),
    deleteService: (id: string) =>
      request<{ id: string; deleted: boolean }>("DELETE", `/services/${encodeURIComponent(id)}`, undefined, apiBase),
    startService: (id: string) => request<Record<string, unknown>>("POST", `/services/${encodeURIComponent(id)}/start`, {}, apiBase),
    stopService: (id: string) => request<Record<string, unknown>>("POST", `/services/${encodeURIComponent(id)}/stop`, {}, apiBase),
    getSpi: (kind?: string) =>
      request<DlSpiCatalog>("GET", kind ? `/spi?kind=${encodeURIComponent(kind)}` : "/spi", undefined, apiBase),
    getMetrics: () =>
      request<{ at: number; services: DlService[] }>("GET", "/metrics", undefined, apiBase),
    /** 最近 N 分钟指标趋势（全域聚合采样点，总览页趋势图用） */
    metricsHistory: (minutes = 30) =>
      request<DlMetricsHistory>("GET", `/metrics/history?minutes=${encodeURIComponent(String(minutes))}`, undefined, apiBase),
    listSubscriptions: () => request<DlSubscription[]>("GET", "/subscriptions", undefined, apiBase),
    disableSubscriber: (id: string) =>
      request<{ subscriberId: string; enabled: boolean }>("POST", `/subscribers/${encodeURIComponent(id)}/disable`, {}, apiBase),
    enableSubscriber: (id: string) =>
      request<{ subscriberId: string; enabled: boolean }>("POST", `/subscribers/${encodeURIComponent(id)}/enable`, {}, apiBase),
    replaySubscriber: (id: string, from = 0, to?: number) =>
      request<{ subscriberId: string; offset: number; delivered?: number; from?: number; to?: number | null; error?: string }>(
        "POST", `/subscribers/${encodeURIComponent(id)}/replay`, to === undefined ? { from } : { from, to }, apiBase),
    /** 历史总览（分片粒度 + 最大位点 + 已建分片表） */
    deltaOverview: () => request<DeltaOverview>("GET", "/overview", undefined, "", undefined, "/v2/delta-history"),
    /** 时间旅行（按位点）：读 seq <= 指定值 */
    deltaAsOfSeq: (seq: number) => request<DeltaEventRow[]>("GET", `/as-of-seq/${seq}`, undefined, "", undefined, "/v2/delta-history"),
    /** 时间旅行（按位点，分页）：与全量同窗，后端截断分页 */
    deltaAsOfSeqPage: (seq: number, pageNum = 1, pageSize = 20) =>
      request<DeltaPage>("GET", `/as-of-seq/${encodeURIComponent(String(seq))}/page?pageNum=${pageNum}&pageSize=${pageSize}`, undefined, "", undefined, "/v2/delta-history"),
    /** 时间旅行（按时刻）：读受理时刻 <= 指定时刻 */
    deltaAsOfTime: (asOf: string) =>
      request<DeltaEventRow[]>("GET", `/as-of-time?asOf=${encodeURIComponent(asOf)}`, undefined, "", undefined, "/v2/delta-history"),
    /** 时间旅行（按时刻，分页）：与全量同窗，后端截断分页 */
    deltaAsOfTimePage: (asOf: string, pageNum = 1, pageSize = 20) =>
      request<DeltaPage>("GET", `/as-of-time/page?asOf=${encodeURIComponent(asOf)}&pageNum=${pageNum}&pageSize=${pageSize}`, undefined, "", undefined, "/v2/delta-history"),
    /** 区间读（时间窗与位点窗取交集） */
    deltaRange: (params: { from?: string; to?: string; seqFrom?: number; seqTo?: number }) => {
      const query = new URLSearchParams();
      if (params.from) query.set("from", params.from);
      if (params.to) query.set("to", params.to);
      if (params.seqFrom !== undefined) query.set("seqFrom", String(params.seqFrom));
      if (params.seqTo !== undefined) query.set("seqTo", String(params.seqTo));
      const suffix = query.toString() ? `?${query.toString()}` : "";
      return request<DeltaEventRow[]>("GET", `/range${suffix}`, undefined, "", undefined, "/v2/delta-history");
    },
    /** 分页区间读（管理台分页浏览） */
    deltaRangePage: (params: { from?: string; to?: string; seqFrom?: number; seqTo?: number; pageNum?: number; pageSize?: number }) => {
      const query = new URLSearchParams();
      if (params.from) query.set("from", params.from);
      if (params.to) query.set("to", params.to);
      if (params.seqFrom !== undefined) query.set("seqFrom", String(params.seqFrom));
      if (params.seqTo !== undefined) query.set("seqTo", String(params.seqTo));
      query.set("pageNum", String(params.pageNum ?? 1));
      query.set("pageSize", String(params.pageSize ?? 20));
      return request<DeltaPage>("GET", `/range-page?${query.toString()}`, undefined, "", undefined, "/v2/delta-history");
    },
    /** 分片盘点（行数与受理时刻跨度，只读） */
    deltaShards: () => request<DeltaShardStat[]>("GET", "/shards", undefined, "", undefined, "/v2/delta-history"),
    /** 区间导出（CSV 下载地址；带登录令牌走 fetch 取 blob） */
    deltaExportUrl: (params: { mode?: string; from?: string; to?: string; seqFrom?: number; seqTo?: number }) => {
      const query = new URLSearchParams();
      if (params.mode) query.set("mode", params.mode);
      if (params.from) query.set("from", params.from);
      if (params.to) query.set("to", params.to);
      if (params.seqFrom !== undefined) query.set("seqFrom", String(params.seqFrom));
      if (params.seqTo !== undefined) query.set("seqTo", String(params.seqTo));
      const suffix = query.toString() ? `?${query.toString()}` : "";
      return `/v2/delta-history/export${suffix}`;
    },
    /** 真实导出当前模式集合 CSV（带令牌取 blob 后由页面触发下载，不拼假地址） */
    deltaExportCsvBlob: async (params: { mode?: string; from?: string; to?: string; seqFrom?: number; seqTo?: number }) => {
      const url = `/v2/delta-history/export${(() => {
        const q = new URLSearchParams();
        if (params.mode) q.set("mode", params.mode);
        if (params.from) q.set("from", params.from);
        if (params.to) q.set("to", params.to);
        if (params.seqFrom !== undefined) q.set("seqFrom", String(params.seqFrom));
        if (params.seqTo !== undefined) q.set("seqTo", String(params.seqTo));
        const s = q.toString();
        return s ? `?${s}` : "";
      })()}`;
      const headers: Record<string, string> = { Accept: "text/csv" };
      const token = getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(url, { method: "GET", headers, credentials: "same-origin" });
      if (response.status === 401) {
        handleSessionExpired();
        throw new DatalakeError("请先登录", 401);
      }
      if (!response.ok) throw await toError(response);
      return response.blob();
    },
    /** 配置版本列表 */
    deltaConfigVersions: (bizKey: string) =>
      request<DeltaConfigRow[]>("GET", `/config/${encodeURIComponent(bizKey)}/versions`, undefined, "", undefined, "/v2/delta-history"),
    ingest: (source: string, payload: Record<string, unknown>, token?: string) =>
      request<Record<string, unknown>>("POST", `/ingest/${encodeURIComponent(source)}`, payload, apiBase, token ? { "X-Datalake-Token": token } : undefined),
  };
}

/** 全部管线（含 DSL 原文、审计时间与运行计数），按 id 升序 */
export const listPipelines = () => request<DatalakePipeline[]>("GET", "/pipelines");

/**
 * 单条管线详情。
 *
 * @param id 管线标识
 */
export const getPipeline = (id: string) =>
  request<DatalakePipelineDetail>("GET", `/pipelines/${encodeURIComponent(id)}`);

/**
 * 新建或更新管线：后端保存前会校验 DSL 可解析，失败返回 400 + 原因。
 *
 * @param id  管线唯一标识
 * @param dsl 管线 DSL 原文（JSON 字符串）
 */
export const savePipeline = (id: string, dsl: string) =>
  request<{ id: string }>("POST", "/pipelines", { id, dsl });

/**
 * 删除管线（后端同步清除数据库行与引擎编译缓存）。
 *
 * @param id 管线标识
 */
export const deletePipeline = (id: string) =>
  request<{ id: string; deleted: boolean }>("DELETE", `/pipelines/${encodeURIComponent(id)}`);

/** 运行统计快照（总吞吐、管线/订阅器/Sink 数量与单管线计数） */
export const getStats = () => request<DatalakeStats>("GET", "/stats");

/** 已登记订阅器清单 */
export const listSubscribers = () => request<DatalakeSubscriber[]>("GET", "/subscribers");

/** 已注册 Sink 清单（类型 + 是否带数据源） */
export const listSinks = () => request<DatalakeSink[]>("GET", "/sinks");

/** 可用处理段清单（filter/parser/cleaner/standardizer 的可选实现） */
export const listStages = () => request<DatalakeStage[]>("GET", "/stages");

/** 被动采集器清单（协议、运行态、源映射） */
export const listCollectors = () => request<DatalakeCollector[]>("GET", "/collectors");
