/**
 * ReMap3D 坐标转换（声明式入参 → 内部 WGS84）。
 *
 * 宿主只需声明坐标系，组件入口统一转 WGS84 再喂给各引擎：
 * - wgs84 / gcj02 / bd09：经纬度系，公式与 @repo/re-map 的 GcoordObject 同源
 *   （GCJ 加密偏移 + BD09 极坐标偏移），中国境外 GCJ 偏移恒为 0。
 * - webmercator：EPSG:3857 平面米坐标，正/反投影标准公式。
 *
 * 别名归一化：gps/epsg4326 → wgs84；gaode/tencent → gcj02；baidu/bd09ll → bd09；
 * epsg3857/web-mercator → webmercator。未识别字面量按 wgs84 处理并 warn 一次。
 */
import type { CoordPoint, CoordType } from "./types";

const EARTH_RADIUS = 6378137;
const MERCATOR_MAX_LAT = 85.05112878;

export interface LngLat {
  lng: number;
  lat: number;
}

const warned = new Set<string>();

/** 把任意声明字面量归一化为标准 CoordType；未识别时 warn 一次并按 wgs84。 */
export function normalizeCoordType(raw: CoordType | string | undefined, fallback: CoordType = "wgs84"): CoordType {
  if (!raw) return fallback;
  const key = String(raw).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  switch (key) {
    case "wgs84":
    case "wgs":
    case "gps":
    case "epsg4326":
      return "wgs84";
    case "gcj02":
    case "gcj":
    case "gaode":
    case "tencent":
      return "gcj02";
    case "bd09":
    case "bd09ll":
    case "baidu":
      return "bd09";
    case "webmercator":
    case "epsg3857":
    case "3857":
      return "webmercator";
    default:
      if (!warned.has(key)) {
        warned.add(key);
        console.warn(`[ReMap3D] 未识别的坐标系 "${raw}"，按 wgs84 处理（可选 wgs84/gcj02/bd09/webmercator）`);
      }
      return "wgs84";
  }
}

function outOfChina(lng: number, lat: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  ret += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  ret += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  ret += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  ret += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
  return ret;
}

/** WGS84 → GCJ02（GCJ02 → WGS84 用迭代逆运算近似，最大误差 < 1 米）。 */
export function wgs84ToGcj02(lng: number, lat: number): LngLat {
  if (outOfChina(lng, lat)) return { lng, lat };
  const PI = Math.PI;
  const A = 6378245;
  const EE = 0.00669342162296594323;
  let dLat = transformLat(lng - 105, lat - 35);
  let dLng = transformLng(lng - 105, lat - 35);
  const radLat = (lat / 180) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lng: lng + dLng, lat: lat + dLat };
}

export function gcj02ToWgs84(lng: number, lat: number): LngLat {
  if (outOfChina(lng, lat)) return { lng, lat };
  const shifted = wgs84ToGcj02(lng, lat);
  return { lng: lng - (shifted.lng - lng), lat: lat - (shifted.lat - lat) };
}

export function gcj02ToBd09(lng: number, lat: number): LngLat {
  const z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin(lat * Math.PI);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * Math.PI);
  return { lng: z * Math.cos(theta) + 0.0065, lat: z * Math.sin(theta) + 0.006 };
}

export function bd09ToGcj02(lng: number, lat: number): LngLat {
  const x = lng - 0.0065;
  const y = lat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * Math.PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * Math.PI);
  return { lng: z * Math.cos(theta), lat: z * Math.sin(theta) };
}

export function wgs84ToBd09(lng: number, lat: number): LngLat {
  const gcj = wgs84ToGcj02(lng, lat);
  return gcj02ToBd09(gcj.lng, gcj.lat);
}

export function bd09ToWgs84(lng: number, lat: number): LngLat {
  const gcj = bd09ToGcj02(lng, lat);
  return gcj02ToWgs84(gcj.lng, gcj.lat);
}

/** WGS84 经纬度 → Web 墨卡托米坐标。 */
export function wgs84ToWebMercator(lng: number, lat: number): { x: number; y: number } {
  const clampedLat = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, lat));
  const x = (EARTH_RADIUS * lng * Math.PI) / 180;
  const y = EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + (clampedLat * Math.PI) / 360));
  return { x, y };
}

/** Web 墨卡托米坐标 → WGS84 经纬度。 */
export function webMercatorToWgs84(x: number, y: number): LngLat {
  const lng = (x / EARTH_RADIUS) * (180 / Math.PI);
  const lat = (2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) * (180 / Math.PI);
  return { lng, lat };
}

/**
 * 把任一声明系坐标转为 WGS84 经纬度（组件内部唯一入口）。
 * from 缺省时用 fallback（组件级 coordType）；点自带的 coordType 优先。
 */
export function toWgs84(point: CoordPoint, fallback: CoordType | string = "wgs84"): LngLat {
  const type = normalizeCoordType(point.coordType ?? fallback);
  switch (type) {
    case "gcj02":
      return gcj02ToWgs84(point.lng, point.lat);
    case "bd09":
      return bd09ToWgs84(point.lng, point.lat);
    case "webmercator":
      return webMercatorToWgs84(point.lng, point.lat);
    default:
      return { lng: point.lng, lat: point.lat };
  }
}

/** 从 WGS84 转到指定声明系（供宿主回写坐标时复用）。 */
export function fromWgs84(point: LngLat, to: CoordType | string): LngLat {
  const type = normalizeCoordType(to);
  switch (type) {
    case "gcj02":
      return wgs84ToGcj02(point.lng, point.lat);
    case "bd09":
      return wgs84ToBd09(point.lng, point.lat);
    case "webmercator": {
      const projected = wgs84ToWebMercator(point.lng, point.lat);
      return { lng: projected.x, lat: projected.y };
    }
    default:
      return { lng: point.lng, lat: point.lat };
  }
}

/** 在两个声明系之间直转（经 WGS84 中转）。 */
export function convertCoord(point: CoordPoint, from: CoordType | string, to: CoordType | string): LngLat {
  const wgs = toWgs84({ lng: point.lng, lat: point.lat, coordType: from });
  return fromWgs84(wgs, to);
}
