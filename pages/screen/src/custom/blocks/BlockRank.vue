<!--
  BlockRank —— 排行榜区块：TOP N 横向条形，按数值降序。

  纯 CSS 实现（不依赖图表库），数值文本随行展示。
-->
<script setup lang="ts">
import { computed } from "vue";
import { useBlockData } from "../useBlockData";
import { extractSeries, formatNumber } from "../blockData";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();
const { records, error, loading } = useBlockData(() => props.block);

const items = computed(() => {
  const limit = props.block.options?.limit ?? 10;
  const series = extractSeries(records.value, props.block)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit > 0 ? limit : 10);
  const max = series.length ? Math.max(...series.map((item) => Math.abs(item.value))) : 0;
  return series.map((item, index) => ({
    ...item,
    index: index + 1,
    text: formatNumber(item.value),
    percent: max > 0 ? Math.max(4, Math.round((Math.abs(item.value) / max) * 100)) : 0,
  }));
});
</script>

<template>
  <div class="bs-rank">
    <span v-if="error" class="bs-status__error">{{ error }}</span>
    <span v-else-if="loading" class="bs-status__hint">加载中…</span>
    <ul v-else-if="items.length" class="bs-rank__list">
      <li v-for="item in items" :key="`${item.index}-${item.label}`" class="bs-rank__item">
        <span class="bs-rank__index" :class="{ 'is-top': item.index <= 3 }">{{ item.index }}</span>
        <span class="bs-rank__label" :title="item.label">{{ item.label }}</span>
        <span class="bs-rank__track">
          <span class="bs-rank__bar" :style="{ width: item.percent + '%' }"></span>
        </span>
        <span class="bs-rank__value">{{ item.text }}</span>
      </li>
    </ul>
    <span v-else class="bs-status__hint">暂无数据</span>
  </div>
</template>

<style scoped>
.bs-rank {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.bs-rank__list {
  margin: 0;
  padding: 4px 2px;
  list-style: none;
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  height: 100%;
  gap: 4px;
}

.bs-rank__item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 20px;
}

.bs-rank__index {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: #7dd3fc;
  background: rgba(56, 189, 248, 0.12);
  font-variant-numeric: tabular-nums;
}

.bs-rank__index.is-top {
  color: #0b1326;
  background: linear-gradient(180deg, #7dd3fc, #38bdf8);
  font-weight: 600;
}

.bs-rank__label {
  flex: none;
  width: 34%;
  font-size: 12px;
  color: #cfe3ff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bs-rank__track {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: rgba(147, 180, 216, 0.14);
  overflow: hidden;
}

.bs-rank__bar {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: linear-gradient(90deg, #22d3ee, #818cf8);
  transition: width 0.6s var(--ease-out, ease-out);
}

.bs-rank__value {
  flex: none;
  width: 64px;
  text-align: right;
  font-size: 12px;
  color: #e8f4ff;
  font-variant-numeric: tabular-nums;
}
</style>
