/**
 * 列类型相关的纯数据声明。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的零状态常量：方言别名表与设计网格的
 * 扁平类型下拉项。两者都只被 {@code normalizeColumnType} 与列编辑弹窗读取，
 * 改这里不影响任何业务判定。</p>
 *
 * <p>类型全集的分组表仍在 {@code utils/columnTypes.ts}：那是「设计表」建表对话框
 * 与本页共用的一份，不在本模块重抄。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { COLUMN_TYPE_GROUPS } from "../utils/columnTypes";

/** 方言类型名 → 编辑用规范类型（H2 返回 CHARACTER VARYING 等） */
export const COLUMN_TYPE_ALIAS: Record<string, string> = {
  "CHARACTER VARYING": "VARCHAR",
  CHARACTER: "VARCHAR",
  INTEGER: "INT",
  NUMERIC: "DECIMAL",
  TIMESTAMP: "DATETIME",
  DATE: "DATETIME",
  TIME: "DATETIME",
  BOOL: "BOOLEAN",
  BIT: "BOOLEAN",
  REAL: "FLOAT",
  "DOUBLE PRECISION": "DOUBLE",
  CLOB: "TEXT",
  BINARY: "BLOB",
  VARBINARY: "BLOB",
};

/**
 * 列类型全集（扁平数组）。
 *
 * <p>刻意保持为模块加载时的快照而不是计算属性：{@code openColumnDialog} 遇到后端
 * 类型表以外的类型时会往 {@link COLUMN_TYPE_GROUPS} 里补一条「其他」，那是给分组
 * 下拉项用的，扁平项按原语义不跟着变。</p>
 */
export const columnTypeOptions: string[] = COLUMN_TYPE_GROUPS.flatMap(g => g.types);
