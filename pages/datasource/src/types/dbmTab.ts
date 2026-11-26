/**
 * 数据库管理页的页签与快照模型。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯类型：页签只是一份「当前打开着什么」
 * 的描述，快照只是「最后一次看到的数据」，两者都不含运行时状态与行为。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import type { DbObjectCategory } from "../api/dbManageApi";
import type { DbTableDataResult } from "../api/manageConsoles";

/** 标签页 */
export interface Tab {
  id: string;
  /** object = 存储过程/函数/触发器/事件的定义页 */
  type: "table" | "design" | "query" | "object" | "er" | "users";
  title: string;
  tableName?: string;
  database?: string;
  sql?: string;
  /** object 页签：对象类别 */
  objectCategory?: DbObjectCategory;
  /** object 页签：对象名 */
  objectName?: string;
}

/**
 * 每个表页签最近一次取到的数据快照。
 *
 * <p>切页签、重复点同一张表**不该再问一遍后端**：数据刚刚才取过，用户要的是
 * 「回到刚才那张表」，不是「重新查一次」。以前切回来会重发 {@code /data}
 * （外加两次 {@code /columns}），大表上就是几百毫秒的转圈，而屏幕上的数据
 * 其实一秒前就在。</p>
 *
 * <p>快照随每次成功加载覆盖，所以它永远等于「这张表最后一次看到的样子」；
 * 想拿最新数据有刷新按钮，也有翻页/排序这些天然会对齐的操作。</p>
 */
export interface TabDataSnapshot {
  data: DbTableDataResult;
  /** 快照对应的排序：恢复时必须一起恢复，否则表头箭头与行内容对不上 */
  sortProp: string;
  sortOrder: "ASC" | "DESC" | "";
  /** 快照对应的筛选条件指纹：条件变了（用户改了筛选）就不能拿旧行糊弄 */
  filterSig: string;
  /** 快照落成/刷新的时间戳（ms），超时后不再还原，避免「打开表看到的是几小时前的缓存」 */
  at: number;
}

/**
 * 页面内的「表剪贴板」。
 *
 * <p>不用系统剪贴板：跨库复制要带的是「源数据源 + 库 + 表 + 是否带数据」这组
 * 上下文，系统剪贴板只能放纯文本；而且明文 HTTP 下 {@code navigator.clipboard}
 * 本身就不存在（见 {@code copyText}）。页面内的剪贴板也天然只活在这个标签页里，
 * 不会把带库表名的文本漏到别的应用。</p>
 */
export interface DbTableClipboard {
  /** 源数据源 ID */
  sourceDatasourceId: number;
  /** 源数据源名称（提示里回显） */
  sourceDatasourceName: string;
  /** 源库名 */
  database: string;
  /** 源表名 */
  table: string;
  /** 是否连同数据一起复制 */
  withData: boolean;
}
