/** 候选条目 */
export interface ReQuickPickItem {
  /** 唯一标识；不传时按 index 兜底 */
  id?: string;
  /** 主文案 */
  label: string;
  /** 次文案（条目标题右侧灰色说明） */
  description?: string;
  /** 条目右侧补充信息（如提交数、分支状态） */
  detail?: string;
  /** 左侧图标（ReIcon 名称） */
  icon?: string;
  /** 快捷键 / 后缀提示 */
  shortcut?: string;
  /** 是否禁用（可显示但不可选） */
  disabled?: boolean;
  /** 是否高亮（当前生效项，左侧显示对勾） */
  active?: boolean;
  /** 归属分组 id；不传时落在默认分组 */
  group?: string;
  /** 是否隐藏 */
  visible?: boolean;
  /** 行尾显示「…」更多操作（emit `more` 事件，不触发 select、不关闭浮层） */
  moreable?: boolean;
  /** 业务数据：选中时原样回传给 select 事件 */
  data?: unknown;
}

/** 分组（渲染为不可点的段标题，可带计数） */
export interface ReQuickPickGroup {
  /** 分组 id */
  id: string;
  /** 分组标题 */
  label: string;
  /** 右侧计数（不传则不显示） */
  count?: number;
  /**
   * 可折叠：标题行变成按钮，点一下收起/展开该组（默认收起，与 Winc 的分支面板一致）。
   *
   * <p>折叠状态是组件内部 UI 状态，不通过事件外抛 —— 数据集变化时保持用户在
   * 本次打开里的展开选择。</p>
   */
  collapsible?: boolean;
  /** 是否显示 */
  visible?: boolean;
}

/** 底部操作行的一项 */
export interface ReQuickPickAction {
  /** 唯一标识 */
  id: string;
  /** 文案 */
  label: string;
  /** 左侧图标（ReIcon 名称） */
  icon?: string;
  /** 右侧灰色说明 */
  description?: string;
  /** 是否禁用 */
  disabled?: boolean;
}
