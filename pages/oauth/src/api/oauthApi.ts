/**
 * OAuth 凭据中心 API 层。
 *
 * <p>业务由 {@code spring-api-support-common-account-starter} 提供，端点两套同构：</p>
 * <ul>
 *   <li><b>AppKey</b>：{@code /api/accounts/app-keys}（直接比对的访问密钥，另有 OAuth 客户端三字段）</li>
 *   <li><b>AK/SK</b>：{@code /api/accounts/ak-sk}（客户端签名请求的 HMAC 凭据，多 scopes 前缀白名单）</li>
 * </ul>
 *
 * <p>一次性明文（AppKey 的 {@code plainSecret} / AK/SK 的 {@code plainSk}）只在创建 / 轮换响应里出现一次，
 * 必须当场展示给用户；列表与详情接口永不回显。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */

import { http, unwrapResult } from "@repo/utils";

/** 后端原始 AppKey 行（字段名与 {@code SysAccountAppKey} 实体一致） */
export interface RawAppKey {
  appKeyId: string;
  name?: string | null;
  appKey?: string | null;
  owner?: string | null;
  status?: number | null;
  expireAt?: number | null;
  ipWhitelist?: string | null;
  remark?: string | null;
  scope?: string | null;
  grantTypes?: string | null;
  redirectUris?: string | null;
  /** 凭据类型：PROJECT 项目 key / AI 模型 key */
  purpose?: string | null;
  /** AI key 的模型网关地址（OpenAI 兼容） */
  baseUrl?: string | null;
  lastUsedAt?: number | null;
  callLimit?: number | null;
  callCount?: number | null;
  createdAt?: number | null;
  updatedAt?: number | null;
  /** 创建 / 轮换时回显一次的明文（其余场景恒 null） */
  plainSecret?: string | null;
}

/** 后端原始 AK/SK 行（字段名与 {@code SysAccountAkSk} 实体一致） */
export interface RawAkSk {
  akSkId: string;
  name?: string | null;
  ak?: string | null;
  sk?: string | null;
  owner?: string | null;
  status?: number | null;
  expireAt?: number | null;
  ipWhitelist?: string | null;
  /** IP 黑名单（逗号分隔，命中即拒绝，优先白名单） */
  ipBlacklist?: string | null;
  /** 每秒允许调用次数（0 = 不限速） */
  rateLimit?: number | null;
  /** API 前缀白名单（逗号分隔） */
  scopes?: string | null;
  remark?: string | null;
  lastUsedAt?: number | null;
  callLimit?: number | null;
  callCount?: number | null;
  createdAt?: number | null;
  updatedAt?: number | null;
  /** 创建 / 轮换时回显一次的明文 SK */
  plainSk?: string | null;
}

/** 创建 / 编辑共用载荷（后端 update 语义：null=不改，空串=清空） */
export interface CredentialPayload extends Record<string, unknown> {
  name: string;
  status: number;
  expireAt?: number | null;
  ipWhitelist?: string | null;
  ipBlacklist?: string | null;
  rateLimit?: number | null;
  remark?: string | null;
  /** 调用上限（0 = 不限制） */
  callLimit: number;
  /** AppKey 专属：OAuth 授权范围 */
  scope?: string | null;
  /** AppKey 专属：OAuth 授权类型 */
  grantTypes?: string | null;
  /** AppKey 专属：OAuth 回调地址 */
  redirectUris?: string | null;
  /** AppKey 专属：凭据类型（PROJECT 项目 key / AI 模型 key） */
  purpose?: "PROJECT" | "AI";
  /** AppKey 专属：AI key 的模型网关地址（OpenAI 兼容） */
  baseUrl?: string | null;
  /** AK/SK 专属：API 前缀白名单 */
  scopes?: string | null;
}

