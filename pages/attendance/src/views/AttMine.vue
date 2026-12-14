<script setup lang="ts">
/**
 * 用户打卡页
 *
 * <p>展示今日应打窗口、已打进度与打卡动作。打卡写入由后端幂等去重
 * （用户+日期+窗口序号），前端连点只会命中同一窗口已有记录；
 * 节假日跳过/休息日由后端返回 {@code workdayRequired=false} 时明确提示，不伪造可打状态。</p>
 */
import { computed, onMounted, ref } from "vue";

import { message } from "@repo/core";
import { useUserStore } from "@repo/pinia";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTag from "@repo/ui/re-tag";
import { doCheckin, getToday } from "../api/attendanceApi";
import type { AttTodayState } from "../api/types";

const userStore = useUserStore();
const userId = computed(() =>
  userStore.userInfo?.userId ?? userStore.userInfo?.sysUserId ?? userStore.userId,
);

const today = ref<AttTodayState | null>(null);
const loading = ref(false);
const bootstrapped = ref(false);
const checking = ref(false);

const checkedSet = computed(() => new Set(today.value?.checkedSlots ?? []));

async function loadToday() {
  if (!userId.value) return;
  loading.value = true;
  try {
    const res = await getToday(userId.value);
    today.value = (res?.data ?? null) as AttTodayState | null;
  } catch {
    today.value = null;
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

async function handleCheckin() {
  if (!userId.value || checking.value || !today.value?.nextSlot) return;
  checking.value = true;
  try {
    let lat: number | null = null;
    let lng: number | null = null;
    // 区域开启时后端要求坐标；浏览器拒绝定位时明确报错，不用假坐标绕过。
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        if (!navigator.geolocation) {
          reject(new Error("浏览器不支持定位"));
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 });
      });
      lat = pos.coords.latitude;
      lng = pos.coords.longitude;
    } catch {
      // 未开启区域时允许无坐标打卡；开启时后端会拒绝并给出明确文案。
      lat = null;
      lng = null;
    }
    const res = await doCheckin(userId.value, lat, lng);
    const record = res?.data;
    if (record && !record.alreadyCheckedIn) {
      message.success(`打卡成功（第 ${record.slotNo} 次）`);
    } else if (record?.alreadyCheckedIn) {
      message.success(`已打卡（第 ${record.slotNo} 次），重复提交已忽略`);
    } else {
      message.warning(res?.msg ?? "打卡失败");
    }
    await loadToday();
  } catch (e) {
    message.error((e as Error)?.message ?? "打卡失败");
  } finally {
    checking.value = false;
  }
}

onMounted(() => {
  if (userId.value) void loadToday();
});
</script>

<template>
  <div class="att-page">
    <div class="att-head">
      <h1>打卡</h1>
      <p>按时间窗依次打卡，节假日与休息日由排班自动跳过。</p>
    </div>

    <ReSkeleton v-if="!bootstrapped" :rows="5" animated />
    <ReErrorState
      v-else-if="!today"
      size="compact"
      title="打卡状态加载失败"
      description="网络或服务暂时不可用，请重试。"
      retry-text="重试"
      @retry="loadToday"
    />
    <template v-else>
      <ReCard :padding="16" class="att-card">
        <div class="att-row">
          <span class="att-label">今日应打</span>
          <strong>{{ today.checkinCount }} 次</strong>
          <ReTag v-if="today.holidaySkip" type="info" effect="plain">节假日跳过</ReTag>
          <ReTag v-else-if="!today.workdayRequired" type="info" effect="plain">休息日</ReTag>
          <ReTag v-else-if="today.nextSlot == null" type="success" effect="plain">已打完</ReTag>
          <ReTag v-else type="warning" effect="plain">待打第 {{ today.nextSlot }} 次</ReTag>
        </div>

        <div class="att-slots">
          <span
            v-for="slot in Math.max(today.checkinCount, 1)"
            :key="slot"
            class="att-slot"
            :class="{ 'is-done': checkedSet.has(slot), 'is-next': today.nextSlot === slot }"
          >
            第 {{ slot }} 次
            <template v-if="checkedSet.has(slot)">✓</template>
          </span>
        </div>

        <p v-if="today.records.length" class="att-records">
          <span v-for="row in today.records" :key="row.recordId">
            第 {{ row.slotNo }} 次 {{ row.checkinTime || row.checkinDate || "" }}
            <template v-if="row.distanceMeters != null"> · 距中心 {{ row.distanceMeters }}m</template>
          </span>
        </p>
        <p v-else class="att-empty">今日暂无打卡记录。</p>

        <div class="att-actions">
          <ReButton
            type="primary"
            size="large"
            icon="Calendar"
            :loading="checking"
            :disabled="!today.workdayRequired || today.nextSlot == null || checking"
            @click="handleCheckin"
          >
            {{ today.nextSlot == null ? "今日已打完" : checking ? "打卡中…" : `打卡（第 ${today.nextSlot} 次）` }}
          </ReButton>
        </div>
      </ReCard>
    </template>
  </div>
</template>

<style scoped>
.att-page {
  padding: 16px;
}

.att-head {
  margin-bottom: 16px;
}

.att-head h1 {
  margin: 0 0 6px;
  font-size: 22px;
  color: var(--text-primary);
}

.att-head p {
  margin: 0;
  color: var(--text-secondary);
  font-size: 13px;
}

.att-card {
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.att-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.att-label {
  color: var(--text-secondary);
  font-size: 13px;
}

.att-slots {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.att-slot {
  padding: 6px 12px;
  color: var(--text-secondary);
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  font-size: 13px;
}

.att-slot.is-done {
  color: var(--status-success);
  border-color: color-mix(in srgb, var(--status-success) 40%, transparent);
}

.att-slot.is-next {
  color: var(--brand-600);
  border-color: var(--brand-500);
  font-weight: 700;
}

.att-records {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 0 14px;
  color: var(--text-secondary);
  font-size: 13px;
}

.att-empty {
  margin: 0 0 14px;
  color: var(--text-tertiary);
  font-size: 13px;
}

.att-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
