/**
 * RePassword — 密码输入框（el-input 封装 + 明文切换）
 */
import type { App, Plugin } from "vue";
import RePassword from "./RePassword.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("RePassword", RePassword);
  },
};

export { plugin as install };
export default RePassword;
