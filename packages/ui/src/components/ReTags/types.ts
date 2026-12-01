/** ReTags 叠放布局中的图标标签。 */
export interface ReTagsIconItem {
  /** 唯一标识。 */
  name: string;
  /** 读屏名称及默认悬浮提示。 */
  label: string;
  /** 自定义悬浮说明。 */
  title?: string;
  /** ReIcon 支持的图标名；品牌图标可通过 icon 插槽提供。 */
  icon?: string;
  /** 激活项显示成功色底色、边框与勾选标记；disabled 优先。 */
  active?: boolean;
  /** 不可用项降色显示，仍可聚焦读取状态提示。 */
  disabled?: boolean;
}

/** 叠放图标容器的形状。 */
export type ReTagsShape = "rounded" | "circle";

/** auto 会结合视口及滚动、裁切容器选择展开方向。 */
export type ReTagsExpandDirection = "auto" | "right" | "left" | "up" | "down";
