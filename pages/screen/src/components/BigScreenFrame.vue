<!--
  BigScreenFrame —— 大屏舞台适配器

  <p>把拼装好的完整 HTML 文档（three-screen-lab 产物）以 iframe srcdoc 承载。
  three-screen-lab 的 VizLabRuntime.mountStage 按 iframe 的 innerWidth/innerHeight
  等比缩放舞台，所以本组件只需让 iframe 铺满一个固定宽高比的容器，
  内部缩放由屏幕自身的 runtime 完成。</p>

  @since 4.0.0.52
-->
<script setup lang="ts">
import { computed, ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    /** 已拼装的完整 HTML 文档文本；null/undefined 表示尚未就绪 */
    doc?: string | null;
    /** 舞台设计宽度（px），决定容器宽高比 */
    width: number;
    /** 舞台设计高度（px） */
    height: number;
    /** 文档仍在异步拼装 */
    loading?: boolean;
    /** 当前屏标题（用于 iframe 无障碍名称） */
    title?: string;
  }>(),
  { doc: null, loading: false, title: "可视化大屏舞台" },
);

const emit = defineEmits<{ (e: "loaded"): void }>();

/** srcdoc 每次更换都要重新等 load 事件 */
const rendered = ref(false);
watch(
  () => props.doc,
  () => {
    rendered.value = false;
  },
);

const stageStyle = computed(() => ({ aspectRatio: `${props.width} / ${props.height}` }));

const hint = computed(() => {
  if (props.loading || !props.doc) return "正在拼装大屏…";
  if (!rendered.value) return "正在装载大屏…";
  return "";
});

function onLoad(): void {
  rendered.value = true;
  emit("loaded");
}
</script>

<template>
  <div class="bs-frame" :style="stageStyle">
    <iframe
      v-if="doc"
      class="bs-frame__stage"
      :title="`${title}舞台`"
      sandbox="allow-scripts"
      :srcdoc="doc"
      @load="onLoad"
    />
    <div v-if="loading || !doc || !rendered" class="bs-frame__veil" role="status" aria-live="polite">
      <span class="bs-frame__orbit" aria-hidden="true" />
      <span class="bs-frame__hint">{{ hint }}</span>
    </div>
  </div>
</template>

<style scoped>
.bs-frame {
  position: relative;
  width: 100%;
  max-width: 100%;
  margin: 0 auto;
  background: var(--screen-bg);
  border: 1px solid var(--screen-border);
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: var(--screen-shadow);
}

.bs-frame__stage {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: var(--screen-bg);
}

.bs-frame__veil {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  background: var(--screen-bg);
  color: var(--screen-text-secondary);
  font-size: 0.85rem;
  letter-spacing: 0.08em;
}

.bs-frame__orbit {
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 50%;
  border: 2px solid var(--screen-orbit-border);
  border-top-color: var(--screen-accent);
  animation: bs-frame-spin 0.9s linear infinite;
}

@media (prefers-reduced-motion: reduce) {
  .bs-frame__orbit {
    animation: none;
  }
}

@keyframes bs-frame-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
