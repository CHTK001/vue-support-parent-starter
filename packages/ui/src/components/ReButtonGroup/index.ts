import type { App, Plugin } from "vue";
import ReButtonGroup from "./ReButtonGroup.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReButtonGroup", ReButtonGroup);
  },
};

export { plugin as install };
export default ReButtonGroup;
export type * from "./types";
