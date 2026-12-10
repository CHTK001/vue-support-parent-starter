import type { App, Plugin } from "vue";
import ReTimeline from "./index.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReTimeline", ReTimeline);
  },
};

export type { ReTimelineItem } from "./index.vue";
export { plugin as install };
export default ReTimeline;