/** 前端统一凭据行（AppKey 与 AK/SK 归一后的视图模型） */
export interface CredentialRow {
  id: string;
  kind: "APPKEY" | "AKSK";
  name: string;
  /** 标识（AppKey 的 appKey / AK-SK 的 ak），可直接复制给调用方 */
  appKey: string;
  owner: string | null;
  status: 0 | 1;
  expireAt: number | null;
  ipWhitelist: string | null;
  ipBlacklist: string | null;
  rateLimit: number;
  remark: string | null;
  lastUsedAt: number | null;
  callLimit: number;
  callCount: number;
  createdAt: number | null;
  updatedAt: number | null;
  /** AppKey 专属：OAuth 三字段（逗号分隔原始串） */
  scope: string | null;
  grantTypes: string | null;
  redirectUris: string | null;
  /** 凭据类型：AI 模型 key 带 baseUrl；AK/SK 恒为 PROJECT */
  purpose: "PROJECT" | "AI";
  /** AI key 的模型网关地址（OpenAI 兼容） */
  baseUrl: string | null;
  /** AK/SK 专属：API 前缀白名单（逗号分隔原始串） */
  scopes: string | null;
}

export type CredentialKind = CredentialRow["kind"];

/** 后端字段 → 前端统一行 */
const fromAppKey = (row: RawAppKey): CredentialRow => ({
  id: row.appKeyId,
  kind: "APPKEY",
  name: row.name ?? "",
  appKey: row.appKey ?? "",
  owner: row.owner ?? null,
  status: (row.status ?? 1) === 1 ? 1 : 0,
  expireAt: row.expireAt ?? null,
  ipWhitelist: row.ipWhitelist ?? null,
  ipBlacklist: null,
  rateLimit: 0,
  remark: row.remark ?? null,
  lastUsedAt: row.lastUsedAt ?? null,
  callLimit: Number(row.callLimit ?? 0),
  callCount: Number(row.callCount ?? 0),
  createdAt: row.createdAt ?? null,
  updatedAt: row.updatedAt ?? null,
  scope: row.scope ?? null,
  grantTypes: row.grantTypes ?? null,
  redirectUris: row.redirectUris ?? null,
  purpose: row.purpose === "AI" ? "AI" : "PROJECT",
  baseUrl: row.baseUrl ?? null,
  scopes: null,
});

const fromAkSk = (row: RawAkSk): CredentialRow => ({
  id: row.akSkId,
  kind: "AKSK",
  name: row.name ?? "",
  appKey: row.ak ?? "",
  owner: row.owner ?? null,
  status: (row.status ?? 1) === 1 ? 1 : 0,
  expireAt: row.expireAt ?? null,
  ipWhitelist: row.ipWhitelist ?? null,
  ipBlacklist: row.ipBlacklist ?? null,
  rateLimit: Number(row.rateLimit ?? 0),
  remark: row.remark ?? null,
  lastUsedAt: row.lastUsedAt ?? null,
  callLimit: Number(row.callLimit ?? 0),
  callCount: Number(row.callCount ?? 0),
  createdAt: row.createdAt ?? null,
  updatedAt: row.updatedAt ?? null,
  scope: null,
  grantTypes: null,
  redirectUris: null,
  purpose: "PROJECT",
  baseUrl: null,
  scopes: row.scopes ?? null,
});

const unwrap = <T>(res: unknown): T => unwrapResult<T>(res);

const APP_KEY = "/api/accounts/app-keys";
const AK_SK = "/api/accounts/ak-sk";

/** AppKey 列表 */
export const listAppKeys = (keyword?: string) =>
  http()
    .get(APP_KEY)
    .query({ keyword })
    .then((r) => unwrap<RawAppKey[]>(r).map(fromAppKey));

/** 新建 AppKey（响应里带一次明文 plainSecret） */
export async function createAppKey(payload: CredentialPayload): Promise<{ row: CredentialRow; secret: string }> {
  const raw = unwrap<RawAppKey>(await http().post(APP_KEY).data(payload));
  return { row: fromAppKey(raw), secret: raw.plainSecret ?? "" };
}

/** 更新 AppKey 属性（名称 / 状态 / 过期 / 白名单 / OAuth 客户端字段 / 调用上限） */
export async function updateAppKey(id: string, payload: CredentialPayload): Promise<CredentialRow> {
  const raw = unwrap<RawAppKey>(await http().put(`${APP_KEY}/${id}`).data(payload));
  return fromAppKey(raw);
}

