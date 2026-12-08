/**
 * ReChart 视图数据契约 —— 形状校验、归一与几何布局的公共实现。
 *
 * 单独成模块的原因：`ReChart.vue` 与各内置面板（TopologyChart / ContextWindowChart）
 * 都要用同一套判定与配色，且 `<script setup>` 内不能 `export`，宿主若要复用这些
 * 校验函数也必须从独立模块导入。
 *
 * 契约口径（硬性）：
 *  - 视图数据形状必须符合 {@link isTopologyData} / {@link isContextWindowData}；
 *  - 不符时**只有** 显式 `transform` 一条路，渲染层绝不猜字段名、绝不隐式转换。
 */
import type {
  ContextSlice,
  ContextSliceKind,
  ReChartAtlasData,
  ReChartContextData,
  ReChartIntegrationsData,
  ReChartIsometricData,
  ReChartMatrixData,
  ReChartMultiplesData,
  ReChartOrbitData,
  ReChartRaceData,
  ReChartTopologyData,
  ReChartTreemapData,
} from "./types";

/**
 * 链路拓扑形状判定。
 *
 * 只认 `nodes` + `edges` 两个数组：字段改名（如 `list` / `links` / `vertices`）
 * 一律视为形状不符，必须由调用方 `transform` 归一。
 */
export function isTopologyData(raw: unknown): raw is ReChartTopologyData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartTopologyData;
  return Array.isArray(d.nodes) && Array.isArray(d.edges);
}

/**
 * 上下文窗口形状判定。
 *
 * 要求 `used` / `total` 为有限数字且 `slices` 为数组；`total` 必须为正，
 * 否则百分比与格数无从计算。
 */
export function isContextWindowData(raw: unknown): raw is ReChartContextData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartContextData;
  return (
    Number.isFinite(d.used) &&
    Number.isFinite(d.total) &&
    d.total > 0 &&
    Array.isArray(d.slices)
  );
}

/* ==================== 星图 / 轨道 / 矩阵 ==================== */

/**
 * 关系星图形状判定。
 *
 * 只认 `nodes` 数组（`edges` / `groups` 可选）：字段改名一律视为形状不符。
 */
export function isAtlasData(raw: unknown): raw is ReChartAtlasData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartAtlasData;
  return Array.isArray(d.nodes);
}

/**
 * 权限轨道形状判定。
 *
 * 要求 `center` 为对象且 `rings` 为数组；`rings` 可以为空（渲染空态环），
 * 但整个字段缺失说明上游给的不是这个形状。
 */
export function isOrbitData(raw: unknown): raw is ReChartOrbitData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartOrbitData;
  return !!d.center && typeof d.center === "object" && Array.isArray(d.rings);
}

/**
 * 热力矩阵形状判定。
 *
 * 三个数组缺一不可；`values` 的行列数是否对齐由面板自行裁剪，
 * 这里只认「有这三个数组」这一层形状。
 */
export function isMatrixData(raw: unknown): raw is ReChartMatrixData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartMatrixData;
  return Array.isArray(d.rows) && Array.isArray(d.columns) && Array.isArray(d.values);
}

/**
 * 动态竞速条形形状判定。
 *
 * 要求 `items` 非空数组 + `frames` 为数组，且每帧都要有 `values` 对象；
 * 帧内数值是否覆盖全部条目由面板按 0 补齐，这里只认「有多帧快照」这一层形状。
 */
export function isRaceData(raw: unknown): raw is ReChartRaceData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartRaceData;
  return (
    Array.isArray(d.items) &&
    d.items.length > 0 &&
    Array.isArray(d.frames) &&
    d.frames.every((frame) => !!frame && typeof frame === "object" && !!frame.values && typeof frame.values === "object")
  );
}

/**
 * 矩形树图形状判定。
 *
 * 只认根层 `nodes` 数组，且每个节点至少要有 `key` 与 `label`；
 * 数值是否由 children 累加、面积怎么切由面板负责，这里只校验顶层形状。
 */
export function isTreemapData(raw: unknown): raw is ReChartTreemapData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartTreemapData;
  return (
    Array.isArray(d.nodes) &&
    d.nodes.length > 0 &&
    d.nodes.every((n) => !!n && typeof n === "object" && typeof n.key === "string" && typeof n.label === "string")
  );
}

/**
 * 立体柱图形状判定。
 *
 * 要求 `columns` / `rows` / `metrics` 三个数组都存在且至少一个口径；
 * 每个口径的 `values` 必须也是数组，行列是否对齐由面板按 0 补齐，
 * 这里只认「有轴、有口径」这一层形状。
 */
