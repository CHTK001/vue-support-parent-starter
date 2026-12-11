<script setup lang="ts">
/**
 * ReSignature —— 手写签名画板。
 *
 * <p>canvas 上按归一化坐标记录笔迹（容器变宽/DPR 变化后按比例重绘），
 * 「确认」时导出 dataURL 并 v-model 回写；「清除」清空并回写空串。
 * 底色默认透明，可传 background 变成白底图；`disabled` 时只读展示。</p>
 *
 * <pre>
 *   &lt;ReSignature v-model="signature" :height="180" @change="save" /&gt;
 * </pre>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ReIcon from "../ReIcon";

defineOptions({ name: "ReSignature" });

const props = withDefaults(
  defineProps<{
    /** 签名图片（dataURL），v-model */
    modelValue?: string;
    /** 画板高度（px） */
    height?: number;
    /** 笔迹颜色（不传则用主题文字色） */
    color?: string;
    /** 背景色（默认透明；传 #fff 可导出白底图） */
    background?: string;
    /** 只读展示 */
    disabled?: boolean;
    /** 是否显示底部操作条（撤销 / 清除 / 确认） */
    showToolbar?: boolean;
    /** 确认按钮文案 */
    confirmText?: string;
    /** 清除按钮文案 */
    clearText?: string;
  }>(),
  {
    modelValue: "",
    height: 180,
    color: "",
    background: "transparent",
    disabled: false,
    showToolbar: true,
    confirmText: "确认签名",
    clearText: "清除",
  },
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  /** 确认 / 清除后触发（携带新的 dataURL） */
  (e: "change", value: string): void;
  (e: "cleared"): void;
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const wrapRef = ref<HTMLElement | null>(null);
const drawing = ref(false);
const dirty = ref(false);

/** 归一化笔迹：[[x0,y0],[x1,y1],…]（0~1 坐标，容器变化后按比例重绘） */
const strokes = ref<Array<Array<[number, number]>>>([[]]);

const resolvedColor = computed(() => props.color || "#111827");

function canvas(): HTMLCanvasElement | null {
  return canvasRef.value;
}

function syncSize(): void {
  const el = canvas();
  const wrap = wrapRef.value;
  if (!el || !wrap) return;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(wrap.clientWidth));
  const height = Math.max(1, Math.round(props.height));
  el.width = Math.round(width * dpr);
  el.height = Math.round(height * dpr);
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
  const ctx = el.getContext("2d");
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paint();
}

/** 画底色 / 已有签名 / 当前笔迹 */
function paint(): void {
  const el = canvas();
  const ctx = el?.getContext("2d");
  if (!el || !ctx) return;
  const width = el.clientWidth;
  const height = el.clientHeight;
  ctx.clearRect(0, 0, width, height);
  if (props.background && props.background !== "transparent") {
    ctx.fillStyle = props.background;
    ctx.fillRect(0, 0, width, height);
  }
  // 已确认的签名图（外部传进来的 dataURL）
  if (props.modelValue && !dirty.value) {
    const img = new Image();
    img.onload = () => {
      if (!canvas()) return;
      ctx.drawImage(img, 0, 0, width, height);
    };
    img.src = props.modelValue;
  }
  paintStrokes(ctx, width, height);
}

