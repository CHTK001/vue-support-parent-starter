/**
 * ReRailColumns 的栏目描述。
 *
 * <p>一个栏目 = 一个插槽（`#col-<key>`）+ 一条与右邻栏之间的拖拽手柄；
 * 宽度、最小/最大值与持久化键都在这里声明，页面只负责往插槽里放内容。</p>
 */
export interface ReRailColumn {
  /** 栏目标识；同时决定插槽名 `#col-<key>` 与默认持久化键后缀 */
  key: string;
  /** 默认宽度（px）；`flex` 栏目忽略。传了 `resizable: false` 时它变成固定宽度 */
  width?: number;
  /** 最小宽度（px），默认 180 */
  min?: number;
  /** 最大宽度（px），默认 640 */
  max?: number;
  /** 吃掉剩余宽度的栏目（同一容器最多一个）；与 `width` 互斥 */
  flex?: boolean;
  /** 不参与渲染（页面按业务状态动态隐藏） */
  hidden?: boolean;
  /** 视口宽度小于该值时自动隐藏（如次要的右栏） */
  hideBelow?: number;
  /** 是否允许拖拽；`false` 时按 `width` 固定（如折叠成 44px 的主机栏） */
  resizable?: boolean;
  /** 手柄的无障碍名称 / 悬浮提示 */
  label?: string;
}
