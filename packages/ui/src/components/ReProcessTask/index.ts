/**
 * ReProcessTask —— 过程任务浮层（兼容入口）
 *
 * <p>已内部套用 {@code ReProgressDialog layout="floating"}，自身不再有渲染/拖拽实现。
 * 新代码直接使用 ReProgressDialog。</p>
 *
 * @example
 * <ReProgressDialog layout="floating" :tasks="tasks" @close="removeTask" />
 */
import type { App, Plugin } from "vue";
import ReProcessTask from "./ReProcessTask.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReProcessTask", ReProcessTask);
  },
};

export { plugin as install };
export { ReProcessTask };
export default ReProcessTask;