export function isIsometricData(raw: unknown): raw is ReChartIsometricData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartIsometricData;
  return (
    Array.isArray(d.columns) &&
    Array.isArray(d.rows) &&
    Array.isArray(d.metrics) &&
    d.metrics.length > 0 &&
    d.metrics.every((metric) => !!metric && typeof metric === "object" && Array.isArray(metric.values))
  );
}

/**
 * 小型多指标形状判定。
 *
 * 要求 `labels` 与 `series` 都是数组、至少一行指标，且每行 `values` 也是数组；
 * 数值长度与 labels 是否一致由面板按较短者裁剪，这里只认「有刻度、有指标行」。
 */
export function isMultiplesData(raw: unknown): raw is ReChartMultiplesData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartMultiplesData;
  return (
    Array.isArray(d.labels) &&
    d.labels.length > 0 &&
    Array.isArray(d.series) &&
    d.series.length > 0 &&
    d.series.every((s) => !!s && typeof s === "object" && Array.isArray((s as { values?: unknown }).values))
  );
}

/**
 * 集成生态形状判定。
 *
 * 与 {@link isOrbitData} 同口径：要求 `center` 为对象且 `rings` 为数组；
 * 环内条目由面板按顺序落位，环数超过两圈时只取前两圈（内圈 + 外圈），
 * 这里只认「有中心、有环」这一层形状。
 */
export function isIntegrationsData(raw: unknown): raw is ReChartIntegrationsData {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as ReChartIntegrationsData;
  return !!d.center && typeof d.center === "object" && Array.isArray(d.rings);
}

/* ==================== 配色 ==================== */

