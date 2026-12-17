/**
 * 地图导出为 PNG。
 *
 * 做法：把「当前视口」的瓦片、矢量图层（SVG）、点位按屏幕坐标重绘到一张 canvas。
 * 这是「所见即所得」的截图式导出，不读取瓦片原始文件、不依赖 DOM 栅格化库。
 *
 * 诚实边界（返回值里如实标注）：
 * - div 图标（`L.divIcon` 的 HTML 内容）无法直接栅格化，统一按「同色圆点」绘制，
 *   因此导出图里的图标是圆点而不是图标的图形细节；
 * - 跨域瓦片（高德 / Google 等未开 CORS 的源）会污染 canvas，`toDataURL` 失败，
 *   此时返回 `{ ok:false, reason:"canvas-tainted" }`，不返回一张残缺图冒充成功；
 * - 经后端代理的同源瓦片（天地图 `/geo/api/...`）不受影响。
 */
import L from "leaflet";
import { readToken } from "../utils/themeTokens";

export interface ExportOptions {
  /** 像素密度，缺省按 devicePixelRatio（上限 2） */
  pixelRatio?: number;
  /** 底色，缺省取容器 computed backgroundColor，再缺省透明 */
  background?: string;
}

export interface ExportResult {
  ok: boolean;
  /** 成功时的 data:image/png;base64,... */
  dataURL?: string;
  /** 失败原因码：no-map / no-context / canvas-tainted / to-data-url-failed */
  reason?: string;
  width?: number;
  height?: number;
  /** 实际绘制的瓦片 / 矢量层 / 点位数量 */
  tiles?: number;
  vectors?: number;
  markers?: number;
}

interface IconPaint {
  color: string;
  border: string;
  size: number;
  round: boolean;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image-load-failed"));
    img.src = src;
  });
}

function svgToDataUrl(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // 克隆里的样式依赖类名，Leaflet 的矢量样式在页面 CSS 里，
  // 这里按索引把计算样式内联，避免离线渲染丢描边/填充。
  const shapeSelector = "path, polygon, polyline, circle, rect, line";
  const sources = Array.from(svg.querySelectorAll(shapeSelector));
  const targets = Array.from(clone.querySelectorAll(shapeSelector));
  targets.forEach((node, i) => {
    const source = sources[i] as SVGElement | undefined;
    if (!source) return;
    const computed = getComputedStyle(source);
    node.setAttribute("fill", computed.fill);
    node.setAttribute("stroke", computed.stroke);
    node.setAttribute("stroke-width", computed.strokeWidth);
    if (computed.strokeDasharray && computed.strokeDasharray !== "none") {
      node.setAttribute("stroke-dasharray", computed.strokeDasharray);
    }
    node.setAttribute("opacity", computed.opacity);
    node.setAttribute("fill-opacity", computed.fillOpacity);
    node.setAttribute("stroke-opacity", computed.strokeOpacity);
  });
  const xml = new XMLSerializer().serializeToString(clone);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
}

function paintOf(el: HTMLElement): IconPaint {
  const style = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const radius = parseFloat(style.borderTopLeftRadius || "0");
  return {
    color: style.backgroundColor,
    border: style.borderTopColor,
    size: Math.max(4, Math.min(rect.width, rect.height) || 12),
    round: Number.isFinite(radius) && radius >= 4,
  };
}

/**
 * 导出当前视口为 PNG。
 * @param map Leaflet 地图实例
 * @param options 像素密度与底色
 */
export async function exportMapImage(
  map: L.Map | null,
  options: ExportOptions = {},
): Promise<ExportResult> {
  if (!map) return { ok: false, reason: "no-map" };

  const container = map.getContainer();
  const rect = container.getBoundingClientRect();
  const width = Math.round(rect.width);
  const height = Math.round(rect.height);
  if (!width || !height) return { ok: false, reason: "no-map" };

  const ratio = Math.min(options.pixelRatio ?? window.devicePixelRatio ?? 1, 2);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return { ok: false, reason: "no-context" };
  ctx.scale(ratio, ratio);

  // 底色
  const background =
    options.background ||
    getComputedStyle(container).backgroundColor ||
    readToken("--bg-page");
  if (background && background !== "rgba(0, 0, 0, 0)") {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }

  let tiles = 0;
  let vectors = 0;
  let markers = 0;

  // 1) 瓦片（按屏幕位置绘制；跨域瓦片会污染 canvas，由外层捕获）
  try {
    const tileEls = Array.from(
      container.querySelectorAll<HTMLImageElement>("img.leaflet-tile"),
    );
    for (const img of tileEls) {
      if (!img.complete || !img.naturalWidth) continue;
      const r = img.getBoundingClientRect();
      if (r.right < rect.left || r.bottom < rect.top) continue;
      ctx.drawImage(img, r.left - rect.left, r.top - rect.top, r.width, r.height);
      tiles += 1;
    }
  } catch (e) {
    // SecurityError：跨域瓦片没有 CORS 头
    return { ok: false, reason: "canvas-tainted", width, height, tiles, vectors, markers };
  }

  // 2) 矢量图层（SVG 序列化后贴图）
  const svgs = Array.from(
    new Set<SVGSVGElement>([
      ...container.querySelectorAll<SVGSVGElement>(".leaflet-overlay-pane svg"),
      ...container.querySelectorAll<SVGSVGElement>(".leaflet-zoom-animated svg"),
    ]),
  );
  for (const svg of svgs) {
    try {
      const url = svgToDataUrl(svg);
      const img = await loadImage(url);
      const r = svg.getBoundingClientRect();
      ctx.drawImage(img, r.left - rect.left, r.top - rect.top, r.width, r.height);
      vectors += 1;
    } catch {
      /* 单个矢量层失败不影响整体 */
    }
  }

  // 3) 点位（div 图标按同色圆点绘制）
  const markerEls = Array.from(
    container.querySelectorAll<HTMLElement>(
      ".leaflet-marker-pane .leaflet-marker-icon, .leaflet-marker-pane .marker-cluster",
    ),
  );
  for (const el of markerEls) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const paint = paintOf(el);
    const cx = r.left - rect.left + r.width / 2;
    const cy = r.top - rect.top + r.height / 2;
    ctx.beginPath();
    if (paint.round) {
      ctx.arc(cx, cy, paint.size / 2, 0, Math.PI * 2);
    } else {
      ctx.rect(cx - paint.size / 2, cy - paint.size / 2, paint.size, paint.size);
    }
    ctx.fillStyle = paint.color || readToken("--brand-500");
    ctx.fill();
    if (paint.border && paint.border !== "rgba(0, 0, 0, 0)") {
      ctx.lineWidth = 1;
      ctx.strokeStyle = paint.border;
      ctx.stroke();
    }
    markers += 1;
  }

  try {
    const dataURL = canvas.toDataURL("image/png");
    return { ok: true, dataURL, width, height, tiles, vectors, markers };
  } catch {
    return { ok: false, reason: "canvas-tainted", width, height, tiles, vectors, markers };
  }
}
