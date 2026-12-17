import type { Component } from "vue";

/** 菜单项定义 */
export interface ReContextMenuItem {
  /** 显示文本（分隔线条目可省略） */
  label?: string;
  /** 完整说明，显示为原生悬停提示。 */
  title?: string;
  /**
   * 图标。
   *
   * <p>两种写法都支持：字符串按 {@code ReIcon} 的图标名解析（推荐，可被图标集统一换皮），
   * 组件则原样渲染 —— 宿主手里已经有 Element Plus 图标组件、不想再记一遍图标名时用它。</p>
   */
  icon?: string | Component;
  /**
   * 次行说明（灰字，渲染在 label 下方）。
   *
   * <p>给「主名 + 后缀」这类两行条目用（页签的文件名 / 所在目录、命令的所属分组）；
   * 单行菜单不要用它，否则每条都会变成双行、菜单高度翻倍。</p>
   */
  description?: string;
  /** 命令标识，点击时通过 select 事件发出 */
  command?: string;
  /** 是否危险操作（红色文字） */
  danger?: boolean;
  /** 是否为警告操作（强调色提示，不代表危险删除） */
  warning?: boolean;
  /** 是否禁用（灰显、点了没反应）；禁用项无 command 时也不会触发 select */
  disabled?: boolean;
  /** 灰显但保留点击，让业务处理器说明受限原因。 */
  muted?: boolean;
  /** 是否显示（false 则隐藏） */
  visible?: boolean;
  /** 是否渲染为分隔线 */
  separator?: boolean;
  /** 子菜单（存在则渲染为分组节点，hover 展开） */
  children?: ReContextMenuItem[];
  /**
   * 右侧说明文字（灰色、贴右、不参与点击）。
   *
   * <p>用来解释这一项的作用域或当前值，例如「固定在左侧」「当前：users 表」。
   * 需要「点击后才生效的提示」请别放这里 —— 说明文字不可点。</p>
   */
  hint?: string;
  /** 右侧快捷键提示，例如 Ctrl+C */
  shortcut?: string;
  /**
   * 勾选态。
   *
   * <p><b>只有布尔值才会渲染左侧勾选列</b>（false 也渲染，占位但不显示 ✓）：
   * 同一分组里的开关项必须都写 `checked`，才能保证文字左边缘对齐；
   * 不参与勾选的项（{@code undefined}）不占这一列。</p>
   */
  checked?: boolean;
  /**
   * 单选组名：同一层级里 `radio` 相同的条目互斥，本条选中时其它条目自动取消勾选。
   *
   * <p>只影响<strong>本组件的视觉勾选列</strong>（配合 {@code checked} 一起用）：
   * 点击仍只发 {@code select}，数据互斥由业务在处理器里按组名收敛 —— 组件不代改
   * 传入的 items（与 ReDialog layout="settings" 的「宿主维护数据」口径一致）。</p>
   *
   * <p>渲染语义：radio 项的勾选列画圆点而不是对勾（与 checkbox 的 ✓ 区分），
   * 无障碍角色相应用 {@code menuitemradio}。</p>
   */
  radio?: string;
  /**
   * 快捷编号：在标签左侧渲染一个数字徽标，用于快速访问（如「最近打开」列表的 1–9）。
   *
   * <p>只影响渲染，键盘快捷键由业务自己接（组件不消费 1–9 键，避免与业务列表的
   * 快捷键处理器抢）。同 {@link shortcut} 的区别：shortcut 是右侧 kbd 提示
   * （Ctrl+C 这类），number 是左侧的数字徽标。</p>
   */
  number?: number;
  /**
   * 分组小标题（渲染为不可点的灰字行）。
   *
   * <p>与 {@link note} 的区别：{@code group} 是「下面这几项属于哪一组」的标题，
   * 出现在组首；{@code note} 是补充说明，出现在组尾或孤立成行。</p>
   */
  group?: string;
  /** 纯说明行（不可点、不响应悬停），用来解释紧邻的那组菜单项 */
  note?: string;
  /**
   * 卡片网格分组名。
   *
   * <p>相邻且 {@code cardGroup} 相同的条目渲染成 2 列卡片网格（不是普通菜单行）：
   * 图标在上、文字在下，适合动作少而重的场景（如进程右键的「属性 / 重启 / 挂起 / 恢复」）。
   * 同组条目必须相邻，否则按出现顺序各自成网格；卡片仍走同一套 {@code command} /
   * {@code disabled} / {@code danger} 与键盘导航，交互与普通菜单项完全一致。</p>
   */
  cardGroup?: string;
}
