/**
 * ReLayout 页签模型。
 */
export interface ReLayoutTab {
  /** 页签唯一标识 */
  id: string;
  /** 页签文案 */
  label: string;
  /** 页签图标（ReIcon name；与描边图标同名时自动走描边） */
  icon?: string;
  /** 是否可关闭，默认 false */
  closable?: boolean;
  /** 是否有未保存改动（标题后显示圆点） */
  dirty?: boolean;
  /** 预览页签（标题斜体，与普通页签区分） */
  preview?: boolean;
  /** 文件路径（同名页签时据此显示上级目录后缀，如 src/main） */
  path?: string;
  /** 次行副标题（模块 / 包名，Winc 的两行页签）；不传则单行 */
  subtitle?: string;
  /** 验收锚点 */
  testId?: string;
}

/** 菜单栏单个菜单项 */
export interface ReLayoutMenuItem {
  id: string;
  label: string;
  icon?: string;
  shortcut?: string;
  disabled?: boolean;
  /** 分隔线（此时忽略 label/id 以外的字段） */
  divider?: boolean;
  danger?: boolean;
}

/** 菜单栏一级菜单 */
export interface ReLayoutMenu {
  id: string;
  label: string;
  items: ReLayoutMenuItem[];
}
