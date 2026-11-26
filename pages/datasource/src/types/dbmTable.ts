/**
 * 数据库管理页的表格、表设计、查询历史与结构同步模型。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯类型：全部只描述数据形状，
 * 不含运行时状态与行为。搬出来后页面与后续拆分出的组合式函数可以共用同一份
 * 声明，避免同一形状在多个文件里各写一遍。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import type { DesignColumnRow } from "../components/console/designColumnModel";
import type { DbStructureDiffItem } from "../api/manageConsoles";

/** 本地表格列定义（ReTable 的列结构） */
export type Column = { prop: string; label: string; width?: number; minWidth?: number; showOverflowTooltip?: boolean; slot?: string; fixed?: boolean | "left" | "right"; sortable?: boolean | "custom"; formatter?: (row: any) => string; headerSlot?: string; headerFitLines?: () => string[] };

export interface ColumnPref {
  hidden?: string[];
  pinned?: string[];
}

/**
 * 「列属性」弹窗的入参形状。
 *
 * <p>刻意用结构化窄类型而不是让 {@link DesignRow} `extends DbColumnInfo` ——
 * 两者对 `size` 的声明不一致（网格用 `number | null` 表示「无长度」，
 * 接口用 `number`），`extends` 会直接报 TS2430。
 * 这里只列弹窗真正要读的字段，于是 `DbColumnInfo`（接口层返回）与
 * `DesignRow`（网格行）都能满足同一个签名。</p>
 */
export interface ColumnAttrSource {
  name: string;
  type?: string;
  default?: string;
  remark?: string;
  nullable?: boolean;
  baseType?: string;
  unsigned?: boolean;
  zerofill?: boolean;
  autoIncrement?: boolean;
  charset?: string;
  collation?: string;
  enumValues?: string[];
  scale?: number | null;
}

/**
 * 设计行：包含原始值快照用于脏检测。
 *
 * <p>字段与共享列网格模型 {@link DesignColumnRow} **同名同义**（primaryKey / size / scale
 * / enumText …），因此行对象可以直接喂给 `DesignColumnGrid`，不需要再映射一层 ——
 * 这也是「改一处两处同时生效」的前提。额外字段（originalName / origin / 无符号 / 字符集
 * 等）只服务于本视图的脏检测与列属性弹窗，网格不展示但会原样带回去。</p>
 */
export interface DesignRow extends DesignColumnRow {
  originalName: string;
  default?: string;
  remark?: string;
  baseType?: string;
  unsigned?: boolean;
  zerofill?: boolean;
  charset?: string;
  collation?: string;
  /** 枚举取值（列属性弹窗回填用；网格里展示的是 {@link DesignColumnRow.enumText} 文本） */
  enumValues?: string[];
  origin: { name: string; type: string; size: number | null; nullable: boolean; defaultValue: string; comment: string };
}

export interface FindMatch {
  rowIndex: number;
  column: string;
  row: Record<string, any>;
}

/**
 * 一次单元格编辑的撤销记录。
 *
 * <p>{@code before/after} 存的是**库值**（不是编辑器字符串），撤销时原样写回；
 * {@code tabId} 用来把撤销栈按页签隔离，切页签后旧记录不再参与。</p>
 */
export interface CellEditRecord {
  tabId: string;
  row: Record<string, any>;
  column: string;
  before: unknown;
  after: unknown;
}

/**
 * 数据网格 ReTable 暴露出来的列宽接口。
 *
 * <p>刻意不写 {@code InstanceType<typeof ReTable>}：宽度这件事归 ReTable 管
 * （存档键、按表分键、拖拽落盘都在它里面），这里只声明「我要用哪几个方法」，
 * 组件加别的方法不影响这里，少一个方法则编译期就报错。</p>
 */
export interface DataGridWidthApi {
  setColumnWidth(prop: string, width: number): void;
  setColumnWidths(widths: Record<string, number>): void;
  getColumnWidths(): Record<string, number>;
  resetColumnWidths(): void;
  autoFitColumns(propsList?: string[]): Record<string, number>;
  /** 表头内容行数变了（注释 / 类型补充行开关）之后重量表头高度 */
  recalculate(): void;
}

export interface QueryHistoryItem {
  /** 执行时刻 HH:MM:SS */
  at: string;
  sql: string;
  /** 结果摘要（行数 / 影响行数 / 失败原因） */
  summary: string;
}

export interface SqlTemplateItem {
  /** 模板名（用户起的，唯一键；同名覆盖） */
  name: string;
  /** 模板 SQL 原文 */
  sql: string;
  /** 保存时刻 */
  at: string;
}

/** 结构同步差异行：在服务端 DiffItem 之上加勾选标记与来源 kind */
export interface SyncDiffRow extends DbStructureDiffItem {
  checked: boolean;
  originalKind: string;
}

/** 结构同步日志行 */
export interface StructureSyncLine {
  no: string;
  sql: string;
  msg?: string;
  ok?: boolean;
  affected?: number;
  error?: string;
}
