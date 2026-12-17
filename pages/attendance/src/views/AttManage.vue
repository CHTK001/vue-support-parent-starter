<script setup lang="ts">
/**
 * 考勤管理页（管理员）
 *
 * <p>规则维护（全字段编辑）、按周排班（周历 + 逐日编辑抽屉）与打卡统计（服务端分页）。
 * 次数只允许 2/4，区域与节假日跳过均由后端校验；保存前统一确认，统计按区间回读，不在前端造数。
 * 排班用户用姓名搜索选择器（走 UserQuery 契约接口），不手填用户 ID；规则由下拉选择，不默认取第一条。</p>
 */
import { computed, onMounted, ref } from "vue";

import { confirmThen, message } from "@repo/core";
import { useUserStore } from "@repo/pinia";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReDatePicker from "@repo/ui/re-date-picker";
import ReDialog from "@repo/ui/re-dialog";
import ReErrorState from "@repo/ui/re-error-state";
import ReIcon from "@repo/ui/re-icon";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSectionHead from "@repo/ui/re-section-head";
import ReSegmented from "@repo/ui/re-segmented";
import ReSelect from "@repo/ui/re-select";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableLoadParams, RePageResult } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import {
  generateWeek,
  getStatsPage,
  listRules,
  listSchedule,
  saveRule,
  updateSchedule,
} from "../api/attendanceApi";
import type { AttRule, AttScheduleItem, AttStatsItem } from "../api/types";

const userStore = useUserStore();
const rules = ref<AttRule[]>([]);
const schedules = ref<AttScheduleItem[]>([]);
const statsRows = ref<AttStatsItem[]>([]);
const loading = ref(false);
const configError = ref(false);
const saving = ref(false);
const generating = ref(false);
const scheduleUserId = ref<number | null>(null);
const scheduleUserName = ref("");
const selectedRuleId = ref<number | null>(null);
const weekStartInput = ref("");
const statsStart = ref("");
const statsEnd = ref("");
const statsKeyword = ref("");
const scheduleError = ref(false);

/** 本地日期字符串（避免 UTC 切片在凌晨差一天） */
function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 本周周一 */
function mondayStr(base = new Date()): string {
  const d = new Date(base);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return localDateStr(d);
}

weekStartInput.value = mondayStr();
statsStart.value = mondayStr();
statsEnd.value = localDateStr(new Date(new Date(mondayStr()).getTime() + 6 * 86400000));

const currentUserId = computed(() =>
  userStore.userInfo?.userId ?? userStore.userInfo?.sysUserId ?? userStore.userId ?? null,
);

const ruleOptions = computed(() =>
  rules.value.map((r) => ({ label: `${r.ruleName}（${r.checkinCount} 次）`, value: r.id })),
);

/** 用户搜索选项：走后端用户契约接口（/api/user/options），组件内部远程加载 */
async function loadUserOptions(params?: Record<string, unknown>) {
  const keyword = String(params?.keyword ?? scheduleUserName.value ?? "");
  const { http } = await import("@repo/utils");
  // 首选 UserQuery 契约端点（宿主装配了用户查询契约时可用，返回 [{userId, displayName}]）
  try {
    const res = await http()
      .get("/api/user/options")
      .query(keyword ? { keyword } : {})
      .then((r: { data?: { data?: unknown } }) => r.data);
    const payload = (res as { data?: unknown } | undefined)?.data;
    const list = (Array.isArray(payload) ? payload : ((payload as { data?: unknown } | undefined)?.data ?? [])) as Array<Record<string, unknown>>;
    const options = list.map((u) => ({
      label: String(u.displayName ?? u.nickname ?? u.username ?? u.userId ?? ""),
      value: Number(u.userId ?? u.sysUserId ?? 0),
    })).filter((o) => o.value > 0);
    if (options.length) return options;
  } catch {
    // 契约端点不可用（宿主未装配用户查询）时走下面的系统用户分页兜底
  }
  // 兜底：系统宿主的用户分页（/v2/user/page，管理员可用），按关键字在前端过滤。
  // 这样「排班选人」在只有 system 宿主的部署里也能用，不伪造任何数据。
  try {
    const res = await http()
      .get("/v2/user/page")
      .query({ pageNum: 1, pageSize: 200 })
      .then((r: { data?: { data?: unknown } }) => r.data);
    // 分页信封是 {pageNo,pageSize,totalPages,total,data:[]}，数组在 data.data
    const payload = (res as { data?: unknown } | undefined)?.data;
    const rows = (Array.isArray(payload) ? payload : ((payload as { data?: unknown } | undefined)?.data ?? [])) as Array<Record<string, unknown>>;
    const kw = keyword.trim().toLowerCase();
    return rows
      .map((u) => ({
        label: String(u.sysUserNickname ?? u.sysUserUsername ?? u.sysUserId ?? ""),
        value: Number(u.sysUserId ?? 0),
      }))
      .filter((o) => o.value > 0 && (!kw || o.label.toLowerCase().includes(kw)));
  } catch {
    return [];
  }
}

