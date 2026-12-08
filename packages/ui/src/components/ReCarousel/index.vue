<template>
  <div
    ref="rootRef"
    class="re-carousel"
    role="region"
    aria-roledescription="carousel"
    :aria-label="label || '轮播'"
    :class="[`re-carousel--${direction}`, { 'is-hover': isHovering }]"
    @mouseenter="handleMouseEnter"
    @mouseleave="handleMouseLeave"
    @keydown="handleKeydown"
    @touchstart.passive="handleTouchStart"
    @touchend.passive="handleTouchEnd"
  >
    <div
      class="re-carousel__track"
      :style="trackStyle"
      @transitionend="handleTransitionEnd"
    >
      <div
        v-for="(item, index) in displayItems"
        :key="getItemKey(item, index)"
        class="re-carousel__item"
        role="group"
        aria-roledescription="slide"
        :aria-label="`${slideOrdinal(index)} / ${items.length}`"
        :aria-hidden="isCloneSlot(index) ? 'true' : undefined"
        :style="itemStyle"
        @click="handleItemClick(item, index)"
      >
        <slot :item="item" :index="realIndex(index)" :active="realIndex(index) === activeIndex">
          <img v-if="isImage(item)" :src="(item as string)" :alt="getItemAlt(item, index)" class="re-carousel__img" />
          <div v-else class="re-carousel__default">{{ item }}</div>
        </slot>
      </div>
    </div>

    <!-- 左右箭头 -->
    <template v-if="arrow !== 'never'">
      <button
        v-if="arrow === 'always' || isHovering"
        class="re-carousel__arrow re-carousel__arrow--left"
        aria-label="上一张"
        @click="handlePrev"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button
        v-if="arrow === 'always' || isHovering"
        class="re-carousel__arrow re-carousel__arrow--right"
        aria-label="下一张"
        @click="handleNext"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M9 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </template>

    <!-- 指示器（按真实 items 索引定位；loop 克隆位不占指示器） -->
    <div v-if="indicator !== 'never' && items.length > 0" class="re-carousel__indicators" role="group" aria-label="选择幻灯片">
      <button
        v-for="(item, index) in items"
        :key="`ind-${getItemKey(item, index)}`"
        class="re-carousel__indicator"
        :class="{ 'is-active': index === activeIndex }"
        :style="indicatorStyle"
        :aria-label="`跳转到第 ${index + 1} 张`"
        :aria-current="index === activeIndex ? 'true' : undefined"
        @click="setActive(index)"
      >
        <slot name="indicator" :item="item" :index="index" :active="index === activeIndex">
          <span class="re-carousel__indicator-dot" />
        </slot>
      </button>
    </div>

    <!-- 幻灯片切换播报（自动播放期间置 off，避免读屏与轮播互相干扰，APG 口径） -->
    <div v-if="items.length > 0" class="re-carousel__live" :aria-live="liveRegion" :aria-atomic="true">
      第 {{ activeIndex + 1 }} 张，共 {{ items.length }} 张
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * ReCarousel —— 轮播图组件
 *
 * 自实现 CSS transform + transition，无外部依赖
 * 支持自动播放、循环、垂直/水平、箭头/指示器
 * 无障碍：区域 role=region + aria-roledescription=carousel、幻灯片 role=group[aria-roledescription=slide]
 * 与 aria-label（N / M）、克隆位 aria-hidden、箭头/指示器 aria-label + aria-current、
 * 切换播报区（自动播放期间 aria-live=off，APG 口径）、方向键切页、触摸滑动、
 * prefers-reduced-motion 命中时停用自动播放与滑动过渡
 * 切换 API 统一为 v-model（modelValue / update:modelValue）+ `change` 事件；
 * 原 `onChange` 回调 prop 与 `change` 事件 100% 冗余，已移除（全库唯一回调 prop，
 * 与其余组件的 v-model + 事件口径对齐）
 *   <ReCarousel :items="images" :interval="3000" @change="onSwitch" />
 */
import { ref, computed, onMounted, onBeforeUnmount, watch } from "vue";

