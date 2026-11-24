/**
 * 自定义大屏（custom）——类型与区块目录。
 *
 * <p>自定义屏是画廊里的<strong>可配置屏</strong>：布局参考 home 自定义布局
 * （12 列网格 + 拖拽缩放 + 组件目录 + 浏览/编辑双态），每个区块 =
 * 位置 + 类型 + 展示选项 + 数据源。整体配置序列化为 {@link BigscreenConfig}，
 * 经 {@code /v2/user/layout} 的大屏字段按用户持久化（本地缓存优先 + 远端同步，
 * 与 home / monitor-cards 同款双通道）。</p>
 *
 * <p>数据源两种：{@code sql} 走后端受限只读查询端点（SELECT 白名单 + 行数上限，
 * 只收数据源 id，不收连接串）；{@code url} 由前端直取（需对方允许跨域或走同源代理）。
 * 遵守「禁止 mock」口径：后端不支持的配置项宁可不展示，不伪造数据。</p>
 *
 * @since 4.0.0.53
 */

/** 区块类型（v1 共 12 种） */
export type BigscreenBlockType =
  | "kpi"
  | "chart"
  | "table"
  | "iframe"
  | "text"
  | "map"
  | "gauge"
  | "rank"
  | "scroll-list"
  | "image"
  | "clock"
  | "video";

/** 数据源配置：kind=sql 走后端受限只读查询；kind=url 由前端直取 */
export interface BigscreenBlockSource {
  /** 数据源形态 */
  kind: "sql" | "url";
  /** kind=sql：目标数据源 id（后端数据源注册表内的已登记数据源） */
  datasourceId?: string;
  /** kind=sql：只读查询语句（后端 SELECT/WITH 白名单校验，禁止 DML/DDL） */
  sql?: string;
  /** kind=url：请求地址 */
  url?: string;
  /** kind=url：请求方法（默认 GET） */
  method?: "GET" | "POST";
  /** kind=url：附加请求头 */
  headers?: Record<string, string>;
  /** 请求参数（url 的 query/body；sql 的命名占位参数） */
  params?: Record<string, unknown>;
  /** 轮询刷新间隔（秒）；0 或缺省不自动刷新 */
  intervalSec?: number;
}

/** 展示选项（按区块类型取用相应字段，其余忽略） */
export interface BigscreenBlockOptions {
  /** chart：图表形态 */
  chartType?: "line" | "bar" | "pie";
  /** map：地图区域（echarts geo，geojson 取模块内 assets/geo） */
  mapRegion?: "china" | "world";
  /** kpi/gauge：数值取值路径（相对接口返回 JSON，如 {@code "data.value"}） */
  valuePath?: string;
  /** rank/scroll-list/table/chart：类别（标签）字段名 */
  labelKey?: string;
  /** kpi/gauge/rank/chart：数值字段名 */
  valueKey?: string;
  /** rank/scroll-list/table：最多展示条数 */
  limit?: number;
  /** kpi/gauge：数值单位 */
  unit?: string;
  /** table：列头映射（字段名 → 中文列头），缺省直接用字段名 */
  columns?: Record<string, string>;
  /** text：静态正文（纯文本，按行渲染） */
  content?: string;
  /** image：缩放方式（默认 contain） */
  fit?: "contain" | "cover" | "fill";
  /** video：是否静音（默认静音） */
  muted?: boolean;
  /** video：是否自动播放（默认否，浏览器策略下需静音才可自动播放） */
  autoplay?: boolean;
  /** video：是否循环（默认否） */
  loop?: boolean;
}

/** 单个区块：网格位置 + 类型 + 展示选项 + 数据源 */
export interface BigscreenBlock {
  /** 网格唯一 id（同 GridLayout 的 {@code i}） */
  i: string;
  /** 网格列坐标（0 起，12 列网格） */
  x: number;
  /** 网格行坐标（0 起） */
  y: number;
  /** 占列数（≥1） */
  w: number;
  /** 占行数（≥1） */
  h: number;
  /** 区块类型 */
  type: BigscreenBlockType;
  /** 区块标题（舞台左上角角标） */
  title: string;
  /** 数据源（text / clock 等静态块可缺省） */
  source?: BigscreenBlockSource;
  /** 展示选项 */
  options?: BigscreenBlockOptions;
}

/** 自定义大屏配置（/v2/user/layout 大屏字段的载荷） */
export interface BigscreenConfig {
  /** 配置结构版本（后续迁移用） */
  version: number;
  /** 页面标题（缺省「自定义大屏」） */
  title?: string;
  /** 区块列表（位置由 x/y/w/h 决定，顺序仅作稳定排序兜底） */
  blocks: BigscreenBlock[];
}

/** 右侧组件目录条目（BlockLibrary 展示用） */
export interface BigscreenBlockCatalogItem {
  type: BigscreenBlockType;
  /** 中文名 */
  label: string;
  /** 一句话说明 */
  description: string;
  /** 新增时的默认网格尺寸（列数 / 行数） */
  defaultSize: { w: number; h: number };
}

/** 当前配置结构版本 */
export const BIGSCREEN_CONFIG_VERSION = 1;

/** 网格列数（与 home / monitor-cards 同口径） */
export const BIGSCREEN_GRID_COLS = 12;

/** 空配置（恢复默认的目标态） */
export function emptyBigscreenConfig(): BigscreenConfig {
  return { version: BIGSCREEN_CONFIG_VERSION, blocks: [] };
}

/** 生成区块 id（时间戳 + 随机段，舞台内唯一即可） */
export function createBlockId(type: BigscreenBlockType): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `bs-${type}-${Date.now().toString(36)}-${rand}`;
}

/** 组件目录：BlockLibrary 的分组展示顺序（即上屏推荐顺序） */
export const BIGSCREEN_BLOCK_CATALOG: BigscreenBlockCatalogItem[] = [
  { type: "kpi", label: "指标卡", description: "关键数字 + 单位，适合总量/比率", defaultSize: { w: 3, h: 2 } },
  { type: "chart", label: "图表", description: "折线 / 柱状 / 饼图（echarts）", defaultSize: { w: 6, h: 4 } },
  { type: "map", label: "地图", description: "中国 / 世界地图着色与散点", defaultSize: { w: 6, h: 5 } },
  { type: "table", label: "表格", description: "SQL / 接口结果数据表", defaultSize: { w: 6, h: 4 } },
  { type: "rank", label: "排行榜", description: "TOP N 横向条形，按值排序", defaultSize: { w: 4, h: 4 } },
  { type: "gauge", label: "仪表盘", description: "单指标进度环 / 仪表盘", defaultSize: { w: 3, h: 3 } },
  { type: "scroll-list", label: "滚动列表", description: "轮播滚动的时间线 / 动态", defaultSize: { w: 4, h: 4 } },
  { type: "iframe", label: "内嵌页面", description: "以 iframe 内嵌任意 URL", defaultSize: { w: 6, h: 4 } },
  { type: "image", label: "图片", description: "图片块（可配刷新）", defaultSize: { w: 4, h: 3 } },
  { type: "video", label: "视频", description: "视频流 / 监控画面（HLS·FLV·mp4）", defaultSize: { w: 6, h: 4 } },
  { type: "text", label: "文本", description: "静态正文 / 公告", defaultSize: { w: 4, h: 2 } },
  { type: "clock", label: "时钟", description: "实时日期时钟", defaultSize: { w: 3, h: 2 } },
];