function paintStrokes(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 2;
  ctx.strokeStyle = resolvedColor.value;
  for (const stroke of strokes.value) {
    if (stroke.length < 2) continue;
    ctx.beginPath();
    stroke.forEach(([x, y], index) => {
      const px = x * width;
      const py = y * height;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
}

function point(event: PointerEvent): [number, number] {
  const rect = canvas()!.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
  return [x, y];
}

function start(event: PointerEvent): void {
  if (props.disabled) return;
  canvas()?.setPointerCapture?.(event.pointerId);
  drawing.value = true;
  dirty.value = true;
  if (!strokes.value.length) strokes.value = [[]];
  strokes.value[strokes.value.length - 1].push(point(event));
  paint();
}

function move(event: PointerEvent): void {
  if (!drawing.value || props.disabled) return;
  strokes.value[strokes.value.length - 1].push(point(event));
  paint();
}

function end(event: PointerEvent): void {
  if (!drawing.value) return;
  drawing.value = false;
  canvas()?.releasePointerCapture?.(event.pointerId);
}

function undo(): void {
  if (props.disabled || strokes.value.length <= 1) return;
  strokes.value = strokes.value.slice(0, -1);
  paint();
}

function clear(): void {
  if (props.disabled) return;
  strokes.value = [[]];
  dirty.value = false;
  paint();
  emit("update:modelValue", "");
  emit("change", "");
  emit("cleared");
}

function confirm(): void {
  if (props.disabled) return;
  const dataUrl = exportData();
  if (!dataUrl) return;
  dirty.value = false;
  emit("update:modelValue", dataUrl);
  emit("change", dataUrl);
}

/** 导出当前笔迹（不含只读展示的外部图） */
function exportData(): string {
  const el = canvas();
  if (!el) return "";
  if (!strokes.value.some((stroke) => stroke.length > 1)) return "";
  return el.toDataURL("image/png");
}

const hasInk = computed(() => strokes.value.some((stroke) => stroke.length > 1) || Boolean(props.modelValue));

const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => syncSize()) : null;

onMounted(() => {
  if (wrapRef.value && observer) observer.observe(wrapRef.value);
  syncSize();
});

onBeforeUnmount(() => observer?.disconnect());

watch(() => props.height, () => syncSize());

watch(
  () => props.modelValue,
  (next) => {
    // 外部清空（如重置示例）时同步画板
    if (!next) {
      dirty.value = false;
      strokes.value = [[]];
    }
    paint();
  },
);

defineExpose({ clear, undo, confirm, toDataURL: exportData });
</script>

<template>
  <div class="re-signature" :class="{ 'is-disabled': disabled }">
    <div ref="wrapRef" class="re-signature__board" :style="{ height: `${height}px`, background }">
      <canvas
        ref="canvasRef"
        class="re-signature__canvas"
        role="img"
        aria-label="签名画板"
        @pointerdown.prevent="start"
        @pointermove.prevent="move"
        @pointerup="end"
        @pointercancel="end"
        @pointerleave="end"
      />
      <span v-if="!hasInk" class="re-signature__hint" aria-hidden="true">在此处手写签名</span>
    </div>

    <div v-if="showToolbar" class="re-signature__toolbar">
      <button type="button" class="re-signature__btn" :disabled="disabled || strokes.length <= 1" @click="undo">
        <ReIcon name="RefreshLeft" :size="13" /> 撤销
      </button>
      <button type="button" class="re-signature__btn" :disabled="disabled || !hasInk" @click="clear">
        <ReIcon name="Delete" :size="13" /> {{ clearText }}
      </button>
      <button type="button" class="re-signature__btn is-primary" :disabled="disabled || !hasInk" @click="confirm">
        <ReIcon name="Select" :size="13" /> {{ confirmText }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.re-signature {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: 100%;
}

.re-signature__board {
  position: relative;
  width: 100%;
  overflow: hidden;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md, 8px);
}

.re-signature.is-disabled .re-signature__board {
  border-style: solid;
  background: var(--bg-fill);
}

.re-signature__canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: crosshair;
}

.re-signature.is-disabled .re-signature__canvas {
  cursor: default;
}

.re-signature__hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
  font-size: 12px;
  pointer-events: none;
}

.re-signature__toolbar {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.re-signature__btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  color: var(--text-secondary);
  font-size: 12px;
  background: transparent;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm, 6px);
  cursor: pointer;
}

.re-signature__btn:hover:not(:disabled) {
  color: var(--text-primary);
  border-color: var(--brand-500);
}

.re-signature__btn.is-primary {
  color: var(--brand-500);
  border-color: var(--brand-500);
}

.re-signature__btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.re-signature__btn:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
</style>
