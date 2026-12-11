import type { App, Plugin } from "vue";
import ReSignature from "./ReSignature.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReSignature", ReSignature);
  },
};

export { plugin as install };
export default ReSignature;
