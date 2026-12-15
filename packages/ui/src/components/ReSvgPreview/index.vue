<!--
  ReSvgPreview —— SVG 预览组件（沙箱渲染 + 服务端/前端双层净化）。

  模型输出的 SVG 是可执行内容，直接 innerHTML 等于在页面里执行它的脚本，
  因此本组件做了三层：
    1) 前端 sanitize（删 script/事件/javascript:/外链/foreignObject，CSS 表达式），
       与后端 SvgSanitizer 同口径；
    2) sandbox iframe 渲染（默认不给 allow-scripts / allow-same-origin；
       脚本仅音频解码等宿主显式 allowScripts 时才给）；
    3) 截断/无 svg 时明确报错态，不拿残缺图冒充完成。

  动画（animateTransform 等）在 sandbox 内可播放；音频解码如需脚本，必须由
  宿主通过 props.allowScripts 显式开启（默认不给 allow-scripts，拒绝脚本执行）。
-->
<template>
  <div class="re-svg-preview" :class="{ 'is-dark': isDark }">
    <div v-if="status === 'ready' && sanitized" class="re-svg-preview__toolbar">
      <span v-if="copyState === 'copied'" class="re-svg-preview__copy-ok" role="status">已复制</span>
      <span v-else-if="copyState === 'failed'" class="re-svg-preview__copy-fail" role="alert">复制失败</span>
      <ReButton layout="square" icon="CopyDocument" tip="复制 SVG 源码" aria-label="复制 SVG 源码" @click="copySvg" />
      <ReButton layout="square" icon="Download" tip="下载 SVG 文件" aria-label="下载 SVG 文件" @click="downloadSvg" />
      <ReButton layout="square" icon="ZoomIn" tip="放大预览" aria-label="放大预览" @click="zoomOpen = true" />
    </div>
    <!-- 成功：沙箱 iframe -->
    <iframe
      v-if="status === 'ready' && frameSrcdoc"
      class="re-svg-preview__frame"
      :style="{ height: frameHeight }"
      :srcdoc="frameSrcdoc"
      :sandbox="sandboxAttr"
      :title="title"
      loading="lazy"
      referrerpolicy="no-referrer"
      @load="onFrameLoad"
    />

    <!-- 进行中：骨架盒（与真实画布同盒形，避免布局跳动） -->
    <div v-else-if="status === 'loading'" class="re-svg-preview__skeleton" role="status" aria-busy="true">
      <div class="re-svg-preview__sk-line" style="width: 62%" />
      <div class="re-svg-preview__sk-line" style="width: 84%" />
      <div class="re-svg-preview__sk-line" style="width: 44%" />
      <span class="re-svg-preview__sk-text">{{ loadingText }}</span>
    </div>

    <!-- 失败：真实原因 + 重试 -->
    <div v-else-if="status === 'error'" class="re-svg-preview__error" role="alert">
      <p class="re-svg-preview__error-text">{{ errorText }}</p>
      <ReButton v-if="retryable" layout="square" icon="Refresh" :tip="retryLabel" :aria-label="retryLabel" @click="emit('retry')" />
    </div>

    <!-- 空态：还没生成 -->
    <div v-else class="re-svg-preview__empty">
      <p class="re-svg-preview__empty-text">{{ emptyText }}</p>
    </div>

    <!-- 源码只读（调试/审计） -->
    <pre v-if="showSource" class="re-svg-preview__source">{{ sanitized || props.svg }}</pre>

    <ElDialog v-model="zoomOpen" :title="title" width="92%" top="4vh" destroy-on-close append-to-body>
      <div v-if="frameSrcdoc" class="re-svg-preview__toolbar re-svg-preview__toolbar--zoom">
        <span v-if="copyState === 'copied'" class="re-svg-preview__copy-ok" role="status">已复制</span>
        <span v-else-if="copyState === 'failed'" class="re-svg-preview__copy-fail" role="alert">复制失败</span>
        <ReButton layout="square" icon="CopyDocument" tip="复制 SVG 源码" aria-label="复制 SVG 源码" @click="copySvg" />
        <ReButton layout="square" icon="Download" tip="下载 SVG 文件" aria-label="下载 SVG 文件" @click="downloadSvg" />
      </div>
      <iframe v-if="zoomOpen && frameSrcdoc" :srcdoc="frameSrcdoc" class="re-svg-preview__frame re-svg-preview__frame--zoom"
        :sandbox="sandboxAttr" :title="title" referrerpolicy="no-referrer" />
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElDialog } from "element-plus";
import { sanitizeSvg, sanitizeSvgDom } from "./sanitize";
import ReButton from "../ReButton/index";

