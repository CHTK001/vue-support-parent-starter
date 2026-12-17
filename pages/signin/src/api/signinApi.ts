/**
 * Sign-in API (@pages/signin)
 *
 * All calls go through http(), URL pattern: /signin/{action}
 */
import { http } from "@repo/utils";
import type {
  ApiResult,
  PageResult,
  SignInConfigAuditPage,
  SignInDay,
  SignInLevelConfig,
  SignInLevelState,
  SignInPointsPage,
  SignInPointsRule,
  SignInPointsRuleUpdate,
  SignInRankItem,
  SignInResult,
  SignInStats,
  TodayStatus,
  UserSignInSummary,
} from "./types";

const B = "/signin";

/**
 * 提交体转换：http().data() 要求可序列化对象，业务接口类型没有索引签名，
 * 这里做一次显式转换，不改接口定义。
 */
const body = (payload: object): Record<string, unknown> => payload as unknown as Record<string, unknown>;

/* ================== User side ================== */

/** Perform daily sign-in */
export function doSignIn(userId: number | string) {
  return http()
    .post(`${B}/do`)
    .query({ userId })
    .then<ApiResult<SignInResult>>((r) => r.data);
}

/** Check if already signed today */
export function checkToday(userId: number | string) {
  return http()
    .get(`${B}/today/${userId}`)
    .then<ApiResult<TodayStatus>>((r) => r.data);
}

/** Get monthly calendar */
export function getCalendar(userId: number | string, yearMonth?: string) {
  const q = http().get(`${B}/calendar/${userId}`);
  if (yearMonth) q.query({ yearMonth });
  return q.then<ApiResult<SignInDay[]>>((r) => r.data);
}

/** Get sign-in stats */
export function getStats(userId: number | string) {
  return http()
    .get(`${B}/stats/${userId}`)
    .then<ApiResult<SignInStats>>((r) => r.data);
}

/** Get current level & XP state (XP = cumulative sign-in points) */
export function getLevelState(userId: number | string) {
  return http()
    .get(`${B}/level/${userId}`)
    .then<ApiResult<SignInLevelState>>((r) => r.data);
}

/** Get period ranking (7 or 30 days) */
export function getRank(period: 7 | 30 = 7, limit = 20) {
  return http()
    .get(`${B}/rank`)
    .query({ period, limit })
    .then<ApiResult<SignInRankItem[]>>((r) => r.data);
}

/** Get paged points ledger for a user */
export function getPointsPage(userId: number | string, page = 1, pageSize = 20) {
  return http()
    .get(`${B}/points-page/${userId}`)
    .query({ page, pageSize })
    .then<ApiResult<SignInPointsPage>>((r) => r.data);
}

/* ================== Admin ================== */

/** Get user sign-in summary page (admin) */
export function pageUserSummary(params: { page?: number; pageSize?: number }) {
  return http()
    .get(`${B}/users/page`)
    .query(params as Record<string, unknown>)
    .then<ApiResult<PageResult<UserSignInSummary>>>((r) => r.data);
}

/** Get level configuration (admin) */
export function getLevelConfig() {
  return http()
    .get(`${B}/level-config`)
    .then<ApiResult<SignInLevelConfig>>((r) => r.data);
}

/** Save level configuration (admin) */
export function saveLevelConfig(payload: SignInLevelConfig) {
  return http()
    .put(`${B}/level-config`)
    .data(body(payload))
    .then<ApiResult<SignInLevelConfig>>((r) => r.data);
}

/** Get sign-in points rules (admin) */
export function getPointsRules() {
  return http()
    .get(`${B}/points-rules`)
    .then<ApiResult<SignInPointsRule[]>>((r) => r.data);
}

/** Update one sign-in points rule (admin) */
export function updatePointsRule(id: number, payload: SignInPointsRuleUpdate) {
  return http()
    .put(`${B}/points-rules/${id}`)
    .data(body(payload))
    .then<ApiResult<SignInPointsRule>>((r) => r.data);
}

/** Get config audit page (admin) */
export function pageConfigAudit(params: { action?: string; page?: number; pageSize?: number } = {}) {
  return http()
    .get(`${B}/config-audit/page`)
    .query(params as Record<string, unknown>)
    .then<ApiResult<SignInConfigAuditPage>>((r) => r.data);
}

/**
 * 回滚到某条审计记录（需要后端提供 `POST /signin/config-audit/{id}/rollback`）。
 *
 * <p>当前部署未提供该端点时，调用方必须按 404/405 明确提示「后端未支持」，
 * 不得把失败伪装成成功；契约与事务语义见 `docs/CONFIG-AUDIT-ROLLBACK.md`。</p>
 */
export function rollbackConfigAudit(id: number | string) {
  return http()
    .post(`${B}/config-audit/${id}/rollback`)
    .then<ApiResult<unknown>>((r) => r.data);
}