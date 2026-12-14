/**
 * ReMap3D 的 MapLibre 底图样式表。
 *
 * 三项样式全部使用可公开访问、无需 API Key 的真实数据源，
 * 不再使用 Mapbox 公开 token（pk.eyJ1...）与 demotiles 演示源：
 * - streets：OpenFreeMap Liberty（OSM 矢量瓦片，含建筑图层，可拉伸 3D 建筑）
 * - satellite：Esri World Imagery 影像瓦片（raster，真实卫星影像）
 * - dark：Carto dark_matter 矢量瓦片（暗色底图）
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
};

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
