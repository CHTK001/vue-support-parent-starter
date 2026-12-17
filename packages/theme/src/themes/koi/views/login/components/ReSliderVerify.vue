<template>
  <div
    ref="rootRef"
    class="slider-verify"
    :class="{
      'slider-verify--success': success,
      'slider-verify--disabled': disabled,
      'slider-verify--dragging': isDragging,
    }"
  >
    <!-- 验证入口条：与登录输入框同高。未验证=点击拉起验证浮层；已验证=绿色已验态，仍可点击重新验证 -->
    <button
      type="button"
      class="slider-verify-entry"
      :class="{ 'slider-verify-entry--success': success }"
      :disabled="disabled"
      @click="togglePopover"
    >
      <el-icon class="slider-verify-entry__icon" :size="16">
        <CircleCheckFilled v-if="success" />
        <Lock v-else />
      </el-icon>
      <span class="slider-verify-entry__text">
        {{ success ? t("menu.login.sliderSuccess") : t("menu.login.sliderEntry") }}
      </span>
      <el-icon class="slider-verify-entry__arrow" :class="{ 'is-open': popoverVisible }" :size="12">
        <ArrowDown />
      </el-icon>
    </button>

    <!-- 验证浮层：Teleport 到 body + fixed 定位（登录卡片 overflow:hidden 会裁剪组件内绝对定位浮层），
         点击外部收起；按 sliderType 渲染普通滑动滑块或三方图片拼图 -->
    <teleport to="body">
      <transition name="slider-verify-pop">
        <div v-if="popoverVisible" ref="popoverRef" class="slider-verify-popover" :style="popoverStyle">
          <!-- 普通滑动滑块 -->
          <div v-if="isSimple" ref="trackRef" class="slider-verify-track" @pointerdown.prevent="handlePointerDown">
            <div class="slider-verify-bg" :style="{ transform: `translate3d(-${100 - percent}%,0,0)` }"></div>
            <div class="slider-verify-thumb" :style="{ transform: `translate3d(${thumbX}px,0,0)` }">
              <el-icon :size="14"><Right /></el-icon>
            </div>
            <div class="slider-verify-text">{{ hint }}</div>
          </div>

          <!-- 图片拼图验证：三方 vue-sliding-puzzle 组件实现（底图池随机切换 + 干扰拼图块），外层只做配置装配与结果转发 -->
          <div v-else class="slider-verify-puzzle">
            <Vcode
              ref="vcodeRef"
              type="inside"
              :show="true"
              :range="judgeTolerance"
              :imgs="puzzleImages"
              :interference-diagram-count="interferenceCount"
              :slider-text="hint"
              :success-text="t('menu.login.sliderSuccess')"
              @success="handlePuzzleSuccess"
              @reset="emit('reset')"
            />
          </div>
        </div>
      </transition>
    </teleport>
  </div>
</template>

<script lang="ts" setup>
/// <reference path="./vue-sliding-puzzle.d.ts" />
import { ref, computed, watch, nextTick, onBeforeUnmount } from "vue";
import { useI18n } from "vue-i18n";
import { ArrowDown, CircleCheckFilled, Lock, Right } from "@element-plus/icons-vue";
import Vcode from "vue-sliding-puzzle";
import "vue-sliding-puzzle/css";
import { resolveAssetUrl } from "@repo/assets";
import defaultPuzzleImage from "@repo/assets/images/login/science.png";
import valleyPuzzleImage from "@repo/assets/images/login/valley.svg";
import nightPuzzleImage from "@repo/assets/images/login/night.svg";
import forestPuzzleImage from "@repo/assets/images/login/forest.svg";
import oceanPuzzleImage from "@repo/assets/images/login/ocean.svg";
import type { PuzzleVerifyConfig } from "@repo/config";

const { t } = useI18n();

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
    /** 判定通过的距离容差（px）：simple=距终点距离 / puzzle=拼图块与缺口的横向对齐误差 */
    tolerance?: number;
    /** 滑动验证形态：simple=普通滑动滑块，puzzle=图片拼图 */
    sliderType?: "simple" | "puzzle";
    /** 拼图验证参数（底图、容差、干扰块数量） */
    puzzle?: PuzzleVerifyConfig;
  }>(),
  {
    disabled: false,
    tolerance: 8,
    sliderType: "puzzle",
    puzzle: () => ({ tolerance: 8, interferenceCount: 2 } as PuzzleVerifyConfig),
  },
);

const emit = defineEmits<{
  (e: "success"): void;
  (e: "reset"): void;
}>();

const success = ref(false);
const isDragging = ref(false);

// ==================== 入口 + 浮层 ====================

const rootRef = ref<HTMLElement>();
const popoverRef = ref<HTMLElement>();
const popoverVisible = ref(false);
const popoverStyle = ref<{ left: string; top: string }>({ left: "0px", top: "0px" });

