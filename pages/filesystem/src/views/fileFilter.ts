/**
 * 文件列表筛选纯逻辑：类型/大小/日期胶囊、关键词与展示格式化。
 *
 * <p>页面只负责响应式筛选状态与取数编排；这里不依赖 Vue，
 * 语义与拆分前逐字一致：目录在胶囊过滤中一律放行，
 * 「今天」按本地零点而非 24 小时，大小/日期未启用时命中。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */
import type { StorageObject } from "../api/filestorageApi";
import { kindOf } from "../utils/fileKind";

/** 类型胶囊的分组口径（`all` 为未启用筛选） */
export type FilterTypeKey = "all" | "image" | "doc" | "sheet" | "media" | "archive" | "other";
/** 大小胶囊区间 */
export type FilterSizeKey = "all" | "lt1m" | "m1to10" | "m10to100" | "gt100m";
/** 日期胶囊区间 */
export type FilterDateKey = "all" | "today" | "d7" | "d30" | "older";

/** 「表格」口径的扩展名（含 csv：用户找表格时 CSV 与 xlsx 是一类） */
export const SHEET_FILTER_EXTS: readonly string[] = ["xls", "xlsx", "xlsm", "xlsb", "xlt", "xltx", "ods", "csv", "et", "numbers"];

/**
 * 扩展名 → 类型胶囊分组。
 *
 * <p>先查表格扩展名、再问 {@code kindOf}：office 这一类要把 Word/Excel 拆开，
 * 其他类别与 kindOf 同口径，直接借它的结果。</p>
 */
export function filterTypeOf(name: string): Exclude<FilterTypeKey, "all"> {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (SHEET_FILTER_EXTS.includes(ext)) return "sheet";
  switch (kindOf(name)) {
    case "image":
    case "tiff":
    case "heic":
    case "jxl":
    case "tga":
    case "design":
    case "sketch":
    case "dicom":
      return "image";
    case "video":
    case "audio":
      return "media";
    case "archive":
      return "archive";
    case "pdf":
    case "office":
    case "text":
    case "code":
    case "markdown":
    case "csv":
    case "email":
    case "calendar":
    case "contact":
    case "notebook":
    case "webpage":
    case "data":
    case "mindmap":
    case "bpmn":
    case "drawio":
    case "ofd":
      return "doc";
    default:
      return "other";
  }
}

/** 大小胶囊是否命中（未启用时命中） */
export function matchSizeFilter(o: StorageObject, sizeKey: FilterSizeKey): boolean {
  if (sizeKey === "all") return true;
  const size = o.size || 0;
  const MB = 1024 * 1024;
  switch (sizeKey) {
    case "lt1m":
      return size < MB;
    case "m1to10":
      return size >= MB && size < 10 * MB;
    case "m10to100":
      return size >= 10 * MB && size < 100 * MB;
    case "gt100m":
      return size >= 100 * MB;
    default:
      return true;
  }
}

/**
 * 日期胶囊是否命中（未启用时命中）。
 *
 * <p>「今天」按本地零点算而不是「24 小时内」：用户点「今天」要的是今天改过的文件。</p>
 */
export function matchDateFilter(o: StorageObject, dateKey: FilterDateKey): boolean {
  if (dateKey === "all") return true;
  const t = o.lastModified || 0;
  if (!t) return false;
  const DAY = 86400000;
  const now = Date.now();
  switch (dateKey) {
    case "today": {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      return t >= start.getTime();
    }
    case "d7":
      return t >= now - 7 * DAY;
    case "d30":
      return t >= now - 30 * DAY;
    case "older":
      return t < now - 30 * DAY;
    default:
      return true;
  }
}

/**
 * 类型 / 大小 / 日期三项胶囊的综合判定。
 *
 * <p><b>目录一律放行</b>：目录没有扩展名、大小恒为 0、修改时间也不是「文件内容的时间」，
 * 拿它去套这三项只会把目录全部误杀。目录的过滤只由关键词负责。</p>
 */
export function matchCapsuleFilter(o: StorageObject, typeKey: FilterTypeKey, sizeKey: FilterSizeKey, dateKey: FilterDateKey): boolean {
  if (o.directory) return true;
  if (typeKey !== "all" && filterTypeOf(o.name) !== typeKey) return false;
  if (!matchSizeFilter(o, sizeKey)) return false;
  return matchDateFilter(o, dateKey);
}

/** 关键词是否命中（目录名也参与；关键词为空时命中） */
export function matchKeywordFilter(o: StorageObject, keyword: string): boolean {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return true;
  return o.name.toLowerCase().includes(kw);
}

/** 字节数 → 人类可读大小（0/空显示「-」） */
export function formatSize(bytes?: number): string {
  if (!bytes) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 时间戳 → 本地字符串（0/空显示「-」） */
export function formatTime(ts?: number): string {
  if (!ts) return "-";
  return new Date(ts).toLocaleString();
}

/** 是否压缩文件（大图标模式下不参与 ?preview 预览） */
export function isArchive(name: string): boolean {
  return kindOf(name) === "archive";
}

/** 直接可见文件类型（大图标可尝试 ?preview 渲染缩略图；geo/mindmap/jxl 不参与） */
export function isPreviewable(name: string): boolean {
  const k = kindOf(name);
  // geo（GeoJSON）不参与缩略图：?preview=true 对它回的是「不支持预览」提示页
  // （HTML 字节喂给 <img> 必然解码失败），地图类文件也没有有意义的像素缩略图，
  // 走类型图标即可。mindmap（XMind 脑图）同理：后端无脑图提供者，
  // 且脑图是结构化文档，没有有意义的像素缩略图。
  // jxl（JPEG XL）同理：后端 ImageIO 不支持 JXL 编码，?preview=true
  // 生成不了缩略图，大图标模式会破图。
  return !["archive", "unknown", "geo", "mindmap", "jxl"].includes(k);
}

/** 根据扩展名返回 SVG 图标类名 */
export function fileIconClass(name: string, isDir: boolean): string {
  if (isDir) return "icon-folder";
  switch (kindOf(name)) {
    case "image": return "icon-image";
    case "video": return "icon-video";
    case "audio": return "icon-audio";
    case "geo": return "icon-image";
    case "pdf": return "icon-pdf";
    case "office": return "icon-office";
    case "archive": return "icon-archive";
    case "design": return "icon-image";
    // 代码 / Markdown / CSV / 邮件 / 网页 / 数据 / 脑图等文本类文档统一使用文本色系图标
    case "text":
    case "code":
    case "markdown":
    case "csv":
    case "email":
    case "calendar":
    case "contact":
    case "notebook":
    case "webpage":
    case "data":
    case "mindmap":
      return "icon-text";
    default: return "icon-file";
  }
}
