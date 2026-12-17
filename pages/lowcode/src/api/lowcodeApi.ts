/**
 * 低代码页面接口。
 *
 * 端点由 spring-support-lowcode-starter 提供（`/v2/lowcode/**`），走宿主统一鉴权；
 * 相对路径由 dev 的 `/v2` 代理转发，生产同源直出。响应经统一 ReturnResult 信封，
 * 这里在传输层剥壳，页面只拿业务数据。
 */
import { getRouter } from "@repo/core";
import { clearAllAuthData, getAccessToken } from "@repo/utils";
import type {
  LowcodePage,
  LowcodePagePage,
  LowcodePageStatus,
  LowcodePageType,
  LowcodePageVersion,
  LowcodeRenderResult,
  LowcodeRetention,
} from "../types";

/** 接口基址 */
const BASE = "/v2/lowcode";

/** 低代码接口错误 */
export class LowcodeError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "LowcodeError";
    this.status = status;
  }
}

/** 请求头：登录态由框架维护，不另存一份令牌 */
function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/** 令牌失效时清态回登录页 */
function handleSessionExpired(): void {
  const router = getRouter();
  clearAllAuthData();
  if (router.currentRoute.value.path !== "/login") {
    void router.replace("/login");
  }
}

/** 统一响应信封 */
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

/** 剥信封 */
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
    throw new LowcodeError(env.msg || env.message || "请求失败");
  }
  if (env.code !== undefined && !SUCCESS_CODES.includes(env.code)) {
    throw new LowcodeError(env.msg || env.message || "请求失败");
  }
  return env.data;
}

/** 非 2xx 转错误 */
async function toError(response: Response): Promise<LowcodeError> {
  const payload = (await response.json().catch(() => null)) as Envelope | null;
  const message = payload?.msg || payload?.message || `请求失败（HTTP ${response.status}）`;
  return new LowcodeError(message, response.status);
}

/** 通用请求 */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new LowcodeError("无法连接后端服务，请确认已启动");
  }
  if (response.status === 401) {
    handleSessionExpired();
    throw new LowcodeError("请先登录", 401);
  }
  if (!response.ok) {
    throw await toError(response);
  }
  return unwrap(await response.json()) as T;
}

/** 页面列表查询条件 */
export interface LowcodePageQuery {
  keyword?: string;
  type?: LowcodePageType | "";
  status?: LowcodePageStatus | "";
  page?: number;
  pageSize?: number;
}

/** 创建/更新请求体 */
export interface LowcodePagePayload {
  code?: string;
  name: string;
  type: LowcodePageType;
  schema: string;
}

/** 查询页面 */
export function listPages(query: LowcodePageQuery): Promise<LowcodePagePage> {
  const params = new URLSearchParams();
  if (query.keyword?.trim()) params.set("keyword", query.keyword.trim());
  if (query.type) params.set("type", query.type);
  if (query.status) params.set("status", query.status);
  params.set("page", String(query.page ?? 1));
  params.set("pageSize", String(query.pageSize ?? 20));
  return request<LowcodePagePage>("GET", `/pages?${params.toString()}`);
}

/** 页面详情 */
export function getPage(id: string): Promise<LowcodePage> {
  return request<LowcodePage>("GET", `/pages/${encodeURIComponent(id)}`);
}

/** 新建页面 */
export function createPage(payload: LowcodePagePayload): Promise<LowcodePage> {
  return request<LowcodePage>("POST", "/pages", payload);
}

/** 保存草稿 */
export function updatePage(id: string, payload: LowcodePagePayload): Promise<LowcodePage> {
  return request<LowcodePage>("PUT", `/pages/${encodeURIComponent(id)}`, payload);
}

/** 删除页面 */
export function deletePage(id: string): Promise<boolean> {
  return request<boolean>("DELETE", `/pages/${encodeURIComponent(id)}`);
}

/** 发布页面 */
export function publishPage(id: string): Promise<LowcodePage> {
  return request<LowcodePage>("POST", `/pages/${encodeURIComponent(id)}/publish`);
}

/** 下线页面 */
export function unpublishPage(id: string): Promise<LowcodePage> {
  return request<LowcodePage>("POST", `/pages/${encodeURIComponent(id)}/unpublish`);
}

/** 读取已发布快照 */
export function renderPage(id: string): Promise<LowcodeRenderResult> {
  return request<LowcodeRenderResult>("GET", `/pages/${encodeURIComponent(id)}/render`);
}

/** 按编码读取已发布快照 */
export function renderPageByCode(code: string): Promise<LowcodeRenderResult> {
  return request<LowcodeRenderResult>("GET", `/render/${encodeURIComponent(code)}`);
}

/** 发布历史（按版本号倒序） */
export function listVersions(id: string): Promise<LowcodePageVersion[]> {
  return request<LowcodePageVersion[]>("GET", `/pages/${encodeURIComponent(id)}/versions`);
}

/** 回滚到指定发布版本（只改草稿） */
export function rollbackPage(id: string, versionNo: number): Promise<LowcodePage> {
  return request<LowcodePage>("POST", `/pages/${encodeURIComponent(id)}/versions/${versionNo}/rollback`);
}

/** 快照保留策略 */
export function getRetention(): Promise<LowcodeRetention> {
  return request<LowcodeRetention>("GET", "/retention");
}
