/**
 * 表结构侧的纯函数。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的零状态逻辑：索引前缀长度数组的对齐、
 * 静默刷新时的原地写回。两者都不读页面状态，只操作入参。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import type { DbTableDataResult } from "../api/manageConsoles";

/**
 * 把前缀长度数组对齐到给定的列序列。
 *
 * <p>多选增删列会让 prefixes 与 columns 长度不一致，后端按下标取，
 * 对不齐就会把 A 列的前缀套到 B 列上 —— 这里统一按**当前列**重新排布，
 * 能按列名对上的沿用原值，对不上的置 0（整列）。</p>
 *
 * @param columns 当前列序列
 * @param previous 调整前的前缀数组（与旧列序列同序）
 * @returns 与 columns 等长的前缀数组
 */
export function normalizePrefixes(columns: string[], previous: number[]): number[] {
  return columns.map((_, i) => {
    const value = previous[i];
    return typeof value === "number" && value > 0 ? value : 0;
  });
}

/**
 * 静默刷新的写回：保持 rows / columns 两个数组的引用不变。
 *
 * <p>vxe-table 对 data prop 的换引用与长度变化各管一个 watch
 * （vxe-table es table.js 14185-14198），命中即走内部
 * loadTableData —— 期间 reactData.isRowLoading 为 true，
 * 整表 loading 遮罩会亮数帧（3796 置位、3894 经三轮
 * nextTick 才复位）；columns prop 换引用同样会触发列重建
 * （isColLoading）。遮罩一闪正是「静默刷新」要消灭的闪烁，
 * 故同行数时逐行写回字段、列名列表内容不变时保留原数组，
 * 让 prop 引用纹丝不动，vxe 的两个 watch 都不触发。</p>
 *
 * @param cur 当前表数据（被原地写回）
 * @param next 接口返回的新数据
 */
export function writeBackSilently(cur: DbTableDataResult, next: DbTableDataResult): void {
  const rows = cur.rows;
  if (next.rows.length === rows.length) {
    // 同行数：逐行写回字段，数组与行对象引用都不变
    for (let i = 0; i < rows.length; i++) {
      Object.assign(rows[i], next.rows[i]);
    }
  } else {
    // 行数变了（他人并发增删）：真实数据变化，换数组走正常重载
    cur.rows = next.rows;
  }
  // 列名列表：内容不变就不换引用 —— tableColumns 依赖它，
  // 换引用会重算并换掉 ReTable 的 columns prop
  if (
    next.columns.length !== cur.columns.length ||
    next.columns.some((c, i) => c !== cur.columns[i])
  ) {
    cur.columns = next.columns;
  }
  cur.total = next.total;
  cur.page = next.page;
  cur.pageSize = next.pageSize;
}