/**
 * 组件属性。
 */
export interface ReSvgPreviewProps {
  /** 模型原始 SVG 输出（未净化）；空字符串表示尚无结果 */
  svg?: string;
  /** iframe 标题（无障碍） */
  title?: string;
  /** 是否允许 sandbox 内脚本（音频解码等需要时显式开启） */
  allowScripts?: boolean;
  /** 生成中 */
  loading?: boolean;
  /** 生成中提示文案 */
  loadingText?: string;
  /** 空态文案 */
  emptyText?: string;
  /** 失败文案（为空时用通用提示） */
  error?: string;
  /** 错误态是否提供重试按钮 */
  retryable?: boolean;
  /** 重试按钮文案（同时作 tip/aria-label） */
  retryLabel?: string;
  /** 是否展示源码（只读） */
  showSource?: boolean;
  /** 同源沙箱（默认不给；需要读 contentDocument 探针时宿主自行开启并自担风险） */
  sameOrigin?: boolean;
  /** 画布高度（px 或 CSS 值）；缺省 "<height>px" */
  height?: number | string;
  /** 下载文件名（不含扩展名亦可，会自动补 .svg）；缺省按会话序号命名 */
  downloadName?: string;
}

const props = withDefaults(defineProps<ReSvgPreviewProps>(), {
  svg: "",
  title: "SVG 预览",
  allowScripts: false,
  loading: false,
  loadingText: "正在生成 SVG…",
  emptyText: "还没有生成结果",
  error: "",
  retryable: true,
  retryLabel: "重试生成",
  showSource: false,
  sameOrigin: false,
  height: 260,
  downloadName: "",
});

const emit = defineEmits<{
  /** 重试（宿主重新发起生成） */
  retry: [];
  /** sandbox 里脚本真正跑起来后触发（仅供探针/埋点，不得作业务判据） */
  ready: [];
}>();

const zoomOpen = ref(false);

/** 先删除式净化，再进 DOMPurify 复核；为空表示不可渲染 */
const baseSanitized = computed(() => sanitizeSvg(props.svg));
const sanitized = ref("");
watch(
  baseSanitized,
  (value) => {
    if (!value) {
      sanitized.value = "";
      return;
    }
    void sanitizeSvgDom(value).then((cleaned) => {
      sanitized.value = cleaned;
    });
  },
  { immediate: true },
);

const copyState = ref<"idle" | "copied" | "failed">("idle");
let copyTimer: ReturnType<typeof setTimeout> | null = null;

async function copySvg(): Promise<void> {
  if (!sanitized.value) return;
  try {
    await navigator.clipboard.writeText(sanitized.value);
    copyState.value = "copied";
  } catch {
    // 剪贴板不可用（如非安全上下文）时明确失败态，不伪造成功
    copyState.value = "failed";
  }
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copyState.value = "idle";
  }, 2000);
}

const resolvedDownloadName = computed(() => {
  const raw = (props.downloadName || "").trim();
  const base = raw ? raw.replace(/\.svg$/i, "") : "generated-svg";
  return `${base}.svg`;
});

