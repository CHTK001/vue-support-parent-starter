<script setup lang="ts">
/**
 * ReSettingRow —— 设置项行。
 *
 * <p>左侧标题 + 说明，右侧控件（switch / select / text / number，或用 #control 插槽
 * 放任意控件），可选「恢复默认」入口。配合 ReDialog layout="settings" 组成设置面板，
 * 也可以单独放进任意卡片使用。</p>
 *
 * <pre>
 *   &lt;ReSettingRow label="恢复上次的目录" description="启动时重新打开上次的目录和标签页"&gt;
 *     &lt;ReSwitch v-model="restore" /&gt;
 *   &lt;/ReSettingRow&gt;
 * </pre>
 */
import { computed } from "vue";
import ReIcon from "../../ReIcon";
import ReSwitch from "../../ReSwitch";
import ReSelect from "../../ReSelect";
import ReInput from "../../ReInput";
import ReInputNumber from "../../ReInputNumber";
import type { ReSettingRowControl, ReSettingRowOption } from "./types";

defineOptions({ name: "ReSettingRow" });

const props = withDefaults(
  defineProps<{
    /** 行标题 */
    label: string;
    /** 标题下方说明（长文案） */
    description?: string;
    /** 标题旁问号提示（短文案，原生 title） */
    tip?: string;
    /** 内置控件类型；不传且没有 #control 插槽时只渲染说明 */
    control?: ReSettingRowControl;
    /** 控件值（v-model） */
    modelValue?: boolean | string | number;
    /** select 候选 */
    options?: ReSettingRowOption[];
    /** text 占位 */
    placeholder?: string;
    /** text / select 是否可清除 */
    clearable?: boolean;
    /** number 最小值 */
    min?: number;
    /** number 最大值 */
    max?: number;
    /** number 步长 */
    step?: number;
    /** 控件与「恢复默认」都禁用 */
    disabled?: boolean;
    /** 是否显示「恢复默认」 */
    resettable?: boolean;
    /** 「恢复默认」文案 */
    resetText?: string;
    /** 危险操作：恢复默认标红 */
    danger?: boolean;
  }>(),
  {
    description: "",
    tip: "",
    control: undefined,
    modelValue: undefined,
    options: () => [],
    placeholder: "",
    clearable: false,
    min: undefined,
    max: undefined,
    step: undefined,
    disabled: false,
    resettable: false,
    resetText: "恢复默认",
    danger: false,
  },
);

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean | string | number): void;
  (e: "reset"): void;
}>();

/** ReSwitch 需要严格的布尔值 */
const selectOptions = computed(() =>
  (props.options ?? []).flatMap((option) =>
    typeof option.value === "boolean"
      ? []
      : [{ value: option.value, label: option.label, disabled: option.disabled }],
  ),
);

const boolValue = computed(() => Boolean(props.modelValue));

function update(value: boolean | string | number): void {
  emit("update:modelValue", value);
}

function onReset(): void {
  if (props.disabled) return;
  emit("reset");
}
</script>

<template>
  <div class="re-setting-row" :class="{ 'is-disabled': disabled }">
    <div class="re-setting-row__main">
      <span class="re-setting-row__label">
        <slot name="label">{{ label }}</slot>
        <span v-if="tip" class="re-setting-row__tip" :title="tip" aria-hidden="true">
          <ReIcon name="InfoFilled" :size="12" />
        </span>
      </span>
      <span v-if="description || $slots.description" class="re-setting-row__desc">
        <slot name="description">{{ description }}</slot>
      </span>
    </div>

    <div class="re-setting-row__side">
      <button
        v-if="resettable"
        type="button"
        class="re-setting-row__reset"
        :class="{ 'is-danger': danger }"
        :disabled="disabled"
        @click="onReset"
      >
        {{ resetText }}
      </button>

      <div class="re-setting-row__control">
        <slot name="control" :value="modelValue" :update="update">
          <ReSwitch
            v-if="control === 'switch'"
            :model-value="boolValue"
            :disabled="disabled"
            @update:model-value="(v: boolean | string | number) => update(v)"
          />
          <ReSelect
            v-else-if="control === 'select'"
            :model-value="modelValue as string | number"
            :options="selectOptions"
            :clearable="clearable"
            :disabled="disabled"
            @update:model-value="(v: string | number | (string | number)[] | null) => { if (v !== null && !Array.isArray(v)) update(v); }"
          />
          <ReInput
            v-else-if="control === 'text'"
            :model-value="String(modelValue ?? '')"
            :placeholder="placeholder"
            :clearable="clearable"
            :disabled="disabled"
            @update:model-value="(v: string | number | null | undefined) => update(v ?? '')"
          />
          <ReInputNumber
            v-else-if="control === 'number'"
            :model-value="typeof modelValue === 'number' ? modelValue : undefined"
            :min="min"
            :max="max"
            :step="step"
            :disabled="disabled"
            @update:model-value="(v: number | null | undefined) => update(v ?? 0)"
          />
        </slot>
      </div>
    </div>
  </div>
</template>

<style scoped>
.re-setting-row {
  display: flex;
  align-items: flex-start;
  gap: 18px;
  padding: 11px 16px;
  border-radius: var(--radius-md, 8px);
  transition: background var(--duration-fast, 0.15s) ease;
}

.re-setting-row:hover {
  background: var(--bg-hover, var(--el-fill-color-light));
}

.re-setting-row.is-disabled {
  opacity: 0.6;
}

.re-setting-row__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.re-setting-row__label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-primary);
  font-size: 13px;
  line-height: 20px;
}

.re-setting-row__tip {
  display: inline-flex;
  color: var(--text-tertiary);
  cursor: help;
}

.re-setting-row__desc {
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.55;
}

.re-setting-row__side {
  display: flex;
  align-items: center;
  flex: none;
  gap: 10px;
  padding-top: 1px;
}

.re-setting-row__control {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 150px;
}

.re-setting-row__reset {
  padding: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 20px;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.re-setting-row__reset:hover:not(:disabled) {
  color: var(--brand-500);
}

.re-setting-row__reset.is-danger:hover:not(:disabled) {
  color: var(--el-color-danger);
}

.re-setting-row__reset:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.re-setting-row__reset:focus-visible {
  outline: none;
  box-shadow: inset 0 -1px 0 var(--brand-500);
}
</style>
