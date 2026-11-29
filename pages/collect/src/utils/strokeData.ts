/**
 * 汉字笔画数据
 *
 * 本应用不给 @pages/collect 增加第三方依赖的包体积，所以在浏览器运行期从 jsdelivr 直接加载：
 *
 *   - 笔画几何（path）: hanzi-writer-data@2.0.1，每字一个 JSON（1024 x 1024 网格，含样条参数），
 *     URL 形如 `https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/永.json`。
 *   - 标签按数据中的笔画顺序显示“第 N 笔”，不推测笔画名称。
 *
 * 坐标系：对话框 ViewBox 是 "0 0 100 100"，而 HanziWriter 的数据在 1024 x 1024 网格上、
 * y 值区间 0~900（在网格中向上为正），所以每一对坐标换算为：
 *
 *   svg_x = x / 1024 * 100
 *   svg_y = (900 - y) / 1024 * 100
 *
 * 返回值与 HanziStrokeDialog.vue 的 `loadStrokeData` 契约对齐：
 *   { char, strokes: [{ label, path }] }，path 为 100x100 坐标、仍可被 SVG `d` 直接使用的字符串。
 *   无法获得笔画数据时返回 null（由对话框显示占位/说明）。
 */

/** 2.0.1 的 JSON 里 `strokes` 的结构：`[ 'M 440 788 Q ...', ... ]` */
interface HanziWriterStrokeData {
  strokes?: string[];
}

/** 对话框需要的线段级数据 */
export interface HanziStrokeMeta {
  /** 按真实数据顺序展示的笔画编号。 */
  label: string;
  /** 100x100 ViewBox 内的 SVG path */
  path: string;
}

/** 单字笔画数据 */
export interface HanziStrokeData {
  char: string;
  strokes: HanziStrokeMeta[];
}

/** 笔画几何拿来即用的转换：1024 网格 → 100x100 viewBox */
const GRID_SIZE = 1024;
const GRID_Y_MAX = 900;
const VIEWBOX_SIZE = 100;

const HANZI_WRITER_DATA_URL = 'https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/';

/** 每字一个 JSON 的加载结果（已解析），避免重复取数 */
const geometryCache = new Map<string, string[]>();

function toViewBoxNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/**
 * 把 HanziWriter 坐标串每个数对转成 100x100 坐标。
 *
 * 路径参数序列一定是坐标对（M/L/Q/C 之后成对出现），所以奇偶位置
 * 偶数位是 x、奇数位是 y，y 要按 (900−y) 反方向再缩放。
 */
export function convertPath(path: string): string {
  const NUM = /-?\d+(?:\.\d+)?/g;
  const out: string[] = [];
  let last = 0;
  let index = 0;
  let match: RegExpExecArray | null;

  while ((match = NUM.exec(path)) !== null) {
    out.push(path.slice(last, match.index));
    const value = parseFloat(match[0]);
    const converted = index % 2 === 0
      ? value / GRID_SIZE * VIEWBOX_SIZE
      : (GRID_Y_MAX - value) / GRID_SIZE * VIEWBOX_SIZE;
    out.push(toViewBoxNumber(converted));
    last = match.index + match[0].length;
    index += 1;
  }
  out.push(path.slice(last));

  return out.join('');
}

async function ensureStrokeData(char: string): Promise<HanziStrokeData | null> {
  const strokes = geometryCache.get(char) ?? await fetchGeometry(char);
  if (!strokes) return null;

  return { char, strokes: strokes.map((path, i) => ({ label: `第${i + 1}笔`, path: convertPath(path) })) };
}

/** 取汉字的 hanzi-writer-data JSON；没有数据或取数失败时返回 null */
async function fetchGeometry(char: string): Promise<string[] | null> {
  try {
    const response = await fetch(`${HANZI_WRITER_DATA_URL}${char}.json`);
    if (!response.ok) return null;
    const data = (await response.json()) as HanziWriterStrokeData;
    const result = Array.isArray(data?.strokes) && data.strokes.length > 0
      && data.strokes.every(path => typeof path === 'string' && path.trim()) ? data.strokes : null;
    if (result) geometryCache.set(char, result);
    return result;
  } catch {
    return null;
  }
}

/** 给对话框的 loadStrokeData hook：入口 */
export async function loadStrokeData(char: string): Promise<HanziStrokeData | null> {
  const base = char.trim().charAt(0);
  if (!base) return null;
  return ensureStrokeData(base);
}
