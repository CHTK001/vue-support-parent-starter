/** ReLayoutStatusBar —— 工作区底部状态栏 */
import type { App, Plugin } from "vue";
import ReLayoutStatusBar from "./ReLayoutStatusBar.vue";
import type { ReLayoutStatusItem } from "./types";

export type { ReLayoutStatusItem };

const plugin: Plugin = {
  install(app: App) {
    app.component("ReLayoutStatusBar", ReLayoutStatusBar);
  },
};

export { plugin as install };
export default ReLayoutStatusBar;
