import { http, unwrapResult } from "@repo/utils";

const unwrap = <T>(res: any): T => unwrapResult<T>(res);

/**
 * 监控项（/ms/monitor）
 * @author CH
 * @since 4.0.0
 */
export interface MonitorItem {
  id: number;
  monitorName: string;
  monitorHost: string;
  monitorPort: number;
  serviceType: string;
  serverType: string;
  monitorEnabled: number;
}

/**
 * 告警事件（/ms/monitor/alarm/event）
 * @author CH
 * @since 4.0.0
 */
export interface AlarmEvent {
  id: number;
  msMonitorAlarmEventMonitorId: number;
  msMonitorAlarmEventMonitorName: string;
  msMonitorAlarmEventMetricName: string;
  msMonitorAlarmEventAlarmValue: number;
  msMonitorAlarmEventThreshold: number;
  msMonitorAlarmEventLevel: string;
  msMonitorAlarmEventStatus: string;
  msMonitorAlarmEventTriggerTime: string;
  /** 处理备注（未处理时为空） */
  msMonitorAlarmEventHandleRemark?: string;
  /** 处理时间（未处理时为空，与触发时间之差即处理耗时） */
  msMonitorAlarmEventHandleTime?: string;
}

/**
 * 获取全部监控项列表
 * @returns 监控项列表
 */
export const fetchMonitors = () =>
  http().get("/ms/monitor").then(r => unwrap<MonitorItem[]>(r));

/**
 * 新增/更新监控资产请求体（/ms/monitor）
 * @author CH
 * @since 4.0.0
 */
export type MonitorPayload = {
  monitorName: string;
  monitorHost: string;
  monitorPort: number;
  serviceType: string;
  serverType?: string;
  monitorGroup?: string;
  monitorDescription?: string;
  monitorEnabled?: number;
};

/**
 * 监控采集任务（/ms/monitor/task）
 * @author CH
 * @since 4.0.0
 */
export interface MonitorTaskItem {
  id: number;
  monitorId: number;
  monitorTaskName: string;
  serviceType: string;
  /** 采集方式: LOCAL / TERMINAL / HTTP / PROMETHEUS */
  provider: string;
  /** 采集参数 JSON 串 */
  collectConfig: string;
  monitorTaskCron: string;
  monitorTaskTimeout?: number;
  monitorTaskEnabled: number;
  lastRunTime?: string;
}

/**
 * 新增/更新采集任务请求体
 * @author CH
 * @since 4.0.0
 */
export type MonitorTaskPayload = {
  monitorId: number;
  monitorTaskName: string;
  serviceType: string;
  provider: string;
  collectConfig: string;
  monitorTaskCron: string;
  monitorTaskTimeout?: number;
  monitorTaskEnabled: number;
  monitorTaskRemark?: string;
};

/**
 * 保存监控资产（id 为 null 时创建，否则更新）
 * @param id 资产 ID，null 表示新建
 * @param d 资产数据
 * @returns 保存后的资产
 */
export const saveMonitor = (id: number | null, d: MonitorPayload) =>
  id != null
    ? http().put(`/ms/monitor/${id}`).data(d).then(r => unwrap<MonitorItem>(r))
    : http().post("/ms/monitor").data(d).then(r => unwrap<MonitorItem>(r));

/**
 * 删除监控资产
 * @param id 资产 ID
 * @returns 删除结果
 */
export const delMonitor = (id: number) =>
  http().delete(`/ms/monitor/${id}`).then(r => unwrap<boolean>(r));

/**
 * 查询采集任务列表
 * @param monitorId 资产 ID（可选，不传则返回全部启用任务）
 * @returns 任务列表
 */
export const fetchMonitorTasks = (monitorId?: number) =>
  http()
    .get(`/ms/monitor/task${monitorId != null ? `?monitorId=${monitorId}` : ""}`)
    .then(r => unwrap<MonitorTaskItem[]>(r));

/**
 * 保存采集任务（id 为 null 时创建，否则更新）
 * @param id 任务 ID，null 表示新建
 * @param d 任务数据
 * @returns 保存后的任务
 */
export const saveMonitorTask = (id: number | null, d: MonitorTaskPayload) =>
  id != null
    ? http().put(`/ms/monitor/task/${id}`).data(d).then(r => unwrap<MonitorTaskItem>(r))
    : http().post("/ms/monitor/task").data(d).then(r => unwrap<MonitorTaskItem>(r));

/**
 * 手动触发一次采集（后端异步执行，返回仅表示已受理）
 * @param taskId 任务 ID
 * @returns 是否受理
 */
