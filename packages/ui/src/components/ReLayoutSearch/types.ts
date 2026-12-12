/** 全局搜索结果中的一行匹配 */
export interface ReLayoutSearchMatch {
  /** 匹配行号（1 起） */
  line: number;
  /** 行文本（展示时对子串做高亮） */
  text: string;
  /** 子串在行内的起始下标（0 起），不传则按 query 查找 */
  start?: number;
  /** 子串长度，不传则按 query 长度 */
  length?: number;
}

/** 全局搜索的一个文件分组 */
export interface ReLayoutSearchFile {
  /** 文件唯一标识 */
  id: string;
  /** 文件名（分组标题） */
  label: string;
  /** 文件图标（ReIcon name） */
  icon?: string;
  /** 该文件的匹配行 */
  matches: ReLayoutSearchMatch[];
}
