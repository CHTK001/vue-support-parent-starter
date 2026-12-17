<script setup lang="ts">
/**
 * 用户打卡页
 *
 * <p>展示今日应打窗口、已打进度与打卡动作。窗口状态（DONE/OPEN/UPCOMING/MISSED）
 * 与状态原因由后端 {@code AttTodayDTO} 给出，前端只展示不重算；
 * 区域开启时先取浏览器定位再打卡，定位失败明确报错，不用假坐标绕过；
 * 区域未开启时不发起定位请求。</p>
 */
import { computed, onMounted, onUnmounted, ref } from "vue";

import { message } from "@repo/core";
import { useUserStore } from "@repo/pinia";
import { idempotentKey, useIdempotentAction } from "@repo/utils";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReTag from "@repo/ui/re-tag";
import { doCheckin, getToday } from "../api/attendanceApi";
import type { AttTodayState, AttWindowItem } from "../api/types";

const userStore = useUserStore();
const userId = computed(() =>
  userStore.userInfo?.userId ?? userStore.userInfo?.sysUserId ?? userStore.userId,
);

const today = ref<AttTodayState | null>(null);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const locError = ref("");
const locAccuracy = ref<number | null>(null);
let refreshTimer: ReturnType<typeof setInterval> | null = null;

const checkedSet = computed(() => new Set(today.value?.checkedSlots ?? []));

/** 窗口列表：优先用后端 windows；旧后端无此字段时按 checkedSlots 推导（全部标 UPCOMING/DONE） */
const windows = computed<AttWindowItem[]>(() => {
  const t = today.value;
  if (!t) return [];
  if (t.windows?.length) return t.windows;
  return Array.from({ length: Math.max(t.checkinCount, 1) }, (_, i) => ({
    slotNo: i + 1,
    startTime: null,
    endTime: null,
    status: checkedSet.value.has(i + 1) ? "DONE" : "UPCOMING",
    locationRequired: !!t.locationRequired,
    recordId: null,
  }));
});

/**
 * 当前可打窗口：后端已按当前时间算出 OPEN。
 *
 * <p>按钮序号必须用它，不能取 {@code nextSlot}——nextSlot 是「首个未打」序号，
 * 而 {@code POST /attendance/checkin} 由后端 {@code matchSlot} 按当前时间命中窗口记账。
 * 「窗口1已错过、窗口2开放」时取 nextSlot 会显示「第 1 次」，点击却记第 2 次；
 * 只剩已错过窗口时还会发出必然返回「当前不在任何打卡时间窗内」的请求。</p>
 */
const openWindow = computed<AttWindowItem | null>(
  () => windows.value.find((w) => w.status === "OPEN") ?? null,
);

/** 下一个未开始窗口（仅用于「待开放」提示，不参与打卡判定） */
const nextUpcoming = computed<AttWindowItem | null>(
  () => windows.value.find((w) => w.status === "UPCOMING") ?? null,
);

/** 旧后端无 windows 字段：此时无法得知 OPEN（不猜时间窗），退回 nextSlot 判定 */
const legacyNoWindows = computed(() => !today.value?.windows?.length);

/** 可打卡 = 上班日 且（存在 OPEN 窗口，或旧后端下仍有未打序号） */
const canCheckin = computed(() => {
  const t = today.value;
  if (!t?.workdayRequired) return false;
  if (openWindow.value) return true;
  return legacyNoWindows.value && t.nextSlot != null;
});

/** 本次提交的幂等坐标（定位回填后由 handleCheckin 落定，键与提交同口径） */
const pendingKey = ref("");
const pendingLat = ref<number | null>(null);
const pendingLng = ref<number | null>(null);

/**
 * 前端幂等：重复点击 / 重挂载在浏览器侧拦下，后端 IdempotentFlow 再做权威兜底。
 * 键用「用户 + 预期窗口」与 handleCheckin 的提交 slot 同口径，不据此判定记账窗口（以后端 matchSlot 为准）。
 */
const { run: runCheckinIdempotent, pending: checking } = useIdempotentAction({
  key: () => pendingKey.value || "att:pending",
  ttl: 5000,
  store: "session",
  action: () => doCheckin(userId.value as string | number, pendingLat.value, pendingLng.value),
});