/** 打开浮层：重新验证时清空上一次拖动进度（拼图组件随 v-if 重新挂载自动出新图） */
async function openPopover() {
  if (props.disabled || popoverVisible.value) return;
  thumbX.value = 0;
  percent.value = 0;
  // 先按入口矩形粗定位，渲染后按浮层实际尺寸校正（含向上翻转）
  const rect = rootRef.value?.getBoundingClientRect();
  if (rect) {
    popoverStyle.value = { left: `${Math.round(rect.left)}px`, top: `${Math.round(rect.bottom + 8)}px` };
  }
  popoverVisible.value = true;
  await nextTick();
  updatePopoverPosition();
}

function closePopover() {
  popoverVisible.value = false;
}

function togglePopover() {
  if (popoverVisible.value) closePopover();
  else openPopover();
}

/** 按入口矩形 + 浮层实际尺寸定位：水平夹紧到视口，下方放不下且上方放得下时向上翻转 */
function updatePopoverPosition() {
  const entry = rootRef.value;
  const pop = popoverRef.value;
  if (!entry || !pop) return;
  const rect = entry.getBoundingClientRect();
  const popWidth = pop.offsetWidth;
  const popHeight = pop.offsetHeight;
  const margin = 12;
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - margin - popWidth));
  let top = rect.bottom + 8;
  if (top + popHeight > window.innerHeight - margin && rect.top - 8 - popHeight >= margin) {
    top = rect.top - 8 - popHeight;
  }
  popoverStyle.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` };
}

/** 点击浮层外部收起（浮层已 Teleport 到 body，需同时排除入口与浮层自身） */
function handleDocPointerDown(e: PointerEvent) {
  const target = e.target as Node | null;
  if (!target) return;
  if (rootRef.value?.contains(target)) return;
  if (popoverRef.value?.contains(target)) return;
  closePopover();
}

watch(popoverVisible, visible => {
  if (visible) {
    document.addEventListener("pointerdown", handleDocPointerDown, true);
    window.addEventListener("resize", updatePopoverPosition);
  } else {
    document.removeEventListener("pointerdown", handleDocPointerDown, true);
    window.removeEventListener("resize", updatePopoverPosition);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", handleDocPointerDown, true);
  window.removeEventListener("resize", updatePopoverPosition);
  detachDragListeners();
  if (rafId !== null) cancelAnimationFrame(rafId);
});

// ==================== 图片拼图（三方 vue-sliding-puzzle） ====================

/** 三方拼图组件实例（库仅暴露 reset()：重新随机缺口并按池换图，不 emit） */
const vcodeRef = ref<{ reset: () => void } | null>(null);

/** 内置拼图底图池（无配置图时使用）：库内每次重绘随机选一张并自动防重复 */
const builtinPuzzleImages = [
  defaultPuzzleImage,
  valleyPuzzleImage,
  nightPuzzleImage,
  forestPuzzleImage,
  oceanPuzzleImage,
];

/**
 * 传给三方组件的底图候选池。
 * 库内取图下标 = ceil(random × (len-1))，几乎不会命中 0 号位，
 * 故 0 号位放一张重复的 science 作「牺牲位」，让 5 张插画全部等概率进入轮换。
 */
const puzzleImages = computed<string[]>(() => {
  const url = props.puzzle?.image;
  if (typeof url === "string" && url.trim()) return [resolveAssetUrl(url)];
  return [builtinPuzzleImages[0], ...builtinPuzzleImages];
});

/** 干扰拼图块数量（库在底图上叠加的白色半透明假块，增加辨识难度；0=关闭） */
const interferenceCount = computed(() => Math.max(0, Math.floor(props.puzzle?.interferenceCount ?? 2)));

/** 提示文案：普通滑动 / 图片拼图 */
const hint = computed(() =>
  props.sliderType === "puzzle"
    ? t("menu.login.sliderTipPuzzle")
    : t("menu.login.sliderTip"),
);

const isSimple = computed(() => props.sliderType === "simple");

/** 判定容差：puzzle 形态优先取 sliderPuzzle.tolerance，simple 用 tolerance prop */
const judgeTolerance = computed(() =>
  props.sliderType === "puzzle" ? (props.puzzle?.tolerance ?? props.tolerance) : props.tolerance,
);

/** 拼图通过（三方库延迟 800ms emit success）：置绿色已验态、收起浮层 */
function handlePuzzleSuccess() {
  success.value = true;
  emit("success");
  closePopover();
}

// ==================== 普通滑动（simple） ====================

const trackRef = ref<HTMLElement>();
const thumbX = ref(0);
const percent = ref(0);

let rafId: number | null = null;
let pendingX = 0;
let trackWidth = 0;
let thumbWidth = 40;
let activePointerId: number | null = null;
let moveHandler: ((ev: PointerEvent) => void) | null = null;
let upHandler: ((ev: PointerEvent) => void) | null = null;

function detachDragListeners() {
  if (moveHandler) window.removeEventListener("pointermove", moveHandler);
  if (upHandler) {
    window.removeEventListener("pointerup", upHandler);
    window.removeEventListener("pointercancel", upHandler);
  }
  moveHandler = null;
  upHandler = null;
  activePointerId = null;
  isDragging.value = false;
}

function scheduleUpdate(x: number) {
  pendingX = x;
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    const maxX = trackWidth - thumbWidth;
    const next = Math.max(0, Math.min(pendingX, maxX));
    thumbX.value = next;
    percent.value = maxX > 0 ? (next / maxX) * 100 : 0;
  });
}

function handlePointerDown(e: PointerEvent) {
  if (props.disabled || !trackRef.value) return;
  activePointerId = e.pointerId;
  isDragging.value = true;
  const rect = trackRef.value.getBoundingClientRect();
  trackWidth = rect.width;
  thumbWidth = trackRef.value.querySelector(".slider-verify-thumb")?.clientWidth ?? 40;
  const startX = e.clientX;
  const baseX = thumbX.value;
  pendingX = baseX;

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== activePointerId) return;
    scheduleUpdate(baseX + (ev.clientX - startX));
  };

  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== activePointerId) return;
    detachDragListeners();
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    const currentX = Math.max(0, Math.min(pendingX, trackWidth - thumbWidth));
    if (currentX >= trackWidth - thumbWidth - props.tolerance) {
      thumbX.value = trackWidth - thumbWidth;
      percent.value = 100;
      success.value = true;
      emit("success");
      closePopover();
    } else {
      thumbX.value = 0;
      percent.value = 0;
    }
  };

  moveHandler = onMove;
  upHandler = onUp;
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerup", onUp, { passive: true });
  window.addEventListener("pointercancel", onUp, { passive: true });
}

/** 外部重置：清成功态、收起浮层、重置内部组件，并维持原对外契约 emit("reset") */
function reset() {
  success.value = false;
  popoverVisible.value = false;
  isDragging.value = false;
  thumbX.value = 0;
  percent.value = 0;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (!isSimple.value) {
    // 三方组件重绘：重新随机缺口位置并按池换图（库内不 emit），这里补发 reset 维持原对外契约
    vcodeRef.value?.reset();
  }
  emit("reset");
}

// 配置底图变化时强制三方组件重绘（库不监听 imgs prop 变化；浮层未开时 vcodeRef 为空即自然跳过）
watch(
  () => props.puzzle?.image,
  () => {
    if (isSimple.value) return;
    nextTick(() => vcodeRef.value?.reset());
  },
);

defineExpose({ reset });
</script>

<style lang="scss" scoped>
.slider-verify {
  position: relative;
  width: 100%;
  user-select: none;
  -webkit-user-select: none;

  &--disabled {
    opacity: 0.6;
  }
}

/* ==================== 验证入口条 ==================== */

.slider-verify-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 40px;
  padding: 0 12px;
  font-size: 14px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  cursor: pointer;
  outline: none;
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    background-color 0.2s ease,
    box-shadow 0.2s ease;

  &:hover:not(:disabled) {
    color: var(--el-color-primary);
    border-color: var(--el-color-primary);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--el-color-primary-light-5);
  }

  &:disabled {
    cursor: not-allowed;
  }

  /* 已验证：绿色已验态（仍可点击重新弹出重验） */
  &--success {
    color: var(--el-color-success);
    background: var(--el-color-success-light-9);
    border-color: var(--el-color-success-light-5);

    &:hover:not(:disabled) {
      color: var(--el-color-success);
      border-color: var(--el-color-success);
    }
  }
}

.slider-verify-entry__icon {
  flex-shrink: 0;
}

.slider-verify-entry__text {
  flex: 1;
  overflow: hidden;
  text-align: left;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slider-verify-entry__arrow {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
  transition: transform 0.2s ease;

  &.is-open {
    transform: rotate(180deg);
  }
}

/* ==================== 验证浮层 ==================== */

.slider-verify-popover {
  position: fixed;
  z-index: 3000;
  width: 334px;
  max-width: calc(100vw - 24px);
  padding: 12px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  box-shadow: var(--el-box-shadow-light);
}

/* 过渡：缩放 + 位移淡入淡出 */
.slider-verify-pop-enter-active,
.slider-verify-pop-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
  transform-origin: top left;
}

.slider-verify-pop-enter-from,
.slider-verify-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.96);
}

/* ==================== 普通滑动滑块（浮层内） ==================== */

.slider-verify-track {
  position: relative;
  width: 100%;
  height: 40px;
  overflow: hidden;
  cursor: grab;
  touch-action: pan-y;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}

.slider-verify--dragging .slider-verify-track {
  cursor: grabbing;
}

.slider-verify-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  background: rgba(var(--el-color-primary-rgb), 0.12);
  border-radius: 10px;
  pointer-events: none;
  will-change: transform;
}

.slider-verify-text {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  pointer-events: none;
}

.slider-verify-thumb {
  position: absolute;
  top: 2px;
  left: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 34px;
  color: var(--el-color-primary);
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  cursor: grab;
  will-change: transform;
  transition: transform 0.2s ease;

  &:active {
    cursor: grabbing;
  }
}

.slider-verify--dragging .slider-verify-thumb {
  transition: none;
  box-shadow: 0 4px 12px rgba(var(--el-color-primary-rgb), 0.25);
}

/* ==================== 图片拼图（浮层内，三方组件容器） ==================== */

.slider-verify-puzzle {
  width: 310px;
  max-width: 100%;
  margin: 0 auto;
}
</style>
