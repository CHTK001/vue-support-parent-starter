/** ReCharts 兼容名称：与 ReChart 同目录、同组件、同契约。 */
import type { App } from "vue";
import ReChart from "./index";

export * from "./index";
export { default } from "./index";

/** 按需注册兼容名称，首次渲染才加载图表实现。 */
export const install = {
  component: ReChart,
  async install(app: App): Promise<void> {
    if (!app.component("ReCharts")) app.component("ReCharts", ReChart);
  },
};