async function loadAll() {
  loading.value = true;
  configError.value = false;
  try {
    const [ruleRes, statRes] = await Promise.all([
      listRules(),
      getStatsPage(statsStart.value, statsEnd.value, statsKeyword.value || undefined, 1, 20),
    ]);
    rules.value = (ruleRes?.data ?? []) as AttRule[];
    statsRows.value = ((statRes?.data as { records?: AttStatsItem[] } | undefined)?.records ?? []) as AttStatsItem[];
    if (selectedRuleId.value == null && rules.value.length) {
      selectedRuleId.value = rules.value.find((r) => r.status === 1)?.id ?? rules.value[0]?.id ?? null;
    }
    if (scheduleUserId.value) {
      await loadSchedule();
    }
  } catch {
    configError.value = true;
  } finally {
    loading.value = false;
  }
}

async function loadSchedule() {
  if (!scheduleUserId.value) {
    schedules.value = [];
    return;
  }
  scheduleError.value = false;
  try {
    const monday = mondayStr(new Date(weekStartInput.value + "T00:00:00"));
    const sunday = localDateStr(new Date(new Date(monday + "T00:00:00").getTime() + 6 * 86400000));
    const res = await listSchedule(scheduleUserId.value, monday, sunday);
    schedules.value = (res?.data ?? []) as AttScheduleItem[];
  } catch {
    scheduleError.value = true;
  }
}

/** 周历：以周一为首的 7 天格子，缺排班时显示空态格 */
const weekDays = computed(() => {
  const monday = new Date(weekStartInput.value + "T00:00:00");
  const byDate = new Map(schedules.value.map((s) => [s.scheduleDate, s]));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getTime() + i * 86400000);
    const dateStr = localDateStr(d);
    return { date: dateStr, label: ["一", "二", "三", "四", "五", "六", "日"][i], row: byDate.get(dateStr) ?? null };
  });
});

const weekLabel = computed(() => {
  if (!weekDays.value.length) return "";
  return `${weekDays.value[0].date} ~ ${weekDays.value[6].date}`;
});

async function handleGenerateWeek() {
  if (generating.value) return;
  if (!scheduleUserId.value) {
    message.warning("请先选择排班用户");
    return;
  }
  if (!selectedRuleId.value) {
    message.warning("请先选择打卡规则");
    return;
  }
  const rule = rules.value.find((r) => r.id === selectedRuleId.value);
  if (!rule) {
    message.warning("所选规则不存在");
    return;
  }
  const confirmed = await confirmThen(
    message.confirm,
    `确定为用户 ${scheduleUserName.value || scheduleUserId.value} 按「${rule.ruleName}」生成本周排班？已有排班不会覆盖。`,
    "生成排班",
  );
  if (!confirmed) return;
  generating.value = true;
  try {
    const res = await generateWeek(scheduleUserId.value, rule.id, weekStartInput.value);
    schedules.value = (res?.data ?? []) as AttScheduleItem[];
    message.success("本周排班已生成");
  } catch (e) {
    message.error((e as Error)?.message ?? "排班生成失败");
  } finally {
    generating.value = false;
  }
}

/* ---------------- 规则编辑 ---------------- */

const ruleDialogVisible = ref(false);
const ruleForm = ref<AttRule | null>(null);
const ruleSaving = ref(false);

/** 分段控件回写小函数：写回前判空，避免模板内直接对可空表单赋值 */
function setRuleCount(v: string | number | boolean) {
  if (ruleForm.value) ruleForm.value.checkinCount = Number(v);
}
function setRuleFlag(key: "locationEnabled" | "skipHoliday" | "autoSchedule" | "status", v: string | number | boolean) {
  if (ruleForm.value) ruleForm.value[key] = v === "on" ? 1 : 0;
}

