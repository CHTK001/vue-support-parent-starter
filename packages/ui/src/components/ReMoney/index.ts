import type { App, Plugin } from "vue";
import ReMoney from "./index.vue";

const plugin: Plugin = { install(app: App) { app.component("ReMoney", ReMoney); } };
export { plugin as install };
export default ReMoney;
