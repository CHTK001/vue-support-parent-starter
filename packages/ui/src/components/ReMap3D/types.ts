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

/**
 * 坐标系（宿主传入坐标的声明系；组件内部统一转 WGS84 再喂给各引擎渲染）。
 * - wgs84：GPS 国际坐标（Cesium/MapLibre 原生）；别名 epsg4326/gps
 * - gcj02：国测局加密坐标（高德/腾讯）；别名 gaode/tencent
 * - bd09：百度坐标；别名 baidu/bd09ll
 * - webmercator：Web 墨卡托平面坐标（米，EPSG:3857），此时 lat/lng 字段装的是 x/y 米值
 * 未识别的字面量按 wgs84 处理并在控制台给出一次警告，不静默吞。
 */
export type CoordType = "wgs84" | "gcj02" | "bd09" | "webmercator";

/** 维度：2D 平面地图 / 3D 立体视图（内部切换，见 ReMap3D 的 dimension 分段）。 */
export type MapDimension = "2d" | "3d";

/**
 * 通用坐标入参（经纬度或平面米坐标，声明系由 coordType 指定）。
 * 组件入口会把它规一化为 WGS84 经纬度后再交给引擎。
 */
export interface CoordPoint {
  /** 纬度 [-90, 90]；webmercator 模式下为投影 Y（米）。 */
  lat: number;
  /** 经度 [-180, 180]；webmercator 模式下为投影 X（米）。 */
  lng: number;
  /** 该点自带坐标系；缺省回落组件级 coordType。 */
  coordType?: CoordType | string;
}

/** 标记点（三引擎共用）。 */
export interface ReMap3DPin extends CoordPoint {
  /** 标记名称（页脚计数与点击事件回传）。 */
  name: string;
  /** 业务类型，决定语义色（映射到 koi 令牌，见 MAP_PIN_TOKEN_MAP）。 */
  type?: string;
  /** 自定义颜色（CSS 色值或 koi 令牌名对应的 var(--...)）。 */
  color?: string;
  /** 业务数值（仅透传，不参与渲染）。 */
  value?: number;
  /** 点击事件回传时附带的规一化 WGS84 坐标（便于宿主直接使用）。 */
  wgs84?: { lng: number; lat: number };
}

/** 初始视点。 */
export interface ReMap3DLocation extends CoordPoint {
  /** 缩放级别（maplibre/google3d 使用；mars3d 忽略）。 */
  zoom?: number;
  /** 高度（米，google3d 使用；缺省由 zoom 推导）。 */
  altitude?: number;
  /** 方位角（度，google3d 使用）。 */
  heading?: number;
  /** 俯仰角（度，google3d 使用；-90 为垂直向下）。 */
  pitch?: number;
}

/**
 * MapLibre 视图样式键（对应 MAP_STYLES）。
 * - streets/satellite/dark：免 Key 公开源；tianditu/gaode/google 为国内底图源（栅格，需各自的 Key/无 Key 边界见 mapStyles 说明）。
 */
export type MapLibreViewStyle = "streets" | "satellite" | "dark" | "tianditu" | "gaode" | "google";

/** Mars3D 视图模式。 */
export type MarsGlobeMode = "globe" | "wireframe" | "dots";

/** 组件对外命令式 API（经 ref 暴露）。 */
export interface ReMap3DExpose {
  /** 飞到指定视点（坐标系按 location.coordType ?? 组件 coordType 自动转换）。 */
  flyTo: (location: ReMap3DLocation) => void;
  /** 适配全部标记点的包围盒（无标记点则回到初始视点）。 */
  fitBounds: () => void;
  /** 回到初始视点。 */
  resetView: () => void;
  /** 导出当前画布为 PNG（Mars3D 在开启 preserveDrawingBuffer 时可用）。 */
  exportImage: () => void;
  /** 切换 2D/3D 维度（内部状态，宿主也可通过 dimension prop 双向绑定）。 */
  setDimension: (dimension: MapDimension) => void;
  /** 把任意声明系坐标转为 WGS84（与组件内部同一套实现，供宿主复用）。 */
  toWgs84: (point: CoordPoint, coordType?: CoordType | string) => { lng: number; lat: number };
}