export const triggerCollect = (taskId: number) =>
  http().post(`/ms/monitor/task/${taskId}/trigger`).then(r => unwrap<boolean>(r));

/**
 * 获取全部告警事件列表
 * @returns 告警事件列表
 */
export const fetchAlarmEvents = () =>
  http().get("/ms/monitor/alarm/event").then(r => unwrap<AlarmEvent[]>(r));

/**
 * 处理告警事件（remark 备注，falseAlarm 标记误报）—— design.md §4.4
 * @param id 告警事件 ID
 * @param remark 处理备注
 * @param falseAlarm 是否标记为误报
 * @returns 处理结果
 */
export const handleAlarmEvent = (id: number, remark: string, falseAlarm: boolean) =>
  http()
    .post(`/ms/monitor/alarm/event/${id}/handle?remark=${encodeURIComponent(remark)}&falseAlarm=${falseAlarm}`)
    .then(r => unwrap<boolean>(r));

/**
 * 批量处理告警事件 —— 收尾批次 F1
 *
 * <p>后端逐条复用单条处理的事务边界：部分失败不影响已成功条目，
 * 因此返回值是「成功条数」而不是布尔。全部失败或 ids 为空时后端返回失败，
 * 经 {@code unwrap} 抛错，由调用方提示。</p>
 *
 * @param ids 告警事件 ID 集合
 * @param remark 处理备注（同一批共用一条）
 * @param falseAlarm 是否标记为误报
 * @returns 成功处理的条数
 */
export const batchHandleAlarmEvents = (ids: number[], remark: string, falseAlarm: boolean) =>
  http()
    .post("/ms/monitor/alarm/event/batch-handle")
    .data({ ids, remark, falseAlarm })
    .then(r => unwrap<number>(r));

/**
 * 告警级别（P0~P4，兜底 P3）
 * @param e 告警事件
 * @returns 归一化后的告警级别字符串
 */
export function alarmLevel(e: AlarmEvent): string {
  const lv = String(e.msMonitorAlarmEventLevel || "").toUpperCase();
  return /^P[0-4]$/.test(lv) ? lv : "P3";
}

/**
 * 判断告警事件是否未处理
 * @param e 告警事件
 * @returns 未处理返回 true
 */
export function isUnhandled(e: AlarmEvent): boolean {
  return String(e.msMonitorAlarmEventStatus || "").toUpperCase() === "NEW";
}

// ==================== 告警策略 / 规则（/ms/monitor/alarm） ====================

/**
 * 告警策略
 * @author CH
 * @since 4.0.0
 */
export interface AlarmPolicy {
  id: number;
  msMonitorAlarmPolicyName: string;
  msMonitorAlarmPolicyEnabled: number;
  msMonitorAlarmPolicyRemark: string;
}

/**
 * 告警规则
 * @author CH
 * @since 4.0.0
 */
export interface AlarmRule {
  id: number;
  msMonitorAlarmRulePolicyId: number;
  msMonitorAlarmRuleMonitorId: number | null;
  msMonitorAlarmRuleMetricName: string;
  msMonitorAlarmRuleCondition: string; // GT/GE/EQ/LE/LT
  msMonitorAlarmRuleThreshold: number;
  msMonitorAlarmRuleConsecutiveCount: number;
  msMonitorAlarmRuleSilenceMinutes: number;
  msMonitorAlarmRuleLevel: string; // P0~P4
  msMonitorAlarmRuleEnabled: number;
}

/**
 * 获取全部告警策略
 * @returns 告警策略列表
 */
export const fetchAlarmPolicies = () =>
  http().get("/ms/monitor/alarm/policy").then(r => unwrap<AlarmPolicy[]>(r));
/**
 * 保存告警策略（id 为 null 时创建，否则更新）
 * @param id 策略 ID，null 表示新建
 * @param d 策略数据
 * @returns 保存后的策略
 */
export const saveAlarmPolicy = (id: number | null, d: Partial<AlarmPolicy>) =>
  id != null
    ? http().put(`/ms/monitor/alarm/policy/${id}`).data(d).then(r => unwrap<AlarmPolicy>(r))
    : http().post("/ms/monitor/alarm/policy").data(d).then(r => unwrap<AlarmPolicy>(r));
/**
 * 删除告警策略
 * @param id 策略 ID
 * @returns 删除结果
 */
export const delAlarmPolicy = (id: number) =>
  http().delete(`/ms/monitor/alarm/policy/${id}`).then(r => unwrap<boolean>(r));

/**
 * 获取告警规则列表
 * @param policyId 策略 ID（可选，不传则查全部）
 * @returns 告警规则列表
 */
