/**
 * ReMap3D 的 MapLibre 底图样式表。
 *
 * 免 Key 的三项始终可用（真实公开源），不再使用 Mapbox 公开 token 与 demotiles 演示源：
 * - streets：OpenFreeMap Liberty（OSM 矢量瓦片，含建筑图层，可拉伸 3D 建筑）
 * - satellite：Esri World Imagery 影像瓦片（raster，真实卫星影像）
 * - dark：Carto dark_matter 矢量瓦片（暗色底图）
 *
 * 国内底图三项为栅格源（无矢量地形/建筑拉伸，切到这三项时 3D 建筑与 DEM 地形 automatically 跳过）：
 * - tianditu：天地图 vec_w 矢量栅格，需宿主传 `tiandituKey`（tk 参数）；缺失时由组件给出明确错误态，
 *   不写死任何 tk、不伪造画面。天地图坐标系为 CGCS2000（≈WGS84），与内部 WGS84 直接对齐。
 * - gaode：高德栅格道路图（webrd），无 Key 可直接加载（高德公开栅格端点）；高德坐标系为 GCJ02，
 *   底图瓦片本身已是 GCJ02 网格，内部 WGS84 标记点须先转 GCJ02 再投影（见 ReMap3D 的底图坐标系处理）。
 * - google：Google 栅格道路图（mt2.google.com vt lyrs=m），无 Key 经浏览器加载；
 *   Google 坐标系为 WGS84，与内部直连。国内网络可达性由部署环境决定，失败时只降级该瓦片。
 *
 * 宿主需要私有瓦片时传 `mapStyleUrl` prop 覆盖任意一项的 style URL。
 */
import type { MapLibreViewStyle } from "./types";

export interface MapStyleEntry {
  /** MapLibre style JSON URL（或内联 style 对象）。 */
  url: string;
  /** 版权署名（页脚展示）。 */
  attribution: string;
}

export const MAP_STYLES: Record<MapLibreViewStyle, MapStyleEntry> = {
  streets: {
    url: "https://tiles.openfreemap.org/styles/liberty",
    attribution: "© OpenFreeMap contributors · OpenStreetMap",
  },
  satellite: {
    // 内联栅格 style（外部 style JSON 不能直接喂瓦片模板 URL）；真实卫星影像源
    url: "data:,satellite" as never,
    attribution: "Esri World Imagery",
  },
  dark: {
    url: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    attribution: "© OpenStreetMap contributors · © CARTO",
  },
  tianditu: {
    // 占位模板，真实 URL 由 buildTiandituStyle(key) 按宿主 tk 生成（见下方）
    url: "data:,tianditu" as never,
    attribution: "© 天地图 tianditu.gov.cn",
  },
  gaode: {
    url: "data:,gaode" as never,
    attribution: "© 高德地图 AutoNavi",
  },
  google: {
    url: "data:,google" as never,
    attribution: "© Google Maps",
  },
};

/** 内联栅格 style 工厂：国内三源（天地图/高德/Google）都是 raster 瓦片，统一这样喂给 MapLibre。 */
export function rasterStyle(
  id: string,
  tiles: string[],
  attribution: string,
): Record<string, unknown> {
  return {
    version: 8,
    sources: {
      [id]: { type: "raster", tiles, tileSize: 256, attribution },
    },
    layers: [{ id, type: "raster", source: id }],
  };
}

/**
 * 天地图后端代理 style（vec + cva 双层，瓦片经服务端按张代理）。
 *
 * 生产口径：tk 只存在于服务端配置（geo.tianditu-token），前端只请求
 * `{proxyBase}/v1/geo/tile-proxy/tianditu_vec/{z}/{x}/{y}`，URL 里不含 tk。
 * proxyBase 缺省 `/geo/api`（geo 服务 context-path）；宿主可经 tiandituProxyBase 覆盖。
 * 本函数生成的瓦片 URL 不再拼 tk；`tiandituKey` prop 仅供本地测试直连覆盖（见 buildTiandituStyle）。
 */
export function buildTiandituProxyStyle(proxyBase: string): Record<string, unknown> {
  const base = proxyBase.replace(/\/+$/, "");
  const vecTiles = [`${base}/v1/geo/tile-proxy/tianditu_vec/{z}/{x}/{y}`];
  const cvaTiles = [`${base}/v1/geo/tile-proxy/tianditu_cva/{z}/{x}/{y}`];
  return {
    version: 8,
    sources: {
      "tianditu-vec": { type: "raster", tiles: vecTiles, tileSize: 256, attribution: "© 天地图 tianditu.gov.cn（后端代理）" },
      "tianditu-cva": { type: "raster", tiles: cvaTiles, tileSize: 256 },
    },
    layers: [
      { id: "tianditu-vec", type: "raster", source: "tianditu-vec" },
      { id: "tianditu-cva", type: "raster", source: "tianditu-cva" },
    ],
  };
}