function blankRule(): AttRule {
  return {
    id: 0,
    ruleName: "",
    checkinCount: 2,
    window1Start: "07:30",
    window1End: "09:30",
    window2Start: "17:00",
    window2End: "19:00",
    window3Start: null,
    window3End: null,
    window4Start: null,
    window4End: null,
    locationEnabled: 0,
    centerLat: null,
    centerLng: null,
    radiusMeters: null,
    skipHoliday: 1,
    autoSchedule: 1,
    status: 1,
  };
}

function openNewRule() {
  ruleForm.value = blankRule();
  ruleDialogVisible.value = true;
}

function openEditRule(rule: AttRule) {
  ruleForm.value = { ...rule };
  ruleDialogVisible.value = true;
}

/** 保存前校验，与后端 AttService.validateRuleRequest 同口径，命中即拦截（不发请求）。 */
function validateRuleForm(form: AttRule): string {
  if (!form.ruleName?.trim()) return "规则名称不能为空";
  const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const win = (s?: string | null, e?: string | null, slot = 1) => {
    if (!s?.trim() || !e?.trim()) return `第 ${slot} 次打卡时间窗必填`;
    if (!HH_MM.test(s.trim()) || !HH_MM.test(e.trim())) return `第 ${slot} 次打卡时间格式应为 HH:mm`;
    if (e.trim() <= s.trim()) return `第 ${slot} 次打卡结束时间必须晚于开始时间`;
    return "";
  };
  const head = win(form.window1Start, form.window1End, 1) || win(form.window2Start, form.window2End, 2);
  if (head) return head;
  if (form.checkinCount === 4) {
    const tail = win(form.window3Start, form.window3End, 3) || win(form.window4Start, form.window4End, 4);
    if (tail) return tail;
  }
  if (form.locationEnabled === 1) {
    if (form.centerLat == null || form.centerLng == null || form.radiusMeters == null || !(form.radiusMeters > 0)) {
      return "开启区域打卡时中心点与辐射范围必填";
    }
    if (form.centerLat < -90 || form.centerLat > 90 || form.centerLng < -180 || form.centerLng > 180) {
      return "中心经纬度超出范围（纬度 -90~90，经度 -180~180）";
    }
  }
  return "";
}

async function handleSaveRuleForm() {
  const form = ruleForm.value;
  if (!form || ruleSaving.value) return;
  const invalid = validateRuleForm(form);
  if (invalid) {
    message.warning(invalid);
    return;
  }
  const confirmed = await confirmThen(
    message.confirm,
    `确定保存规则「${form.ruleName}」？将立即影响后续打卡窗口判定。`,
    "保存打卡规则",
  );
  if (!confirmed) return;
  ruleSaving.value = true;
  try {
    const isNew = !form.id;
    const res = await saveRule(isNew ? null : form.id, {
      ruleName: form.ruleName,
      checkinCount: form.checkinCount,
      window1Start: form.window1Start ?? "",
      window1End: form.window1End ?? "",
      window2Start: form.window2Start ?? null,
      window2End: form.window2End ?? null,
      window3Start: form.window3Start ?? null,
      window3End: form.window3End ?? null,
      window4Start: form.window4Start ?? null,
      window4End: form.window4End ?? null,
      locationEnabled: form.locationEnabled ?? 0,
      centerLat: form.centerLat ?? null,
      centerLng: form.centerLng ?? null,
      radiusMeters: form.radiusMeters ?? null,
      skipHoliday: form.skipHoliday ?? 1,
      autoSchedule: form.autoSchedule ?? 1,
      status: form.status ?? 1,
    });
    const saved = res?.data;
    if (saved) {
      if (isNew) {
        rules.value = [...rules.value, saved];
      } else {
        const idx = rules.value.findIndex((r) => r.id === saved.id);
        if (idx >= 0) rules.value[idx] = saved;
      }
      selectedRuleId.value = saved.id;
    }
    message.success("打卡规则已保存");
    ruleDialogVisible.value = false;
    await loadAll();
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    ruleSaving.value = false;
  }
}

/* ---------------- 排班逐日编辑 ---------------- */

const scheduleDialogVisible = ref(false);
const scheduleForm = ref<AttScheduleItem | null>(null);
const scheduleSaving = ref(false);

/** 排班分段回写：同上，判空后才写 */
function setScheduleCount(v: string | number | boolean) {
  if (scheduleForm.value) scheduleForm.value.checkinCount = Number(v);
}
function setScheduleWorkday(v: string | number | boolean) {
  if (scheduleForm.value) scheduleForm.value.isWorkday = v === "on" ? 1 : 0;
}

