<script setup lang="ts">
/**
 * ReInputNumber —— 数字输入框组件
 *
 * 多种布局模式（与 ReSelect 等组件一致的分发模式）：
 *   - "modern" / "card"：现代化扁平数字输入框，**默认**；加减按钮左右分置
 *   - "el"：原生 el-input-number（默认）
 *
 * 用法：
 *   <ReInputNumber v-model="num" />                              <!-- modern（默认） -->
 *   <ReInputNumber layout="el" v-model="num" :min="0" />     <!-- 原生 -->
 */
import { computed, defineAsyncComponent, type VNode } from "vue";
import { ElInputNumber } from "element-plus";
import type { ReInputNumberControlsPosition, ReInputNumberLayout, ReInputNumberSize } from "./types";

/** modern 布局组件（按需异步加载） */
const ModernLayout = defineAsyncComponent(() => import("./layouts/Modern.vue"));

defineOptions({ name: "ReInputNumber", inheritAttrs: false });

const model = defineModel<number | null | undefined>({ default: undefined });

/** 兼容配置接口中的数值字符串；只在用户修改后回写数字，不在挂载时改动业务数据。 */
const numericModel = computed<number | null | undefined>({
  get: () => {
    const raw: unknown = model.value;
    if (raw === null || raw === undefined) return raw;
    if (raw === "") return undefined;
    const value = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(value) ? value : undefined;
  },
  set: (value) => { model.value = value; },
});

/** 真正提交后的值变化（业务侧用 @change 做「保存/校验」，不要再落到原生 change 事件上） */
const emit = defineEmits<{ change: [value: number | undefined] }>();

/** 统一回写并广播 change */
function applyValue(value: number | null | undefined): void {
  model.value = value;
  emit("change", value === null ? undefined : value);
}

const props = withDefaults(
  defineProps<{
    /** 布局模式：modern 或 card（现代化扁平数字输入框，默认）/ default（原生 el-input-number） */
    /** 布局模式：el（默认，原生 el-input-number）/ modern / card（modern 别名）；default 为 el 的历史别名 */
    layout?: ReInputNumberLayout;
    /** 最小值 */
    min?: number;
    /** 最大值 */
    max?: number;
    /** 步长 */
    step?: number;
    /** 是否必须为 step 的整数倍 */
    stepStrictly?: boolean;
    /** 精度（小数位数） */
    precision?: number;
    /** 占位符 */
    placeholder?: string;
    /** 禁用 */
    disabled?: boolean;
    /** 只读 */
    readonly?: boolean;
    /** 是否展示控制按钮 */
    controls?: boolean;
    /** 控制按钮位置 */
    controlsPosition?: ReInputNumberControlsPosition;
    /** 尺寸 */
    size?: ReInputNumberSize;
    /** modern 布局：前缀文本 */
    prefix?: string;
    /** modern 布局：后缀文本 */
    suffix?: string;
  }>(),
  {
    layout: "el",
    min: undefined,
    max: undefined,
    step: 1,
    stepStrictly: false,
    precision: undefined,
    placeholder: "",
    disabled: undefined,
    readonly: false,
    controls: true,
    controlsPosition: "",
    size: "default",
    prefix: "",
    suffix: "",
  },
);

/** 统一处理 modern / card 别名（card 为 modern 的向后兼容别名） */
const resolvedLayout = computed<"el" | "modern">(() => {
  const l = props.layout;
  if (l === "modern" || l === "card") return "modern";
  return "el";
});

/** 跟随原生输入的实际禁用状态，覆盖表单上下文仅触发子组件更新的情况。 */
function syncNativeDisabled(vnode: VNode): void {
  const root = vnode.component?.subTree.el ?? vnode.el;
  if (!(root instanceof Element)) return;
  const input = root.querySelector("input");
  if (input) input.setAttribute("aria-disabled", String(input.disabled));
}
</script>

<template>
  <!-- modern / card 布局：现代化扁平数字输入框（异步加载） -->
  <ModernLayout
    v-if="resolvedLayout === 'modern'"
    :model-value="numericModel"
    @update:model-value="(v: any) => applyValue(v)"
    v-bind="$attrs"
    :min="min"
    :max="max"
    :step="step"
    :step-strictly="stepStrictly"
    :precision="precision"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :controls="controls"
    :controls-position="controlsPosition"
    :size="size"
    :prefix="prefix"
    :suffix="suffix"
  />

  <!-- el 布局（默认）：原生 el-input-number -->
  <ElInputNumber
    v-else
    v-model="numericModel"
    v-bind="$attrs"
    @vue:mounted="syncNativeDisabled"
    @vue:updated="syncNativeDisabled"
    @change="(v: number | undefined) => emit('change', v)"
    :min="min"
    :max="max"
    :step="step"
    :step-strictly="stepStrictly"
    :precision="precision"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :controls="controls"
    :controls-position="(controlsPosition === 'right' ? 'right' : '') || undefined"
    :size="size"
  />
</template>

<style>
/* 高度统一 34px（与 ReInput / ReSelect 基线对齐）：
   el-input-number 内部 el-input 的 wrapper 是 content-box，默认会被 inner 撑到 44px，
   这里统一为 border-box + min-height 34px，inner 高度自适应。 */
.el-input-number .el-input__wrapper {
  box-sizing: border-box;
  min-height: 34px;
  height: auto;
}
.el-input-number .el-input__inner {
  height: auto !important;
  min-height: 24px !important;
  line-height: 24px !important;
}
/* small / large 变体保持 element 原有尺寸 */
.el-input-number--small .el-input__wrapper {
  min-height: 24px;
}
.el-input-number--large .el-input__wrapper {
  min-height: 40px;
}
</style>
