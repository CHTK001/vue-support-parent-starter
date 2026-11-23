<script setup lang="ts">
/**
 * 顶栏告警角标（monitor 壳）
 *
 * 挂在 koi 顶栏的 #koi-header-extra 扩展槽（ReToolbar 预留：任意组件
 * `<Teleport to="#koi-header-extra">` 即可注入）。数据口径与工作台一致：
 * fetchAlarmEvents + isUnhandled（status=NEW）。
 *
 * 为什么需要「目标探测 + 响应式 Teleport」而不是直接 `<Teleport defer to="#koi-header-extra">`：
 * host 组件在 app.mount() 同步完成后立即挂到 body，而 koi 布局（含 ReToolbar）是
 * 异步 chunk，此刻 #koi-header-extra 尚未渲染；且用户可在主题设置切换布局，
 * 布局重建会带走 teleport 目标。因此先探测目标（每 200ms 一次，上限 15s），
 * 目标存在后把内容真正 teleport 进 header；探测完成前 v-show 隐藏，
 * 避免角标在 body 角落闪烁。目标永久缺失时自愈为「不显示」，不影响其它功能。
 *
 * tone 口径：P0/P1 → critical（红）、P2 → warning（橙）、其余 idle（灰），
 * 与告警中心级别分布一致（alarmLevel 归一化 P0~P4，未知回落 P3）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { Bell } from "@element-plus/icons-vue";
import {
  alarmLevel,
  fetchAlarmEvents,
  isUnhandled,
  type AlarmEvent,
} from "@pages/monitor/src/api/monitorApi";

const router = useRouter();

/** teleport 目标就绪标记：koi 布局渲染出 #koi-header-extra 前为 false */
const targetReady = ref(false);
let targetTimer: ReturnType<typeof setInterval> | undefined;

const alarms = ref<AlarmEvent[]>([]);
let pollTimer: ReturnType<typeof setInterval> | undefined;
/** 卸载后不再写状态：请求可能比组件活得久 */
let disposed = false;

async function refresh(): Promise<void> {
  try {
    const list = await fetchAlarmEvents();
    if (disposed) return;
    alarms.value = Array.isArray(list) ? list : [];
  } catch {
    if (!disposed) alarms.value = [];
  }
}

/** 未处理告警（NEW） */
const unhandled = computed(() => alarms.value.filter(isUnhandled));
const count = computed(() => unhandled.value.length);
const displayCount = computed(() => (count.value > 99 ? "99+" : String(count.value)));

/** P0/P1 → critical；P2 → warning；其余 idle */
const tone = computed<"critical" | "warning" | "idle">(() => {
  const hasLevel = (lv: string) => unhandled.value.some((e) => alarmLevel(e) === lv);
  if (hasLevel("P0") || hasLevel("P1")) return "critical";
  if (hasLevel("P2")) return "warning";
  return "idle";
});

/** 最新 5 条未处理告警（按触发时间倒序） */
const topAlerts = computed(() =>
  [...unhandled.value]
    .sort((a, b) =>
      String(b.msMonitorAlarmEventTriggerTime || "").localeCompare(
        String(a.msMonitorAlarmEventTriggerTime || ""),
      ),
    )
    .slice(0, 5),
);

const titleText = computed(() =>
  count.value > 0 ? `${count.value} 条未处理告警` : "暂无未处理告警",
);