/** 轮换 AppKey 的 Secret（响应里带一次明文） */
export async function rotateAppKey(id: string): Promise<{ row: CredentialRow; secret: string }> {
  const raw = unwrap<RawAppKey>(await http().post(`${APP_KEY}/${id}/rotate`));
  return { row: fromAppKey(raw), secret: raw.plainSecret ?? "" };
}

/** 重置 AppKey 已用调用次数（额度用尽后的恢复入口，不清 Secret） */
export async function resetAppKeyCallCount(id: string): Promise<CredentialRow> {
  const raw = unwrap<RawAppKey>(await http().post(`${APP_KEY}/${id}/reset-call-count`));
  return fromAppKey(raw);
}

/** 删除 AppKey（逻辑删除） */
export const deleteAppKey = (id: string) =>
  http()
    .delete(`${APP_KEY}/${id}`)
    .then((r) => unwrap<boolean>(r));

/** AK/SK 列表 */
export const listAkSks = (keyword?: string) =>
  http()
    .get(AK_SK)
    .query({ keyword })
    .then((r) => unwrap<RawAkSk[]>(r).map(fromAkSk));

/** 新建 AK/SK（响应里带一次明文 plainSk） */
export async function createAkSk(payload: CredentialPayload): Promise<{ row: CredentialRow; secret: string }> {
  const raw = unwrap<RawAkSk>(await http().post(AK_SK).data(payload));
  return { row: fromAkSk(raw), secret: raw.plainSk ?? "" };
}

/** 更新 AK/SK 属性（名称 / 状态 / 过期 / 白名单 / API 前缀） */
export async function updateAkSk(id: string, payload: CredentialPayload): Promise<CredentialRow> {
  const raw = unwrap<RawAkSk>(await http().put(`${AK_SK}/${id}`).data(payload));
  return fromAkSk(raw);
}

/** 轮换 AK/SK 的 SK（响应里带一次明文） */
export async function rotateAkSk(id: string): Promise<{ row: CredentialRow; secret: string }> {
  const raw = unwrap<RawAkSk>(await http().post(`${AK_SK}/${id}/rotate`));
  return { row: fromAkSk(raw), secret: raw.plainSk ?? "" };
}

/** 重置 AK/SK 已用调用次数 */
export async function resetAkSkCallCount(id: string): Promise<CredentialRow> {
  const raw = unwrap<RawAkSk>(await http().post(`${AK_SK}/${id}/reset-call-count`));
  return fromAkSk(raw);
}

/** 删除 AK/SK（逻辑删除） */
export const deleteAkSk = (id: string) =>
  http()
    .delete(`${AK_SK}/${id}`)
    .then((r) => unwrap<boolean>(r));

/**
 * 服务端策略（{@code /oauth/admin/**}，OauthAdminAuthFilter fail-closed 保护）。
 *
 * <p>未配置管理令牌时后端回 401「管理控制台未配置访问令牌」——此时必须显式降级显示真实错误，
 * 不得伪造开关状态，也不得把 401 说成「已关闭」。管理端一律走原生 fetch，不经全局
 * {@code httpCrypto} 拦截器（否则任意 401 会被当成会话失效踢回登录页）。</p>
 */
export interface OAuthAdminStatus {
  tokenTtlSeconds?: number;
  rateLimitPerMinute?: number;
  [key: string]: unknown;
}

/** 管理令牌随 {@code X-OAuth-Admin-Token} 头传递 */
export async function adminRequest<T>(path: string, token: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", "X-OAuth-Admin-Token": token };
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(`/oauth/admin${path}`, {
    method: init?.method ?? "GET",
    headers,
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try {
      const j = JSON.parse(text) as { msg?: string; error?: string };
      msg = j.msg || j.error || msg;
    } catch {
      if (text) msg = text.slice(0, 120);
    }
    throw new Error(msg);
  }
  return JSON.parse(text) as T;
}
