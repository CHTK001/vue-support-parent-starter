/**
 * 异步任务监控 API（@pages/task）
 *
 * 对应后端 `spring-support-asynctask-starter` 的 `/v2/asynctask/**`：
 * 任务快照 / 链路 / 最近记录 / 引擎统计 / 处理器指标 / 取消。
 * 进度推送端点 `/v2/asynctask/stream` 是原始 SseEmitter 事件（需要 Bearer 头），
 * 浏览器原生 EventSource 无法携带自定义头，因此本页用「活跃任务轮询 + 手动刷新」，
 * 不伪造实时连接状态。
 */
import { http } from "@repo/utils";
import type { ApiResult, AsyncTaskHandlerMetric, AsyncTaskSnapshot, AsyncTaskStats } from "./types";

const BASE = "/v2/asynctask";

/** 最近任务（后端按创建时间倒序，limit 由调用方给） */
export function listRecentAsyncTasks(limit = 50) {
  return http()
    .get(`${BASE}/recent?limit=${limit}`)
    .then<ApiResult<AsyncTaskSnapshot[]>>((r) => r.data);
}

/** 单个任务快照 */
export function getAsyncTask(taskId: string) {
  return http()
    .get(`${BASE}/${encodeURIComponent(taskId)}`)
    .then<ApiResult<AsyncTaskSnapshot>>((r) => r.data);
}

/** 同一链路（trace）下的任务列表 */
export function getAsyncTaskTrace(taskTraceId: string) {
  return http()
    .get(`${BASE}/trace/${encodeURIComponent(taskTraceId)}`)
    .then<ApiResult<AsyncTaskSnapshot[]>>((r) => r.data);
}

/** 引擎统计 */
export function getAsyncTaskStats() {
  return http()
    .get(`${BASE}/stats`)
    .then<ApiResult<AsyncTaskStats>>((r) => r.data);
}

/** 已注册处理器名清单 */
export function listAsyncTaskHandlers() {
  return http()
    .get(`${BASE}/handlers`)
    .then<ApiResult<string[]>>((r) => r.data);
}

/** 按处理器聚合的指标 */
export function listAsyncTaskHandlerMetrics() {
  return http()
    .get(`${BASE}/metrics`)
    .then<ApiResult<AsyncTaskHandlerMetric[]>>((r) => r.data);
}

/** 请求取消任务（只对非终态有效） */
export function cancelAsyncTask(taskId: string) {
  return http()
    .post(`${BASE}/${encodeURIComponent(taskId)}/cancel`)
    .then<ApiResult<boolean>>((r) => r.data);
}
