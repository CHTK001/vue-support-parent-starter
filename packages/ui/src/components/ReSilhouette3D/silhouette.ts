/**
 * 剪影提取与配准（纯浏览器 / 纯函数，不依赖 three）
 *
 * 职责只有两件：
 *   1. 图片（或 canvas）→ 二值 mask：透明像素算背景，其余按亮度阈值判定；
 *   2. 把各方向的 mask 归一化到同一个单位方盒栅格，供体素雕刻直接采样。
 */
import { DIRECTION_META, type SilhouetteDirection, type SilhouetteMask, type SilhouetteMaskOptions } from "./types";

/** 解码图片时的最大边长（超出则等比缩小，只为省内存） */
const MAX_DECODE_EDGE = 512;

/** 生成栅格时每边的像素数（远高于体素分辨率，采样不会失真） */
const DEFAULT_RASTER = 192;

/** 用于雕刻的一张视图栅格 */
export interface RasterView {
  direction: SilhouetteDirection;
  flipU?: boolean;
  flipV?: boolean;
  raster: SilhouetteMask;
}

/** 配准输入 */
export interface RasterInput {
  direction: SilhouetteDirection;
  mask: SilhouetteMask;
  flipU?: boolean;
  flipV?: boolean;
}

/** 内容包围盒（闭区间） */
export interface MaskBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 从已经是二值结构的像素数据构造 mask */
export function maskFromImageData(imageData: ImageData, options: SilhouetteMaskOptions = {}): SilhouetteMask {
  const { width, height, data } = imageData;
  const threshold = options.threshold ?? 0.5;
  const invert = options.invert ?? false;
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    // 透明像素直接算背景：抠好的 PNG 无需再看亮度
    if (data[p + 3] < 24) continue;
    const lum = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) / 255;
    const solid = invert ? lum > threshold : lum <= threshold;
    if (solid) mask[i] = 1;
  }
  return { width, height, data: mask };
}

/** 解码图片为 HTMLImageElement */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // 跨域图片必须带这个，否则 canvas 读取像素会抛 SecurityError
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败：" + src));
    img.src = src;
  });
}

/** 图片元素 → mask（超长边等比缩小后再二值化） */
export function maskFromImage(img: HTMLImageElement, options: SilhouetteMaskOptions = {}): SilhouetteMask {
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) throw new Error("图片尺寸为空");
  const scale = Math.min(1, MAX_DECODE_EDGE / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("浏览器不支持 2D 画布，无法读取剪影");
  ctx.drawImage(img, 0, 0, width, height);
  return maskFromImageData(ctx.getImageData(0, 0, width, height), options);
}

/** 图片地址 → mask */
export async function loadMaskFromSrc(src: string, options: SilhouetteMaskOptions = {}): Promise<SilhouetteMask> {
  const img = await loadImage(src);
  return maskFromImage(img, options);
}

/** 内容包围盒；整张都是背景时返回 null */
export function boundsOf(mask: SilhouetteMask): MaskBounds | null {
  const { width, height, data } = mask;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!data[row + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0 || y1 < 0) return null;
  return { x0, y0, x1, y1 };
}

/** 水平翻转 mask（原地返回新对象） */
export function mirrorMask(mask: SilhouetteMask, flipU: boolean, flipV: boolean): SilhouetteMask {
  if (!flipU && !flipV) return mask;
  const { width, height, data } = mask;
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = flipV ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const sx = flipU ? width - 1 - x : x;
      out[y * width + x] = data[sy * width + sx];
    }
  }
  return { width, height, data: out };
}

/**
 * 把各方向剪影归一化到单位方盒栅格。
 *
 * autoFit（默认）：
 *   - 每张图先按内容包围盒裁出真实物体；
 *   - 所有视图共用同一个缩放（**最大内容边** → 栅格满宽/满高），保证前后与左右的真实比例一致，
 *     同时避免「宽大于高的物体」在单位立方体里被横向截断；
 *   - 前后左右按**底边对齐**（同一地面），上下视图按**中心对齐**（它们的纵向是深度）。
 * autoFit 关闭：整图直接拉伸到单位盒，适合已经裁好、比例严格一致的正交图集。
 */
export function prepareRasters(inputs: RasterInput[], options: { size?: number; autoFit?: boolean } = {}): RasterView[] {
  const size = Math.max(16, Math.round(options.size ?? DEFAULT_RASTER));
  const autoFit = options.autoFit ?? true;
  const bounds = inputs.map((input) => (autoFit ? boundsOf(input.mask) : null));

  let maxExtent = 1;
  for (const b of bounds) {
    if (!b) continue;
    maxExtent = Math.max(maxExtent, b.y1 - b.y0 + 1, b.x1 - b.x0 + 1);
  }
  const scale = size / maxExtent;

  return inputs.map((input, index) => {
    const { mask } = input;
    const b = bounds[index];
    const raster = new Uint8Array(size * size);

    if (autoFit && b) {
      const centerX = (b.x0 + b.x1) / 2;
      const bottom = b.y1;
      const centerY = (b.y0 + b.y1) / 2;
      const groundAligned = DIRECTION_META[input.direction].vAxis === "y";
      for (let j = 0; j < size; j++) {
        const row = j + 0.5;
        const srcY = groundAligned
          ? bottom + (row - size) / scale
          : centerY + (row - size / 2) / scale;
        const sy = Math.round(srcY);
        if (sy < b.y0 || sy > b.y1) continue;
        for (let i = 0; i < size; i++) {
          const srcX = centerX + (i + 0.5 - size / 2) / scale;
          const sx = Math.round(srcX);
          if (sx < b.x0 || sx > b.x1) continue;
          if (mask.data[sy * mask.width + sx]) raster[j * size + i] = 1;
        }
      }
    } else {
      const { width, height } = mask;
      for (let j = 0; j < size; j++) {
        const sy = Math.min(height - 1, Math.floor(((j + 0.5) / size) * height));
        for (let i = 0; i < size; i++) {
          const sx = Math.min(width - 1, Math.floor(((i + 0.5) / size) * width));
          if (mask.data[sy * width + sx]) raster[j * size + i] = 1;
        }
      }
    }

    return {
      direction: input.direction,
      flipU: input.flipU,
      flipV: input.flipV,
      raster: mirrorMask({ width: size, height: size, data: raster }, !!input.flipU, !!input.flipV),
    };
  });
}
