<script setup lang="ts">
/**
 * ReEmptyState — 空态 / 加载占位（兼容入口）
 *
 * <p>实现已统一到 {@link ReErrorState} 的 `type="empty" | "loading"`；
 * 本组件仅做 props/slots 映射，保留旧调用与文档。</p>
 */
import type { Component } from "vue";
import { computed } from "vue";
import ReErrorState from "../ReErrorState";

defineOptions({ name: "ReEmptyState", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    title?: string;
    description?: string;
    /** 图标组件（Element Plus 图标或自定义组件） */
    icon?: Component;
    iconSize?: number;
    loading?: boolean;
    size?: "compact" | "default" | "large";
  }>(),
  {
    title: "",
    description: "",
    icon: undefined,
    iconSize: 48,
    loading: false,
    size: "default",
  },
);

const resolvedSize = computed<"compact" | "default">(() =>
  props.size === "compact" ? "compact" : "default",
);
</script>

<template>
  <ReErrorState
    v-bind="$attrs"
    :type="props.loading ? 'loading' : 'empty'"
    :title="props.title"
    :description="props.description"
    :size="resolvedSize"
  >
    <template v-if="$slots.icon || props.icon" #icon>
      <slot name="icon">
        <component :is="props.icon" v-if="props.icon" :size="props.iconSize" />
      </slot>
    </template>
    <template v-if="$slots.title" #title><slot name="title" /></template>
    <template v-if="$slots.description" #description><slot name="description" /></template>
    <template v-if="$slots.default" #action><slot /></template>
  </ReErrorState>
</template>