function downloadSvg(): void {
  if (!sanitized.value) return;
  const blob = new Blob([sanitized.value], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = resolvedDownloadName.value;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** 渲染状态 */
const status = computed<"ready" | "loading" | "error" | "empty">(() => {
  if (props.loading) return "loading";
  if (props.error) return "error";
  if (baseSanitized.value) return "ready";
  // 有原始输入但净化后为空 = 不可用（截断/无 svg），不是“暂无”
  if (props.svg && props.svg.trim()) return "error";
  return "empty";
});

const errorText = computed(() => {
  if (props.error) return props.error;
  if (props.svg && props.svg.trim()) return "生成结果不完整或不可用（缺少完整的 <svg>…</svg>），请重试";
  return "生成失败，请重试";
});

/** iframe 的 sandbox 令牌集合 */
const sandboxAttr = computed(() => {
  const tokens: string[] = [];
  if (props.allowScripts) tokens.push("allow-scripts");
  if (props.sameOrigin) tokens.push("allow-same-origin");
  return tokens.join(" ");
});

/** 注入 iframe 的文档（只放净化后的 svg 本身，不拼宿主脚本） */
const frameSrcdoc = computed(() => {
  const value = sanitized.value || baseSanitized.value;
  if (!value) return "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent}svg{display:block;width:100%;height:100%}</style></head><body>${value}</body></html>`;
});

/** 画布高度：优先按 viewBox 宽高比自适应（夹在 180~560px），无比例时回退固定高 */
const frameHeight = computed(() => {
  if (typeof props.height === "string") return props.height;
  const value = sanitized.value || baseSanitized.value;
  const m = value.match(/viewBox\s*=\s*["']\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*["']/i);
  if (m) {
    const w = Number(m[3]);
    const h = Number(m[4]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      const ratio = h / w;
      const adaptive = Math.round(Math.min(560, Math.max(180, 640 * ratio)));
      return `${adaptive}px`;
    }
  }
  return `${props.height}px`;
});

function onFrameLoad() {
  emit("ready");
}

const isDark = ref(false);
let darkObserver: MutationObserver | null = null;
watch(
  () => document.documentElement.classList.contains("dark"),
  (v) => {
    isDark.value = v;
  },
  { immediate: true },
);
if (typeof MutationObserver !== "undefined") {
  darkObserver = new MutationObserver(() => {
    isDark.value = document.documentElement.classList.contains("dark");
  });
  darkObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
}
onBeforeUnmount(() => {
  darkObserver?.disconnect();
  if (copyTimer) clearTimeout(copyTimer);
});
</script>

<style scoped>
.re-svg-preview {
  --rsp-border: var(--border-subtle);
  --rsp-bg: var(--bg-container);
  --rsp-fg: var(--text-primary);
  --rsp-muted: var(--text-secondary);
  --rsp-danger: var(--status-error);
  --rsp-accent: var(--brand-500);
  border: 1px solid var(--rsp-border);
  border-radius: 10px;
  background: var(--rsp-bg);
  color: var(--rsp-fg);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.re-svg-preview.is-dark {
  --rsp-border: var(--border-subtle);
  --rsp-bg: var(--bg-container);
  --rsp-fg: var(--text-primary);
  --rsp-muted: var(--text-secondary);
}
.re-svg-preview__toolbar {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
}
.re-svg-preview__toolbar--zoom {
  margin-bottom: 10px;
}
.re-svg-preview__copy-ok {
  font-size: 12px;
  color: var(--status-success);
}
.re-svg-preview__copy-fail {
  font-size: 12px;
  color: var(--status-error);
}
.re-svg-preview__frame {
  width: 100%;
  border: 1px solid var(--rsp-border);
  border-radius: 8px;
  background: transparent;
}
.re-svg-preview__frame--zoom {
  height: 78vh;
}
.re-svg-preview__skeleton {
  border: 1px dashed var(--rsp-border);
  border-radius: 8px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 120px;
}
.re-svg-preview__sk-line {
  height: 14px;
  border-radius: 7px;
  background: linear-gradient(90deg, var(--rsp-border) 25%, var(--rsp-muted) 50%, var(--rsp-border) 75%);
  background-size: 200% 100%;
  animation: rsp-shimmer 1.4s infinite linear;
  opacity: 0.5;
}
@keyframes rsp-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .re-svg-preview__sk-line { animation: none; }
}
.re-svg-preview__sk-text,
.re-svg-preview__empty-text {
  color: var(--rsp-muted);
  font-size: 13px;
}
.re-svg-preview__empty {
  border: 1px dashed var(--rsp-border);
  border-radius: 8px;
  padding: 24px 16px;
  text-align: center;
}
.re-svg-preview__error {
  border: 1px solid var(--rsp-border);
  border-left: 3px solid var(--rsp-danger);
  border-radius: 8px;
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.re-svg-preview__error-text {
  margin: 0;
  color: var(--rsp-danger);
  font-size: 13px;
}
.re-svg-preview__source {
  margin: 0;
  max-height: 220px;
  overflow: auto;
  background: var(--rsp-border);
  color: var(--rsp-fg);
  border-radius: 8px;
  padding: 10px;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