interface Props {
  /** 轮播项数组（string URL 或任意对象） */
  items: Array<string | Record<string, unknown>>;
  /** 当前激活索引（受控） */
  modelValue?: number;
  /** 自动播放间隔（ms，0 禁用） */
  interval?: number;
  /** 方向 */
  direction?: "horizontal" | "vertical";
  /** 循环 */
  loop?: boolean;
  /** 箭头显示：hover 悬停时 / always 始终 / never 不显示 */
  arrow?: "hover" | "always" | "never";
  /** 指示器显示 */
  indicator?: "always" | "never";
  /** 暂停自动播放（hover） */
  pauseOnHover?: boolean;
  /** 初始索引 */
  initialIndex?: number;
  /** 指示器位置 */
  indicatorPosition?: "inside" | "outside" | "none";
  /** 自定义键名 */
  itemKey?: string;
  /** 切换前钩子（返回 false 阻止） */
  beforeChange?: (newIndex: number, oldIndex: number) => boolean | Promise<boolean>;
  /** 轮播区域无障碍名称（aria-label，缺省「轮播」） */
  label?: string;
}

const props = withDefaults(defineProps<Props>(), {
  interval: 3000,
  direction: "horizontal",
  loop: true,
  arrow: "hover",
  indicator: "always",
  pauseOnHover: true,
  initialIndex: 0,
  indicatorPosition: "inside",
  itemKey: "",
});

