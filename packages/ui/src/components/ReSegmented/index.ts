import type { App } from "vue";
import Component from "./ReSegmented";

/** 支持 app.use(ReSegmented)、命名安装器与局部组件导入。 */
const ReSegmented = Object.assign(Component, {
  install(app: App) {
    app.component("ReSegmented", Component);
  },
});

export const install = ReSegmented;
export { ReSegmented };
export default ReSegmented;
export type * from "./types";
