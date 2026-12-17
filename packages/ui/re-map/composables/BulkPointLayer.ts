/**
 * 批量点渲染（Canvas）
 *
 * 为什么单独一份：`MarkerObject` 的每个点是一个 `L.Marker`（div 图标 + tooltip + 事件），
 * 上万点时 DOM 与事件开销会拖死地图。批量点用一个 canvas 图层直接画圆点，
 * 只有点击时才按几何距离命中（不做 DOM 命中测试）。
 *
 * 与普通标记的分工：
 * - 需要 tooltip、拖拽、聚合、自定义图标 → 用 `addMarker`
 * - 只需要「看见 + 点一下拿到业务对象」的海量点位 → 用 `addBulkPoints`
 */
import L from "leaflet";
import { brandColor, inverseColor } from "../utils/themeTokens";

export interface BulkPoint {
  /** [纬度, 经度] */
  position: [number, number];
  /** 业务上的任意标识，点击时原样回传 */
  id?: string;
  label?: string;
  /** 点的颜色，缺省取品牌色 */
  color?: string;
  /** 点半径（像素），缺省 4 */
  radius?: number;
  /** 业务数据，原样回传 */
  data?: unknown;
}

export interface BulkRenderStats {
  total: number;
  drawn: number;
  elapsedMs: number;
}

type ClickHandler = (point: BulkPoint, latlng: L.LatLng) => void;

/**
 * Canvas 批量点图层。
 * 用法：`new BulkPointLayer(map, points, { radius: 4 })`，`destroy()` 释放。
 */
export class BulkPointLayer {
  private map: L.Map;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null = null;
  private points: BulkPoint[] = [];
  private defaultRadius: number;
  private clickHandler: ClickHandler | null = null;
  private onMove = () => this.redraw();
  private onResize = () => this.resize();

  constructor(
    map: L.Map,
    points: BulkPoint[] = [],
    options: { radius?: number } = {},
  ) {
    this.map = map;
    this.defaultRadius = options.radius ?? 4;
    this.points = points;

    const container = map.getContainer();
    this.canvas = document.createElement("canvas");
    this.canvas.className = "leaflet-bulk-points-layer";
    this.canvas.style.position = "absolute";
    this.canvas.style.left = "0";
    this.canvas.style.top = "0";
    this.canvas.style.pointerEvents = "auto";
    this.canvas.style.zIndex = "350"; // 位于瓦片之上、标记之下

    const pane = map.getPane("overlayPane") || container;
    pane.appendChild(this.canvas);

    this.ctx = this.canvas.getContext("2d");
    this.resize();
    map.on("move", this.onMove);
    map.on("zoomend", this.onMove);
    map.on("resize", this.onResize);
    this.canvas.addEventListener("click", this.handleClick);
  }

  /** 替换全部点并立即重绘 */
  public setPoints(points: BulkPoint[]): BulkRenderStats {
    const started = performance.now();
    this.points = points || [];
    const drawn = this.redraw();
    return {
      total: this.points.length,
      drawn,
      elapsedMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  /** 追加点（不重建图层） */
  public addPoints(points: BulkPoint[]): BulkRenderStats {
    const started = performance.now();
    this.points = this.points.concat(points || []);
    const drawn = this.redraw();
    return {
      total: this.points.length,
      drawn,
      elapsedMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  public clear(): void {
    this.points = [];
    this.redraw();
  }

  public getCount(): number {
    return this.points.length;
  }

  public setClickListener(handler: ClickHandler | null): void {
    this.clickHandler = handler;
  }

  public destroy(): void {
    this.map.off("move", this.onMove);
    this.map.off("zoomend", this.onMove);
    this.map.off("resize", this.onResize);
    this.canvas.removeEventListener("click", this.handleClick);
    this.canvas.remove();
    this.points = [];
    this.ctx = null;
  }

  /** 重绘可见点，返回实际绘制的点数 */
  private redraw(): number {
    if (!this.ctx) return 0;
    const size = this.map.getSize();
    const dpr = window.devicePixelRatio || 1;

    if (this.canvas.width !== size.x * dpr || this.canvas.height !== size.y * dpr) {
      this.resize();
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    const fillFallback = brandColor() || "#888";
    const border = inverseColor() || "transparent";
    let drawn = 0;

    // 按颜色分组批量绘制，减少状态切换
    const byColor = new Map<string, BulkPoint[]>();
    for (const p of this.points) {
      const c = p.color || fillFallback;
      const arr = byColor.get(c);
      if (arr) arr.push(p);
      else byColor.set(c, [p]);
    }

    ctx.save();
    for (const [color, group] of byColor) {
      ctx.beginPath();
      for (const p of group) {
        const pt = this.map.latLngToContainerPoint([
          p.position[0],
          p.position[1],
        ]);
        const r = p.radius ?? this.defaultRadius;
        if (
          pt.x < -r ||
          pt.y < -r ||
          pt.x > size.x + r ||
          pt.y > size.y + r
        ) {
          continue;
        }
        ctx.moveTo(pt.x + r, pt.y);
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        drawn += 1;
      }
      ctx.fillStyle = color;
      ctx.fill();
      if (border) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = border;
        ctx.stroke();
      }
    }
    ctx.restore();

    return drawn;
  }

  private resize(): void {
    const size = this.map.getSize();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = size.x * dpr;
    this.canvas.height = size.y * dpr;
    this.canvas.style.width = `${size.x}px`;
    this.canvas.style.height = `${size.y}px`;
    this.redraw();
  }

  /** 点击命中：取最近的点，命中半径内的第一个 */
  private handleClick = (e: MouseEvent): void => {
    if (!this.clickHandler || this.points.length === 0) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    let best: { point: BulkPoint; dist: number } | null = null;
    for (const p of this.points) {
      const pt = this.map.latLngToContainerPoint([
        p.position[0],
        p.position[1],
      ]);
      const dist = Math.hypot(pt.x - x, pt.y - y);
      const reach = Math.max(6, (p.radius ?? this.defaultRadius) + 2);
      if (dist <= reach && (!best || dist < best.dist)) {
        best = { point: p, dist };
      }
    }

    if (best) {
      this.clickHandler(
        best.point,
        L.latLng(best.point.position[0], best.point.position[1]),
      );
    }
  };
}
