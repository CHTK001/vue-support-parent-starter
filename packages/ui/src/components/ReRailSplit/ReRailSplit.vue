<template>
  <div
    class="re-rail-split"
    :class="[{ 'is-dragging': dragging }, `re-rail-split--${variant}`, `re-rail-split--${orientation}`]"
    role="separator"
    :aria-orientation="orientation === 'horizontal' ? 'horizontal' : 'vertical'"
    :aria-label="label"
    :aria-valuenow="Math.round(width)"
    :aria-valuemin="min"
    :aria-valuemax="Math.round(maxWidth)"
    :title="title"
    tabindex="0"
    @pointerdown.prevent="start"
    @dblclick.prevent="reset"
    @keydown.left.prevent="nudgeVertical(-16)"
    @keydown.right.prevent="nudgeVertical(16)"
    @keydown.up.prevent="nudgeHorizontal(-16)"
    @keydown.down.prevent="nudgeHorizontal(16)"
  />
</template>

<script setup lang="ts">
/**
 * ReRailSplit — 左右分栏拖拽手柄
 *
 * <p>与「渠道管理」左栏使用同一套交互：</p>
 * <ul>
 *   <li>按住拖拽改左栏宽度（父组件用 v-model:width 绑定）；</li>
 *   <li>松手把宽度写入 localStorage，刷新后保持；</li>
 *   <li>双击复位默认宽度；手柄可聚焦，←/→ 每次微调 16px。</li>
 * </ul>
 *
 * <p>只负责「宽度 + 手柄」，栏目的宽度由父组件作用到自己的左栏上，
 * 因此折叠态、响应式断点仍由各页面自己掌控。</p>
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { readRailWidth } from './readRailWidth'
import { userLocalStorage } from "../shared/userScopedStorage";

const props = withDefaults(
  defineProps<{
    /** 当前左栏宽度（px），配合 v-model:width 使用 */
    width: number
    /** 左栏最小宽度 */
    min?: number
    /** 左栏最大宽度 */
    max?: number
    /** 双击复位后的宽度 */
    defaultWidth?: number
    /** 宽度偏好的 localStorage 键；为空则只在本次会话生效 */
    storageKey?: string
    /** 右栏至少保留的可视宽度，用来算拖拽上限 */
    rightMin?: number
    /** 手柄的无障碍名称 */
    label?: string
    /** 手柄的 hover 提示 */
    title?: string
    /** 反向手柄用于调整右侧面板宽度。 */
    reverse?: boolean
    /**
     * 手柄形态：
     * - `bar`（默认）：4px 圆角竖条 + 三点握把，带独立存在感；
     * - `line`：VS Code 式 1px 发丝线，默认几乎不可见，悬停 / 拖拽变品牌色。
     *   控制台工作区（ReSplit）统一用它，分栏不再抢视觉。
     */
    variant?: 'bar' | 'line'
    /**
     * 手柄方向：
     * - `vertical`（默认）：竖向分割线，拖动改变宽度（左右分栏）；
     * - `horizontal`：横向分割线，拖动改变高度（上下分屏）。
     */
    orientation?: 'vertical' | 'horizontal'
  }>(),
  {
    min: 200,
    max: 560,
    defaultWidth: 268,
    storageKey: '',
    rightMin: 360,
    label: '拖拽调整左栏宽度',
    title: '拖拽调整左栏宽度（双击复位）',
    reverse: false,
    variant: 'bar',
    orientation: 'vertical'
  }
)

const emit = defineEmits<{
  (e: 'update:width', value: number): void
  (e: 'resize-start'): void
  (e: 'resize-end', value: number): void
}>()

/** 是否正在拖拽（用于把握把加深） */
const dragging = ref(false)

/** 拖拽上限：不超过 max，也不把右栏挤到 rightMin 以下 */
const maxWidth = computed(() => {
  const room = typeof window === 'undefined'
    ? props.max
    : (props.orientation === 'horizontal' ? window.innerHeight : window.innerWidth) - props.rightMin
  return Math.min(props.max, Math.max(props.min, room))
})

function clamp(value: number): number {
  return Math.min(maxWidth.value, Math.max(props.min, value))
}

/** 拖拽起点：鼠标 x/y 与起始尺寸 */
let startX = 0
let startY = 0
let startWidth = 0
/** 最近一次下发的宽度（松手时 props 还没回写，用它落盘） */
let lastWidth = 0
/** 活跃指针与拖动前的页面状态，避免多点触控和结束清理污染宿主。 */
let activePointerId: number | null = null
let priorUserSelect = ''
let priorCursor = ''

function onMove(e: PointerEvent): void {
  if (e.pointerId !== activePointerId) return
  const delta = props.orientation === 'horizontal' ? e.clientY - startY : e.clientX - startX
  lastWidth = clamp(startWidth + delta * (props.reverse ? -1 : 1))
  emit('update:width', lastWidth)
}

function onPointerEnd(e: PointerEvent): void {
  if (e.pointerId === activePointerId) stop()
}