const emit = defineEmits<{
  (e: "update:modelValue", value: number): void;
  (e: "change", index: number): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const activeIndex = ref(props.modelValue ?? props.initialIndex);
const isHovering = ref(false);
const slideTransition = ref(true);
let timer: number | null = null;

/** 系统「减弱动态效果」偏好：命中时停用自动播放与滑动过渡（a11y 定版） */
const reducedMotion = ref(false);
let motionMedia: MediaQueryList | null = null;

/** 展示位序的 1-based 序号（读屏播报 / aria-label 用） */
const slideOrdinal = (displayIndex: number): number => realIndex(displayIndex) + 1;

/** 循环模式首尾克隆位（屏读应跳过，避免重复朗读同一张） */
const isCloneSlot = (displayIndex: number): boolean =>
  props.loop && itemsCount.value > 1 && (displayIndex === 0 || displayIndex === itemsCount.value + 1);

/** 自动播放进行中关闭播报区（APG 口径：避免读屏与自动轮播互相干扰） */
const liveRegion = computed<"off" | "polite">(() =>
  props.interval > 0 && itemsCount.value > 1 && !reducedMotion.value ? "off" : "polite",
);

const itemsCount = computed(() => props.items.length);

const displayItems = computed(() => {
  if (!props.loop || itemsCount.value <= 1) return props.items;
  // 首尾各加一个用于无缝循环
  return [
    props.items[itemsCount.value - 1],
    ...props.items,
    props.items[0],
  ];
});

const trackOffset = computed(() =>
  props.loop ? -(activeIndex.value + 1) * 100 : -activeIndex.value * 100,
);

const trackStyle = computed<Record<string, string>>(() => {
  // 系统减弱动态效果时不做滑动过渡（直接换帧，a11y 口径）
  const transition =
    slideTransition.value && !reducedMotion.value
      ? `transform ${props.interval && props.interval > 0 ? 500 : 350}ms ease-in-out`
      : "none";
  return {
    transform:
      props.direction === "horizontal"
        ? `translateX(${trackOffset.value}%)`
        : `translateY(${trackOffset.value}%)`,
    transition,
    display: "flex",
    flexDirection: props.direction === "horizontal" ? "row" : "column",
    width: "100%",
    height: "100%",
  };
});

const itemStyle = computed<Record<string, string>>(() => ({
  flex: "0 0 100%",
  width: "100%",
  height: "100%",
}));

const indicatorStyle = computed(() => ({}));

const getItemKey = (item: string | Record<string, unknown>, index: number): string => {
  if (props.itemKey && typeof item === "object" && item !== null) {
    return String((item as Record<string, unknown>)[props.itemKey] ?? index);
  }
  if (typeof item === "string") return item;
  return String(index);
};

const isImage = (item: string | Record<string, unknown>): boolean => {
  if (typeof item === "string") {
    return /^https?:\/\/|^\/|data:image/.test(item) || /\.(jpe?g|png|gif|webp|svg|avif)$/i.test(item);
  }
  return false;
};

const getItemAlt = (item: string | Record<string, unknown>, index: number): string => {
  if (typeof item === "object" && item !== null) {
    return String((item as Record<string, unknown>).alt ?? `slide-${index}`);
  }
  return `slide-${index}`;
};

const realIndex = (displayIndex: number): number => {
  if (!props.loop) return displayIndex;
  if (displayIndex === 0) return itemsCount.value - 1;
  if (displayIndex === itemsCount.value + 1) return 0;
  return displayIndex - 1;
};

const goTo = async (targetIndex: number) => {
  const oldIndex = activeIndex.value;
  if (targetIndex === oldIndex) return;
  if (props.beforeChange) {
    const ok = await props.beforeChange(targetIndex, oldIndex);
    if (!ok) return;
  }
  activeIndex.value = targetIndex;
  emit("update:modelValue", targetIndex);
  emit("change", targetIndex);
};

const setActive = (index: number) => {
  void goTo(index);
};

const handleNext = () => {
  if (itemsCount.value === 0) return;
  let next = activeIndex.value + 1;
  if (next >= itemsCount.value) {
    if (props.loop) next = 0;
    else return;
  }
  void goTo(next);
};

const handlePrev = () => {
  if (itemsCount.value === 0) return;
  let prev = activeIndex.value - 1;
  if (prev < 0) {
    if (props.loop) prev = itemsCount.value - 1;
    else return;
  }
  void goTo(prev);
};

const handleItemClick = (item: string | Record<string, unknown>, index: number) => {
  const real = realIndex(index);
  if (real !== activeIndex.value) {
    setActive(real);
  }
};

const handleTransitionEnd = () => {
  if (!props.loop) return;
  // 切换到 clone 节点时，无缝跳到真实索引
  if (activeIndex.value === -1) {
    slideTransition.value = false;
    activeIndex.value = itemsCount.value - 1;
    requestAnimationFrame(() => {
      slideTransition.value = true;
    });
  } else if (activeIndex.value === itemsCount.value) {
    slideTransition.value = false;
    activeIndex.value = 0;
    requestAnimationFrame(() => {
      slideTransition.value = true;
    });
  }
};

const startTimer = () => {
  if (props.interval <= 0 || itemsCount.value <= 1 || reducedMotion.value) return;
  stopTimer();
  timer = window.setInterval(() => {
    if (props.pauseOnHover && isHovering.value) return;
    handleNext();
  }, props.interval);
};

const stopTimer = () => {
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
};

const handleMouseEnter = () => {
  isHovering.value = true;
};

const handleMouseLeave = () => {
  isHovering.value = false;
};

/** 键盘：方向键切页（APG 轮播口径）。焦点在轮播内（含箭头/指示器）时生效；
 *  焦点落在输入类控件上时不劫持方向键（自定义插槽内嵌表单的场景） */
const handleKeydown = (e: KeyboardEvent) => {
  if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
  const horizontal = props.direction === "horizontal";
  let handled = false;
  if (horizontal && (e.key === "ArrowLeft" || e.key === "ArrowUp")) {
    handlePrev();
    handled = true;
  } else if (horizontal && (e.key === "ArrowRight" || e.key === "ArrowDown")) {
    handleNext();
    handled = true;
  } else if (!horizontal && (e.key === "ArrowUp" || e.key === "ArrowLeft")) {
    handlePrev();
    handled = true;
  } else if (!horizontal && (e.key === "ArrowDown" || e.key === "ArrowRight")) {
    handleNext();
    handled = true;
  }
  if (handled) e.preventDefault();
};

/** 触摸滑动切页：记录起点，位移超过阈值且主方向匹配时切页 */
let touchStartX = 0;
let touchStartY = 0;
let touchTracking = false;
const SWIPE_THRESHOLD = 40;

const handleTouchStart = (e: TouchEvent) => {
  const t = e.touches[0];
  if (!t) return;
  touchStartX = t.clientX;
  touchStartY = t.clientY;
  touchTracking = true;
};

const handleTouchEnd = (e: TouchEvent) => {
  if (!touchTracking) return;
  touchTracking = false;
  const t = e.changedTouches[0];
  if (!t) return;
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  const horizontal = props.direction === "horizontal";
  const main = horizontal ? dx : dy;
  const cross = horizontal ? dy : dx;
  if (Math.abs(main) < SWIPE_THRESHOLD || Math.abs(cross) > Math.abs(main)) return;
  if (main < 0) handleNext();
  else handlePrev();
};

const handleVisibilityChange = () => {
  if (document.hidden) {
    stopTimer();
  } else {
    startTimer();
  }
};

watch(
  () => props.modelValue,
  (val) => {
    if (val !== undefined && val !== activeIndex.value) {
      slideTransition.value = true;
      activeIndex.value = val;
    }
  },
);

// 间隔动态变化（宿主/面板改 interval）需重启定时器：停旧表、按新间隔起（0/reduced-motion 自动不起）
watch(
  () => props.interval,
  () => {
    stopTimer();
    startTimer();
  },
);

watch(
  () => props.items,
  () => {
    slideTransition.value = false;
    activeIndex.value = props.modelValue ?? props.initialIndex;
    requestAnimationFrame(() => {
      slideTransition.value = true;
    });
  },
  { deep: true },
);

/** 系统「减弱动态效果」：监听变化，命中时停播并关过渡（a11y） */
const syncMotionPreference = () => {
  reducedMotion.value = motionMedia?.matches ?? false;
  if (reducedMotion.value) stopTimer();
  else startTimer();
};

onMounted(() => {
  if (typeof matchMedia !== "undefined") {
    motionMedia = matchMedia("(prefers-reduced-motion: reduce)");
    motionMedia.addEventListener?.("change", syncMotionPreference);
    syncMotionPreference();
  }
  startTimer();
  document.addEventListener("visibilitychange", handleVisibilityChange);
});

onBeforeUnmount(() => {
  stopTimer();
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  motionMedia?.removeEventListener?.("change", syncMotionPreference);
  motionMedia = null;
});

defineExpose({ setActive, next: handleNext, prev: handlePrev });
</script>

<style scoped>
.re-carousel {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--el-fill-color-light);
}

