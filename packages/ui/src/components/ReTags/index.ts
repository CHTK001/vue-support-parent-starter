/** ReTags：统一工作区页签入口；与 ReTabs 共用实现，保留旧入口兼容。 */
import type { App, Plugin } from "vue";
import ReTags from "../ReTabs/ReTabs.vue";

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
