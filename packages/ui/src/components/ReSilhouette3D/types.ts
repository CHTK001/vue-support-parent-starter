/**
 * ReSilhouette3D 类型定义（纯数据，不依赖 three）
 *
 * 坐标约定：世界坐标右手系，+X 向右、+Y 向上、+Z 朝向观察者；模型落在 [-1, 1] 立方体内。
 * 视图约定：图上 u 轴向右增大、v 轴向下增大（图片像素坐标）。
 */

/** 剪影重建支持的正交视图方向 */
export type SilhouetteDirection = "front" | "back" | "left" | "right" | "top" | "bottom";

/** 二值剪影：data 每像素 1 = 实体、0 = 背景，行优先（左→右、上→下） */
export interface SilhouetteMask {
  width: number;
  height: number;
  data: Uint8Array;
}

/** 方向元数据：标签 + 投影轴映射 */
export interface DirectionMeta {
  /** 中文短名 */
  label: string;
  /** 图上 u 轴对应的世界轴 */
  uAxis: "x" | "y" | "z";
  /** u 增大时世界坐标的方向 */
  uSign: 1 | -1;
  /** 图上 v 轴（向下）对应的世界轴 */
  vAxis: "x" | "y" | "z";
  /** v 增大时世界坐标的方向 */
  vSign: 1 | -1;
}

/** 一张视图输入：src 与 mask 二选一，mask 优先 */
export interface SilhouetteViewInput {
  direction: SilhouetteDirection;
  /** 图片地址（http / blob / dataURL） */
  src?: string;
  /** 已二值化的剪影，跳过图片解码直接用 */
  mask?: SilhouetteMask;
  /** 与方向定义左右相反（拍照镜像） */
  flipU?: boolean;
  /** 与方向定义上下相反（倒置） */
  flipV?: boolean;
}

/** 二值化选项 */
export interface SilhouetteMaskOptions {
  /** 亮度阈值 0~1，默认 0.5 */
  threshold?: number;
  /** 物体比背景亮时开启（默认按「背景亮、物体暗」判定） */
  invert?: boolean;
}

/** 重建参数（全部有默认值） */
export interface SilhouetteBuildOptions {
  /** 体素分辨率（每边格数） */
  resolution: number;
  /** 亮度阈值 0~1 */
  threshold: number;
  /** 物体比背景亮 */
  invert: boolean;
  /** 按内容包围盒 + 同一比例对齐（关闭时整图拉伸到单位盒） */
  autoFit: boolean;
  /** 网格平滑迭代次数 */
  smooth: number;
}

/** 重建统计 */
export interface SilhouetteBuildStats {
  /** 参与重建的视图数 */
  views: number;
  /** 体素分辨率 */
  resolution: number;
  /** 体素总数 */
  voxels: number;
  /** 判定为实体的体素数 */
  keptVoxels: number;
  /** 顶点数 */
  vertices: number;
  /** 三角面数 */
  triangles: number;
  /** 耗时（毫秒） */
  ms: number;
}

/** 重建结果（纯数据，宿主可自行转 GLB / STL） */
export interface SilhouetteMeshData {
  /** 顶点坐标，每 3 个一组，范围 [-1, 1] */
  positions: Float32Array;
  /** 三角面索引 */
  indices: Uint32Array;
  stats: SilhouetteBuildStats;
}

/** 视图方向顺序（UI 与遍历统一用这个次序） */
export const SILHOUETTE_DIRECTIONS: SilhouetteDirection[] = [
  "front",
  "back",
  "left",
  "right",
  "top",
  "bottom",
];

/**
 * 方向 → 轴映射表。
 *
 * 推导：视图 = 正交相机看物体，屏幕右 = forward × up、屏幕下 = -up。
 * 所以「前」u→+X、v→-Y；「右」（观察者在 +X）u→-Z；「上」（观察者在 +Y，屏幕上方为 -Z）v→+Z。
 */
export const DIRECTION_META: Record<SilhouetteDirection, DirectionMeta> = {
  front: { label: "前", uAxis: "x", uSign: 1, vAxis: "y", vSign: 1 },
  back: { label: "后", uAxis: "x", uSign: -1, vAxis: "y", vSign: 1 },
  right: { label: "右", uAxis: "z", uSign: -1, vAxis: "y", vSign: 1 },
  left: { label: "左", uAxis: "z", uSign: 1, vAxis: "y", vSign: 1 },
  top: { label: "上", uAxis: "x", uSign: 1, vAxis: "z", vSign: -1 },
  bottom: { label: "下", uAxis: "x", uSign: 1, vAxis: "z", vSign: 1 },
};

/** 水平四向（前后左右）—— 只有这四向时顶面形状是外推的 */
export const HORIZONTAL_DIRECTIONS: SilhouetteDirection[] = ["front", "back", "left", "right"];

/** 归一化工具：把 0~1 值夹到合法范围 */
export function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
