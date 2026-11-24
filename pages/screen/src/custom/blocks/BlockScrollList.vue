<!--
  BlockScrollList —— 滚动列表区块：时间线 / 动态轮播。

  列表多于可视容量时做 CSS 无缝上滚（内容复制一份循环位移）；不足时静态展示。
  行文本取 labelKey（缺省退化为记录首个非数值字段）。
-->
<script setup lang="ts">
import { computed } from "vue";
import { useBlockData } from "../useBlockData";
import { recordLabel } from "../blockData";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();
const { records, error, loading } = useBlockData(() => props.block);

const lines = computed<string[]>(() => {
  const limit = props.block.options?.limit ?? 0;
  const list = records.value.map((record, index) => {
    const label = recordLabel(record, props.block.options?.labelKey);
    return `${String(index + 1).padStart(2, "0")}  ${label}`;
  });
  return limit > 0 ? list.slice(0, limit) : list;
});

/** 行数足够多才滚动（保守阈值：>6 行） */
const scrolling = computed(() => lines.value.length > 6);

/** 滚动时内容复制一份做无缝循环 */
const renderLines = computed(() => {
  const base = lines.value;
  return scrolling.value ? [...base, ...base] : base;
});
</script>

<template>
  <div class="bs-scroll">
    <span v-if="error" class="bs-status__error">{{ error }}</span>
    <span v-else-if="loading" class="bs-status__hint">加载中…</span>
    <div v-else-if="lines.length" class="bs-scroll__viewport">
      <ul class="bs-scroll__list" :class="{ 'is-scrolling': scrolling }">
        <li v-for="(line, index) in renderLines" :key="index" :aria-hidden="index >= lines.length">{{ line }}</li>
      </ul>
    </div>
    <span v-else class="bs-status__hint">暂无数据</span>
  </div>
</template>

<style scoped>
.bs-scroll {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.bs-scroll__viewport {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.bs-scroll__list {
  margin: 0;
  padding: 2px;
  list-style: none;
}

.bs-scroll__list li {
  padding: 5px 6px;
  font-size: 12px;
  color: #cfe3ff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-bottom: 1px dashed rgba(147, 180, 216, 0.12);
}

.bs-scroll__list.is-scrolling {
  animation: bs-scroll-roll 16s linear infinite;
}

@keyframes bs-scroll-roll {
  from {
    transform: translateY(0);
  }
  to {
    /* 列表复制了两份，位移一份高度即无缝循环 */
    transform: translateY(-50%);
  }
}
</style>
