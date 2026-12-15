/** ReLayoutStrokeIcon —— Winc 式细描边图标（ReLayout 家族共享） */
import type { App, Plugin } from "vue";
import ReLayoutStrokeIcon from "./ReLayoutStrokeIcon.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReLayoutStrokeIcon", ReLayoutStrokeIcon);
  },
};

export { plugin as install };
export default ReLayoutStrokeIcon;
