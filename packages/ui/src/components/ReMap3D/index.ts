/**
 * ReMap3D —— 多引擎 3D 地图嵌入组件
 *
 * 支持三个引擎（三者共用 pins/location/事件契约，宿主可运行时切换）：
 * - mars3d：Three.js 程序化地球（球体/线框/点阵，纯前端无需外网）
 * - maplibre：MapLibre GL 矢量地图（地形 + 3D 建筑，天地图形源可配置）
 * - google3d：CesiumJS + Google Photorealistic 3D Tiles
 *   （必须由宿主注入 `googleApiKey` prop；缺失时显示未配置错误态，
 *    绝不写死密钥、绝不伪造画面。Cesium 仅在选中 google3d 时动态加载。）
 *
 * 用法：
 *   import ReMap3D from '@repo/ui/re-map3d'
 *
 *   <ReMap3D engine="mars3d" :height="500" :pins="pins" />
 *   <ReMap3D engine="maplibre" :location="{ lat: 22.5431, lng: 114.0579, zoom: 13 }" />
 *   <ReMap3D engine="google3d" :google-api-key="key" :location="{ lat: 39.9042, lng: 116.4074 }" />
 */
// 公开类型集中在 types.ts（宿主只依赖契约，不感知引擎私有类型）
export type { CoordPoint, CoordType, MapDimension, MapEngine, MapLibreViewStyle, MarsGlobeMode, ReMap3DPin, ReMap3DLocation, ReMap3DExpose } from "./types";
export { MAP_STYLES, MAP_PIN_TOKEN_MAP, buildGaodeStyle, buildGoogleStyle, buildTiandituProxyStyle, buildTiandituStyle, rasterStyle } from "./mapStyles";
export { toWgs84, fromWgs84, convertCoord, normalizeCoordType, wgs84ToGcj02, gcj02ToWgs84, wgs84ToBd09, bd09ToWgs84, gcj02ToBd09, bd09ToGcj02, wgs84ToWebMercator, webMercatorToWgs84 } from "./coord";
import type { App, Plugin } from "vue";
import ReMap3D from "./ReMap3D.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReMap3D", ReMap3D);
  },
};

export { plugin as install };
export default ReMap3D;