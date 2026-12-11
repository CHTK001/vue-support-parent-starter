import type { App, Plugin } from "vue";
import ReQrcode from "./ReQrcode.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReQrcode", ReQrcode);
  },
};

export { plugin as install };
export default ReQrcode;
