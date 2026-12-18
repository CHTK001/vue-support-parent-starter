<script setup lang="ts">
/**
 * 主区标题行（Argus `perf_head`）：26px 标题 + 可选「概览 / 详情」分段控件 + 右侧 15px 型号。
 */
import type { DevicePage } from "./types";

withDefaults(defineProps<{
  title: string;
  model?: string;
  /** 传入时渲染「概览 / 详情」分段控件；不传则只有标题与型号 */
  page?: DevicePage | null;
}>(), { model: "", page: null });

const emit = defineEmits<{ "update:page": [page: DevicePage] }>();
</script>

<template>
  <header class="pv-head">
    <div class="pv-head__main">
      <h3 class="pv-title" :title="title">{{ title }}</h3>
      <div v-if="page" class="pv-tabs" role="tablist" aria-label="视图切换">
        <button
          type="button"
          role="tab"
          class="pv-tabs__btn"
          :class="{ 'is-on': page === 'overview' }"
          :aria-selected="page === 'overview'"
          @click="emit('update:page', 'overview')"
        >概览</button>
        <button
          type="button"
          role="tab"
          class="pv-tabs__btn"
          :class="{ 'is-on': page === 'details' }"
          :aria-selected="page === 'details'"
          @click="emit('update:page', 'details')"
        >详情</button>
      </div>
    </div>
    <span v-if="model" class="pv-model" :title="model">{{ model }}</span>
  </header>
</template>

<style scoped lang="scss">
@use "./_perf-kit.scss";
</style>
