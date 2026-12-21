<template>
  <span class="re-trend" :class="[`re-trend--${resolvedLayout}`, colorClass, { 're-trend--up': isUp, 're-trend--down': isDown }]">
    <span class="re-trend__badge">
      <svg width="12" height="12" viewBox="0 0 12 12" class="re-trend__arrow" aria-hidden="true">
        <polygon v-if="isUp" points="6,1 11,10 1,10" />
        <polygon v-if="isDown" points="6,11 1,2 11,2" />
      </svg>
    </span>
    <span class="re-trend__label">{{ formatted }}%</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";

interface Props {
  value: number;
  reverseColor?: boolean;
  /** 外观：modern（默认，胶囊底 + 图标徽标）/ el（旧版纯文字） */
  layout?: "el" | "modern";
  /** 布局切换过渡动画：不传跟随全局开关（`koi:ui:switch-animation`），false 直接切 */
  switchAnimation?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  reverseColor: false,
  layout: "modern",
});

const isUp = computed(() => props.value >= 0);
const isDown = computed(() => props.value < 0);
/** 归一化布局：不存在/非法的 layout 一律回落 el（纯文字兜底），不渲染未知修饰类 */
const resolvedLayout = computed<"el" | "modern">(() => (props.layout === "modern" ? "modern" : "el"));

const formatted = computed(() => {
  const abs = Math.abs(props.value);
  return abs.toFixed(1);
});

const colorClass = computed(() => {
  if (props.value >= 0) {
    return props.reverseColor ? "color-down" : "color-up";
  }
  return props.reverseColor ? "color-up" : "color-down";
});
</script>

<style scoped>
.re-trend {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
}

/* modern：胶囊底 + 图标徽标，适合仪表盘/统计卡 */
.re-trend--modern {
  gap: 5px;
  padding: 3px 9px 3px 4px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--bg-elevated);
  font-variant-numeric: tabular-nums;
}
.re-trend--modern .re-trend__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: var(--bg-container);
}
.re-trend--modern.color-up .re-trend__badge {
  background: color-mix(in srgb, var(--pulse-online) 14%, transparent);
}
.re-trend--modern.color-down .re-trend__badge {
  background: color-mix(in srgb, var(--pulse-alarm) 14%, transparent);
}
.re-trend__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.re-trend__arrow {
  flex-shrink: 0;
}
.re-trend.color-up {
  color: var(--pulse-online);
}
.re-trend.color-up .re-trend__arrow polygon {
  fill: var(--pulse-online);
}
.re-trend.color-down {
  color: var(--pulse-alarm);
}
.re-trend.color-down .re-trend__arrow polygon {
  fill: var(--pulse-alarm);
}
</style>
