/**
 * 数据库管理页的常量表。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯数据声明：默认数据源、权限/导出
 * /索引/同步/文档等枚举与标签映射、本地存储键与各类上限。全部没有运行时状态，
 * 页面与后续拆分出的组合式函数共用同一份，避免同一个上限在两处各写一遍。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import type { DataSourceInfo } from "../api";

/** 默认主数据源：后端把 datasourceId=0/null 解析为主数据源，这里把它显式作为下拉首项 */
export const DEFAULT_DATASOURCE: DataSourceInfo = { id: 0, name: "默认主数据源", type: "master" };

/** 可授予的全局权限选项 */
export const USER_GRANTS = [
  "ALL PRIVILEGES",
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "CREATE",
  "DROP",
  "ALTER",
  "INDEX",
  "REFERENCES",
] as const;

/** 导出格式 → MIME 与是否结构化（结构化格式的 scope 强制为结构） */
export const EXPORT_MIME: Record<string, string> = {
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  xml: "application/xml",
  sql: "application/sql",
};

/**
 * 每张表的列偏好（隐藏哪些、固定哪些）。
 *
 * <p>按 `库.表` 存，**不是**全局一份 —— 宽表和大宽表的可见列集完全不同，
 * 用全局一份会导致在 A 表隐藏的列到 B 表也消失，用户完全无法预期。</p>
 */
export const COLUMN_PREF_KEY = "dbm-column-pref";

/**
 * 宽表阈值：可见列超过该数量时，启用「全空列自动折叠」默认视图。
 *
 * <p>列数是拖拽列宽松手重排的线性因子（每一轮重建 ≈ 可见列 × 渲染行数），
 * 而全空列不承载任何信息：默认折叠既不改信息量，又能直接减少逐列重建的节点数。
 * 用户在「列显示设置」里显式保存过偏好后，一律以用户选择为准，不再自动折叠。</p>
 */
export const WIDE_TABLE_AUTO_HIDE_MIN = 16;

/**
 * 固定列上限。
 *
 * <p>vxe 的每个固定列容器都是一整套表头 + 逐行单元格的复制渲染：
 * 固定列越多，松手列宽重排时要重建的节点越多（实测固定容器与主容器同量级）。
 * 这里只对用户主动固定的列做上限保护，勾选列（选择列）仍固定在最左。</p>
 */
export const MAX_FIXED_COLUMNS = 2;

/**
 * 表结构网格高度：设计视图是整块区域，交给 ReTable 的 maxHeight 走内滚。
 *
 * <p>网格是共享的 DesignColumnGrid（内部 ReTable），自身不撑满高度；
 * 这里给一个足够大的上限，让行多时在表体内滚动而不是把工具栏顶出视口。</p>
 */
export const designGridHeight = "calc(100vh - 320px)";

/** 表结构网格的索引列表列定义 */
export const indexColumnDefs = [
  { prop: "indexName", label: "索引名", minWidth: 160 },
  { prop: "columnName", label: "列名", minWidth: 120 },
  { prop: "nonUnique", label: "非唯一", width: 90, formatter: (r: any) => (r.nonUnique ? "是" : "否") },
  { prop: "indexType", label: "类型", width: 80 },
  { prop: "seqInIndex", label: "序号", width: 80 },
  { prop: "__actions", label: "操作", width: 90, slot: "actions", fixed: "right" as const },
];

/** 外键规则码 → 动作名 */
export const FOREIGN_KEY_RULE: Record<number, string> = {
  0: "CASCADE", 1: "RESTRICT", 2: "SET NULL", 3: "NO ACTION", 4: "SET DEFAULT",
};

/** 引用动作的可选项（与后端白名单一致） */
export const FK_ACTIONS = ["CASCADE", "RESTRICT", "SET NULL", "NO ACTION"] as const;

/** ON UPDATE 可选值（后端只放行这几个） */
export const ON_UPDATE_OPTIONS = ["", "CURRENT_TIMESTAMP", "NOW()", "CURRENT_TIMESTAMP(3)", "CURRENT_TIMESTAMP(6)"];

/** 索引类型下拉项（空 = 由内核决定） */
export const indexTypeOptions = ["", "BTREE", "HASH", "RTREE"].map(v => ({
  label: v || "默认（内核决定）",
  value: v,
}));

/** BLOB 单元格预览模式 → 中文 */
export const BLOB_MODE_LABELS: Record<string, string> = {
  text: "文本",
  hex: "HEX",
  image: "图片",
};

/**
 * 是否字符类型（只有字符类型存在「空串」语义）。
 *
 * <p>DATE / DATETIME / JSON / BOOL / BLOB 的「空」只能是 NULL：把空串写进
 * DATETIME 在 MySQL 严格模式下直接报错，非严格模式会静默写成零日期。</p>
 */
export const STRING_LIKE_TYPE = /CHAR|TEXT|ENUM|SET/;

/** 撤销栈上限：只保留最近 30 次，够用且不会把旧行对象一直吊住 */
export const MAX_CELL_UNDO = 30;

/** 查询历史在 localStorage 里的键 */
export const HISTORY_KEY = "dbm-query-history";

/** 历史条数上限：再往上浏览器存储会被撑大，而 200 条已经远超日常回溯需要 */
export const HISTORY_LIMIT = 200;

/** SQL 模板在 localStorage 里的键 */
export const TPL_KEY = "dbm-sql-templates";

