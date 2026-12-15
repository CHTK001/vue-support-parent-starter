/**
 * 数据库管理页的菜单定义。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的零状态声明：网格行菜单基表（表/视图两套）
 * 与连接树各节点的菜单项。全部只由入参决定，动作仍在页面的 {@code onTreeMenuSelect}
 * 等处理器里执行 —— 菜单只负责「有哪些项、叫什么、能不能点」。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { CopyDocument, Delete, EditPen, RefreshRight } from "@element-plus/icons-vue";
import type { ReContextMenuItem } from "@repo/ui/re-context-menu";
import type { ReTableContextMenuItem } from "@repo/ui/re-table";
import type { DbTableClipboard } from "../types/dbmTab";

/** 网格右键菜单（Navicat 风格：行操作 + 复制为 SQL + 表操作，替代操作列；icon 传组件） */
export const GRID_MENU_TABLE: ReTableContextMenuItem[] = [
  { key: "edit", label: "编辑该行", icon: EditPen },
  { key: "duplicate", label: "复制该行（插入副本）", icon: CopyDocument },
  { key: "copy-insert", label: "复制为 INSERT 语句", icon: CopyDocument },
  { key: "copy-update", label: "复制为 UPDATE 语句", icon: CopyDocument },
  { key: "copy-json", label: "复制该行 JSON", icon: CopyDocument },
  { key: "delete", label: "删除该行", icon: Delete, divided: true },
  { key: "refresh", label: "刷新", icon: RefreshRight, divided: true },
  { key: "truncate", label: "清空表", icon: Delete, divided: true },
  { key: "drop", label: "删除表", icon: Delete },
];

/**
 * 视图的网格右键菜单。
 *
 * <p>视图只读性实测（MariaDB，jdbc_acc，2026-10-12）：简单视图可 UPDATE/DELETE/INSERT，
 * SELECT/SHOW CREATE/DESCRIBE 一律正常；真正会失败的是 TRUNCATE、DROP TABLE，
 * 以及跨库复制表里的那几条 CREATE TABLE 候选。所以这里只收起那几项，
 * 不把编辑/删除该行这类对简单视图能用的功能一起砍掉。</p>
 */
export const GRID_MENU_VIEW: ReTableContextMenuItem[] = [
  { key: "edit", label: "编辑该行", icon: EditPen },
  { key: "duplicate", label: "复制该行（插入副本）", icon: CopyDocument },
  { key: "copy-insert", label: "复制为 INSERT 语句", icon: CopyDocument },
  { key: "copy-update", label: "复制为 UPDATE 语句", icon: CopyDocument },
  { key: "copy-select", label: "复制为 SELECT 语句", icon: CopyDocument },
  { key: "copy-json", label: "复制该行 JSON", icon: CopyDocument },
  { key: "delete", label: "删除该行", icon: Delete, divided: true },
  { key: "refresh", label: "刷新", icon: RefreshRight, divided: true },
  { key: "drop", label: "删除视图", icon: Delete },
];

/**
 * 表 / 视图节点菜单。
 *
 * <p>视图与表共用一套菜单，但能做的操作不同：视图不能重命名、不能清空、不能复制表、
 * 也不能用 DROP TABLE 删，所以这几项按 isView 收起 —— 露出来只会是必然失败的入口。</p>
 *
 * @param tableName 对象名（仅用于回显，动作在页面的 onTreeMenuSelect 里从上下文取）
 * @param database 库名
 * @param isView 是否视图节点
 * @param readOnly 是否只读数据源（本地表格文件）：只留打开/查询/复制表名/导出/刷新
 */
export function buildTableMenuItems(tableName: string, database: string, isView: boolean, readOnly = false): ReContextMenuItem[] {
  if (readOnly) {
    return [
      { label: "打开表", icon: "Grid", command: "table:open" },
      { label: "查询数据", icon: "EditPen", command: "table:query" },
      { label: "复制表名", icon: "CopyDocument", command: "table:copy-name" },
      { separator: true },
      { label: "导出数据（CSV 只读）", icon: "Download", command: "table:export" },
      {
        label: "刷新",
        icon: "Refresh",
        hint: database || "",
        command: "table:refresh",
      },
    ];
  }
  const items: ReContextMenuItem[] = [
    { label: "打开表", icon: "Grid", command: "table:open" },
    { label: "设计表", icon: "Edit", command: "table:design" },
    { label: "查询数据", icon: "EditPen", command: "table:query" },
    { label: "查看建表语句", icon: "Document", command: "table:ddl" },
    { separator: true },
    { label: "重命名表", icon: "EditPen", command: "table:rename" },
  ];
  if (!isView) {
    items.push({
      label: "复制",
      icon: "CopyDocument",
      children: [
        { label: "只复制表结构", command: "copy:structure" },
        { label: "复制表结构和数据", command: "copy:data" },
      ],
    });
  }
  items.push(
    { label: "复制表名", icon: "CopyDocument", command: "table:copy-name" },
    { separator: true },
    { label: "导入数据", icon: "Upload", command: "table:import" },
    { label: "导出数据", icon: "Download", command: "table:export" },
    {
      label: "刷新",
      icon: "Refresh",
      hint: database || "",
      command: "table:refresh",
    },
    { separator: true },
  );
  if (isView) {
    items.push({ label: "删除视图", icon: "Delete", danger: true, command: "table:drop-view" });
  } else {
    items.push(
      { label: "清空表", icon: "Delete", danger: true, command: "table:truncate" },
      { label: "删除表", icon: "Delete", danger: true, command: "table:drop" },
    );
  }
  return items;
}

