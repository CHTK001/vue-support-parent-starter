<script setup lang="ts">
/**
 * 签到统计卡片组件（颜色全走 koi 令牌，不再传 Tailwind 渐变类）
 */
import ReCard from "@repo/ui/re-card";

defineProps<{
  title: string;
  value: number;
  emoji: string;
}>();
</script>

<template>
  <ReCard hoverable :radius="16" :padding="20" class="signin-stat">
    <div class="relative flex items-center gap-4">
      <div class="signin-stat__icon">
        <span>{{ emoji }}</span>
      </div>
      <div>
        <div class="signin-stat__value">{{ value }}</div>
        <div class="signin-stat__title">{{ title }}</div>
      </div>
    </div>
  </ReCard>
</template>

<style scoped>
.signin-stat {
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
}

.signin-stat__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  flex-shrink: 0;
  border-radius: var(--radius-lg);
  background: var(--brand-gradient);
  color: var(--text-inverse);
  font-size: 20px;
  box-shadow: var(--shadow-sm);
}

.signin-stat__value {
  font-size: 24px;
  font-weight: 800;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.signin-stat__title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
</style>