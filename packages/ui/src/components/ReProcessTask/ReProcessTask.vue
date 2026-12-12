<script setup lang="ts">
/**
 * ReProcessTask — 过程任务浮层（兼容入口）
 *
 * <p>实现已统一到 `ReProgressDialog layout="floating"`；本组件只做转发，
 * 保留旧引用与文档，新代码请直接使用 ReProgressDialog。</p>
 */
import ReProgressDialog from "../ReProgressDialog";
import type { ProcessTaskData } from "../ReProgressDialog/types";

defineOptions({ name: "ReProcessTask", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    tasks: ProcessTaskData[];
    autoCollapse?: boolean;
  }>(),
  { autoCollapse: true },
);

const emit = defineEmits<{
  (e: "close", taskId: string): void;
}>();
</script>

<template>
  <ReProgressDialog
    v-bind="$attrs"
    layout="floating"
    :tasks="props.tasks"
    :auto-collapse="props.autoCollapse"
    @close="(taskId: string | undefined) => emit('close', taskId ?? '')"
  >
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
  </ReProgressDialog>
</template>
