<!--
  BlockImage —— 图片区块：单图展示，可配轮询刷新（加时间戳防缓存）。

  URL 取 source.url；fit 取 options.fit（contain / cover / fill）。
  加载失败显示错误态，不拿占位图充数。
-->
<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();

const tick = ref(0);
const failed = ref(false);
let timer: number | null = null;

const baseUrl = computed(() => (props.block.source?.url ?? "").trim());
const fit = computed(() => props.block.options?.fit ?? "contain");
const intervalSec = computed(() => props.block.source?.intervalSec ?? 0);

/** 刷新时加时间戳绕过缓存（URL 已带 query 用 & 追加） */
const src = computed(() => {
  if (!baseUrl.value || tick.value === 0) {
    return baseUrl.value;
  }
  const bust = baseUrl.value.includes("?") ? "&" : "?";
  return `${baseUrl.value}${bust}_bs_t=${tick.value}`;
});

watch(
  () => [baseUrl.value, intervalSec.value] as const,
  ([, interval]) => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (interval > 0) {
      timer = window.setInterval(() => {
        tick.value += 1;
      }, interval * 1000);
    }
  },
  { immediate: true },
);

onUnmounted(() => {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
});
</script>

<template>
  <div class="bs-image">
    <img
      v-if="baseUrl && !failed"
      :src="src"
      class="bs-image__img"
      :style="{ objectFit: fit }"
      alt=""
      loading="lazy"
      @error="failed = true"
      @load="failed = false"
    />
    <span v-else-if="failed" class="bs-status__error">图片加载失败</span>
    <span v-else class="bs-status__hint">未配置图片地址</span>
  </div>
</template>

<style scoped>
.bs-image {
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.bs-image__img {
  max-width: 100%;
  max-height: 100%;
  width: 100%;
  height: 100%;
}
</style>
