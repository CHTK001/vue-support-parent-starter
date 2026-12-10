/**
 * ReSettingsDialog —— 设置弹窗（左侧导航 + 右侧分组设置行）。
 *
 * <p>{@link ReSettingRow} 同时导出：设置行是独立组件，可以单独放进任意卡片，
 * 也可以和设置弹窗组合使用。</p>
 */
import type { App, Plugin } from "vue";
import ReSettingsDialog from "./ReSettingsDialog.vue";
import ReSettingRow from "./ReSettingRow.vue";
import type {
  ReSettingRowControl,
  ReSettingRowItem,
  ReSettingRowOption,
  ReSettingsGroup,
  ReSettingsSection,
} from "./types";

export type {
  ReSettingRowControl,
  ReSettingRowItem,
  ReSettingRowOption,
  ReSettingsGroup,
  ReSettingsSection,
};

const plugin: Plugin = {
  install(app: App) {
    app.component("ReSettingsDialog", ReSettingsDialog);
    app.component("ReSettingRow", ReSettingRow);
  },
};

export { ReSettingRow };
export { plugin as install };
export default ReSettingsDialog;
