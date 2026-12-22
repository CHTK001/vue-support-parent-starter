/**
 * 舞台布局尺寸：监听容器尺寸（布局组件按真实像素排布节点与 SVG 连线）。
 */
import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

export interface StageFrame {
  w: Ref<number>;
  h: Ref<number>;
}

export function useStageFrame(el: Ref<HTMLElement | null>): StageFrame {
  const w = ref(0);
  const h = ref(0);
  let ro: ResizeObserver | null = null;
  onMounted(() => {
    if (typeof ResizeObserver === "undefined") return;
    ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      w.value = Math.max(320, Math.round(rect.width));
      h.value = Math.max(320, Math.round(rect.height));
    });
    if (el.value) ro.observe(el.value);
  });
  onBeforeUnmount(() => {
    ro?.disconnect();
    ro = null;
  });
  return { w, h };
}
