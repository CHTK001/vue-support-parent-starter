import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef } from "vue";

/**
 * 详情描述列数：窄屏单列、宽屏两列，随窗口变化（全支付抽屉共用同一口径）。
 * 断点与 payment.css 的 `@media (max-width: 760px)` 同值；窄屏长单号靠
 * `.pay-detail` 的 overflow-wrap 换行，不靠横滚。
 */
export function useDetailColumnCount(): ComputedRef<number> {
  const viewportWidth = ref(typeof window !== "undefined" ? window.innerWidth : 1200);
  function onResize(): void {
    viewportWidth.value = window.innerWidth;
  }
  onMounted(() => window.addEventListener("resize", onResize));
  onBeforeUnmount(() => window.removeEventListener("resize", onResize));
  return computed(() => (viewportWidth.value <= 760 ? 1 : 2));
}
