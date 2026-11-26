/**
 * 数据网格单元格的「空值」口径。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：只依赖入参，不碰任何
 * 运行时状态，因此翻页/渲染/导出的判定都走同一份实现，不会两处漂移。</p>
 *
 * @author CH
 * @since 4.0.0
 */

/**
 * 单元格值展示。
 *
 * <p>三种「没有值」必须能区分，否则运维会把「字段是空的」和「字段存了空串」
 * 当成同一件事 —— 前者是 NULL（不占长度、不参与 = 比较），后者是长度为 0 的
 * 真实值（参与比较、能命中索引）。所以空串不显示成空白，而显式写出「空字符串」。</p>
 *
 * @param v 原始值
 * @returns 展示文本
 */
export function formatCellValue(v: unknown) {
  // 口径统一成短标签：网格里 `NULL` / `空串` 各自可辨，又不至于把列挤满
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "string" && v.length === 0) return "空串";
  return String(v);
}

/**
 * 该单元格是不是 SQL NULL。
 *
 * <p>只认真正的 null / undefined：空串、0、false 都是有值，不能一起变灰。</p>
 *
 * @param v 原始值
 */
export function isNullCell(v: unknown): boolean {
  return v === null || v === undefined;
}

/**
 * 该单元格是不是长度为 0 的字符串。
 *
 * @param v 原始值
 */
export function isEmptyStringCell(v: unknown): boolean {
  return typeof v === "string" && v.length === 0;
}
