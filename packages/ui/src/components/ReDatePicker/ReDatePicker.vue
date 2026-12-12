<script setup lang="ts">
// @ts-nocheck

// @ts-nocheck
/**
 * ReDatePicker —— 日期选择组件
 *
 * 透传 el-date-picker 全部能力（v-model + 主要 props）。
 *
 * 说明：原 `layout="modern"` 变体（layouts/Modern.vue）经审计确认全仓无人使用，
 * 已随统一表面方案移除；需要时从 backups/ui-unused-layouts-retire-20260926/ 取回。
 */
import { ref } from "vue";
import { ElDatePicker } from "element-plus";
// 日期选择器的按需样式：本组件直接 import ElDatePicker，宿主侧 unplugin-vue-components
// 看不到这个用法，缺这份 CSS 时范围选择器的原生 input 会露出浏览器默认边框/字号。
import "element-plus/es/components/date-picker/style/css";
import "../shared/modern-vars.css";

defineOptions({ name: "ReDatePicker", inheritAttrs: true });

const model = defineModel<string | number | Date | (string | number | Date)[] | null>({
  default: null,
});

/**
 * 内层 ElDatePicker 实例。
 *
 * <p>用途：数据库控制台的格内编辑要在挂载后「先聚焦再开面板」，
 * 必须能命令式调用 {@code focus()} / {@code handleOpen()}。
 * 本组件是纯透传壳，不暴露的话外层只能靠 CSS 选择器去点内部 input ——
 * 那既不可靠（面板是 teleport 的）也没法保证展开时机。</p>
 */
const pickerRef = ref<any>(null);

defineExpose({
  focus: () => pickerRef.value?.focus?.(),
  blur: () => pickerRef.value?.blur?.(),
  handleOpen: () => pickerRef.value?.handleOpen?.(),
  handleClose: () => pickerRef.value?.handleClose?.(),
});

withDefaults(
  defineProps<{
    type?: "year" | "month" | "date" | "dates" | "week" | "datetime" | "datetimerange" | "daterange" | "monthrange";
    placeholder?: string;
    startPlaceholder?: string;
    endPlaceholder?: string;
    format?: string;
    valueFormat?: string;
    clearable?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    size?: "large" | "default" | "small";
    rangeSeparator?: string;
    disabledDate?: (date: Date) => boolean;
    /**
     * 快捷选项。
     *
     * <p>value 的返回值既可能是单个 Date（date/datetime），也可能是「起止」元组
     * （daterange/datetimerange）——两种都是 el-date-picker 的合法契约，所以这里
     * 必须与运行时一致地同时接受，不能只声明单值分支（否则区间快捷项在类型层
     * 被拒，而运行时完全正常）。</p>
     */
    shortcuts?: Array<{
      text: string;
      value: Date | (() => Date) | [Date, Date] | (() => [Date, Date]);
    }>;
  }>(),
  {
    type: undefined,
    placeholder: undefined,
    startPlaceholder: undefined,
    endPlaceholder: undefined,
    format: undefined,
    valueFormat: undefined,
    clearable: false,
    disabled: false,
    readonly: false,
    size: undefined,
    rangeSeparator: undefined,
    disabledDate: undefined,
    shortcuts: undefined,
  },
);
</script>

<template>
  <!-- 透传 el-date-picker 全部能力 -->
  <ElDatePicker
    ref="pickerRef"
    class="re-date-picker"
    popper-class="koi-date-picker-popper"
    v-model="model"
    v-bind="$attrs"
    :type="type"
    :placeholder="placeholder"
    :start-placeholder="startPlaceholder"
    :end-placeholder="endPlaceholder"
    :format="format"
    :value-format="valueFormat"
    :clearable="clearable"
    :disabled="disabled"
    :readonly="readonly"
    :size="size"
    :range-separator="rangeSeparator"
    :disabled-date="disabledDate"
    :shortcuts="shortcuts"
  />
</template>

<style>
.re-date-picker {
  --re-date-height: var(--rm-height);
  --el-input-height: var(--re-date-height);
  --el-input-border-radius: var(--rm-radius);
}
.re-date-picker.el-input--small,
.re-date-picker.el-range-editor--small {
  --re-date-height: var(--rm-height-sm);
  --el-input-border-radius: var(--rm-radius-sm);
}
.re-date-picker.el-input--large,
.re-date-picker.el-range-editor--large { --re-date-height: var(--rm-height-lg); }
.re-date-picker.el-input { height: var(--re-date-height); }
.re-date-picker .el-input__wrapper,
.re-date-picker.el-range-editor.el-input__wrapper {
  box-sizing: border-box;
  height: var(--re-date-height) !important;
  min-height: var(--re-date-height) !important;
  padding-block: 0 !important;
  border-radius: var(--el-input-border-radius);
}
.re-date-picker .el-input__inner,
.re-date-picker .el-range-input { min-height: 0; line-height: normal !important; }
.re-date-picker .el-input__wrapper.is-focus,
.re-date-picker.el-range-editor.is-active {
  outline: none;
  box-shadow: 0 0 0 1px var(--el-input-border-color, var(--el-border-color)) inset;
}
.re-date-picker input:focus { outline: none; }
.el-form-item.is-error .re-date-picker .el-input__wrapper,
.el-form-item.is-error .re-date-picker.el-range-editor {
  box-shadow: 0 0 0 1px var(--el-color-danger) inset;
}

/* ---------- 日历弹层（teleport 到 body，必须用非 scoped 选择器） ---------- */
.koi-date-picker-popper.el-popper {
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
}
.koi-date-picker-popper .el-picker-panel {
  color: var(--text-primary);
  background: var(--bg-container);
  border-radius: var(--radius-md);
}
.koi-date-picker-popper .el-date-picker__header {
  color: var(--text-primary);
  border-bottom: 1px solid var(--border-subtle);
}
.koi-date-picker-popper .el-date-table th {
  color: var(--text-secondary);
  font-weight: 500;
}
.koi-date-picker-popper .el-date-table td.available:hover {
  color: var(--brand-600);
}
.koi-date-picker-popper .el-date-table td.current:not(.disabled) .el-date-table-cell__text {
  color: var(--text-inverse);
  background: var(--brand-500);
}
.koi-date-picker-popper .el-date-table td.today .el-date-table-cell__text {
  color: var(--brand-600);
}
.koi-date-picker-popper .el-picker-panel__footer {
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.koi-date-picker-popper .el-button--text {
  color: var(--brand-600);
}
</style>
