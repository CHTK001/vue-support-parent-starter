<template>
  <div
    class="slider-verify"
    :class="{
      'slider-verify--success': success,
      'slider-verify--disabled': disabled,
      'slider-verify--dragging': isDragging,
      'slider-verify--puzzle': !isSimple,
    }"
  >
    <!-- 文字提示（仅 simple 形态；puzzle 形态的引导/结果文案由三方组件的滑轨与信息层承担） -->
    <div v-if="isSimple" class="slider-verify-text" :class="{ 'slider-verify-text--success': success }">
      <el-icon v-if="success" :size="14"><CircleCheck /></el-icon>
      <el-icon v-else :size="14"><Right /></el-icon>
      <span>{{ success ? $t("menu.login.sliderSuccess") : hint }}</span>
    </div>

    <!-- 普通滑动滑块 -->
    <div v-if="isSimple" ref="trackRef" class="slider-verify-track" @pointerdown.prevent="handlePointerDown">
      <div class="slider-verify-bg" :style="{ transform: `translate3d(-${100 - percent}%,0,0)` }"></div>
      <div
        class="slider-verify-thumb"
        :class="{ 'slider-verify-thumb--success': success }"
        :style="{ transform: `translate3d(${thumbX}px,0,0)` }"
      >
        <el-icon v-if="success" :size="14"><CircleCheck /></el-icon>
        <el-icon v-else :size="14"><Right /></el-icon>
      </div>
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
        @fail="success = false"
        @reset="emit('reset')"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed, watch, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { CircleCheck, Right } from "@element-plus/icons-vue";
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

const trackRef = ref<HTMLElement>();
const thumbX = ref(0);
const percent = ref(0);
const success = ref(false);
const isDragging = ref(false);

let rafId: number | null = null;
let pendingX = 0;
let trackWidth = 0;
let thumbWidth = 40;
let activePointerId: number | null = null;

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

/** 拼图通过（三方库 emit success） */
function handlePuzzleSuccess() {
  success.value = true;
  emit("success");
}

// ==================== 普通滑动（simple） ====================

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
  if (props.disabled || success.value) return;
  activePointerId = e.pointerId;
  isDragging.value = true;
  const rect = trackRef.value!.getBoundingClientRect();
  trackWidth = rect.width;
  thumbWidth = trackRef.value!.querySelector(".slider-verify-thumb")?.clientWidth ?? 40;
  const startX = e.clientX;
  const baseX = thumbX.value;
  pendingX = baseX;

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== activePointerId) return;
    scheduleUpdate(baseX + (ev.clientX - startX));
  };

  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== activePointerId) return;
    isDragging.value = false;
    activePointerId = null;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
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
    } else {
      thumbX.value = 0;
      percent.value = 0;
    }
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerup", onUp, { passive: true });
  window.addEventListener("pointercancel", onUp, { passive: true });
}

/** 外部重置 */
function reset() {
  success.value = false;
  isDragging.value = false;
  thumbX.value = 0;
  percent.value = 0;
  if (rafId !== null) cancelAnimationFrame(rafId);
  if (!isSimple.value) {
    // 三方组件重绘：重新随机缺口位置并按池换图（库内不 emit），这里补发 reset 维持原对外契约
    vcodeRef.value?.reset();
  }
  emit("reset");
}

// 配置底图变化时强制三方组件重绘（库不监听 imgs prop 变化）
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
  height: 40px;
  user-select: none;
  -webkit-user-select: none;

  &--disabled {
    pointer-events: none;
    opacity: 0.6;
  }
}

/* 拼图模式：内容 = 三方组件（160px 图区 + 50px 滑轨）。
   根容器若沿用 simple 模式的固定 40px 高，整块会向下溢出、
   压住表单后续控件（真实现象：拼图面板盖住记住密码/登录按钮）。
   宽度与三方画布同宽（310px），避免图区与容器错位；窄容器回落铺满 */
.slider-verify--puzzle {
  height: auto;
  width: 310px;
  max-width: 100%;
}

.slider-verify-track {
  position: relative;
  width: 100%;
  height: 100%;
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

  &--success {
    color: var(--el-color-success);
  }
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

  &--success {
    color: #fff;
    background: var(--el-color-success);
    border-color: var(--el-color-success);
  }
}

.slider-verify--dragging .slider-verify-thumb {
  transition: none;
  box-shadow: 0 4px 12px rgba(var(--el-color-primary-rgb), 0.25);
}

/* ======================== 图片拼图模式（三方组件容器） ======================== */

.slider-verify-puzzle {
  width: 100%;
}
</style>
