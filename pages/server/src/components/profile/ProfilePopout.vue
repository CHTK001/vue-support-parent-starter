<script setup lang="ts">
/**
 * 「放大查看」弹窗按钮（可复用）。
 *
 * <p>页面里所有需要独立放大的区块都走这一个组件：一个方形图标按钮 + 一个 ReDialog，
 * 弹窗内容由调用方的默认插槽提供。这样各页面不必各自拼 `ReButton + ReDialog + 布尔量`，
 * 也不会出现有的区块能放大、有的不能。</p>
 *
 * <p>弹窗内容用 `destroy-on-close` 卸载，图表在弹窗关闭后不再持有实例与定时器；
 * 打开时按需重新挂载，宽高由调用方在插槽里自行指定。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";

const props = withDefaults(defineProps<{
  /** 弹窗是否打开 */
  modelValue: boolean;
  /** 弹窗标题 */
  title: string;
  /** 弹窗宽度 */
  width?: string;
  /** 按钮提示与无障碍名称 */
  tip?: string;
  /** 按钮图标 */
  icon?: string;
  /** 禁用（没有数据时按钮置灰，避免打开空弹窗） */
  disabled?: boolean;
}>(), {
  width: "1080px",
  tip: "放大查看",
  icon: "FullScreen",
  disabled: false,
});

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

const open = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit("update:modelValue", v),
});
</script>

<template>
  <ReButton
    :icon="icon"
    layout="square"
    :show-text="false"
    :title="tip"
    :tip="tip"
    :disabled="disabled"
    @click="open = true"
  />
  <ReDialog
    v-model="open"
    :title="title"
    :width="width"
    top="6vh"
    destroy-on-close
  >
    <slot />
  </ReDialog>
</template>
