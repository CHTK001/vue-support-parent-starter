<script setup lang="ts">
/**
 * ReInputNumber —— 数字输入框组件
 *
 * 多种布局模式（与 ReSelect 等组件一致的分发模式）：
 *   - "el"：原生 el-input-number，**默认**
 *   - "modern" / "card"：现代化扁平数字输入框，加减按钮左右分置
 *
 * 用法：
 *   <ReInputNumber v-model="num" />                          <!-- el（默认） -->
 *   <ReInputNumber layout="modern" v-model="num" :min="0" /> <!-- 扁平 -->
 */
import { computed, defineAsyncComponent, type VNode } from "vue";
import { ElInputNumber } from "element-plus";
// 数字输入框的按需样式：本组件直接 import ElInputNumber，宿主侧 unplugin-vue-components
// 看不到这种用法，缺这份 CSS 时步进按钮没有 position/width/背景，会退化成两个裸图标
// 挤在输入框上方（根节点被撑高、字段错位）。与 ReDatePicker / ReSegmented 同一口径。
import "element-plus/es/components/input-number/style/css";
import "../shared/modern-vars.css";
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
    class="re-input-number"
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
/* el 布局外框尺寸，与 ReInput / ReDatePicker / ReSelect 同一套三档（36 / 28 / 44）。
 *
 * 命名空间必须是 .re-input-number：这里此前写的是裸 .el-input-number，
 * 那组规则会泄漏到全站每一个原生 el-input-number（主题配置、业务表单自带的），
 * 把它们统一钉成 34px，small / large 档也一并失效。
 *
 * 另外两处易踩的坑：
 *   1. --el-input-height 由 .el-input 自己声明（= --el-component-size，32px），
 *      必须打在 .el-input 上才能压过它，打在根节点上会被内层覆盖；
 *   2. 左右内边距不能覆盖 —— EP 用 42px 给绝对定位的加减按钮让位，
 *      把 padding 改成 12px 会让数字直接压到按钮底下。 */
.re-input-number {
  --re-input-number-height: var(--rm-height);
  --re-input-number-radius: var(--rm-radius);
}
.re-input-number.el-input-number--small {
  --re-input-number-height: var(--rm-height-sm);
  --re-input-number-radius: var(--rm-radius-sm);
}
.re-input-number.el-input-number--large {
  --re-input-number-height: var(--rm-height-lg);
  --re-input-number-radius: var(--rm-radius-lg);
}
/* EP 的 .el-input 自己声明 --el-input-height / --el-input-border-radius（32px / 8px），
   这两条必须打在它自己身上才压得住；步进按钮是它的兄弟节点，读不到这两个变量，
   所以组件统一走自己的 --re-input-number-* 再转接一层。 */
.re-input-number .el-input {
  --el-input-height: var(--re-input-number-height);
  --el-input-border-radius: var(--re-input-number-radius);
}

.re-input-number .el-input__wrapper {
  box-sizing: border-box;
  min-height: var(--re-input-number-height) !important;
  height: var(--re-input-number-height) !important;
  padding-block: 0 !important;
}

/* 内容高度跟随外框；线高交给浏览器居中，不再用 24px 把文字顶到上沿 */
.re-input-number .el-input__inner {
  height: 100%;
  min-height: 0;
  line-height: normal !important;
}

/* 步进按钮的外侧圆角跟随外框，避免右边出现「外框 12px、按钮 8px」的两道弧 */
.re-input-number .el-input-number__decrease {
  border-radius: var(--re-input-number-radius) 0 0 var(--re-input-number-radius);
}
.re-input-number .el-input-number__increase {
  border-radius: 0 var(--re-input-number-radius) var(--re-input-number-radius) 0;
}
.re-input-number.is-controls-right .el-input-number__decrease {
  border-radius: 0 0 var(--re-input-number-radius) 0;
}
.re-input-number.is-controls-right .el-input-number__increase {
  border-radius: 0 var(--re-input-number-radius) 0 0;
}
/* controls-position="right" 的上下两半：EP 写死 15px，按 32px 外框正好对半；
   外框抬到 36 / 28 / 44 后要按外框重新对半，否则中间露出一道 4px 缺口。 */
.re-input-number.is-controls-right .el-input-number__increase,
.re-input-number.is-controls-right .el-input-number__decrease {
  --el-input-number-controls-height: calc((var(--re-input-number-height) - 2px) / 2);
}
</style>
