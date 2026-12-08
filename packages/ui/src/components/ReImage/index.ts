/**
 * ReImage —— 图片组件
 *
 * 基于 el-image，支持预览（EP 内置 image-viewer）、懒加载、加载占位、错误回退
 *   <ReImage src="url" :preview="true" :previewList="[]" />
 */
import type { App, Plugin } from "vue";
import ReImage from "./index.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReImage", ReImage);
  },
};

export { plugin as install };
export default ReImage;