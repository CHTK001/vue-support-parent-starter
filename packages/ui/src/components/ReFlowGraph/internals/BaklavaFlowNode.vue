<script setup lang="ts">
/**
 * BaklavaJS 的 ReFlowGraph 卡片节点视图。
 *
 * 保留与 X6 FlowNodeCard 一致的 koi 视觉语言（图标磁贴 / 状态环 / 状态文本），
 * 四向端口用 Baklava 的 NodeInterface 渲染，连接坐标仍由 Baklava 原生计算。
 */
import { computed } from "vue";
import { Components } from "@baklavajs/renderer-vue";
import type { BaklavaFlowNode, BaklavaFlowNodeFields } from "./baklava-shared";

const props = defineProps<{
  node: BaklavaFlowNode;
  visual?: Partial<BaklavaFlowNodeFields>;
  selected?: boolean;
  dragging?: boolean;
  draggable?: boolean;
}>();

/** 第三方节点对象不响应式，视觉字段优先取宿主维护的镜像。 */
const view = computed(() => ({ ...props.node, ...props.visual }) as BaklavaFlowNode);

const emit = defineEmits<{
  (e: "select"): void;
  (e: "start-drag", ev: PointerEvent): void;
}>();

const NodeInterfaceView = Components.NodeInterface;

const statusKind = computed<"error" | "done" | "running" | "idle">(() => {
  const raw = (view.value.flowStrokeColor || "").toLowerCase();
  if (raw) return /error|danger|alarm|fail|red|p0|p1/.test(raw) ? "error" : "done";
  return view.value.flowLooping ? "running" : "idle";
});

const classes = computed(() => [
  `is-${statusKind.value}`,
  {
    "is-selected": props.selected,
    "is-dragging": props.dragging,
    "is-looping": view.value.flowLooping,
  },
]);

const nodeStyle = computed(() => ({
  top: `${view.value.position?.y ?? 0}px`,
  left: `${view.value.position?.x ?? 0}px`,
  width: `${view.value.width ?? 216}px`,
  "--flow-node-accent": view.value.flowColor || "var(--brand-500)",
}));

const cardStyle = computed(() => {
  const style: Record<string, string> = {};
  if (view.value.flowStrokeColor) {
    style.boxShadow = `0 0 0 ${Math.max(1, view.value.flowStrokeWidth || 1.5)}px ${view.value.flowStrokeColor}, var(--shadow-md)`;
  }
  return style;
});

function portClass(key: string): string {
  const direction = key.replace(/^(in|out)_/, "");
  return `re-flow-baklava__port--${key.startsWith("in_") ? "in" : "out"}-${direction}`;
}

function startDrag(ev: PointerEvent): void {
  if (props.draggable === false) return;
  emit("select");
  emit("start-drag", ev);
}
</script>

<template>
  <div
    :id="node.id"
    class="baklava-node re-flow-baklava-node"
    :class="classes"
    :style="[nodeStyle, cardStyle]"
    :data-node-id="view.flowId"
    :data-node-type="view.flowType"
    @pointerdown="emit('select')"
  >
    <div class="re-flow-baklava-node__head" @pointerdown.stop="startDrag">
      <span class="re-flow-baklava-node__icon">
        <img v-if="view.flowImage" :src="view.flowImage" alt="" />
        <svg v-else viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="view.flowIconPath" :d="view.flowIconPath" />
        </svg>
      </span>
      <span class="re-flow-baklava-node__label" :title="view.flowLabel || view.title">{{ view.flowLabel || view.title }}</span>
      <span class="re-flow-baklava-node__state" aria-hidden="true">
        <svg v-if="statusKind === 'done'" viewBox="0 0 16 16">
          <path d="M4 8.5l2.5 2.5L12 5.5" />
        </svg>
        <span v-else-if="statusKind === 'error'">!</span>
      </span>
    </div>
    <div v-if="view.flowStateText" class="re-flow-baklava-node__state-text">{{ view.flowStateText }}</div>

    <NodeInterfaceView
      v-for="(intf, key) in node.inputs"
      :key="key"
      :node="node"
      :intf="intf"
      :class="portClass(String(key))"
    />
    <NodeInterfaceView
      v-for="(intf, key) in node.outputs"
      :key="key"
      :node="node"
      :intf="intf"
      :class="portClass(String(key))"
    />
  </div>
</template>

<style scoped>
.re-flow-baklava-node {
  position: absolute;
  box-sizing: border-box;
  min-height: 64px;
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  color: var(--text-primary);
  cursor: grab;
  user-select: none;
  transition: border-color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out);
}
.re-flow-baklava-node.is-selected {
  border-color: var(--brand-500);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--brand-500) 28%, transparent), var(--shadow-md);
}
.re-flow-baklava-node.is-dragging { cursor: grabbing; }
.re-flow-baklava-node__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.re-flow-baklava-node__icon {
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  background: var(--flow-node-accent);
  color: var(--text-inverse);
}
.re-flow-baklava-node__icon img,
.re-flow-baklava-node__icon svg {
  width: 18px;
  height: 18px;
  object-fit: contain;
}
.re-flow-baklava-node__icon svg path {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.re-flow-baklava-node__label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
}
.re-flow-baklava-node__state {
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--border-default);
  border-radius: 50%;
  color: var(--status-success);
  font-size: 10px;
  font-weight: 700;
}
.re-flow-baklava-node__state svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.re-flow-baklava-node.is-done .re-flow-baklava-node__state { border-color: var(--status-success); }
.re-flow-baklava-node.is-error .re-flow-baklava-node__state { border-color: var(--status-error); color: var(--status-error); }
.re-flow-baklava-node.is-running .re-flow-baklava-node__state {
  border-color: var(--brand-500);
  border-top-color: transparent;
  animation: re-flow-baklava-spin 0.9s linear infinite;
}
.re-flow-baklava-node.is-looping {
  box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--brand-500) 78%, transparent), var(--shadow-md);
}
.re-flow-baklava-node__state-text {
  margin-top: 6px;
  width: fit-content;
  max-width: 100%;
  padding: 1px 7px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font: 10px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 四向端口：NodeInterface 原生负责连线命中与坐标，这里只把它摆到卡片四边。 */
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-top),
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-right),
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-bottom),
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-left),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-top),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-right),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-bottom),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-left) {
  position: absolute;
  width: 0;
  height: 0;
  margin: 0;
  padding: 0;
  font-size: 0;
}
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-top) { left: 50%; top: 0; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-right) { left: 100%; top: 50%; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-bottom) { left: 50%; top: 100%; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-left) { left: 0; top: 50%; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-top) { left: 50%; top: 0; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-right) { left: 100%; top: 50%; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-bottom) { left: 50%; top: 100%; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-left) { left: 0; top: 50%; }
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-top .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-right .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-bottom .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-left .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-top .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-right .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-bottom .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-left .__port) {
  position: absolute;
  width: 9px;
  height: 9px;
  transform: translate(-50%, -50%);
  border: 1.6px solid var(--brand-500);
  border-radius: 50%;
  background: var(--bg-container);
}
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-left .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--in-bottom .__port) { border-color: var(--status-success); }
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-right .__port),
.re-flow-baklava-node :deep(.re-flow-baklava__port--out-top .__port) { border-color: var(--brand-500); }

@keyframes re-flow-baklava-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .re-flow-baklava-node.is-running .re-flow-baklava-node__state { animation: none; }
}
</style>
