/**
 * ReSettingsDialog — 设置弹窗（兼容入口；新代码用 ReDialog layout="settings"）。
 */
import type { App, Plugin } from "vue";
import ReSettingsDialog from "./ReSettingsDialog.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReSettingsDialog", ReSettingsDialog);
  },
};

export { plugin as install };
export default ReSettingsDialog;
