/**
 * ReEmptyState — 空态 / 加载占位（兼容入口；实现由 ReErrorState 的 empty/loading 承载）
 */
import type { App, Plugin } from "vue";
import ReEmptyState from "./ReEmptyState.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReEmptyState", ReEmptyState);
  },
};

export { plugin as install };
export default ReEmptyState;