.re-carousel--vertical {
  display: flex;
  flex-direction: column;
}

.re-carousel__track {
  width: 100%;
  height: 100%;
}

.re-carousel__item {
  position: relative;
  overflow: hidden;
  cursor: pointer;
  user-select: none;
}

.re-carousel__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.re-carousel__default {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
}

.re-carousel__arrow {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  background: rgba(0, 0, 0, 0.4);
  color: #fff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s, opacity 0.2s;
  z-index: 1;
  opacity: 0;
}

.re-carousel.is-hover .re-carousel__arrow,
.re-carousel__arrow:focus {
  opacity: 1;
}

.re-carousel__arrow:hover {
  background: rgba(0, 0, 0, 0.6);
}

.re-carousel__arrow svg {
  width: 20px;
  height: 20px;
}

.re-carousel__arrow--left {
  left: 12px;
}

.re-carousel__arrow--right {
  right: 12px;
}

.re-carousel--vertical .re-carousel__arrow {
  top: auto;
  bottom: 12px;
  transform: none;
  left: 50%;
  margin-left: -18px;
}

.re-carousel--vertical .re-carousel__arrow--left {
  top: 12px;
  bottom: auto;
  transform: rotate(-90deg);
}

.re-carousel--vertical .re-carousel__arrow--right {
  transform: rotate(90deg);
}

.re-carousel__indicators {
  position: absolute;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 6px;
  z-index: 1;
}

.re-carousel--vertical .re-carousel__indicators {
  bottom: auto;
  left: auto;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
  flex-direction: column;
}

.re-carousel__indicator {
  width: 24px;
  height: 4px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.re-carousel__indicator-dot {
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.5);
  transition: background 0.2s, transform 0.2s;
}

.re-carousel__indicator.is-active .re-carousel__indicator-dot {
  background: var(--el-color-primary);
}

/* 屏幕阅读器播报区：视觉隐藏、读屏可读（自动播放期间 aria-live=off） */
.re-carousel__live {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
