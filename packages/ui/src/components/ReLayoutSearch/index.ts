/** ReLayoutSearch —— 侧栏全局搜索面板（Winc 版式） */
import type { App, Plugin } from "vue";
import ReLayoutSearch from "./ReLayoutSearch.vue";
import type { ReLayoutSearchFile, ReLayoutSearchMatch } from "./types";

export type { ReLayoutSearchFile, ReLayoutSearchMatch };

const plugin: Plugin = {
  install(app: App) {
    app.component("ReLayoutSearch", ReLayoutSearch);
  },
};

export { plugin as install };
export default ReLayoutSearch;
