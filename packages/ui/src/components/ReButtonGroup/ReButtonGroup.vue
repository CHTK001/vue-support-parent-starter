<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComponentPublicInstance, type VNode } from "vue";
import ReIcon from "../ReIcon/theme/default/ReIcon.vue";
import { resolveSwitchAnimationEnabled, watchSwitchAnimation } from "../shared/switchAnimation";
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

/* ===== 选中指示块：切换选项时滑过去，而不是整块硬切 =====
   原先选中态是每个按钮自己的 background/border/box-shadow，选项一变就是「这边灭、那边亮」。
   改成一块独立的 thumb（aria-hidden、不吃点击）：按选中按钮的真实几何落位，
   transform / width / height 带过渡，观感是滑块滑过去。测量用 getBoundingClientRect
   相对按钮组盒子算，不依赖 offsetParent。 */
const groupRef = ref<HTMLElement | null>(null);
const thumb = ref({ x: 0, y: 0, width: 0, height: 0, visible: false });
/** 动画开关：跟随全局 `koi:ui:switch-animation`（同时看系统减动效偏好） */
const thumbAnimate = ref(resolveSwitchAnimationEnabled());
/** 首帧测量落地前不播过渡，否则指示块会从 (0,0) 飞过去 */
const thumbReady = ref(false);
let thumbFrame = 0;
let thumbObserver: ResizeObserver | null = null;

function measureThumb(): void {
  const group = groupRef.value;
  const index = props.options.findIndex((option) => option.value === props.modelValue);
  const button = index >= 0 ? buttonRefs.value[index] : undefined;
  if (!group || !button || !button.isConnected) {
    thumb.value = { ...thumb.value, visible: false };
    return;
  }
  const box = group.getBoundingClientRect();
  const rect = button.getBoundingClientRect();
  // 隐藏 / 尚未布局（display:none、宽度为 0）时保持上一次几何，避免闪回左上角
  if (!rect.width || !rect.height) return;
  thumb.value = {
    x: rect.left - box.left,
    y: rect.top - box.top,
    width: rect.width,
    height: rect.height,
    visible: true,
  };
  if (!thumbReady.value) {
    cancelAnimationFrame(thumbFrame);
    thumbFrame = requestAnimationFrame(() => {
      thumbReady.value = true;
    });
  }
}

const thumbStyle = computed(() => ({
  width: `${thumb.value.width}px`,
  height: `${thumb.value.height}px`,
  transform: `translate(${thumb.value.x}px, ${thumb.value.y}px)`,
  opacity: thumb.value.visible ? "1" : "0",
}));

/** 让观察器盯住当前这批按钮（重复 observe 同一元素是幂等的） */
function observeButtons(): void {
  if (!thumbObserver) return;
  for (const button of buttonRefs.value) {
    if (button) thumbObserver.observe(button);
  }
}

/** 选中项/选项集合/密度变化都可能改几何：下一帧重测 */
watch(
  () => [props.modelValue, props.options, effectiveDensity.value, props.iconOnly],
  () => {
    void nextTick(() => {
      measureThumb();
      observeButtons();
    });
  },
  { deep: true },
);

let offSwitchAnimation: (() => void) | null = null;

onMounted(() => {
  void nextTick(() => {
    measureThumb();
    observeButtons();
  });
  offSwitchAnimation = watchSwitchAnimation((enabled) => {
    thumbAnimate.value = enabled && resolveSwitchAnimationEnabled();
  });
  if (typeof ResizeObserver !== "undefined" && groupRef.value) {
    thumbObserver = new ResizeObserver(() => measureThumb());
    thumbObserver.observe(groupRef.value);
    observeButtons();
  }
});

onBeforeUnmount(() => {
  cancelAnimationFrame(thumbFrame);
  thumbObserver?.disconnect();
  thumbObserver = null;
  offSwitchAnimation?.();
  offSwitchAnimation = null;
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
    ref="groupRef"
    class="re-button-group"
    :class="[
      `re-button-group--${effectiveDensity}`,
      {
        're-button-group--icon-only': iconOnly,
        'is-disabled': disabled,
        'is-thumb-static': !thumbAnimate || !thumbReady,
      },
    ]"
    role="group"
    :aria-label="ariaLabel"
  >
    <span class="re-button-group__thumb" :style="thumbStyle" aria-hidden="true" />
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
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
}

/* 选中指示块：独立一层，只负责底色/边框/阴影，切换时滑动过去 */
.re-button-group__thumb {
  position: absolute;
  top: 0;
  left: 0;
  border: 1px solid var(--brand-100);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  pointer-events: none;
  will-change: transform, width, height;
  transition:
    transform var(--duration-normal, 250ms) var(--ease-spring, cubic-bezier(0.34, 1.45, 0.64, 1)),
    width var(--duration-normal, 250ms) var(--ease-spring, cubic-bezier(0.34, 1.45, 0.64, 1)),
    height var(--duration-normal, 250ms) var(--ease-spring, cubic-bezier(0.34, 1.45, 0.64, 1)),
    opacity var(--duration-fast, 150ms) var(--ease-out, ease);
}

/* 首帧未测量 / 全局关闭切换动画 / 系统减动效：直接落位，不播过渡 */
.re-button-group.is-thumb-static .re-button-group__thumb {
  transition: none;
}

.re-button-group--compact {
  gap: 2px;
  padding: 2px;
}

.re-button-group__option {
  position: relative;
  z-index: 1;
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
  color: var(--brand-600);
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

@media (prefers-reduced-motion: reduce) {
  .re-button-group__thumb {
    transition: none;
  }
}
</style>
