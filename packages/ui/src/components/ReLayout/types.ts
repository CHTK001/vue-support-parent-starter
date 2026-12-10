/**
 * ReLayout 页签模型。
 */
export interface ReLayoutTab {
  /** 页签唯一标识 */
  id: string;
  /** 页签文案 */
  label: string;
  /** 页签图标（ReIcon name） */
  icon?: string;
  /** 是否可关闭，默认 false */
  closable?: boolean;
  /** 是否有未保存改动（标题后显示圆点） */
  dirty?: boolean;
  /** 验收锚点 */
  testId?: string;
}
