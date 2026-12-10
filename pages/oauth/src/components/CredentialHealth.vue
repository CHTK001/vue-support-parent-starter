<!-- 凭据健康度：环形容器 + 分状态计数（数据同源于 summarize） -->
<template>
  <section class="ch" aria-label="凭据健康度">
    <header class="ch__head">
      <span class="ch__title">凭据健康度</span>
    </header>
    <div class="ch__body">
      <div class="ch__ring" :style="ringStyle" role="img" :aria-label="`${healthy} / ${total} 可用凭据`">
        <div class="ch__ring-inner">
          <strong class="ch__ratio">{{ healthy }}</strong>
          <span class="ch__ratio-sub">/ {{ total }}</span>
        </div>
      </div>
      <ul class="ch__legend">
        <li><span class="ch__dot ch__dot--ok" />有效 <strong>{{ counts.ok }}</strong></li>
        <li><span class="ch__dot ch__dot--soon" />即将到期 <strong>{{ counts.soon }}</strong></li>
        <li><span class="ch__dot ch__dot--quota" />额度用尽 <strong>{{ counts.quota }}</strong></li>
        <li><span class="ch__dot ch__dot--expired" />已过期 <strong>{{ counts.expired }}</strong></li>
        <li><span class="ch__dot ch__dot--off" />已停用 <strong>{{ counts.off }}</strong></li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { CredentialSummary } from "../utils/credential";

const props = defineProps<{
  counts: CredentialSummary;
}>();

const total = computed(() => props.counts.total);
const healthy = computed(() => props.counts.healthy);

/** 健康占比（无数据时 0） */
const ratio = computed(() => (total.value > 0 ? healthy.value / total.value : 0));

/** conic-gradient 画环：品牌色占健康部分，其余留底色 */
const ringStyle = computed(() => {
  const deg = Math.round(ratio.value * 360);
  return {
    background: `conic-gradient(var(--brand-500) 0deg ${deg}deg, var(--bg-fill) ${deg}deg 360deg)`,
  };
});
</script>

<style scoped>
.ch {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}

.ch__title {
  font-size: 12px;
  color: var(--text-tertiary);
}

.ch__body {
  display: flex;
  align-items: center;
  gap: 20px;
}

.ch__ring {
  position: relative;
  flex: 0 0 auto;
  width: 92px;
  height: 92px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ch__ring-inner {
  display: flex;
  align-items: baseline;
  gap: 2px;
  width: 68px;
  height: 68px;
  border-radius: 50%;
  background: var(--bg-container);
  align-items: center;
  justify-content: center;
}

.ch__ratio {
  font-size: 22px;
  font-weight: 600;
  color: var(--text-primary);
}

.ch__ratio-sub {
  font-size: 12px;
  color: var(--text-tertiary);
}

.ch__legend {
  display: grid;
  grid-template-columns: 1fr;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: var(--text-secondary);
}

.ch__legend li {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ch__legend strong {
  margin-left: auto;
  color: var(--text-primary);
  font-weight: 600;
}

.ch__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.ch__dot--ok {
  background: var(--pulse-online);
}
.ch__dot--soon {
  background: var(--pulse-unknown);
}
.ch__dot--expired {
  background: var(--pulse-alarm);
}
.ch__dot--quota {
  background: var(--sev-p2-text);
}
.ch__dot--off {
  background: var(--pulse-offline);
}
</style>
