/**
 * ReMap3D 公开契约（三引擎共用，宿主只依赖本文件，不感知引擎私有类型）。
 *
 * - mars3d：Three.js 程序化地球（纯前端，无外部瓦片）。
 * - maplibre：MapLibre GL 矢量地图（地形 + 3D 建筑，无需 Key）。
 * - google3d：CesiumJS + Google Photorealistic 3D Tiles（需宿主注入
 *   `googleApiKey`，该密钥只经 props 进入，禁止写入源码或提交到仓库）。
 */

/** 引擎标识。 */
export type MapEngine = "mars3d" | "maplibre" | "google3d";

/** 标记点（三引擎共用）。 */
export interface ReMap3DPin {
  /** 标记名称（页脚计数与点击事件回传）。 */
  name: string;
  /** 纬度 [-90, 90]。 */
  lat: number;
  /** 经度 [-180, 180]。 */
  lng: number;
  /** 业务类型，决定语义色（映射到 koi 令牌，见 MAP_PIN_TOKEN_MAP）。 */
  type?: string;
  /** 自定义颜色（CSS 色值或 koi 令牌名对应的 var(--...)）。 */
  color?: string;
  /** 业务数值（仅透传，不参与渲染）。 */
  value?: number;
}

/** 初始视点。 */
export interface ReMap3DLocation {
  lat: number;
  lng: number;
  /** 缩放级别（maplibre/google3d 使用；mars3d 忽略）。 */
  zoom?: number;
  /** 高度（米，google3d 使用；缺省由 zoom 推导）。 */
  altitude?: number;
  /** 方位角（度，google3d 使用）。 */
  heading?: number;
  /** 俯仰角（度，google3d 使用；-90 为垂直向下）。 */
  pitch?: number;
}

/** MapLibre 视图样式键（对应 MAP_STYLES）。 */
export type MapLibreViewStyle = "streets" | "satellite" | "dark";

/** Mars3D 视图模式。 */
export type MarsGlobeMode = "globe" | "wireframe" | "dots";

/** 组件对外命令式 API（经 ref 暴露）。 */
export interface ReMap3DExpose {
  /** 飞到指定视点。 */
  flyTo: (location: ReMap3DLocation) => void;
  /** 适配全部标记点的包围盒（无标记点则回到初始视点）。 */
  fitBounds: () => void;
  /** 回到初始视点。 */
  resetView: () => void;
  /** 导出当前画布为 PNG（Mars3D 在开启 preserveDrawingBuffer 时可用）。 */
  exportImage: () => void;
}
