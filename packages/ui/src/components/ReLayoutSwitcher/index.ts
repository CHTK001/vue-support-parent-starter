/** ReLayoutSwitcher —— 侧栏顶部视图切换胶囊 */
import type { App, Plugin } from "vue";
import ReLayoutSwitcher from "./ReLayoutSwitcher.vue";
import type { ReLayoutSwitcherItem } from "./types";

export type { ReLayoutSwitcherItem };

const plugin: Plugin = {
  install(app: App) {
    app.component("ReLayoutSwitcher", ReLayoutSwitcher);
  },
};

export { plugin as install };
export default ReLayoutSwitcher;