function openScheduleEditor(row: AttScheduleItem | null, dateStr: string) {
  if (row) {
    scheduleForm.value = { ...row };
  } else {
    scheduleForm.value = {
      id: 0,
      userId: scheduleUserId.value ?? 0,
      ruleId: selectedRuleId.value ?? 0,
      scheduleDate: dateStr,
      shiftName: null,
      checkinCount: 2,
      isWorkday: 1,
      leaveType: null,
      remark: null,
    };
  }
  scheduleDialogVisible.value = true;
}

async function handleSaveSchedule() {
  const form = scheduleForm.value;
  if (!form || scheduleSaving.value) return;
  if (!form.id) {
    message.warning("该日期尚无排班，请先点“生成本周排班”再编辑");
    return;
  }
  const confirmed = await confirmThen(
    message.confirm,
    `确定保存 ${form.scheduleDate} 的排班（${form.isWorkday === 1 ? "上班" : "休息"}${form.leaveType ? `，请假：${form.leaveType}` : ""}）？`,
    "保存排班",
  );
  if (!confirmed) return;
  scheduleSaving.value = true;
  try {
    const res = await updateSchedule(form.id, {
      shiftName: form.shiftName ?? null,
      checkinCount: form.checkinCount,
      isWorkday: form.isWorkday,
      leaveType: form.leaveType ?? null,
      remark: form.remark ?? null,
    });
    const saved = res?.data;
    if (saved) {
      const idx = schedules.value.findIndex((s) => s.id === saved.id);
      if (idx >= 0) schedules.value[idx] = saved;
    }
    message.success("排班已保存");
    scheduleDialogVisible.value = false;
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    scheduleSaving.value = false;
  }
}

async function handleCopyLastWeek() {
  if (!scheduleUserId.value) {
    message.warning("请先选择排班用户");
    return;
  }
  const lastMonday = localDateStr(new Date(new Date(weekStartInput.value + "T00:00:00").getTime() - 7 * 86400000));
  const confirmed = await confirmThen(
    message.confirm,
    `确定按上周（${lastMonday} 起）排班生成本周排班？已有排班不会覆盖。`,
    "复制上周排班",
  );
  if (!confirmed) return;
  generating.value = true;
  try {
    const prev = await listSchedule(scheduleUserId.value, lastMonday, localDateStr(new Date(new Date(lastMonday + "T00:00:00").getTime() + 6 * 86400000)));
    const prevRows = (prev?.data ?? []) as AttScheduleItem[];
    if (!prevRows.length) {
      message.warning("上周没有排班可复制");
      return;
    }
    const ruleEarnings = prevRows[0].ruleId;
    const res = await generateWeek(scheduleUserId.value, ruleEarnings, weekStartInput.value);
    schedules.value = (res?.data ?? []) as AttScheduleItem[];
    // 逐日对齐上周班次/请假（已有排班不覆盖的部分保持原样）：按星期序(index)对齐，
    // 不能用月日 slice(5) 匹配——跨月/跨年时同月日永不命中，复制静默失效。
    for (let idx = 0; idx < schedules.value.length; idx++) {
      const row = schedules.value[idx];
      const src = prevRows[idx];
      if (src && (src.shiftName || src.leaveType || src.isWorkday !== row.isWorkday)) {
        try {
          const upd = await updateSchedule(row.id, {
            shiftName: src.shiftName ?? null,
            isWorkday: src.isWorkday,
            leaveType: src.leaveType ?? null,
            remark: src.remark ?? null,
          });
          const saved = upd?.data;
          if (saved) {
            const at = schedules.value.findIndex((s) => s.id === saved.id);
            if (at >= 0) schedules.value[at] = saved;
          }
        } catch { /* 单日失败不中断整周复制 */ }
      }
    }
    message.success("已按上周排班生成本周排班");
  } catch (e) {
    message.error((e as Error)?.message ?? "复制上周排班失败");
  } finally {
    generating.value = false;
  }
}

const statsTableRef = ref<{ reload: () => Promise<void> | void } | null>(null);

