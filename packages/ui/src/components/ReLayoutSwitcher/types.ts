/** 视图切换胶囊的一项 */
export interface ReLayoutSwitcherItem {
  /** 唯一标识 */
  id: string;
  /** 图标名（ReIcon） */
  icon: string;
  /** 原生悬停提示 */
  title?: string;
  /** 角标：true=蓝点，数字=数字角标，字符串=文本角标 */
  badge?: boolean | string | number;
}
