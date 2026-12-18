/**
 * ReSilhouette3D —— 六向 / 四向剪影重建
 *
 * 组件本身提供「上传视图 → 重建 → 预览」的完整交互；
 * 同时导出纯函数（雕刻 / 等值面 / 平滑 / 剪影提取），便于在 Worker 或脚本里单独使用。
 */
import type { App, Plugin } from "vue";
import ReSilhouette3D from "./ReSilhouette3D.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReSilhouette3D", ReSilhouette3D);
  },
};

export { plugin as install };
export default ReSilhouette3D;

export * from "./types";
export { blurField, carveVolume, voxelIndex } from "./carve";
export type { CarveResult } from "./carve";
export { signedVolume, smoothMesh, surfaceNets } from "./surface";
export type { SurfaceNetsResult } from "./surface";
export { boundsOf, loadMaskFromSrc, maskFromImage, maskFromImageData, mirrorMask, prepareRasters } from "./silhouette";
export type { MaskBounds, RasterInput, RasterView } from "./silhouette";
