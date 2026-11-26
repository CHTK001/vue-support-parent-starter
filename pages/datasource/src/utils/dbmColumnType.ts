/**
 * 列类型归一化。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：把各内核元数据里五花八门的
 * 类型名收敛到设计网格下拉项里真实存在的名字（H2 的 CHARACTER VARYING、
 * ClickHouse 的 Nullable(Int32) 等），否则会被兜底成 VARCHAR。</p>
 *
 * <p>只读入参 + {@code constants/dbmColumnType} 的静态表，不碰页面状态。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { COLUMN_TYPE_ALIAS, columnTypeOptions } from "../constants/dbmColumnType";

/**
 * 归一化方言类型名到设计网格下拉项。
 *
 * @param type 元数据类型名
 * @returns 下拉项里存在的规范类型；识别不出时兜底 VARCHAR
 */
export function normalizeColumnType(type?: string | null): string {
  let raw = String(type ?? "").toUpperCase().trim();
  // ClickHouse 的可空列在元数据里是 Nullable(Int32) 这种包装：
  // 不剥掉的话整串不在下拉项里，会被兜底成 VARCHAR，用户看到的是错类型。
  // 可空性本身由行上的 nullable 字段表达，不靠类型名。
  const wrapped = /^NULLABLE\((.+)\)$/.exec(raw);
  if (wrapped) {
    raw = wrapped[1].trim();
  }
  const mapped = COLUMN_TYPE_ALIAS[raw] ?? raw;
  return columnTypeOptions.includes(mapped) ? mapped : "VARCHAR";
}