function persist(value: number): void {
  if (!props.storageKey) return
  try {
    userLocalStorage.setItem(props.storageKey, String(Math.round(value)))
  } catch {
    /* 隐私模式 / 配额满：宽度只在本次会话生效 */
  }
}

function stop(): void {
  if (!dragging.value) return
  document.removeEventListener('pointermove', onMove)
  document.removeEventListener('pointerup', onPointerEnd)
  document.removeEventListener('pointercancel', onPointerEnd)
  document.body.style.userSelect = priorUserSelect
  document.body.style.cursor = priorCursor
  dragging.value = false
  activePointerId = null
  persist(lastWidth)
  emit('resize-end', lastWidth)
}

function start(e: PointerEvent): void {
  if (dragging.value || e.button !== 0 || e.isPrimary === false) return
  activePointerId = e.pointerId
  const handle = e.currentTarget as HTMLElement | null
  handle?.focus({ preventScroll: true })
  startX = e.clientX
  startY = e.clientY
  startWidth = props.width
  lastWidth = props.width
  priorUserSelect = document.body.style.userSelect
  priorCursor = document.body.style.cursor
  dragging.value = true
  emit('resize-start')
  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', onPointerEnd)
  document.addEventListener('pointercancel', onPointerEnd)
  document.body.style.userSelect = 'none'
  document.body.style.cursor = props.orientation === 'horizontal' ? 'row-resize' : 'col-resize'
}

/** 双击复位 */
function reset(): void {
  const value = clamp(props.defaultWidth)
  emit('update:width', value)
  persist(value)
}

/** 键盘微调：竖向手柄用 ←/→，横向手柄用 ↑/↓，每次 ±16px */
function nudge(delta: number): void {
  const value = clamp(props.width + delta * (props.reverse ? -1 : 1))
  emit('update:width', value)
  persist(value)
}

function nudgeVertical(delta: number): void {
  if (props.orientation === 'vertical') nudge(delta)
}

function nudgeHorizontal(delta: number): void {
  if (props.orientation === 'horizontal') nudge(delta)
}

onBeforeUnmount(stop)
</script>

<style scoped>
.re-rail-split {
  flex: none;
  align-self: stretch;
  width: 11px;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: col-resize;
  touch-action: none;
  outline: none;
  z-index: 1;
}
/* 常显一条 4px 圆角竖条 + 中间三点握把，hover / 拖拽加深 */
.re-rail-split::before {
  content: '';
  width: 4px;
  height: 44px;
  border-radius: 999px;
  background: var(--border-default, #e2e9f3);
  box-shadow: 0 0 0 1px var(--bg-container, #fff);
  transition: background-color 0.15s ease, height 0.15s ease;
}
.re-rail-split::after {
  content: '';
  position: absolute;
  width: 2px;
  height: 22px;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background-image: radial-gradient(circle, var(--text-tertiary, #94a3b8) 1px, transparent 1.2px);
  background-size: 2px 6px;
  background-repeat: repeat-y;
  pointer-events: none;
}
.re-rail-split:hover::before,
.re-rail-split:focus-visible::before,
.re-rail-split.is-dragging::before {
  background: var(--brand-500, #3b82f6);
  height: 72px;
}
.re-rail-split:hover::after,
.re-rail-split.is-dragging::after {
  background-image: radial-gradient(circle, #fff 1px, transparent 1.2px);
}

/* line 形态：VS Code 式发丝分割线——4px 命中区里只画 1px 线，hover / 拖拽才显品牌色 */
.re-rail-split--line {
  width: 4px;
}
.re-rail-split--line::before {
  width: 1px;
  height: 100%;
  border-radius: 0;
  background: var(--border-default, #e2e9f3);
  box-shadow: none;
}
.re-rail-split--line::after {
  display: none;
}
.re-rail-split--line:hover::before,
.re-rail-split--line:focus-visible::before,
.re-rail-split--line.is-dragging::before {
  background: var(--brand-500, #3b82f6);
  height: 100%;
}

/* horizontal 形态：上下分屏——横向分割线，拖拽改变高度 */
.re-rail-split--horizontal {
  width: 100%;
  height: 11px;
  cursor: row-resize;
}
.re-rail-split--horizontal::before {
  width: 44px;
  height: 4px;
  box-shadow: none;
}
.re-rail-split--horizontal::after {
  width: 22px;
  height: 2px;
  background-size: 6px 2px;
  background-repeat: repeat-x;
}
.re-rail-split--horizontal:hover::before,
.re-rail-split--horizontal:focus-visible::before,
.re-rail-split--horizontal.is-dragging::before {
  width: 72px;
  height: 4px;
}

/* line + horizontal：只画 1px 横发丝线 */
.re-rail-split--line.re-rail-split--horizontal {
  width: 100%;
  height: 4px;
}
.re-rail-split--line.re-rail-split--horizontal::before {
  width: 100%;
  height: 1px;
}
.re-rail-split--line.re-rail-split--horizontal:hover::before,
.re-rail-split--line.re-rail-split--horizontal:focus-visible::before,
.re-rail-split--line.re-rail-split--horizontal.is-dragging::before {
  width: 100%;
  height: 1px;
}
</style>
