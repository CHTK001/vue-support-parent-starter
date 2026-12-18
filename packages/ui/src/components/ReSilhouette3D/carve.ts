/**
 * 体素雕刻（shape-from-silhouette）
 *
 * 一个体素只有当它投影到**每一张**视图剪影的内部时才算实体。
 * 4 个方向（前后左右）时前后/左右剪影本就不同，因此能刻掉正反与左右的不对称；
 * 6 个方向（补上上下）把顶面从推测变成约束。
 */
import { DIRECTION_META } from "./types";
import type { RasterView } from "./silhouette";

/** 雕刻结果：field 中 1 = 实体、0 = 空气（x 变化最快） */
export interface CarveResult {
  field: Float32Array;
  resolution: number;
  kept: number;
  total: number;
  views: number;
}

/** 轴向数字化：0 = x、1 = y、2 = z（避免内层循环里比较字符串） */
const AXIS: Record<"x" | "y" | "z", number> = { x: 0, y: 1, z: 2 };

interface CarvePlan {
  uAxis: number;
  uSign: number;
  vAxis: number;
  vSign: number;
  flipU: boolean;
  flipV: boolean;
  width: number;
  height: number;
  data: Uint8Array;
}

/** 体素线性索引：x 变化最快 */
export function voxelIndex(x: number, y: number, z: number, n: number): number {
  return (z * n + y) * n + x;
}

/** 按给定视图雕刻出体素场 */
export function carveVolume(views: RasterView[], resolution: number): CarveResult {
  const n = Math.max(8, Math.round(resolution));
  const total = n * n * n;
  const field = new Float32Array(total);
  if (!views.length) return { field, resolution: n, kept: 0, total, views: 0 };

  const plan: CarvePlan[] = views.map((view) => {
    const meta = DIRECTION_META[view.direction];
    return {
      uAxis: AXIS[meta.uAxis],
      uSign: meta.uSign,
      vAxis: AXIS[meta.vAxis],
      vSign: meta.vSign,
      flipU: !!view.flipU,
      flipV: !!view.flipV,
      width: view.raster.width,
      height: view.raster.height,
      data: view.raster.data,
    };
  });

  let kept = 0;
  for (let z = 0; z < n; z++) {
    const wz = (z + 0.5) / n;
    for (let y = 0; y < n; y++) {
      const wy = (y + 0.5) / n;
      const rowBase = (z * n + y) * n;
      for (let x = 0; x < n; x++) {
        const wx = (x + 0.5) / n;
        let keep = true;
        for (let k = 0; k < plan.length; k++) {
          const p = plan[k];
          let u = p.uAxis === 0 ? wx : p.uAxis === 1 ? wy : wz;
          let v = p.vAxis === 0 ? wx : p.vAxis === 1 ? wy : wz;
          if (p.uSign < 0) u = 1 - u;
          if (p.vSign > 0) v = 1 - v;
          if (p.flipU) u = 1 - u;
          if (p.flipV) v = 1 - v;
          const px = u <= 0 ? 0 : u >= 1 ? p.width - 1 : (u * p.width) | 0;
          const py = v <= 0 ? 0 : v >= 1 ? p.height - 1 : (v * p.height) | 0;
          if (p.data[py * p.width + px] === 0) {
            keep = false;
            break;
          }
        }
        if (keep) {
          field[rowBase + x] = 1;
          kept++;
        }
      }
    }
  }
  return { field, resolution: n, kept, total, views: views.length };
}

/** 沿 X 轴 1-2-1 模糊 */
function blurAlongX(src: Float32Array, dst: Float32Array, n: number): void {
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      const base = (z * n + y) * n;
      for (let x = 0; x < n; x++) {
        const i = base + x;
        const prev = x > 0 ? src[i - 1] : src[i];
        const next = x < n - 1 ? src[i + 1] : src[i];
        dst[i] = (prev + src[i] * 2 + next) / 4;
      }
    }
  }
}

/** 沿 Y 轴 1-2-1 模糊 */
function blurAlongY(src: Float32Array, dst: Float32Array, n: number): void {
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      const base = (z * n + y) * n;
      for (let x = 0; x < n; x++) {
        const i = base + x;
        const prev = y > 0 ? src[i - n] : src[i];
        const next = y < n - 1 ? src[i + n] : src[i];
        dst[i] = (prev + src[i] * 2 + next) / 4;
      }
    }
  }
}

/** 沿 Z 轴 1-2-1 模糊 */
function blurAlongZ(src: Float32Array, dst: Float32Array, n: number): void {
  const plane = n * n;
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      const base = (z * n + y) * n;
      for (let x = 0; x < n; x++) {
        const i = base + x;
        const prev = z > 0 ? src[i - plane] : src[i];
        const next = z < n - 1 ? src[i + plane] : src[i];
        dst[i] = (prev + src[i] * 2 + next) / 4;
      }
    }
  }
}

/**
 * 可分离 1-2-1 模糊，把二值场变成连续场。
 *
 * 直接用 0/1 场做等值面，交点会全部落在格子中线（台阶感重）；模糊后按 0.5 求交能贴合剪影边界。
 * 三趟分别写进三个独立缓冲，避免原地读写互相污染。
 */
export function blurField(field: Float32Array, n: number, passes = 1): Float32Array {
  if (passes <= 0) return field;
  const size = n * n * n;
  const b = new Float32Array(size);
  const c = new Float32Array(size);
  // a 是当前输入。三趟依次写 b / c / a，保证每次读写不同缓冲。
  let a = field;
  for (let pass = 0; pass < passes; pass++) {
    blurAlongX(a, b, n);
    blurAlongY(b, c, n);
    blurAlongZ(c, a, n);
  }
  return a;
}
