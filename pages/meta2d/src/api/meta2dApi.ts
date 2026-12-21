/**
 * Meta2D 组态 API。
 *
 * <p>全部打真实后端 {@code /v2/meta2d/**}（{@code spring-api-support-common-meta2d-starter}），
 * 不内置 mock；未装配或数据为空时按真实空态/失败态展示。</p>
 *
 * <p>用 {@code createModuleHttp} 复用框架注入的 axios（保留加密/签名/401/重试拦截器），
 * 返回的 {@code ReturnResult} 由 {@code unwrapResult} 解包到业务负载。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { createModuleHttp } from "@repo/core";
import { unwrapResult } from "@repo/utils";
import type {
  Meta2dBinding,
  Meta2dDatasource,
  Meta2dPageResult,
  Meta2dProject,
  Meta2dProjectSaveRequest,
  Meta2dRpcResult,
  Meta2dTelemetryPoint,
} from "./types";

/**
 * 模块 Http 客户端（懒创建）。
 *
 * <p>本包可能在 {@code createApp()} 注入全局 http 之前被静态导入，
 * 因此延迟到首次调用时创建；baseUrl 由宿主 {@code http.baseUrl} 决定
 * （{@code /v2/meta2d} 与平台其它业务同走主后端，无需独立模块前缀）。</p>
 */
let httpClient: ReturnType<typeof createModuleHttp> | undefined;
const http = new Proxy({} as ReturnType<typeof createModuleHttp>, {
  get(_target, prop) {
    httpClient ??= createModuleHttp("meta2d");
    const value = Reflect.get(httpClient as object, prop);
    return typeof value === "function" ? value.bind(httpClient) : value;
  },
});

/** 解包业务负载 */
const unwrap = <T>(res: unknown): T => unwrapResult<T>(res);

/**
 * 发起请求并解包。
 *
 * <p>链式 {@code ChainableRequest} 是 thenable（`then` 返回的是 Promise），
 * 但类型上不是 Promise，直接 `await` 会报 TS2739；统一在这里 `Promise.resolve` 收口。</p>
 *
 * @param request 链式请求
 * @returns 业务负载
 */
async function call<T>(request: PromiseLike<unknown>): Promise<T> {
  return unwrap<T>(await Promise.resolve(request));
}

/** 画布工程分页查询参数 */
export interface Meta2dProjectPageQuery {
  /** 页码 */
  pageNo?: number;
  /** 每页条数 */
  pageSize?: number;
  /** 名称关键字 */
  keyword?: string;
  /** 分类 */
  category?: string;
  /** 状态 */
  status?: number;
}

/** 数据源分页查询参数 */
export interface Meta2dDatasourcePageQuery {
  /** 页码 */
  pageNo?: number;
  /** 每页条数 */
  pageSize?: number;
  /** 名称关键字 */
  keyword?: string;
  /** 类型 */
  type?: string;
}

/* ==================== 画布工程 ==================== */

/** 分页查询画布工程 */
export function pageProjects(query: Meta2dProjectPageQuery): Promise<Meta2dPageResult<Meta2dProject>> {
  return call<Meta2dPageResult<Meta2dProject>>(
    http.get("/projects/page").query(query as unknown as Record<string, unknown>),
  );
}

/** 查询画布工程详情（含画布 JSON） */
export function getProject(projectId: string): Promise<Meta2dProject> {
  return call<Meta2dProject>(http.get(`/projects/${projectId}`));
}

/** 保存画布工程 */
export function saveProject(payload: Meta2dProjectSaveRequest): Promise<Meta2dProject> {
  return call<Meta2dProject>(http.post("/projects").data(payload as unknown as Record<string, unknown>));
}

/** 发布画布工程 */
export function publishProject(projectId: string): Promise<Meta2dProject> {
  return call<Meta2dProject>(http.post(`/projects/${projectId}/publish`));
}

/** 删除画布工程 */
export function removeProject(projectId: string): Promise<boolean> {
  return call<boolean>(http.delete(`/projects/${projectId}`));
}

/** 查询图元绑定 */
export function listBindings(projectId: string): Promise<Meta2dBinding[]> {
  return call<Meta2dBinding[]>(http.get(`/projects/${projectId}/bindings`));
}

/** 全量保存图元绑定 */
export function replaceBindings(projectId: string, bindings: Meta2dBinding[]): Promise<number> {
  return call<number>(
    http.put(`/projects/${projectId}/bindings`).data(bindings as unknown as Record<string, unknown>[]),
  );
}

/* ==================== 数据源台账 ==================== */

/** 分页查询数据源 */
export function pageDatasources(query: Meta2dDatasourcePageQuery): Promise<Meta2dPageResult<Meta2dDatasource>> {
  return call<Meta2dPageResult<Meta2dDatasource>>(
    http.get("/datasources/page").query(query as unknown as Record<string, unknown>),
  );
}

/** 查询可用数据源（启用态，画布选择下拉） */
export function datasourceOptions(): Promise<Meta2dDatasource[]> {
  return call<Meta2dDatasource[]>(http.get("/datasources/options"));
}

/** 查询数据源类型目录 */
export function datasourceTypes(): Promise<string[]> {
  return call<string[]>(http.get("/datasources/types"));
}

/** 查询数据源详情 */
export function getDatasource(datasourceId: string): Promise<Meta2dDatasource> {
  return call<Meta2dDatasource>(http.get(`/datasources/${datasourceId}`));
}

/** 保存数据源 */
export function saveDatasource(payload: Meta2dDatasource): Promise<Meta2dDatasource> {
  return call<Meta2dDatasource>(http.post("/datasources").data(payload as unknown as Record<string, unknown>));
}

/** 删除数据源 */
export function removeDatasource(datasourceId: string): Promise<boolean> {
  return call<boolean>(http.delete(`/datasources/${datasourceId}`));
}

/* ==================== 数据面 ==================== */

/** 读取最新遥测 */
export function fetchTelemetry(datasourceId: string): Promise<Meta2dTelemetryPoint[]> {
  return call<Meta2dTelemetryPoint[]>(http.get(`/datasources/${datasourceId}/telemetry`));
}

/**
 * 下发控制命令。
 *
 * @param datasourceId 数据源 ID
 * @param method       RPC 方法名
 * @param params       参数对象
 * @returns 下发结果（success=false 时 message 为可读原因）
 */
export function sendRpc(datasourceId: string, method: string, params: unknown): Promise<Meta2dRpcResult> {
  return call<Meta2dRpcResult>(
    http.post(`/datasources/${datasourceId}/rpc`).query({ method }).data((params ?? {}) as Record<string, unknown>),
  );
}

/** 组态 API 聚合导出（页面可 `import { meta2dApi }` 一处取用） */
export const meta2dApi = {
  pageProjects,
  getProject,
  saveProject,
  publishProject,
  removeProject,
  listBindings,
  replaceBindings,
  pageDatasources,
  datasourceOptions,
  datasourceTypes,
  getDatasource,
  saveDatasource,
  removeDatasource,
  fetchTelemetry,
  sendRpc,
};

export default meta2dApi;
