/**
 * echarts 实例生命周期组合式：初始化 / 数据变化重渲染 / 容器尺寸自适应 / 卸载销毁。
 *
 * <p>echarts 全量引入（{@code import * as echarts}）：自定义屏是画廊里的懒加载 chunk，
 * 不影响不使用大屏的应用（不把 echarts 拖进公共包体）。</p>
 *
 * @author CH
 * @since 4.0.0.53
 */
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import type { Ref, WatchSource } from "vue";
import * as echarts from "echarts";

/**
 * @param buildOption 由当前数据构造 option；返回 null 表示暂无可渲染数据（保持空白）
 * @param sources 触发重渲染的响应式依赖
 */
export function useEcharts(
  buildOption: () => echarts.EChartsOption | null,
  sources: WatchSource<unknown>[],
): { el: Ref<HTMLElement | null> } {
  const el = ref<HTMLElement | null>(null);
  const chart = shallowRef<echarts.ECharts | null>(null);
  let observer: ResizeObserver | null = null;

  function render(): void {
    if (!chart.value) {
      return;
    }
    const option = buildOption();
    if (option) {
      chart.value.setOption(option, true);
    }
  }

  onMounted(() => {
    if (!el.value) {
      return;
    }
    chart.value = echarts.init(el.value);
    render();
    observer = new ResizeObserver(() => chart.value?.resize());
    observer.observe(el.value);
  });

  watch(sources, render, { deep: true });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    chart.value?.dispose();
    chart.value = null;
  });

  return { el };
}

/** 深色画布下的公共坐标轴 / 文字配色（大屏舞台为深色底，与 ScifiDemoScreen 同一语境） */
export const CHART_AXIS_COLOR = "#93b4d8";
export const CHART_SPLIT_LINE = "rgba(147, 180, 216, 0.16)";
export const CHART_PRIMARY = "#38bdf8";
