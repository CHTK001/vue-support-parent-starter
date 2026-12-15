/* Attendance module types (@pages/attendance) */

/** API response wrapper */
export interface ApiResult<T = unknown> {
  code?: number;
  msg?: string;
  data?: T;
}

/** Attendance rule (admin view) */
export interface AttRule {
  id: number;
  ruleName: string;
  checkinCount: number;
  window1Start?: string | null;
  window1End?: string | null;
  window2Start?: string | null;
  window2End?: string | null;
  window3Start?: string | null;
  window3End?: string | null;
  window4Start?: string | null;
  window4End?: string | null;
  locationEnabled?: number | null;
  centerLat?: number | null;
  centerLng?: number | null;
  radiusMeters?: number | null;
  skipHoliday?: number | null;
  autoSchedule?: number | null;
  status?: number | null;
}

/** Attendance rule save payload */
export interface AttRuleSavePayload {
  ruleName: string;
  checkinCount: number;
  window1Start: string;
  window1End: string;
  window2Start?: string | null;
  window2End?: string | null;
  window3Start?: string | null;
  window3End?: string | null;
  window4Start?: string | null;
  window4End?: string | null;
  locationEnabled?: number | null;
  centerLat?: number | null;
  centerLng?: number | null;
  radiusMeters?: number | null;
  skipHoliday?: number | null;
  autoSchedule?: number | null;
  status?: number | null;
}

/** Single check-in result */
export interface AttRecordItem {
  recordId: number;
  userId: number;
  ruleId?: number | null;
  slotNo: number;
  checkinDate?: string | null;
  checkinTime?: string | null;
  alreadyCheckedIn?: boolean | null;
  distanceMeters?: number | null;
}

/** 今日窗口明细（后端 AttWindowDTO：状态由服务端按当前时间计算，前端只展示） */
export interface AttWindowItem {
  slotNo: number;
  startTime?: string | null;
  endTime?: string | null;
  /** DONE 已打 / OPEN 当前可打 / UPCOMING 未开始 / MISSED 已过窗未打 */
  status: string;
  locationRequired?: boolean | null;
  recordId?: number | null;
}

/** Today attendance state */
export interface AttTodayState {
  userId: number;
  ruleId?: number | null;
  workdayRequired: boolean;
  holidaySkip: boolean;
  checkinCount: number;
  checkedSlots: number[];
  nextSlot?: number | null;
  nextWindowStart?: string | null;
  records: AttRecordItem[];
  /** 今日窗口明细（后端 AttTodayDTO.windows；旧后端无此字段时为空，前端回落 checkedSlots 推导） */
  windows?: AttWindowItem[] | null;
  /** 状态原因：REQUIRED/HOLIDAY_SKIP/REST_DAY/LEAVE/NO_RULE/NO_SCHEDULE */
  statusReason?: string | null;
  holidayProviderAvailable?: boolean | null;
  /** 今日打卡是否需要位置（规则开启区域时为 true） */
  locationRequired?: boolean | null;
  /** 服务端当前时间（ISO_LOCAL_DATE_TIME），前端倒计时以此为基准 */
  serverTime?: string | null;
}

/** Schedule row (one user, one day) */
export interface AttScheduleItem {
  id: number;
  userId: number;
  ruleId: number;
  scheduleDate: string;
  shiftName?: string | null;
  checkinCount: number;
  isWorkday: number;
  leaveType?: string | null;
  remark?: string | null;
}

/** Schedule update payload */
export interface AttScheduleUpdate {
  shiftName?: string | null;
  checkinCount?: number | null;
  isWorkday?: number | null;
  leaveType?: string | null;
  remark?: string | null;
}

/** Attendance stats row */
export interface AttStatsItem {
  userId: number;
  displayName?: string | null;
  level?: number | null;
  levelTitle?: string | null;
  expectedCount?: number | null;
  actualCount?: number | null;
  missingCount?: number | null;
  workdayCount?: number | null;
  holidaySkipCount?: number | null;
  leaveCount?: number | null;
}

/** Attendance stats page */
export interface AttStatsPage {
  records: AttStatsItem[];
  total: number;
  page: number;
  pageSize: number;
}
