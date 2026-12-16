<template>
  <!-- Modern 布局（异步加载） -->
  <ModernLayout
    v-if="layout === 'modern'"
    :description="description"
    :image="image"
    :image-size="imageSize"
    v-bind="$attrs"
  >
    <template v-if="$slots.default" #default>
      <slot />
    </template>
    <template v-if="$slots.image" #image>
      <slot name="image" />
    </template>
    <template v-if="$slots.description" #description>
      <slot name="description" />
    </template>
  </ModernLayout>

  <!-- plot 布局：hairline plot 图挂载到 .re-empty__figure；始终保留（非 plot 布局下 v-show 隐藏，
       这样 layout 切换时图宿主始终存在，图的生命周期才由 mount/destroy 单独控制） -->
  <div v-show="layout === 'plot' && !plotFailed" class="re-empty__figure" ref="figureEl" />
  <div v-if="layout === 'plot' && plotFailed" class="re-empty__fallback" role="status">
    <slot name="description">{{ description || "暂无数据" }}</slot>
  </div>
  <!-- plot 布局的默认插槽（动作区）：el/modern 已各自渲染，plot 此前漏了这一份，
       导致宿主的「重试 / 清除筛选」按钮在 plot 空态下从不显示。 -->
  <div v-if="layout === 'plot' && $slots.default" class="re-empty__actions">
    <slot />
  </div>

  <!-- 默认 el-empty 布局 -->
  <el-empty
    v-if="layout === 'el'"
    v-bind="$attrs"
    :image="image"
    :image-size="imageSize"
    :description="description"
  >
    <template v-if="$slots.default" #default>
      <slot />
    </template>
    <template v-if="$slots.image" #image>
      <slot name="image" />
    </template>
    <template v-if="$slots.description" #description>
      <slot name="description" />
    </template>
  </el-empty>
</template>

<script setup lang="ts">
/**
 * ReEmpty —— 空状态组件
 *
 * 透传 el-empty 全部能力。
 *   - layout：布局变体，"el"（默认，el-empty）/ "modern"（现代化扁平空状态）
 *            / "plot"（以 hairline plot 图代替文字，挂载于 .re-empty__figure）
 */
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Figure } from "@lucasmarkes/hairline";

/** Modern 布局组件（按需异步加载） */
const ModernLayout = defineAsyncComponent(() => import("./layouts/Modern.vue"));

defineOptions({ name: "ReEmpty" });

const props = withDefaults(
  defineProps<{
    /** 布局变体："el"（默认 el-empty）/ "modern"（现代化扁平空状态）/ "plot"（hairline 图） */
    layout?: "el" | "modern" | "plot";
    image?: string;
    imageSize?: number;
    description?: string;
  }>(),
  {
    layout: "el",
    image: undefined,
    imageSize: undefined,
    description: undefined,
  },
);

/** 图挂载的位置；plot 布局下是唯一的根元素 */
const figureEl = ref<HTMLDivElement>();
const figure = ref<Figure | null>(null);
const plotFailed = ref(false);
let figureGeneration = 0;
let disposed = false;

/** 挂载 plot 图（SSR 安全：没有 DOM 时不创建） */
async function mountFigure() {
  // SSR 安全：无 DOM 时不创建。
  if (typeof document === "undefined" || disposed || props.layout !== "plot") return;
  const el = figureEl.value;
  if (!el) return;
  const generation = ++figureGeneration;
  plotFailed.value = false;
  // @lucasmarkes/hairline 是可选依赖：仅 "plot" 布局需要，动态 import
  // 避免包未安装时阻塞整个 ReEmpty 的模块加载。
  try {
    const { plot } = await import("@lucasmarkes/hairline");
    if (disposed || generation !== figureGeneration || props.layout !== "plot" || figureEl.value !== el || !el.isConnected) return;
    figure.value?.destroy();
    figure.value = plot(el, { theme: "auto" });
    if (props.description) figure.value.update({ label: props.description });
  } catch {
    // 可选插图加载失败时仍展示业务空态；离开页面后的迟到结果不能重新挂图。
    if (!disposed && generation === figureGeneration && props.layout === "plot") {
      figure.value?.destroy();
      figure.value = null;
      plotFailed.value = true;
    }
  }
}

/** 销毁图（幂等：停止动画，卸下 svg / aria / 属性） */
function unmountFigure() {
  ++figureGeneration;
  figure.value?.destroy();
  figure.value = null;
}

onMounted(() => {
  if (props.layout === "plot") nextTick(mountFigure);
});

onBeforeUnmount(() => {
  disposed = true;
  unmountFigure();
});

watch(
  () => props.layout,
  (nextLayout) => {
    if (nextLayout === "plot") nextTick(mountFigure);
    else unmountFigure();
  },
);

watch(
  () => props.description,
  (label) => {
    if (props.layout !== "plot" || !figure.value) return;
    if (label) figure.value.update({ label });
    else figure.value.update({ label: undefined });
  },
);
</script>

<style scoped>
/* plot 布局：图宽 100%（窄容器自适应），默认上限 336px，高由 hairline 的
   aspect-ratio: 5/4 反推（336 × 4/5 ≈ 269px）。
   宿主可经 --re-empty-figure-width 改这个上限——**只该收不放**：把它放开到
   容器宽（如 100%）会让高度按 5/4 比例跟着涨，空块越宽图越大（2026-11-27
   logger 检索页曾因此被放大到约一千像素高）。

   ⚠ margin-inline: auto 不是可有可无的。宿主是「width:100% + max-width:336px」的块级元素，
   父级一旦不是「flex 居中」，它就会贴左 —— 实测（test/vue/re-empty-plot/probe.mjs）：
     · 纯块级父级（<ReEmpty layout="plot"> 直接放进普通 div）：图中心偏左 282px，几乎整块空白；
     · element-plus 的 #empty 插槽：插槽内容包在 span.el-table__empty-text{width:50%} 里，
       336px 在 450px 的 span 内靠左，视觉上偏左 57px（"图不在中间"的那种别扭）。
   两种都是"宿主没居中"，与 hairline 无关：图形本身在 viewBox 400×320 里是正中的
   （包围盒 x=92.6 / 宽=214.9，中心正好 200）。auto 外边距对 flex 居中的父级也无副作用。 */
.re-empty__figure {
  width: 100%;
  max-width: var(--re-empty-figure-width, 336px);
  box-sizing: border-box;
  margin-inline: auto;
}
.re-empty__fallback {
  color: var(--text-secondary);
  text-align: center;
}
/* plot 空态的默认插槽动作区：图下方居中、与图留出一档间距 */
.re-empty__actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 8px;
}
</style>