const statsColumns: ReTableColumn[] = [
  { prop: "displayName", label: "用户", minWidth: 160, slot: "displayName" },
  { prop: "expectedCount", label: "应打", width: 90, slot: "expectedCount" },
  { prop: "actualCount", label: "实打", width: 90, slot: "actualCount" },
  { prop: "missingCount", label: "缺卡", width: 90, slot: "missingCount" },
  { prop: "workdayCount", label: "上班日", width: 100, slot: "workdayCount" },
  { prop: "holidaySkipCount", label: "节假日跳过", width: 120, slot: "holidaySkipCount" },
  { prop: "leaveCount", label: "请假", width: 90, slot: "leaveCount" },
];

async function loadStatsTable({ page, pageSize }: ReTableLoadParams): Promise<RePageResult> {
  const res = await getStatsPage(statsStart.value, statsEnd.value, statsKeyword.value || undefined, page, pageSize);
  const pageData = res?.data as { records?: AttStatsItem[]; total?: number } | undefined;
  const all = ((pageData?.records ?? []) as AttStatsItem[]).map((row) => ({
    ...row,
    displayName: row.displayName || "用户信息不可用",
  }));
  statsRows.value = all;
  return { total: pageData?.total ?? all.length, data: all as unknown as Record<string, unknown>[] };
}

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <div class="system-page">
    <div class="system-page__header">
      <div>
        <p class="system-page__title">考勤管理</p>
        <p class="system-page__subtitle">打卡规则、按周排班与打卡统计；统计按区间从服务端回读。</p>
      </div>
    </div>

    <ReErrorState
      v-if="configError"
      size="compact"
      title="考勤数据加载失败"
      description="请确认管理员登录态后重试。"
      retry-text="重试"
      @retry="loadAll"
    />

    <template v-else>
      <ReCard :padding="16" :is-flex="false" class="system-page__card">
        <ReSectionHead title="打卡规则" description="次数只允许 2/4；区域开启时中心点与半径必填。" />
        <ReSkeleton v-if="loading" :rows="3" animated />
        <div v-else class="att-rules">
          <div v-if="rules.length" class="att-rule-actions">
            <ReButton type="primary" icon="Plus" @click="openNewRule">新建规则</ReButton>
          </div>
          <div v-for="rule in rules" :key="rule.id" class="att-rule-row">
            <span class="att-rule-name">{{ rule.ruleName }}</span>
            <ReTag type="primary" effect="plain">{{ rule.checkinCount }} 次</ReTag>
            <span class="att-windows">{{ rule.window1Start }}-{{ rule.window1End }}<template v-if="rule.window2Start"> · {{ rule.window2Start }}-{{ rule.window2End }}</template><template v-if="rule.checkinCount === 4"> · {{ rule.window3Start }}-{{ rule.window3End }} · {{ rule.window4Start }}-{{ rule.window4End }}</template></span>
            <ReTag :type="rule.locationEnabled === 1 ? 'warning' : 'info'" effect="plain">{{ rule.locationEnabled === 1 ? `区域 ${rule.radiusMeters}m` : "区域关闭" }}</ReTag>
            <ReTag :type="rule.skipHoliday === 1 ? 'success' : 'info'" effect="plain">{{ rule.skipHoliday === 1 ? "跳过节假日" : "不跳节假日" }}</ReTag>
            <ReTag :type="rule.status === 1 ? 'success' : 'danger'" effect="plain">{{ rule.status === 1 ? "启用" : "停用" }}</ReTag>
            <ReButton layout="square" icon="Edit" tip="编辑规则" aria-label="编辑规则" @click="openEditRule(rule)" />
          </div>
          <div v-if="!rules.length" class="page-empty">
              <span class="page-empty__icon"><ReIcon name="AlarmClock" :size="22" /></span>
              <span class="page-empty__title">还没有打卡规则</span>
              <span class="page-empty__desc">规则决定每天打几次、时间窗与区域限制；新建后即可用于排班。</span>
              <span class="page-empty__actions">
                <ReButton icon="Plus" @click="openNewRule">新建规则</ReButton>
              </span>
            </div>
        </div>
      </ReCard>

      <ReCard :padding="16" :is-flex="false" class="system-page__card">
        <ReSectionHead title="排班" description="按周生成（周一至周日），已有排班不覆盖；点击某日编辑班次与请假。" />
        <div class="system-page__search">
          <div class="att-filter att-filter--user">
            <ReSelect
              v-model="scheduleUserId"
              :loader="loadUserOptions"
              placeholder="搜索排班用户"
              aria-label="排班用户"
              filterable
              clearable
              @update:model-value="(v: string | number | (string | number)[] | null) => { scheduleUserId = v ? Number(v as string | number) : null; void loadSchedule(); }"
            />
          </div>
          <div class="att-filter">
            <ReSelect
              v-model="selectedRuleId"
              :data="ruleOptions"
              placeholder="选择打卡规则"
              aria-label="打卡规则"
              clearable
            />
          </div>
          <div class="att-filter att-filter--date">
            <ReDatePicker v-model="weekStartInput" value-format="YYYY-MM-DD" aria-label="周起始日期" @change="loadSchedule" />
          </div>
        </div>
        <div class="system-page__actions att-action-row">
          <ReButton type="primary" icon="Plus" :loading="generating" @click="handleGenerateWeek">生成本周排班</ReButton>
          <ReButton icon="CopyDocument" :loading="generating" @click="handleCopyLastWeek">复制上周</ReButton>
          <ReButton icon="RefreshRight" @click="loadSchedule">刷新排班</ReButton>
        </div>
        <p class="att-week-label">{{ weekLabel }}</p>
        <ReErrorState
          v-if="scheduleError"
          size="compact"
          title="排班加载失败"
          description="请重试或更换用户。"
          retry-text="重试"
          @retry="loadSchedule"
        />
        <div v-else class="att-week">
          <button
            v-for="day in weekDays"
            :key="day.date"
            type="button"
            class="att-day"
            :class="{
              'is-empty': !day.row,
              'is-workday': day.row?.isWorkday === 1,
              'is-rest': day.row && day.row.isWorkday !== 1,
              'is-leave': !!day.row?.leaveType,
            }"
            @click="openScheduleEditor(day.row, day.date)"
          >
            <span class="att-day__head">周{{ day.label }} {{ day.date.slice(5) }}</span>
            <template v-if="day.row">
              <span class="att-day__shift">{{ day.row.shiftName || "默认班次" }}</span>
              <span class="att-day__meta">应打 {{ day.row.checkinCount }} 次</span>
              <span class="att-day__state">{{ day.row.isWorkday === 1 ? "上班" : "休息" }}<template v-if="day.row.leaveType"> · 请假：{{ day.row.leaveType }}</template></span>
            </template>
            <span v-else class="att-day__empty">暂无排班</span>
          </button>
        </div>
      </ReCard>

      <ReCard :padding="16" :is-flex="false" class="system-page__card">
        <ReSectionHead title="打卡统计" description="应打只计上班日排班，节假日跳过日不计入应打。" />
        <div class="system-page__search">
          <div class="att-filter att-filter--date">
            <ReDatePicker v-model="statsStart" value-format="YYYY-MM-DD" aria-label="统计开始日期" />
          </div>
          <div class="att-filter att-filter--date">
            <ReDatePicker v-model="statsEnd" value-format="YYYY-MM-DD" aria-label="统计结束日期" />
          </div>
          <div class="att-filter">
            <ReInput v-model="statsKeyword" placeholder="按姓名搜索" aria-label="按姓名搜索" />
          </div>
        </div>
        <div class="system-page__actions att-action-row">
          <ReButton icon="RefreshRight" @click="statsTableRef?.reload()">刷新统计</ReButton>
        </div>
        <ReTable ref="statsTableRef" table-id="att-stats" :loader="loadStatsTable" :columns="statsColumns" :pagination="true" row-key="userId">
          <template #displayName="{ row }"><span>{{ row.displayName || "用户信息不可用" }}</span></template>
          <template #expectedCount="{ row }"><ReTag type="primary" effect="plain">{{ row.expectedCount ?? 0 }}</ReTag></template>
          <template #actualCount="{ row }"><ReTag type="success" effect="plain">{{ row.actualCount ?? 0 }}</ReTag></template>
          <template #missingCount="{ row }"><ReTag :type="(row.missingCount ?? 0) > 0 ? 'danger' : 'info'" effect="plain">{{ row.missingCount ?? 0 }}</ReTag></template>
          <template #workdayCount="{ row }"><span>{{ row.workdayCount ?? 0 }}</span></template>
          <template #holidaySkipCount="{ row }"><span>{{ row.holidaySkipCount ?? 0 }}</span></template>
          <template #leaveCount="{ row }"><span>{{ row.leaveCount ?? 0 }}</span></template>
        </ReTable>
      </ReCard>
    </template>

    <!-- 规则编辑抽屉 -->
    <ReDialog
      v-model="ruleDialogVisible"
      :title="ruleForm?.id ? '编辑打卡规则' : '新建打卡规则'"
      width="640px"
      append-to-body
    >
      <div v-if="ruleForm" class="att-form">
        <label class="att-field">
          <span>规则名称</span>
          <ReInput v-model="ruleForm.ruleName" placeholder="如：默认两次打卡" aria-label="规则名称" />
        </label>
        <label class="att-field">
          <span>每日次数</span>
          <ReSegmented
            :model-value="ruleForm.checkinCount === 4 ? '4' : '2'"
            :options="[{ label: '2 次', value: '2' }, { label: '4 次', value: '4' }]"
            @update:model-value="setRuleCount"
          />
        </label>
        <div class="att-windows-edit">
          <label class="att-field"><span>第 1 次开始</span><ReInput v-model="ruleForm.window1Start" placeholder="07:30" aria-label="第1次开始" /></label>
          <label class="att-field"><span>第 1 次结束</span><ReInput v-model="ruleForm.window1End" placeholder="09:30" aria-label="第1次结束" /></label>
          <label class="att-field"><span>第 2 次开始</span><ReInput v-model="ruleForm.window2Start" placeholder="17:00" aria-label="第2次开始" /></label>
          <label class="att-field"><span>第 2 次结束</span><ReInput v-model="ruleForm.window2End" placeholder="19:00" aria-label="第2次结束" /></label>
          <template v-if="ruleForm.checkinCount === 4">
            <label class="att-field"><span>第 3 次开始</span><ReInput v-model="ruleForm.window3Start" placeholder="11:30" aria-label="第3次开始" /></label>
            <label class="att-field"><span>第 3 次结束</span><ReInput v-model="ruleForm.window3End" placeholder="13:00" aria-label="第3次结束" /></label>
            <label class="att-field"><span>第 4 次开始</span><ReInput v-model="ruleForm.window4Start" placeholder="17:00" aria-label="第4次开始" /></label>
            <label class="att-field"><span>第 4 次结束</span><ReInput v-model="ruleForm.window4End" placeholder="19:00" aria-label="第4次结束" /></label>
          </template>
        </div>
        <label class="att-field">
          <span>区域打卡</span>
          <ReSegmented
            :model-value="ruleForm.locationEnabled === 1 ? 'on' : 'off'"
            :options="[{ label: '关闭', value: 'off' }, { label: '开启', value: 'on' }]"
            @update:model-value="(v: string | number | boolean) => setRuleFlag('locationEnabled', v)"
          />
        </label>
        <template v-if="ruleForm.locationEnabled === 1">
          <label class="att-field"><span>中心纬度（-90~90）</span><ReInputNumber v-model="ruleForm.centerLat" :min="-90" :max="90" :controls="false" aria-label="中心纬度" /></label>
          <label class="att-field"><span>中心经度（-180~180）</span><ReInputNumber v-model="ruleForm.centerLng" :min="-180" :max="180" :controls="false" aria-label="中心经度" /></label>
          <label class="att-field"><span>辐射半径（米）</span><ReInputNumber v-model="ruleForm.radiusMeters" :min="1" :controls="false" aria-label="辐射半径" /></label>
        </template>
        <label class="att-field">
          <span>跳过节假日</span>
          <ReSegmented
            :model-value="ruleForm.skipHoliday === 1 ? 'on' : 'off'"
            :options="[{ label: '跳过', value: 'on' }, { label: '不跳过', value: 'off' }]"
            @update:model-value="(v: string | number | boolean) => setRuleFlag('skipHoliday', v)"
          />
        </label>
        <label class="att-field">
          <span>自动排班兜底</span>
          <ReSegmented
            :model-value="ruleForm.autoSchedule === 1 ? 'on' : 'off'"
            :options="[{ label: '开启', value: 'on' }, { label: '关闭', value: 'off' }]"
            @update:model-value="(v: string | number | boolean) => setRuleFlag('autoSchedule', v)"
          />
        </label>
        <label class="att-field">
          <span>规则状态</span>
          <ReSegmented
            :model-value="ruleForm.status === 1 ? 'on' : 'off'"
            :options="[{ label: '启用', value: 'on' }, { label: '停用', value: 'off' }]"
            @update:model-value="(v: string | number | boolean) => setRuleFlag('status', v)"
          />
        </label>
      </div>
      <template #footer>
        <div class="att-dialog-footer">
          <ReButton @click="ruleDialogVisible = false">取消</ReButton>
          <ReButton type="primary" icon="Check" :loading="ruleSaving" @click="handleSaveRuleForm">保存规则</ReButton>
        </div>
      </template>
    </ReDialog>

    <!-- 排班逐日编辑 -->
    <ReDialog
      v-model="scheduleDialogVisible"
      :title="scheduleForm ? `编辑 ${scheduleForm.scheduleDate} 排班` : '编辑排班'"
      width="520px"
      append-to-body
    >
      <div v-if="scheduleForm" class="att-form">
        <label class="att-field">
          <span>班次名称</span>
          <ReInput v-model="scheduleForm.shiftName" placeholder="如：白班" aria-label="班次名称" />
        </label>
        <label class="att-field">
          <span>当日次数</span>
          <ReSegmented
            :model-value="scheduleForm.checkinCount === 4 ? '4' : '2'"
            :options="[{ label: '2 次', value: '2' }, { label: '4 次', value: '4' }]"
            @update:model-value="setScheduleCount"
          />
        </label>
        <label class="att-field">
          <span>上班 / 休息</span>
          <ReSegmented
            :model-value="scheduleForm.isWorkday === 1 ? 'on' : 'off'"
            :options="[{ label: '上班', value: 'on' }, { label: '休息', value: 'off' }]"
            @update:model-value="setScheduleWorkday"
          />
        </label>
        <label class="att-field">
          <span>请假类型（留空=不请假）</span>
          <ReInput v-model="scheduleForm.leaveType" placeholder="如：年假 / 病假" aria-label="请假类型" />
        </label>
        <label class="att-field">
          <span>备注</span>
          <ReInput v-model="scheduleForm.remark" placeholder="可选备注" aria-label="备注" />
        </label>
      </div>
      <template #footer>
        <div class="att-dialog-footer">
          <ReButton @click="scheduleDialogVisible = false">取消</ReButton>
          <ReButton type="primary" icon="Check" :loading="scheduleSaving" :disabled="!scheduleForm?.id" @click="handleSaveSchedule">保存排班</ReButton>
        </div>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
