/**
 * Lazy 聚合任务 API（@pages/task）
 *
 * 对应后端 `spring-support-asynctask-starter` 的 `/v2/task/lazy/**`：
 * SPI 插件/转换器清单、常驻任务生命周期（创建/查询/投递/peek/flush/batches/关闭/移除）
 * 与一次性聚合。全部经 @repo/utils 链式 http，业务失败由 unwrapResult 抛出后端可读消息。
 */
import { http, unwrapResult } from "@repo/utils";
import type {
  LazyRecord,
  LazyTaskAggregatePayload,
  LazyTaskBatchView,
  LazyTaskCreatePayload,
  LazyTaskRecordsView,
  LazyTaskView,
} from "./types";

const BASE = "/v2/task/lazy";

/** 请求体转换：接口类型没有索引签名，直接传给 http().data 会被类型拒绝 */
const body = (payload: object): Record<string, unknown> => payload as unknown as Record<string, unknown>;

/**
 * 链式 http() 的 thenable 返回 AxiosResponse；unwrapResult 先剥 AxiosResponse，
 * 再剥 ReturnResult，最终返回业务 data。
 */
async function request<T>(operation: PromiseLike<unknown>): Promise<T> {
  return unwrapResult<T>(await operation);
}

/** 已注册事件插件名清单（小写） */
export async function listLazyPlugins(): Promise<string[]> {
  return request<string[]>(http().get(`${BASE}/plugins`));
}

/** 已注册数据转换器名清单（小写） */
export async function listLazyConverters(): Promise<string[]> {
  return request<string[]>(http().get(`${BASE}/converters`));
}

/** 当前内存中的 Lazy 任务列表 */
export async function listLazyTasks(): Promise<LazyTaskView[]> {
  return request<LazyTaskView[]>(http().get(`${BASE}/tasks`));
}

/** 单个 Lazy 任务视图 */
export async function getLazyTask(taskId: string): Promise<LazyTaskView> {
  return request<LazyTaskView>(http().get(`${BASE}/tasks/${encodeURIComponent(taskId)}`));
}

/** 创建 Lazy 聚合任务 */
export async function createLazyTask(payload: LazyTaskCreatePayload): Promise<LazyTaskView> {
  return request<LazyTaskView>(http().post(`${BASE}/tasks`).data(body(payload)));
}

/** 投递原始数据（单条或数组/集合） */
export async function addLazyRecords(taskId: string, data: unknown): Promise<LazyTaskView> {
  return request<LazyTaskView>(
    http().post(`${BASE}/tasks/${encodeURIComponent(taskId)}/records`).data(body({ data })),
  );
}

/** 惰性查看当前窗口记录（不清空窗口） */
export async function peekLazyTask(taskId: string): Promise<LazyTaskRecordsView> {
  return request<LazyTaskRecordsView>(http().get(`${BASE}/tasks/${encodeURIComponent(taskId)}/peek`));
}

/** 输出当前窗口记录并清空窗口 */
export async function flushLazyTask(taskId: string): Promise<LazyTaskRecordsView> {
  return request<LazyTaskRecordsView>(http().post(`${BASE}/tasks/${encodeURIComponent(taskId)}/flush`));
}

/** 任务保留的输出批次（最近批次优先） */
export async function listLazyBatches(taskId: string): Promise<LazyTaskBatchView[]> {
  return request<LazyTaskBatchView[]>(http().get(`${BASE}/tasks/${encodeURIComponent(taskId)}/batches`));
}

/** 关闭任务（幂等，任务保留供查看） */
export async function closeLazyTask(taskId: string): Promise<LazyTaskView> {
  return request<LazyTaskView>(http().post(`${BASE}/tasks/${encodeURIComponent(taskId)}/close`));
}

/** 移除任务（未关闭则先关闭再从内存注册表删除） */
export async function deleteLazyTask(taskId: string): Promise<boolean> {
  return request<boolean>(http().delete(`${BASE}/tasks/${encodeURIComponent(taskId)}`));
}

/** 一次性聚合（不创建常驻任务） */
export async function aggregateLazy(payload: LazyTaskAggregatePayload): Promise<LazyRecord[]> {
  return request<LazyRecord[]>(http().post(`${BASE}/aggregate`).data(body(payload)));
}
