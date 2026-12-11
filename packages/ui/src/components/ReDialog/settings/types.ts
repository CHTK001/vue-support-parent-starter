/** 单行控件类型；`slot` 表示只由 `#control` 插槽提供控件 */
export type ReSettingRowControl = "switch" | "select" | "text" | "number" | "slot";

/** select / 候选项 */
export interface ReSettingRowOption {
  /** 提交值 */
  value: string | number | boolean;
  /** 显示文本 */
  label: string;
  /** 是否禁用 */
  disabled?: boolean;
}

/** 一行设置数据（由 ReDialog settings 面板映射成 ReSettingRow 组件） */
export interface ReSettingRowItem {
  /** 唯一标识 */
  id: string;
  /** 标题 */
  label: string;
  /** 标题下方说明（长文案） */
  description?: string;
  /** 标题旁问号提示（短文案） */
  tip?: string;
  /** 控件类型 */
  control?: ReSettingRowControl;
  /** 控件值 */
  value?: boolean | string | number;
  /** select 候选 */
  options?: ReSettingRowOption[];
  /** text 占位 */
  placeholder?: string;
  /** text / select 是否可清除 */
  clearable?: boolean;
  /** number 最小值 */
  min?: number;
  /** number 最大值 */
  max?: number;
  /** number 步长 */
  step?: number;
  /** 控件与「恢复默认」都禁用 */
  disabled?: boolean;
  /** 是否显示「恢复默认」 */
  resettable?: boolean;
  /** 「恢复默认」文案 */
  resetText?: string;
  /** 危险操作：恢复默认标红 */
  danger?: boolean;
  /** 是否隐藏 */
  visible?: boolean;
}

/** 设置分组：右侧一屏里的一组行 */
export interface ReSettingsGroup {
  /** 分组标题 */
  title: string;
  /** 分组说明 */
  description?: string;
  /** 分组内的设置行 */
  rows: ReSettingRowItem[];
}

/** 设置分区：左侧导航的一项，右侧展示该分区的若干分组 */
export interface ReSettingsSection {
  /** 唯一标识 */
  id: string;
  /** 导航显示文本 */
  label: string;
  /** 导航图标（ReIcon name） */
  icon?: string;
  /** 导航项悬停提示 */
  title?: string;
  /** 该分区的分组 */
  groups: ReSettingsGroup[];
}