const checkinLabel = computed(() => {
  const t = today.value;
  if (!t) return "打卡";
  if (!t.workdayRequired) return "今日无需打卡";
  const open = openWindow.value;
  if (open) return `打卡（第 ${open.slotNo} 次）`;
  if (legacyNoWindows.value && t.nextSlot != null) return `打卡（第 ${t.nextSlot} 次）`;
  const upcoming = nextUpcoming.value;
  if (upcoming) return `待开放（第 ${upcoming.slotNo} 次）`;
  return t.nextSlot == null ? "今日已打完" : "当前不在打卡时间窗";
});

const statusReasonText = computed(() => {
  const r = today.value?.statusReason;
  switch (r) {
    case "HOLIDAY_SKIP": return "今日节假日，按规则跳过打卡";
    case "REST_DAY": return "今日为休息日，无需打卡";
    case "LEAVE": return "今日已请假，无需打卡";
    case "NO_SCHEDULE": return "今日无排班，按工作日口径判断";
    case "NO_RULE": return "尚未配置可用打卡规则，请联系管理员";
    default: return "";
  }
});

function windowTagType(status: string): "success" | "warning" | "info" | "danger" {
  if (status === "DONE") return "success";
  if (status === "OPEN") return "warning";
  if (status === "MISSED") return "danger";
  return "info";
}

function windowTagText(w: AttWindowItem): string {
  const range = w.startTime && w.endTime ? `${w.startTime}-${w.endTime}` : "";
  const label =
    w.status === "DONE" ? "已打" :
    w.status === "OPEN" ? "当前可打" :
    w.status === "MISSED" ? "已错过" : "未开始";
  return range ? `${label} ${range}` : label;
}