export const fetchAlarmRules = (policyId?: number) =>
  http()
    .get(`/ms/monitor/alarm/rule${policyId ? `?policyId=${policyId}` : ""}`)
    .then(r => unwrap<AlarmRule[]>(r));
/**
 * 保存告警规则（id 为 null 时创建，否则更新）
 * @param id 规则 ID，null 表示新建
 * @param d 规则数据
 * @returns 保存后的规则
 */
export const saveAlarmRule = (id: number | null, d: Partial<AlarmRule>) =>
  id != null
    ? http().put(`/ms/monitor/alarm/rule/${id}`).data(d).then(r => unwrap<AlarmRule>(r))
    : http().post("/ms/monitor/alarm/rule").data(d).then(r => unwrap<AlarmRule>(r));
/**
 * 删除告警规则
 * @param id 规则 ID
 * @returns 删除结果
 */
export const delAlarmRule = (id: number) =>
  http().delete(`/ms/monitor/alarm/rule/${id}`).then(r => unwrap<boolean>(r));
/**
 * 测试告警规则
 * @param ruleId 规则 ID
 * @param metricName 测试指标名（可选）
 * @param value 测试值（可选）
 * @returns 测试是否触发告警
 */
export const testAlarmRule = (ruleId: number, metricName?: string, value?: number) =>
  http()
    .get(`/ms/monitor/alarm/rule/${ruleId}/test?metricName=${encodeURIComponent(metricName ?? "")}&value=${value ?? 0}`)
    .then(r => unwrap<boolean>(r));

/**
 * 告警维护窗口（静默时段）
 *
 * 后端在产生告警事件前会按「启用 + 级别 + 星期 + 每日时段」匹配窗口，命中则跳过告警。
 * startTime/endTime 为 HH:mm，weekdays 为逗号分隔的星期数字（周日=0，留空表示每天）。
 * @author CH
 * @since 4.0.0
 */
export interface AlarmMaintenanceWindow {
  id: number;
  policyId: number | null;
  windowName: string;
  msMonitorAlarmMaintenanceWindowLevel: string | null;
  startTime: string;
  endTime: string;
  weekdays: string | null;
  msMonitorAlarmMaintenanceWindowEnabled: number;
  remark: string | null;
}

/**
 * 获取维护窗口列表
 * @param policyId 策略 ID（可选，不传则查全部）
 * @returns 维护窗口列表
 */
export const fetchAlarmWindows = (policyId?: number) =>
  http().get("/ms/monitor/alarm/maintenance-window").query({ policyId }).then(r => unwrap<AlarmMaintenanceWindow[]>(r));
/**
 * 保存维护窗口（id 为 null 时创建，否则更新）
 * @param id 窗口 ID，null 表示新建
 * @param d 窗口数据
 * @returns 保存后的窗口
 */
export const saveAlarmWindow = (id: number | null, d: Partial<AlarmMaintenanceWindow>) =>
  id != null
    ? http().put(`/ms/monitor/alarm/maintenance-window/${id}`).data(d).then(r => unwrap<AlarmMaintenanceWindow>(r))
    : http().post("/ms/monitor/alarm/maintenance-window").data(d).then(r => unwrap<AlarmMaintenanceWindow>(r));
/**
 * 删除维护窗口
 * @param id 窗口 ID
 * @returns 删除结果
 */
export const delAlarmWindow = (id: number) =>
  http().delete(`/ms/monitor/alarm/maintenance-window/${id}`).then(r => unwrap<boolean>(r));

// ==================== 监控 Redis 资产时序指标（/ms/monitor/metric/redis） ====================

/**
 * Redis 时序指标行（ms_monitor_redis_metric 表单行）
 * @author CH
 * @since 4.0.0
 */
export interface RedisMetricRow {
  id?: number;
  monitorId: number;
  metricName: string;
  metricValue: number;
  metricTags?: string;
  collectTime: string;
}

/**
 * 获取监控 Redis 资产最新指标（单行）
 * @param monitorId 监控资产 ID
 * @returns 最新一条 Redis 指标
 */
export const getLatestRedisMetric = (monitorId: number) =>
  http()
    .get(`/ms/monitor/metric/redis/${monitorId}`)
    .then(r => unwrap<RedisMetricRow | null>(r));

/**
 * 获取监控 Redis 资产历史指标（按时段查询，返回多行，每行一个指标点）
 * @param monitorId 监控资产 ID
 * @param hours 过去 N 小时，默认 24
 * @returns 历史指标行列表
 */
export const getRedisMetricHistory = (monitorId: number, hours: number = 24) =>
  http()
    .get(`/ms/monitor/metric/redis/history/${monitorId}?hours=${hours}`)
    .then(r => unwrap<RedisMetricRow[]>(r));