/** 触发时间 → HH:mm */
function clockOf(v?: string): string {
  if (!v) return "";
  const d = new Date(String(v ?? "").replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function go(): void {
  void router.push("/alarms");
}

onMounted(() => {
  void refresh();
  pollTimer = setInterval(() => void refresh(), 60_000);
  // 目标探测：koi 布局 chunk 加载并渲染 ReToolbar 后 #koi-header-extra 才存在
  targetTimer = setInterval(() => {
    if (document.querySelector("#koi-header-extra")) {
      targetReady.value = true;
      if (targetTimer) clearInterval(targetTimer);
    }
  }, 200);
  setTimeout(() => {
    if (targetTimer) clearInterval(targetTimer);
  }, 15_000);
});

onBeforeUnmount(() => {
  disposed = true;
  if (pollTimer) clearInterval(pollTimer);
  if (targetTimer) clearInterval(targetTimer);
});
</script>

<template>
  <Teleport :to="targetReady ? '#koi-header-extra' : 'body'">
    <el-tooltip placement="bottom" :show-after="200">
      <template #content>
        <div class="header-alarm-badge__tip">
          <div class="header-alarm-badge__tip-title">{{ titleText }}</div>
          <ul v-if="topAlerts.length" class="header-alarm-badge__list">
            <li
              v-for="a in topAlerts"
              :key="a.id"
              class="header-alarm-badge__row"
              :class="`is-${alarmLevel(a).toLowerCase()}`"
            >
              <span class="header-alarm-badge__row-msg">
                {{ a.msMonitorAlarmEventMonitorName || "—" }} ·
                {{ a.msMonitorAlarmEventMetricName || "—" }}
              </span>
              <span class="header-alarm-badge__row-time">{{ clockOf(a.msMonitorAlarmEventTriggerTime) }}</span>
            </li>
          </ul>
          <div v-else class="header-alarm-badge__empty">当前无未处理告警</div>
        </div>
      </template>
      <div
        v-show="targetReady"
        class="header-alarm-badge"
        :class="`is-${tone}`"
        role="button"
        :tabindex="0"
        :aria-label="titleText"
        @click="go"
        @keydown.enter.prevent="go"
        @keydown.space.prevent="go"
      >
        <el-icon :size="17"><Bell /></el-icon>
        <span v-if="count > 0" class="header-alarm-badge__count">{{ displayCount }}</span>
      </div>
    </el-tooltip>
  </Teleport>
</template>

<style lang="scss" scoped>
.header-alarm-badge {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  color: var(--el-text-color-secondary);
  border-radius: var(--el-radius-md, 8px);
  cursor: pointer;
  transition:
    background 0.2s ease,
    color 0.2s ease;

  &:hover {
    color: var(--el-text-color-primary);
    background: var(--el-fill-color-light);
  }

  &.is-warning {
    color: var(--el-color-warning);
  }

  &.is-critical {
    color: var(--el-color-danger);
  }

  &:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--el-color-primary) 22%, transparent);
  }
}

.header-alarm-badge__count {
  position: absolute;
  top: 1px;
  right: 0;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  font-size: 10px;
  font-weight: 700;
  line-height: 15px;
  color: var(--el-color-white);
  text-align: center;
  background: var(--el-color-danger);
  border-radius: 8px;
}

.is-warning .header-alarm-badge__count {
  background: var(--el-color-warning);
}

.is-critical .header-alarm-badge__count {
  background: var(--el-color-danger);
}

.header-alarm-badge__tip {
  max-width: 320px;
  font-size: 12px;
}

.header-alarm-badge__tip-title {
  margin-bottom: 4px;
  font-weight: 600;
}

.header-alarm-badge__list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.header-alarm-badge__row {
  display: flex;
  gap: 8px;
  align-items: baseline;
  justify-content: space-between;
  padding: 2px 0;
}

.header-alarm-badge__row-msg {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-alarm-badge__row.is-p0 .header-alarm-badge__row-msg,
.header-alarm-badge__row.is-p1 .header-alarm-badge__row-msg {
  color: var(--el-color-danger);
}

.header-alarm-badge__row.is-p2 .header-alarm-badge__row-msg {
  color: var(--el-color-warning);
}

.header-alarm-badge__row-time {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}

.header-alarm-badge__empty {
  opacity: 0.75;
}

/* 动效降级 */
@media (prefers-reduced-motion: reduce) {
  .header-alarm-badge {
    transition: none;
  }
}
</style>