/**
 * 天地图测试直连 style（vec_w 路网 + cva_w 注记叠加层）。
 * 仅供本地测试：tk 经 tiandituKey prop 注入时拼进 URL；生产走后端代理（buildTiandituProxyStyle）。
 * 未注入时由组件走后端代理，再降级到免 Key 路网（见 buildTiandituFallbackStyle）。
 */
export function buildTiandituStyle(tk: string | undefined | null): Record<string, unknown> | null {
  const key = tk?.trim();
  if (!key) return null;
  const sub = ["0", "1", "2", "3", "4", "5", "6", "7"];
  const vecTiles = sub.map(
    (s) =>
      `https://t${s}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(key)}`,
  );
  const cvaTiles = sub.map(
    (s) =>
      `https://t${s}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(key)}`,
  );
  return {
    version: 8,
    sources: {
      "tianditu-vec": { type: "raster", tiles: vecTiles, tileSize: 256, attribution: "© 天地图 tianditu.gov.cn" },
      "tianditu-cva": { type: "raster", tiles: cvaTiles, tileSize: 256 },
    },
    layers: [
      { id: "tianditu-vec", type: "raster", source: "tianditu-vec" },
      { id: "tianditu-cva", type: "raster", source: "tianditu-cva" },
    ],
  };
}

/** 高德栅格道路图 style（webrd 公开端点，无需 Key）。 */
export function buildGaodeStyle(): Record<string, unknown> {
  return rasterStyle(
    "gaode",
    ["https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"],
    "© 高德地图 AutoNavi",
  );
}

/**
 * 天地图无 tk 降级 style：与天地图同为中文路网观感的免 Key 栅格（高德 webrd）。
 * 用户已定口径：不提供密钥时统一走可直接加载的栅格端点，不拼假 tk、不空白。
 * 注意与高德底图的坐标系差异：本降级仍按 GCJ02 网格投影标记（basemapCoordType 同 gaode）。
 */
export function buildTiandituFallbackStyle(): Record<string, unknown> {
  return rasterStyle(
    "gaode-fallback",
    ["https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"],
    "© 高德地图 AutoNavi（天地图未配置 tk 时的回退底图）",
  );
}

/** Google 栅格道路图 style（mt2 vt lyrs=m，无需 Key 的浏览器加载端点）。 */
export function buildGoogleStyle(): Record<string, unknown> {
  return rasterStyle(
    "google",
    ["https://mt2.google.com/vt/lyrs=m&x={x}&y={y}&z={z}"],
    "© Google Maps",
  );
}

/**
 * 标记点业务类型 → koi 语义令牌（运行时经 getComputedStyle 解析为实色）。
 * 业务类型未知时回落 --text-tertiary，禁止再用页面硬编码色表。
 */
export const MAP_PIN_TOKEN_MAP: Record<string, string> = {
  server: "--proto-ssh",
  redis: "--status-warning",
  mysql: "--status-success",
  alert: "--pulse-alarm",
  custom: "--brand-500",
};

/**
 * 在给定元素上解析 CSS 变量为实色字符串（three / canvas 需要实色，
 * 不能直传 `var(--x)`）。解析失败时回落到 --text-tertiary 的计算值，
 * 仍失败则返回调用方提供的兜底色。
 */
export function resolveTokenColor(el: Element | null, token: string, fallback = "--text-secondary"): string {
  if (!el || typeof window === "undefined") return resolveVarChain(null, fallback);
  const name = token.startsWith("--") ? token : token;
  const value = getComputedStyle(el).getPropertyValue(name).trim();
  if (value && !value.startsWith("var(")) return value;
  return resolveVarChain(el, value || fallback);
}

/** var(--x) 链式引用逐层解析（令牌别名如 --metric-cpu: var(--proto-ssh)）；无元素时回落文字灰。 */
function resolveVarChain(el: Element | null, value: string): string {
  let current = value.trim();
  for (let depth = 0; depth < 6; depth += 1) {
    const match = /^var\((--[\w-]+)\)$/.exec(current);
    if (!match) break;
    if (!el || typeof window === "undefined") return "#5c6270";
    const next = getComputedStyle(el).getPropertyValue(match[1]).trim();
    if (!next || next === current) return "#5c6270";
    current = next;
  }
  return current.startsWith("var(") ? "#5c6270" : current;
}
