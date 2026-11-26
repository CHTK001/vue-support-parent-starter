/**
 * SQL 语法高亮用的关键字表。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯数据声明：只被轻量高亮器
 * {@code sqlHighlight} 读取，改词表不影响任何业务判定。</p>
 *
 * @author CH
 * @since 4.0.0
 */
export const SQL_KEYWORDS = new Set([
  "SELECT","FROM","WHERE","AND","OR","NOT","NULL","IS","IN","LIKE","BETWEEN",
  "INSERT","INTO","VALUES","UPDATE","SET","DELETE","CREATE","TABLE","ALTER","ADD",
  "DROP","INDEX","PRIMARY","KEY","FOREIGN","REFERENCES","CONSTRAINT","UNIQUE",
  "DEFAULT","ENGINE","CHARSET","COMMENT","AUTO_INCREMENT","IF","EXISTS","USE",
  "BEGIN","COMMIT","ROLLBACK","TRUNCATE","RENAME","MODIFY","CHANGE","COLUMN",
  "VARCHAR","INT","BIGINT","TINYINT","CHAR","TEXT","LONGTEXT","DECIMAL","DOUBLE",
  "FLOAT","BOOLEAN","DATE","DATETIME","TIMESTAMP","JSON","BLOB","MEDIUMTEXT",
]);
