/** ReCharts：统一图表入口，与 ReChart 共享实现、主题和数据契约。 */
import type { App } from "vue";
import ReChart from "../ReChart";

export * from "../ReChart";
export { default } from "../ReChart";

/** 按需全局注册；实现仍在首次渲染时加载。 */
export const install = {
  component: ReChart,
  async install(app: App): Promise<void> {
    if (!app.component("ReCharts")) app.component("ReCharts", ReChart);
  },
};
