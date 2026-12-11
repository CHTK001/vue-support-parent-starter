/** ReLayoutTree —— 资源管理器文件树（Winc / VS Code 版式） */
import type { App, Plugin } from "vue";
import ReLayoutTree from "./ReLayoutTree.vue";
import type { ReLayoutTreeNode } from "./types";

export type { ReLayoutTreeNode };

const plugin: Plugin = {
  install(app: App) {
    app.component("ReLayoutTree", ReLayoutTree);
  },
};

export { plugin as install };
export default ReLayoutTree;
