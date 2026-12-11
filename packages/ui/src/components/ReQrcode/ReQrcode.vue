<script setup lang="ts">
/**
 * ReQrcode —— 文本 / 链接的 SVG 二维码。
 *
 * <p>编码用 {@code qrcode} 的 `create()` 取模块矩阵（与 qrcode@1.5.4 同源），
 * 由本组件自己画成一张 SVG（按行合并 path，体积小、可缩放、暗色不发虚）。
 * 支持静区、前景/背景色、纠错级别、扫描动效与复制入口。</p>
 *
 * <pre>
 *   &lt;ReQrcode value="https://example.com" :size="180" copyable /&gt;
 * </pre>
 */
import { computed, ref, watch } from "vue";
import QRCode from "qrcode";
import ReIcon from "../ReIcon";

defineOptions({ name: "ReQrcode" });

const props = withDefaults(
  defineProps<{
    /** 要编码的文本（链接、JSON、邀请码等）；空串时不渲染二维码 */
    value?: string;
    /** 整体尺寸（px，含静区） */
    size?: number;
    /** 静区宽度（模块数，默认 2；0 表示不留白） */
    margin?: number;
    /** 前景色（默认深墨，扫码识别优先保证对比度） */
    color?: string;
    /** 背景色 */
    background?: string;
    /** 纠错级别 */
    errorCorrectionLevel?: "L" | "M" | "Q" | "H";
    /** 是否显示复制按钮 */
    copyable?: boolean;
    /** 是否显示扫描线动效 */
    scanning?: boolean;
    /** 无障碍名称 */
    label?: string;
  }>(),
  {
    value: "",
    size: 180,
    margin: 2,
    color: "#111827",
    background: "#ffffff",
    errorCorrectionLevel: "M",
    copyable: false,
    scanning: false,
    label: "二维码",
  },
);

const emit = defineEmits<{
  (e: "copied", value: string): void;
  (e: "error", error: unknown): void;
}>();

/** 模块矩阵（true = 深色模块） */
const matrix = ref<boolean[][]>([]);
const failed = ref(false);

watch(
  () => [props.value, props.errorCorrectionLevel] as const,
  ([text]) => {
    failed.value = false;
    if (!text) {
      matrix.value = [];
      return;
    }
    try {
      const qr = QRCode.create(text, { errorCorrectionLevel: props.errorCorrectionLevel });
      const count = qr.modules.size;
      const data = qr.modules.data;
      const rows: boolean[][] = [];
      for (let y = 0; y < count; y++) {
        const row: boolean[] = [];
        for (let x = 0; x < count; x++) row.push(Boolean(data[y * count + x]));
        rows.push(row);
      }
      matrix.value = rows;
    } catch (error) {
      matrix.value = [];
      failed.value = true;
      emit("error", error);
    }
  },
  { immediate: true },
);

/** 含静区的模块总数 */
const cells = computed(() => matrix.value.length + props.margin * 2);

/** 按行合并连续深色模块，压成一条 path（比每格一个 rect 小一个数量级） */
const path = computed(() => {
  if (!matrix.value.length) return "";
  const m = props.margin;
  const parts: string[] = [];
  matrix.value.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      parts.push(`M${start + m} ${y + m}h${x - start}v1h-${x - start}z`);
    }
  });
  return parts.join("");
});

const copied = ref(false);

async function copy(): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(props.value);
    } else {
      const area = document.createElement("textarea");
      area.value = props.value;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    copied.value = true;
    emit("copied", props.value);
    window.setTimeout(() => (copied.value = false), 1600);
  } catch (error) {
    emit("error", error);
  }
}
</script>

<template>
  <div class="re-qrcode" :style="{ width: `${size}px`, '--re-qrcode-size': `${size}px`, '--re-qrcode-fg': color, '--re-qrcode-bg': background }">
    <div class="re-qrcode__frame" role="img" :aria-label="label">
      <svg
        v-if="matrix.length"
        class="re-qrcode__svg"
        :viewBox="`0 0 ${cells} ${cells}`"
        :width="size"
        :height="size"
        shape-rendering="crispEdges"
      >
        <rect :width="cells" :height="cells" :fill="background" />
        <path :d="path" :fill="color" />
      </svg>
      <div v-else-if="failed" class="re-qrcode__empty">内容无法编码</div>
      <div v-else class="re-qrcode__empty">暂无可编码内容</div>
      <span v-if="scanning && matrix.length" class="re-qrcode__scan" aria-hidden="true" />
    </div>

    <button
      v-if="copyable && value"
      type="button"
      class="re-qrcode__copy"
      :aria-label="copied ? '已复制' : '复制内容'"
      :title="copied ? '已复制' : '复制内容'"
      @click="copy"
    >
      <ReIcon :name="copied ? 'Select' : 'CopyDocument'" :size="13" />
      <span>{{ copied ? "已复制" : "复制" }}</span>
    </button>
  </div>
</template>

<style scoped>
.re-qrcode {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 100%;
}

.re-qrcode__frame {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: var(--re-qrcode-bg);
  border-radius: var(--radius-md, 8px);
}

.re-qrcode__svg {
  display: block;
  width: min(100%, var(--re-qrcode-size));
  height: auto;
}

.re-qrcode__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--re-qrcode-size);
  height: var(--re-qrcode-size);
  color: var(--text-tertiary);
  font-size: 12px;
}

/* 扫描线：仅装饰，prefers-reduced-motion 下静止 */
.re-qrcode__scan {
  position: absolute;
  left: 6%;
  right: 6%;
  top: 8%;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(90deg, transparent, var(--brand-500), transparent);
  animation: re-qrcode-scan 2.4s var(--ease-out, ease-in-out) infinite;
}

@keyframes re-qrcode-scan {
  0% { transform: translateY(0); opacity: 0; }
  15% { opacity: 1; }
  85% { opacity: 1; }
  100% { transform: translateY(calc(var(--re-qrcode-size) * 0.82)); opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .re-qrcode__scan { animation: none; opacity: 0.6; }
}

.re-qrcode__copy {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  color: var(--text-secondary);
  font-size: 12px;
  background: transparent;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm, 6px);
  cursor: pointer;
}

.re-qrcode__copy:hover {
  color: var(--brand-500);
  border-color: var(--brand-500);
}

.re-qrcode__copy:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
</style>
