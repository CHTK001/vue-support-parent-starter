/** 资源管理器节点 */
export interface ReLayoutTreeNode {
  /** 唯一标识（展开/选中都按它） */
  id: string;
  /** 显示文本 */
  label: string;
  /**
   * 节点类型，决定图标与颜色：
   * `root` 工作区根、`folder` 目录、`file` 普通文件、`java`/`xml`/`md`/`properties` 按扩展名着色。
   */
  kind?: "root" | "folder" | "file" | "java" | "xml" | "md" | "properties" | "json" | "yml" | "package";
  /** Git 状态标记：M 修改 / A 新增 / U 未跟踪 / D 删除 */
  status?: "M" | "A" | "U" | "D";
  /** 文件相对路径；目录节点可省略 */
  path?: string;
  /** 子节点 */
  children?: ReLayoutTreeNode[];
  /** 是否禁用（灰显不可点） */
  disabled?: boolean;
  /** 业务附加数据（选中时原样回传） */
  data?: unknown;
}
