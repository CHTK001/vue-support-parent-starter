<script setup lang="ts">
import { computed, nextTick, ref, type ComponentPublicInstance, type VNode } from "vue";
import ReIcon from "../ReIcon/theme/default/ReIcon.vue";
import type { ReButtonGroupOption } from "./types";

defineOptions({ name: "ReButtonGroup" });

const props = withDefaults(
  defineProps<{
    modelValue: string;
    options: ReButtonGroupOption[];
    ariaLabel: string;
    iconOnly?: boolean;
    /** 布局：el（默认）/ compact（紧凑，等价于 density="compact"） */
    layout?: "el" | "compact";
    density?: "default" | "compact";
    disabled?: boolean;
    notifyOnReselect?: boolean;
  }>(),
  {
    iconOnly: false,
    layout: "el",
    density: "default",
    disabled: false,
    notifyOnReselect: false,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
  change: [value: string];
}>();

defineSlots<{
  icon?: (props: { option: ReButtonGroupOption }) => VNode[];
}>();

const buttonRefs = ref<Array<HTMLButtonElement | undefined>>([]);
/** 布局优先：layout=compact 视同 density=compact，density 保留旧写法 */
const effectiveDensity = computed(() => (props.layout === "compact" ? "compact" : props.density));
const enabledIndices = computed(() =>
  props.options.flatMap((option, index) => (option.disabled ? [] : [index])),
);
const tabStopIndex = computed(() => {
  const selectedIndex = props.options.findIndex(
    (option) => option.value === props.modelValue && !option.disabled,
  );
  return selectedIndex >= 0 ? selectedIndex : enabledIndices.value[0];
});

function setButtonRef(element: unknown, index: number): void {
  buttonRefs.value[index] = element instanceof HTMLButtonElement ? element : undefined;
}

function selectOption(option: ReButtonGroupOption): void {
  if (props.disabled || option.disabled) return;
  if (option.value === props.modelValue) {
    if (props.notifyOnReselect) emit("change", option.value);
    return;
  }
  emit("update:modelValue", option.value);
  emit("change", option.value);
}

function onKeydown(event: KeyboardEvent, index: number): void {
  const direction = ["ArrowRight", "ArrowDown"].includes(event.key)
    ? 1
    : ["ArrowLeft", "ArrowUp"].includes(event.key)
      ? -1
      : 0;
  if (!direction && event.key !== "Home" && event.key !== "End") return;

  const choices = enabledIndices.value;
  if (props.disabled || choices.length === 0) return;
  event.preventDefault();

  const position = choices.indexOf(index);
  const nextPosition =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? choices.length - 1
        : position < 0
          ? direction > 0
            ? 0
            : choices.length - 1
          : (position + direction + choices.length) % choices.length;
  const nextIndex = choices[nextPosition];
  const option = props.options[nextIndex];
  if (!option) return;

  selectOption(option);
  void nextTick(() => buttonRefs.value[nextIndex]?.focus());
}
</script>

<template>
  <div
    class="re-button-group"
    :class="[
      `re-button-group--${effectiveDensity}`,
      { 're-button-group--icon-only': iconOnly, 'is-disabled': disabled },
    ]"
    role="group"
    :aria-label="ariaLabel"
  >
    <button
      v-for="(option, index) in options"
      :key="option.value"
      :ref="(element: Element | ComponentPublicInstance | null) => setButtonRef(element, index)"
      class="re-button-group__option"
      :class="[
        option.tone ? `is-${option.tone}` : '',
        { 'is-active': modelValue === option.value },
      ]"
      type="button"
      :data-testid="option.testId"
      :disabled="disabled || option.disabled"
      :aria-label="iconOnly ? option.label : undefined"
      :aria-pressed="modelValue === option.value"
      :title="option.title ?? (iconOnly ? option.label : undefined)"
      :tabindex="tabStopIndex === index ? 0 : -1"
      @click="selectOption(option)"
      @keydown="onKeydown($event, index)"
    >
      <slot name="icon" :option="option">
        <ReIcon
          v-if="option.icon"
          class="re-button-group__icon"
          :name="option.icon"
          :size="14"
          aria-hidden="true"
        />
      </slot>
      <span v-if="!iconOnly" class="re-button-group__label">{{ option.label }}</span>
      <b v-if="!iconOnly && option.count != null" class="re-button-group__count">
        {{ option.count }}
      </b>
    </button>
  </div>
</template>

<style scoped>
.re-button-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
}

.re-button-group--compact {
  gap: 2px;
  padding: 2px;
}

.re-button-group__option {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  min-width: 28px;
  min-height: var(--control-height-sm);
  padding: var(--space-1) var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-caption);
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-fast) var(--ease-out);
}

.re-button-group--icon-only .re-button-group__option {
  width: 28px;
  height: 28px;
  min-width: 28px;
  min-height: 28px;
  padding: 0;
}

.re-button-group__option:hover:not(:disabled):not(.is-active) {
  border-color: var(--border-default);
  background: var(--bg-container);
  color: var(--text-primary);
}

.re-button-group__option.is-active {
  border-color: var(--brand-100);
  background: var(--bg-container);
  color: var(--brand-600);
  box-shadow: var(--shadow-sm);
}

.re-button-group__option.is-active.is-ok {
  color: var(--sev-p3-text);
}

.re-button-group__option.is-active.is-warn {
  color: var(--sev-p2-text);
}

.re-button-group__option.is-active.is-bad {
  color: var(--status-error-text);
}

.re-button-group__option:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.re-button-group__option:disabled {
  color: var(--text-tertiary);
  cursor: not-allowed;
  opacity: 0.6;
}

.re-button-group__count {
  color: var(--text-tertiary);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.re-button-group__option.is-bad .re-button-group__icon {
  color: var(--status-error-text);
}

.re-button-group__option.is-warn .re-button-group__icon {
  color: var(--sev-p2-text);
}

.re-button-group__option.is-ok .re-button-group__icon {
  color: var(--sev-p3-text);
}
</style>
