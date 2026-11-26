/**
 * 列类型的方言别名表。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯数据声明：不同内核在元数据里给同一
 * 类型不同的名字（H2 的 {@code CHARACTER VARYING}、ClickHouse 的 {@code NUMERIC}），
 * 编辑列时必须归一化到下拉项里真实存在的名字，否则会被兜底成 VARCHAR。</p>
 *
 * @author CH
 * @since 4.0.0
 */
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
