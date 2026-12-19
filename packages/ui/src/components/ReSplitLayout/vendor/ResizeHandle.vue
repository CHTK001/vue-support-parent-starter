<script setup lang="ts">
/**
 * 分隔条（内联自 reactive-layout，MIT）。
 *
 * <p>鼠标按下后监听 document 的 mousemove/mouseup，持续把位移量抛给父级；
 * 拖动期间锁光标与文本选择，避免拖到面板文字上出现选中。</p>
 *
 * <p>形态（{@code variant}）：</p>
 * <ul>
 *   <li>{@code bar}（默认）：实条小棍——5px 分隔条常态显 {@code --border-subtle} 底色，悬停 / 拖拽变品牌色；</li>
 *   <li>{@code ghost}：无中间小棍——分隔条常态完全透明（缝隙仍可拖拽），悬停 / 拖拽时只显一条居中 1px 品牌色发丝线提示可拖。</li>
 * </ul>
 * <p>命中区与拖拽手势两种形态完全一致；{@code bar} 为默认值，页面级直接引入
 * {@code ResizeHandle} 的老用法视觉不变。</p>
 */
import { ref, onUnmounted } from 'vue';

const props = withDefaults(
  defineProps<{
    direction: 'horizontal' | 'vertical';
    /** 手柄形态：bar=实条小棍（现状视觉，默认），ghost=透明缝隙 + 悬停发丝线 */
    variant?: 'bar' | 'ghost';
  }>(),
  { variant: 'bar' },
);

const emit = defineEmits<{
  resize: [delta: number];
  resizeEnd: [];
}>();

const active = ref(false);
let startPos = 0;

function onMouseDown(e: MouseEvent) {
  e.preventDefault();
  active.value = true;
  startPos = props.direction === 'horizontal' ? e.clientX : e.clientY;
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
  document.body.style.cursor = props.direction === 'horizontal' ? 'col-resize' : 'row-resize';
  document.body.style.userSelect = 'none';
}

function onMouseMove(e: MouseEvent) {
  const currentPos = props.direction === 'horizontal' ? e.clientX : e.clientY;
  const delta = currentPos - startPos;
  startPos = currentPos;
  emit('resize', delta);
}

function onMouseUp() {
  active.value = false;
  document.removeEventListener('mousemove', onMouseMove);
  document.removeEventListener('mouseup', onMouseUp);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  emit('resizeEnd');
}

onUnmounted(() => {
  document.removeEventListener('mousemove', onMouseMove);
  document.removeEventListener('mouseup', onMouseUp);
});
</script>

<template>
  <div class="resize-handle" :class="[direction, `variant-${variant}`, { active }]" @mousedown="onMouseDown" />
</template>

<style scoped>
.resize-handle {
  flex-shrink: 0;
  transition: background 0.15s;
  z-index: 10;
}
.resize-handle.horizontal {
  width: 5px;
  cursor: col-resize;
}
.resize-handle.vertical {
  height: 5px;
  cursor: row-resize;
}

/* bar：实条小棍（现状形态） */
.resize-handle.variant-bar {
  background: var(--border-subtle, #333);
}
.resize-handle.variant-bar:hover,
.resize-handle.variant-bar.active {
  background: var(--brand-500, #007acc);
}

/* ghost：无中间小棍——IDE 式 1px 分隔线（常态可见，取 --ws-separator / --border-subtle），
   悬停 / 拖拽时整条线变成主题强调色，命中区仍为 5px，视觉不占宽度 */
.resize-handle.variant-ghost {
  background: transparent;
  position: relative;
}
.resize-handle.variant-ghost::before {
  content: '';
  position: absolute;
  background: var(--ws-separator, var(--border-subtle));
  opacity: 1;
  transition: background 0.15s, box-shadow 0.15s;
  pointer-events: none;
}
/* 左右分栏：竖条内一条 1px 竖向分隔线 */
.resize-handle.variant-ghost.horizontal::before {
  left: 50%;
  top: 0;
  width: 1px;
  height: 100%;
  transform: translateX(-50%);
}
/* 上下分栏：横条内一条 1px 横向分隔线 */
.resize-handle.variant-ghost.vertical::before {
  left: 0;
  top: 50%;
  width: 100%;
  height: 1px;
  transform: translateY(-50%);
}
.resize-handle.variant-ghost:hover::before,
.resize-handle.variant-ghost.active::before {
  background: var(--ws-accent, var(--brand-500));
  box-shadow: 0 0 0 1px var(--ws-accent, var(--brand-500));
}
</style>
