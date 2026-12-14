<script setup lang="ts">
/**
 * 考勤管理页（管理员）
 *
 * <p>规则维护、按周生成排班、逐条调整与打卡统计。
 * 次数只允许 2/4，区域与节假日跳过均由后端校验；
 * 保存前统一确认，统计按区间回读，不在前端造数。</p>
 */
import { onMounted, ref } from "vue";

import { confirmThen, message } from "@repo/core";
import { useUserStore } from "@repo/pinia";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReErrorState from "@repo/ui/re-error-state";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSectionHead from "@repo/ui/re-section-head";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableLoadParams, RePageResult } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import {
  generateWeek,
  getStats,
  listRules,
  listSchedule,
  saveRule,
  updateSchedule,
} from "../api/attendanceApi";
import type { AttRule, AttScheduleItem, AttStatsItem } from "../api/types";

const userStore = useUserStore();
const currentUserId = computedUserId();

function computedUserId() {
  return userStore.userInfo?.userId ?? userStore.userInfo?.sysUserId ?? userStore.userId ?? 0;
}

const rules = ref<AttRule[]>([]);
const schedules = ref<AttScheduleItem[]>([]);
const statsRows = ref<AttStatsItem[]>([]);
const loading = ref(false);
const configError = ref(false);
const saving = ref(false);
const generating = ref(false);
const scheduleUserId = ref<number>(Number(currentUserId) || 0);
const weekStartInput = ref(new Date().toISOString().slice(0, 10));
const statsStart = ref(new Date().toISOString().slice(0, 10));
const statsEnd = ref(new Date().toISOString().slice(0, 10));

