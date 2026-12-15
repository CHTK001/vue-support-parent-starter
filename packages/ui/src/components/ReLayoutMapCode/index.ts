/** ReLayoutMapCode —— 编辑区（行号 + 代码 + 右侧缩略图） */
import type { App, Plugin } from "vue";
import ReLayoutMapCode from "./ReLayoutMapCode.vue";
import type { ReLayoutCodeLine, ReLayoutCodeSelection, ReLayoutHighlightProvider, ReLayoutMapLine } from "./types";

export type { ReLayoutCodeLine, ReLayoutCodeSelection, ReLayoutHighlightProvider, ReLayoutMapLine };

const plugin: Plugin = {
  install(app: App) {
    app.component("ReLayoutMapCode", ReLayoutMapCode);
  },
};

export { plugin as install };
export default ReLayoutMapCode;
