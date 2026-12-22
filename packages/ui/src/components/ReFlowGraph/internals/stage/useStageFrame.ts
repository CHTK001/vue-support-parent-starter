/**
 * 舞台布局尺寸：监听容器尺寸（布局组件按真实像素排布节点与 SVG 连线）。
 * 与采集页 / 数据湖页此前各自一份的实现同口径，收进 ReFlowGraph 内部供三种布局共用（R4）。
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
  const measure = (el0: HTMLElement) => {
    const rect = el0.getBoundingClientRect();
    w.value = Math.max(320, Math.round(rect.width));
    h.value = Math.max(320, Math.round(rect.height));
  };
  onMounted(() => {
    if (!el.value) return;
    measure(el.value);
    if (typeof ResizeObserver === "undefined") return;
    ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      w.value = Math.max(320, Math.round(rect.width));
      h.value = Math.max(320, Math.round(rect.height));
    });
    ro.observe(el.value);
  });
  onBeforeUnmount(() => {
    ro?.disconnect();
    ro = null;
  });
  return { w, h };
}
