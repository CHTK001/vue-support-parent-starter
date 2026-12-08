<!--
  页面顶部统计摘要（统一渲染 ReStatsCard）。

  <p>保留对外 props（items/scope/loading）不变：13 处消费页面无需改动即可切换到
  `@repo/ui/re-stats-card` 的标准统计卡。卡片不可点击，tone 只映射为数值颜色，
  不升级成告警边框，避免改变既有业务语义；scope 作为卡片组上方的口径说明。</p>
-->
<script setup lang="ts">
import { computed } from "vue";
import ReStatsCard, { type ReStatsCardItem } from "@repo/ui/re-stats-card";

const props = defineProps<{
  items: ReadonlyArray<{ label: string; value: string | number | null; unit?: string; tone?: string }>;
  scope: string;
  loading?: boolean;
}>();

/** tone → 数值颜色；neutral/info/空不设色，保持默认前景色。 */
const TONE_COLOR: Record<string, string> = {
  brand: "var(--brand-500)",
  primary: "var(--brand-500)",
  success: "var(--status-success)",
  warning: "var(--el-color-warning)",
  danger: "var(--sev-p0-text)",
};

/** items → ReStatsCard 条目；loading 时数值显示 —，避免先闪一帧 0 冒充真实值。 */
const cards = computed<ReStatsCardItem[]>(() =>
  props.items.map((item) => {
    const color = item.tone ? TONE_COLOR[item.tone] : undefined;
    return {
      key: item.label,
      title: item.label,
      value: props.loading ? "—" : (item.value ?? "—"),
      unit: props.loading ? undefined : item.unit,
      valueColor: color,
      animate: !props.loading,
    };
  }),
);
</script>

<template>
  <section class="pay-summary" :aria-label="scope" :aria-busy="loading">
    <ReStatsCard :list="cards" :clickable="false" :duration="400" />
  </section>
</template>