async function loadAll() {
  loading.value = true;
  configError.value = false;
  try {
    const [ruleRes, statRes] = await Promise.all([listRules(), getStats(statsStart.value, statsEnd.value)]);
    rules.value = (ruleRes?.data ?? []) as AttRule[];
    statsRows.value = (statRes?.data ?? []) as AttStatsItem[];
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
  if (!scheduleUserId.value) return;
  const res = await listSchedule(scheduleUserId.value);
  schedules.value = (res?.data ?? []) as AttScheduleItem[];
}

async function handleGenerateWeek() {
  if (!scheduleUserId.value) {
    message.warning("请先填写用户 ID");
    return;
  }
  const rule = rules.value.find((r) => r.status === 1) ?? rules.value[0];
  if (!rule) {
    message.warning("暂无可用打卡规则");
    return;
  }
  const confirmed = await confirmThen(
    message.confirm,
    `确定为用户 ${scheduleUserId.value} 按「${rule.ruleName}」生成本周排班？已有排班不会覆盖。`,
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

async function handleSaveRule(rule: AttRule) {
  if (saving.value) return;
  const confirmed = await confirmThen(
    message.confirm,
    `确定保存规则「${rule.ruleName}」？将立即影响后续打卡窗口判定。`,
    "保存打卡规则",
  );
  if (!confirmed) return;
  saving.value = true;
  try {
    const res = await saveRule(rule.id, {
      ruleName: rule.ruleName,
      checkinCount: rule.checkinCount,
      window1Start: rule.window1Start ?? "",
      window1End: rule.window1End ?? "",
      window2Start: rule.window2Start ?? null,
      window2End: rule.window2End ?? null,
      window3Start: rule.window3Start ?? null,
      window3End: rule.window3End ?? null,
      window4Start: rule.window4Start ?? null,
      window4End: rule.window4End ?? null,
      locationEnabled: rule.locationEnabled ?? 0,
      centerLat: rule.centerLat ?? null,
      centerLng: rule.centerLng ?? null,
      radiusMeters: rule.radiusMeters ?? null,
      skipHoliday: rule.skipHoliday ?? 1,
      autoSchedule: rule.autoSchedule ?? 1,
      status: rule.status ?? 1,
    });
    const saved = res?.data;
    if (saved) {
      const idx = rules.value.findIndex((r) => r.id === saved.id);
      if (idx >= 0) rules.value[idx] = saved;
    }
    message.success("打卡规则已保存");
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    saving.value = false;
  }
}

async function handleToggleSchedule(row: AttScheduleItem) {
  const next = row.isWorkday === 1 ? 0 : 1;
  const confirmed = await confirmThen(
    message.confirm,
    `确定将 ${row.scheduleDate} 改为${next === 1 ? "上班" : "休息"}？`,
    "调整排班",
  );
  if (!confirmed) return;
  try {
    const res = await updateSchedule(row.id, { isWorkday: next });
    const saved = res?.data;
    if (saved) {
      const idx = schedules.value.findIndex((s) => s.id === saved.id);
      if (idx >= 0) schedules.value[idx] = saved;
    }
    message.success("排班已保存");
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  }
}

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
  const res = await getStats(statsStart.value, statsEnd.value);
  const all = ((res?.data ?? []) as AttStatsItem[]).map((row) => ({
    ...row,
    displayName: row.displayName || "用户信息不可用",
  }));
  const from = (page - 1) * pageSize;
  return { total: all.length, data: all.slice(from, from + pageSize) as unknown as Record<string, unknown>[] };
}

onMounted(() => {
  void loadAll();
});
</script>

<template>
  <div class="att-manage">
    <ReSectionHead title="考勤管理" description="打卡规则、排班与打卡统计" />

    <ReErrorState
      v-if="configError"
      size="compact"
      title="考勤数据加载失败"
      description="请确认管理员登录态后重试。"
      retry-text="重试"
      @retry="loadAll"
    />

    <template v-else>
      <ReCard :padding="16" class="att-card">
        <ReSectionHead title="打卡规则" description="次数只允许 2/4；区域开启时中心点与半径必填。" />
        <div v-if="loading" class="att-loading">加载中…</div>
        <div v-else class="att-rules">
          <div v-for="rule in rules" :key="rule.id" class="att-rule-row">
            <ReInput :model-value="rule.ruleName" aria-label="规则名称" @update:model-value="(v: string | number | null | undefined) => (rule.ruleName = String(v ?? ''))" />
            <ReSegmented
              :model-value="rule.checkinCount === 4 ? '4' : '2'"
              :options="[{ label: '2 次', value: '2' }, { label: '4 次', value: '4' }]"
              @update:model-value="(v: string | number | boolean) => (rule.checkinCount = Number(v))"
            />
            <span class="att-windows">{{ rule.window1Start }}-{{ rule.window1End }}<template v-if="rule.checkinCount === 4"> · {{ rule.window2Start }}-{{ rule.window2End }} · {{ rule.window3Start }}-{{ rule.window3End }} · {{ rule.window4Start }}-{{ rule.window4End }}</template></span>
            <ReTag :type="rule.locationEnabled === 1 ? 'warning' : 'info'" effect="plain">{{ rule.locationEnabled === 1 ? `区域 ${rule.radiusMeters}m` : "区域关闭" }}</ReTag>
            <ReTag :type="rule.skipHoliday === 1 ? 'success' : 'info'" effect="plain">{{ rule.skipHoliday === 1 ? "跳过节假日" : "不跳节假日" }}</ReTag>
            <ReButton type="primary" icon="Check" :loading="saving" @click="handleSaveRule(rule)">保存规则</ReButton>
          </div>
          <p v-if="!rules.length" class="att-empty">暂无打卡规则。</p>
        </div>
      </ReCard>

      <ReCard :padding="16" class="att-card">
        <ReSectionHead title="排班" description="按周生成（周一至周日），已有排班不覆盖；可逐条切换上班/休息。" />
        <div class="att-gen-row">
          <ReInputNumber v-model="scheduleUserId" :min="1" :controls="false" aria-label="排班用户 ID" />
          <ReInput v-model="weekStartInput" aria-label="周起始日期" />
          <ReButton type="primary" icon="Plus" :loading="generating" @click="handleGenerateWeek">生成本周排班</ReButton>
          <ReButton icon="RefreshRight" @click="loadSchedule">刷新排班</ReButton>
        </div>
        <div v-if="schedules.length" class="att-schedule-list">
          <div v-for="row in schedules" :key="row.id" class="att-schedule-row">
            <span>{{ row.scheduleDate }}</span>
            <span>{{ row.shiftName || "默认班次" }}</span>
            <span>应打 {{ row.checkinCount }} 次</span>
            <ReTag :type="row.isWorkday === 1 ? 'success' : 'info'" effect="plain">{{ row.isWorkday === 1 ? "上班" : "休息" }}</ReTag>
            <span v-if="row.leaveType" class="att-leave">请假：{{ row.leaveType }}</span>
            <ReButton layout="square" icon="Edit" tip="切换上班/休息" aria-label="切换上班休息" @click="handleToggleSchedule(row)" />
          </div>
        </div>
        <p v-else class="att-empty">暂无排班，先生成本周排班。</p>
      </ReCard>

      <ReCard :padding="16" class="att-card">
        <ReSectionHead title="打卡统计" description="应打只计上班日排班，节假日跳过日不计入应打。" />
        <div class="att-gen-row">
          <ReInput v-model="statsStart" aria-label="统计开始日期" />
          <ReInput v-model="statsEnd" aria-label="统计结束日期" />
          <ReButton icon="RefreshRight" @click="loadAll">刷新统计</ReButton>
        </div>
        <ReTable table-id="att-stats" :loader="loadStatsTable" :columns="statsColumns" :pagination="true" row-key="userId">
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
  </div>
</template>

<style scoped>
.att-manage {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px;
}

.att-card {
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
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

.att-rule-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.att-windows {
  color: var(--text-secondary);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.att-gen-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.att-schedule-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.att-schedule-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 9px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  font-size: 13px;
}

.att-leave {
  color: var(--status-warning);
}
</style>
