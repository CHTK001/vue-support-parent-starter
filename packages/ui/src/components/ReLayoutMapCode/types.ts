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
