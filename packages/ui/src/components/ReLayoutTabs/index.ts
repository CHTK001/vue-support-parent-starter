/** ReLayoutTabs —— 工作区页签条（含页签右键菜单） */
import type { App, Plugin } from "vue";
import ReLayoutTabs from "./ReLayoutTabs.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReLayoutTabs", ReLayoutTabs);
    // 历史命名：页签条也叫 ReLayoutTags（同一实现，不另建组件）
    app.component("ReLayoutTags", ReLayoutTabs);
  },
};

export { plugin as install };
export default ReLayoutTabs;
