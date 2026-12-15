import type { ReLayoutToken, ReLayoutTokenKind } from "./highlight";

export type { ReLayoutToken, ReLayoutTokenKind };

/** 选区（锚点到焦点） */
export interface ReLayoutCodeSelection {
  anchorLine: number;
  anchorColumn: number;
  focusLine: number;
  focusColumn: number;
}

/** 代码区一行（含可选语法分段；不传 segments 时组件按 language 自动分词） */
export interface ReLayoutCodeLine {
  /** 行文本 */
  text: string;
  /** 语法分段：[文本, 语义]，语义见 ReLayoutTokenKind */
  segments?: ReLayoutToken[];
}

/** 缩略图里的一行：由分段逐词元投影得到，不再按整行估算 */
export interface ReLayoutMapLine {
  /** 行首缩进占缩略图宽度的比例（0–1） */
  indent: number;
  /** 该行每个词元的占比与语义（顺序与原文一致） */
  tokens: { width: number; kind: ReLayoutTokenKind }[];
}

/**
 * 高亮提供者（插件）：宿主注入的词法/高亮实现，组件不内置规则。
 * 返回每行分段；带状态的提供者负责跨行延续（块注释等）。
 */
export interface ReLayoutHighlightProvider {
  /** 按语言切分整段文本（逐行分段） */
  tokenizeLines(texts: string[], language?: string): ReLayoutToken[][];
  /** 异步切分（可选）：宿主用真高亮库（highlight.js 等）时走这条；结果回来前用同步结果兜底 */
  tokenizeLinesAsync?(texts: string[], language?: string): Promise<ReLayoutToken[][]>;
}