/** 模板条数上限：单条就是一段 SQL，100 个已远超日常需要 */
export const TPL_LIMIT = 100;

/** 执行超时在 localStorage 里的键 */
export const EXEC_TIMEOUT_KEY = "dbm-exec-timeout-sec";

/**
 * 可选超时（秒）。
 *
 * <p>刻意**不含 60s**：后端语句级超时默认正好 60s，前后端同刻竞争会让用户
 * 看到 axios 的「timeout of 60000ms exceeded」而不是后端可读的超时原因。
 * 默认 120s（> 60s）保证后端先报、错误信息可读。</p>
 */
export const execTimeoutOptions = [
  { label: "10s", value: 10 },
  { label: "30s", value: 30 },
  { label: "120s", value: 120 },
  { label: "300s", value: 300 },
  { label: "不限", value: 0 },
];

/** 可选布局。刻意只给非层级布局：树形布局在普通关系图上会抛
 *  "Tree structure not found"（G6 内部异步抛出，组件侧 try/catch 拦不住）。 */
export const ER_LAYOUT_CHOICES = [
  { value: "dagre" as const, label: "有向分层" },
  { value: "antv-dagre" as const, label: "有向分层(antv)" },
  { value: "force" as const, label: "力导向" },
  { value: "d3-force" as const, label: "D3 力导向" },
  { value: "circular" as const, label: "环形" },
  { value: "grid" as const, label: "网格" },
];

/** 差异类别 → 中文 */
export const SYNC_KIND_LABELS: Record<string, string> = {
  MISSING_TABLE: "缺表",
  MISSING_COLUMN: "缺列",
  COLUMN_MISMATCH: "列不一致",
  MISSING_INDEX: "缺索引",
  INDEX_MISMATCH: "索引不一致",
  MISSING_FOREIGN_KEY: "缺外键",
  EXTRA_TABLE: "目标多表",
  EXTRA_COLUMN: "目标多列",
};

/** 只提示、不生成脚本的类别 */
export const SYNC_EXTRA_KINDS = new Set(["EXTRA_TABLE", "EXTRA_COLUMN"]);

/** 差异按操作分组 */
export const GROUP_ACTION_ORDER = [
  { key: "modify", name: "要修改的对象", kinds: ["COLUMN_MISMATCH", "INDEX_MISMATCH"] },
  { key: "create", name: "要创建的对象", kinds: ["MISSING_TABLE", "MISSING_COLUMN", "MISSING_INDEX", "MISSING_FOREIGN_KEY"] },
  { key: "delete", name: "要删除的对象", kinds: ["EXTRA_TABLE", "EXTRA_COLUMN"] },
  { key: "none", name: "无操作", kinds: [] },
];

/** 差异按对象类型分组 */
export const GROUP_TYPE_ORDER = [
  { key: "table", name: "表", kinds: ["MISSING_TABLE", "EXTRA_TABLE"] },
  { key: "column", name: "列", kinds: ["MISSING_COLUMN", "EXTRA_COLUMN", "COLUMN_MISMATCH"] },
  { key: "index", name: "索引", kinds: ["MISSING_INDEX", "INDEX_MISMATCH"] },
  { key: "foreignKey", name: "外键", kinds: ["MISSING_FOREIGN_KEY"] },
];

/** 格式中文名（渲染器名保持英文，与后端 SPI 名一致，便于对排查） */
export const DOC_FORMAT_LABELS: Record<string, string> = {
  markdown: "Markdown（.md，纯文本）",
  html: "HTML（.html，浏览器可预览）",
  word: "Word（.docx）",
  pdf: "PDF（.pdf）",
};

/**
 * 模板样式中文名。
 *
 * <p>可选项仍以后端 {@code /document/formats} 返回的枚举名为准，这里只补显示名：
 * 以前下拉里直接显示 {@code DEFAULT / SWAGGER / AURORA / STRIPE}，用户看不出
 * 风格取向。未收录的模板回落到枚举名本身，后端新增模板不会漏渲染。</p>
 */
export const DOC_TEMPLATE_LABELS: Record<string, string> = {
  DEFAULT: "默认（简洁表格）",
  SWAGGER: "Swagger（侧栏导航）",
  AURORA: "Aurora（深色玻璃拟态）",
  STRIPE: "Stripe（开发者文档）",
  SCREW: "Screw（工业螺丝装配图，默认）",
};

/**
 * 快照最大保鲜时长。
 *
 * <p>切页签 / 重复点同一张表仍然先用快照做纯本地还原（不转圈、不重查），
 * 但快照不能永远充当「后台最新数据」—— 另一个会话/脚本可能已经把表改了。
 * 超过这个时间就放弃快照，走真实取数并亮转圈，确保用户看到的是后端当前数据。</p>
 */
export const TAB_SNAPSHOT_MAX_AGE_MS = 10_000;

/**
 * 列宽可调下限。
 *
 * <p>下限 60 是「再窄就看不见内容」的经验值，上限 520 是「再宽一列就吃掉整个视口」。
 * 列定义里写了 minWidth / maxWidth 的列以列定义为准（ReTable 内部再夹一次）。</p>
 */
export const COL_WIDTH_MIN = 60;

/** 列宽可调上限 */
export const COL_WIDTH_MAX = 520;

/** 成功结论在浮层里停留多久再自动消失 */
export const COPY_AUTO_CLOSE_MS = 2400;
