/**
 * 数据库管理页的展示文案与树 key 拼装。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：树节点 key、分类中文名、
 * 页签标题、数据源展示名。全部只依赖入参（其中分类名读接口层导出的
 * {@code DB_OBJECT_CATEGORIES} 常量表），不碰页面状态。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import type { DbObjectCategory } from "../api/dbManageApi";
import { DB_OBJECT_CATEGORIES } from "../api/dbManageApi";
import type { DbStatementResult } from "../api/dbQueryApi";
import type { DataSourceInfo } from "../api";
import type { Tab } from "../types/dbmTab";

/** 分类节点的树 key */
export function objectNodeKey(db: string, category: DbObjectCategory): string {
  return `obj:${db}:${category}`;
}

/** 类别中文名 */
export function categoryLabel(category: DbObjectCategory): string {
  return DB_OBJECT_CATEGORIES.find(c => c.value === category)?.label ?? category;
}

/**
 * 表节点 key
 * @param db 库名
 * @param table 表名
 */
export function tableNodeKey(db: string, table: string): string {
  return db + "." + table;
}

/**
 * 备注编辑器的定位键。
 *
 * @param db         库名
 * @param tableName  表名
 * @param columnName 列名
 */
export function remarkKey(db: string, tableName: string, columnName: string): string {
  return `${db}.${tableName}.${columnName}`;
}

/**
 * 表头文案。
 *
 * <p>v2 起表头**恒显示字段名**：注释与类型不再抢占字段名的位置，
 * 而是各自作为下面的补充行（见模板里的 {@code dbm-header-sub}）。
 * 这里保留函数是为了让「显示名」只有一个来源（列宽弹窗 / 列设置 / 导出都用它）。</p>
 *
 * @param col 列名
 */
export function headerLabel(col: string): string {
  return col;
}

/**
 * 结果集页签文案：既标第几条，也标这条是查询还是更新。
 *
 * <p>只写「第 3 条」不够 —— 用户看到第 3 条是空的，得知道那是因为它是
 * `UPDATE` 而不是「查询没查到东西」。</p>
 *
 * @param r 结果集
 * @param i 下标
 * @returns 页签文案
 */
export function resultSetLabel(r: DbStatementResult, i: number): string {
  if (r.columns !== undefined) {
    return `第 ${i + 1} 条 · 查询 · ${r.rowCount ?? 0} 行`;
  }
  if (r.affectedRows !== undefined) {
    return `第 ${i + 1} 条 · 更新 · 影响 ${r.affectedRows} 行`;
  }
  if (r.message) {
    return `第 ${i + 1} 条 · 失败`;
  }
  return `第 ${i + 1} 条 · 无结果`;
}

/** 树/下拉的展示名：文件库兜底出的空串库位显示「默认库」（值仍传 ""，链路不变） */
export function dbLabel(db: string) {
  return db || "默认库";
}

/**
 * 页签标题：带库名前缀，避免同名表页签看不出区别
 * @param tableName 表名
 * @param database 所属库
 */
export function tabTitle(tableName: string, database: string) {
  return database ? `${database}.${tableName}` : tableName;
}

/**
 * 页签内显示的 库.表 全名
 * @param tab 当前页签
 */
export function qualified(tab: Tab) {
  return tabTitle(tab.tableName || "", tab.database || "");
}

/** 数据源展示名 */
export function dsLabel(ds: DataSourceInfo | undefined | null): string {
  if (!ds) return "未选择";
  return ds.id === 0 || ds.type === "master" ? ds.name || "默认主数据源" : ds.name || `数据源 #${ds.id}`;
}