/* 页面骨架复用 pages/system 的 system-page 通用类（根 flex + 页头 + 卡片）；
 * 这里只保留本业务自己的规则行、周历格子与表单排版。
 * 卡片必须 flex-shrink:0：.system-page 是 height:100% 的 flex 列，多卡片时默认
 * shrink 会把卡片压扁并裁掉内容（实测周历只剩 28px 高）。 */
.system-page__card {
  flex: 0 0 auto;
}
.att-loading,
.att-empty {
  color: var(--text-secondary);
  font-size: 13px;
}

.att-rules {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.att-rule-actions {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 12px;
}

.att-rule-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.att-rule-name {
  font-weight: 600;
  color: var(--text-primary);
}

.att-windows {
  color: var(--text-secondary);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

/* 过滤控件定宽：system-page__search 是 flex 换行容器，未定宽的 ReSelect/ReInput 会吃掉整行 */
.att-filter {
  flex: 0 0 auto;
  width: 220px;
  min-width: 0;
}

.att-filter--user {
  width: 260px;
}

.att-filter--date {
  width: 176px;
}

.att-filter :deep(.el-select),
.att-filter :deep(.el-input),
.att-filter :deep(.el-date-editor) {
  width: 100%;
}

/* 操作按钮独立成行并靠右（与系统管理页过滤栏口径一致） */
.att-action-row {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 12px;
}

.att-week-label {
  margin: 0 0 10px;
  color: var(--text-secondary);
  font-size: 13px;
}

.att-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
}

@media (max-width: 1100px) {
  .att-week {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }
}

.att-day {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: flex-start;
  padding: 10px;
  text-align: left;
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  cursor: pointer;
  font: inherit;
  color: var(--text-primary);
}

.att-day.is-workday {
  border-color: color-mix(in srgb, var(--status-success) 45%, transparent);
}

.att-day.is-rest {
  opacity: 0.75;
}

.att-day.is-leave {
  border-color: color-mix(in srgb, var(--status-warning) 55%, transparent);
}

.att-day.is-empty {
  border-style: dashed;
  color: var(--text-tertiary);
}

.att-day__head {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}

.att-day__shift {
  font-size: 13px;
  font-weight: 600;
}

.att-day__meta,
.att-day__state,
.att-day__empty {
  font-size: 12px;
  color: var(--text-secondary);
}

.att-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.att-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--text-secondary);
}

.att-windows-edit {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 14px;
}

.att-dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
