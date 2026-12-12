/** 代码区一行（含可选语法分段） */
export interface ReLayoutCodeLine {
  /** 行文本 */
  text: string;
  /** 语法分段：[文本, 语义]，语义为 keyword/function/builtin/string/number/comment/decorator/property/text */
  segments?: [string, string][];
}

/** 缩略图里的一行：用色带宽高/透明度表达缩进与内容，不逐字渲染 */
export interface ReLayoutMapLine {
  /** 该行色带占缩略图宽度的比例（0–1） */
  width: number;
  /** 色带透明度（0–1），空行更淡 */
  alpha: number;
  /** 色带颜色语义：text/keyword/function/builtin/string/number/comment */
  kind?: string;
}