/**
 * 库节点菜单。
 *
 * @param database 库名
 * @param clipboard 当前的表剪贴板（决定「粘贴表」是否可用与提示文案）
 * @param readOnly 是否只读数据源（本地表格文件）：只留查询/刷新/复制库名
 */
export function buildDatabaseMenuItems(database: string, clipboard: DbTableClipboard | null, readOnly = false): ReContextMenuItem[] {
  if (readOnly) {
    return [
      { label: "新建查询", icon: "EditPen", command: "db:query" },
      { label: "复制库名", icon: "CopyDocument", command: "db:copy-name" },
      { separator: true },
      { label: "刷新", icon: "Refresh", hint: database, command: "db:refresh" },
    ];
  }
  return [
    { label: "新建表", icon: "Plus", command: "db:create-table" },
    {
      label: "粘贴表",
      icon: "CopyDocument",
      hint: clipboard ? clipboard.table : "剪贴板为空",
      disabled: !clipboard,
      command: "db:paste",
    },
    { label: "导入数据到本库", icon: "Upload", command: "db:import" },
    { label: "新建查询", icon: "EditPen", command: "db:query" },
    { label: "查看文档", icon: "View", command: "db:doc" },
    { label: "ER 图（表关系）", icon: "Share", command: "db:er" },
    { label: "结构同步（与目标库比较）", icon: "Sort", command: "db:sync" },
    { label: "导出数据库文档", icon: "Document", command: "db:doc-export" },
    { label: "添加用户", icon: "User", command: "db:add-user" },
    // 用户管理入口始终显示：非 MySQL/MariaDB 内核由面板自己降级提示，避免入口时有时无
    { label: "用户管理", icon: "UserFilled", command: "db:users" },
    { label: "复制库名", icon: "CopyDocument", command: "db:copy-name" },
    { separator: true },
    { label: "刷新", icon: "Refresh", hint: database, command: "db:refresh" },
    { separator: true },
    { label: "删除数据库", icon: "Delete", danger: true, command: "db:drop" },
  ];
}

/** 数据源根节点菜单 */
export function buildRootMenuItems(readOnly = false): ReContextMenuItem[] {
  if (readOnly) {
    return [
      { label: "新建查询", icon: "EditPen", command: "root:query" },
      { separator: true },
      { label: "刷新", icon: "Refresh", command: "root:refresh" },
    ];
  }
  return [
    { label: "查看数据库文档", icon: "View", command: "root:doc" },
    { label: "新建数据库", icon: "FolderAdd", command: "root:create-db" },
    { label: "新建表", icon: "Plus", command: "root:create-table" },
    { label: "新建查询", icon: "EditPen", command: "root:query" },
    { label: "导入数据", icon: "Upload", command: "root:import" },
    { label: "导出数据", icon: "Download", command: "root:export" },
    { separator: true },
    { label: "刷新", icon: "Refresh", command: "root:refresh" },
  ];
}

/** 页签菜单 */
export function buildTabMenuItems(): ReContextMenuItem[] {
  return [
    { label: "关闭当前", icon: "Close", command: "tab:close" },
    { label: "关闭其他", icon: "CircleClose", command: "tab:close-others" },
    { separator: true },
    { label: "关闭全部", icon: "Delete", danger: true, command: "tab:close-all" },
  ];
}

/** 空白区域菜单（无上下文：只给新建与刷新） */
export function buildBlankMenuItems(readOnly = false): ReContextMenuItem[] {
  if (readOnly) {
    return [
      { label: "新建查询", icon: "EditPen", command: "blank:query" },
      { separator: true },
      { label: "刷新", icon: "Refresh", command: "blank:refresh" },
    ];
  }
  return [
    { label: "新建数据库", icon: "FolderAdd", command: "blank:create-db" },
    { label: "新建表", icon: "Plus", command: "blank:create-table" },
    { label: "新建查询", icon: "EditPen", command: "blank:query" },
    { label: "导入数据", icon: "Upload", command: "blank:import" },
    // 导入/导出成对出现在同一组：此前空白处只有「导入数据」，导出只能从工具栏进
    { label: "导出数据", icon: "Download", command: "blank:export" },
    { separator: true },
    { label: "刷新", icon: "Refresh", command: "blank:refresh" },
  ];
}