async function loadToday() {
  if (!userId.value) {
    // 识别不到登录用户（典型：刷新后用户信息未回填 / 登录态失效）时不能静默停下：
    // 原实现直接 return，bootstrapped 永远为 false，页面停在骨架屏且不发任何请求，
    // 用户只看到一片空白、也没有可重试入口。
    today.value = null;
    loadError.value = "未获取到当前登录用户，请重新登录后再试。";
    bootstrapped.value = true;
    return;
  }
  loading.value = true;
  try {
    const res = await getToday(userId.value);
    today.value = (res?.data ?? null) as AttTodayState | null;
  } catch {
    today.value = null;
    loadError.value = "网络或服务暂时不可用，请稍后重试；已打记录不会因此丢失。";
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

async function handleCheckin() {
  if (!userId.value || checking.value) return;
  // 只允许在 OPEN 窗口内打卡：后端按当前时间命中窗口记账，
  // nextSlot 只是首个未打序号，用它判定会发出必然被拒的请求。
  if (!canCheckin.value) {
    message.warning("当前不在任何打卡时间窗内");
    return;
  }
  locError.value = "";
  locAccuracy.value = null;
  let lat: number | null = null;
  let lng: number | null = null;
  // 仅区域开启时才取定位；未开启直接无坐标打卡，不多余地等浏览器定位。
  if (today.value?.locationRequired) {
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
      locAccuracy.value = Math.round(pos.coords.accuracy ?? 0);
    } catch (e) {
      locError.value = (e as Error)?.message ?? "定位失败";
      message.error(`定位失败：${locError.value}，已开启区域打卡时无法打卡`);
      return;
    }
  }
  // 幂等坐标：用户 + 今日 + 预期窗口（与按钮口径同步，键只防重、不定记账窗口）
  const targetSlot = openWindow.value?.slotNo ?? today.value?.nextSlot ?? 0;
  const todayDate = (today.value?.serverTime ?? "").slice(0, 10) || "today";
  pendingKey.value = idempotentKey("att", userId.value, todayDate, targetSlot);
  pendingLat.value = lat;
  pendingLng.value = lng;
  try {
    const { value: res, replayed } = await runCheckinIdempotent();
    if (replayed) {
      message.info("请勿重复打卡");
      return;
    }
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
  }
}

onMounted(() => {
  if (userId.value) void loadToday();
  // 每分钟刷新一次：跨窗口/跨日后状态自动跟随，不靠用户手动刷新
  refreshTimer = setInterval(() => { if (userId.value) void loadToday(); }, 60000);
});

onUnmounted(() => {
  if (refreshTimer) clearInterval(refreshTimer);
});
</script>

<template>
  <div class="system-page">
    <div class="system-page__header">
      <div>
        <p class="system-page__title">打卡</p>
        <p class="system-page__subtitle">按时间窗依次打卡，节假日与休息日由排班自动跳过。</p>
      </div>
      <div class="system-page__actions">
        <ReButton icon="Refresh" :loading="!bootstrapped" @click="loadToday">刷新状态</ReButton>
      </div>
    </div>

    <ReSkeleton v-if="!bootstrapped" :rows="5" animated />
    <ReErrorState
      v-else-if="!today"
      size="compact"
      title="打卡状态加载失败"
      :description="loadError || '网络或服务暂时不可用，请重试。'"
      retry-text="重试"
      @retry="loadToday"
    />
    <template v-else>
      <ReCard :padding="16" :is-flex="false" class="system-page__card">
        <div class="att-row">
          <span class="att-label">今日应打</span>
          <strong>{{ today.checkinCount }} 次</strong>
          <ReTag type="info" effect="plain" data-cap-note="未实测徽标">定位与打卡待真机复验</ReTag>
          <ReTag v-if="today.holidaySkip" type="info" effect="plain">节假日跳过</ReTag>
          <ReTag v-else-if="!today.workdayRequired" type="info" effect="plain">休息日</ReTag>
          <ReTag v-else-if="openWindow" type="warning" effect="plain">当前可打第 {{ openWindow.slotNo }} 次<template v-if="openWindow.startTime && openWindow.endTime"> · {{ openWindow.startTime }}-{{ openWindow.endTime }}</template></ReTag>
          <ReTag v-else-if="nextUpcoming" type="info" effect="plain">待开放第 {{ nextUpcoming.slotNo }} 次<template v-if="nextUpcoming.startTime"> · {{ nextUpcoming.startTime }} 开始</template></ReTag>
          <ReTag v-else type="success" effect="plain">已打完</ReTag>
          <ReTag v-if="today.locationRequired" type="warning" effect="plain">需定位</ReTag>
          <ReTag v-if="today.holidayProviderAvailable === false" type="info" effect="plain">节假日数据源未接入</ReTag>
        </div>

        <p v-if="statusReasonText" class="att-reason">{{ statusReasonText }}</p>
        <p v-if="locError" class="att-loc-error" role="alert">定位失败：{{ locError }}</p>
        <p v-else-if="locAccuracy != null" class="att-loc-ok">定位精度约 {{ locAccuracy }} 米</p>

        <div class="att-slots">
          <span
            v-for="win in windows"
            :key="win.slotNo"
            class="att-slot"
            :class="{ 'is-done': win.status === 'DONE', 'is-open': win.status === 'OPEN', 'is-missed': win.status === 'MISSED' }"
          >
            第 {{ win.slotNo }} 次 · {{ windowTagText(win) }}
            <template v-if="win.status === 'DONE'">✓</template>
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
            :disabled="!canCheckin || checking"
            @click="handleCheckin"
          >
            {{ checking ? "打卡中…" : checkinLabel }}
          </ReButton>
        </div>
      </ReCard>
    </template>
  </div>
</template>

<style scoped>
/* 页面骨架复用 pages/system 的 system-page 通用类（system-page.css）：
 * 根纵向 flex + 16px 间距，页头两行标题，卡片同款圆角/描边/底色。
 * 这里只保留打卡内容自己的排版（时段胶囊、记录、操作行）。 */
.system-page__card {
  flex: 0 0 auto;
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

.att-reason {
  margin: 0 0 10px;
  color: var(--text-secondary);
  font-size: 13px;
}

.att-loc-error {
  margin: 0 0 10px;
  color: var(--status-danger, var(--text-secondary));
  font-size: 13px;
}

.att-loc-ok {
  margin: 0 0 10px;
  color: var(--text-tertiary);
  font-size: 12px;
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

.att-slot.is-open {
  color: var(--brand-600);
  border-color: var(--brand-500);
  font-weight: 700;
}

.att-slot.is-missed {
  color: var(--status-danger, var(--text-secondary));
  border-color: color-mix(in srgb, var(--status-danger, var(--text-secondary)) 40%, transparent);
  text-decoration: line-through;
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
