import type { App, Plugin } from "vue";
import ReErrorState from "./ReErrorState.vue";

export type { ErrorStateType } from "./types";
export { ERROR_STATE_DEFAULTS } from "./types";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReErrorState", ReErrorState);
  },
};

export { plugin as install };
export default ReErrorState;
