/** ReTags：叠放图标标签组；同时兼容原工作区页签契约。 */
import type { App, Plugin } from "vue";
import ReTags from "./ReTags.vue";

export type { ReTagsIconItem, ReTagsExpandDirection, ReTagsShape } from "./types";

export type {
  ReTabsItem as ReTagsItem,
  ReTabsContextItem as ReTagsContextItem,
  ReTabsContextMenu as ReTagsContextMenu,
  ReTabsExpose as ReTagsExpose,
} from "../ReTabs/types";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReTags", ReTags);
  },
};

export { plugin as install };
export default ReTags;
