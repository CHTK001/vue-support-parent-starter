/**
 * Attendance API (@pages/attendance)
 *
 * 所有调用走 http()，路径 /attendance/{action}。
 * 打卡写入由后端幂等键去重（用户+日期+窗口序号），
 * 前端连点/重试只会命中同一窗口已有记录。
 */
import { http } from "@repo/utils";
import type {
  ApiResult,
  AttRecordItem,
  AttRule,
  AttRuleSavePayload,
  AttScheduleItem,
  AttScheduleUpdate,
  AttStatsItem,
  AttStatsPage,
  AttTodayState,
} from "./types";

const B = "/attendance";

const body = (payload: object): Record<string, unknown> => payload as unknown as Record<string, unknown>;

/** 用户打卡（区域开启时需传 lat/lng） */
export function doCheckin(userId: number | string, lat?: number | null, lng?: number | null) {
  return http()
    .post(`${B}/checkin/${userId}`)
    .data(body({ lat: lat ?? null, lng: lng ?? null }))
    .then<ApiResult<AttRecordItem>>((r) => r.data);
}

/** 今日打卡状态 */
export function getToday(userId: number | string) {
  return http()
    .get(`${B}/today/${userId}`)
    .then<ApiResult<AttTodayState>>((r) => r.data);
}

/** 查询全部打卡规则（管理员） */
export function listRules() {
  return http()
    .get(`${B}/rules`)
    .then<ApiResult<AttRule[]>>((r) => r.data);
}

/** 保存打卡规则（管理员）：id 为 null 时新建 */
export function saveRule(id: number | null, payload: AttRuleSavePayload) {
  // 新建不能拼空 id：`PUT /attendance/rules/` 的尾斜杠在 Spring 6 已不参与匹配，
  // 实测返回 404「资源不存在」，页面会显示保存失败。后端已同时映射 `/rules` 与 `/rules/{id}`。
  const url = id == null ? `${B}/rules` : `${B}/rules/${id}`;
  return http()
    .put(url)
    .data(body(payload))
    .then<ApiResult<AttRule>>((r) => r.data);
}

/** 按周生成排班（管理员） */
export function generateWeek(userId: number | string, ruleId: number, weekStart: string) {
  return http()
    .post(`${B}/schedules/generate`)
    .query({ userId, ruleId, weekStart })
    .then<ApiResult<AttScheduleItem[]>>((r) => r.data);
}

/** 查询排班区间 */
export function listSchedule(userId: number | string, start?: string, end?: string) {
  const q = http().get(`${B}/schedules/${userId}`);
  const params: Record<string, unknown> = {};
  if (start) params.start = start;
  if (end) params.end = end;
  if (Object.keys(params).length) q.query(params);
  return q.then<ApiResult<AttScheduleItem[]>>((r) => r.data);
}

/** 逐条调整排班（管理员） */
export function updateSchedule(id: number, payload: AttScheduleUpdate) {
  return http()
    .put(`${B}/schedules/${id}`)
    .data(body(payload))
    .then<ApiResult<AttScheduleItem>>((r) => r.data);
}

/** 打卡统计分页（管理员）：page/pageSize 由服务端分页，前端不再本地切片 */
export function getStatsPage(start?: string, end?: string, displayName?: string, page = 1, pageSize = 20) {
  const q = http().get(`${B}/stats`);
  const params: Record<string, unknown> = { page, pageSize };
  if (start) params.start = start;
  if (end) params.end = end;
  if (displayName) params.displayName = displayName;
  q.query(params);
  return q.then<ApiResult<AttStatsPage>>((r) => r.data);
}

/** 打卡统计全量（兼容旧调用）：等价于第一页大页码 */
export function getStats(start?: string, end?: string) {
  return getStatsPage(start, end, undefined, 1, 100).then((r) => ({
    ...r,
    data: ((r?.data?.records ?? []) as AttStatsItem[]) as unknown as AttStatsPage,
  }));
}
