/**
 * SQL 执行结果的摘要文案。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：把后端返回的单条/批量结果
 * 压成一行摘要，供查询历史列表展示。只读入参，不碰页面状态。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import type { DbBatchResult, DbStatementResult } from "../api/dbQueryApi";
import type { DbQueryResult } from "../api/manageConsoles";

/**
 * 结果摘要（进查询历史）。
 *
 * @param r 单条结果
 * @returns 一行摘要
 */
export function describeResult(r: DbQueryResult | DbStatementResult): string {
  if (r.columns !== undefined) return `${r.rowCount ?? 0} 行`;
  if (r.affectedRows !== undefined) return `影响 ${r.affectedRows} 行`;
  return "失败";
}

/**
 * 批量结果摘要（进查询历史）。
 *
 * @param batch 批量结果
 * @returns 一行摘要
 */
export function describeBatch(batch: DbBatchResult): string {
  const n = batch.statementCount ?? batch.results?.length ?? 0;
  if (batch.failedIndex !== undefined && batch.failedIndex >= 0) {
    return `${n} 条，第 ${batch.failedIndex + 1} 条失败`;
  }
  return `${n} 条全部成功`;
}
