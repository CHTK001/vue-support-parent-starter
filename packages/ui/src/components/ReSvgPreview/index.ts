/**
 * ReSvgPreview —— SVG 沙箱预览组件（sanitize + sandbox iframe）。
 */
import type { App, Plugin } from "vue";
import ReSvgPreview from "./index.vue";
const plugin: Plugin = { install(app: App) { app.component("ReSvgPreview", ReSvgPreview); } };
export { plugin as install };
export default ReSvgPreview;
export { sanitizeSvg, sanitizeSvgDom, dangerousHits } from "./sanitize";