/** 优先显式 color，其次 koi 分类令牌；未知类别按 key 稳定选色。 */
export function sliceColor(slice: ContextSlice): string {
  if (slice.color) return slice.color;
  const tokens: Record<string, string> = {
    prompt: "prompt", tool: "tool", file: "file", image: "file",
    turn: "history", history: "history", memory: "memory", skill: "skill",
    result: "result", free: "free", other: "skill",
  };
  if (slice.kind && tokens[slice.kind]) return `var(--chart-context-${tokens[slice.kind]})`;
  let hash = 0;
  for (const ch of slice.key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const fallback = ['prompt', 'tool', 'memory', 'file', 'result', 'history'];
  return `var(--chart-context-${fallback[hash % fallback.length]})`;
}

/** 类别中文文案（图例用） */
export function sliceKindLabel(kind?: ContextSliceKind): string {
  if (!kind || kind === "other") return "其他";
  const map: Record<Exclude<ContextSliceKind, "other">, string> = {
    file: "文件",
    image: "图片",
    tool: "工具调用",
    turn: "历史轮次",
    prompt: "提示词",
    free: "剩余空间",
    memory: "记忆",
    skill: "技能",
    history: "会话内容",
    result: "工具结果",
  };
  return map[kind];
}

/* ==================== 归一 ==================== */

/**
 * 补齐「剩余空间」切片：`total - used` 为正且明细里没有 `kind === "free"` 时自动追加，
 * 使面积图 / 点阵图的总和恒等于窗口总量（两种画法才能对得上）。
 */
export function normalizeContextWindow(data: ReChartContextData): ReChartContextData {
  const free = data.total - data.used;
  const hasFree = data.slices.some((s) => s.kind === "free");
  if (free <= 0 || hasFree) return data;
  return {
    ...data,
    slices: [
      ...data.slices,
      { key: "__free__", label: "剩余空间", tokens: free, kind: "free" },
    ],
  };
}

/** token 数可读化：12800 → 12.8K，1000000 → 1M */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${trimZero(n / 1_000_000)}M`;
  if (abs >= 1_000) return `${trimZero(n / 1_000)}K`;
  return String(Math.round(n));
}

function trimZero(v: number): string {
  return v.toFixed(1).replace(/\.0$/, "");
}

/* ==================== 面积图（treemap）布局 ==================== */

/** treemap 单元格：坐标单位为 px */
export interface TreemapRect {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  slice: ContextSlice;
}

/**
 * 交替方向的 slice & dice treemap。
 *
 * 自实现而非引 d3-hierarchy：本图只有「一层平铺 + 按占比切矩形」一个需求，
 * 引依赖反而要为几十行布局买单。做法是每次把当前矩形按累计占比对半分，
 * 宽矩形竖切、高矩形横切，递归到只剩一个切片时落位。
 *
 * 调用前须先把 slices 按 tokens 降序排好，视觉上大块的才会在左上角。
 */
export function layoutTreemap(
  slices: ContextSlice[],
  width: number,
  height: number,
): TreemapRect[] {
  const out: TreemapRect[] = [];
  const usable = slices.filter((s) => s.tokens > 0);
  if (!usable.length || width <= 0 || height <= 0) return out;
  place(usable, 0, 0, width, height, width >= height, out);
  return out;
}

function place(
  items: ContextSlice[],
  x: number,
  y: number,
  w: number,
  h: number,
  splitVertical: boolean,
  out: TreemapRect[],
): void {
  if (!items.length) return;
  if (items.length === 1 || w <= 0 || h <= 0) {
    const it = items[0];
    if (it) out.push({ key: it.key, x, y, w, h, slice: it });
    return;
  }

  const total = items.reduce((acc, s) => acc + s.tokens, 0);
  if (total <= 0) return;

  // 取最小 k 使前 k 项累计占比 >= 1/2（至少 1 项，且给后半留至少 1 项）
  const half = total / 2;
  let acc = 0;
  let k = 1;
  for (let i = 0; i < items.length - 1; i++) {
    acc += items[i].tokens;
    k = i + 1;
    if (acc >= half) break;
  }
  const firstShare = acc / total;
  const head = items.slice(0, k);
  const tail = items.slice(k);

  if (splitVertical) {
    const cut = w * firstShare;
    place(head, x, y, cut, h, !splitVertical, out);
    place(tail, x + cut, y, w - cut, h, !splitVertical, out);
  } else {
    const cut = h * firstShare;
    place(head, x, y, w, cut, !splitVertical, out);
    place(tail, x, y + cut, w, h - cut, !splitVertical, out);
  }
}

/* ==================== 矩形树图（通用，按数值分配面积） ==================== */

/** 通用树图单元格：坐标单位为 px */
export interface TreemapCell {
  key: string;
  value: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 按数值分配面积的 slice & dice 布局（大块在左上）。
 *
 * 与 {@link layoutTreemap} 同一套切分逻辑（按累计半数切分、宽矩形竖切、高矩形横切），
 * 区别只在这里用「任意 key + 数值」而不是上下文切片，供 type="treemap" 复用。
 * 传入前按 value 降序排好，最大的块才会落在左上角。
 */
export function layoutTreemapCells(
  items: { key: string; value: number }[],
  width: number,
  height: number,
): TreemapCell[] {
  const out: TreemapCell[] = [];
  const usable = items.filter((it) => it.value > 0);
  if (!usable.length || width <= 0 || height <= 0) return out;
  splitCells(usable, 0, 0, width, height, width >= height, out);
  return out;
}

function splitCells(
  items: { key: string; value: number }[],
  x: number,
  y: number,
  w: number,
  h: number,
  splitVertical: boolean,
  out: TreemapCell[],
): void {
  if (!items.length) return;
  if (items.length === 1 || w <= 0 || h <= 0) {
    const it = items[0];
    if (it) out.push({ key: it.key, value: it.value, x, y, w, h });
    return;
  }
  const total = items.reduce((acc, s) => acc + s.value, 0);
  if (total <= 0) return;
  const half = total / 2;
  let acc = 0;
  let k = 1;
  for (let i = 0; i < items.length - 1; i++) {
    acc += items[i].value;
    k = i + 1;
    if (acc >= half) break;
  }
  const firstShare = acc / total;
  const head = items.slice(0, k);
  const tail = items.slice(k);
  if (splitVertical) {
    const cut = w * firstShare;
    splitCells(head, x, y, cut, h, !splitVertical, out);
    splitCells(tail, x + cut, y, w - cut, h, !splitVertical, out);
  } else {
    const cut = h * firstShare;
    splitCells(head, x, y, w, cut, !splitVertical, out);
    splitCells(tail, x, y + cut, w, h - cut, !splitVertical, out);
  }
}

/* ==================== 点阵图分配 ==================== */

/**
 * 把 `count` 个格子按占比分给各切片（返回长度 count 的切片下标数组）。
 *
 * 用「格子中心落在哪个累计区间」判定，而不是逐个四舍五入，
 * 这样格子总数固定、且不会出现某切片被舍成 0 格。
 */
export function assignDots(slices: ContextSlice[], total: number, count: number): number[] {
  const cumulative: number[] = [];
  let acc = 0;
  slices.forEach((s) => {
    acc += Math.max(0, s.tokens);
    cumulative.push(acc);
  });
  const step = total / count;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const pos = (i + 0.5) * step;
    let idx = cumulative.findIndex((c) => pos <= c);
    if (idx === -1) idx = cumulative.length - 1;
    out.push(idx);
  }
  return out;
}
